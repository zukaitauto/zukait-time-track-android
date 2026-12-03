import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID,webcrypto} from 'node:crypto';
import {JSDOM,VirtualConsole} from 'jsdom';
const html=fs.readFileSync('app/src/main/assets/receptionist.html','utf8');
const sessionSource=fs.readFileSync('app/src/main/assets/receptionist_session.js','utf8');
const receptionSource=fs.readFileSync('app/src/main/assets/v2/features/insurance/reception.js','utf8');
assert.ok(!/cloud_sync|secure_auth|spare_parts|consumables|production_pilot/.test(html));
const user={id:'QA-RC',name:'QA Receptionist',role:'Receptionist',department:'Reception'};
let delivered=false,lost=true,writes=0;
const requests=[],storageReads=[];
const record={rc_no:'RC-QA',revision:2,details:{make:'Toyota',model:'Camry',remarks:'Reception-only observation'},location:'VWC',approval_status:'APPROVED',can_edit:true};
const uuids=[];
async function fetch(url,options){
 const body=JSON.parse(options.body);requests.push(body);
 if(url.endsWith('/staff-auth'))return {ok:true,status:200,json:async()=>({ok:true,user,session_token:'qa-token',must_change:false})};
 assert.ok(['reception','receptionist_delivery_list','receptionist_deliver'].includes(body.action));
 assert.equal(options.headers['x-zukait-session'],'qa-token');
 let result;
 if(body.action==='reception'){
  const op=body.command.operation;
  if(op==='CAPABILITIES')result={ok:true,allowed:true,manager:false};
  else if(op==='MASTER')result={ok:true,companies:[{id:1,name:'QA insurance'}]};
  else if(op==='LIST')result={ok:true,rows:[]};
  else if(op==='GET')result={ok:true,record,insurance:{approval_valid:true,can_prepare:false,can_revoke:false},job_creation:{can_create:!record.job_card},movements:[],audit:[]};
  else throw Error('Unexpected Reception operation '+op);
 }else if(body.action==='receptionist_delivery_list')result={ok:true,rows:[{jobCard:'QA-JC',receptionNo:'RC-QA',vehicle:'Toyota Camry',registration:'QA123',stage:delivered?'DELIVERED':'DELIVERY',delivered,deliveryReady:!delivered,expectedQcRevision:2,expectedVehicleIdentity:'QA-VEHICLE'}]};
 else{
  uuids.push(body.request_id);
  if(delivered&&body.request_id!==uuids[0])return {ok:false,status:409,json:async()=>({ok:false,code:'already_delivered'})};
  if(!delivered){writes++;delivered=true;}
  if(lost){lost=false;throw Error('Connection lost after commit');}
  result={ok:true,duplicate:true,job:{jobCard:'QA-JC',delivered:true}};
 }
 return {ok:true,status:200,json:async()=>result};
}
const errors=[];
async function runtime(saved=[],fetchImpl=fetch){
 const console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e));
 const dom=new JSDOM(html,{url:'https://qa.invalid/receptionist.html',runScripts:'outside-only',virtualConsole:console});const w=dom.window;
 Object.defineProperty(w,'crypto',{value:webcrypto});w.fetch=fetchImpl;w.AbortController=AbortController;w.confirm=()=>true;
 for(const [key,value] of saved)w.localStorage.setItem(key,value);
 if(!saved.length)w.localStorage.setItem('zukait_secure_session_v42',JSON.stringify({user,token:'qa-token'}));
 w.localStorage.setItem('prior-manager-private-cache','PRIVATE-MANAGER-DATA');
 const get=w.Storage.prototype.getItem;w.Storage.prototype.getItem=function(key){storageReads.push(key);return get.call(this,key)};
 const listen=w.addEventListener.bind(w);w.addEventListener=(name,handler,options)=>{if(name!=='load')listen(name,handler,options)};
 w.eval(sessionSource);w.eval(receptionSource);await w.zukaitReceptionist.restore();
 return {dom,w};
}
let {dom,w}=await runtime();
assert.ok(w.document.getElementById('login').classList.contains('hidden'));
assert.equal(w.document.querySelector('#reception-app nav'),null);
const account=w.document.getElementById('reception-account');
const accountToggle=w.document.getElementById('reception-account-toggle');
assert.equal(account.classList.contains('hidden'),false);
assert.equal(account.open,false);
accountToggle.click();
assert.equal(account.open,true);
assert.deepEqual([...account.querySelectorAll('button')].map(button=>button.textContent),['About','Change Password','Sign Out']);
w.document.getElementById('reception-about').click();
assert.equal(w.document.getElementById('reception-about-info').hidden,false);
account.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
assert.equal(account.open,false);
assert.equal(w.document.activeElement,accountToggle);
assert.equal(w.document.querySelector('[data-rc-action="back"]'),null);
assert.equal(w.document.querySelector('[data-rc-action="close"]'),null);
const reopen=w.zukaitReception.open;
w.document.getElementById('workspace').replaceChildren();
w.zukaitReception.open=async()=>{throw Error('QA unavailable')};
await w.closeModal();
assert.equal(w.document.getElementById('workspace').textContent,'Retry Reception Dashboard');
w.zukaitReception.open=reopen;
await w.closeModal();
assert.ok(w.document.getElementById('rc-root'),'Returning to Reception must render the workspace');
// Pending delivery recovery must stay reachable even if the dashboard backend is unavailable.
w.eval(fs.readFileSync('app/src/main/assets/job_type_filter.js','utf8'));
w.eval(fs.readFileSync('app/src/main/assets/reception_dashboard.js','utf8'));
await w.zukaitReceptionDashboard.open({backendAvailable:false});
const deliveryTile=w.document.querySelector('[data-section="vehicle-delivery"]');
assert.ok(deliveryTile);
deliveryTile.click();
assert.ok(w.document.getElementById('reception-delivery-back'));
await w.zukaitReceptionDashboard.home();


