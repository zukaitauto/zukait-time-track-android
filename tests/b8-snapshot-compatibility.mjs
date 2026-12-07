import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const read = name => readFileSync('supabase/qa/staff-timer/'+name+'.sql','utf8');
const query = async (q,params=[]) => (await db.query(q,params)).rows[0]?.result;
const save = (expected,data) => query(
  `update workshop_state set revision=revision+1,data=$2 where id='main' and revision=$1 returning revision result`,
  [expected,data]);
const snapshot = {
  jobs:[{no:'J1',status:'Open'},{no:'J2',status:'Open'}],assign:[{id:'A1',job:'J1'}],
  sessions:[{id:'S1',assignmentId:'A1',start:100}],employeeTimeActionAudit:[{id:'START1',sessionId:'S1'}],
  parts:[{id:'P1',job:'J1'}],
};
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.workshop_state(id text primary key,revision bigint,data jsonb);
    grant select,update on public.workshop_state to service_role;`);
  for(const phase of ['b8_identity_backfill','b8_row_write_rehearsal','b8_snapshot_compatibility']) await db.exec(read(phase));
  await db.query("insert into workshop_state values ('main',10,$1)",[snapshot]);
  await db.query('select qa_b8.stage_workshop_snapshot(10)');
  await assert.rejects(db.query('select qa_b8.enable_snapshot_compatibility(9)'),/b8_rehearsal_checkpoint_stale/);
  await db.query('select qa_b8.enable_snapshot_compatibility(10)');
  await db.exec('set role service_role');
  await assert.rejects(db.query('select count(*) from qa_b8.current_records'),/permission denied/);
  const next = {...snapshot,jobs:[snapshot.jobs[1],{...snapshot.jobs[0],status:'Completed'}],
    sessions:[{...snapshot.sessions[0],end:200}],employeeTimeActionAudit:[{id:'FINISH1',sessionId:'S1'}]};
  assert.equal(await save(10,next),11);
  assert.equal(await save(10,snapshot),undefined);
  await db.exec('reset role');
  assert.deepEqual(await query("select jsonb_agg(record order by position) result from qa_b8.current_records where section='jobs'"),next.jobs);
  assert.equal(await query("select before_record->>'id' result from qa_b8.compatibility_events where original_id='START1'"),'START1');
  assert.equal(await query("select after_record result from qa_b8.compatibility_events where original_id='START1'"),null);
  await assert.rejects(save(11,{...next,jobs:snapshot.jobs,assign:[snapshot.assign[0],snapshot.assign[0]]}),/b8_compatibility_invalid_identity/);
  assert.deepEqual(await query("select data result from workshop_state where id='main'"),next);
  assert.equal(await query('select count(*)::int result from qa_b8.compatibility_events where legacy_revision=12'),0);
  await assert.rejects(db.exec('truncate workshop_state'),/b8_snapshot_replacement_forbidden/);
  await assert.rejects(db.query(`select qa_b8.commit_row_rehearsal('b8000000-0000-4000-8000-000000000010','owner',11,
    '[{"section":"jobs","id":"J1","record":{"no":"J1"}}]')`),/b8_compatibility_owns_writes/);
  await db.query(`update qa_b8.current_records set record=record||'{"status":"drift"}' where section='jobs' and original_id='J1'`);
  await assert.rejects(save(11,{...next,jobs:snapshot.jobs}),/b8_compatibility_previous_rows_differ/);
  await assert.rejects(db.query('select qa_b8.disable_snapshot_compatibility()'),/b8_compatibility_rollback_not_reconciled/);
  await db.query("update qa_b8.current_records set record=$1 where section='jobs' and original_id='J1'",[next.jobs[1]]);
  const parts = {...next,parts:[...next.parts,{id:'P2'}]};
  assert.equal(await save(11,parts),12);
  assert.equal(await query('select count(*)::int result from qa_b8.compatibility_events where legacy_revision=12'),0);
  assert.equal(await query('select qa_b8.disable_snapshot_compatibility() result'),12);
  assert.deepEqual(await query("select data result from workshop_state where id='main'"),parts);
  assert.equal(await save(12,next),13);
  console.log('B8 compatibility passed shared writes, private access, audit retention, order, stale/drift rejection, atomic failure and latest-state disable.');
} finally {
  await db.close();
}
