'use strict';
// Structural validation only. The protected environment must authenticate the owner.
// This module cannot authorize publication on its own.
const assert=require('node:assert/strict');
const manualChecks=Object.freeze(['client_https_restart','physical_android','physical_safari','full_data_preservation','fresh_backup_restored','pc_site_reconciled','production_backend_smoke','production_authenticated_acceptance']);
function validateApproval({candidate,approval,acceptance,previous,authorizedOwner,backendChanged}){
 assert.equal(approval.approvedForStaff,true);
 assert.equal(approval.ownerPublicationRequested,true);
 assert.equal(approval.releaseHeldByOwner,false);
 assert.equal(approval.releaseScope,'standard');
 for(const key of ['versionName','versionCode','sourceCommit','signedAcceptanceRun','signedArtifactId','signedArtifactDigest']) assert.equal(approval[key],candidate[key],key+' mismatch');
 assert.ok(Number.isSafeInteger(previous.versionCode)&&candidate.versionCode>previous.versionCode,'Release must advance');
 assert.deepEqual(approval.previousPublishedRelease,previous);
 assert.ok(typeof authorizedOwner==='string'&&authorizedOwner.trim().length>0);
 assert.equal(approval.authorizedBy,authorizedOwner);
 assert.ok(typeof approval.approvedAt==='string'&&Number.isFinite(Date.parse(approval.approvedAt)));
 assert.match(approval.publishNonce,/^[a-zA-Z0-9_-]{16,}$/);
 if(candidate.versionName==='V451')assert.equal(backendChanged,true,'V451 requires protected backend evidence');
 if(candidate.versionName==='V450')assert.equal(backendChanged,true,'V450 requires protected backend evidence');
 if(candidate.versionName==='V449')assert.equal(backendChanged,true,'V449 requires protected backend evidence');
 if(candidate.versionName==='V448')assert.equal(backendChanged,true,'V448 requires protected backend evidence');
 if(candidate.versionName==='V447')assert.equal(backendChanged,true,'V447 requires protected backend evidence');
 if(candidate.versionName==='V445')assert.equal(backendChanged,true,'V445 requires protected backend evidence');
 if(candidate.versionName==='V444')assert.equal(backendChanged,true,'V444 requires protected backend evidence');
 if(candidate.versionName==='V443')assert.equal(backendChanged,true,'V443 requires protected backend evidence');
 if(backendChanged===true) require(candidate.versionName==='V451'?'./reusable-release-v451-backend.cjs':candidate.versionName==='V450'?'./reusable-release-v450-backend.cjs':candidate.versionName==='V449'?'./reusable-release-v449-backend.cjs':candidate.versionName==='V448'?'./reusable-release-v448-backend.cjs':candidate.versionName==='V447'?'./reusable-release-v447-backend.cjs':candidate.versionName==='V445'?'./reusable-release-v445-backend.cjs':candidate.versionName==='V444'?'./reusable-release-v444-backend.cjs':candidate.versionName==='V443'?'./reusable-release-v443-backend.cjs':candidate.versionName==='V441'?'./reusable-release-v441-backend.cjs':candidate.versionName==='V440'?'./reusable-release-v440-backend.cjs':candidate.versionName==='V439'?'./reusable-release-v439-backend.cjs':candidate.versionName==='V438'?'./reusable-release-v438-backend.cjs':'./verify-v435-reception-backend.cjs').verifyPublisherSource(candidate);
 else assert.equal(backendChanged,false);
 assert.equal(approval.productionBackendChanges,backendChanged);
 assert.equal(approval.backendDeploymentRequired,backendChanged);
 assert.equal(approval.phase2ActivationApproved,false);
 assert.deepEqual(Object.keys(acceptance).sort(),[...manualChecks].sort());
 const deferred=[];
 for(const key of manualChecks){
  const check=acceptance[key];
  if(check.status==='PASSED'){
   assert.equal(check.passed,true);
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   assert.ok(typeof check.verifiedBy==='string'&&check.verifiedBy.trim().length>0);
   assert.ok(typeof check.verifiedAt==='string'&&Number.isFinite(Date.parse(check.verifiedAt)));
  }else{
   assert.equal(check.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(check.passed,false);
   assert.equal(check.verifiedBy,null);
   assert.equal(check.verifiedAt,null);
   deferred.push(key);
  }
 }
 if(deferred.length){
  const d=approval.manualDeferral;
  assert.equal(d.authorizedBy,authorizedOwner);
  assert.equal(d.sourceCommit,candidate.sourceCommit);
  assert.equal(d.versionName,candidate.versionName);
  assert.equal(d.versionCode,candidate.versionCode);
  assert.equal(d.signedAcceptanceRun,candidate.signedAcceptanceRun);
  assert.equal(d.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
  assert.ok(typeof d.reason==='string'&&d.reason.trim().length>=12);
  assert.deepEqual([...d.checks].sort(),deferred.sort());
 }else assert.ok(!approval.manualDeferral);
 return true;
}
module.exports={validateApproval,manualChecks};
