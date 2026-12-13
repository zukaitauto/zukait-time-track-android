import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {jobEditTransition,jobEditProjection,preserveJobEditAuthority,optionalJobAmount,jobFieldEditBaseline} from '../supabase/functions/workshop-api/job_edit_rules.js';
import {preserveQcAuthority,qcTransition} from '../supabase/functions/workshop-api/qc_delivery_rules.js';
const clone=structuredClone;
const initial={jobs:[{no:'JC1',make:'Toyota',model:'Camry',reg:'123',jobType:'Credit',amount:null,notes:''}],assign:[{id:'a',job:'JC1',emp:'e',completed:true}],sessions:[],consumables:{actuals:[{id:'material'}]}};
const request={jobCard:'JC1',expectedEditRevision:0,patch:{amount:'12.345',notes:'Customer estimate'},reason:'Agreed initial amount'};
for(const role of ['Manager','Supervisor','Receptionist']){
 const actor={id:'u',role},r=jobEditTransition(initial,actor,request,1);assert.equal(r.ok,true);assert.equal(r.job.amount,12.345);assert.equal(r.job.editRevision,1);assert.deepEqual(r.data.assign,initial.assign);assert.deepEqual(r.data.consumables,initial.consumables);assert.deepEqual(initial.jobs[0].amount,null);
 assert.equal(jobEditTransition(r.data,actor,request,2).code,'job_edit_conflict');
 const stale=clone(initial);preserveJobEditAuthority(stale,r.data,actor);assert.equal(stale.jobs[0].amount,12.345);
 const delivered=clone(initial);delivered.jobs[0].delivered=true;delivered.jobs[0].status='Delivered';
 const d=jobEditTransition(delivered,actor,request,2);assert.equal(d.ok,role==='Manager');if(role!=='Manager')assert.equal(d.code,'job_edit_manager_required');
 const forged=clone(delivered);forged.jobs[0].delivered=false;forged.jobs[0].model='Forged';forged.jobs[0].amount=1;
 preserveJobEditAuthority(forged,delivered,actor);if(role!=='Manager'){assert.equal(forged.jobs[0].delivered,true);assert.equal(forged.jobs[0].model,'Camry');assert.equal(forged.jobs[0].amount,null);}
 for(const amount of ['',null,0,'0','1000000','1.001'])assert.equal(jobEditTransition(initial,actor,{...request,patch:{amount}},1).ok,true);
 for(const amount of [-1,'1e3','NaN',Infinity,1000001,'0.0001',{},true])assert.equal(jobEditTransition(initial,actor,{...request,patch:{amount}},1).code,'job_edit_invalid_amount');
}
for(const role of ['Employee','Purchaser','Denter'])assert.equal(jobEditTransition(initial,{id:'u',role},request,1).code,'job_edit_forbidden');
// Directly created job cards have no linked Reception Checklist. Supervisor
// identity edits must not be rejected as linked-identity changes.
const direct=clone(initial);direct.jobs[0].directReceptionJob=true;
for(const role of ['Supervisor','Receptionist']){
 const changed=jobEditTransition(direct,{id:'u',role},{...request,patch:{vin:'JTEBU11F4GK233167',customer:'Updated Customer'}},1);
 assert.equal(changed.ok,true,'direct job should be editable by '+role);
 assert.equal(changed.job.vin,'JTEBU11F4GK233167');
 assert.equal(changed.job.customer,'Updated Customer');
}
const linked=clone(initial);linked.jobs[0].receptionNo='RC1';
assert.equal(jobEditTransition(linked,{id:'u',role:'Supervisor'},{...request,patch:{model:'Corolla'}},1).code,'job_edit_linked_identity');
assert.equal(jobEditTransition(linked,{id:'u',role:'Receptionist'},request,1).ok,true);
for(const type of ['Cash','Credit','Insurance']){
 const invoiced=clone(initial);Object.assign(invoiced.jobs[0],{jobType:type,amount:20,finalInvoiceAmount:20,invoiceDate:'2026-10-11',financialAudit:[]});
 assert.equal(jobEditTransition(invoiced,{id:'u',role:'Manager'},request,1).code,'job_edit_invoice_authoritative');
 const stale=clone(invoiced);stale.jobs[0].amount=1;preserveJobEditAuthority(stale,invoiced,{id:'u',role:'Manager'});preserveQcAuthority(stale,invoiced,{id:'u',role:'Manager'});assert.equal(stale.jobs[0].amount,20);
}
assert.equal(optionalJobAmount('1.001').value,1.001);
const dom=new JSDOM('<div id="modal"></div>',{url:'https://qa.invalid',runScripts:'outside-only'}),w=dom.window;
let data=clone(initial),calls=[],messages=[];w.me={id:'u',role:'Receptionist'};w.zukaitAuth={getToken:()=> 'qa'};w.openModal=h=>w.document.getElementById('modal').innerHTML=h;w.closeModal=()=>{};w.alert=m=>messages.push(m);w.zukaitReceptionDashboard={showJobs:async()=>{}};
w.fetch=async(_url,args)=>{const body=JSON.parse(args.body);calls.push(body);const r=body.operation==='GET'?{ok:true,job:jobEditProjection(data.jobs[0]),invoice_locked:data.jobs[0].finalInvoiceAmount!=null}:jobEditTransition(data,w.me,body,1);if(r.data)data=r.data;return {ok:r.ok,status:r.ok?200:403,json:async()=>r};};
w.eval(fs.readFileSync('app/src/main/assets/job_card_edit.js','utf8'));
await w.zukaitJobEdit.open('JC1');assert.match(w.document.body.innerHTML,/Cash Amount/);w.document.getElementById('jce-amount').value='30.125';w.document.getElementById('jce-reason').value='Customer agreed';await w.zukaitJobEdit.save();assert.equal(data.jobs[0].amount,30.125);assert.equal(calls.at(-1).action,'job_card_edit');
// Regression: a capitalized Job Type from stored data must not become a
// spurious edit when Reception saves a VIN on a Cash Job Card.
data.jobs[0].jobType='CASH';
await w.zukaitJobEdit.open('JC1');
w.document.getElementById('jce-vin').value='WP0ZZZ98ZFK181382';
w.document.getElementById('jce-reason').value='Confirm the VIN';
await w.zukaitJobEdit.save();
assert.equal(data.jobs[0].vin,'WP0ZZZ98ZFK181382');
assert.deepEqual(calls.at(-1).patch,{vin:'WP0ZZZ98ZFK181382'},'VIN edit must not include an unchanged Job Type');
// A linked checklist also must never acquire a spurious Job Type edit.
data.jobs[0].receptionNo='RC-QA-LINKED';
await w.zukaitJobEdit.open('JC1');
assert.equal(w.document.getElementById('jce-jobType').disabled,true);
w.document.getElementById('jce-notes').value='Updated job notes';
w.document.getElementById('jce-reason').value='Correct notes';
await w.zukaitJobEdit.save();
assert.equal(data.jobs[0].notes,'Updated job notes');
assert.deepEqual(calls.at(-1).patch,{notes:'Updated job notes'});
data.jobs[0].delivered=true;await w.zukaitJobEdit.open('JC1');assert.match(messages.at(-1),/Only Manager/);
w.me.role='Manager';data.jobs[0].finalInvoiceAmount=30.125;await w.zukaitJobEdit.open('JC1');assert.equal(w.document.getElementById('jce-amount').readOnly,true);
dom.window.close();console.log('Job Card edit: server role matrix, delivered/stale/forged writes, optional amounts, linked identity, invoice locks, preserved work, and Reception UI passed.');

