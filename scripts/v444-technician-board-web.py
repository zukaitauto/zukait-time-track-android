"""Overlay the Technician Board ID001 display on the public V444 web assets."""
import concurrent.futures
import json
import pathlib
import runpy
import subprocess
import sys
import time
from urllib.parse import quote

repair = runpy.run_path(str(pathlib.Path(__file__).with_name("accountant-stock-web-repair.py")))
fetch, safe, digest, require = (repair[name] for name in ("fetch", "safe", "digest", "require"))
SITE = pathlib.Path("_site")
ASSETS = "app/src/main/assets/"
EXPECTED = {
    "versionName": "V444",
    "versionCode": 407,
    "sourceCommit": "e51210dbadf247bc490613d393dc92b623ccbcac",
    "releaseTag": "release-V444-architecture-v2",
    "apkSha256": "eb9893a81c33f6982c6525f20cc387f0d956e60bf52595b70c1e5fd9782f47f7",
}
FILES = ("index.html", "supervisor_stable.js", "live_status_authority.js")
TAGS = {
    b'supervisor_stable.js?v=334': b'supervisor_stable.js?v=336',
    b'live_status_authority.js?v=20261021352': b'live_status_authority.js?v=20261021353',
}

def check_release(record):
    require(all(record.get(key) == value for key, value in EXPECTED.items()), "The current release must be V444.")

def from_source(ref, name):
    return subprocess.check_output(["git", "show", f"{ref}:{ASSETS}{name}"])

def replace_once(data, original, replacement):
    require(data.count(original) == 1, "Expected exactly one Technician Board replacement.")
    return data.replace(original, replacement, 1)

def board_line(data):
    matches = [line for line in data.splitlines() if line.startswith(b"function techBoard(")]
    require(len(matches) == 1, "Expected one Technician Board renderer.")
    return matches[0]

def replacements():
    released = {name: from_source(EXPECTED["sourceCommit"], "offline_test.html" if name == "index.html" else name) for name in FILES}
    patched = dict(released)
    for original, replacement in TAGS.items():
        patched["index.html"] = replace_once(patched["index.html"], original, replacement)
    board = board_line(from_source("HEAD", "supervisor_stable.js"))
    require(b"data-department-id001" in board, "The reviewed ID001 board is missing.")
    patched["supervisor_stable.js"] = replace_once(
        released["supervisor_stable.js"], board_line(released["supervisor_stable.js"]), board
    )
    patched["live_status_authority.js"] = from_source("HEAD", "live_status_authority.js")
    require(b"data-department-id001" in patched["live_status_authority.js"], "The reviewed live ID001 update is missing.")
    return released, patched

def prepare():
    check_release(json.loads(pathlib.Path("latest-version.json").read_bytes()))
    require(not SITE.exists(), "Staging already exists.")
    record = json.loads(fetch("release-integrity.json"))
    check_release(record)
    require(record.get("schemaVersion") == 1, "Unexpected live manifest schema.")
    old = dict(record["files"])
    released, patched = replacements()
    for name in FILES:
        require(old.get(name) in (digest(released[name]), digest(patched[name])),
                "Live Technician Board asset differs from V444 or the reviewed patch: " + name)

    def stage(entry):
        name, expected_hash = entry
        target = SITE / safe(name)
        data = fetch(quote(name, safe="/"))
        require(digest(data) == expected_hash, "Live asset digest mismatch: " + name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(patched.get(name, data))

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(stage, old.items()))
    record["files"].update({name: digest(data) for name, data in patched.items()})
    require({name for name in old if old[name] != record["files"][name]} <= set(FILES), "Unexpected web asset change.")
    record["technicianBoardWebHotfix"] = {"pullRequest": 219, "changedAssets": list(FILES)}
    (SITE / "release-integrity.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    (SITE / ".nojekyll").touch()
    print("Staged verified V444 Pages assets with the three-file Technician Board overlay.")

def verify():
    expected_manifest = (SITE / "release-integrity.json").read_bytes()
    record = json.loads(expected_manifest)
    check_release(record)
    hashes = {quote(name, safe="/"): expected for name, expected in record["files"].items()}
    hashes["release-integrity.json"] = digest(expected_manifest)
    for _, replacement in TAGS.items():
        path = replacement.decode("ascii")
        hashes[path] = record["files"][path.split("?")[0]]

    def check(entry):
        url, expected = entry
        require(digest(fetch(url)) == expected, "Public Pages digest mismatch: " + url)

    for attempt in range(12):
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                list(pool.map(check, hashes.items()))
            break
        except (RuntimeError, ValueError):
            if attempt == 11:
                raise
            time.sleep(10)
    print(f"Verified {len(hashes)} public web asset URLs for V444, including cache-versioned Technician Board scripts.")

if __name__ == "__main__":
    {"prepare": prepare, "verify": verify}[sys.argv[1]]()
