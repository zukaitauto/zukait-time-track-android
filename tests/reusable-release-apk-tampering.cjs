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

const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {verifyDownloaded,CERT,PACKAGE}=require('../scripts/reusable-release-apk.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'release-apk-test-'));
const apk='ZUKAIT_TIME_TRACK_LATEST.apk';
const bytes=Buffer.from('synthetic APK bytes, not a real signed Android package');
const cert='Signer #1 certificate SHA-256 digest: '+CERT+'\n';
const badging="package: name='"+PACKAGE+"' versionCode='900' versionName='V900'\n";
let count=0;
try{
 fs.writeFileSync(path.join(root,apk),bytes);
 fs.writeFileSync(path.join(root,'extra.txt'),'unexpected');
 const archive=path.join(root,'candidate.zip');
 execFileSync('zip',['-q',archive,apk],{cwd:root});
 const extra=path.join(root,'extra.zip');
 execFileSync('zip',['-q',extra,apk,'extra.txt'],{cwd:root});
 const digestOf=p=>'sha256:'+crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
 const m=structuredClone(manifest);m.candidate.signedArtifactDigest=digestOf(archive);
 const output=path.join(root,'verified.apk');
 function tools(cmd,args,opts){
  if(cmd==='unzip')return execFileSync(cmd,args,opts);
  if(cmd.endsWith('/apksigner'))return cert;
  if(cmd.endsWith('/aapt'))return badging;
  throw Error('Unexpected command');
 }
 const verify=(x=m,zip=archive,run=tools)=>verifyDownloaded(x,zip,output,'/fixture/tools',run);
 const result=verify();
 assert.equal(result.sourceCommit,m.candidate.sourceCommit);
 assert.equal(result.apkSha256,crypto.createHash('sha256').update(bytes).digest('hex'));count++;
 assert.throws(()=>verify(),/EEXIST/);assert.deepEqual(fs.readFileSync(output),bytes);count++;
 fs.unlinkSync(output);
 const reject=(fn)=>{assert.throws(fn);assert.equal(fs.existsSync(output),false);count++;};
 const tampered=path.join(root,'tampered.zip');fs.writeFileSync(tampered,Buffer.concat([fs.readFileSync(archive),Buffer.from('tamper')]));
 reject(()=>verify(m,tampered));
 const extraManifest=structuredClone(m);extraManifest.candidate.signedArtifactDigest=digestOf(extra);
 reject(()=>verify(extraManifest,extra));
 reject(()=>verify(m,archive,(cmd,args,opts)=>{if(cmd.endsWith('/apksigner'))throw Error('signature failed');return tools(cmd,args,opts)}));
 reject(()=>verify(m,archive,(cmd,args,opts)=>cmd.endsWith('/apksigner')?cert.replace(CERT,'f'.repeat(64)):tools(cmd,args,opts)));
 reject(()=>verify(m,archive,(cmd,args,opts)=>cmd.endsWith('/aapt')?badging.replace(PACKAGE,'other.app'):tools(cmd,args,opts)));
 reject(()=>verify(m,archive,(cmd,args,opts)=>cmd.endsWith('/aapt')?badging.replace("'900'","'899'"):tools(cmd,args,opts)));
 reject(()=>verify(m,archive,(cmd,args,opts)=>cmd.endsWith('/aapt')?badging.replace("'V900'","'V901'"):tools(cmd,args,opts)));
 reject(()=>verify(m,archive,(cmd,args,opts)=>{if(cmd.endsWith('/aapt')){fs.appendFileSync(output,'modified');return badging;}return tools(cmd,args,opts)}));
 // The archive digest is not proof of the source by itself: GitHub run and artifact provenance are separately mandatory.
 for(const mutate of [
  (r,e)=>e.includes('/runs/')?({...r,head_sha:'f'.repeat(40)}):r,
  (r,e)=>e.includes('/artifacts/')?({...r,workflow_run:{...r.workflow_run,head_sha:'f'.repeat(40)}}):r,
  (r,e)=>e.includes('/artifacts/')?({...r,workflow_run:{...r.workflow_run,id:999}}):r
 ]){
  const a=structuredClone(manifest);
  assert.throws(()=>collectManifest(a,repo,e=>mutate(api(e),e)));
  count++;
 }
 console.log('PASS: '+count+' archive, APK extraction and provenance scenarios; Android tool outputs simulated.');
}finally{fs.rmSync(root,{recursive:true,force:true});}