await w.zukaitReception.openRecord('RC-QA');
assert.ok(w.document.querySelector('[data-rc-action="back"]'),'Checklist detail offers Back');
assert.equal(w.document.querySelector('[data-rc-action="outcome"]'),null);
assert.equal(w.document.querySelector('[data-rc-action="parts"]'),null);
assert.equal(w.document.querySelector('[data-rc-action="cancel-job"]'),null);
w.document.querySelector('[data-rc-action="insurance"]').click();
assert.ok(w.document.getElementById('rc-create-job'));
assert.equal(w.document.getElementById('rc-approval'),null);
assert.equal(w.document.getElementById('rc-link-estimate'),null);
const cashAmount=w.document.querySelector('#rc-create-job [name="cash_amount"]');
assert.ok(cashAmount,'Receptionist may enter the requested optional job amount');
assert.equal(cashAmount.required,false);assert.equal(cashAmount.value,'');
assert.equal(cashAmount.min,'0');assert.equal(cashAmount.max,'1000000');assert.equal(cashAmount.step,'0.001');
assert.doesNotMatch(w.document.getElementById('workspace').textContent,/Final Invoice Amount|Purchase Amount|PRIVATE-MANAGER-DATA/);
await w.zukaitReceptionist.deliveries();
const body={action:'receptionist_deliver',operation:'DELIVER',jobCard:'QA-JC',expectedQcRevision:2,expectedVehicleIdentity:'QA-VEHICLE',request_id:randomUUID()};
await w.zukaitReceptionist.deliver(body);assert.equal(writes,1);assert.deepEqual(JSON.parse(JSON.stringify(w.zukaitReceptionist.pending())),body);
assert.ok(w.document.getElementById('retry-delivery'));
const saved=Object.entries(w.localStorage);w.me=null;dom.window.close();
({dom,w}=await runtime(saved));await w.zukaitReceptionist.deliveries();
assert.ok(w.document.getElementById('retry-delivery'));
assert.ok(!w.document.getElementById('workspace').textContent.includes('Deliver Vehicle'));
await w.zukaitReceptionist.deliver(w.zukaitReceptionist.pending());
assert.equal(writes,1);assert.deepEqual(uuids,[body.request_id,body.request_id]);assert.equal(w.zukaitReceptionist.pending(),null);
// A server success for a different Job Card must not discard this delivery UUID.
const originalFetch=w.fetch;
w.fetch=async(url,options)=>JSON.parse(options.body)?.action==='receptionist_deliver'
 ? {ok:true,status:200,json:async()=>({ok:true,job:{jobCard:'QA-OTHER',delivered:true}})}
 : originalFetch(url,options);
