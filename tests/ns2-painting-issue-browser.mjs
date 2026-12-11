import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const assets = 'app/src/main/assets/';
const scripts = ['consumables.js','consumables_stock_core.js','consumables_ui.js','consumables_stock_ui.js','cloud_sync.js'];
const initial = {
 jobs:[{no:'QA-27B',vehicle:'QA car',status:'Open'}], assign:[],
 consumables:{materials:[{id:'paint',name:'QA Paint',unit:'Liter',department:'Painting'}],
  brands:[{id:'brand',name:'QA Brand'}],
  prices:[{materialId:'paint',brandId:'brand',pricePerUnit:2,effectiveFrom:1}],
  issues:[],actuals:[],audit:[]}
};
const browser = await chromium.launch(process.env.NS2_CHROMIUM ? {executablePath:process.env.NS2_CHROMIUM} : {});
try {
 for(const width of [1280,412]){
  const page = await browser.newPage({viewport:{width,height:900}});
  const errors=[], alerts=[], answers=[];
  const server=structuredClone(initial), receipts=new Map(), issueRequests=[];
  let revision=10, dropIssueResponse=true;
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',async dialog=>{
   if(dialog.type()==='alert')alerts.push(dialog.message());
   await dialog.accept(dialog.type()==='prompt' ? answers.shift() : undefined);
  });
  await page.route('https://appassets.androidplatform.net/**',async route=>{
   const name=new URL(route.request().url()).pathname.slice(1);
   if(scripts.includes(name))return route.fulfill({contentType:'text/javascript',body:readFileSync(assets+name)});
   const body=`<!doctype html><main id="fixture"></main><script>
     let state=${JSON.stringify(initial)}, users=[], me={id:'manager',role:'Manager',name:'QA Manager'};
     window.zukaitAuth={getToken:()=> 'browser-fixture'};
     window.openModal=html=>document.querySelector('#fixture').innerHTML=html;
     window.closeModal=()=>document.querySelector('#fixture').innerHTML='';
     window.save=()=>{throw Error('Atomic operation called legacy save')};
   </script>`+scripts.map(name=>`<script src="/${name}"></script>`).join('')+
    '<script>Object.defineProperty(window.zukaitCloud,"ready",{value:true});</script>';
   return route.fulfill({contentType:'text/html',body});
  });
  await page.route('https://*.supabase.co/functions/v1/workshop-api',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const {action,command,operation}=route.request().postDataJSON();
   const respond=json=>route.fulfill({status:200,headers,json});
   const issues=server.consumables.issues;
   if(action==='load')return respond({ok:true,revision,data:server});
   if(action==='consumables_stock'&&operation==='LIST'){
    const reserved=issues.reduce((sum,row)=>sum+(row.voided?0:row.lines[0].quantity),0);
    return respond({ok:true,items:[{material_id:'paint',brand_id:'brand',unit:'Liter',physical:20,reserved,stock_value:40,initialised:true}]});
   }
   if(action==='consumables_issue_command'){
    issueRequests.push(command);
    if(!receipts.has(command.clientRequestId)){
     const row={...command,id:'issued-browser',department:'Painting',type:'issued',locked:true,createdAt:Date.now(),stockReceipts:[{}]};
     issues.push(row);
     receipts.set(command.clientRequestId,{ok:true,receipt:row,server_revision:++revision});
    }
    if(dropIssueResponse){dropIssueResponse=false;return route.abort('failed');}
    return respond(receipts.get(command.clientRequestId));
   }
   if(action==='consumables_issue_mutation_command'){
    assert.equal(command.expectedRevision,revision);
    const row=issues.find(item=>item.id===command.issueId);
    assert.ok(row);
    if(command.operation==='CORRECT')row.lines=command.lines;
    else {assert.equal(command.operation,'CANCEL');row.voided=true;}
    return respond({ok:true,receipt:row,server_revision:++revision});
   }
   return route.fulfill({status:400,headers,json:{ok:false,code:'unexpected_fixture_request'}});
  });
  await page.goto('https://appassets.androidplatform.net/');
  assert.equal(await page.evaluate(()=>typeof window.openConsumablesEntry),"function",errors.join("\n"));
  await page.evaluate(()=>openConsumablesEntry('issued'));
  await page.evaluate(()=>consSelectJC('QA-27B'));
  await page.evaluate(()=>consSelectMaterialBrand('paint','brand'));
  await page.locator('#consQty').fill('4');
  await page.locator('button[onclick="consAddLine()"]').click();
  const finish=page.locator('#consFinishBtn');
  await finish.click();
  await page.waitForFunction(()=>!document.querySelector('#consFinishBtn')?.disabled);
  assert.match(alerts.at(-1),/Save not confirmed/);
  assert.match(await page.locator('#consDraftRows').innerText(),/4 Liter/);
  await finish.click();
  await finish.waitFor({state:'detached'});
  assert.deepEqual(issueRequests[0],issueRequests[1]);
  assert.equal(server.consumables.issues.length,1);

  async function balance(expected){
   await page.evaluate(()=>openStockManagement('Painting'));
   const cells=page.locator('[data-id="paint|brand"] .zs-balance-cell');
   await cells.first().waitFor();
   assert.deepEqual((await cells.allTextContents()).slice(1,4),expected.map(n=>n.toFixed(2)+' Liter'));
  }
  async function history(){
   await page.evaluate(()=>{consOpenHistory();consHistorySetTab('issued');});
  }
  await balance([20,4,16]);
  await history();
  answers.push('6','QA correction');
  await page.getByRole('button',{name:'CORRECT ISSUE',exact:true}).click();
  await page.waitForFunction(()=>state.consumables.issues[0]?.lines[0]?.quantity===6);
  await balance([20,6,14]);
  await history();
  answers.push('QA cancellation');
  await page.getByText('More actions',{exact:true}).click();
  await page.getByRole('button',{name:/VOID/}).click();
  await page.waitForFunction(()=>state.consumables.issues[0]?.voided===true);
  await balance([20,0,20]);
  assert.deepEqual(errors,[]);
  console.log(`PASS Chromium ${width}px: assignment, lost-response form retention, replay, correction, cancellation and stock refresh`);
  await page.close();
 }
} finally {
 await browser.close();
}
