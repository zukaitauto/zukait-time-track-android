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
function verifyClientOnly(manifest,verifiedLive,run=git){
 validateManifest(manifest);
 assert.deepEqual(manifest.previous,verifiedLive,'Previous live release mismatch');
 const base=verifiedLive.sourceCommit,head=manifest.candidate.sourceCommit;
 assert.match(base,shaPattern);assert.match(head,shaPattern);
 assert.equal(run(['rev-parse',base+'^{commit}']).trim(),base);
 assert.equal(run(['rev-parse',head+'^{commit}']).trim(),head);
 run(['merge-base','--is-ancestor',base,head]);
 // --no-renames includes both old and new paths, including deleted backend files.
 const diff=run(['diff','--no-renames','--name-only','-z',base,head,'--']);
 assert.ok(typeof diff==='string'&&(diff===''||diff.endsWith('\0')));
 const paths=diff.split('\0').filter(Boolean);
 checkChangedPaths(paths);
 const html=run(['show',head+':app/src/main/assets/offline_test.html']);
 assert.ok(html.includes('window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true'),'Stock preview guard missing');
 return {backendChanged:false,phase2ActivationApproved:false,changedPaths:paths};
}
if(require.main===module){
 const [manifest,live]=process.argv.slice(2);
 assert.ok(manifest&&live);
 console.log(JSON.stringify(verifyClientOnly(JSON.parse(fs.readFileSync(manifest,'utf8')),JSON.parse(fs.readFileSync(live,'utf8')))));
}
module.exports={checkChangedPaths,verifyClientOnly};