const mismatch={...body,request_id:randomUUID()};
await w.zukaitReceptionist.deliver(mismatch);
assert.equal(w.zukaitReceptionist.pending()?.request_id,mismatch.request_id,'Mismatched success cannot clear journal');
assert.match(w.document.getElementById('message').textContent,/not confirmed for this Job Card/);
w.fetch=originalFetch;
const confirmedTestKey='zukait_receptionist_delivery_v1:https://pjknotnjkufadqavcmii.supabase.co/functions/v1/:QA-RC';
w.localStorage.removeItem(confirmedTestKey); // QA-only mock cleanup after asserting retention.
// No request starts when storage cannot preserve its identity.
const set=w.Storage.prototype.setItem;w.Storage.prototype.setItem=function(key,value){if(key.startsWith('zukait_receptionist_delivery_v1:'))throw Error('Storage unavailable');return set.call(this,key,value)};
const before=uuids.length;await w.zukaitReceptionist.deliver({...body,request_id:randomUUID()});assert.equal(uuids.length,before);
w.Storage.prototype.setItem=set;
Object.defineProperty(w.navigator,'onLine',{configurable:true,value:false});
const offlineBefore=requests.length,offline={...body,request_id:randomUUID()};await w.zukaitReceptionist.deliver(offline);assert.equal(requests.length,offlineBefore);assert.deepEqual(JSON.parse(JSON.stringify(w.zukaitReceptionist.pending())),offline);
Object.defineProperty(w.navigator,'onLine',{configurable:true,value:true});await w.zukaitReceptionist.deliver(w.zukaitReceptionist.pending());assert.ok(w.zukaitReceptionist.pending(),'An already-delivered response is not proof that this UUID was committed');
const key='zukait_receptionist_delivery_v1:https://pjknotnjkufadqavcmii.supabase.co/functions/v1/:QA-RC';
assert.deepEqual(JSON.parse(JSON.stringify(w.zukaitReceptionist.pending())),offline,'An already-delivered response must preserve an unmatched UUID for reconciliation');
w.localStorage.setItem(key,'broken');
const corruptionBefore=requests.length;await w.zukaitReceptionist.deliver({...body,request_id:randomUUID()});assert.equal(requests.length,corruptionBefore);assert.equal(w.localStorage.getItem(key),'broken');
// Real Receptionist source in a fresh JSDOM runtime must preserve the exact
// request body and UUID when the server committed but transport confirmation
// was lost, malformed, or missing its required Job Card identity.
async function verifyRestartRecovery(fault) {
 const job='QA-RECOVERY-'+fault.toUpperCase();
 let committed=false,writes=0;
 const deliveryRequests=[];
 const transport=async(url,options)=>{
  const body=JSON.parse(options.body);
  if(body.action==='receptionist_delivery_list')
   return {ok:true,status:200,json:async()=>({ok:true,rows:[{
    jobCard:job,receptionNo:'RC-'+job,vehicle:'Toyota Camry',
    registration:'QA-ONLY',delivered:committed,deliveryReady:!committed,
    stage:committed?'DELIVERED':'DELIVERY',
    expectedQcRevision:2,expectedVehicleIdentity:'QA-VEHICLE-'+job
   }]})};
  if(body.action!=='receptionist_deliver')return fetch(url,options);
  deliveryRequests.push(body);
  if(!committed){
   writes++;committed=true; // Server committed before the response fault.
   if(fault==='lost')throw Error('Lost HTTP response after server commit');
   if(fault==='truncated')
    return {ok:true,status:200,json:async()=>{throw SyntaxError('Truncated success JSON')}};
   if(fault==='nojob')
    return {ok:true,status:200,json:async()=>({ok:true,job:{delivered:true}})};
  }
  return {ok:true,status:200,json:async()=>({ok:true,duplicate:true,job:{jobCard:job,delivered:true}})};
 };
 let page=await runtime([],transport);
 const command={action:'receptionist_deliver',operation:'DELIVER',jobCard:job,
  expectedQcRevision:2,expectedVehicleIdentity:'QA-VEHICLE-'+job,request_id:randomUUID()};
 await page.w.zukaitReceptionist.deliver(command);
 assert.equal(writes,1,fault+' server committed once');
 assert.equal(deliveryRequests.length,1,fault+' first transmission');
 assert.deepEqual(JSON.parse(JSON.stringify(page.w.zukaitReceptionist.pending())),command,
  fault+' should preserve original UUID and complete request body');
 assert.ok(page.w.document.getElementById('retry-delivery'),
  fault+' unconfirmed delivery must display a retry button');
 assert.notEqual(page.w.document.getElementById('message').textContent,'',
  fault+' must not show an optimistic success');
 const savedState=Object.entries(page.w.localStorage);
 page.dom.window.close();
 // No saved request may replay merely because the real client script loads
 // in a second page; only an explicit user retry can send the original UUID.
 page=await runtime(savedState,transport);
 assert.equal(deliveryRequests.length,1,fault+' load/restore must not auto-send');
 assert.deepEqual(JSON.parse(JSON.stringify(page.w.zukaitReceptionist.pending())),command,
  fault+' restart must load the same request');
 await page.w.zukaitReceptionist.deliver(page.w.zukaitReceptionist.pending());
 assert.equal(deliveryRequests.length,2,fault+' one explicit confirmation retry');
 assert.deepEqual(deliveryRequests.map(x=>x.request_id),[command.request_id,command.request_id],
  fault+' must reuse the original UUID');
 assert.equal(writes,1,fault+' exact retry must not duplicate server delivery');
 assert.equal(page.w.zukaitReceptionist.pending(),null,fault+' confirmed replay clears journal');
 assert.equal(Object.keys(page.w.localStorage).some(k=>k.startsWith('zukait_receptionist_delivery_v1:')),false,
  fault+' must not leave a second delivery journal');
 page.dom.window.close();
}
for(const fault of ['lost','truncated','nojob'])await verifyRestartRecovery(fault);

assert.ok(!storageReads.includes('prior-manager-private-cache'));
assert.ok(!requests.some(r=>['load','save','qc_delivery'].includes(r.action)));
w.me=null;dom.window.close();assert.deepEqual(errors,[]);
console.log('Receptionist client DOM: dedicated role UI, lost/truncated/missing-confirmation response journal recovery across fresh runtime, exact UUID replays, no optimistic success, offline storage safety and no duplicate deliveries passed.');