// The Manager page can edit linked identity, the creation date, allocated time,
// and finalized amount together while preserving actual sessions and QC results.
const fullData=clone(initial);Object.assign(fullData.jobs[0],{receptionNo:'RC-FULL',delivered:true,createdAt:1000,finalInvoiceAmount:20,amount:20,invoiceDate:'2026-10-11',qcWorkflow:{revision:3,painting:{result:'PASS'},history:[]}});fullData.assign[0].suggested=60;
const fullRequest={...request,operation:'FULL_EDIT',expectedJob:clone(fullData.jobs[0]),expectedAssignments:[{id:'a',suggested:60}],patch:{model:'Corolla',createdAt:2000,amount:30.125},allocations:[{id:'a',minutes:90}]};
const fullResult=jobEditTransition(fullData,{id:'m',role:'Manager'},fullRequest,100);
assert.equal(fullResult.ok,true);assert.equal(fullResult.job.model,'Corolla');assert.equal(fullResult.job.createdAt,2000);assert.equal(fullResult.job.amount,30.125);assert.equal(fullResult.job.finalInvoiceAmount,30.125);assert.equal(fullResult.job.invoiceAmount,30.125);assert.equal(fullResult.job.invoiceDate,'2026-10-11');assert.equal(fullResult.job.financialAudit[0].reason,fullRequest.reason);assert.deepEqual(fullResult.job.qcWorkflow.painting,fullData.jobs[0].qcWorkflow.painting);assert.equal(fullResult.data.assign[0].suggested,90);assert.deepEqual(fullResult.data.sessions,fullData.sessions);assert.equal(fullData.assign[0].suggested,60);
assert.equal(jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,expectedJob:{...fullRequest.expectedJob,model:'Changed'}},100).code,'job_edit_conflict');
assert.equal(jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,allocations:[{id:'other',minutes:90}]},100).code,'job_edit_invalid_fields');
assert.equal(jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,expectedAssignments:[]},100).code,'job_edit_conflict');
console.log('Manager full server edit: linked identity, creation date, final-invoice synchronization, allocation audit, work/QC preservation, stale snapshot and forged allocations passed.');

