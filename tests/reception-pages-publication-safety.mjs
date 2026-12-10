import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {validate}=require('../scripts/verify-pc-pages-publication.cjs');
const current=JSON.parse(fs.readFileSync('release-request.json','utf8'));
const latest=JSON.parse(fs.readFileSync('latest-version.json','utf8'));
const workflow=fs.readFileSync('.github/workflows/pages.yml','utf8').replaceAll('\r\n','\n');
const androidBuild=fs.readFileSync('app/build.gradle','utf8');
assert.ok(androidBuild.includes('versionName "'+current.versionName+'"'),'Android candidate must match approved version name');
assert.ok(androidBuild.includes('versionCode '+current.versionCode),'Android candidate must match approved version code');

const source={...current,approvedForStaff:true,approvedAt:'2026-10-10T06:00:00Z',
 sourceCommit:'a'.repeat(40),publishNonce:'qa-only-test-nonce',signedAcceptanceRun:12345,
 versionCode:268,versionName:'V305'};
const updater={...latest,versionCode:268,versionName:'V305'};
const branch='refs/heads/architecture-v2';
assert.equal(validate(source,updater,branch).sha,'a'.repeat(40));
for(const [name,bad,ref] of [
 ['unapproved',{...source,approvedForStaff:false},branch],
 ['unknown branch',source,'refs/heads/main'],
 ['missing approval',{...source,approvedAt:null},branch],
 ['invalid SHA',{...source,sourceCommit:'latest'},branch],
 ['short nonce',{...source,publishNonce:'x'},branch],
 ['missing signed acceptance',{...source,signedAcceptanceRun:null},branch],
 ['version mismatch',{...source,versionCode:267},branch],
 ['name mismatch',{...source,versionName:'V304'},branch]
]){
 assert.throws(()=>validate(bad,updater,ref),undefined,name);
}
assert.equal(typeof current.approvedForStaff,'boolean','Approval flag must be explicit');
if (current.approvedForStaff) {
 assert.match(current.sourceCommit || '',/^[a-f0-9]{40}$/,'Approved release requires pinned source');
 assert.ok(Number.isSafeInteger(current.signedAcceptanceRun) && current.signedAcceptanceRun>0,
  'Approved release requires signed acceptance run');
 assert.ok(!Number.isNaN(Date.parse(current.approvedAt)),'Approved release requires valid approval date');
 assert.ok(typeof current.publishNonce==='string' && current.publishNonce.length>=12,
  'Approved release requires a unique nonce');
} else {
 // A QA candidate may be pinned before approval. A candidate SHA is evidence
 // to test, not permission to publish it; the production validator must deny it.
 if(current.sourceCommit !== null) {
  assert.match(current.sourceCommit || '',/^[a-f0-9]{40}$/,'QA candidate requires a valid source SHA');
 }
 assert.equal(current.approvedAt,null,'Unapproved candidate must not claim an approval date');
 assert.equal(current.publishNonce,null,'Unapproved candidate must not have a publication nonce');
 assert.throws(()=>validate(current,{
  ...latest,versionName:current.versionName,versionCode:current.versionCode
 },branch),/Staff release approval required/,'Pinned QA candidate must not authorize publication');
}
const uiApproval = fs.existsSync('release-ui-request.json') ? JSON.parse(fs.readFileSync('release-ui-request.json','utf8')) : null;
function verifyUpdaterAfterUiRelease(metadata) {
 if (metadata.versionName === 'V304') { assert.equal(metadata.versionCode,267); return; }
 assert.ok(uiApproval?.approvedForStaff, 'Published V305 requires explicit owner UI approval');
 assert.equal(uiApproval.releaseScope,'phase1-compatible-ui');
 assert.equal(uiApproval.productionBackendChanges,false);
 assert.equal(uiApproval.phase2ActivationApproved,false);
 assert.equal(uiApproval.physicalAcceptanceStatus,'NOT_RUN');
 assert.equal(metadata.versionName,uiApproval.versionName);
 assert.equal(metadata.versionCode,uiApproval.versionCode);
 assert.equal(metadata.sourceCommit,uiApproval.sourceCommit);
 assert.match(metadata.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(metadata.releaseTag,'release-'+metadata.versionName+'-architecture-v2');
}
// A pending newer release (approved or unapproved) must leave the last
// published updater untouched. Publication still requires explicit approval.
if (latest.versionCode < current.versionCode) {
 assert.equal(latest.status,'current');
 assert.match(latest.versionName,/^V[1-9][0-9]*$/);
 assert.ok(Number.isSafeInteger(latest.versionCode) && latest.versionCode>0);
 assert.match(latest.sourceCommit,/^[a-f0-9]{40}$/);
 assert.match(latest.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(latest.releaseTag,'release-'+latest.versionName+'-architecture-v2');
 if(!['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(current.releaseScope)) assert.equal(uiApproval?.versionName,current.versionName);
 if(!['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(current.releaseScope)) assert.equal(uiApproval?.versionCode,current.versionCode);
} else if(current.releaseScope==='manager-workflow-fixes') {
 require('../scripts/verify-management-release.cjs').validate(current,branch);
 assert.equal(validate(current,latest,branch).sha,current.sourceCommit);
 assert.equal(latest.sourceCommit,current.sourceCommit);
 assert.match(latest.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(latest.releaseTag,'release-'+current.versionName+'-architecture-v2');
} else if(current.releaseScope==='standard' && current.releasePreparation?.manifest==='release-manifest.json') {
 const manifest=JSON.parse(fs.readFileSync('release-manifest.json','utf8'));
 require('../scripts/reusable-release-manifest.cjs').validateManifest(manifest);
 assert.equal(manifest.approval.approvedForStaff,true);
 assert.equal(manifest.approval.ownerPublicationRequested,true);
 assert.equal(manifest.approval.releaseHeldByOwner,false);
 for(const key of ['versionName','versionCode','sourceCommit']) assert.equal(latest[key],manifest.candidate[key]);
 assert.equal(latest.versionName,current.versionName);
 assert.equal(latest.versionCode,current.versionCode);
 assert.equal(latest.status,'current');
 assert.match(latest.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(latest.releaseTag,'release-'+latest.versionName+'-architecture-v2');
} else if(current.releaseScope==='standard') {
 assert.equal(validate(current,latest,branch).sha,current.sourceCommit);
 require('../scripts/verify-v305-acceptance.cjs').validate(current,JSON.parse(fs.readFileSync('docs/INSURANCE_V305_ACCEPTANCE_GATE.json','utf8')));
 assert.equal(latest.sourceCommit,current.sourceCommit);
 assert.match(latest.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(latest.releaseTag,'release-'+latest.versionName+'-architecture-v2');
} else {
 if(['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(current.releaseScope)) { assert.equal(latest.sourceCommit,current.sourceCommit); assert.equal(latest.versionCode,current.versionCode); assert.match(latest.apkSha256,/^[a-f0-9]{64}$/); } else verifyUpdaterAfterUiRelease(latest);
}
assert.match(workflow,/^\s+workflow_dispatch:\s*$/m,'Manual Pages invocation required');
assert.doesNotMatch(workflow,/^\s+push:\s*$/m,'Automatic Pages pushes prohibited');
assert.match(workflow,/scripts\/verify-pc-pages-publication\.cjs/,'Pages must run approval validation');
assert.match(workflow,/git fetch --no-tags --depth=1 origin "\$\{SOURCE_SHA\}"/,'Source pin fetch required');
assert.match(workflow,/git -c advice\.detachedHead=false checkout --detach --force "\$\{SOURCE_SHA\}"/,
 'Published contents must use exact approved source, not mutable branch HEAD');
assert.match(workflow,/git rev-parse HEAD/,'Deployment must verify checked-out SHA');
assert.match(workflow,/SOURCE_VERSION_NAME/,'APK version pin must be validated');
assert.match(workflow,/SOURCE_VERSION_CODE/,'APK code pin must be validated');
assert.doesNotMatch(workflow,/main_module\.js\\n\s+grep/,
 'Pages shell must contain a real newline; literal backslash-n breaks publication asset checks');
assert.match(workflow,/main_module\.js\n\s+grep -q 'open:render'/,
 'Both independent Parts module checks must be valid lines');
console.log('PASS: manual-only PC publication, approval denial matrix, pinned source commit and owner-approved updater gates');

