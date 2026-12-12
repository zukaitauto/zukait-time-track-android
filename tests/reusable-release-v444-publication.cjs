'use strict';
const assert=require('node:assert/strict');
const childProcess=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {test,mock,before,after,beforeEach,afterEach}=require('node:test');
const baseline=require('../scripts/reusable-release-v444-production-baseline.json');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');

// All production readback and Actions evidence in this file are synthetic.
const reviewed='d798791a961df326e1a0b9d9c56809a55cc99825';
const source='9b797f57b0e04675eda6fdc279c3a79d49a11191';
const policy='c'.repeat(40), approvalSha='b'.repeat(40);
const repo='zukaitauto/zukait-time-track-android', prefix='supabase/functions/workshop-api/';
const production='pjknotnjkufadqavcmii', functionId='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const qa='omqgkqknbdcnotabffek', qaFunction='56f135d2-ac48-4b21-a2e7-1eecedf1bd86';
const qaDigest='89bdc8a5bb5bbb76fe1bfac94b771cf057fee9444552d0a14e5a83d7f1633835';
const v443BackendDigest='c757b03e97f8a2157830a7e9881e9e54dfade7e82cb4e0d72cef5bbf0de6a948';
const v443ApkDigest='fd38bbb2575e6bb667a93bf6b490e5d0a42336704ad9fde9a807118d25e3a17b';
const digest='f'.repeat(64), pin='180:'+digest, owner='fixture-owner';
const previous={versionName:'V443',versionCode:406,sourceCommit:'92f35fd7174130f1406650c812b350e43b3cd7ac',
 releaseTag:'release-V443-architecture-v2',apkSha256:'e'.repeat(64)};
const candidate={
 versionName:'V444',versionCode:407,sourceCommit:source,signedArtifactId:200,signedArtifactDigest:'sha256:'+'a'.repeat(64),
 workflowRuns:Object.fromEntries(requiredWorkflows.map((name,index)=>[name,index+1]))
};
candidate.signedAcceptanceRun=candidate.workflowRuns['build-signed-acceptance.yml'];

const {deployedFiles,repositoryExcluded,qc,...stockEvidence}=baseline;
const {sourceVersion,...migration}=qc.migration;
const schema=[{...stockEvidence,qc:{migrations:[{version:sourceVersion,...migration}],functions:qc.functions,receipt:qc.receipt}}];
const repositoryFiles=[...deployedFiles,...repositoryExcluded];
const contents=new Map(repositoryFiles.map((name,i)=>[name,Buffer.concat([Buffer.from(name+'\n'),Buffer.from([0,i,255])])]));
const gitEntry=(name,mode='100644')=>mode+' blob '+'a'.repeat(40)+'\t'+prefix+name+'\0';
let Git, root, directory, validator, validateManifest, validateApproval, verifyApprovalCommit, preflight, manifest, metadata, originalEnv;
const envKeys=['ZUKAIT_PRODUCTION_READBACK','ZUKAIT_V444_BACKEND_PIN','ZUKAIT_V443_BACKEND_PIN'];

function gitFixture(args){
 const [operation,...params]=args;
 if(operation==='merge-base'){
  assert.equal(params[0],'--is-ancestor');
  assert.ok([[reviewed,source],[policy,source],[source,approvalSha]].some(pair=>pair.every((sha,i)=>sha===params[i+1])));
  if(Git.rejectAncestor===params[1])throw Error('Fixture ancestry rejected');
  return '';
 }
 if(operation==='rev-parse'){
  assert.ok([policy,approvalSha].some(sha=>params[0]===sha+'^{commit}'));
  return Git.unresolvedPolicy?'':params[0].split('^')[0]+'\n';
 }
 if(operation==='diff'){
  if(params.includes('-z')){
   assert.deepEqual(params,['--no-renames','--name-only','-z',source,approvalSha,'--']);
   return Git.approvalDrift??'release-manifest.json\0';
  }
  if(params[1]===reviewed){
   assert.deepEqual(params,['--name-only',reviewed,source,'--','app','supabase']);
   return Git.sourceDrift??'';
  }
  assert.deepEqual(params,['--name-only',policy,params[2],'--','.github/','scripts/','docs/REUSABLE_RELEASE_TRIGGER.md']);
  assert.ok([source,approvalSha].includes(params[2]));
  return Git.policyDrift??'';
 }
 if(operation==='ls-tree'){
  assert.deepEqual(params,['-rz',source,'--',prefix]);
  return Git.repositoryTree??repositoryFiles.map(name=>gitEntry(name)).join('');
 }
 if(operation==='show'){
  if(params[0]===source+':app/build.gradle')return Git.gradle??'    versionCode 407\n    versionName "V444"\n';
  assert.ok(params[0].startsWith(source+':'+prefix));
  const file=contents.get(params[0].slice(source.length+1+prefix.length));
  assert.ok(file,'Unknown repository file requested');
  return file;
 }
 throw Error('Unexpected fixture git command: '+operation);
}