// Full Edit accepts the whole job-card information set only for Manager.
const detailPatch={promiseDate:'2026-10-25',email:'customer@example.com',customerAddress:'Barka, Oman',creditAccount:'ACCOUNT-25',jobIntakeOdometer:123456.5,jobIntakeOdometerUnit:'KM',invoiceDate:'2026-10-17',workDescription:'Repair front bumper\nReplace damaged lamp',notes:'Call before delivery'};
const detailResult=jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,patch:{...fullRequest.patch,...detailPatch}},100);
assert.equal(detailResult.ok,true);
for(const [key,value] of Object.entries(detailPatch))assert.deepEqual(detailResult.job[key],value,key);
assert.deepEqual(detailResult.data.sessions,fullData.sessions);
assert.deepEqual(detailResult.job.qcWorkflow.painting,fullData.jobs[0].qcWorkflow.painting);
for(const patch of [{promiseDate:'2026-02-30'},{invoiceDate:'bad'},{email:'invalid'},{jobIntakeOdometer:-1},{jobIntakeOdometerUnit:'INVALID'},{no:'OTHER'},{status:'Delivered'}])assert.equal(jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,patch},100).code,'job_edit_invalid_fields',JSON.stringify(patch));
for(const role of ['Supervisor','Receptionist'])assert.equal(jobEditTransition(initial,{id:'u',role},{...request,patch:detailPatch},100).code,'job_edit_invalid_fields');
const staleDetails=clone(fullData);preserveJobEditAuthority(staleDetails,detailResult.data,{id:'u',role:'Manager'});
assert.equal(staleDetails.jobs[0].workDescription,detailPatch.workDescription);
assert.equal(staleDetails.jobs[0].jobIntakeOdometer,123456.5);
const legacyDescription=clone(fullData);legacyDescription.jobs[0].work_description='Old work';
const changedDescription=jobEditTransition(legacyDescription,{id:'m',role:'Manager'},{...fullRequest,expectedJob:clone(legacyDescription.jobs[0]),patch:{workDescription:'Corrected work'}},100);
assert.equal(changedDescription.job.work_description,'Corrected work');
const deliveryEdit=jobEditTransition(fullData,{id:'m',role:'Manager'},{...fullRequest,patch:{deliveredAt:Date.parse('2026-10-17T09:00:00+04:00')}},100);
assert.equal(deliveryEdit.ok,true);assert.equal(deliveryEdit.job.deliveryDate,'2026-10-17');

