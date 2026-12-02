'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const source = 'a46b8b9e8af8bcee299f0a53d5a027155fa7fecb';
const previous = 'e512804889f92e19781516cd940ca06ad5f44d7a';
const files = ['accountant/api.js', 'extensions/mechanical_qc_overview.js',
  'extensions/mechanical_section_api.js', 'reception_dashboard_rules.js'];
const project = 'pjknotnjkufadqavcmii';
const git = args => execFileSync('git', args, {encoding:'utf8'});

function assertCandidate(candidate) {
  assert.equal(candidate.sourceCommit, source);
  assert.equal(candidate.versionName, 'V433');
  assert.equal(candidate.versionCode, 396);
}

function verifyBackend(manifest, live, production, receipt, run = git) {
  assertCandidate(manifest.candidate);
  assert.deepEqual(manifest.previous, live);
  assert.equal(live.sourceCommit, previous);
  assert.equal(live.versionName, 'V432');
  assert.equal(live.versionCode, 395);
  run(['merge-base', '--is-ancestor', previous, source]);
  const changed = run(['diff','--no-renames','--name-only','-z',previous,source,'--','supabase/']);
  assert.deepEqual(changed.split('\0'), [...files.map(f => 'supabase/functions/workshop-api/' + f), '']);
  assert.equal(receipt.candidate, source);
  assert.equal(receipt.project, project);
  assert.equal(receipt.function, 'workshop-api');
  assert.equal(receipt.qaManagerDashboard, 'PASSED');
  assert.equal(receipt.qaSupervisorDashboard, 'PASSED');
  assert.equal(receipt.productionFilesMatchedToQA, 62);
  assert.equal(production.slug, receipt.function);
  assert.equal(production.status, 'ACTIVE');
  assert.equal(production.verify_jwt, false);
  assert.equal(production.import_map, true);
  assert.ok(Number.isSafeInteger(receipt.productionVersion) && receipt.productionVersion > 162);
  assert.equal(production.version, receipt.productionVersion);
  assert.match(receipt.productionBundleSha256, /^[0-9a-f]{64}$/);
  assert.equal(production.ezbr_sha256, receipt.productionBundleSha256);
  assert.notEqual(production.ezbr_sha256, '056098df97628f962ebff4472a31c2461da6e61f006a53f90499fc0053619652');
  return {backendChanged:true};
}

function readProductionVerification() {
  const fs = require('node:fs');
  // This path is supplied only by the protected job after its live read.
  return {
    production:JSON.parse(fs.readFileSync(process.env.ZUKAIT_LIVE_FUNCTION_METADATA, 'utf8')),
    receipt:JSON.parse(process.env.ZUKAIT_V433_PRODUCTION_RECEIPT)
  };
}
module.exports = {assertCandidate, verifyBackend, readProductionVerification};
