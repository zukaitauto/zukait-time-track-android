"""V440 paint-only Pages overlay; never writes APK, updater or backend."""
from html.parser import HTMLParser
import concurrent.futures, hashlib, json, pathlib, subprocess, sys, time, urllib.request
BASE = 'https://zukaitauto.github.io/zukait-time-track-android/'
SOURCE = '4414c1f590ad3048e3ee3a77b7b304d87c146e25'
PREVIOUS = 'f3e22789f34e27cff133199030c0e30cfa079eb9'
BASELINE = '0f709c66548d9f3c261e286c80827332bcfd76cdbc7e1399679a73fa98e3385c'
SITE = pathlib.Path('_site')
def sha(data): return hashlib.sha256(data).hexdigest()
def require(ok, message):
    if not ok: raise RuntimeError(message)
def fetch(name):
    p = pathlib.PurePosixPath(name.split('?', 1)[0])
    require(not p.is_absolute() and '..' not in p.parts and not any(c in name for c in ':\\#'), 'Unsafe asset path')
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + name, headers={'Cache-Control':'no-cache'})
            with urllib.request.urlopen(req, timeout=30) as r:
                require(r.url.startswith(BASE), 'Unexpected redirect')
                return r.read()
        except Exception:
            if attempt == 3: raise
            time.sleep(2)
def prepare():
    require(not SITE.exists(), 'Staging already exists')
    raw = fetch('release-integrity.json')
    require(sha(raw) == BASELINE or json.loads(raw).get('sourceCommit') == SOURCE, 'Unexpected live baseline')
    record = json.loads(raw)
    require(record['sourceCommit'] in (PREVIOUS, SOURCE) and record['versionName'] == 'V440', 'Unexpected release')
    # Compare immutable source trees, regardless of pending work on the publication branch.
    changed = subprocess.check_output(['git','diff','--name-only',PREVIOUS,SOURCE], text=True).splitlines()
    require(changed == ['app/src/main/assets/paint_module.js'], 'Hotfix scope is not paint-only')
    corrected = subprocess.check_output(['git','show',SOURCE+':app/src/main/assets/paint_module.js'])
    SITE.mkdir()
    def preserve(entry):
        name, expected = entry
        data = fetch(name)
        require(sha(data) == expected, 'Live asset drift: '+name)
        dest = SITE/name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(preserve, record['files'].items()))
    (SITE/'paint_module.js').write_bytes(corrected)
    # Independently restore every local script referenced by the published HTML.
    class Scripts(HTMLParser):
        def __init__(self):
            super().__init__()
            self.sources = []
        def handle_starttag(self, tag, attrs):
            if tag == 'script' and dict(attrs).get('src'):
                self.sources.append(dict(attrs)['src'])
    for page in SITE.rglob('*.html'):
        parser = Scripts()
        parser.feed(page.read_text(encoding='utf-8'))
        for src in parser.sources:
            name = src.split('?', 1)[0].split('#', 1)[0]
            if name.startswith(('https://', 'http://', '//')):
                continue
            relative = page.parent.relative_to(SITE) / name
            require(not relative.is_absolute() and '..' not in relative.parts, 'Unsafe script reference: '+src)
            key = relative.as_posix()
            target = SITE / relative
            if not target.is_file():
                data = subprocess.check_output(['git','show',PREVIOUS+':app/src/main/assets/'+key])
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                print('Restored missing script:', key)
            record['files'][key] = sha(target.read_bytes())
            require(target.stat().st_size > 0, 'Empty script: '+key)
    subprocess.run(['node','--check',str(SITE/'paint_module.js')], check=True)
    record['apkSourceCommit'] = PREVIOUS
    record['sourceCommit'] = SOURCE
    record['webHotfix'] = {'baseSourceCommit':PREVIOUS, 'sourceCommit':SOURCE, 'changedAssets':['paint_module.js'], 'optionalRegressionTests':'owner deferred; live testing by owner'}
    record['files']['paint_module.js'] = sha(corrected)
    (SITE/'release-integrity.json').write_text(json.dumps(record, indent=2)+'\n', encoding='utf-8')
    (SITE/'.nojekyll').touch()
    pathlib.Path('paint-baseline-integrity.json').write_bytes(raw)
    print('Verified and preserved', len(record['files'])-1, 'assets; replaced paint_module.js only')
def verify():
    record = json.loads((SITE/'release-integrity.json').read_text())
    checks = dict(record['files'])
    checks['release-integrity.json'] = sha((SITE/'release-integrity.json').read_bytes())
    def check(entry):
        name, expected = entry
        require(sha(fetch(name)) == expected, 'Live mismatch: '+name)
    for attempt in range(12):
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool: list(pool.map(check, checks.items()))
            print('Verified all live assets and corrected paint source'); return
        except Exception:
            if attempt == 11: raise
            time.sleep(10)
if __name__ == '__main__': {'prepare':prepare, 'verify':verify}[sys.argv[1]]()
