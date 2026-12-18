import fs from "node:fs";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
const html='<div id="managerView"></div><div id="supervisorView" class="hidden"></div><div id="employeeView" class="hidden"></div><div id="modal"></div>';
const dom=new JSDOM(html,{url:"https://qa.invalid",runScripts:"outside-only"});
const w=dom.window,commands=[];w.me={id:"QA-MGR",name:"QA Manager",role:"Manager"};
w.zukaitAuth={getToken:()=>"QA-EXISTING-MANAGER-TOKEN"};
w.openModal=text=>w.document.getElementById("modal").innerHTML=text;
w.closeModal=()=>w.document.getElementById("modal").replaceChildren();
let promise="";
w.fetch=async(_url,args)=>{
 assert.equal(args.headers["x-zukait-session"],"QA-EXISTING-MANAGER-TOKEN");
 const body=JSON.parse(args.body);commands.push(body);
 let res={ok:true};
 if(body.action==="reception"&&body.command.operation==="CAPABILITIES")res={ok:true,allowed:true,manager:true};
 if(body.action==="reception"&&body.command.operation==="MASTER")res={ok:true,companies:[]};
 if(body.action==="reception"&&body.command.operation==="LIST")res={ok:true,rows:[]};
 if(body.action==="vehicle_model_index"){
  const rows=body.kind==="makes"?[{key:"TOYOTA",label:"TOYOTA"}]:body.kind==="models"?[{key:"CAMRY",label:"CAMRY"}]:body.kind==="vehicles"?[{vehicle_id:"qa-vehicle-one",registration_key:"32621M",registration_display:"32621-M",make:"Toyota",model:"Camry",year:2012}]:body.kind==="parts"?[{list_no:"PL0082",registration_display:"32621-M",year:2012}]:[{name:"Bumper",price:85}];
  if(["vehicles","parts","detail"].includes(body.kind)){assert.equal(body.make,"TOYOTA");assert.equal(body.model,"CAMRY");}
  res={ok:true,available:true,has_more:false,rows};
 }
 if(body.action==="vehicle_master_search"){
  assert.equal(body.registration,"32621");assert.equal(body.page,0);
  res={ok:true,available:true,candidates:[
   {vehicle_id:"qa-vehicle-one",registration_key:"32621M",registration_display:"32621-M",make:"Toyota",model:"Camry",year:2024,identity_status:"VIN_VERIFIED",vin_last4:"1234",visits:2},
   {vehicle_id:"qa-vehicle-two",registration_key:"32621AA",registration_display:"32621-AA",make:"Nissan",model:"Patrol",identity_status:"PROVISIONAL",visits:1}
  ]};
 }
 if(body.action==="vehicle_master_profile"){
  assert.equal(body.vehicle_id,"qa-vehicle-one");assert.equal(body.registration,"32621M");
  res={ok:true,available:true,vehicle:{vehicle_id:"qa-vehicle-one",registration_key:"32621M",registration_display:"32621-M",make:"Toyota",model:"Camry",year:2012,vin:"QA123456789000000",identity_status:"VIN_VERIFIED",customer:"QA Customer",contact:"90000000"}};
 }
 if(body.action==="vehicle_master_history"){
  assert.equal(body.vehicle_id,"qa-vehicle-one");
  const rows=body.section==="ownership"?[{customer_id:"qa-customer",customer_name:"QA Owner",valid_from:"2026-10-01",valid_until:null}]:
   [{source_kind:body.section==="checklists"?"RECEPTION":"JOB_CARD",source_id:body.section==="checklists"?"RC0012":"JC120",job_type:"CASH",job_card:"JC120",registration_display:"QA 123",recorded_at:"2026-11-25T08:00:00Z",visit_contact:"QA Visit Contact"}];
  res={ok:true,available:true,vehicle:{vehicle_id:"qa-vehicle-one",make:"Toyota",model:"Camry",year:2024,identity_status:"VIN_VERIFIED"},rows,has_more:body.section==="repairs"&&body.page===0};
 }
 if(body.action==="customer_master_search"){
  assert.equal(body.query,"QA Customer");assert.equal(body.source,"direct-jobs");assert.equal(body.page,0);
  res={ok:true,available:true,has_more:false,rows:[{customer:"QA Customer",mobile:"90000000",vehicle:"Toyota Camry 2024",registration:"QA 123",job_card:"JC120"}]};
 }
 if(body.action==="reception_dashboard"){
  const row={rc_no:"RC0012",sequence_no:12,job_card:"JC120",vehicle:"Toyota Camry 2024",
   registration:"QA 123",customer:"QA Customer",mobile:"90000000",job_type:"INSURANCE",received_date:"2026-10-10",created_date:"2026-10-10",
   promise_date:promise,delivered_date:"",location:"VIW",status:"Open",delivered:false};
  res={ok:true,counts:{checklists:1,jobs:1,waiting:0,"vwc-checklists":0,"vwc-jobs":0,vwc:0,
   approved:0,ready:0,delivered:0,followup:1,no_promise_date:promise?0:1},
   section:body.section,rows:[row],page_size:50,total:1};
 }
 if(body.action==="reception_promise_date"){
   assert.equal(body.job_card,"JC120");assert.equal(body.expected_promise_date,"");
   assert.equal(body.promise_date,"2026-10-15");promise=body.promise_date;
   res={ok:true,promise_date:promise,job_card:"JC120"};
 }
 return {ok:true,json:async()=>structuredClone(res)};
};
Object.defineProperty(w.crypto,"randomUUID",{configurable:true,value:()=> "f474101c-73a4-4c0b-930d-5aa5cd6feb64"});
w.eval(fs.readFileSync("app/src/main/assets/v2/features/insurance/reception.js","utf8"));
w.eval(fs.readFileSync("app/src/main/assets/job_type_filter.js","utf8"));
w.eval(fs.readFileSync("app/src/main/assets/reception_dashboard.js","utf8"));
const settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
await w.zukaitReception.open();await settle();
let buttons=w.document.querySelectorAll("#rc-root [data-rdb=tile]");
assert.equal(buttons.length,16,"Reception home includes the authorized Estimate launcher and retains all existing work cards");
assert.ok([...buttons].some(b=>b.dataset.section==='estimate'&&b.textContent.includes('Estimate')),"Estimate tile must remain visible");
assert.deepEqual([...buttons].slice(-3).map(b=>b.dataset.section),["followup","vehicle-master","customer-master"],"Both masters follow Delivery Follow-up");
for(const [i,name] of ["Create Checklist","Create Job Card","Checklist List","Job Card List","Approval Waiting Insurance",
"Vehicle With Customer","Approved Vehicles","Ready to Deliver","Delivered Vehicle List","Delivery Follow-up"].entries())
 assert.ok([...buttons].some(b=>b.textContent.includes(name)),name+" label missing");