function makeMetadata(project=production,id=functionId,version=180,hash=digest){
 const base='file:///tmp/user_fn_'+project+'_'+id+'_'+version+'/source/';
 return {id,slug:'workshop-api',name:'workshop-api',version,status:'ACTIVE',verify_jwt:false,import_map:true,
  entrypoint_path:base+'index.ts',import_map_path:base+'deno.json',ezbr_sha256:hash,created_at:100,updated_at:200};
}
function put(relative,bytes=contents.get(relative)){
 const file=path.join(directory,relative);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,bytes);
}
function backend(overrides={}){
 return validator.verifyDownloadedProduction(candidate,previous,overrides.before??metadata,overrides.after??metadata,
  overrides.directory??directory,overrides.schema??schema,Object.hasOwn(overrides,'pin')?overrides.pin:pin);
}
function putEvidence(){
 for(const [name,value] of Object.entries({'before.json':metadata,'after.json':metadata,'schema.json':schema})){
  fs.writeFileSync(path.join(root,name),JSON.stringify(value));
 }
}
function evidenceApi(endpoint){
 const runs=requiredWorkflows.map((name,i)=>({id:i+1,path:'.github/workflows/'+name,head_sha:source,head_branch:'architecture-v2',status:'completed',conclusion:'success'}));
 const artifact={id:candidate.signedArtifactId,name:'ZUKAIT_SIGNED_ACCEPTANCE_APK',expired:false,digest:candidate.signedArtifactDigest,
  workflow_run:{id:candidate.signedAcceptanceRun,head_sha:source}};
 const base='repos/'+repo+'/actions/';
 assert.ok(endpoint.startsWith(base));
 const id=Number(endpoint.split('/').at(-1));
 if(endpoint.startsWith(base+'artifacts/')&&id===artifact.id)return artifact;
 if(endpoint.startsWith(base+'runs/')&&runs[id-1])return runs[id-1];
 throw Error('Missing signed Actions evidence');
}
function checkPreflight(overrides={}){
 return preflight({manifest,live:previous,owner,repository:repo,api:evidenceApi,...overrides});
}

before(()=>{
 mock.method(childProcess,'execFileSync',(command,args,options)=>{
  assert.equal(command,'git');
  const result=gitFixture(args);
  return options?.encoding?result.toString():Buffer.from(result);
 });
 validator=require('../scripts/reusable-release-v444-backend.cjs');
 ({validateManifest}=require('../scripts/reusable-release-manifest.cjs'));
 ({validateApproval}=require('../scripts/reusable-release-approval.cjs'));
 ({verifyApprovalCommit}=require('../scripts/reusable-release-stock-policy.cjs'));
 ({preflight}=require('../scripts/reusable-release-preflight.cjs'));
 const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
 manifest={schemaVersion:1,candidate,previous,approval:{
  approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false,releaseScope:'standard',
  authorizedBy:owner,approvedAt:'2026-12-12T12:00:00Z',publishNonce:'v444-fixture-nonce',
  productionBackendChanges:true,backendDeploymentRequired:true,phase2ActivationApproved:false,manualDeferral:null
 },acceptance:Object.fromEntries(manualChecks.map(key=>[key,{status:'PASSED',passed:true,evidence:'Synthetic acceptance evidence',
  verifiedBy:'fixture-tester',verifiedAt:'2026-12-12T11:00:00Z'}]))};
 originalEnv=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
});
beforeEach(()=>{
 Git={};
 metadata=makeMetadata();
 root=fs.mkdtempSync(path.join(os.tmpdir(),'v444-publication-'));
 directory=path.join(root,prefix);
 for(const name of deployedFiles)put(name);
 putEvidence();
 process.env.ZUKAIT_PRODUCTION_READBACK=root;
 process.env.ZUKAIT_V444_BACKEND_PIN=pin;
 process.env.ZUKAIT_V443_BACKEND_PIN='179:'+v443BackendDigest;
});
afterEach(()=>{
 fs.rmSync(root,{recursive:true,force:true});
});
after(()=>{
 for(const key of envKeys){
  if(originalEnv[key]===undefined)delete process.env[key];
  else process.env[key]=originalEnv[key];
 }
 mock.restoreAll();
});

