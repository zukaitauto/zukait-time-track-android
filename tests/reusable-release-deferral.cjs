'use strict';
const assert=require('node:assert/strict');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
const {collectManifest}=require('../scripts/reusable-release-live-evidence.cjs');
const {validateManifest,approvalInput}=require('../scripts/reusable-release-manifest.cjs');
const repo='zukaitauto/zukait-time-track-android', source='a'.repeat(40),digest='sha256:'+'b'.repeat(64);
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

const {preflight}=require('../scripts/reusable-release-preflight.cjs');
const owner='fixture-owner';
const approved=structuredClone(manifest);
Object.assign(approved.approval,{approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false,authorizedBy:owner,approvedAt:'2026-11-30T12:00:00Z',publishNonce:'fixture-unique-nonce-900'});
for(const key of manualChecks)approved.acceptance[key]={status:'PASSED',passed:true,evidence:'Synthetic test evidence only',verifiedBy:'fixture-tester',verifiedAt:'2026-11-30T11:00:00Z'};
function git(args){
 if(args[0]==='rev-parse')return args[1].split('^')[0]+'\n';
 if(args[0]==='merge-base')return '';
 if(args[0]==='diff')return 'app/src/main/assets/purchaser.js\0';
 if(args[0]==='show')return 'window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true';
 throw Error('Unexpected git command');
}
const input={manifest:approved,live:structuredClone(approved.previous),owner,repository:repo,api,git};

const deferredKeys=['physical_android','physical_safari','fresh_backup_restored','production_authenticated_acceptance'];
const deferred=structuredClone(approved);
function defer(m,keys){
 for(const k of keys)m.acceptance[k]={status:'DEFERRED_BY_OWNER_NOT_PERFORMED',passed:false,evidence:'Synthetic owner deferral evidence',verifiedBy:null,verifiedAt:null};
 const {versionName,versionCode,sourceCommit,signedAcceptanceRun}=m.candidate;
 m.approval.manualDeferral={versionName,versionCode,sourceCommit,signedAcceptanceRun,authorizedBy:owner,status:'DEFERRED_BY_OWNER_NOT_PERFORMED',reason:'Synthetic owner authorized deferral',checks:[...keys]};
 return m;
}
defer(deferred,deferredKeys);
assert.equal(preflight({...input,manifest:deferred}).verified,true);
assert.equal(preflight({...input,manifest:defer(structuredClone(approved),manualChecks)}).verified,true);
assert.equal(preflight({...input,manifest:approved}).verified,true);
const cases=[
 m=>delete m.approval.manualDeferral,
 m=>m.approval.manualDeferral=null,
 m=>m.approval.manualDeferral.authorizedBy='other-owner',
 m=>m.approval.manualDeferral.sourceCommit='f'.repeat(40),
 m=>m.approval.manualDeferral.versionName='V901',
 m=>m.approval.manualDeferral.versionCode=901,
 m=>m.approval.manualDeferral.signedAcceptanceRun=999,
 m=>m.approval.manualDeferral.status='PASSED',
 m=>m.approval.manualDeferral.reason='short',
 m=>m.approval.manualDeferral.checks.pop(),
 m=>m.approval.manualDeferral.checks.push('client_https_restart'),
 m=>m.approval.manualDeferral.checks.push(deferredKeys[0]),
 m=>m.acceptance.physical_android.passed=true,
 m=>m.acceptance.physical_android.verifiedBy='fake-tester',
 m=>m.acceptance.physical_android.verifiedAt='2026-11-30T12:00:00Z',
 m=>m.acceptance.physical_android.evidence=null,
 m=>m.acceptance.physical_android.status='PENDING',
 m=>m.approval.releaseHeldByOwner=true,
 m=>m.approval.ownerPublicationRequested=false,
 m=>m.approval.productionBackendChanges=true
];
for(const mutate of cases){
 const m=structuredClone(deferred);mutate(m);let calls=0;
 assert.throws(()=>preflight({...input,manifest:m,api:e=>{calls++;return api(e)}}));
 assert.equal(calls,0);
}
assert.throws(()=>preflight({...input,manifest:deferred,owner:'unauthorized'}));
assert.throws(()=>preflight({...input,manifest:deferred,api:e=>e.includes('/runs/')?{...api(e),conclusion:'failure'}:api(e)}));
const stale=structuredClone(approved);stale.approval.manualDeferral=deferred.approval.manualDeferral;
assert.throws(()=>preflight({...input,manifest:stale}));
console.log('PASS: 26 manual acceptance and deferral scenarios (synthetic evidence only).');
