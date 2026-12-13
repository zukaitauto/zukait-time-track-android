import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const load = (filename) => readFile(new URL('../experiments/e1/' + filename, import.meta.url), 'utf8');
const eq = async (sql, params, expected) => {
  const { rows: [{ result }] } = await db.query(sql, params);
  assert.deepEqual(result, expected);
};
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema private;
    create table public.staff_credentials(user_id text primary key, role text, department text, active boolean);
    insert into public.staff_credentials values
      ('sup','Supervisor','Workshop',true), ('tech','Employee','Painting',true),
      ('mechanic','Employee','Mechanical',true), ('other','Employee','Denter',true),
      ('inactive','Employee','Denter',false), ('reception','Receptionist','Reception',true);
    create table public.workshop_state(id text primary key, revision bigint, data jsonb);
    insert into public.workshop_state values ('main', 10,
      '{"jobs":[{"no":"STABLE-1","status":"Open"},{"no":"STABLE-2","status":"Delivered"},{"no":"STABLE-3","status":"Open","department":"Mechanical"}],
        "users":[{"id":"tech","role":"Employee"},{"id":"other","role":"Employee"},{"id":"mechanic","role":"Employee"}]}');
    create table private.workshop_job_identity_control(singleton boolean primary key, epoch bigint, enabled boolean);
    insert into private.workshop_job_identity_control values(true, 20, true);
    create table public.workshop_job_numbers(stable_job text primary key, current_number text unique);
    insert into public.workshop_job_numbers values ('STABLE-1','JC-NEW'), ('STABLE-2','JC-CLOSED'), ('STABLE-3','JC-MECH');
    create table private.qa_timer_assignment_records(
      id text primary key, source_revision bigint not null, record jsonb not null,
      record_position bigint not null unique, record_revision bigint not null default 1);
    create table private.qa_timer_session_records (like private.qa_timer_assignment_records including all);
    create table private.qa_timer_audit_records(
      request_id text primary key, source_revision bigint not null, record jsonb not null,
      record_position bigint not null unique, record_revision bigint not null default 1);
    create sequence private.qa_timer_candidate_assignment_pos;
    create sequence private.qa_timer_candidate_session_pos;
    create sequence private.qa_timer_candidate_audit_pos;
  `);
  await db.exec('begin;\n' + await load('qa-operational-allocation-candidate.sql') + '\ncommit;');
  await db.exec(await load('qa-operational-timer-compatibility.sql'));

  for (const role of ['anon', 'authenticated', 'service_role']) {
    await eq(`select has_function_privilege($1,
      'private.qa_e1_allocate_operational_candidate(text,text,text,jsonb,text)', 'execute') as result`, [role], false);
    await eq(`select has_function_privilege($1,
      'private.qa_e1_timer_start_candidate(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)', 'execute') as result`, [role], false);
    await eq(`select has_function_privilege($1,
      'private.qa_e1_timer_stop_candidate(text,text,text,text,text,text,jsonb,jsonb,text,double precision,text)', 'execute') as result`, [role], false);
  }

  const args = { targetEmployeeId: 'tech', jobCard: 'JC-NEW', stableJob: 'STABLE-1', jobIdentityEpoch: 20, minutes: 45 };
  async function allocate(suffix, payload = args, actor = 'sup', changedBy = actor) {
    const { rows: [{ receipt }] } = await db.query(
      `select private.qa_e1_allocate_operational_candidate($1,'ALLOCATE_NEW',$2,$3,$4) as receipt`,
      [actor, 'tm-0000000000000000-' + suffix, payload, changedBy]);
    return receipt;
  }

  await assert.rejects(allocate('actor', args, 'reception'), /supervisor_required/);
  await assert.rejects(allocate('proxy', args, 'sup', 'reception'), /invalid_input/);
  await assert.rejects(allocate('mechanic', { ...args, targetEmployeeId: 'mechanic' }), /department_scope/);
  await assert.rejects(allocate('inactive', { ...args, targetEmployeeId: 'inactive' }), /invalid_target_employee/);
  await assert.rejects(allocate('wrongkey', { ...args, stableJob: 'STABLE-2' }), /job_identity_stale/);
  await assert.rejects(allocate('stalenumber', { ...args, jobCard: 'JC-OLD' }), /job_identity_stale/);
  await assert.rejects(allocate('staleepoch', { ...args, jobIdentityEpoch: 19 }), /job_identity_stale/);
  await assert.rejects(allocate('closed', { ...args, jobCard: 'JC-CLOSED', stableJob: 'STABLE-2' }), /job_inactive_or_missing/);
  await assert.rejects(allocate('mechanicaljob', { ...args, jobCard: 'JC-MECH', stableJob: 'STABLE-3' }), /department_scope/);
  await eq('select count(*)::int as result from private.qa_timer_audit_records', [], 0);

  const receipt = await allocate('ok');
  assert.equal(receipt.after.job, 'STABLE-1');
  assert.equal(receipt.after.suggested, 45);
  assert.deepEqual(await allocate('ok'), { ...receipt, duplicate: true });
  await assert.rejects(allocate('ok', { ...args, minutes: 46 }), /request_conflict/);
  await db.exec(`
    update public.workshop_job_numbers set current_number='JC-RENAMED' where stable_job='STABLE-1';
    update private.workshop_job_identity_control set epoch=21;
  `);
  assert.deepEqual(await allocate('ok'), { ...receipt, duplicate: true });
  await assert.rejects(allocate('rename-duplicate', { ...args, jobCard: 'JC-RENAMED', jobIdentityEpoch: 21 }), /duplicate_assignment/);

  const session = 'qa-e1-session-0000000000000000-01';
  const nextSession = 'qa-e1-session-0000000000000000-02';
  const request = (suffix) => 'qa-e1-timer-0000000000000000-' + suffix;
  const start = async (person, sessionId, suffix, open = [], holds = []) => (await db.query(
    'select private.qa_e1_timer_start_candidate($1,$2,$3,$4,$5,$6,$7,$8,0,$9) as receipt',
    [person, 'STABLE-1', receipt.assignmentId, sessionId, request(suffix), receipt.after, JSON.stringify(open), JSON.stringify(holds), 'qa-device']
  )).rows[0].receipt;
  const readRecord = async (sql, id) => (await db.query(sql, [id])).rows[0].record;
  const readSession = (id) => readRecord('select record from private.qa_timer_session_records where id=$1', id);
  const readAssignment = (id) => readRecord('select record from private.qa_timer_assignment_records where id=$1', id);
  const stop = async (op, sessionId, suffix, context) => (await db.query(
    'select private.qa_e1_timer_stop_candidate($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10) as receipt',
    ['tech', 'STABLE-1', receipt.assignmentId, sessionId, request(suffix), op, context, receipt.after, 'QA pause', 'qa-device']
  )).rows[0].receipt;
  await assert.rejects(start('other', session, 'wrong-owner'), /qa_e1_candidate_assignment_required/);
  const waiting = { id: 'waiting-session', job: 'ID001', emp: 'tech', assignmentId: 'waiting-assignment', start: 1, end: null, reason: 'Parts' };
  const waitingAssignment = { id: 'waiting-assignment', job: 'ID001', emp: 'tech', completed: false };
  await db.query("insert into private.qa_timer_assignment_records (id,source_revision,record,record_position) values ('waiting-assignment',10,$1,100)", [waitingAssignment]);
  await db.query("insert into private.qa_timer_session_records (id,source_revision,record,record_position) values ('waiting-session',10,$1,100)", [waiting]);
  await assert.rejects(start('tech', session, 'stale-context'), /stale_waiting_records/);
  const started = await start('tech', session, 'start', [waiting], [waitingAssignment]);
  assert.equal(started.status, 'Working');
  assert.deepEqual(started.autoStoppedSessionIds, ['waiting-session']);
  assert.equal((await readSession('waiting-session')).reason, 'Parts');
  assert.equal((await readSession('waiting-session')).end, (await readSession(session)).start);
  assert.equal((await readAssignment('waiting-assignment')).completed, true);
  assert.deepEqual(await start('tech', session, 'start'), started);
  const beforePause = await readSession(session);
  assert.equal((await stop('PAUSE', session, 'pause', beforePause)).audit.status, 'Paused');
  assert.equal((await stop('PAUSE', session, 'pause', beforePause)).duplicate, true);
  assert.equal((await start('tech', nextSession, 'resume', [], [await readAssignment('waiting-assignment')])).status, 'Working');
  const beforeFinish = await readSession(nextSession);
  const finished = await stop('FINISH', nextSession, 'finish', beforeFinish);
  assert.equal(finished.job_projection.status, 'Completed');
  assert.equal((await readAssignment(receipt.assignmentId)).completed, true);
  assert.equal((await stop('FINISH', nextSession, 'finish', beforeFinish)).duplicate, true);
  await eq('select count(*)::int as result from private.qa_timer_audit_records', [], 5);
  await eq("select count(*)::int as result from private.qa_timer_session_records where record->>'end' is null", [], 0);
  await db.exec("update public.workshop_state set revision=11 where id='main'");
  await assert.rejects(allocate('stale-revision', {
    ...args, jobCard: 'JC-RENAMED', jobIdentityEpoch: 21, targetEmployeeId: 'other'
  }), /stale_snapshot/);
  // Operational candidate against a simulated revision-checked commit contract.
  await db.exec(`
    update public.staff_credentials set department='Bodyshop' where user_id='sup';
    update public.workshop_state set data=jsonb_set(data,'{jobs,0,department}','"Bodyshop"') where id='main';
    create function public.zukait_commit_workshop_state_v2(bigint,jsonb,text,jsonb) returns jsonb language plpgsql as $fixture$
    begin
      update public.workshop_state set data=$2,revision=revision+1 where id='main' and revision=$1;
      if not found then return jsonb_build_object('ok',false,'code','conflict'); end if;
      return jsonb_build_object('ok',true,'revision',$1+1);
    end $fixture$;
  `);
  await db.exec(await load('operational-allocation-rpc.sql'));
  const operational = async (suffix, rev=11, actor='sup', employee='tech', card='JC-RENAMED', epoch=21, minutes=45) =>
    (await db.query("select public.zukait_e1_allocate_candidate($1,$2,$3,$4,'STABLE-1',$5,$6,$7,'[]'::jsonb) as result",
      [rev,actor,'tm-1111111111111111-'+suffix,employee,card,epoch,minutes])).rows[0].result;
  assert.equal((await operational('wrong-role',11,'reception')).code,'time_permission_denied');
  assert.equal((await operational('mechanical',11,'sup','mechanic')).code,'time_permission_denied');
  assert.equal((await operational('stale-rev',10)).code,'conflict');
  assert.equal((await operational('stale-card',11,'sup','tech','JC-OLD')).code,'job_identity_stale');
  assert.equal((await operational('stale-epoch',11,'sup','tech','JC-RENAMED',20)).code,'job_identity_stale');
  const op = await operational('valid');
  assert.equal(op.ok,true);
  assert.equal(op.revision,12);
  assert.equal((await operational('valid')).duplicate,true);
  assert.equal((await operational('valid',12,'sup','tech','JC-RENAMED',21,46)).code,'time_request_reused');
  assert.equal((await operational('duplicate',12)).code,'time_assignment_exists');
  await eq("select jsonb_array_length(data->'assign') as result from public.workshop_state where id='main'",[],1);
  await eq("select jsonb_array_length(data->'additionalActions') as result from public.workshop_state where id='main'",[],1);
  await eq("select jsonb_array_length(data->'jobs') as result from public.workshop_state where id='main'",[],3);
  console.log('PASS operational allocation candidate with simulated commit contract');
  console.log('PASS E1/B8 candidate: immutable job identity, department and role scope, permissions, retries, ID001 handoff, pause/resume/finish, and stale revision.');
} finally {
  await db.close();
}