const click=async(selector)=>{const b=w.document.querySelector(selector);assert.ok(b,selector);b.click();await settle();};
for(const key of ["vehicle-master","customer-master"]){
 const before=commands.length;
 await click('#rc-root [data-rdb=tile][data-section='+key+']');
 assert.equal(commands.length,before,"Master must not query until search submitted");
 const form=w.document.querySelector("#rdb-master-search");assert.ok(form);
 const submit=async q=>{form.elements.query.value=q;form.dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await settle();};
 await submit("Q");assert.equal(commands.length,before,"Reject short query without API traffic");
 await submit(key==="vehicle-master"?"32621":"QA Customer");
 assert.equal(commands.length,before+1,"One explicit search makes one request");
 const result=w.document.querySelector("#rdb-master-results");
 if(key==="vehicle-master"){
  assert.equal(commands.at(-1).action,"vehicle_master_search");
  assert.match(result.textContent,/Camry/);assert.match(result.textContent,/Patrol/);assert.match(result.textContent,/32621-M/);assert.match(result.textContent,/32621-AA/);
  assert.match(result.textContent,/VIN verified/);assert.match(result.textContent,/Identity not verified/);
  assert.equal(result.querySelectorAll("article").length,2,"A reused plate retains both physical candidates");
  await click('[data-rdb="vehicle-history"][data-id="qa-vehicle-one"]');
  assert.equal(commands.at(-1).action,"vehicle_master_profile");
  assert.match(w.document.querySelector("#rdb-history-summary").textContent,/32621-M/);
  assert.match(w.document.querySelector("#rdb-history-summary").textContent,/QA123456789000000/);
  assert.match(w.document.querySelector("#rdb-history-summary").textContent,/QA Customer/);
  assert.match(w.document.querySelector("#rdb-history-summary").textContent,/90000000/);
  await click('#rdb-history-open');
  let openedJob="";w.zukaitJobEdit={view:(no)=>{openedJob=no;}};
  await click('[data-rdb="history-job"][data-job="JC120"]');assert.equal(openedJob,"JC120");
  assert.equal(commands.at(-1).section,"repairs");assert.match(w.document.querySelector("#rdb-history-results").textContent,/JC120/);
  assert.doesNotMatch(w.document.querySelector("#rdb-history-summary").textContent,/Patrol/);
  await click('[data-rdb="history-next"]');assert.equal(commands.at(-1).page,1);
  await click('[data-rdb="history-tab"][data-tab="checklists"]');assert.equal(commands.at(-1).section,"checklists");assert.match(w.document.querySelector("#rdb-history-results").textContent,/RC0012/);
  await click('[data-rdb="history-tab"][data-tab="registrations"]');assert.match(w.document.querySelector("#rdb-history-results").textContent,/QA 123/);
  await click('[data-rdb="history-tab"][data-tab="ownership"]');assert.match(w.document.querySelector("#rdb-history-results").textContent,/QA Owner/);
  await click('[data-rdb="history-back"]');assert.equal(commands.at(-1).action,"vehicle_master_profile");await click('[data-rdb="history-back"]');assert.equal(commands.at(-1).action,"vehicle_master_search");assert.equal(w.document.querySelectorAll("#rdb-master-results article").length,2);
 }else{
  assert.equal(commands.at(-1).action,"customer_master_search");
  assert.equal(commands.at(-1).query,"QA Customer");
  assert.equal(commands.at(-1).source,"direct-jobs");
  assert.match(result.textContent,/QA Customer/);assert.match(result.textContent,/90000000/);
  assert.match(result.textContent,/JC120/);
 }
 await click('#rc-root [data-rdb=back-dashboard]');
}

