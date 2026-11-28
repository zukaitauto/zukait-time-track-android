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
dom.window.close();
console.log('Customer profile selection: both forms, explicit copy, unavailable fallback, stale session, unchanged save payload passed');
