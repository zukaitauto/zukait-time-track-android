import {rowAuthorityPreviewPath,rowAuthorityPreview} from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';
import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {stripTypeScriptTypes} from 'node:module';import {webcrypto} from 'node:crypto';
import {createDatabaseFetch} from '../supabase/functions/workshop-api/database_fetch.js';
import {jobNumberCodec} from '../supabase/functions/workshop-api/job_number_rules.js';
const rows=[{number:'12209',stable_job:'12219',current_number:'12209'}];
assert.throws(()=>jobNumberCodec(rows,{currentOnly:true}).toInternal({jobCard:'12219'}),/job_number_retired/);
const reused=[...rows,{number:'12219',stable_job:'JNEW',current_number:'12219'}],codec=jobNumberCodec(reused,{currentOnly:true});
assert.deepEqual(codec.toInternal({jobs:[{no:'12209'},{no:'12219'}]}),{jobs:[{no:'12219'},{no:'JNEW'}]});
assert.deepEqual(codec.toPublic({jobs:[{no:'12219'},{no:'JNEW'}]}),{jobs:[{no:'12209'},{no:'12219'}]});
let serve,epoch=1,actor={user_id:'QA',display_name:'QA',role:'Manager',active:true},calls=[];
const admin={from(table){assert.equal(table,'staff_sessions');const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{user_id:'QA',last_seen_at:new Date().toISOString(),staff_credentials:actor,job_identity:{epoch,enabled:true,directory:rows}}})};return q},async rpc(name,args){
 calls.push({name,args});assert.equal(name,'zukait_job_identity_rpc');assert.equal(args.p_name,'zukait_reception_command');
 assert.equal(args.p_epoch,epoch);assert.equal(args.p_write,true);assert.equal(args.p_args.p_command.job_card,'12219');
 return {data:{ok:true,job_card:'JNEW',number_rows:reused,identity_epoch:epoch+1}};
}};
const source=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8').replace(/^import[^\n]*\n/gm,'');
vm.runInNewContext(stripTypeScriptTypes(source),{URL,rowAuthorityPreviewPath,rowAuthorityPreview,Deno:{env:{get:k=>k==='SUPABASE_PUBLISHABLE_KEY'?'qa-key':''},serve:f=>serve=f},createDatabaseFetch,createClient:()=>admin,crypto:webcrypto,TextEncoder,Response,Date,console:{error:()=>{}}});
const call=async body=>{const r=await serve(new Request('https://qa.invalid',{method:'POST',headers:{apikey:'qa-key','x-zukait-session':'qa'},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}};
const create={action:'reception',command:{operation:'CREATE_DIRECT_JOB',job_card:'12219'}};
for(const value of [undefined,0,2]){const r=await call({...create,jobIdentityEpoch:value});assert.equal(r.status,409);assert.equal(r.body.code,'job_identity_stale');}
assert.equal(calls.length,0,'Unbound or stale requests never reach mutation SQL');
for(const role of ['Manager','Receptionist']){
 actor={...actor,role};const r=await call({...create,jobIdentityEpoch:1});assert.equal(r.status,200);assert.equal(r.body.job_card,'12219','Opaque new ID must be translated before the restricted Receptionist projection');assert.equal(r.body.job_identity.epoch,2);assert.equal(r.body.number_rows,undefined);
 assert.equal(calls.at(-1).args.p_args.p_command.jobIdentityEpoch,undefined,'Protocol metadata is outside the business fingerprint');
}
console.log('PASS actual API: current claims distinguish reused numeric stable IDs; stale/unbound writes fail before SQL; atomic dispatcher preserves public creation claims and Receptionist-visible numbers.');
