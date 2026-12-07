import {rowAuthorityPreviewPath,rowAuthorityPreview} from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';
import {rowAuthorityPreviewPath,rowAuthorityPreview} from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';import {webcrypto} from 'node:crypto';
import {optionalJobAmount} from '../supabase/functions/workshop-api/job_edit_rules.js';
import {createDatabaseFetch} from '../supabase/functions/workshop-api/database_fetch.js';
import {jobNumberCodec,jobNumberRequest,jobIdentityIndependent} from '../supabase/functions/workshop-api/job_number_rules.js';
const rows=[{number:'12209',stable_job:'12219',current_number:'12209'},{number:'12219',stable_job:'JREUSED',current_number:'12219'}],codec=jobNumberCodec(rows,{currentOnly:true});
for(const no of ['12209','12219','12345']){const e={action:'v2_commit_event',event:{type:'JOB_CREATED',entityId:no,payload:{jobCard:no,registration:'QA'}}};assert.deepEqual(jobNumberRequest(codec,e),e,'A new number is a literal claim, never an existing identity');}
for(const action of ['vehicle_master_customer_role','vehicle_master_direct_job_role']){
 assert.equal(jobIdentityIndependent({action,request_id:'stable-id',customer_role:'CUSTOMER'}),true);
 assert.equal(jobIdentityIndependent({action,request_id:'stable-id',job_card:'12209'}),false);
}
assert.equal(jobIdentityIndependent({action:'reception',command:{operation:'EDIT',rc_no:'RC-IMMUTABLE',details:{remarks:'QA'}}}),true);
assert.equal(jobIdentityIndependent({action:'reception',command:{operation:'CREATE_DIRECT_JOB',job_card:'12209'}}),false);
assert.equal(jobIdentityIndependent({action:'save',data:{jobs:[]}}),false);
let serve,actor={user_id:'S',display_name:'QA',role:'Supervisor',active:true},reads=0,writes=0,receipt=null;
const admin={from(name){assert.equal(name,'staff_sessions');const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{user_id:actor.user_id,last_seen_at:new Date().toISOString(),staff_credentials:actor,job_identity:{enabled:true,epoch:3,directory:rows}}})};return q;},async rpc(name,args){
 if(name==='zukait_confirm_write_receipt'){reads++;assert.equal(args.p_actor_id,actor.user_id);return {data:receipt};}
 assert.equal(name,'zukait_job_identity_rpc');writes++;assert.equal(args.p_epoch,3);
 if(args.p_name==='zukait_v2_commit_job_identity'){assert.equal(args.p_args.p_event.payload.jobCard,'12219');return {data:{events:[{event_id:'evt-QA',inserted:true}],number_rows:rows,identity_epoch:3}};}
 if(args.p_name==='zukait_vehicle_record_direct_job_role')return {data:{ok:true,customer_role:'CUSTOMER'}};
 throw Error('Unexpected write '+args.p_name);
}};
const code=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8').replace(/^import[^\n]*\n/gm,'');vm.runInNewContext(stripTypeScriptTypes(code),{Deno:{env:{get:k=>k==='SUPABASE_PUBLISHABLE_KEY'?'QA':''},serve:f=>serve=f},URL,rowAuthorityPreviewPath,rowAuthorityPreview,URL,rowAuthorityPreviewPath,rowAuthorityPreview,createDatabaseFetch,optionalJobAmount,createClient:()=>admin,crypto:webcrypto,TextEncoder,Response,console});
const call=async body=>{const r=await serve(new Request('https://qa.invalid',{method:'POST',headers:{apikey:'QA','x-zukait-session':'QA'},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()};};
const command={operation:'CREATE_DIRECT_JOB',request_id:'12345678-1234-4234-8234-123456789012',job_card:'12209'};
assert.equal((await call({action:'reception',jobIdentityEpoch:1,command})).body.code,'job_identity_stale');assert.equal(writes,0);assert.equal(reads,1);
receipt={ok:true,confirmed_receipt:true,duplicate:true,job_card:'12219'};
const recovered=await call({action:'reception',jobIdentityEpoch:1,command});assert.equal(recovered.status,200);assert.equal(recovered.body.job_card,'12209');assert.equal(recovered.body.duplicate,true);assert.equal(writes,0,'Receipt recovery must perform no mutation RPC');
receipt=null;
const stable=await call({action:'vehicle_master_direct_job_role',request_id:command.request_id,customer_role:'CUSTOMER',jobIdentityEpoch:1});assert.equal(stable.status,200);assert.equal(stable.body.ok,true);
const created=await call({action:'v2_commit_event',jobIdentityEpoch:3,event:{eventId:'evt-QA',type:'JOB_CREATED',entityId:'12219',actorId:'S',payload:{jobCard:'12219'}}});assert.equal(created.status,200);assert.equal(created.body.event_id,'evt-QA');assert.equal(created.body.inserted,true);
console.log('PASS shared API: stale writes remain blocked, exact receipts recover without mutations, public create claims stay literal, immutable-ID contact writes survive epoch changes and allocation uses the protected dispatcher.');


