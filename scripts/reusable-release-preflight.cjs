'use strict';
// Read-only preflight for the future protected publisher. Owner identity must
// come from a separately trusted environment configuration, not the manifest.
const assert=require('node:assert/strict');
const {validateManifest,approvalInput}=require('./reusable-release-manifest.cjs');
const {validateApproval}=require('./reusable-release-approval.cjs');
const {collectManifest}=require('./reusable-release-live-evidence.cjs');
const {verifyClientOnly,verifyApprovalCommit}=require('./reusable-release-stock-policy.cjs');
function preflight({manifest,live,owner,repository,api,git}){
 validateManifest(manifest);
 assert.equal(repository,'zukaitauto/zukait-time-track-android');
 let safety;
 if(manifest.approval.productionBackendChanges){
  const fs=require('node:fs'),path=require('node:path');
  const dir=process.env.ZUKAIT_PRODUCTION_READBACK;
  assert.ok(dir,'Independent production readback required');
  const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  assert.deepEqual(manifest.previous,live,'Previous live release mismatch');
  if(manifest.candidate.versionName==='V451'){
   safety=require('./reusable-release-v451-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'));
  }else if(manifest.candidate.versionName==='V450'){
   safety=require('./reusable-release-v450-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    JSON.parse(process.env.ZUKAIT_V450_PRODUCTION_PIN||'null'));
  }else if(manifest.candidate.versionName==='V449'){
   safety=require('./reusable-release-v449-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    JSON.parse(process.env.ZUKAIT_V449_PRODUCTION_PIN||'null'));
  }else if(manifest.candidate.versionName==='V448'){
   safety=require('./reusable-release-v448-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    JSON.parse(process.env.ZUKAIT_V448_PRODUCTION_PIN||'null'),read('v448-activation.json'));
  }else if(manifest.candidate.versionName==='V447'){
   safety=require('./reusable-release-v447-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    JSON.parse(process.env.ZUKAIT_V447_PRODUCTION_PIN||'null'),read('v447-activation.json'));
  }else if(manifest.candidate.versionName==='V445'){
   safety=require('./reusable-release-v445-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    process.env.ZUKAIT_V445_BACKEND_PIN,process.env.ZUKAIT_V444_BACKEND_PIN,
    JSON.parse(process.env.ZUKAIT_V445_LIVE_BASELINE||'null'));
  }else if(manifest.candidate.versionName==='V444'){
   safety=require('./reusable-release-v444-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    process.env.ZUKAIT_V444_BACKEND_PIN);
  }else if(manifest.candidate.versionName==='V443'){
   safety=require('./reusable-release-v443-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'),
    process.env.ZUKAIT_V443_BACKEND_PIN);
  }else if(manifest.candidate.versionName==='V441'){
   safety=require('./reusable-release-v441-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'));
  }else if(manifest.candidate.versionName==='V440'){
   safety=require('./reusable-release-v440-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'));
  }else if(manifest.candidate.versionName==='V439'){
   safety=require('./reusable-release-v439-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'));
  }else if(manifest.candidate.versionName==='V438'){
   safety=require('./reusable-release-v438-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'),read('schema.json'));
  }else{
   safety=require('./verify-v435-reception-backend.cjs').verifyDownloadedProduction(
    manifest.candidate,live,read('before.json'),read('after.json'),path.join(dir,'supabase/functions/workshop-api'));
  }
 }else safety=verifyClientOnly(manifest,live,git);
 validateApproval({candidate:manifest.candidate,approval:approvalInput(manifest),acceptance:manifest.acceptance,previous:live,authorizedOwner:owner,backendChanged:safety.backendChanged});
 const evidence=collectManifest(manifest,repository,api);
 return {verified:true,publicationAuthorizedByThisModule:false,sourceCommit:evidence.candidate.sourceCommit,artifactId:evidence.artifact.id,workflowIds:evidence.runs.map(r=>r.id)};
}
module.exports={preflight};
if(require.main===module){
 const fs=require('node:fs'),{execFileSync}=require('node:child_process');
 const [manifestPath]=process.argv.slice(2);
 assert.ok(manifestPath);
 const repository=process.env.GITHUB_REPOSITORY;
 const api=endpoint=>JSON.parse(execFileSync('gh',['api',endpoint],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024}));
 assert.equal(repository,'zukaitauto/zukait-time-track-android');
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 // Read current release independently from the production branch and release API.
 const liveRecord=api('repos/'+repository+'/contents/latest-version.json?ref=architecture-v2');
 const current=JSON.parse(Buffer.from(liveRecord.content,'base64').toString('utf8'));
 const live=Object.fromEntries(['versionName','versionCode','sourceCommit','releaseTag','apkSha256'].map(k=>[k,current[k]]));
 verifyApprovalCommit(manifest,process.env.GITHUB_SHA,process.env.ZUKAIT_RELEASE_POLICY_COMMIT);
 const release=api('repos/'+repository+'/releases/tags/'+encodeURIComponent(live.releaseTag));
 assert.equal(release.tag_name,live.releaseTag);assert.equal(release.draft,false);assert.equal(release.prerelease,false);
 const assets=release.assets.filter(a=>a.name==='ZUKAIT_TIME_TRACK_LATEST.apk');
 assert.equal(assets.length,1);assert.equal(assets[0].digest,'sha256:'+live.apkSha256);
 console.log(JSON.stringify(preflight({manifest,live,owner:process.env.ZUKAIT_AUTHORIZED_RELEASE_OWNER,repository,api})));
}
