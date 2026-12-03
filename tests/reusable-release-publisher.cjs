'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const w=fs.readFileSync('.github/workflows/publish-approved-release.yml','utf8');
const job=w.slice(w.indexOf('  release:\n'),w.indexOf('\n  accounts-visual-preview:',w.indexOf('  release:\n'))>0?w.indexOf('\n  accounts-visual-preview:',w.indexOf('  release:\n')):undefined);
const find=(s)=>{const n=job.indexOf(s);assert.ok(n>=0,'Missing protected publisher gate: '+s);return n;};
const sdk=find('      - name: Install Android SDK packages');
const pinnedScripts=find('cp scripts/reusable-release-*.cjs "$RUNNER_TEMP/reusable-validator/"');
const preflight=find('      - name: Validate reusable manifest at protected approval commit');
const gateEnd=job.indexOf('\n      - name: ',preflight+10);
const manifestRequired=job.indexOf('node scripts/reusable-release-preflight.cjs release-manifest.json',preflight);
assert.ok(manifestRequired>=preflight && manifestRequired<gateEnd,'Protected preflight must read the approval manifest');
const checkout=find('      - name: Pin both clients to the approved source');
const apkVerify=find('      - name: Verify independently approved APK using staged approval-commit validator');

const alternative=find('      - name: Stage the verified signed APK');
const apk=find('      - name: Require publisher APK to match reusable verified bytes');
const stage=find('      - name: Create draft GitHub release');
assert.ok(preflight<checkout && checkout<sdk && sdk<apkVerify && apkVerify<stage);
assert.ok(preflight<=manifestRequired && manifestRequired<pinnedScripts && pinnedScripts<checkout,'Approval-commit manifest and scripts must be pinned before source checkout');
assert.ok(alternative>=0 && alternative<apk && apk<stage);
for(const s of ['node scripts/reusable-release-preflight.cjs release-manifest.json','node "$RUNNER_TEMP/reusable-validator/reusable-release-apk.cjs" "$RUNNER_TEMP/reusable-manifest.json"','ZUKAIT_AUTHORIZED_RELEASE_OWNER','cmp "$RUNNER_TEMP/reusable-approved.apk" ZUKAIT_TIME_TRACK_LATEST.apk','test -n "$ZUKAIT_AUTHORIZED_RELEASE_OWNER"','cp scripts/reusable-release-*.cjs "$RUNNER_TEMP/reusable-validator/"'])assert.ok(job.includes(s),s);
assert.ok(job.includes("github.ref == 'refs/heads/architecture-v2'"));
assert.ok(job.includes("inputs.publication_mode == 'coordinated-release'"));
const gate=job.slice(preflight,job.indexOf('\n      - name: ',preflight+10));assert.ok(!gate.includes('continue-on-error:'),'Publisher gate must fail closed');
assert.ok(gate.includes('set -euo pipefail'),'Manifest gate must fail closed');
assert.ok(gate.includes('node scripts/reusable-release-preflight.cjs release-manifest.json'),'Manifest must be independently validated');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
for(const name of requiredWorkflows){
 const source=fs.readFileSync('.github/workflows/'+name,'utf8');
 const push=source.match(/^  push:\n((?:^    [^\n]*\n)+)/m)?.[1]||'';
 assert.ok(push.includes('architecture-v2'),name+' must run on the release branch');
 assert.doesNotMatch(push,/^    paths:/m,name+' cannot use selective candidate paths');
 assert.deepEqual([...push.matchAll(/^      - '([^']+)'/gm)].map(match=>match[1]),
  ['release-manifest.json','release-request.json','release-ui-request.json','latest-version.json']);
}
assert.match(job,/ZUKAIT_RELEASE_POLICY_COMMIT/);
assert.match(job,/Verify public updater and downloadable APK parity/);
assert.doesNotMatch(job,/\$SOURCE_COMMIT.*V4[0-9]{2}|dispatch_pinned/);
console.log('PASS: protected publisher gate order, exact APK parity, owner configuration and fail-closed controls');

 // Execute the real CLI with the staged manifest, not an obsolete flat request.
 const os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zukait-integrity-cli-'));
 const verifier=path.resolve('scripts/verify-coordinated-release.cjs');
 try{
  const git=args=>{const r=spawnSync('git',args,{cwd:dir,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  git(['init','-q']);git(['-c','user.name=QA','-c','user.email=qa@example.invalid','commit','--allow-empty','-qm','Fixture']);
  const sha=git(['rev-parse','HEAD']);
  const site=path.join(dir,'site');fs.mkdirSync(site);
  for(const name of ['index.html','accountant.html','receptionist.html'])fs.writeFileSync(path.join(site,name),name);
  fs.writeFileSync(path.join(dir,'ZUKAIT_TIME_TRACK_LATEST.apk'),'signed fixture bytes');
  const staged=path.join(dir,'reusable-manifest.json');
  const m={schemaVersion:1,candidate:{sourceCommit:sha,versionName:'V999',versionCode:962,signedAcceptanceRun:123},approval:{approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false}};
  fs.writeFileSync(staged,JSON.stringify(m));
  const cli=(...args)=>spawnSync(process.execPath,[verifier,'manifest',site,...args],{cwd:dir,encoding:'utf8'});
  const ok=cli(staged);assert.equal(ok.status,0,ok.stderr);
  const output=JSON.parse(fs.readFileSync(path.join(site,'release-integrity.json'),'utf8'));
  assert.equal(output.sourceCommit,sha);assert.equal(output.versionName,'V999');assert.equal(output.versionCode,962);assert.equal(output.signedAcceptanceRun,123);
  assert.equal(output.apkSha256,require('node:crypto').createHash('sha256').update('signed fixture bytes').digest('hex'));
  assert.ok(Object.keys(output.files).length===3);
  assert.notEqual(cli().status,0,'Missing explicit input must fail closed');
  m.candidate.sourceCommit='a'.repeat(40);fs.writeFileSync(staged,JSON.stringify(m));assert.notEqual(cli(staged).status,0,'Mismatched source must fail closed');
  m.candidate.sourceCommit=sha;m.approval.approvedForStaff=false;fs.writeFileSync(staged,JSON.stringify(m));assert.notEqual(cli(staged).status,0,'Unapproved manifest must fail closed');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 assert.ok(job.includes('node /tmp/zukait-release-verifier.cjs manifest _site "$RUNNER_TEMP/reusable-manifest.json"'),'Integrity verifier must consume staged validated manifest');
 console.log('PASS: actual integrity verifier CLI accepts explicit approved manifest and rejects missing, held and mismatched inputs');
