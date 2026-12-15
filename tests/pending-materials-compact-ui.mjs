import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const source=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
const projection=fs.readFileSync('app/src/main/assets/pending_materials_status.js','utf8');
const snippet=source.slice(source.indexOf('let pendingMaterialsFilter='),source.indexOf('window.pendingMaterialsOpenRecord='));
const readerStart=source.indexOf('let pendingMaterialsReadCache=');
const readerEnd=source.indexOf('async function readPendingMaterialsConfirmed()',readerStart);
const projectionStart=source.indexOf('function pendingMaterialsProjection(){');
const projectionEnd=source.indexOf('let pendingMaterialsFilter=',projectionStart);
assert.ok(readerStart>=0&&readerEnd>readerStart&&projectionStart>=0&&projectionEnd>projectionStart);
const confirmedReader=source.slice(readerStart,readerEnd)+source.slice(projectionStart,projectionEnd);
const browser=await chromium.launch({headless:true});
try{
for(const width of [360,390,1100]){
 const page=await browser.newPage({viewport:{width,height:800}});
 await page.setContent('<main id="host"><div id="pendingMaterialsRows"></div></main>');
 await page.addScriptTag({content:projection});
 await page.addScriptTag({content:`
 let pendingMaterialsView='consumables',reads=0;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const role=()=> 'Manager';
 const consMenuIcon=()=>'<span class="cons-menu-icon">icon</span>',consMenuArrow='';
 const state={jobs:[{no:'12241',vehicle:'HINO TANKER',reg:'7564-ML'},{no:'12240',vehicle:'Lexus ES350',reg:'35038-HH'},{no:'12239',vehicle:'Toyota Corolla'},{no:'12238',vehicle:'Nissan Sunny'},{no:'12237',vehicle:'Delivered Test',delivered:true}],consumables:{issues:[{jobCard:'12240',locked:true,type:'issued'}],actuals:[{jobCard:'12239',locked:true}]},paintPurchasing:{orders:[{jobCard:'12240',lines:[{}]},{jobCard:'12239',lines:[{}],receivedAt:123}]},pendingMaterialNil:['consumables','paint'].map(kind=>({jobCard:'12238',kind,active:true,confirmedBy:'QA',confirmedAt:123}))};
 window.zukaitCloud={confirmedState:state};
 const consPurchaseStaffId=()=> 'QA';
 function refreshPendingMaterialsConfirmed(){reads++}
 function modal(t,h){document.getElementById('host').innerHTML=h}
 `+confirmedReader+snippet+"\nwindow.openPendingMaterials();window.readCount=()=>reads;"});
 assert.equal(await page.locator('.pm-row:not(.pm-head)').count(),4);
 assert.equal(await page.locator('.pm-status').allTextContents().then(x=>x.join('|')),'PENDING|SUGGESTED|FINALISED|NIL');
 assert.equal(await page.locator('.pm-row.pm-pending button').count(),2);
 assert.equal(await page.locator('.pm-row.pm-nil button').count(),1);
 for(const status of ['PENDING','ASSIGNED','DONE','NIL']){
  await page.locator('.pm-filter button[data-filter="'+status+'"]').click();
  assert.equal(await page.locator('.pm-filter button[aria-pressed=true]').getAttribute('data-filter'),status);
  assert.equal(await page.locator('.pm-row:not(.pm-head)').count(),1);
 }
 await page.locator('.pm-filter button[data-filter="ALL"]').click();
 assert.equal(await page.locator('.pm-row:not(.pm-head)').count(),4);
 assert.deepEqual(await page.locator('.pm-tabs strong').allTextContents(),['1','1','1']);
 assert.equal(await page.locator('.pm-row.pm-pending button[aria-label="ISSUE"]').count(),1);
 await page.locator('.pm-paint').click();
 assert.equal(await page.locator('.pm-status').allTextContents().then(x=>x.join('|')),'PENDING|PO ISSUED|PAINT RECEIVED|NIL');
 assert.equal(await page.evaluate(()=>window.readCount()),1,'switch/filter must not request data');
 const rows=await page.locator('.pm-row:not(.pm-head)').evaluateAll(els=>els.map(el=>({display:getComputedStyle(el).display,width:el.clientWidth,scroll:el.scrollWidth,height:el.getBoundingClientRect().height})));
 assert.ok(rows.every(x=>x.display==='grid'&&x.scroll<=x.width+2&&x.height<=75),JSON.stringify(rows));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const filters=await page.locator('.pm-filter button').evaluateAll(els=>els.map(e=>Math.round(e.getBoundingClientRect().top)));
 assert.equal(new Set(filters).size,1,'all filters share one row');
 await page.locator('#pmSearch').fill('Lexus');
 assert.equal(await page.locator('.pm-row:not(.pm-head)').count(),1);
 await page.locator('#pmSearch').fill('');
 await page.locator('.pm-delivered').click();
 assert.equal(await page.locator('.pm-del-row').count(),1);
 assert.equal(await page.locator('.pm-del-row button[aria-label="MARK NIL"]').count(),2);
 assert.equal(await page.evaluate(()=>window.readCount()),1);
 await page.evaluate(()=>{for(const kind of ['paint','consumables'])window.zukaitCloud.confirmedState.pendingMaterialNil.push({jobCard:'12237',kind,active:true,confirmedBy:'QA',confirmedAt:123});window.pendingMaterialsSwitch('delivered')});
 assert.equal(await page.locator('.pm-del-row').count(),0);
 assert.equal(await page.locator('.pm-delivered strong').textContent(),'0');
 assert.equal(await page.locator('.pm-delivered.pm-cleared').count(),1);
 await page.close();
 console.log('PASS compact UI, filters, status labels and no additional refresh at '+width+'px');
}
}finally{await browser.close()}
