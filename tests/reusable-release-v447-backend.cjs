'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {verifyDownloadedProduction}=require('../scripts/reusable-release-v447-backend.cjs');
const {workflowsFor}=require('../scripts/reusable-release-evidence.cjs');

const source='4656c26b29283f8a27b6d5406355cc476c9a0f3c';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{maxBuffer:8*1024*1024});
const files=['index.ts','deno.json','extensions/workshop_time_rows.js','extensions/material_workshop_read.js'];
const migrationSql=fs.readFileSync('supabase/migrations/20261213190000_workshop_time_row_commands.sql','utf8');
const md5=value=>crypto.createHash('md5').update(value).digest('hex');
const migrateBody=/AS \$\$([\s\S]*?)\$\$;/.exec(migrationSql)[1];
function fixture(t,omitted=[],referenced=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v447-readback-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const name of files){const file=path.join(dir,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,name+(referenced&&name==='index.ts'?' job_number_rules.js':''));}
 const run=args=>{
  if(args[0]==='ls-tree')return Buffer.from([...files,...omitted].map(name=>'100644 blob '+'a'.repeat(40)+'\t'+prefix+name+'\0').join(''));
  if(args[0]==='show'&&args[1].includes(prefix))return Buffer.from(args[1].split(prefix)[1]+(referenced&&args[1].endsWith('/index.ts')?' job_number_rules.js':''));
  if(args[0]==='show'&&args[1].endsWith('.sql'))return Buffer.from(migrationSql);
  return git(args);
 };
 const candidate={versionName:'V447',versionCode:410,sourceCommit:source};
 const previous={versionName:'V446',versionCode:409,sourceCommit:'fa384a4a3ff8b87a303cc2cd6d7b217730ea1905',releaseTag:'release-V446-architecture-v2',apkSha256:'1148062ad5d1a952713d93b813ac2b4bac7e72861a801e92010c4d62cd698696'};
 const id='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
 const root='file:///tmp/user_fn_pjknotnjkufadqavcmii_'+id+'_200/source/';
 const meta={id,slug:'workshop-api',name:'workshop-api',version:200,status:'ACTIVE',verify_jwt:false,import_map:true,
  entrypoint_path:root+'index.ts',import_map_path:root+'deno.json',created_at:1,updated_at:2,ezbr_sha256:'a'.repeat(64)};
 const pin={version:200,previousVersion:199,digest:meta.ezbr_sha256,previousDigest:'b'.repeat(64),
  migrationVersion:'20261214000000',migrationDigest:'c'.repeat(32),stockFrozen:false};
 const schema={migrations:[{version:pin.migrationVersion,digest:pin.migrationDigest}],time_body:md5(migrateBody),
  time_permissions:true,time_dependencies:true,stock_authority:true,stock_frozen:false};
 const flags=[];
 const check=()=>verifyDownloadedProduction(candidate,previous,meta,{...meta},dir,[schema],pin,flags,run);
 return {candidate,meta,pin,schema,flags,dir,check};
}
test('V447 accepts pinned backend bytes, migration, ACLs and inactive feature',t=>{
 const f=fixture(t);
 assert.deepEqual(f.check(),{backendChanged:true,productionVersion:200});
 f.flags.push({name:'ZUKAIT_PRODUCTION_TIME_ROWS_ENABLED',digest:crypto.createHash('sha256').update('false').digest('hex')});
 assert.equal(f.check().backendChanged,true);
 assert.ok(workflowsFor('V447').includes('ns2-consolidated-regression.yml'));
 assert.ok(!workflowsFor('V446').includes('ns2-consolidated-regression.yml'));
});
test('V447 rejects source drift, QA metadata, missing and modified deployed files',t=>{
 const f=fixture(t);
 f.candidate.sourceCommit='22c19e9b074ac218302cb2c8309728c5b2a00512';
 assert.throws(f.check,/merge-base/);
 f.candidate.sourceCommit=source;
 f.meta.id='qa';
 assert.throws(f.check);
 f.meta.id='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
 fs.unlinkSync(path.join(f.dir,'index.ts'));
 assert.throws(f.check,/Missing deployed backend/);
 fs.writeFileSync(path.join(f.dir,'index.ts'),'modified');
 assert.throws(f.check,/bytes differ/);
});
test('V447 rejects missing migration, SQL drift, missing dependencies, unsafe grants and active feature',t=>{
 const f=fixture(t);
 f.schema.migrations=[];
 assert.throws(f.check,/registration/);
 f.schema.migrations=[{version:f.pin.migrationVersion,digest:f.pin.migrationDigest}];
 const original=f.schema.time_body;
 f.schema.time_body=null;
 assert.throws(f.check,/SQL body differs/);
 f.schema.time_body=original;
 for(const key of ['time_permissions','time_dependencies','stock_authority']){
  f.schema[key]=false;
  assert.throws(f.check,new RegExp(key));
  f.schema[key]=true;
 }
 f.schema.stock_frozen=true;
 assert.throws(f.check,/freeze state/);
 f.schema.stock_frozen=false;
 f.flags.push({name:'ZUKAIT_PRODUCTION_TIME_ROWS_ENABLED',digest:crypto.createHash('sha256').update('true').digest('hex')});
 assert.throws(f.check,/remain disabled/);
});


test('direct approval dispatches to the V447 policy and rejects client-only approval',()=>{
 const {validateApproval,manualChecks}=require('../scripts/reusable-release-approval.cjs');
 const candidate={versionName:'V447',versionCode:410,sourceCommit:source,signedAcceptanceRun:1,
  signedArtifactId:2,signedArtifactDigest:'sha256:'+'a'.repeat(64)};
 const previous={versionName:'V446',versionCode:409};
 const approval={...candidate,approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false,
  releaseScope:'standard',previousPublishedRelease:previous,authorizedBy:'owner',approvedAt:'2026-12-14T00:00:00Z',
  publishNonce:'qa-release-test-nonce',productionBackendChanges:true,backendDeploymentRequired:true,
  phase2ActivationApproved:false,manualDeferral:null};
 const checked={status:'PASSED',passed:true,evidence:'Synthetic unit test evidence',verifiedAt:approval.approvedAt,verifiedBy:'qa'};
 const input={candidate,approval,previous,authorizedOwner:'owner',backendChanged:true,
  acceptance:Object.fromEntries(manualChecks.map(key=>[key,checked]))};
 assert.doesNotThrow(()=>validateApproval(input));
 assert.throws(()=>validateApproval({...input,backendChanged:false}),/requires protected backend evidence/);
});

test('V447 permits only reviewed unreferenced bundle omissions',t=>{
 const omitted=['accountant/extensions/bill_contracts.js','accountant/extensions/payables_rules.js','accountant/extensions/supplier_contracts.js','accountant/extensions/supplier_reads.js','job_number_rules.js'];
 assert.equal(fixture(t,omitted).check().backendChanged,true);
 assert.throws(fixture(t,omitted,true).check,/Missing referenced backend file/);
 assert.throws(fixture(t,['unknown.js']).check,/Missing deployed backend files/);
});
