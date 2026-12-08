"""Stage a source-bound V440 material UI hotfix; never deploy directly."""
import concurrent.futures, hashlib, json, pathlib, subprocess, sys, time, urllib.request
from html.parser import HTMLParser
from urllib.parse import urlsplit, quote

BASE = "https://zukaitauto.github.io/zukait-time-track-android/"
SOURCE = "f3e22789f34e27cff133199030c0e30cfa079eb9"
APK = "1a8cd3a7b7921dd6b2d385931eb6936a4a636be13746b0b4453a199d37477f39"
SITE = pathlib.Path("_site")
EVIDENCE = pathlib.Path("artifacts/material-web-repair")
def digest(data): return hashlib.sha256(data).hexdigest()
def require(condition, message):
    if not condition: raise ValueError(message)
def safe(name):
    p=pathlib.PurePosixPath(name)
    require(bool(name) and not p.is_absolute() and ".." not in p.parts and ":" not in name and "\\" not in name and "?" not in name and "#" not in name, "Unsafe path: "+name)
    return p
def fetch(name):
    # Retry transient Pages/CDN errors only; never ignore an integrity mismatch.
    from urllib.error import HTTPError, URLError
    from http.client import IncompleteRead
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE+name,headers={"Cache-Control":"no-cache","User-Agent":"Zukait-stock-web-repair"}),timeout=20) as response:
                require(response.url.startswith(BASE),"Unexpected redirect")
                return response.read()
        except HTTPError as exc:
            if exc.code not in (408,429,500,502,503,504) or attempt==4:
                raise RuntimeError(f"Pages fetch failed for {name}: HTTP {exc.code}") from exc
            print(f"Retry Pages asset {name}: HTTP {exc.code} ({attempt+1}/4)",flush=True)
        except (URLError,TimeoutError,ConnectionError,IncompleteRead) as exc:
            if attempt==4: raise RuntimeError(f"Pages fetch failed for {name}: {exc}") from exc
            print(f"Retry Pages asset {name}: transport error ({attempt+1}/4)",flush=True)
        time.sleep(2**attempt)
TARGET = "consumables_ui.js"
FIX = "11a08b57123a954599e941c8009eb1179a3a551f"
def pinned(ref):
    return subprocess.check_output(["git","show",ref+":app/src/main/assets/"+TARGET])
def check_record(record):
    expected={"sourceCommit":SOURCE,"versionName":"V440","versionCode":403,"apkSha256":APK,"releaseTag":"release-V440-architecture-v2"}
    require(all(record.get(k)==v for k,v in expected.items()),"Release mismatch")
    require(all(n in record["files"] for n in (TARGET,"index.html","accountant.html","receptionist.html")),"Incomplete manifest")
    require(all(json.loads(pathlib.Path("latest-version.json").read_text()).get(k)==v for k,v in expected.items()),"Updater mismatch")
def stage(rollback=False):
    require(not SITE.exists(),"Staging already exists")
    raw=fetch("release-integrity.json"); record=json.loads(raw); check_record(record)
    original=dict(record["files"])
    before,after=pinned(SOURCE),pinned(FIX)
    require(before!=after,"Empty fix")
    require(original[TARGET]==digest(after if rollback else before),"Unexpected starting target checksum")
    SITE.mkdir(); EVIDENCE.mkdir(parents=True,exist_ok=True)
    def preserve(entry):
        name,sha=entry
        data=fetch(quote(str(safe(name)),safe="/"))
        require(digest(data)==sha,"Live drift: "+name)
        dest=SITE/safe(name); dest.parent.mkdir(parents=True,exist_ok=True); dest.write_bytes(data)
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(preserve,original.items()))
    (EVIDENCE/"original-manifest.json").write_bytes(raw)
    (EVIDENCE/"original-consumables_ui.js").write_bytes((SITE/TARGET).read_bytes())
    replacement=before if rollback else after
    (SITE/TARGET).write_bytes(replacement)
    record["files"][TARGET]=digest(replacement)
    require(all(record["files"][n]==sha for n,sha in original.items() if n!=TARGET),"Unrelated asset changed")
    (SITE/"release-integrity.json").write_text(json.dumps(record,indent=2)+"\n")
    (SITE/".nojekyll").touch()
    subprocess.run(["node","--check",str(SITE/TARGET)],check=True)
    print("Staged V440 material repair; rollback:",rollback)
def verify():
    record=json.loads((SITE/"release-integrity.json").read_bytes());check_record(record)
    original=json.loads((EVIDENCE/"original-manifest.json").read_bytes())
    require({k:v for k,v in original.items() if k!="files"}=={k:v for k,v in record.items() if k!="files"},"Release metadata changed")
    require(set(original["files"])==set(record["files"]),"Asset set changed")
    require(all(record["files"][n]==sha for n,sha in original["files"].items() if n!=TARGET),"Unrelated asset changed")
    checks={quote(n,safe="/"):sha for n,sha in record["files"].items()}
    checks["release-integrity.json"]=digest((SITE/"release-integrity.json").read_bytes())
    checks[TARGET+"?v=20261125-invoice-recovery-role"]=record["files"][TARGET]
    def verify_one(entry):
        name,sha=entry
        require(digest(fetch(name))==sha,"Public asset mismatch: "+name)
    for attempt in range(12):
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                list(pool.map(verify_one,checks.items()))
            break
        except Exception:
            if attempt==11: raise
            time.sleep(10)
    print("Verified public asset checksums:",len(checks))
if __name__=="__main__":
    {"prepare":stage,"rollback":lambda:stage(True),"verify":verify}[sys.argv[1]]()
