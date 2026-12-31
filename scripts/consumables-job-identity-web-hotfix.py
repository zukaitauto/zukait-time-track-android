#!/usr/bin/env python3
"""Publish only the approved consumables Job Identity web fix over the verified V450 Pages baseline."""
import hashlib, json, pathlib, sys, urllib.request
BASE = "https://zukaitauto.github.io/zukait-time-track-android/"
EXPECTED_BASE = "e47f65c776592aba900075c22cf56b7be66e37d6"
ASSET = "consumables_ui.js"
SOURCE = pathlib.Path("app/src/main/assets") / ASSET
SITE = pathlib.Path("_site")
def fetch(name):
    req = urllib.request.Request(BASE + name, headers={"Cache-Control":"no-cache"})
    with urllib.request.urlopen(req, timeout=40) as response: return response.read()
def digest(data): return hashlib.sha256(data).hexdigest()
def require(ok, msg):
    if not ok: raise RuntimeError(msg)
def load_live():
    raw = fetch("release-integrity.json")
    record = json.loads(raw)
    require(record.get("sourceCommit") == EXPECTED_BASE, "Live Pages baseline is not the verified V450 source")
    require(isinstance(record.get("files"), dict) and ASSET in record["files"], "Live integrity manifest is missing consumables_ui.js")
    return raw, record
def prepare():
    raw, record = load_live()
    updater = json.loads(fetch("latest-version.json"))
    require(updater.get("sourceCommit") == EXPECTED_BASE and updater.get("versionName") == "V450" and updater.get("versionCode") == 413 and updater.get("status") == "current", "Updater is not the expected V450 baseline")
    patch = SOURCE.read_bytes()
    require(b"consRefreshActualHistoryRecord" in patch and b"cloud.pull(true)" in patch, "Approved Job Identity fix is missing from checked-out source")
    SITE.mkdir(exist_ok=False)
    for name, expected in record["files"].items():
        p = pathlib.PurePosixPath(name)
        require(not p.is_absolute() and ".." not in p.parts and name not in ("release-integrity.json", ".nojekyll"), "Unsafe asset path: "+name)
        data = fetch(name)
        require(digest(data) == expected, "Live asset differs from its integrity manifest: "+name)
        out = SITE / name
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
    require(digest((SITE / ASSET).read_bytes()) == record["files"][ASSET], "Staged live consumables asset changed unexpectedly")
    (SITE / ASSET).write_bytes(patch)
    record["files"][ASSET] = digest(patch)
    record["webHotfix"] = {"baseSourceCommit": EXPECTED_BASE, "sourceCommit": __import__("os").environ["GITHUB_SHA"], "changedAssets": [ASSET]}
    (SITE / "release-integrity.json").write_text(json.dumps(record, indent=2)+"\n", encoding="utf-8")
    (SITE / ".nojekyll").touch()
    pathlib.Path("consumables-hotfix-before-integrity.json").write_bytes(raw)
    print("Prepared one-file web overlay; preserved", len(record["files"])-1, "other live assets")
def verify():
    _, record = load_live()
    expected = json.loads((SITE / "release-integrity.json").read_text())
    require(record.get("webHotfix") == expected.get("webHotfix"), "Live web hotfix metadata does not match deployment artifact")
    for name, checksum in expected["files"].items():
        require(digest(fetch(name)) == checksum, "Public asset verification failed: "+name)
    live_updater = json.loads(fetch("latest-version.json"))
    require(live_updater.get("sourceCommit") == EXPECTED_BASE and live_updater.get("versionName") == "V450" and live_updater.get("versionCode") == 413, "APK updater metadata changed")
    old = json.loads(pathlib.Path("consumables-hotfix-before-integrity.json").read_text())
    require(expected["files"].get(ASSET) != old["files"][ASSET], "Consumables asset was not changed")
    print("Verified public consumables fix and unchanged V450 updater metadata")
if __name__ == "__main__":
    {"prepare": prepare, "verify": verify}[sys.argv[1]]()
