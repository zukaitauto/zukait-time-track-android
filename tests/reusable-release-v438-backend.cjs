'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {verifyPublisherSource,verifyDownloadedProduction,verifySchemaEvidence}=require('../scripts/reusable-release-v438-backend.cjs');
const source='43c81675a86ccacd8a29f68aaf139094e6094772';
const candidate={sourceCommit:source,versionName:'V438',versionCode:401};
const previous={sourceCommit:'fecf8a5937a69ef0eb82616df1a6714b1b40ce55',versionName:'V437',versionCode:400};
const git=args=>execFileSync('git',args,{maxBuffer:16*1024*1024});
const prefix='supabase/functions/workshop-api/';
const files=['20261203131833_job_identity_relationship.sql','20261203125550_job_identity_reusable_numbers.sql'];
const schema=[{migration_records:files.map((file,i)=>({name:file.slice(15,-4),version:['20261203131946','20261203131421'][i],statement:'\n'+git(['show',source+':supabase/migrations/'+file]).toString()+'\n'})),
 unique_current_number:true,identity_rpc:true,session_relationship:true,availability_rpc:true,number_guard:true,state_guard_trigger:true,projection_guard_trigger:true,correction_preserved:true,old_number_unclaimed:true,identity_control_present:true,enabled:false,epoch:1}];
assert.doesNotThrow(()=>verifyPublisherSource(candidate));
assert.doesNotThrow(()=>verifySchemaEvidence(schema,source));
assert.throws(()=>verifyPublisherSource({...candidate,versionCode:400}));
assert.throws(()=>verifyPublisherSource({...candidate,sourceCommit:previous.sourceCommit}));
for(const key of ['unique_current_number','identity_rpc','session_relationship','availability_rpc','number_guard','state_guard_trigger','projection_guard_trigger','correction_preserved','old_number_unclaimed','identity_control_present']){
 const s=structuredClone(schema);s[0][key]=false;assert.throws(()=>verifySchemaEvidence(s,source),key);
}
for(const mutate of [s=>s[0].enabled=true,s=>s[0].epoch=0,s=>s[0].migration_records.pop(),s=>s[0].migration_records[0].statement+='-- changed',s=>s[0].migration_records[1].version=s[0].migration_records[0].version]){
 const s=structuredClone(schema);mutate(s);assert.throws(()=>verifySchemaEvidence(s,source));
}
const meta={slug:'workshop-api',version:164,status:'ACTIVE',verify_jwt:false,import_map:true,entrypoint_path:'/tmp/user_fn_pjknotnjkufadqavcmii_fixture/source/index.ts',import_map_path:'/tmp/user_fn_pjknotnjkufadqavcmii_fixture/source/deno.json',ezbr_sha256:'a'.repeat(64)};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v438-release-test-'));
const unused=new Set(['accountant/extensions/bill_contracts.js','accountant/extensions/payables_rules.js','accountant/extensions/supplier_contracts.js','accountant/extensions/supplier_reads.js','job_number_rules.js']);
try{
 for(const full of git(['ls-tree','-r','--name-only',source,'--',prefix]).toString().trim().split('\n')){
  const name=full.slice(prefix.length);if(unused.has(name))continue;
  const dst=path.join(dir,name);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,git(['show',source+':'+full]));
 }
 const check=(a=meta,b=meta,s=schema)=>verifyDownloadedProduction(candidate,previous,a,b,dir,s);
 assert.equal(check().backendChanged,true);
 assert.throws(()=>check(meta,{...meta,version:165}),/changed during readback/);
 assert.throws(()=>check({...meta,version:163},{...meta,version:163}));
 assert.throws(()=>check(meta,meta,[]));
 fs.appendFileSync(path.join(dir,'index.ts'),'\n');
 assert.throws(()=>check(),/Git source mismatch/);
 fs.writeFileSync(path.join(dir,'index.ts'),git(['show',source+':'+prefix+'index.ts']));
 fs.unlinkSync(path.join(dir,'deno.json'));
 assert.throws(()=>check(),/bundle size/);
 const workflow=fs.readFileSync('.github/workflows/publish-approved-release.yml','utf8');
 const schemaStep=workflow.indexOf('name: Read applicable production schema evidence');
 const preflight=workflow.indexOf('name: Validate reusable manifest at protected approval commit');
 const publish=workflow.indexOf('name: Create draft GitHub release');
 assert.ok(schemaStep>=0&&schemaStep<preflight&&preflight<publish);
 assert.match(workflow.slice(schemaStep,preflight),/database\/query\/read-only/);
 assert.match(workflow.slice(schemaStep,preflight), /env\.V438_JOB_IDENTITY_BACKEND == 'true'/);
 console.log('PASS: V438 exact source, migration ledger, disabled activation, production file inventory and fail-closed publisher order');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
