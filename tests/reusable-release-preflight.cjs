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
const valid=preflight(input);
assert.equal(valid.verified,true);
assert.equal(valid.publicationAuthorizedByThisModule,false);
const invalid=[
 x=>x.manifest=manifest,
 x=>x.owner='impostor',
 x=>x.owner='',
 x=>x.manifest.approval.authorizedBy='impostor',
 x=>x.manifest.approval.releaseHeldByOwner=true,
 x=>x.manifest.approval.ownerPublicationRequested=false,
 x=>x.manifest.approval.approvedAt='invalid',
 x=>x.manifest.approval.publishNonce='short',
 x=>x.manifest.approval.backendDeploymentRequired=true,
 x=>x.manifest.approval.phase2ActivationApproved=true,
 x=>x.live.apkSha256='e'.repeat(64),
 x=>x.repository='another/repository',
 x=>delete x.manifest.acceptance.physical_android,
 x=>x.manifest.acceptance.physical_android.verifiedBy=null,
 x=>x.manifest.candidate.workflowRuns['build-apk.yml']=999,
 x=>x.git=args=>args[0]==='diff'?'supabase/migrations/change.sql\0':git(args),
 x=>x.git=args=>args[0]==='show'?'missing guard':git(args),
 x=>x.git=args=>{if(args[0]==='merge-base')throw Error('Not ancestor');return git(args);}
];
for(const mutate of invalid){
 const x={...input,manifest:structuredClone(approved),live:structuredClone(input.live)};
 mutate(x);let calls=0;const old=x.api;x.api=e=>{calls++;return old(e)};
 assert.throws(()=>preflight(x));
 // Unknown run ID needs a live API request; all other invalid inputs stop earlier.
 if(x.manifest.candidate.workflowRuns['build-apk.yml']!==999)assert.equal(calls,0);
}
for(const change of [
 r=>({...r,conclusion:'failure'}),r=>({...r,conclusion:'cancelled'}),
 r=>({...r,status:'in_progress'}),r=>({...r,head_sha:'f'.repeat(40)}),
 r=>({...r,head_branch:'main'}),r=>({...r,path:'.github/workflows/other.yml'})
])assert.throws(()=>preflight({...input,api:e=>e.includes('/runs/')?change(api(e)):api(e)}));
assert.throws(()=>preflight({...input,api:()=>{throw Error('Unavailable')}}));

// Issue #178 behavioral checks: an approval-commit match cannot override an
// immutable historical pin, and an unrelated approval commit is rejected.
const savedApprovalSha=process.env.GITHUB_SHA;
try {
 process.env.GITHUB_SHA='e'.repeat(40);
 const historical='.github/workflows/stock-live-data-safety.yml';
 const pinned='e732c05c53903bbb9615942e6a7c214bb6e14110';
 function historicalGit(args){
  if(args[0]==='diff')return historical+'\\0';
  if(args[0]==='rev-parse'&&args[1].endsWith(':'+historical))return pinned+'\\n';
  return git(args);
 }
 assert.equal(preflight({...input,git:historicalGit}).verified,true);
 assert.throws(()=>preflight({...input,git:args=>{
  if(args[0]==='rev-parse'&&args[1].endsWith(':'+historical))return 'f'.repeat(40)+'\\n';
  return historicalGit(args);
 }}),'Altered historical blob must fail');
 assert.throws(()=>preflight({...input,git:args=>{
  if(args[0]==='merge-base'&&args[2]===process.env.GITHUB_SHA)throw Error('Unrelated approval commit');
  return historicalGit(args);
 }}),'Unrelated protected approval commit must fail');
} finally {
 if(savedApprovalSha===undefined)delete process.env.GITHUB_SHA;
 else process.env.GITHUB_SHA=savedApprovalSha;
}
console.log('PASS: integrated preflight, historical blob pin behavioral checks and negative scenarios.');
