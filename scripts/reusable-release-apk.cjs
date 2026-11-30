'use strict';
// Verify exact downloaded artifact bytes and APK identity. No publishing privileges.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {validateManifest}=require('./reusable-release-manifest.cjs');
const PACKAGE='com.zukait.timetrack';
const CERT='63886438214503d468f053b44afe34baf008019f674e065a09b14ae8bf451af0';
const APK='ZUKAIT_TIME_TRACK_LATEST.apk';
function sha(bytes){return crypto.createHash('sha256').update(bytes).digest('hex');}
function verifyIdentity(candidate,certOutput,badging){
 const certs=[...certOutput.matchAll(/^Signer #(\d+) certificate SHA-256 digest:\s*([a-fA-F0-9:]+)\s*$/gm)];
 assert.equal(certs.length,1,'Exactly one signer required');
 assert.equal(certs[0][1],'1');
 assert.equal(certs[0][2].replace(/:/g,'').toLowerCase(),CERT,'Signing certificate mismatch');
 const lines=badging.split(/\r?\n/).filter(x=>x.startsWith('package: '));
 assert.equal(lines.length,1,'Missing or ambiguous package metadata');
 const fields=Object.fromEntries([...lines[0].matchAll(/([A-Za-z][A-Za-z0-9]*)='([^']*)'/g)].map(m=>[m[1],m[2]]));
 assert.equal(fields.name,PACKAGE);assert.equal(fields.versionCode,String(candidate.versionCode));assert.equal(fields.versionName,candidate.versionName);
 return true;
}
function verifyArchive(candidate,archive){
 assert.equal('sha256:'+sha(archive),candidate.signedArtifactDigest,'Downloaded artifact digest mismatch');
}
// Verify the raw GitHub artifact ZIP before extracting. Accept exactly one APK
// entry with the expected basename; never extract arbitrary archive paths.
function verifyDownloaded(manifest,archivePath,apkPath,buildTools,run=execFileSync){
 validateManifest(manifest);
 const c=manifest.candidate;
 const archive=fs.readFileSync(archivePath);verifyArchive(c,archive);
 const opts={encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024};
 const entries=run('unzip',['-Z1',archivePath],opts).trim().split(/\r?\n/);
 assert.deepEqual(entries,[APK],'Unexpected artifact entries');
 const bytes=run('unzip',['-p',archivePath,APK],{timeout:120000,maxBuffer:256*1024*1024});
 assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0);
 // Exclusive output prevents silently replacing an existing file.
 fs.writeFileSync(apkPath,bytes,{flag:'wx',mode:0o600});
 try{
  const cert=run(path.join(buildTools,'apksigner'),['verify','--verbose','--print-certs',apkPath],opts);
  const badging=run(path.join(buildTools,'aapt'),['dump','badging',apkPath],opts);
  verifyIdentity(c,cert,badging);
  assert.equal(sha(fs.readFileSync(apkPath)),sha(bytes),'APK changed during verification');
  return {sourceCommit:c.sourceCommit,versionName:c.versionName,versionCode:c.versionCode,package:PACKAGE,certificateSha256:CERT,apkSha256:sha(bytes),artifactDigest:c.signedArtifactDigest};
 }catch(e){fs.unlinkSync(apkPath);throw e;}
}
if(require.main===module){
 const [manifestPath,archivePath,apkPath,buildTools]=process.argv.slice(2);
 assert.ok(manifestPath&&archivePath&&apkPath&&buildTools,'Usage: manifest.json artifact.zip output.apk build-tools-directory');
 console.log(JSON.stringify(verifyDownloaded(JSON.parse(fs.readFileSync(manifestPath,'utf8')),archivePath,apkPath,buildTools)));
}
module.exports={verifyIdentity,verifyArchive,verifyDownloaded,CERT,PACKAGE};
