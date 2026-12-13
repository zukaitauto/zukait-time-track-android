'use strict';
const assert=require('node:assert/strict');
const {validateEvidence,requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
const {validateApproval,manualChecks}=require('../scripts/reusable-release-approval.cjs');
const source='a'.repeat(40),digest='sha256:'+'b'.repeat(64);
const candidate={versionName:'V900',versionCode:900,sourceCommit:source,signedAcceptanceRun:7,signedArtifactId:100,signedArtifactDigest:digest};
const runs=requiredWorkflows.map((name,i)=>({id:i+1,path:'.github/workflows/'+name,head_sha:source,head_branch:'architecture-v2',status:'completed',conclusion:'success'}));
const artifact={id:100,name:'ZUKAIT_SIGNED_ACCEPTANCE_APK',expired:false,digest,workflow_run:{id:7,head_sha:source}};
const ev={candidate,runs,artifact};
assert.equal(validateEvidence(ev),true);
const reject=(validator,input,mutate)=>{const bad=structuredClone(input);mutate(bad);assert.throws(()=>validator(bad));};
for(const mutate of [
 x=>x.runs.pop(),x=>x.runs.push(x.runs[0]),x=>x.runs[0].id=2,
 x=>x.runs[0].conclusion='failure',x=>x.runs[0].status='in_progress',
 x=>x.runs[0].head_sha='c'.repeat(40),x=>x.runs[0].head_branch='main',
 x=>x.artifact.expired=true,x=>x.artifact.digest='sha256:'+'c'.repeat(64),
 x=>x.artifact.workflow_run.id=8,x=>x.artifact.workflow_run.head_sha='c'.repeat(40),
 x=>x.candidate.signedAcceptanceRun=8,x=>x.candidate.signedArtifactId=101
])reject(validateEvidence,ev,mutate);
const previous={versionName:'V899',versionCode:899,sourceCommit:'d'.repeat(40)};
const authorizedOwner='fixture-owner';
const acceptance=Object.fromEntries(manualChecks.map(k=>[k,{status:'DEFERRED_BY_OWNER_NOT_PERFORMED',passed:false,verifiedBy:null,verifiedAt:null}]));
const approval={...candidate,approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false,releaseScope:'standard',previousPublishedRelease:previous,authorizedBy:authorizedOwner,approvedAt:'2026-11-30T12:00:00Z',publishNonce:'fixture-release-nonce-900',productionBackendChanges:false,backendDeploymentRequired:false,phase2ActivationApproved:false,manualDeferral:{...candidate,authorizedBy:authorizedOwner,status:'DEFERRED_BY_OWNER_NOT_PERFORMED',reason:'Fixture only: owner deferred manual testing',checks:[...manualChecks]}};
const ap={candidate,approval,acceptance,previous,authorizedOwner,backendChanged:false};
assert.equal(validateApproval(ap),true);
for(const mutate of [
 x=>x.approval.approvedForStaff=false,x=>x.approval.ownerPublicationRequested=false,x=>x.approval.releaseHeldByOwner=true,
 x=>x.approval.sourceCommit='c'.repeat(40),x=>x.approval.signedArtifactDigest='sha256:'+'c'.repeat(64),
 x=>x.approval.authorizedBy='impostor',x=>x.authorizedOwner='',x=>x.backendChanged=true,
 x=>x.approval.productionBackendChanges=true,x=>x.approval.backendDeploymentRequired=true,
 x=>x.approval.phase2ActivationApproved=true,x=>x.previous.versionCode=900,x=>x.approval.publishNonce='short',
 x=>delete x.approval.manualDeferral,x=>x.approval.manualDeferral.checks.pop(),
 x=>x.approval.manualDeferral.sourceCommit='c'.repeat(40),x=>x.acceptance.physical_android.passed=true,
 x=>x.acceptance.physical_android.verifiedBy='fake',x=>delete x.acceptance.fresh_backup_restored,
 x=>x.acceptance.production_authenticated_acceptance.status='PENDING'
])reject(validateApproval,ap,mutate);
console.log('PASS: reusable release evidence and approval positive and negative fixtures (35 cases).');

const {collect}=require('../scripts/reusable-release-live-evidence.cjs');
const liveCandidate={...candidate,workflowRuns:Object.fromEntries(requiredWorkflows.map((name,i)=>[name,i+1]))};
const repository='fixture-owner/fixture-repo';
const fixtureApi=endpoint=>{
 const prefix='repos/'+repository+'/actions/';
 assert.ok(endpoint.startsWith(prefix));
 const tail=endpoint.slice(prefix.length);
 if(tail==='artifacts/100')return structuredClone(artifact);
 const match=/^runs\/(\d+)$/.exec(tail);
 assert.ok(match,'Unexpected API endpoint');
 const result=runs.find(run=>run.id===Number(match[1]));
 assert.ok(result);
 return structuredClone(result);
};
assert.deepEqual(collect(liveCandidate,repository,fixtureApi).runs,runs);
assert.throws(()=>collect(liveCandidate,repository,()=>{throw Error('API unavailable');}),/API unavailable/);
assert.throws(()=>collect(liveCandidate,repository,e=>({...fixtureApi(e),id:999})));
assert.throws(()=>collect(liveCandidate,repository,e=>({...fixtureApi(e),head_sha:'c'.repeat(40)})));
assert.throws(()=>collect(liveCandidate,repository,e=>e.includes('/artifacts/')?{...fixtureApi(e),expired:true}:fixtureApi(e)));
assert.throws(()=>collect({...liveCandidate,workflowRuns:{}},repository,fixtureApi),/Missing selected run/);
assert.throws(()=>collect(liveCandidate,'bad/repo/extra',fixtureApi));
assert.throws(()=>collect({...liveCandidate,signedArtifactId:-1},repository,fixtureApi));
console.log('PASS: eight live evidence collector fixtures including API failure and tampering.');

// Exercise the real V445 approval path, not only the isolated backend validator.
const v445=structuredClone(ap);
Object.assign(v445.candidate,{versionName:'V445',versionCode:408,sourceCommit:'aea7e35a85f72b45e3b3d83ad11a743ca2345dfa'});
v445.previous={versionName:'V444',versionCode:407,sourceCommit:'e51210dbadf247bc490613d393dc92b623ccbcac'};
Object.assign(v445.approval,v445.candidate,{previousPublishedRelease:v445.previous,productionBackendChanges:true,backendDeploymentRequired:true});
Object.assign(v445.approval.manualDeferral,v445.candidate);
v445.backendChanged=true;
assert.equal(validateApproval(v445),true);
assert.throws(()=>validateApproval({...v445,backendChanged:false}),/V445 requires protected backend evidence/);
reject(validateApproval,v445,x=>{x.candidate.sourceCommit='1ab22455b4b8fc86c12c321e87f06420c5ace826';x.approval.sourceCommit=x.candidate.sourceCommit;x.approval.manualDeferral.sourceCommit=x.candidate.sourceCommit;});
console.log('PASS: actual V445 approval routing and mandatory backend evidence.');
