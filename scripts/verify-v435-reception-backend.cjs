'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const crypto = require('node:crypto');

const source = '1ab22455b4b8fc86c12c321e87f06420c5ace826';
const baseline = 'e512804889f92e19781516cd940ca06ad5f44d7a';
const qaProject = 'omqgkqknbdcnotabffek';
const productionProject = 'pjknotnjkufadqavcmii';
const prefix = 'supabase/functions/workshop-api/';
const changedFile = 'reception_dashboard_rules.js';
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', args, {maxBuffer: 8 * 1024 * 1024});

function checkExport(bundle, project, slug, commit) {
  assert.equal(bundle.status, 'ACTIVE');
  assert.equal(bundle.slug, slug);
  assert.equal(bundle.verify_jwt, false);
  assert.equal(bundle.import_map, true);
  for (const [key, file] of [['entrypoint_path', 'index.ts'], ['import_map_path', 'deno.json']]) {
    assert.ok(bundle[key].includes('/user_fn_' + project + '_') && bundle[key].endsWith('/source/' + file));
  }
  assert.equal(bundle.files.length, 62);
  const files = new Map();
  for (const {name, content} of bundle.files) {
    assert.ok(name.split('/').every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..'));
    assert.ok(!files.has(name), 'Duplicate deployed file: ' + name);
    const bytes = Buffer.from(content, 'utf8');
    assert.deepEqual(bytes, git('show', commit + ':' + prefix + name), 'Git source mismatch: ' + name);
    files.set(name, sha256(bytes));
  }
  assert.ok(files.has('index.ts') && files.has('deno.json'));
  return files;
}

function verify(productionBaseline, qa, liveProduction) {
  assert.equal(git('diff', '--name-status', '--no-renames', baseline, source, '--', 'supabase/').toString(),
    'M\t' + prefix + changedFile + '\n');
  assert.equal(productionBaseline.version, 162);
  assert.equal(productionBaseline.ezbr_sha256, '056098df97628f962ebff4472a31c2461da6e61f006a53f90499fc0053619652');
  assert.equal(qa.version, 1);
  assert.equal(qa.ezbr_sha256, '69e45424f54af58b4278a295a46b940493311a32de1fd1fd68b18fa83a68a5c1');
  const prior = checkExport(productionBaseline, productionProject, 'workshop-api', baseline);
  const tested = checkExport(qa, qaProject, 'workshop-api-v435-qa', source);
  assert.deepEqual([...prior.keys()].sort(), [...tested.keys()].sort(), 'Deployed file inventory drift');
  assert.deepEqual([...tested.keys()].filter(name => prior.get(name) !== tested.get(name)), [changedFile]);
  if (liveProduction !== undefined) {
    assert.ok(Number.isSafeInteger(liveProduction.version) && liveProduction.version > 162);
    assert.match(liveProduction.ezbr_sha256, /^[a-f0-9]{64}$/);
    assert.notEqual(liveProduction.ezbr_sha256, productionBaseline.ezbr_sha256);
    const live = checkExport(liveProduction, productionProject, 'workshop-api', source);
    assert.deepEqual(live, tested, 'Production drift from verified QA');
  }
  return {source, files: tested.size, changedFile, receptionSha256: tested.get(changedFile),
    productionReadbackVerified: liveProduction !== undefined};
}

if (require.main === module) {
  const inputs = process.argv.slice(2);
  assert.ok(inputs.length === 2 || inputs.length === 3,
    'Supply the production baseline, QA export and optional production readback JSON files');
  console.log(JSON.stringify(verify(...inputs.map(path => JSON.parse(fs.readFileSync(path, 'utf8'))))));
}

// A protected publisher must never accept a QA-only verification as production evidence.
function requireProductionVerification(productionBaseline, qa, liveProduction) {
  assert.ok(liveProduction && typeof liveProduction === 'object', 'Independent production readback required');
  const result = verify(productionBaseline, qa, liveProduction);
  assert.equal(result.productionReadbackVerified, true);
  return result;
}

module.exports = {verify, requireProductionVerification};

function verifyPublisherSource(candidate) {
  assert.equal(candidate.sourceCommit, source);
  assert.equal(candidate.versionName, 'V435');
  assert.equal(candidate.versionCode, 398);
  assert.equal(git('diff', '--name-status', '--no-renames', baseline, source, '--', 'supabase/').toString(),
    'M\t' + prefix + changedFile + '\n');
  assert.ok(git('show', source + ':app/src/main/assets/offline_test.html')
    .includes('window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true'));
}

function verifyDownloadedProduction(candidate, previous, before, after, directory) {
  verifyPublisherSource(candidate);
  assert.equal(previous.sourceCommit, baseline);
  assert.equal(previous.versionName, 'V432');
  assert.equal(previous.versionCode, 395);
  const keys = ['slug', 'version', 'status', 'verify_jwt', 'import_map', 'entrypoint_path', 'import_map_path', 'ezbr_sha256'];
  for (const key of keys) assert.equal(before[key], after[key], 'Production changed during readback: ' + key);
  const path = require('node:path');
  const files = [];
  function read(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      const name = prefix + entry.name;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) read(file, name + '/');
      else {
        assert.ok(entry.isFile(), 'Unexpected entry in readback: ' + name);
        files.push({name, content:fs.readFileSync(file, 'utf8')});
      }
    }
  }
  read(directory);
  const inventory = files.map(entry => entry.name).sort();
  assert.equal(sha256(inventory.join('\n')), 'b9c1ebd4931423ebf3acac28efe35be41acf4e1b8c71ed0134fcd168ba6250e9',
    'Unexpected production function inventory');
  assert.ok(Number.isSafeInteger(after.version) && after.version > 162);
  assert.match(after.ezbr_sha256, /^[a-f0-9]{64}$/);
  assert.notEqual(after.ezbr_sha256, '056098df97628f962ebff4472a31c2461da6e61f006a53f90499fc0053619652');
  const live = checkExport({...after, files}, productionProject, 'workshop-api', source);
  return {backendChanged:true, productionVersion:after.version, receptionSha256:live.get(changedFile)};
}

module.exports.verifyPublisherSource = verifyPublisherSource;
module.exports.verifyDownloadedProduction = verifyDownloadedProduction;
