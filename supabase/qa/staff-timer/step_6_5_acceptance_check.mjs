import fs from 'node:fs';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import path from 'node:path';
const dir=path.dirname(fileURLToPath(import.meta.url)),read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
const e=read('step_6_5_evidence.json');assert.deepEqual(e.baselineAfter,e.baselineBefore);
assert.deepEqual(e.cleanup,{gate_enabled:false,credentials:0,sessions:0,assignments:0,timer_sessions:0,receipts:0});
const phases=['disabled_before','http_enabled','http_retry','http_revoked','disabled_after','http_removed'].map(n=>read('step_6_5_'+n+'.json'));
assert.ok(phases.every(p=>p.pass===true));assert.equal(phases.reduce((n,p)=>n+p.checks.length,0),26);
const all=phases.flatMap(p=>p.checks),get=n=>all.find(c=>c.label===n);
assert.deepEqual(get('simultaneous-device-A').body.audit,get('simultaneous-device-B').body.audit);
assert.deepEqual(get('simultaneous-device-A').body.audit,get('separate-committed-replay').body.audit);
assert.ok(Math.abs(Date.parse(get('simultaneous-device-A').startedAt)-Date.parse(get('simultaneous-device-B').startedAt))<1000);
assert.equal(get('committed-response-body-discarded').responseBodyDiscarded,true);
assert.equal(get('lost-response-replay').body.audit.clientAt,1111);assert.equal(get('lost-response-replay').body.audit.deviceId,'device-A');
assert.equal(get('failed-future-waiting-start').body.code,'waiting_start_in_future');
assert.deepEqual(get('retry-after-failure').body.audit,get('retry-receipt-replay').body.audit);
assert.ok(!e.readbackBeforeRepair.some(x=>x.kind==='audit'&&x.row.request_id.endsWith('-failure')));
const db=e.readbackAfterRetryAndShutdown;assert.equal(db.status,'PASS');assert.equal(db.receipts.length,3);
assert.equal(db.gate_enabled,false);assert.ok(db.permissions.every(p=>p.execute===false));
for(const label of ['simultaneous-device-A','lost-response-replay','retry-after-failure']){
 const audit=get(label).body.audit;assert.deepEqual(db.receipts.find(r=>r.request_id===audit.id).record,audit);
 const s=db.sessions.filter(s=>s.id===audit.sessionId);assert.equal(s.length,1);assert.equal(s[0].record.start,audit.serverAt);
 for(const id of audit.autoStoppedSessionIds){
  const idle=db.sessions.find(s=>s.id===id);assert.equal(idle.record_revision,2);assert.equal(idle.record.end,s[0].record.start);
  assert.equal(idle.record.start,1000);assert.equal(idle.record.reason,'parts');assert.deepEqual(idle.record.metadata,{preserve:3});
 }
 for(const id of audit.autoStoppedAssignmentIds){const a=db.assignments.find(a=>a.id===id);assert.equal(a.record_revision,2);assert.equal(a.record.completedAt,audit.serverAt);}
}
const api=e.functionsAfter.find(f=>f.slug==='workshop-api');
assert.equal(api.ezbr_sha256,'877335c2a8e31c2bc266c1be517818fe81beab87769889f0a857a344097a5e41');assert.equal(api.updated_at,1796054103328);assert.equal(api.version,60);
assert.ok(e.securityAdvisors.lints.every(l=>l.level==='INFO'));
assert.equal(e.localRegressions.exit_code,0);
const original=fs.readFileSync(path.join(dir,'../../functions/workshop-api/index.ts'),'utf8');
const start=original.indexOf('function employeeTimeTransition('),end=original.indexOf('\n// ID001_ASSIGNMENT_RULE_BEGIN',start);
assert.ok(fs.readFileSync(path.join(dir,'workshop-api-retry-qa/index.ts'),'utf8').includes(original.slice(start,end).trim()));
console.log('PASS Step 6.5 consolidated actual evidence: 26 HTTP checks, persisted receipts, exactly-once closure, shutdown, full baseline equality, unchanged Workshop API and exact transition rules');
