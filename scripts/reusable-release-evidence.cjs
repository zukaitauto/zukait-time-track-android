'use strict';
// Reusable evidence preflight. Does not grant approval or publish.
const assert = require('node:assert/strict');
const requiredWorkflows = Object.freeze([
 'build-apk.yml','accountant-qa.yml','architecture-v2-android.yml',
 'stock-live-data-safety.yml','connection-outage-safety.yml',
 'mechanical-accounting-contracts.yml','build-signed-acceptance.yml','reception-check.yml'
]);
const workflowsFor = version => ['V449','V450'].includes(version) ? [...requiredWorkflows,'ns2-consolidated-regression.yml','reusable-release-tests.yml'] : ['V447','V448'].includes(version)
 ? [...requiredWorkflows,'ns2-consolidated-regression.yml'] : requiredWorkflows;
function validateEvidence({candidate, runs, artifact}) {
 assert.match(candidate.versionName,/^V[1-9][0-9]*$/);
 assert.ok(Number.isSafeInteger(candidate.versionCode)&&candidate.versionCode>0);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 assert.ok(Array.isArray(runs));
 for(const name of workflowsFor(candidate.versionName)){
  const matches=runs.filter(r=>r.path==='.github/workflows/'+name);
  assert.equal(matches.length,1,'Exactly one selected run required: '+name);
  const r=matches[0];
  assert.ok(Number.isSafeInteger(r.id)&&r.id>0);
  assert.equal(r.head_sha,candidate.sourceCommit,'Source mismatch: '+name);
  assert.equal(r.head_branch,'architecture-v2');
  assert.equal(r.status,'completed');
  assert.equal(r.conclusion,'success','Mandatory workflow did not pass: '+name);
 }
 const signed=runs.find(r=>r.path==='.github/workflows/build-signed-acceptance.yml');
 assert.equal(new Set(runs.map(r=>r.id)).size,runs.length,'Duplicate run ID');
 assert.equal(signed.id,candidate.signedAcceptanceRun);
 assert.equal(artifact.id,candidate.signedArtifactId);
 assert.equal(artifact.name,'ZUKAIT_SIGNED_ACCEPTANCE_APK');
 assert.equal(artifact.expired,false);
 assert.match(candidate.signedArtifactDigest,/^sha256:[a-f0-9]{64}$/);
 assert.equal(artifact.digest,candidate.signedArtifactDigest);
 assert.equal(artifact.workflow_run?.id,signed.id);
 assert.equal(artifact.workflow_run?.head_sha,candidate.sourceCommit);
 return true;
}
module.exports={validateEvidence,requiredWorkflows,workflowsFor};
