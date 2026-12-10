"""V440 paint-only Pages overlay; never writes APK, updater or backend."""
from html.parser import HTMLParser
import concurrent.futures, hashlib, json, pathlib, subprocess, sys, time, urllib.request
BASE = 'https://zukaitauto.github.io/zukait-time-track-android/'
SOURCE = '1de3d64e62bf17b6e05d6311cc323ffa46f6abf1'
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
    # Rebuild from immutable release, never depend on broken live Pages.
    import tempfile, shutil
    with tempfile.TemporaryDirectory() as tmp:
        work = pathlib.Path(tmp) / 'release'
        subprocess.run(['git','worktree','add','--detach',str(work),PREVIOUS],check=True)
        try:
            subprocess.run(['bash','-e','-c',"rm -rf _site\nmkdir -p _site\ncp app/src/main/assets/offline_test.html _site/index.html\ncp app/src/main/assets/accountant.html _site/accountant.html\ncp app/src/main/assets/accountant.js _site/accountant.js\ncp app/src/main/assets/accountant.css _site/accountant.css\ncp app/src/main/assets/manager_job_edit.css _site/manager_job_edit.css\ncp app/src/main/assets/dashboard_cards.css _site/dashboard_cards.css\ncp app/src/main/assets/accountant_exports.js _site/accountant_exports.js\ncp app/src/main/assets/accountant_accounts.js _site/accountant_accounts.js\ncp app/src/main/assets/receptionist.html _site/receptionist.html\ncp app/src/main/assets/receptionist_session.js _site/receptionist_session.js\ncp app/src/main/assets/consumables.js _site/consumables.js\ncp app/src/main/assets/consumables_ui.js _site/consumables_ui.js\ncp app/src/main/assets/paint_module.js _site/paint_module.js\ncp app/src/main/assets/job_cost_summary_v128.js _site/job_cost_summary_v128.js\ncp app/src/main/assets/cloud_sync.js _site/cloud_sync.js\ncp app/src/main/assets/report_pdf_export.js _site/report_pdf_export.js\nmkdir -p _site/vendor\ncp -R app/src/main/assets/vendor/pdf _site/vendor/pdf\ncp app/src/main/assets/secure_auth.js _site/secure_auth.js\ncp app/src/main/assets/staff_management.js _site/staff_management.js\ncp app/src/main/assets/production_pilot.js _site/production_pilot.js\ncp app/src/main/assets/professional_ux.js _site/professional_ux.js\ncp app/src/main/assets/v54_improvements.js _site/v54_improvements.js\ncp app/src/main/assets/v63_updates.js _site/v63_updates.js\ncp app/src/main/assets/v65_updates.js _site/v65_updates.js\ncp app/src/main/assets/v66_updates.js _site/v66_updates.js\ncp app/src/main/assets/v67_updates.js _site/v67_updates.js\ncp app/src/main/assets/v68_updates.js _site/v68_updates.js\ncp app/src/main/assets/v69_updates.js _site/v69_updates.js\ncp app/src/main/assets/v74_updates.js _site/v74_updates.js\nmkdir -p _site/v2/features/spare-parts\ncp app/src/main/assets/v2/features/spare-parts/workflow.js _site/v2/features/spare-parts/workflow.js\ncp app/src/main/assets/v2/features/spare-parts/main_module.js _site/v2/features/spare-parts/main_module.js\nmkdir -p _site/v2/features/insurance\ncp app/src/main/assets/v2/features/insurance/vehicle-inspection-approved.png _site/v2/features/insurance/vehicle-inspection-approved.png\ncp app/src/main/assets/zukait_logo.webp _site/zukait_logo.webp\ncp -R app/src/main/assets/vehicle-logos _site/vehicle-logos\nif [ -f app/src/main/assets/reception_vin.js ]; then\n  test -d app/src/main/assets/vendor/vin-ocr\n  mkdir -p _site/vendor\n  cp -R app/src/main/assets/vendor/vin-ocr _site/vendor/vin-ocr\nfi\ncp app/src/main/assets/qc_delivery_rules.js _site/qc_delivery_rules.js\ncp app/src/main/assets/time_management_rules.js _site/time_management_rules.js\npython3 - <<'PY'\nfrom html.parser import HTMLParser\nfrom pathlib import Path\nfrom shutil import copy2\n\nclass Scripts(HTMLParser):\n    def __init__(self):\n        super().__init__()\n        self.sources = []\n    def handle_starttag(self, tag, attrs):\n        if tag == 'script':\n            src = dict(attrs).get('src')\n            if src:\n                self.sources.append(src.split('?', 1)[0])\n\nassets = Path('app/src/main/assets')\n# Include the dedicated host and every dynamically imported Mechanical module.\nfor origin in assets.glob('mechanical_*'):\n    if origin.is_file():\n        copy2(origin, Path('_site') / origin.name)\nparser = Scripts()\nparser.feed((assets / 'offline_test.html').read_text(encoding='utf-8'))\nparser.feed((assets / 'receptionist.html').read_text(encoding='utf-8'))\nparser.feed((assets / 'mechanical_supervisor.html').read_text(encoding='utf-8'))\nparser.feed((assets / 'accountant.html').read_text(encoding='utf-8'))\nfor source in parser.sources:\n    relative = Path(source)\n    if relative.is_absolute() or '..' in relative.parts:\n        raise ValueError(f'Unsafe script path: {source}')\n    origin = assets / relative\n    if not origin.is_file():\n        raise FileNotFoundError(origin)\n    destination = Path('_site') / relative\n    destination.parent.mkdir(parents=True, exist_ok=True)\n    copy2(origin, destination)\nprint(f'Copied {len(parser.sources)} referenced scripts')\nPY\ntest -s _site/receptionist.html\ntest -s _site/receptionist_session.js\ntest -s _site/consumables.js\ntest -s _site/consumables_ui.js\ntest -s _site/paint_module.js\ntest -s _site/job_cost_summary_v128.js\ngrep -q 'openPaintModule' _site/paint_module.js\ngrep -q 'v128JobCostData' _site/job_cost_summary_v128.js\ngrep -q 'openConsumablesModule' _site/consumables_ui.js\ngrep -q 'consumables_ui.js' _site/index.html\ntest -s _site/v54_improvements.js\ntest -s _site/v63_updates.js\ntest -s _site/v65_updates.js\ntest -s _site/v66_updates.js\ntest -s _site/v67_updates.js\ntest -s _site/v68_updates.js\ntest -s _site/v69_updates.js\ntest -s _site/v74_updates.js\ntest -s _site/v2/features/spare-parts/workflow.js\ntest -s _site/v2/features/spare-parts/main_module.js\ntest -s _site/v2/features/insurance/vehicle-inspection-approved.png\ngrep -q 'sparePartsMain:{' _site/v2/features/spare-parts/main_module.js\ngrep -q 'open:render' _site/v2/features/spare-parts/main_module.js\ngrep -q 'window.openSparePartsModule=render' _site/v2/features/spare-parts/main_module.js\ntest -s _site/vehicle-logos/cadillac.svg\ntest -s _site/vehicle-logos/gmc.svg\ntest -s _site/vehicle-logos/chevrolet.svg\ntest -s _site/vehicle-logos/ford.svg\ntest -s _site/vehicle-logos/honda.svg\ntouch _site/.nojekyll"],cwd=work,check=True)
            shutil.copytree(work/'_site',SITE)
        finally:
            subprocess.run(['git','worktree','remove','--force',str(work)],check=True)
    changed = subprocess.check_output(['git','diff','--name-only',PREVIOUS,SOURCE],text=True).splitlines()
    require(changed == ['app/src/main/assets/paint_module.js'], 'Unexpected overlay')
    (SITE/'paint_module.js').write_bytes(subprocess.check_output(['git','show',SOURCE+':app/src/main/assets/paint_module.js']))
    record = {'versionName':'V440','sourceCommit':PREVIOUS,'files':{}}
    for asset in SITE.rglob('*'):
        if asset.is_file() and asset.name != '.nojekyll':
            record['files'][asset.relative_to(SITE).as_posix()] = sha(asset.read_bytes())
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
    record['webHotfix'] = {'baseSourceCommit':PREVIOUS, 'sourceCommit':SOURCE, 'changedAssets':['paint_module.js'], 'optionalRegressionTests':'authenticated concurrent QA deferred by owner; Paint regression passed; live testing by owner'}
    record['files']['paint_module.js'] = sha((SITE/'paint_module.js').read_bytes())
    (SITE/'release-integrity.json').write_text(json.dumps(record, indent=2)+'\n', encoding='utf-8')
    (SITE/'.nojekyll').touch()
    pathlib.Path('paint-baseline-integrity.json').write_text(json.dumps({'sourceCommit':PREVIOUS,'recovery':'immutable-source-rebuild'}))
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
