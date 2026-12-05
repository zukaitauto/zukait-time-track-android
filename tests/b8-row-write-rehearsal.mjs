import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const read = name => readFileSync('supabase/qa/staff-timer/'+name+'.sql','utf8');
const query = async (statement,args=[]) => (await db.query(statement,args)).rows[0]?.result;
const commit = (request,actor,revision,changes) => query(
  'select qa_b8.commit_row_rehearsal($1,$2,$3,$4) result',[request,actor,revision,changes]);
const recovery = () => query('select qa_b8.project_latest_recovery() result');
const id = n => 'b8000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fixture = {jobs:[{no:'12219',status:'Open'}],assign:[{id:'A1',job:'12219',emp:'E1'}],
  sessions:[{id:'S1',assignmentId:'A1',start:10000}],employeeTimeActionAudit:[],parts:[]};

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.workshop_state(id text primary key,revision bigint,data jsonb);`);
  await db.exec(read('b8_identity_backfill'));
  await db.exec(read('b8_row_write_rehearsal'));
  await db.query("insert into public.workshop_state values ('main',10,$1)",[fixture]);
  await db.query('select qa_b8.stage_workshop_snapshot(10)');
  await db.query('select qa_b8.open_row_rehearsal(10)');

  const finish = [
    {section:'sessions',id:'S1',record:{...fixture.sessions[0],end:20000}},
    {section:'employeeTimeActionAudit',id:'L1',record:{id:'L1',sessionId:'S1',type:'FINISH'}},
  ];
  const invalid = [{section:'jobs',id:'12219',record:{no:'12219',status:'Delivered'}},
    {section:'assign',id:'A1',record:{id:'wrong'}}];
  await assert.rejects(commit(id(1),'E1',10,invalid),/b8_invalid_row_patch/);
  assert.deepEqual((await recovery()).data,fixture);
  assert.equal(await commit(id(1),'E1',10,finish),11);
  assert.equal(await commit(id(1),'E1',10,finish),11);
  await assert.rejects(commit(id(1),'Other',10,finish),/b8_request_id_conflict/);
  await assert.rejects(commit(id(2),'E1',10,finish),/b8_row_revision_conflict/);
  await assert.rejects(commit(id(2),'Manager',11,[finish[1]]),/b8_audit_append_only/);

  await db.query(`update public.workshop_state set revision=11,data=data||'{"parts":[{"id":"parts-latest"}]}'`);
  const image = await recovery();
  assert.equal(image.row_revision,11);
  assert.equal(image.legacy_revision,11);
  assert.equal(image.data.sessions[0].end,20000);
  assert.equal(image.data.employeeTimeActionAudit[0].sessionId,'S1');
  assert.deepEqual(image.data.parts,[{id:'parts-latest'}]);
  assert.deepEqual(await query('select qa_b8.reconstruct_snapshot(10) result'),fixture);
  await db.query(`update public.workshop_state set revision=12,data=data||'{"sessions":[]}'`);
  await assert.rejects(recovery(),/b8_legacy_scope_changed/);
  assert.equal(await query("select has_function_privilege('service_role','qa_b8.commit_row_rehearsal(uuid,text,bigint,jsonb)','EXECUTE') result"),false);
  console.log('B8 row writes, atomic failure, exact retry, stale/actor rejection and latest recovery projection passed.');
} finally {
  await db.close();
}
