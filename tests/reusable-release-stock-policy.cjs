'use strict';
const assert=require('node:assert/strict');
const {checkChangedPaths}=require('../scripts/reusable-release-stock-policy.cjs');
assert.equal(checkChangedPaths(['app/src/main/assets/purchaser.js','app/build.gradle','tests/purchaser.mjs','release-manifest.json']),true);
assert.equal(checkChangedPaths([]),true);
for(const p of ['supabase/functions/workshop-api/index.ts','supabase/staged/new.sql','.github/workflows/deploy.yml','scripts/deploy.cjs','package.json','app/src/main/assets/migrations/new.js','app/src/main/assets/new.sql','tests/deploy.sh','../app/build.gradle','/app/build.gradle','app/src/main/assets/../../supabase/x','app/src/main/assets/x.ps1'])assert.throws(()=>checkChangedPaths([p]),p);
const fs=require('node:fs');
const policy=fs.readFileSync('scripts/reusable-release-stock-policy.cjs','utf8');
for(const p of ['.github/workflows/publish-approved-release.yml','.github/workflows/reusable-release-tests.yml','scripts/reusable-release-stock-policy.cjs'])assert.ok(policy.includes(p),'Missing exact publisher allowlist: '+p);
for(const p of ['.github/workflows/stock-live-data-safety.yml','docs/INSURANCE_V305_ACCEPTANCE_GATE.json','latest-version.json','scripts/verify-v305-acceptance.cjs']) assert.ok(policy.includes(p),'Missing reviewed historical path: '+p);
assert.ok(policy.includes('reviewedPublisherPaths.has(p)||reviewedHistoricalPaths.has(p)'),'Historical paths must use protected exact-blob check');
assert.ok(policy.includes("process.env.GITHUB_SHA"),'Must bind exception to protected workflow commit');
assert.ok(policy.includes("'Protected reviewed-path drift: '"),'Must reject changed publisher blobs');
assert.ok(policy.includes("['merge-base','--is-ancestor',head,approvalSha]"),'Must reject unrelated approval commit');

// Issue #178: historical release and infrastructure paths require separate
// exact-blob verification; never grant them a general client-only exception.
for(const p of [
 '.github/workflows/stock-live-data-safety.yml',
 'docs/INSURANCE_V305_ACCEPTANCE_GATE.json',
 'latest-version.json',
 'scripts/verify-v305-acceptance.cjs'
]) assert.throws(()=>checkChangedPaths([p]),'Unreviewed cross-release path allowed: '+p);
console.log('PASS: client-only paths, Issue #178 regression guards and protected publisher safeguards.');