// Model index uses the selective server route, including single/range and price-only detail.
const modelSearchStart=commands.length;
await click('#rc-root [data-rdb=tile][data-section=vehicle-master]');
await click('[data-rdb="model-index"]');assert.equal(commands.at(-1).kind,"makes");
const setModel=async(id,value)=>{const el=w.document.getElementById(id);el.value=value;el.dispatchEvent(new w.Event("change",{bubbles:true}));await settle();};
await setModel("rdb-model-make","TOYOTA");assert.equal(commands.at(-1).kind,"models");
await setModel("rdb-model-model","CAMRY");await setModel("rdb-model-from","2012");
await click('[data-rdb="model-vehicles"]');assert.equal(commands.at(-1).from,2012);assert.equal(commands.at(-1).to,2012);
assert.match(w.document.querySelector("#rdb-model-results").textContent,/32621-M/);
await click('[data-rdb="model-vehicle"]');assert.equal(commands.at(-1).action,"vehicle_master_profile");
await click('[data-rdb="history-back"]');assert.equal(commands.at(-1).kind,"vehicles");
await setModel("rdb-model-mode","range");await setModel("rdb-model-to","2015");
await click('[data-rdb="model-parts"]');assert.equal(commands.at(-1).to,2015);assert.match(w.document.querySelector("#rdb-model-results").textContent,/PL0082/);
await click('[data-rdb="model-part"]');assert.equal(commands.at(-1).list,"PL0082");
assert.match(w.document.querySelector("#rdb-model-results").textContent,/Bumper/);assert.match(w.document.querySelector("#rdb-model-results").textContent,/85\.000/);
assert.equal(w.document.querySelectorAll("#rdb-model-results th").length,3);
assert.ok(commands.slice(modelSearchStart).every(c=>["vehicle_model_index","vehicle_master_profile"].includes(c.action)),"Model Index must not fetch shared snapshot or unrelated data");
await click('#rc-root [data-rdb=back-dashboard]');

