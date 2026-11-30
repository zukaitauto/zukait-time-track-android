'use strict';
// Pure preparation and provenance checks. Never publishes or grants approval.
const assert=require('node:assert/strict');
const {classify}=require('./release-tier.cjs');
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const version=s=>{assert.match(s,/^V[1-9][0-9]*$/);const n=Number(s.slice(1));assert.ok(Number.isSafeInteger(n));return n;};
const requiredPaths=Object.freeze([
 '.github/workflows/build-apk.yml',
 '.github/workflows/build-signed-acceptance.yml',
 '.github/workflows/architecture-v2-android.yml',
 '.github/workflows/reception-check.yml',
 '.github/workflows/connection-outage-safety.yml',
 '.github/workflows/mechanical-accounting-contracts.yml'
]);
function nextVersion(previous){
 const n=version(previous.versionName);
 assert.ok(Number.isSafeInteger(previous.versionCode)&&previous.versionCode>0);
 assert.ok(n<Number.MAX_SAFE_INTEGER&&previous.versionCode<2100000000);
 return {versionName:'V'+(n+1),versionCode:previous.versionCode+1};
}
function prepare(previous,source,gradle,changed){
 assert.ok(sha(previous.sourceCommit)&&sha(source)&&source!==previous.sourceCommit);
 const expected=nextVersion(previous);
 assert.deepEqual(gradle,expected,'Build version must match next release');
 const risk=classify(changed);
 assert.ok(risk.files.length,'Empty release diff');
 return {...expected,sourceCommit:source,previousPublishedRelease:previous,risk,
 approvedForStaff:false,ownerPublicationRequested:false,
 physicalAcceptanceStatus:'NOT_PERFORMED',freshProductionBackupRestoreStatus:'NOT_PERFORMED',
 productionAuthenticatedAcceptance:'NOT_PERFORMED'};
}
function verifyEvidence(candidate,runs,artifact){
 assert.ok(sha(candidate.sourceCommit));
 assert.ok(Array.isArray(runs));
 for(const path of requiredPaths){
  const matches=runs.filter(r=>r.path===path&&r.head_sha===candidate.sourceCommit&&r.head_branch==='architecture-v2'&&r.status==='completed'&&r.conclusion==='success');
  assert.ok(matches.length,'Missing successful exact-source workflow: '+path);
 }
 const signed=runs.find(r=>r.id===artifact?.workflow_run?.id&&r.path===requiredPaths[1]&&r.head_sha===candidate.sourceCommit&&r.head_branch==='architecture-v2'&&r.status==='completed'&&r.conclusion==='success');
 assert.ok(signed,'Artifact must belong to successful exact-source signed build');
 assert.equal(artifact.expired,false);
 assert.equal(artifact.name,'ZUKAIT_SIGNED_ACCEPTANCE_APK');
 assert.ok(Number.isSafeInteger(artifact.id)&&artifact.id>0);
 assert.match(artifact.digest,/^sha256:[a-f0-9]{64}$/);
 return {sourceCommit:candidate.sourceCommit,signedAcceptanceRun:signed.id,signedArtifactId:artifact.id,signedArtifactDigest:artifact.digest};
}
module.exports={nextVersion,prepare,verifyEvidence,requiredPaths};
