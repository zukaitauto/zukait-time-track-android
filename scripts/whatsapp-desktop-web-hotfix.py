"""V449 PC web-only Job Card status contrast patch. Preserve all prior live hotfixes."""
import concurrent.futures, hashlib, json, pathlib, subprocess, runpy, sys
from urllib.parse import quote

helpers = runpy.run_path('scripts/accountant-stock-web-repair.py')
fetch, safe = helpers['fetch'], helpers['safe']
BASE='ffa50cf821fe33bf6e818f2c8e8bb3cf5c3706a4'
PREVIOUS='d78738929b205325dc1ed01b8b9ba6c562a9e8d1'
PATCH='b0aa797ac870dfde43953a18878224ba8e9b296a'
APK='a7cf94412821b5aed0ef3ca72a60a2fbe502dad581265f7404eb779e95ada8f1'
NAME='workshop_overview.js'
ASSET='app/src/main/assets/'+NAME
SITE=pathlib.Path('_site')
EXPECTED={'sourceCommit':BASE,'versionName':'V449','versionCode':412,'apkSha256':APK,'releaseTag':'release-V449-architecture-v2'}
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def digest(data): return hashlib.sha256(data).hexdigest()
def read_git(commit, asset=ASSET): return subprocess.check_output(['git','show',commit+':'+asset])
def check_updater():
    u=json.loads(pathlib.Path('latest-version.json').read_text())
    require(all(u.get(k)==v for k,v in EXPECTED.items()) and u.get('status')=='current','Updater not exactly live V449')
def prepare():
    check_updater()
    require(not SITE.exists(),'Staging already exists')
    old, previous, new=read_git(BASE),read_git(PREVIOUS),read_git(PATCH)
    require(old==previous and previous!=new and pathlib.Path(ASSET).read_bytes()==new,'Wrong Job Card contrast patch bytes')
    subprocess.run(['node','--check',ASSET],check=True)
    subprocess.run(['node'],input=TEST.encode(),check=True)
    subprocess.run(['node','scripts/test-supervisor-reception.cjs'],check=True)
    subprocess.run(['node','scripts/test-job-card-location-contrast.cjs'],check=True)
    raw=fetch('release-integrity.json')
    record=json.loads(raw)
    require(all(record.get(k)==v for k,v in EXPECTED.items()),'Live Pages not exactly V449')
    files=record['files']
    require(all(n in files for n in (NAME,'index.html','receptionist.html','accountant.html')),'Missing mandatory assets')
    prior_names=['reception_dashboard.js','consumables_ui.js']+(['pending_materials_status.js'] if 'pending_materials_status.js' in files else [])
    names=prior_names+[NAME]
    for name in prior_names:
        asset='app/src/main/assets/'+name
        require(files.get(name)==digest(read_git(PREVIOUS,asset)) and read_git(PATCH,asset)==read_git(PREVIOUS,asset),'Previous materials hotfix drift: '+name)
    hotfix={'baseSourceCommit':BASE,'sourceCommit':PATCH,'changedAssets':names}
    prior_hotfix={'baseSourceCommit':BASE,'sourceCommit':PREVIOUS,'changedAssets':prior_names}
    require((record.get('webHotfix')==prior_hotfix and files[NAME]==digest(previous)) or (record.get('webHotfix')==hotfix and files[NAME]==digest(new)),'Unexpected live patch or dashboard drift')
    SITE.mkdir()
    def preserve(item):
        name, expected=item
        path=SITE/safe(name)
        require(name not in ('release-integrity.json','.nojekyll'),'Unexpected reserved asset')
        data=fetch(quote(name,safe='/'))
        require(digest(data)==expected,'Live asset mismatch: '+name)
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: list(pool.map(preserve,files.items()))
    before=dict(files)
    (SITE/NAME).write_bytes(new)
    record['files'][NAME]=digest(new)
    record['webHotfix']=hotfix
    require(all(record['files'][n]==h for n,h in before.items() if n!=NAME),'Unrelated asset changed')
    (SITE/'release-integrity.json').write_text(json.dumps(record,indent=2)+'\n')
    (SITE/'.nojekyll').touch()
    pathlib.Path('whatsapp-before-integrity.json').write_bytes(raw)
    print('Prepared exactly one V449 web asset change; preserved',len(files)-1,'assets')
