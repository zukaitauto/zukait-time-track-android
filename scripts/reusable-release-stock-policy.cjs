'use strict';
// Fail-closed client-only policy. No SQL, deployment, or feature activation.
// Compare against the independently verified live source, not a caller-supplied diff.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {validateManifest}=require('./reusable-release-manifest.cjs');
const fs=require('node:fs');
const git=(args)=>execFileSync('git',args,{encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024});
const shaPattern=/^[a-f0-9]{40}$/;
function checkChangedPaths(paths){
 assert.ok(Array.isArray(paths));
 for(const p of paths){
  assert.ok(typeof p==='string'&&p.length>0&&!p.startsWith('/')&&!p.includes('\\')&&!p.split('/').includes('..'));
  // Deliberate allowlist: all other paths require separate reviewed backend policy.
  assert.ok(/^(app\/src\/main\/(assets|java|res)\/|tests\/)/.test(p)||p==='app/build.gradle'||p==='release-request.json'||p==='release-ui-request.json'||p==='release-manifest.json','Non-client or release infrastructure change: '+p);
  assert.ok(!/(^|\/)(supabase|migrations?|\.github)(\/|$)/i.test(p)&&! /\.(sql|sh|ps1|ya?ml)$/i.test(p),'Potential deployment or database change: '+p);
 }
 return true;
}
// Trusted once per release-engineering update, independently of candidate approval.
const infrastructure=['.github/','scripts/','docs/REUSABLE_RELEASE_TRIGGER.md'];
const isInfrastructure=path=>infrastructure.some(rule=>rule.endsWith('/')?path.startsWith(rule):path===rule);
function changedPaths(from,to,run){
 const diff=run(['diff','--no-renames','--name-only','-z',from,to,'--']);
 assert.ok(typeof diff==='string'&&(diff===''||diff.endsWith('\0')));
 return diff.split('\0').filter(Boolean);
}

function verifyApprovalCommit(manifest,approvalSha,policySha,run=git){
 validateManifest(manifest);
 const source=manifest.candidate.sourceCommit;
 for(const sha of [approvalSha,policySha]){
  assert.match(sha||'',shaPattern,'Protected approval and reviewed release policy commits required');
  assert.equal(run(['rev-parse',sha+'^{commit}']).trim(),sha,'Unresolved release policy or approval commit');
 }
 run(['merge-base','--is-ancestor',policySha,source]);
 run(['merge-base','--is-ancestor',source,approvalSha]);
 const drift=changedPaths(source,approvalSha,run).filter(path=>path!=='release-manifest.json');
 assert.deepEqual(drift,[],'Only the release approval manifest may differ after signing');
 for(const ref of [source,approvalSha]){
  assert.equal(run(['diff','--name-only',policySha,ref,'--',...infrastructure]),'',
   'Release infrastructure differs from the protected reviewed policy');
 }
}

function verifyClientOnly(manifest,verifiedLive,run=git){
 validateManifest(manifest);
 assert.deepEqual(manifest.previous,verifiedLive,'Previous live release mismatch');
 const base=verifiedLive.sourceCommit,head=manifest.candidate.sourceCommit;
 assert.match(base,shaPattern);
 run(['merge-base','--is-ancestor',base,head]);
 const paths=changedPaths(base,head,run);
 checkChangedPaths(paths.filter(path=>path!=='latest-version.json'&&!isInfrastructure(path)));
 const html=run(['show',head+':app/src/main/assets/offline_test.html']);
 assert.ok(html.includes('window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true'),'Stock preview guard missing');
 return {backendChanged:false,phase2ActivationApproved:false,changedPaths:paths};
}

if(require.main===module){
 const [mode,file]=process.argv.slice(2);
 assert.equal(mode,'--approval');
 const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(manifest.approval.approvedForStaff,true,'Held manifest cannot publish');
 verifyApprovalCommit(manifest,process.env.GITHUB_SHA,process.env.ZUKAIT_RELEASE_POLICY_COMMIT);
}
module.exports={checkChangedPaths,verifyClientOnly,verifyApprovalCommit};