// Manager entry points use the complete editor; its new fields reach real transition validation.
const fullDom=new JSDOM('<div id="modal"></div>',{url:'https://qa.invalid',runScripts:'outside-only'}),mw=fullDom.window;
let serverData=clone(initial),refreshes=0,editBody;
Object.assign(serverData.jobs[0],{make:'Toyota',model:'Camry',vehicle:'Toyota Camry',createdAt:Date.parse('2026-10-01T10:00:00+04:00'),year:'2014'});serverData.assign[0].suggested=60;
mw.state=clone(serverData);mw.me={id:'m',role:'Manager'};mw.users=[];mw.alert=m=>{throw Error(m)};
mw.openModal=h=>mw.document.getElementById('modal').innerHTML=h;mw.closeModal=()=>{};mw.render=()=>{};
mw.zukaitCloud={pull:async()=>{refreshes++},managerJobEdit:async body=>{const r=await mw.fetch('',{body:JSON.stringify(body)});const result=await r.json();if(result.ok)mw.state=clone(result.data);return result}};
mw.fetch=async(_url,args)=>{editBody=JSON.parse(args.body);if(editBody.operation==='GET')return {ok:true,json:async()=>({ok:true,job:serverData.jobs[0]})};const result=jobEditTransition(serverData,mw.me,editBody,Date.now());assert.equal(result.ok,true,JSON.stringify(result));serverData=result.data;return {ok:true,json:async()=>result}};
const vehicleAppHtml=fs.readFileSync('app/src/main/assets/offline_test.html','utf8');
const formatter=vehicleAppHtml.slice(vehicleAppHtml.indexOf('function formatVehicleName('),vehicleAppHtml.indexOf('const KEY='));
mw.eval(formatter);
mw.eval(fs.readFileSync('app/src/main/assets/manager_job_edit.js','utf8'));
mw.eval(fs.readFileSync('app/src/main/assets/job_card_edit.js','utf8'));
await mw.zukaitJobEdit.open('JC1');assert.equal(refreshes,1);assert.match(mw.document.body.innerHTML,/Full Edit/);assert.equal(mw.document.querySelector('.jce-form'),null);
for(const [key,value] of Object.entries(detailPatch)){const input=mw.document.getElementById('mje-'+key);assert.ok(input,key);input.value=String(value)}
mw.document.getElementById('mje-reason').value='Correct complete job details';
await mw.zukaitSaveManagerFullEdit();assert.equal(editBody.action,'manager_job_full_edit');
assert.equal(serverData.jobs[0].email,detailPatch.email);assert.equal(serverData.jobs[0].workDescription,detailPatch.workDescription);assert.equal(serverData.jobs[0].jobIntakeOdometer,123456.5);
fullDom.window.close();
console.log('Complete Manager form routes correctly and saves date, customer, odometer and work fields; invalid or non-Manager writes rejected and stale snapshot protections retained.');

// Staff full details permit linked identity and expanded information only before delivery.
for(const role of ['Supervisor','Receptionist']){
 const start=clone(initial);start.jobs[0].receptionNo='RC-LINKED';
 const req={...request,operation:'PRE_DELIVERY_FULL_EDIT',patch:{model:'Corolla',customer:'New Customer',email:'qa@example.invalid',workDescription:'Repair door',promiseDate:'2026-12-01'}};
 const out=jobEditTransition(start,{id:'staff',role},req,100);
 assert.equal(out.ok,true);assert.equal(out.job.model,'Corolla');assert.equal(out.job.workDescription,'Repair door');assert.deepEqual(out.data.assign,start.assign);assert.deepEqual(out.data.consumables,start.consumables);
 for(const delivered of [{delivered:true},{status:'Delivered'},{deliveredAt:1000},{deliveryDate:'2026-11-20'}]){const closed=clone(start);Object.assign(closed.jobs[0],delivered);assert.equal(jobEditTransition(closed,{id:'staff',role},req,100).code,'job_edit_manager_required');}
 const invoiced=clone(start);invoiced.jobs[0].finalInvoiceAmount=20;assert.equal(jobEditTransition(invoiced,{id:'staff',role},{...req,patch:{amount:30}},100).code,'job_edit_invoice_authoritative');
 assert.equal(jobEditTransition(start,{id:'staff',role},{...req,patch:{jobType:'INSURANCE',insuranceCompany:'QA'}},100).code,'job_edit_protected_fields');
 assert.equal(jobEditTransition(start,{id:'staff',role},{...req,patch:{deliveredAt:1000}},100).code,'job_edit_protected_fields');
 assert.equal(jobEditTransition(start,{id:'staff',role},{...req,expectedEditRevision:99},100).code,'job_edit_conflict');
}
console.log('PASS: staff full details before delivery, linked correction, stale/delivered denial and protected financial fields.');

