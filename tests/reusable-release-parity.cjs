'use strict';
const assert=require('node:assert/strict');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
const {collectManifest}=require('../scripts/reusable-release-live-evidence.cjs');
const {validateManifest,approvalInput}=require('../scripts/reusable-release-manifest.cjs');
const repo='fixture/repository', source='a'.repeat(40),digest='sha256:'+'b'.repeat(64);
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

const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {verifyStaged}=require('../scripts/reusable-release-parity.cjs');
const {manifest:makeRecord,hash,verifyPages,verifyRelease}=require('../scripts/verify-coordinated-release.cjs');
const {CERT,PACKAGE}=require('../scripts/reusable-release-apk.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'release-parity-'));
const apk=Buffer.from('synthetic accepted APK');
const evidence={...manifest.candidate,artifactDigest:digest,package:PACKAGE,certificateSha256:CERT,apkSha256:hash(apk)};
async function main(){
 try{
  for(const n of ['index.html','receptionist.html','accountant.html'])fs.writeFileSync(path.join(dir,n),'<script src="app.js"></script>');
  fs.writeFileSync(path.join(dir,'app.js'),'fixture script');
  const record=makeRecord(dir,manifest.candidate,source,apk);
  const integrity=path.join(dir,'release-integrity.json');
  const write=r=>fs.writeFileSync(integrity,JSON.stringify(r));
  write(record);
  assert.deepEqual(verifyStaged(manifest,evidence,dir,apk,source),record);
  for(const [key,value] of [['sourceCommit','f'.repeat(40)],['versionName','V901'],['versionCode',901],['artifactDigest','sha256:'+'f'.repeat(64)],['certificateSha256','f'.repeat(64)],['package','other.app'],['apkSha256','f'.repeat(64)]]){
   assert.throws(()=>verifyStaged(manifest,{...evidence,[key]:value},dir,apk,source));
  }
  assert.throws(()=>verifyStaged(manifest,evidence,dir,Buffer.from('modified'),source));
  assert.throws(()=>verifyStaged(manifest,evidence,dir,apk,'f'.repeat(40)));
  for(const [key,value] of [['sourceCommit','f'.repeat(40)],['versionName','V901'],['versionCode',901],['signedAcceptanceRun',999],['apkSha256','f'.repeat(64)]]){
   write({...record,[key]:value});assert.throws(()=>verifyStaged(manifest,evidence,dir,apk,source));
  }
  write(record);fs.appendFileSync(path.join(dir,'app.js'),'tampered');assert.throws(()=>verifyStaged(manifest,evidence,dir,apk,source));
  fs.writeFileSync(path.join(dir,'app.js'),'fixture script');
  const site='https://zukaitauto.github.io/zukait-time-track-android/';
  const repository='zukaitauto/zukait-time-track-android';
  const download='https://github.com/'+repository+'/releases/download/'+record.releaseTag+'/ZUKAIT_TIME_TRACK_LATEST.apk';
  const metadata={...record,package:PACKAGE};
  const release={tag_name:record.releaseTag,draft:false,prerelease:false,assets:[{name:'ZUKAIT_TIME_TRACK_LATEST.apk',browser_download_url:download,digest:'sha256:'+record.apkSha256}]};
  const response=(url,b)=>({url,ok:true,status:200,arrayBuffer:async()=>Buffer.from(b)});
  const fetcher=async url=>{
   if(url.startsWith(site))return response(url,fs.readFileSync(path.join(dir,new URL(url).pathname.slice(new URL(site).pathname.length))));
   if(url===download)return response(url,apk);
   if(url.includes('raw.githubusercontent.com'))return response(url,JSON.stringify(metadata));
   if(url.includes('api.github.com'))return response(url,JSON.stringify(release));
   throw Error('Unexpected URL');
  };
  await verifyPages(record,dir,fetcher);await verifyRelease(record,fetcher);
  await assert.rejects(()=>verifyPages(record,dir,async url=>url===site+'app.js'?response(url,'stale'):fetcher(url)));
  await assert.rejects(()=>verifyRelease(record,async url=>url===download?response(url,'wrong apk'):fetcher(url)));
  await assert.rejects(()=>verifyRelease(record,async url=>url.includes('raw.githubusercontent.com')?response(url,JSON.stringify({...metadata,versionCode:899})):fetcher(url)));
  await assert.rejects(()=>verifyRelease(record,async url=>url.includes('api.github.com')?response(url,JSON.stringify({...release,draft:true})):fetcher(url)));
  console.log('PASS: staged Android/Web parity and simulated public delivery mismatch scenarios.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
