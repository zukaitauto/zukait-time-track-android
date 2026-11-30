'use strict';
// Bind the staged web manifest and exact verified APK to one approved candidate.
// This is a read-only gate; public delivery still needs verify-coordinated-release.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {validateManifest}=require('./reusable-release-manifest.cjs');
const {manifest,hash}=require('./verify-coordinated-release.cjs');
const {CERT,PACKAGE}=require('./reusable-release-apk.cjs');
function verifyStaged(m,apkEvidence,dir,apk,source){
 validateManifest(m);
 const c=m.candidate;
 for(const k of ['sourceCommit','versionName','versionCode'])assert.equal(apkEvidence[k],c[k],k+' APK mismatch');
 assert.equal(apkEvidence.artifactDigest,c.signedArtifactDigest);
 assert.equal(apkEvidence.package,PACKAGE);
 assert.equal(apkEvidence.certificateSha256,CERT);
 assert.equal(apkEvidence.apkSha256,hash(apk));
 assert.equal(source,c.sourceCommit);
 const record=manifest(dir,c,source,apk);
 const staged=JSON.parse(fs.readFileSync(require('node:path').join(dir,'release-integrity.json'),'utf8'));
 assert.deepEqual(staged,record,'Staged web release differs from verified candidate');
 return record;
}
module.exports={verifyStaged};
