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
// Only the exact reviewed validation foundation may be carried across the
// previous live source boundary. Any later infrastructure change stays held.
const FOUNDATION='a0ea2cf53de9ac2848e21d4b4cc9147b9b161381';
const reviewedPublisherPaths=new Set(['.github/workflows/publish-approved-release.yml','.github/workflows/reusable-release-tests.yml','scripts/reusable-release-stock-policy.cjs']);
const foundationPaths=new Set(['.github/workflows/reusable-release-erp-regression.yml','.github/workflows/reusable-release-preflight.yml','.github/workflows/reusable-release-tests.yml','docs/REUSABLE_RELEASE_TRIGGER.md','scripts/reusable-release-apk.cjs','scripts/reusable-release-approval.cjs','scripts/reusable-release-evidence.cjs','scripts/reusable-release-live-evidence.cjs','scripts/reusable-release-manifest.cjs','scripts/reusable-release-parity.cjs','scripts/reusable-release-preflight.cjs','scripts/reusable-release-recovery.cjs','scripts/reusable-release-stock-policy.cjs']);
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
 // Do not grant a general infrastructure exception. The exact foundation
 // blobs are accepted only when unchanged; all other paths use the strict policy.
 const approvalSha=process.env.GITHUB_SHA;
 // Publisher integration may cross the previous-live boundary only when its
 // exact blobs are present in the protected approval commit, not merely in
 // the candidate or an arbitrary workflow input.
 const ordinary=paths.filter(p=>{
  // V436 only: carry forward the already published V435 validator infrastructure
  // and the exact tested package regression registration. Never admit backend paths.
  if(base==='1ab22455b4b8fc86c12c321e87f06420c5ace826' && head==='910fcbe84ac14230308428679d6501d52d78bd2b' && manifest.candidate.versionName==='V436' && manifest.candidate.versionCode===399){
   const pinned={
     ".github/workflows/publish-approved-release.yml": "531775c4d84e0974e4c7ab1b85838a1cc047a0e4",
     ".github/workflows/reusable-release-tests.yml": "7d6949483638018d23d27aea6428ad255d520b38",
     "docs/v435-reception-backend-evidence.json": "c0bab23cd1e6328fce044f3b7eece89f3d39e576",
     "latest-version.json": "a7bf08e983abd4c62d905ead28adaaf7e1b98e7e",
     "package.json": "5decc79e085281dca73ed87a38ea1e1913f1f5d4",
     "scripts/reusable-release-approval.cjs": "cf4595146a91092a68e8b37729201ee36570230c",
     "scripts/reusable-release-manifest.cjs": "4c9acf88c3a86c270901c90c8929f1b0cd932e21",
     "scripts/reusable-release-preflight.cjs": "6aa95d0a44a65e6529e10df6961ec2ed70c1b260",
     "scripts/verify-v435-reception-backend.cjs": "61c110c7bcd867d27dfa33afbbfe641ed993ca3a"
   };
   if(Object.hasOwn(pinned,p)){
    assert.match(approvalSha||'',shaPattern,'Protected approval commit required');
    run(['merge-base','--is-ancestor',head,approvalSha]);
    assert.equal(run(['rev-parse',head+':'+p]).trim(),pinned[p],'V436 reviewed candidate blob drift: '+p);
    // Only the publisher and its test workflow may receive the narrowly scoped
    // post-source correction; the publisher itself checks the source delta.
    if(!['.github/workflows/publish-approved-release.yml','.github/workflows/reusable-release-tests.yml'].includes(p))assert.equal(run(['rev-parse',approvalSha+':'+p]).trim(),pinned[p],'V436 reviewed approval blob drift: '+p);
    return false;
   }
  }
  // Explicit reviewed release-only metadata and regression infrastructure.
  // Do not admit arbitrary workflow, script, or backend changes.
  const reviewedMetadata=new Map([
   ['.github/workflows/jc-numeric-sort-regression.yml','b47496a902bfeba4980e94ac722f59c9c4d87317'],
   ['docs/INSURANCE_V305_ACCEPTANCE_GATE.json','b5ef53f105f8c7538f2e860778a422ef080a24f9'],
   ['latest-version.json','affe1962612fc65a1ca77f46f563405269b7f6cb'],
   ['scripts/verify-v305-acceptance.cjs','0921611ef056b38997e3029ab22f4c84e91a0cfe']
  ]);
  if(reviewedMetadata.has(p)){
   const expected=reviewedMetadata.get(p);
   assert.equal(run(['rev-parse',head+':'+p]).trim(),expected,'Reviewed metadata drift: '+p);
   assert.match(approvalSha||'',shaPattern,'Protected approval commit required');
   assert.equal(run(['rev-parse',approvalSha+':'+p]).trim(),expected,'Protected metadata drift: '+p);
   return false;
  }
  // Exact reviewed Stock CI blob only; no general workflow exception.
  if(p==='.github/workflows/stock-live-data-safety.yml'){
   const expected='b7144e0f74abe5ca50e687e1e1f277ee495f3fae';
   assert.equal(run(['rev-parse',head+':'+p]).trim(),expected,'Reviewed Stock CI drift');
   assert.match(approvalSha||'',shaPattern,'Protected approval commit required');
   assert.equal(run(['rev-parse',approvalSha+':'+p]).trim(),expected,'Protected Stock CI drift');
   return false;
  }
  if(reviewedPublisherPaths.has(p)){
   assert.match(approvalSha||'',shaPattern,'Protected approval commit required');
   assert.equal(run(['rev-parse',approvalSha+'^{commit}']).trim(),approvalSha);
   run(['merge-base','--is-ancestor',head,approvalSha]);
   const expected=run(['rev-parse',approvalSha+':'+p]).trim();
   const actual=run(['rev-parse',head+':'+p]).trim();
   assert.match(expected,shaPattern);assert.equal(actual,expected,'Protected publisher drift: '+p);
   return false;
  }
  if(!foundationPaths.has(p))return true;
  const expected=run(['rev-parse',FOUNDATION+':'+p]).trim();
  const actual=run(['rev-parse',head+':'+p]).trim();
  assert.match(expected,shaPattern);assert.equal(actual,expected,'Reviewed foundation drift: '+p);
  return false;
 });
 checkChangedPaths(ordinary);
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
