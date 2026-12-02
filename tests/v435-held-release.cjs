'use strict';
const assert=require('node:assert/strict');
const {validateManifest}=require('../scripts/reusable-release-manifest.cjs');
const m=require('../release-manifest.json'),r=require('../release-request.json');
assert.equal(m.candidate.versionName,r.versionName);assert.equal(m.candidate.versionCode,r.versionCode);
for(const k of ['approvedForStaff','ownerPublicationRequested','releaseHeldByOwner','productionBackendChanges','backendDeploymentRequired','phase2ActivationApproved'])assert.equal(m.approval[k],r[k]);
if(r.approvedForStaff===false&&r.releasePreparation?.status==='V435_RECEPTION_BACKEND_QA_PENDING'){
 for(const k of ['sourceCommit','signedAcceptanceRun','signedArtifactId','signedArtifactDigest'])assert.equal(m.candidate[k],null);
 assert.ok(Object.values(m.candidate.workflowRuns).every(v=>v===null));
 assert.equal(m.approval.releaseHeldByOwner,true);assert.equal(m.approval.phase2ActivationApproved,false);
 assert.ok(Object.values(m.acceptance).every(v=>v.status==='PENDING'&&v.passed===false));
 assert.throws(()=>validateManifest(m),'Incomplete backend candidate must not authorize publication');
}
console.log('PASS: candidate version and scope match; held evidence cannot authorize publication');