test('accepts the protected production PIN and all 65 exact files with five repository exclusions',()=>{
 assert.equal(deployedFiles.length,65);
 assert.equal(repositoryExcluded.length,5);
 assert.deepEqual(backend(),{backendChanged:true,productionVersion:180});
});
for(const invalidPin of [undefined,'','180','0180:'+digest,'180:'+digest.toUpperCase(),pin+'\n']){
 test('rejects malformed or missing PIN '+JSON.stringify(invalidPin),()=>{
  assert.throws(()=>backend({pin:invalidPin}),/Protected V444 backend version and digest required/);
 });
}
test('rejects incorrect PIN digest and incorrect deployment version',()=>{
 assert.throws(()=>backend({pin:'180:'+'d'.repeat(64)}),/Unexpected production backend digest/);
 assert.throws(()=>backend({pin:'181:'+digest}),/Unexpected production backend version/);
});
test('rejects the previous V443 digest even when the readback digest matches',()=>{
 const old=makeMetadata(production,functionId,174,v443BackendDigest);
 assert.throws(()=>backend({pin:'174:'+v443BackendDigest,before:old,after:old}),/V443 backend digest/);
 const apkHash=makeMetadata(production,functionId,180,v443ApkDigest);
 assert.throws(()=>backend({pin:'180:'+v443ApkDigest,before:apkHash,after:apkHash}),/V443 APK digest/);
});
test('accepts identical QA bytes only with protected production deployment identity',()=>{
 const live=makeMetadata(production,functionId,175,qaDigest);
 assert.deepEqual(backend({pin:'175:'+qaDigest,before:live,after:live}),{backendChanged:true,productionVersion:175});
 const qaLive=makeMetadata(qa,qaFunction,98,qaDigest);
 assert.throws(()=>backend({pin:'98:'+qaDigest,before:qaLive,after:qaLive}),/Protected V444 backend version and digest required/);
 const wrongProject=makeMetadata(qa,functionId,175,qaDigest);
 assert.throws(()=>backend({pin:'175:'+qaDigest,before:wrongProject,after:wrongProject}),/Unexpected production entrypoint_path/);
});
test('rejects actual QA project and function identity',()=>{
 const qaEvidence=makeMetadata(qa,qaFunction,98,qaDigest);
 assert.throws(()=>backend({before:qaEvidence,after:qaEvidence}),/Unexpected production backend version/);
 const wrongId=makeMetadata(production,qaFunction);
 assert.throws(()=>backend({before:wrongId,after:wrongId}),new RegExp(functionId));
 const wrongProject=makeMetadata(qa,functionId);
 assert.throws(()=>backend({before:wrongProject,after:wrongProject}),/Unexpected production entrypoint_path/);
});
for(const [key,value,match] of [
 ['slug','another-function',/workshop-api/],['status','INACTIVE',/ACTIVE/],['verify_jwt',true,/false/],
 ['import_map',false,/true/],['entrypoint_path','/tmp/index.ts',/entrypoint_path/],['import_map_path','/tmp/deno.json',/import_map_path/],
 ['ezbr_sha256','e'.repeat(64),/backend digest/],['updated_at',null,/metadata timestamps/]
]){
 test('rejects unexpected production metadata '+key,()=>{
  const bad={...metadata,[key]:value};
  assert.throws(()=>backend({before:bad,after:bad}),match);
 });
}
for(const key of ['created_at','updated_at','ezbr_sha256','verify_jwt']){
 test('rejects metadata drift in '+key+' during download',()=>{
  assert.throws(()=>backend({before:{...metadata,[key]:null}}),new RegExp('changed during download: '+key));
 });
}
test('rejects missing, modified and extra backend files',()=>{
 fs.unlinkSync(path.join(directory,'deno.json'));
 assert.throws(()=>backend(),/inventory mismatch/);
 put('deno.json',Buffer.from('{}'));
 assert.throws(()=>backend(),/bytes differ: deno.json/);
 put('deno.json');
 put('extra.js','unexpected');
 assert.throws(()=>backend(),/Unexpected deployed entry: extra.js/);
});
test('rejects an empty undeclared directory',()=>{
 fs.mkdirSync(path.join(directory,'unexpected'));
 assert.throws(()=>backend(),/Unexpected deployed directory/);
});
test('rejects a linked download root and a linked directory in an expected location',()=>{
 const link=path.join(root,'linked');
 fs.symlinkSync(directory,link,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>backend({directory:link}),/must be a directory/);
 const extensions=path.join(directory,'extensions'), moved=path.join(root,'moved-extensions');
 fs.renameSync(extensions,moved);
 fs.symlinkSync(moved,extensions,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>backend(),/Unexpected deployed entry: extensions/);
});
test('rejects repository-only files in the deployment and missing exclusions in Git',()=>{
 const excluded=repositoryExcluded[0];
 put(excluded);
 assert.throws(()=>backend(),/Unexpected deployed (?:directory|entry)/);
 fs.unlinkSync(path.join(directory,excluded));
 Git.repositoryTree=repositoryFiles.filter(name=>name!==excluded).map(name=>gitEntry(name)).join('');
 assert.throws(()=>backend(),/Unexpected repository backend inventory/);
});
test('rejects extra repository entries and unsafe Git modes',()=>{
 Git.repositoryTree=repositoryFiles.map(name=>gitEntry(name)).join('')+gitEntry('extra.js');
 assert.throws(()=>backend(),/Unexpected repository backend inventory/);
 Git.repositoryTree=repositoryFiles.map(name=>gitEntry(name,name==='index.ts'?'120000':'100644')).join('');
 assert.throws(()=>backend(),/Unexpected repository backend entry/);
});
test('rejects an unreconciled ledger even with matching backend bytes',()=>{
 const invalid=structuredClone(schema);
 invalid[0].ledger_mismatches=1;
 assert.throws(()=>backend({schema:invalid}),/do not reconcile/);
});
test('routes V444 through the manifest and production preflight with its own protected PIN',()=>{
 assert.equal(validateManifest(manifest),manifest);
 assert.deepEqual(checkPreflight(),{
  verified:true,publicationAuthorizedByThisModule:false,sourceCommit:source,artifactId:candidate.signedArtifactId,
  workflowIds:Object.values(candidate.workflowRuns)
 });
 delete process.env.ZUKAIT_V444_BACKEND_PIN;
 assert.throws(()=>checkPreflight(),/Protected V444 backend/);
});
test('preflight rejects missing protected readback and unsigned or modified signed artifacts',()=>{
 delete process.env.ZUKAIT_PRODUCTION_READBACK;
 assert.throws(()=>checkPreflight(),/Independent production readback required/);
 process.env.ZUKAIT_PRODUCTION_READBACK=root;
 for(const change of [
  artifact=>null,
  artifact=>({...artifact,expired:true}),
  artifact=>({...artifact,digest:'sha256:'+'0'.repeat(64)}),
  artifact=>({...artifact,workflow_run:{...artifact.workflow_run,head_sha:'0'.repeat(40)}})
 ]){
  assert.throws(()=>checkPreflight({api:endpoint=>endpoint.includes('/artifacts/')?change(evidenceApi(endpoint)):evidenceApi(endpoint)}));
 }
 assert.throws(()=>checkPreflight({api:endpoint=>{
  const evidence=evidenceApi(endpoint);
  return evidence.id===candidate.signedAcceptanceRun?{...evidence,conclusion:'failure'}:evidence;
 }}),/Mandatory workflow did not pass/);
});
test('V444 requires backend evidence in both manifest and direct approval validation',()=>{
 const bad=structuredClone(manifest);
 Object.assign(bad.approval,{productionBackendChanges:false,backendDeploymentRequired:false});
 assert.throws(()=>validateManifest(bad),/V444 requires protected backend evidence/);
 assert.throws(()=>validateApproval({candidate,approval:{...candidate,...bad.approval,previousPublishedRelease:previous},
  acceptance:bad.acceptance,previous,authorizedOwner:owner,backendChanged:false}),/V444 requires protected backend evidence/);
});
test('rejects a candidate outside the reviewed ancestry or with changed app or backend paths',()=>{
 Git.rejectAncestor=reviewed;
 assert.throws(()=>validateManifest(manifest),/ancestry rejected/);
 Git.rejectAncestor=null;
 for(const changed of ['app/build.gradle','supabase/functions/workshop-api/index.ts']){
  Git.sourceDrift=changed+'\n';
  assert.throws(()=>validateManifest(manifest),/differs from the signed V444 review/);
 }
 Git.sourceDrift='';
 Git.gradle='versionCode 406\nversionName "V443"\n';
 assert.throws(()=>validateManifest(manifest),/versionCode 407/);
});
test('pins policy ancestry, signed source ancestry and approval commit contents',()=>{
 assert.doesNotThrow(()=>verifyApprovalCommit(manifest,approvalSha,policy));
 assert.throws(()=>verifyApprovalCommit(manifest,approvalSha,''),/Protected approval and reviewed/);
 Git.unresolvedPolicy=true;
 assert.throws(()=>verifyApprovalCommit(manifest,approvalSha,policy),/Unresolved release policy/);
 Git.unresolvedPolicy=false;
 for(const ancestor of [policy,source]){
  Git.rejectAncestor=ancestor;
  assert.throws(()=>verifyApprovalCommit(manifest,approvalSha,policy),/ancestry rejected/);
 }
 Git.rejectAncestor=null;
 Git.approvalDrift='app/build.gradle\0';
 assert.throws(()=>verifyApprovalCommit(manifest,approvalSha,policy),/Only the release approval manifest/);
 Git.approvalDrift=null;
 Git.policyDrift='scripts/reusable-release-v444-backend.cjs\n';
 assert.throws(()=>verifyApprovalCommit(manifest,approvalSha,policy),/differs from the protected reviewed policy/);
});
test('publisher routes V444 to the production-only readback and protected approval before release',()=>{
 const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/publish-approved-release.yml'),'utf8');
 const job=workflow.slice(workflow.indexOf('  release:\n'),workflow.indexOf('\n  accounts-visual-preview:'));
 const step=(name)=>job.split(/\n      - name: /).find(part=>part.startsWith(name+'\n'))??'';
 const route=step('Verify the release candidate and approval commits');
 assert.match(route,/V444\) echo "V444_QC_BACKEND=true"/);
 assert.match(route,/node scripts\/reusable-release-stock-policy\.cjs --approval release-manifest\.json/);
 assert.match(route,/ZUKAIT_RELEASE_POLICY_COMMIT: \$\{\{ vars\.ZUKAIT_RELEASE_POLICY_COMMIT \}\}/);
 const download=step('Read back the approved live production function');
 assert.match(download,/env\.V444_QC_BACKEND == 'true'/);
 assert.match(download,/secrets\.ZUKAIT_PRODUCTION_FUNCTION_READ_TOKEN/);
 assert.ok(download.includes('PROJECT='+production));
 assert.match(download,/> before\.json[\s\S]+functions download workshop-api[\s\S]+> after\.json/);
 const schemaRead=step('Read applicable production schema evidence');
 assert.match(schemaRead,/env\.V444_QC_BACKEND == 'true'/);
 assert.match(schemaRead,/\$\{V444_QC_BACKEND:-false\}.*SCHEMA=scripts\/reusable-release-v444-schema-readback\.sql/);
 assert.match(schemaRead,/secrets\.ZUKAIT_PRODUCTION_DB_READ_TOKEN/);
 assert.ok(schemaRead.includes('/projects/'+production+'/database/query/read-only'));
 const approval=step('Validate reusable manifest at protected approval commit');
 assert.match(approval,/ZUKAIT_V444_BACKEND_PIN: \$\{\{ vars\.ZUKAIT_V444_BACKEND_PIN \}\}/);
 assert.match(approval,/set -euo pipefail[\s\S]+node scripts\/reusable-release-preflight\.cjs/);
 assert.match(job,/github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/architecture-v2'/);
 assert.match(job,/Validate reusable manifest at protected approval commit[\s\S]+Verify independently approved APK[\s\S]+Create draft GitHub release/);
});
