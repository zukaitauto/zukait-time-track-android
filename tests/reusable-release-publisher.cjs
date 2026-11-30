'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const w=fs.readFileSync('.github/workflows/publish-approved-release.yml','utf8');
const job=w.slice(w.indexOf('  release:\n'),w.indexOf('\n  accounts-visual-preview:',w.indexOf('  release:\n'))>0?w.indexOf('\n  accounts-visual-preview:',w.indexOf('  release:\n')):undefined);
const find=(s)=>{const n=job.indexOf(s);assert.ok(n>=0,'Missing protected publisher gate: '+s);return n;};
const sdk=find('      - name: Install Android SDK packages');
const preflight=find('      - name: Require reusable manifest and independently verified signed artifact');

const alternative=job.indexOf('      - name: ${{ (env.UI_ONLY_PUBLICATION');
const apk=find('      - name: Require publisher APK to match reusable verified bytes');
const stage=find('      - name: Create draft GitHub release');
assert.ok(sdk<preflight && preflight<stage);
assert.ok(alternative>=0 && alternative<apk && apk<stage);
for(const s of ['node scripts/reusable-release-preflight.cjs release-manifest.json','node scripts/reusable-release-apk.cjs release-manifest.json','ZUKAIT_AUTHORIZED_RELEASE_OWNER','cmp "$RUNNER_TEMP/reusable-approved.apk" ZUKAIT_TIME_TRACK_LATEST.apk','test -n "$ZUKAIT_AUTHORIZED_RELEASE_OWNER"'])assert.ok(job.includes(s),s);
assert.ok(job.includes("github.ref == 'refs/heads/architecture-v2'"));
assert.ok(job.includes("inputs.publication_mode == 'coordinated-release'"));
const gate=job.slice(preflight,job.indexOf('\n      - name: ',preflight+10));assert.ok(!gate.includes('continue-on-error:'),'Publisher gate must fail closed');
console.log('PASS: protected publisher gate order, exact APK parity, owner configuration and fail-closed controls');
