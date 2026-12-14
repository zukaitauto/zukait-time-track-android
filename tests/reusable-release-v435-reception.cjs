'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {verifyDownloadedProduction} = require('../scripts/verify-v435-reception-backend.cjs');

const candidate = {sourceCommit:'1ab22455b4b8fc86c12c321e87f06420c5ace826', versionName:'V435', versionCode:398};
const previous = {sourceCommit:'e512804889f92e19781516cd940ca06ad5f44d7a', versionName:'V432', versionCode:395};
const metadata = {
  slug:'workshop-api', version:163, status:'ACTIVE', verify_jwt:false, import_map:true,
  entrypoint_path:'/tmp/user_fn_pjknotnjkufadqavcmii_test/source/index.ts',
  import_map_path:'/tmp/user_fn_pjknotnjkufadqavcmii_test/source/deno.json',
  ezbr_sha256:'a'.repeat(64)
};
const prefix = 'supabase/functions/workshop-api/';
const unused = new Set([
  'accountant/extensions/bill_contracts.js', 'accountant/extensions/payables_rules.js',
  'accountant/extensions/supplier_contracts.js', 'accountant/extensions/supplier_reads.js',
  'job_number_rules.js'
]);
const git = (...args) => execFileSync('git', args);
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'v435-release-test-'));
try {
  const sourceFiles = git('ls-tree', '-r', '--name-only', candidate.sourceCommit, '--', prefix)
    .toString().trim().split('\n');
  for (const source of sourceFiles) {
    const name = source.slice(prefix.length);
    if (unused.has(name)) continue;
    const file = path.join(directory, name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, git('show', candidate.sourceCommit + ':' + source));
  }
  const verify = (before = metadata, after = metadata) =>
    verifyDownloadedProduction(candidate, previous, before, after, directory);
  assert.equal(verify().productionVersion, 163);
  assert.throws(() => verify(metadata, {...metadata, version:164}), /changed during readback/);
  assert.throws(() => verify({...metadata, version:162}, {...metadata, version:162}));
  const wrongProject = {...metadata, entrypoint_path:metadata.entrypoint_path.replace('pjknotnjkufadqavcmii','omqgkqknbdcnotabffek')};
  assert.throws(() => verify(wrongProject, wrongProject));
  const timer = path.join(directory, 'time_management_rules.js');
  fs.appendFileSync(timer, '\n');
  assert.throws(() => verify(), /Git source mismatch/);
  fs.rmSync(timer);
  assert.throws(() => verify(), /inventory/);

  const workflow = fs.readFileSync('.github/workflows/publish-approved-release.yml', 'utf8');
  const readback = workflow.indexOf('name: Read back the approved live production function');
  const preflight = workflow.indexOf('name: Validate reusable manifest at protected approval commit');
  const creation = workflow.indexOf('name: Create draft GitHub release');
  assert.ok(readback >= 0 && readback < preflight && preflight < creation);
  assert.match(workflow.slice(readback, preflight), /functions download workshop-api/);
  assert.match(workflow.slice(readback, preflight), /env\.V435_RECEPTION_BACKEND == 'true'/);
  assert.match(workflow.slice(preflight, creation), /node scripts\/reusable-release-preflight.cjs/);
  const {preflight: check} = require('../scripts/reusable-release-preflight.cjs');
  const manifest = structuredClone(require('../release-manifest.json'));
  Object.assign(manifest.approval,{productionBackendChanges:true,backendDeploymentRequired:true,approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,authorizedBy:null,approvedAt:null,publishNonce:null,manualDeferral:null});
  manifest.previous={...previous,releaseTag:'release-V432-architecture-v2',apkSha256:'e41e47e3023e950b501d38402fec9ea061f65b37cadf3b4d38e5ac9f1adcecb6'};
  for(const k of Object.keys(manifest.acceptance))manifest.acceptance[k]={status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null};
  Object.assign(manifest.candidate, candidate, {
    signedAcceptanceRun:1, signedArtifactId:9, signedArtifactDigest:'sha256:'+'a'.repeat(64),
    workflowRuns:Object.fromEntries(require('../scripts/reusable-release-evidence.cjs').workflowsFor(candidate.versionName).map((name,i)=>[name,name==='build-signed-acceptance.yml'?1:i+2]))
  });
  delete process.env.ZUKAIT_PRODUCTION_READBACK;
  assert.throws(() => check({manifest, live:manifest.previous, repository:'zukaitauto/zukait-time-track-android'}),
    /Independent production readback required/);
  console.log('PASS: protected V435 readback gate accepts exact bytes and rejects missing, stale, or changed production evidence');
} finally {
  fs.rmSync(directory, {recursive:true, force:true});
}