// A pending master response must not render after the signed-in account or token changes.
await click('#rc-root [data-rdb=tile][data-section=customer-master]');
const savedAction=w.zukaitReception.action;
let finishLookup;w.zukaitReception.action=body=>body.action==="customer_master_search"?new Promise(resolve=>finishLookup=resolve):savedAction(body);
const staleForm=w.document.querySelector("#rdb-master-search");
staleForm.elements.query.value="Private QA";
staleForm.dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));
await settle();assert.equal(typeof finishLookup,"function");
w.zukaitAuth={getToken:()=>"DIFFERENT-SESSION"};
finishLookup({ok:true,available:true,rows:[{customer:"Private QA",mobile:"99999999"}]});
await settle();
assert.doesNotMatch(w.document.querySelector("#rdb-master-results").textContent,/Private QA|99999999/);
w.zukaitReception.action=savedAction;w.zukaitAuth={getToken:()=>"QA-EXISTING-MANAGER-TOKEN"};
await click('#rc-root [data-rdb=back-dashboard]');
const savedActor=w.me;w.me={id:"QA-EMP",role:"Employee"};
await assert.rejects(()=>w.zukaitReceptionDashboard.choose("customer-master"),/Reception access required/);
w.me=savedActor;
const headings={checklists:"Checklist List",jobs:"Job Card List",waiting:"Approval Waiting Insurance",
 vwc:"Vehicle With Customer",approved:"Approved Vehicles",ready:"Ready to Deliver",
 delivered:"Delivered Vehicle List",followup:"Delivery Follow-up"};
