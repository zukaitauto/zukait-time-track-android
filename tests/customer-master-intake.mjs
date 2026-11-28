import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="modal"></div>',{url:'https://qa.invalid',runScripts:'outside-only'}),w=dom.window;
w.me={id:'QA-RC',role:'Receptionist'};let token='qa-token',available=true,delay=false,complete;
w.zukaitAuth={getToken:()=>token};w.openModal=h=>w.document.getElementById('modal').innerHTML=h;w.confirm=()=>true;
let requests=[];
w.fetch=async(_url,args)=>{
 const body=JSON.parse(args.body);requests.push(body);
 if(body.action==='customer_profile_search'){
  const result={ok:true,available,rows:available?[{id:'12345678-1234-4321-9234-123456789abc',display_name:'QA Existing Customer',mobile:'90000000'}]:[]};
  if(delay)return new Promise(resolve=>complete=()=>resolve({ok:true,json:async()=>result}));
  return {ok:true,json:async()=>result};
 }
 const c=body.command;
 if(!c)return {ok:true,json:async()=>({ok:true,available:false})};
 let r={ok:true};
 if(c.operation==='CAPABILITIES')r={ok:true,allowed:true,manager:false};
 if(c.operation==='LIST')r={ok:true,rows:[]};
 if(c.operation==='MASTER')r={ok:true,companies:[{id:1,name:'QA Insurance'}]};
 return {ok:true,json:async()=>r};
};
w.eval(fs.readFileSync('app/src/main/assets/v2/features/insurance/reception.js','utf8'));
const settle=async()=>{for(let i=0;i<16;i++)await new Promise(r=>setImmediate(r));};
for(const mode of ['new','direct-job']){
 await w.zukaitReception.open();await settle();
 if(mode==='new')await w.zukaitReception.newChecklist();else await w.zukaitReception.directJob();
 await settle();
 const form=w.document.querySelector(mode==='new'?'#rc-form':'#rc-direct-job');
 assert.ok(form,'new intake form');const box=form.querySelector('.rc-customer-profile-lookup');assert.ok(box);
 const input=box.querySelector('.rc-profile-query'),search=box.querySelector('.rc-profile-search');
 const before=requests.length;input.value='QA';search.click();await settle();assert.equal(requests.length,before);
 input.value='QA Existing';search.click();await settle();
 assert.equal(requests.at(-1).action,'customer_profile_search');
 assert.equal(form.elements.customer.value,'','search must not overwrite customer automatically');
 box.querySelector('.rc-profile-results button').click();assert.equal(form.elements.customer.value,'QA Existing Customer');assert.equal(form.elements.contact.value,'90000000');
 assert.match(box.querySelector('.rc-profile-message').textContent,/No permanent Customer ID link/);
 assert.ok(![...new w.FormData(form).keys()].some(k=>/profile|customer_id/.test(k)),'existing save payload must not change');
 assert.equal(box.querySelector('label.rc-check').hidden,true,'Receptionist cannot confirm permanent links');
 available=false;search.click();await settle();assert.match(box.querySelector('.rc-profile-message').textContent,/manual intake/);available=true;
 delay=true;search.click();await settle();assert.equal(typeof complete,'function');token='different-token';complete();await settle();
 assert.equal(box.querySelectorAll('.rc-profile-results button').length,0,'stale account response must be ignored');token='qa-token';delay=false;
}
assert.ok(!requests.some(r=>['CREATE','CREATE_DIRECT_JOB','EDIT'].includes(r.command?.operation)),'lookup cannot mutate intake');
// Manager: selected permanent link uses the same durable request ID after a lost response.
w.me={id:'QA-MGR',role:'Manager'};token='manager-token';requests=[];
let created=0,linkAttempts=0,firstCreate,firstLink,receipt;
const profile={id:'12345678-1234-4321-9234-123456789abc',display_name:'QA Existing Customer',mobile:'90000000'};
w.fetch=async(_url,args)=>{
 const b=JSON.parse(args.body);requests.push(b);
 if(b.action==='customer_profile_search')return {ok:true,json:async()=>({ok:true,available:true,rows:[profile]})};
 if(b.action==='vehicle_master_customer_role')return {ok:true,json:async()=>({ok:true})};
 if(b.action==='customer_confirm_visit'){
  linkAttempts++;
  if(linkAttempts===1){firstLink=structuredClone(b);throw Error('QA link response lost');}
  assert.deepEqual(b,firstLink);return {ok:true,json:async()=>({ok:true,customer_id:profile.id,duplicate:true})};
 }
 const c=b.command;let r={ok:true};
 if(c.operation==='CAPABILITIES')r={ok:true,allowed:true,manager:true};
 if(c.operation==='MASTER')r={ok:true,companies:[{id:1,name:'QA Insurance'}]};
 if(c.operation==='LIST')r={ok:true,rows:[]};
 if(c.operation==='CREATE_DIRECT_JOB'){
  created++;firstCreate=c;
  receipt={rc_no:'RC-QA-MASTER',job_card:c.job_card,job_type:c.job_type,details:c.details,location:'VIW',revision:2,approval_status:'WAITING'};
  r={ok:true,record:receipt};
 }
 if(c.operation==='GET')r={ok:true,record:receipt,movements:[],audit:[],insurance:{approval_valid:false,can_prepare:false,estimates:[],approvals:[]},external_approval:{valid:false,can_record:true},job_creation:{can_create:false}};
 return {ok:true,json:async()=>structuredClone(r)};
};
await w.zukaitReception.open();await w.zukaitReception.directJob();await settle();
const form=w.document.querySelector('#rc-direct-job'),box=form.querySelector('.rc-customer-profile-lookup');
box.querySelector('.rc-profile-query').value='QA Existing';box.querySelector('.rc-profile-search').click();await settle();
box.querySelector('.rc-profile-results button').click();
const link=box.querySelector('label.rc-check input');assert.equal(link.closest('label').hidden,false);assert.equal(link.checked,false);link.checked=true;
for(const [k,v] of Object.entries({job_card:'QA-MASTER-JC',make:'Toyota',model:'Camry',reason:'QA intake'}))form.elements[k].value=v;
form.elements.received_confirmed.checked=true;
form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
assert.equal(created,1);assert.equal(linkAttempts,1);assert.match(w.document.querySelector('#rc-error').textContent,/Intake saved/);
assert.equal(firstLink.request_id,firstCreate.request_id);assert.equal(firstLink.source_id,'RC-QA-MASTER');assert.equal(firstLink.customer_id,profile.id);
assert.ok(!('customer_id' in firstCreate.details));
w.document.querySelector('[data-rc-action="retry-pending"]').click();await settle();
assert.equal(created,1,'Retry must not create another Job Card');assert.equal(linkAttempts,2);
assert.equal(w.document.querySelector('#rc-retry'),null);
dom.window.close();
console.log('Customer profile selection: both forms, explicit copy, unavailable fallback, stale session, unchanged save payload passed');