// Exercise the real staff editor with the server capability enabled, and a delivery race.
const staffDom=new JSDOM('<div id="modal"></div>',{url:'https://qa.invalid',runScripts:'outside-only'}),sw=staffDom.window;
let staffData=clone(initial),staffCalls=[],staffAlerts=[];staffData.jobs[0].receptionNo='RC-FULL-STAFF';staffData.jobs[0].jobType='CASH';
sw.me={id:'staff',role:'Receptionist'};sw.zukaitAuth={getToken:()=>'staff-token'};sw.openModal=h=>sw.document.getElementById('modal').innerHTML=h;sw.closeModal=()=>{};sw.alert=m=>staffAlerts.push(m);sw.zukaitReceptionDashboard={showJobs:async()=>{}};
sw.fetch=async(_url,args)=>{const b=JSON.parse(args.body);staffCalls.push(b);const r=b.operation==='GET'?{ok:true,job:clone(staffData.jobs[0]),edit_baseline:jobFieldEditBaseline(staffData.jobs[0]),full_details:true,invoice_locked:false}:jobEditTransition(staffData,sw.me,b,Date.now());if(r.data)staffData=r.data;return {ok:r.ok,status:r.ok?200:403,json:async()=>r};};
sw.eval(fs.readFileSync('app/src/main/assets/job_card_edit.js','utf8'));
for(const role of ['Receptionist','Supervisor']){
 sw.me.role=role;await sw.zukaitJobEdit.open('JC1');
 assert.match(sw.document.querySelector('.jce-editor h3').textContent,/Full Edit/);
 assert.equal(sw.document.querySelector('#jce-model').readOnly,false);
 assert.ok(sw.document.querySelector('#jce-workDescription'));assert.ok(sw.document.querySelector('#jce-receptionLocation'));
 sw.document.querySelector('#jce-model').value=role==='Receptionist'?'Corolla':'Yaris';
 sw.document.querySelector('#jce-workDescription').value='QA '+role;
 sw.document.querySelector('#jce-reason').value='QA correction';
 staffData.jobs[0].notes='Unrelated concurrent notes '+role;staffData.jobs[0].editRevision=Number(staffData.jobs[0].editRevision||0)+1;
 await sw.zukaitJobEdit.save();assert.equal(staffCalls.at(-1).fieldEdit,true);assert.equal(staffData.jobs[0].notes,'Unrelated concurrent notes '+role);
 assert.equal(staffCalls.at(-1).operation,'PRE_DELIVERY_FULL_EDIT');
 assert.equal(staffData.jobs[0].workDescription,'QA '+role);
}
await sw.zukaitJobEdit.open('JC1');sw.document.querySelector('#jce-notes').value='Late edit';sw.document.querySelector('#jce-reason').value='QA delivery race';
staffData.jobs[0].delivered=true;staffData.jobs[0].status='Delivered';
await sw.zukaitJobEdit.save();assert.match(staffAlerts.at(-1),/Only Manager/);assert.notEqual(staffData.jobs[0].notes,'Late edit');
staffDom.window.close();
console.log('PASS: real staff full edit UI and delivery-after-opening denial.');

 // Field-based optimistic concurrency is opt-in, preserving legacy client rules.
 for(const role of ['Manager','Supervisor','Receptionist']){
  const actor={id:'u',role},before=clone(initial),data=clone(before);
  const old=data.jobs[0];old.editRevision=1;old.notes='Background update';old.qcWorkflow={revision:9};old.amount=50;
  data.sessions.push({id:'session',job:'JC1',start:100,end:200});
  const command={jobCard:'JC1',operation:role==='Manager'?'FULL_EDIT':'PRE_DELIVERY_FULL_EDIT',fieldEdit:true,expectedEditRevision:0,
   expectedJob:jobFieldEditBaseline(before.jobs[0]),expectedAssignments:[],allocations:[],patch:{reg:'456'},reason:'Plate correction'};
  const accepted=jobEditTransition(data,actor,command,500);
  assert.equal(accepted.ok,true,role+': unrelated updates must not block save');
  assert.equal(accepted.job.reg,'456');assert.equal(accepted.job.notes,'Background update');assert.equal(accepted.job.amount,50);
  assert.equal(accepted.job.editRevision,2);assert.deepEqual(accepted.job.qcWorkflow,old.qcWorkflow);assert.deepEqual(accepted.data.sessions,data.sessions);
  const audit=accepted.data.jobEdits.at(-1);
  assert.equal(audit.auditVersion,2);
  assert.equal(Object.hasOwn(audit.before,'notes'),false,'unchanged notes must not be duplicated in sparse audit');
  assert.equal(Object.hasOwn(audit.after,'notes'),false);
  assert.equal(audit.changedFields.includes('notes'),false);
  assert.equal(audit.before.reg,old.reg);
  assert.equal(audit.after.reg,'456');
  assert.equal(audit.before.editRevision,1);
  assert.equal(audit.after.editRevision,2);
  assert.equal(jobEditTransition(data,actor,{...command,patch:{notes:'Conflicting notes'}},500).code,'job_edit_conflict');
  const aliases=clone(data);aliases.jobs[0].customerName='New customer alias';
  assert.equal(jobEditTransition(aliases,actor,{...command,patch:{customer:'Old customer edit'}},500).code,'job_edit_conflict');
  assert.equal(jobEditTransition(data,actor,{...command,expectedJob:null},500).code,'job_edit_conflict');
  const linkedChanged=clone(data);linkedChanged.jobs[0].receptionNo='RC-NEW';
  assert.equal(jobEditTransition(linkedChanged,actor,command,500).code,'job_edit_conflict');
  const delivered=clone(data);delivered.jobs[0].delivered=true;
  assert.equal(jobEditTransition(delivered,actor,command,500).code,role==='Manager'?'job_edit_conflict':'job_edit_manager_required');
  if(role==='Manager'){
   const assignmentChanged=clone(data);assignmentChanged.assign[0].suggested=90;
   const allocate={...command,expectedAssignments:[{id:'a',suggested:60}],allocations:[{id:'a',minutes:120}],patch:{}};
   assert.equal(jobEditTransition(assignmentChanged,actor,allocate,500).code,'job_edit_conflict');
   assert.equal(jobEditTransition(assignmentChanged,actor,command,500).data.assign[0].suggested,90);
  }
 }
 console.log('PASS: all three roles accept unrelated revisions and protect changed fields, lifecycle, aliases, allocations and history.');


 // Production regression: repeated vehicle display normalization must not create audit records.
 {
 const base={jobs:[{no:'QA-FORMAT',make:'TOYOTA',model:'LAND CRUISER',vehicle:'TOYOTA LAND CRUISER',brand:'TOYOTA',vehicleMake:'TOYOTA',vehicleModel:'LAND CRUISER',editRevision:4,amount:20,notes:''}],jobEdits:[{job:'QA-FORMAT',operation:'JOB_CARD_EDIT',at:1}]};
 for(const role of ['Manager','Supervisor','Employee']){
  let current=clone(base);
  for(let i=0;i<100;i++){
   const candidate=clone(current);
   Object.assign(candidate.jobs[0],{make:' Toyota ',model:'Land Cruiser',vehicle:'Toyota Land Cruiser',brand:'Toyota',vehicleMake:'Toyota',vehicleModel:'Land Cruiser'});
   preserveJobEditAuthority(candidate,current,{id:'qa',role});
   assert.deepEqual(candidate,current,'format-only sync must preserve job and audit: '+role);
   current=candidate;
  }
 }
 const genuine=clone(base);genuine.jobs[0].model='Prado';genuine.jobs[0].vehicle='TOYOTA Prado';
 preserveJobEditAuthority(genuine,base,{id:'qa',role:'Manager'});
 assert.equal(genuine.jobs[0].model,'Prado');assert.equal(genuine.jobs[0].editRevision,5);assert.equal(genuine.jobEdits.length,2);
 assert.equal(genuine.jobEdits[1].operation,'JOB_CARD_SNAPSHOT_EDIT');
 const financial=clone(base);financial.jobs[0].amount=25;financial.jobs[0].make='Toyota';
 preserveJobEditAuthority(financial,base,{id:'qa',role:'Manager'});
 assert.equal(financial.jobs[0].make,'TOYOTA');assert.equal(financial.jobs[0].amount,25);assert.equal(financial.jobEdits.length,2);
 const stale=clone(base);stale.jobs[0].editRevision=3;stale.jobs[0].model='Prado';
 preserveJobEditAuthority(stale,base,{id:'qa',role:'Manager'});
 assert.deepEqual(stale,base);
 console.log('PASS 300 repeated format-only syncs; genuine model and financial edits audited; stale edits rejected');
 }


 // Scoped model spelling variants must not hide real model changes.
 for(const [make,a,b,different] of [['Toyota','RAV 4','RAV4','RAV4 Prime'],['Mazda','CX9','CX-9','CX-90']]){
  for(const [before,after] of [[a,b],[b,a]]){
   const current={jobs:[{no:'QA-ALIAS',make,model:before,vehicle:make+' '+before,editRevision:4}],jobEdits:[]};
   for(const role of ['Manager','Supervisor']){
    for(let i=0;i<100;i++){
     const candidate=clone(current);candidate.jobs[0].model=after;candidate.jobs[0].vehicle=make+' '+after;
     preserveJobEditAuthority(candidate,current,{id:'qa',role});
     assert.deepEqual(candidate,current);
    }
   }
   const changed=clone(current);changed.jobs[0].model=different;
   preserveJobEditAuthority(changed,current,{id:'qa',role:'Manager'});
   assert.equal(changed.jobs[0].model,different);assert.equal(changed.jobEdits.length,1);
  }
 }
 console.log('PASS 800 scoped alias syncs; distinct model corrections preserved');