for(const [key,name] of Object.entries(headings)){
 await click('#rc-root [data-rdb=tile][data-section='+key+']');
 assert.match(w.document.querySelector(".rc-topbar h3").textContent,new RegExp(name));
 assert.equal(w.document.querySelectorAll("[data-rdb=tile]").length,0,key+" should open a dedicated page, not show the dashboard above its list");
 assert.equal(w.document.querySelector("#rdb-results")!==null,true,key+" needs its list content");
 assert.equal(commands.at(-1).section,key==="vwc"?"vwc-checklists":key);
 if(key==="vwc")assert.equal(w.document.querySelectorAll("[data-rdb=vwc]").length,2,"VWC has two separate lists");
 await click('#rc-root [data-rdb=back-dashboard]');
 assert.equal(w.document.querySelectorAll("[data-rdb=tile]").length,16,key+" Back restores all sixteen cards including Estimate");
}
await click('#rc-root [data-rdb=tile][data-section=jobs]');
assert.equal(w.document.querySelectorAll(".rdb-job-table tbody tr").length,1,"Job Card list renders a row in the current table layout");
assert.equal(w.document.querySelector("#rdbJobType [aria-pressed=true]").dataset.zjt,"all");
for(const kind of ["insurance","cash","all"]){const before=commands.length;await click(`#rdbJobType [data-zjt=${kind}]`);assert.equal(commands.length,before+1,"One explicit Reception filter request");assert.equal(commands.at(-1).company_filter,kind);assert.equal(commands.at(-1).page,0);assert.equal(w.document.querySelector("#rdbJobType [aria-pressed=true]").dataset.zjt,kind);}
const beforeRepeat=commands.length;await click("#rdbJobType [data-zjt=all]");assert.equal(commands.length,beforeRepeat,"Repeated selected filter sends no request");
assert.equal(w.document.querySelector('.rdb-location').textContent,'VIG');
assert.equal(w.document.querySelector('.rdb-job-table [data-rdb="vehicle-location"]'),null,'duplicate list location action is removed');
assert.ok(w.document.querySelector('.rdb-location').classList.contains('rdb-vig'));
assert.equal(commands.at(-1).action,'reception_dashboard','Location badges must not write or rename stored location codes');
await w.zukaitReceptionDashboard.showJobs();
await settle();
assert.match(w.document.querySelector(".rc-topbar h3").textContent,/Job Card List/);
assert.equal(commands.at(-1).action,"reception_dashboard");
assert.equal(commands.at(-1).section,"jobs","Job Card intake should re-fetch newest server Job Card List");
assert.equal(w.document.querySelectorAll(".rdb-job-table tbody tr").length,1,"Refreshed table should render without duplicated rows");
assert.equal(w.document.querySelector("#rc-root [data-rdb-promise]")?.value,"");
let viewedJob='',returnedFilter='';
w.zukaitJobEdit={view:async(no,options)=>{viewedJob=no;w.openModal('<section>Job Card Detail</section>');await options.onBack();returnedFilter=w.document.querySelector('[data-rdb-filter=search]').value}};
const searchInput=w.document.querySelector('[data-rdb-filter=search]');searchInput.value='JC120';searchInput.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
assert.equal(w.document.querySelector('[data-rdb=open]').textContent,'View','Linked Job Card must not route to Open Checklist');
assert.equal(w.document.querySelector('[data-rdb=open]').dataset.rc,'');await click('#rc-root [data-rdb=open]');assert.equal(viewedJob,'JC120');assert.equal(returnedFilter,'JC120','Back from full view retains the Job Card list filter');
const input=w.document.querySelector("#rc-root [data-rdb-promise]");
input.value="2026-10-15";
await click('#rc-root [data-rdb=promise]');
assert.equal(promise,"2026-10-15");
assert.equal(commands.filter(x=>x.action==="reception_promise_date").length,1);
assert.equal(w.document.querySelector("#rc-root [data-rdb-promise]")?.value,"2026-10-15");
await click('#rc-root [data-rc-action=back]');
assert.equal(w.document.querySelectorAll('[data-rdb=tile]').length,16,"Header Back restores Reception dashboard including Estimate");
await click('#rc-root [data-rdb=tile][data-section=followup]');
assert.equal(w.document.querySelectorAll('.rdb-followup-table tbody tr').length,1,'Delivery Follow-up is one row per vehicle');
assert.equal(w.document.querySelectorAll('#rdb-results .rdb-row').length,0,'Delivery Follow-up must not render large cards');
assert.match(w.document.querySelector('.rdb-followup-table tbody tr').textContent,/Toyota Camry 2024/);
assert.ok(w.document.querySelector('.rdb-followup-table [data-rdb-promise="JC120"]'),'Promise Date remains editable within row');
assert.ok(w.document.querySelector('.rdb-followup-table [data-rdb="promise"]'),'Promise Date Save action remains');
assert.ok(w.document.querySelector('.rdb-followup-table [data-rdb="open"]'),'View Job Card retained');
assert.ok(w.document.querySelector('.rdb-followup-table [data-rdb="edit-job"]'),'Edit Job Card retained');
const from=w.document.querySelector("[data-rdb-filter=from]");from.value="2026-10-10";
from.dispatchEvent(new w.Event("change",{bubbles:true}));await settle();
const to=w.document.querySelector("[data-rdb-filter=to]");to.value="2026-10-15";
to.dispatchEvent(new w.Event("change",{bubbles:true}));await settle();
assert.ok(commands.some(x=>x.action==="reception_dashboard"&&x.section==="followup"&&x.from==="2026-10-10"&&x.to==="2026-10-15"));
await click('#rc-root [data-rdb=back-dashboard]');
await click('#rc-root [data-rdb=tile][data-section=create-job]');
assert.ok(w.document.querySelector("#rc-direct-job"));
assert.ok(w.document.querySelector('#rc-direct-job input[name=promise_date]'),"Manager has optional date at JC creation");
await w.zukaitReception.open();await settle();
await click('#rc-root [data-rdb=tile][data-section=new]');
assert.ok(w.document.querySelector("#rc-form"),"New checklist launches existing server workflow");
// Real production-like Phase 1 response must retain the ten-card layout.
w.zukaitReceptionForceBackendProbe=true;
w.zukaitAuth={getToken:()=>"PHASE1-SESSION"};
const phase1Requests=[];
w.fetch=async(_url,args)=>{
 const body=JSON.parse(args.body);phase1Requests.push(body);
 if(body.action==="reception_dashboard")return {ok:false,json:async()=>({ok:false,code:"unsupported_action"})};
 assert.equal(body.action,"reception","No Phase 2 mutation can be sent in compatibility mode");
 const c=body.command;
 const result=c.operation==="CAPABILITIES"?{allowed:true,manager:true}:c.operation==="MASTER"?{companies:[{id:1,name:"Existing Insurer"}]}:c.operation==="LIST"?{rows:[]}:{};
 return {ok:true,json:async()=>({ok:true,...result})};
};
await w.zukaitReception.open();await settle();
buttons=w.document.querySelectorAll("#rc-root [data-rdb=tile]");
assert.equal(buttons.length,16,"Production Phase 1 must retain all tiles including the Estimate launcher");
assert.ok([...buttons].some(b=>b.textContent.includes("Delivery Follow-up")));
assert.equal(w.document.querySelectorAll("#rdb-results").length,0,"Unavailable data must not appear as an empty list");
assert.ok([...w.document.querySelectorAll('.rdb-count')].every(x=>x.textContent===''),"No invented counts");
const probeCount=phase1Requests.length;
for(const key of ['create-job','jobs','waiting','vwc','approved','ready','delivered','followup','vehicle-master','customer-master']){
 await click('#rc-root [data-rdb=tile][data-section='+key+']');
 assert.match(w.document.querySelector('#rdb-unavailable').textContent,/needs the Reception server update/);
}
assert.equal(phase1Requests.length,probeCount,"Unavailable sections never call unsupported endpoints");
await assert.rejects(()=>w.zukaitReceptionDashboard.savePromise('JC120','2026-10-15',''),/server update/);
await click('#rc-root [data-rdb=tile][data-section=checklists]');
assert.equal(w.document.querySelector('.rc-topbar h3').textContent,'Checklist List');
await click('#rc-root [data-rc-action=back]');
assert.equal(w.document.querySelectorAll('#rc-root [data-rdb=tile]').length,16,"Back from list restores Reception dashboard");
await click('#rc-root [data-rdb=tile][data-section=new]');
assert.ok(w.document.querySelector('#rc-form'));
assert.equal(w.document.querySelectorAll('#rc-form option[value=CASH]').length,0);
await click('#rc-root [data-rc-action=back]');
assert.equal(w.document.querySelectorAll('#rc-root [data-rdb=tile]').length,16,"Back from intake restores Reception dashboard");
assert.equal(phase1Requests.filter(x=>x.action==='reception_dashboard').length,1,"Only the read-only capability probe runs");
dom.window.close();
console.log("Reception dashboard UI: sixteen Manager tiles, Manager session reuse, category list, date-range filtering, optional Job Card promise field and confirmed promise save passed.");
