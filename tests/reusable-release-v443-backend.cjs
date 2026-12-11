'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const validator=require('../scripts/reusable-release-v443-backend.cjs');
const baseline=require('../scripts/reusable-release-v443-production-baseline.json');
const {validateManifest}=require('../scripts/reusable-release-manifest.cjs');
const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');

const source='2f3f4437f1b02aeee8ee9d184aad56932ec09bfc';
const oldSource='54f556b40ed4ae4618b2b470d2ae15eb8c426128';
const candidate={
 versionName:'V443',versionCode:406,sourceCommit:source,
 signedAcceptanceRun:48852145136,signedArtifactId:16558199038,
 signedArtifactDigest:'sha256:f94583f7215d98229ca7c6ca27f601d6436478d66a51e4efa15ae78b766fdc68',
 // Synthetic aggregate workflow references for structural tests only.
 workflowRuns:Object.fromEntries(requiredWorkflows.map((n,i)=>[n,n==='build-signed-acceptance.yml'?48852145136:i+1]))
};
const previous={versionName:'V442',versionCode:405,sourceCommit:'a900bd7918d1f495fbd2d18b0222907d6828c618',
 releaseTag:'release-V442-architecture-v2',apkSha256:'618ebf6f2fd56fb6110a7e9c56384d201179c08cd43e052af99d348b4939aeeb'};
const manifest={schemaVersion:1,candidate,previous,approval:{
 approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,releaseScope:'standard',
 authorizedBy:null,approvedAt:null,publishNonce:null,productionBackendChanges:true,backendDeploymentRequired:true,
 phase2ActivationApproved:false,manualDeferral:null
}, acceptance:Object.fromEntries(manualChecks.map(k=>[k,{status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null}]))};
validateManifest(manifest);
assert.throws(()=>validateManifest({...manifest,approval:{...manifest.approval,productionBackendChanges:false,backendDeploymentRequired:false}}),/backend evidence/);
assert.throws(()=>validator.verifyPublisherSource({...candidate,sourceCommit:oldSource}));
assert.throws(()=>validator.verifyPublisherSource({...candidate,versionCode:405}));

const root=fs.mkdtempSync(path.join(os.tmpdir(),'v443-verifier-'));
const dir=(ref,subdir)=>{
 const destination=path.join(root,subdir);
 for(const name of baseline.deployedFiles){
  const file=path.join(destination,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,execFileSync('git',['show',ref+':supabase/functions/workshop-api/'+name],{maxBuffer:4*1024*1024}));
 }
 return destination;
};
const metadata=(version,digest)=>{
 const id='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
 const path='file:///tmp/user_fn_pjknotnjkufadqavcmii_'+id+'_'+version+'/source/';
 return {id,slug:'workshop-api',name:'workshop-api',status:'ACTIVE',version,verify_jwt:false,
  import_map:true,entrypoint_path:path+'index.ts',import_map_path:path+'deno.json',ezbr_sha256:digest,updated_at:123};
};
const {deployedFiles,repositoryExcluded,...schema}=baseline;
const prior=metadata(172,'5dd8c7ca33d6d9c143dcb3d21a06e85110ce5c13da6f481d4838b8cebe373a93');
// Synthetic future metadata is only a fixture. The production pin is set after Step 2 review.
const digest='f'.repeat(64), next=metadata(173,digest);
try{
 const old=dir(oldSource,'v172'), expected=dir(source,'candidate');
 assert.deepEqual(validator.verifyObservedV172(prior,prior,old,[schema]),{
  productionVersion:172,publicationReady:false,blocker:'Reception runtime correction absent from V172'
 });
 const verify=(changes={})=>validator.verifyDownloadedProduction(candidate,previous,
  changes.before||next,changes.after||next,changes.directory||expected,[changes.schema||schema],
  Object.hasOwn(changes,'pin')?changes.pin:'173:'+digest);
 assert.deepEqual(verify(),{backendChanged:true,productionVersion:173});
 assert.throws(()=>verify({before:prior,after:prior}),/Step 2 required/);
 assert.throws(()=>verify({directory:old}),/Deployed backend bytes differ: index.ts/);
 assert.throws(()=>verify({pin:''}),/Protected Step 2/);
 assert.throws(()=>verify({before:{...next,version:174}}),/metadata changed/);
 const changedDigest={...next,ezbr_sha256:'e'.repeat(64)};
 assert.throws(()=>verify({before:changedDigest,after:changedDigest}),/Expected values/);
 const wrongConfig={...next,verify_jwt:true};
 assert.throws(()=>verify({before:wrongConfig,after:wrongConfig}),/Expected values/);

 const invalid=(alter,message)=>{const changed=structuredClone(schema);alter(changed);assert.throws(()=>verify({schema:changed}),message);};
 invalid(row=>delete row.functions['zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint)'],/Stock RPCs/);
 invalid(row=>row.functions['zukait_purchase_invoice_save(text,text,jsonb)'].authenticated=true,/permissions differ/);
 invalid(row=>row.functions['zukait_commit_painting_issue_section(bigint,text,jsonb)'].service=true,/permissions differ/);
 invalid(row=>row.control_private=false,/control exposed/);
 invalid(row=>row.frozen=false,/remain frozen/);
 invalid(row=>row.guards.zukait_stock_movements.enabled='D',/13 enabled/);
 invalid(row=>delete row.guards.zukait_purchase_invoice_audit,/13 enabled/);
 invalid(row=>row.migration.digest='0'.repeat(32),/Seven ordered/);
 invalid(row=>row.ledger_mismatches=1,/reconcile/);
 invalid(row=>Object.values(row.december)[0].value=0,/December baseline/);
 invalid(row=>row.preserved.workshop_actuals.digest='0'.repeat(32),/historical records/);
 fs.unlinkSync(path.join(expected,'deno.json'));
 assert.throws(()=>verify(),/Deployed backend inventory mismatch/);
}finally{fs.rmSync(root,{recursive:true,force:true});}
console.log('PASS V443 exact source, backend inventory, migration, permissions, freeze, ledger and historic evidence');
