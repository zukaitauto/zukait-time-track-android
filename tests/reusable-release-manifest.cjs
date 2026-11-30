'use strict';
const assert=require('node:assert/strict');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
const {collectManifest}=require('../scripts/reusable-release-live-evidence.cjs');
const {validateManifest,approvalInput}=require('../scripts/reusable-release-manifest.cjs');
const repo='fixture/repository', source='a'.repeat(40),digest='sha256:'+'b'.repeat(64);
const runs=requiredWorkflows.map((name,i)=>({id:i+1,path:'.github/workflows/'+name,head_sha:source,head_branch:'architecture-v2',status:'completed',conclusion:'success'}));
const signed=runs.find(r=>r.path.endsWith('/build-signed-acceptance.yml')).id;
const artifact={id:100,name:'ZUKAIT_SIGNED_ACCEPTANCE_APK',expired:false,digest,workflow_run:{id:signed,head_sha:source}};
const manifest={schemaVersion:1,candidate:{versionName:'V900',versionCode:900,sourceCommit:source,signedAcceptanceRun:signed,signedArtifactId:100,signedArtifactDigest:digest,workflowRuns:Object.fromEntries(requiredWorkflows.map((n,i)=>[n,i+1]))},previous:{versionName:'V899',versionCode:899,sourceCommit:'c'.repeat(40),releaseTag:'release-V899-architecture-v2',apkSha256:'d'.repeat(64)},approval:{approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,releaseScope:'standard',authorizedBy:null,approvedAt:null,publishNonce:null,productionBackendChanges:false,backendDeploymentRequired:false,phase2ActivationApproved:false,manualDeferral:null},acceptance:Object.fromEntries(manualChecks.map(k=>[k,{status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null}]))};
function api(endpoint){
 assert.ok(endpoint.startsWith('repos/'+repo+'/actions/'));
 if(endpoint.endsWith('/artifacts/100'))return structuredClone(artifact);
 const id=Number(endpoint.split('/').at(-1));
 const r=runs.find(x=>x.id===id);assert.ok(r);return structuredClone(r);
}
assert.equal(validateManifest(manifest),manifest);
assert.equal(approvalInput(manifest).releaseHeldByOwner,true);
assert.deepEqual(collectManifest(manifest,repo,api).runs,runs);
const badManifest=[
 m=>delete m.candidate.workflowRuns['build-apk.yml'],
 m=>m.candidate.workflowRuns['build-apk.yml']=signed,
 m=>m.candidate.workflowRuns['extra.yml']=99,
 m=>m.candidate.signedAcceptanceRun=99,
 m=>m.candidate.versionCode=899,
 m=>m.schemaVersion=2,
 m=>m.approval.productionBackendChanges=true,
 m=>m.approval.approvedForStaff=true,
 m=>m.acceptance.physical_android.passed=true,
 m=>m.previous.apkSha256='bad'
];
for(const mutate of badManifest){
 const m=structuredClone(manifest);mutate(m);
 let calls=0;assert.throws(()=>collectManifest(m,repo,e=>{calls++;return api(e)}));assert.equal(calls,0);
}
const badApi=[
 r=>({...r,conclusion:'failure'}),
 r=>({...r,status:'queued'}),
 r=>({...r,head_sha:'e'.repeat(40)}),
 r=>({...r,head_branch:'other'}),
 r=>({...r,path:'.github/workflows/unrelated.yml'}),
 r=>({...r,id:999})
];
for(const mutate of badApi)assert.throws(()=>collectManifest(manifest,repo,e=>e.includes('/runs/')?mutate(api(e)):api(e)));
assert.throws(()=>collectManifest(manifest,repo,()=>{throw Error('API unavailable')}));
assert.throws(()=>collectManifest(manifest,repo,e=>e.includes('/artifacts/')?{...api(e),expired:true}:api(e)));
console.log('PASS: 21 manifest and live workflow evidence assertions.');
