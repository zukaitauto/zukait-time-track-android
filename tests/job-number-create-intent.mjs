import {rowAuthorityPreviewPath,rowAuthorityPreview} from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {webcrypto} from 'node:crypto';
import {createDatabaseFetch} from '../supabase/functions/workshop-api/database_fetch.js';
import {jobNumberCodec,jobNumberRequest} from '../supabase/functions/workshop-api/job_number_rules.js';

const rows=['12219','12209'].map(number=>({number,stable_job:'12219',current_number:'12209'}));
const codec=jobNumberCodec(rows);
for(const operation of ['CREATE_JOB','CREATE_EXTERNAL_JOB','CREATE_DIRECT_JOB','CREATE_CHECKLIST_JOB']){
 for(const number of ['12209','12219','12345',null,12345]){
  const request={action:'reception',command:{operation,job_card:number,reason:'12209'}};
  const before=JSON.stringify(request),result=jobNumberRequest(codec,request);
  assert.equal(result.command.job_card,number,operation+' must preserve the number claim');
  assert.equal(JSON.stringify(request),before,'caller request is immutable');
 }
 const absent={action:'reception',command:{operation}};
 assert.equal(Object.hasOwn(jobNumberRequest(codec,absent).command,'job_card'),false);
}
const mechanical={action:'mechanical_section',command:{operation:'CREATE_JOB',command:{job_card:'12209',reason:'12209'}}};
assert.equal(jobNumberRequest(codec,mechanical).command.command.job_card,'12209');
for(const operation of ['LINK_EXISTING_JOB','CORRECT_EXISTING_JOB_LINK','UNLINK_EXISTING_JOB','CANCEL_JOB','GET']){
 assert.equal(jobNumberRequest(codec,{action:'reception',command:{operation,job_card:'12209'}}).command.job_card,'12219');
}
// MC_CREATE links an existing JC; it does not allocate a new JC number.
assert.equal(jobNumberRequest(codec,{action:'mechanical_command',command:{operation:'MC_CREATE',payload:{manualJobCard:{number:'12209'}}}}).command.payload.manualJobCard.number,'12219');
assert.equal(jobNumberRequest(codec,{action:'manager_job_full_edit',jobCard:'12209',newJobNumber:'12345',expectedJobNumber:'12209'}).jobCard,'12219');

// Exercise the actual edge handler, including session numbering and SQL routing.
let serve;
const calls=[];
const actor={user_id:'QA',display_name:'QA',role:'Manager',active:true};
const admin={from(table){assert.equal(table,'staff_sessions');const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{user_id:'QA',last_seen_at:new Date().toISOString(),staff_credentials:actor,job_numbers:rows}})};return q},async rpc(name,args){calls.push({name,args});return {error:{message:'job_number_duplicate'}}}};
const source=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8').replace(/^import[^\n]*\n/gm,'');
vm.runInNewContext(stripTypeScriptTypes(source),{Deno:{env:{get:k=>k==='SUPABASE_PUBLISHABLE_KEY'?'qa-key':''},serve:f=>serve=f},URL,rowAuthorityPreviewPath,rowAuthorityPreview,createDatabaseFetch,createClient:()=>admin,crypto:webcrypto,TextEncoder,Response,Date,console});
for(const operation of ['CREATE_JOB','CREATE_EXTERNAL_JOB','CREATE_DIRECT_JOB','CREATE_CHECKLIST_JOB']){
 const request={action:'reception',command:{operation,job_card:'12209',request_id:'synthetic-request',reason:'Number claim'}};
 const response=await serve(new Request('https://qa.invalid',{method:'POST',headers:{apikey:'qa-key','x-zukait-session':'qa'},body:JSON.stringify(request)}));
 assert.equal(response.status,409);
 assert.equal((await response.json()).code,'reception_job_number_exists');
 assert.equal(calls.at(-1).name,'zukait_reception_command');
 assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1).args.p_command)),request.command,'SQL receives the original create fingerprint');
}
console.log('PASS create-number claims remain literal; links, edits and MC references retain stable identity; edge handler preserves duplicate protection and retry fingerprint.');

