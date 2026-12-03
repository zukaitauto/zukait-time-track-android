import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);

const approved = fs.readFileSync('.github/workflows/publish-approved-release.yml','utf8');
const pages = fs.readFileSync('.github/workflows/pages.yml','utf8');
const release = JSON.parse(fs.readFileSync('release-request.json','utf8'));
const updater = JSON.parse(fs.readFileSync('latest-version.json','utf8'));

for (const [name, workflow] of [['signed APK',approved],['PC Pages',pages],['Reception preview',fs.readFileSync('.github/workflows/reception-web-preview-only.yml','utf8')]]) {
 assert.match(workflow,/^on:\s*\n(?:[\s\S]*?)\s+workflow_dispatch:/m,name+' must support explicit dispatch');
 assert.doesNotMatch(workflow,/^\s+push:\s*$/m,name+' cannot publish from Git push');
 assert.match(workflow,/github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/architecture-v2'/,name+' must refuse main and other branches');
}
const releasePolicy=fs.readFileSync('scripts/reusable-release-stock-policy.cjs','utf8');
assert.match(approved,/reusable-release-stock-policy\.cjs --approval/,'Publisher requires staff approval and source drift check');
assert.match(releasePolicy,/merge-base.*--is-ancestor/,'Release policy checks source ancestry');
assert.match(releasePolicy,/Only the release approval manifest may differ after signing/,'Publisher rejects candidate drift');
assert.doesNotMatch(approved, /'\:\(exclude\)app\/src\/main\/assets/,
 'Application assets must not be excluded from signed source drift protection');
assert.match(approved,/apksigner["']? verify/,'signed APK must verify signature');
assert.match(pages,/scripts\/verify-pc-pages-publication\.cjs/,'PC release must validate approval');
assert.match(pages,/git -c advice\.detachedHead=false checkout --detach --force/, 'PC release must publish pinned SHA');
assert.equal(typeof release.approvedForStaff,'boolean','Release approval must be explicit');
if (release.approvedForStaff) {
 assert.match(release.sourceCommit || '',/^[a-f0-9]{40}$/,'Approved source must be immutable');
 assert.ok(Number.isSafeInteger(release.signedAcceptanceRun)&&release.signedAcceptanceRun>0,'Signed candidate required');
 assert.ok(!Number.isNaN(Date.parse(release.approvedAt)),'Approval date required');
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
if (updater.versionCode < release.versionCode) {
 // A pending new release must not overwrite the last published updater.
 assert.equal(updater.status,'current');
 assert.match(updater.versionName,/^V[1-9][0-9]*$/);
 assert.match(updater.sourceCommit,/^[a-f0-9]{40}$/);
 assert.match(updater.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(updater.releaseTag,'release-'+updater.versionName+'-architecture-v2');
 if(!['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(release.releaseScope)) assert.equal(uiApproval?.versionName,release.versionName,'Pending UI and APK release versions must match');
 if(!['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(release.releaseScope)) assert.equal(uiApproval?.versionCode,release.versionCode);
 if (release.releaseScope === 'phase1-compatible-ui') {
  assert.equal(uiApproval?.approvedForStaff, release.approvedForStaff, 'Pending UI and Android approval states must match');
  assert.equal(uiApproval?.ownerPublicationRequested, release.ownerPublicationRequested, 'Pending UI and Android publication requests must match');
  if (!release.approvedForStaff) {
   assert.equal(release.ownerPublicationRequested, false, 'Unapproved Android candidate must not request publication');
   assert.equal(uiApproval?.releaseHeldByOwner, true, 'Pending UI candidate must remain held');
  }
 }

} else if(release.releaseScope==='manager-workflow-fixes') {
 const ref='refs/heads/architecture-v2';
 require('../scripts/verify-management-release.cjs').validate(release,ref);
 assert.equal(require('../scripts/verify-pc-pages-publication.cjs').validate(release,updater,ref).sha,release.sourceCommit);
 assert.equal(updater.sourceCommit,release.sourceCommit);
 assert.match(updater.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(updater.releaseTag,'release-'+release.versionName+'-architecture-v2');
 } else if(release.releaseScope==='standard'&&release.releasePreparation?.manifest==='release-manifest.json') {
 // Current coordinated releases use the canonical manifest, not the held legacy request.
 const manifest=JSON.parse(fs.readFileSync('release-manifest.json','utf8'));
 require('../scripts/reusable-release-manifest.cjs').validateManifest(manifest);
 assert.equal(manifest.approval.approvedForStaff,true);
 assert.equal(manifest.approval.ownerPublicationRequested,true);
 assert.equal(manifest.approval.releaseHeldByOwner,false);
 for(const key of ['versionName','versionCode','sourceCommit'])assert.equal(updater[key],manifest.candidate[key]);
 assert.equal(updater.versionName,release.versionName);
 assert.equal(updater.versionCode,release.versionCode);
 assert.equal(updater.status,'current');
 assert.match(updater.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(updater.releaseTag,'release-'+updater.versionName+'-architecture-v2');
} else if(release.releaseScope==='standard'||release.releaseScope==='purchase-invoice-coordinated') {
 require('../scripts/verify-v305-acceptance.cjs').validate(release,JSON.parse(fs.readFileSync('docs/INSURANCE_V305_ACCEPTANCE_GATE.json','utf8')));
 require('../scripts/verify-pc-pages-publication.cjs').validate(release,updater,'refs/heads/architecture-v2');
 assert.equal(updater.sourceCommit,release.sourceCommit);
 assert.match(updater.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(updater.releaseTag,'release-'+updater.versionName+'-architecture-v2');
} else if(release.releaseScope==='reception-contact-role-and-notification-fixes') {
 const manifest=JSON.parse(fs.readFileSync('release-manifest.json','utf8'));
 const coordinated=manifest.candidate.versionName===updater.versionName&&manifest.approval.approvedForStaff ? manifest.candidate : release;
 assert.ok(coordinated===manifest.candidate||release.approvedForStaff,'Current coordinated source must have explicit owner staff approval');
 assert.equal(release.ownerPublicationRequested,true,'Current signed publication requires owner intent');
 assert.equal(updater.sourceCommit,coordinated.sourceCommit,'Latest signed version must match approved source');
 assert.equal(updater.versionCode,release.versionCode);
 assert.equal(updater.versionName,release.versionName);
 assert.match(updater.apkSha256,/^[a-f0-9]{64}$/);
 assert.equal(updater.releaseTag,'release-'+release.versionName+'-architecture-v2');
 assert.equal(uiApproval?.approvedForStaff,false,'Unapproved newer UI request must not be treated as published');
} else if(['reception-insurance-features-1-10','accountant-live-test','calculation-audit-live-test','mechanical-ui-test'].includes(release.releaseScope)) { assert.equal(updater.sourceCommit,release.sourceCommit); assert.equal(updater.versionCode,release.versionCode); assert.match(updater.apkSha256,/^[a-f0-9]{64}$/); } else verifyUpdaterAfterUiRelease(updater);
console.log('PASS: Signed APK and Pages are manual-only on architecture-v2 with source/approval gates; explicit UI approval required');
