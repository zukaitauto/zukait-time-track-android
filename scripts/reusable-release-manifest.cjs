'use strict';
// Canonical version-independent release manifest. Structural validation is not
// authorization; trusted live evidence and the protected environment are required.
const assert=require('node:assert/strict');
const {workflowsFor}=require('./reusable-release-evidence.cjs');
const {manualChecks}=require('./reusable-release-approval.cjs');
function exactKeys(value,keys,label){
 assert.ok(value&&typeof value==='object'&&!Array.isArray(value),label+' must be an object');
 assert.deepEqual(Object.keys(value).sort(),[...keys].sort(),label+' fields mismatch');
}
function validateManifest(m){
 exactKeys(m,['schemaVersion','candidate','previous','approval','acceptance'],'Manifest');
 assert.equal(m.schemaVersion,1);
 const c=m.candidate;
 exactKeys(c,['versionName','versionCode','sourceCommit','signedAcceptanceRun','signedArtifactId','signedArtifactDigest','workflowRuns'],'Candidate');
 assert.match(c.versionName,/^V[1-9][0-9]*$/);
 assert.ok(Number.isSafeInteger(c.versionCode)&&c.versionCode>0);
 assert.match(c.sourceCommit,/^[a-f0-9]{40}$/);
 for(const key of ['signedAcceptanceRun','signedArtifactId'])assert.ok(Number.isSafeInteger(c[key])&&c[key]>0);
 assert.match(c.signedArtifactDigest,/^sha256:[a-f0-9]{64}$/);
 const requiredWorkflows=workflowsFor(c.versionName);
 exactKeys(c.workflowRuns,requiredWorkflows,'Workflow selection');
 for(const id of Object.values(c.workflowRuns))assert.ok(Number.isSafeInteger(id)&&id>0);
 assert.equal(new Set(Object.values(c.workflowRuns)).size,requiredWorkflows.length);
 assert.equal(c.workflowRuns['build-signed-acceptance.yml'],c.signedAcceptanceRun);
 const p=m.previous;
 exactKeys(p,['versionName','versionCode','sourceCommit','releaseTag','apkSha256'],'Previous release');
 assert.match(p.versionName,/^V[1-9][0-9]*$/);
 assert.ok(Number.isSafeInteger(p.versionCode)&&p.versionCode>0&&p.versionCode<c.versionCode);
 assert.match(p.sourceCommit,/^[a-f0-9]{40}$/);
 assert.equal(p.releaseTag,'release-'+p.versionName+'-architecture-v2');
 assert.match(p.apkSha256,/^[a-f0-9]{64}$/);
 assert.notEqual(c.sourceCommit,p.sourceCommit);
 const a=m.approval;
 exactKeys(a,['approvedForStaff','ownerPublicationRequested','releaseHeldByOwner','releaseScope','authorizedBy','approvedAt','publishNonce','productionBackendChanges','backendDeploymentRequired','phase2ActivationApproved','manualDeferral'],'Approval');
 assert.equal(a.releaseScope,'standard');
 // V447 changes production database authority; never permit the client-only path.
 if(c.versionName==='V451'){assert.equal(a.productionBackendChanges,true,'V451 requires verified cancellation and Manager Full Edit backend evidence');assert.equal(a.backendDeploymentRequired,true);}
 if(c.versionName==='V450'){assert.equal(a.productionBackendChanges,true);assert.equal(a.backendDeploymentRequired,true);}
 if(c.versionName==='V449'){
  assert.equal(a.productionBackendChanges,true,'V449 requires protected WhatsApp backend evidence');
  assert.equal(a.backendDeploymentRequired,true,'V449 requires backend deployment');
 }
 if(c.versionName==='V448'){
  assert.equal(a.productionBackendChanges,true,'V448 requires protected backend evidence');
  assert.equal(a.backendDeploymentRequired,true,'V448 requires backend deployment');
 }
 if(c.versionName==='V447'){
  assert.equal(a.productionBackendChanges,true,'V447 requires protected backend evidence');
  assert.equal(a.backendDeploymentRequired,true,'V447 requires backend deployment');
 }
 if(c.versionName==='V445')assert.equal(a.productionBackendChanges,true,'V445 requires protected backend evidence');
 if(c.versionName==='V444')assert.equal(a.productionBackendChanges,true,'V444 requires protected backend evidence');
 if(c.versionName==='V443')assert.equal(a.productionBackendChanges,true,'V443 requires protected backend evidence');
 assert.equal(a.phase2ActivationApproved,false);
 if(a.productionBackendChanges===true){
  require(c.versionName==='V451'?'./reusable-release-v451-backend.cjs':c.versionName==='V450'?'./reusable-release-v450-backend.cjs':c.versionName==='V449'?'./reusable-release-v449-backend.cjs':c.versionName==='V448'?'./reusable-release-v448-backend.cjs':c.versionName==='V447'?'./reusable-release-v447-backend.cjs':c.versionName==='V445'?'./reusable-release-v445-backend.cjs':c.versionName==='V444'?'./reusable-release-v444-backend.cjs':c.versionName==='V443'?'./reusable-release-v443-backend.cjs':c.versionName==='V441'?'./reusable-release-v441-backend.cjs':c.versionName==='V440'?'./reusable-release-v440-backend.cjs':c.versionName==='V439'?'./reusable-release-v439-backend.cjs':c.versionName==='V438'?'./reusable-release-v438-backend.cjs':'./verify-v435-reception-backend.cjs').verifyPublisherSource(c);
  assert.equal(a.backendDeploymentRequired,true);
 }else{
  assert.equal(a.productionBackendChanges,false);
  assert.equal(a.backendDeploymentRequired,false);
 }
 for(const k of ['approvedForStaff','ownerPublicationRequested','releaseHeldByOwner'])assert.equal(typeof a[k],'boolean');
 exactKeys(m.acceptance,manualChecks,'Acceptance');
 for(const k of manualChecks){
  const check=m.acceptance[k];
  exactKeys(check,['status','passed','evidence','verifiedBy','verifiedAt'],k);
  assert.ok(['PENDING','PASSED','DEFERRED_BY_OWNER_NOT_PERFORMED'].includes(check.status));
  assert.equal(check.passed,check.status==='PASSED');
  if(check.passed){
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   assert.ok(typeof check.verifiedBy==='string'&&check.verifiedBy.trim().length>0);
   assert.ok(typeof check.verifiedAt==='string'&&Number.isFinite(Date.parse(check.verifiedAt)));
  }else{
   assert.equal(check.verifiedBy,null);assert.equal(check.verifiedAt,null);
   if(check.status==='PENDING')assert.equal(check.evidence,null);
   else assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
  }
 }
 if(a.approvedForStaff){
  assert.equal(a.ownerPublicationRequested,true);assert.equal(a.releaseHeldByOwner,false);
  assert.ok(typeof a.authorizedBy==='string'&&a.authorizedBy.trim().length>0);
  assert.ok(typeof a.approvedAt==='string'&&Number.isFinite(Date.parse(a.approvedAt)));
  assert.match(a.publishNonce,/^[a-zA-Z0-9_-]{16,}$/);
  assert.ok(manualChecks.every(k=>m.acceptance[k].status!=='PENDING'));
  const deferred=manualChecks.filter(k=>m.acceptance[k].status==='DEFERRED_BY_OWNER_NOT_PERFORMED');
  if(deferred.length){
   const d=a.manualDeferral;
   exactKeys(d,['versionName','versionCode','sourceCommit','signedAcceptanceRun','authorizedBy','status','reason','checks'],'Deferral');
   for(const k of ['versionName','versionCode','sourceCommit','signedAcceptanceRun'])assert.equal(d[k],c[k]);
   assert.equal(d.authorizedBy,a.authorizedBy);
   assert.equal(d.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.ok(typeof d.reason==='string'&&d.reason.trim().length>=12);
   assert.ok(Array.isArray(d.checks));assert.deepEqual([...d.checks].sort(),deferred.sort());
  }else assert.equal(a.manualDeferral,null);
 }else{
  assert.equal(a.ownerPublicationRequested,false);assert.equal(a.releaseHeldByOwner,true);
  for(const k of ['authorizedBy','approvedAt','publishNonce','manualDeferral'])assert.equal(a[k],null);
  assert.ok(manualChecks.every(k=>m.acceptance[k].status!=='DEFERRED_BY_OWNER_NOT_PERFORMED'));
 }
 return m;
}
function approvalInput(m){
 validateManifest(m);
 return {...m.candidate,...m.approval,previousPublishedRelease:m.previous};
}
module.exports={validateManifest,approvalInput};