if __name__=='__main__':
    TEST="const assert=require('node:assert/strict'),vm=require('node:vm');\nconst source=require('node:fs').readFileSync('app/src/main/assets/reception_dashboard.js','utf8');const snippet=source.slice(source.indexOf('  function whatsappNumber('),source.indexOf('\\n  function rowHtml',source.indexOf('  function whatsappNumber(')));\nconst row={job_card:'12230',whatsapp_job_key:'key',qc_revision:4,registration:'6882-BR',vehicle:'Lexus ES350 2012',mobile:'91234567'};\nasync function run(android,throwDesktop=false){\nconst elems=Object.fromEntries(['phone','message','status','open','web','confirm','cancel','close'].map(k=>[k,{focus(){},hidden:k==='web'}]));let overlay={innerHTML:'',isConnected:true,querySelector(k){return elems[k.match(/\"(.+)\"/)[1]]},remove(){this.isConnected=false}};\nconst root={isConnected:true,querySelector(){return null},appendChild(){}};\nconst calls=[],nav=[],web=[],bridge=[];const location={set href(x){if(throwDesktop)throw Error('no handler');nav.push(x)}};\nconst window={me:{id:'R1'},location,open(...args){web.push(args)},zukaitReception:{async action(p){calls.push(p);return p.action.endsWith('_read')?{mobile:'91234567',receipt:null}:{ok:true,receipt:{request_id:p.request_id}}}}};\nif(android)window.AndroidBridge={openExternalUrl(x){bridge.push(x)}};\nconst ctx={window,document:{getElementById(){return root},createElement(){return overlay}},section:'ready',role:()=> 'Receptionist',canNotify:()=>true,safe:x=>String(x),whatsappIcon:'',confirm:()=>true,crypto:{randomUUID:()=> 'id'},load:async()=>{}};\nvm.runInNewContext(snippet+'\\nthis.readyWhatsappDialog=readyWhatsappDialog;',ctx);\nawait ctx.readyWhatsappDialog(row);assert.equal(elems.message.value,'عميلنا العزيز،\\n\\nسيارتكم لكزس ES350 2012 (رقم اللوحة: 6882-BR) جاهزة للاستلام.\\n\\nيرجى التواصل مع شركة زكيت الدولية، بركاء، على الرقم 72440918 لاستلام السيارة.\\n\\nشكراً لدعمكم وثقتكم بنا.\\n\\nمع أطيب التحيات،\\nشركة زكيت الدولية\\n\\nــــــــــــــــــــــــــــــــــــــــ\\n\\nDear Customer,\\n\\nYour Lexus ES350 2012 (Reg. No. 6882-BR) is ready for delivery.\\n\\nFor collection, please contact Zukait International, Barka, on 72440918.\\n\\nThank you for your support.\\n\\nBest regards,\\nZukait International L.L.C.');elems.open.onclick();assert.equal(calls.length,1);\nif(android){assert.equal(bridge.length,1);assert.ok(bridge[0].startsWith('https://wa.me/96891234567?text='));assert.equal(elems.web.hidden,true);}else{assert.equal(elems.web.hidden,false);if(!throwDesktop){assert.equal(nav.length,1);assert.ok(nav[0].startsWith('whatsapp://send?phone=96891234567&text='));assert.equal(decodeURIComponent(nav[0].split('&text=')[1]),elems.message.value);}assert.equal(web.length,0);elems.web.onclick();assert.equal(web.length,1);}\nawait elems.confirm.onclick();assert.equal(calls.length,2);assert.equal(calls[1].recipient,'96891234567');assert.equal(calls[1].message,elems.message.value);}\n(async()=>{await run(false);await run(true);await run(false,true);console.log('Desktop URI, explicit Web fallback, Android unchanged, Arabic-first exact bilingual message, audited confirmation passed')})().catch(e=>{console.error(e);process.exit(1)});"
    prepare()
