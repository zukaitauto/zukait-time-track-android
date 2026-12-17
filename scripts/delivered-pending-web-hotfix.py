"""Publish approved Delivered Pending UI on live V449, preserving the Arabic-first WhatsApp hotfix."""
import concurrent.futures, hashlib, json, pathlib, subprocess, runpy
from urllib.parse import quote

helpers=runpy.run_path('scripts/accountant-stock-web-repair.py')
fetch,safe=helpers['fetch'],helpers['safe']
BASE='ffa50cf821fe33bf6e818f2c8e8bb3cf5c3706a4'
PREVIOUS='eef4841dd52bb71d1a54335174a5fdb6ad8839d8'
PATCH='0697bdf1391c00e9763d0ac425f407edf5b5d2a9'
APK='a7cf94412821b5aed0ef3ca72a60a2fbe502dad581265f7404eb779e95ada8f1'
ASSETS='app/src/main/assets/'
UI='consumables_ui.js'
PROJECTION='pending_materials_status.js'
RECEPTION='reception_dashboard.js'
SITE=pathlib.Path('_site')
EXPECTED={'sourceCommit':BASE,'versionName':'V449','versionCode':412,'apkSha256':APK,'releaseTag':'release-V449-architecture-v2'}
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def digest(data): return hashlib.sha256(data).hexdigest()
def read_git(commit,name): return subprocess.check_output(['git','show',commit+':'+ASSETS+name])
def prepare():
    u=json.loads(pathlib.Path('latest-version.json').read_text())
    require(all(u.get(k)==v for k,v in EXPECTED.items()) and u.get('status')=='current','Updater not exactly live V449')
    require(not SITE.exists(),'Staging already exists')
    old={n:read_git(BASE,n) for n in [UI,PROJECTION]}
    new={n:read_git(PATCH,n) for n in [UI,PROJECTION]}
    reception=read_git(PREVIOUS,RECEPTION)
    require(read_git(PATCH,RECEPTION)==reception and pathlib.Path(ASSETS+RECEPTION).read_bytes()==reception,'Existing WhatsApp correction must be preserved')
    for n in new:
        require(old[n]!=new[n] and pathlib.Path(ASSETS+n).read_bytes()==new[n],'Wrong approved UI patch bytes: '+n)
        subprocess.run(['node','--check',ASSETS+n],check=True)
    require(sum(len(new[n])-len(old[n]) for n in new)<8192,'UI growth exceeds 8 KiB scope')
    subprocess.run(['node','scripts/test-delivered-pending-ui.cjs'],check=True)
    raw=fetch('release-integrity.json')
    record=json.loads(raw)
    require(all(record.get(k)==v for k,v in EXPECTED.items()),'Live Pages not exactly V449')
    files=record['files']
    require(all(n in files for n in (UI,RECEPTION,'index.html','receptionist.html','accountant.html')),'Missing mandatory assets')
    require(files[RECEPTION]==digest(reception),'Unexpected WhatsApp bytes')
    # Standalone projection is also embedded in consumables_ui.js. Preserve the
    # exact live manifest membership; patch the standalone only if it is deployed.
    names=[UI]+([PROJECTION] if PROJECTION in files else [])
    prior={'baseSourceCommit':BASE,'sourceCommit':PREVIOUS,'changedAssets':[RECEPTION]}
    hotfix={'baseSourceCommit':BASE,'sourceCommit':PATCH,'changedAssets':[RECEPTION]+names}
    require((record.get('webHotfix')==prior and all(files[n]==digest(old[n]) for n in names)) or (record.get('webHotfix')==hotfix and all(files[n]==digest(new[n]) for n in names)),'Unexpected live patch or material dashboard drift')
    SITE.mkdir()
    def preserve(item):
        name,expected=item
        path=SITE/safe(name)
        require(name not in ('release-integrity.json','.nojekyll'),'Unexpected reserved asset')
        data=fetch(quote(name,safe='/'))
        require(digest(data)==expected,'Live asset mismatch: '+name)
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: list(pool.map(preserve,files.items()))
    before=dict(files)
    for n in names:
        (SITE/n).write_bytes(new[n])
        record['files'][n]=digest(new[n])
    record['webHotfix']=hotfix
    require(record['files'].keys()==before.keys() and all(record['files'][n]==h for n,h in before.items() if n not in names),'Unrelated asset changed')
    (SITE/'release-integrity.json').write_text(json.dumps(record,indent=2)+'\n')
    (SITE/'.nojekyll').touch()
    pathlib.Path('delivered-pending-before-integrity.json').write_bytes(raw)
    print('Prepared approved Delivered Pending UI:',names,'preserved',len(files)-len(names),'assets; source growth:',sum(len(new[n])-len(old[n]) for n in names),'bytes')
if __name__=='__main__': prepare()
