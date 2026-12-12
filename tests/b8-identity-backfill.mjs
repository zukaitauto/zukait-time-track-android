import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const query = async (sql, args=[]) => (await db.query(sql,args)).rows[0]?.result;
const stage = revision => query('select qa_b8.stage_workshop_snapshot($1) result',[revision]);
const restore = revision => query('select qa_b8.reconstruct_snapshot($1) result',[revision]);
const snapshot = {
  jobs:[{no:'12219',status:'Open'},{no:'ID001',status:'Open'}],
  assign:[{id:'legacy-A',job:'12219',emp:'EMP001'}],
  sessions:[{id:'legacy-S',assignmentId:'legacy-A',emp:'EMP001',job:'12219',start:1796184000000,end:1796187600000}],
  employeeTimeActionAudit:[{id:'legacy-log',sessionId:'legacy-S',assignmentId:'legacy-A',job:'12219'}],
  parts:[{id:'legacy-P',jobCard:'12219'}],
  costing:{amount:12.5},
};
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.workshop_state(id text primary key,revision bigint,data jsonb);`);
  await db.exec(readFileSync('supabase/qa/staff-timer/b8_identity_backfill.sql','utf8'));
  await db.query("insert into public.workshop_state values ('main',1,$1)",[snapshot]);
  await assert.rejects(stage(0),/b8_source_revision_changed/);
  const receipt = await stage(1);
  assert.deepEqual(receipt,{source_revision:1,exact_match:true,jobs:2,assignments:1,sessions:1,timer_audits:1});
  assert.deepEqual(await stage(1),receipt);
  assert.deepEqual(await restore(1),snapshot);
  assert.equal(await query("select has_function_privilege('service_role','qa_b8.stage_workshop_snapshot(bigint)','EXECUTE') result"),false);

  await db.query("update public.workshop_state set revision=2,data=$1",[{...snapshot,jobs:[...snapshot.jobs,snapshot.jobs[0]]}]);
  await assert.rejects(stage(2),/duplicate key/);
  assert.equal(await restore(2),null);
  assert.deepEqual(await restore(1),snapshot);

  const latest = {...snapshot,sessions:[{...snapshot.sessions[0],end:1796191200000}],costing:{amount:14}};
  await db.query("update public.workshop_state set revision=3,data=$1",[latest]);
  await stage(3);
  assert.deepEqual(await restore(3),latest);
  assert.deepEqual(await restore(1),snapshot);
  await db.query("update public.workshop_state set data=$1",[snapshot]);
  await assert.rejects(stage(3),/b8_snapshot_reconciliation_failed/);
  assert.deepEqual(await restore(3),latest);
  console.log('B8 original IDs, relationships, ordered audit, idempotency, stale checks and exact reconstruction passed.');
} finally {
  await db.close();
}
