import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { saveJobCard, readJobCard, readJobCardLiveStatus } from './b6_job_cards.mjs';
import { readJobProgress, readLiveEmployees } from './b5_reporting.mjs';
import { jobEditTransition } from '../../functions/workshop-api/job_edit_rules.js';

const sql = name => readFileSync(new URL(name + '.sql', import.meta.url), 'utf8');
const db = new PGlite();
const query = async (statement, args = []) => (await db.query(statement, args)).rows[0]?.result;
const manager = 'manager', supervisor = 'supervisor', reception = 'reception',
  mechanical = 'mechanical', employee = 'employee';
const details = { make: 'QA', model: 'Car', reg: '123A', customer: 'Fixture', mobile: '1000' };
const create = (number, extra = {}) => ({
  requestId: randomUUID(), operation: 'CREATE', department: 'Bodyshop', number,
  jobType: 'CASH', received: true, details, reason: 'QA fixture', ...extra
});
const edit = (saved, patch, extra = {}) => ({
  requestId: randomUUID(), operation: 'EDIT', department: saved.job.department,
  jobId: saved.jobId, expectedNumber: saved.number, reason: 'QA edit',
  edit: { operation: 'EDIT', expectedEditRevision: saved.job.editRevision, patch, ...extra }
});
const save = (actor, command) => saveJobCard(query, actor, command);

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema private;
    create table private.qa_timer_assignment_records(id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table private.qa_timer_session_records(like private.qa_timer_assignment_records including all);
    create table private.qa_timer_audit_records(request_id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table public.staff_credentials(user_id text primary key,display_name text,role text,department text,active boolean,must_change boolean);
    create table public.staff_sessions(user_id text,token_hash text primary key,revoked_at timestamptz);
    create table public.workshop_state(id text primary key,data jsonb);
    insert into public.workshop_state values ('main','{}');
    insert into public.staff_credentials values
      ('qa-b4-b6-manager','Manager','Manager','Management',true,false),
      ('qa-b4-b6-supervisor','Supervisor','Supervisor','Bodyshop',true,false),
      ('qa-b6-reception','Reception','Receptionist','Reception',true,false),
      ('qa-b6-sup003','Mechanical Supervisor','Mechanical Supervisor','Mechanical',true,false),
      ('qa-b1-emp-b6','Employee','Employee','Denter',true,false);
    insert into public.staff_sessions values
      ('qa-b4-b6-manager','manager',null),('qa-b4-b6-supervisor','supervisor',null),
      ('qa-b6-reception','reception',null),('qa-b6-sup003','mechanical',null),('qa-b1-emp-b6','employee',null);
  `);
  for (const file of ['b1_start_resume','b2_pause_finish','b3_duty','b4_management','b5_reporting','b6_job_cards']) {
    await db.exec(sql(file));
  }

  const request = create('12219');
  const cash = await save(reception, request);
  assert.deepEqual(await save(reception, request), cash);
  await assert.rejects(save(supervisor, request), /job_save_request_conflict/);
  await assert.rejects(save(reception, { ...request, number: '999' }), /job_save_request_conflict/);
  await assert.rejects(save(supervisor, create('12219')), /job_number_exists/);
  await assert.rejects(save(employee, create('12220')), /job_save_forbidden/);
  const revised = await save(supervisor, edit(cash, { notes: 'Updated' }));
  await assert.rejects(save(reception, edit(cash, { notes: 'Stale' })), /job_edit_conflict/);

  const expectedJob = revised.job;
  const corrected = await save(manager, edit(revised, {}, {
    operation: 'FULL_EDIT', expectedJob, expectedAssignments: [], allocations: [],
    newJobNumber: '12209', expectedJobNumber: '12219', numberChangeConfirmed: true
  }));
  assert.equal(corrected.jobId, cash.jobId);
  assert.equal(await readJobCard(query, manager, 'Bodyshop', '12219'), null);
  const recycled = await save(supervisor, create('12219'));
  assert.notEqual(recycled.jobId, cash.jobId);
  assert.equal((await readJobCard(query, manager, 'Bodyshop', '12219')).jobId, recycled.jobId);
  await assert.rejects(save(supervisor, edit(revised, { notes: 'Wrong target' })), /job_save_stale_number/);

  const mech = await save(mechanical, create('mjc-1', { department: 'Mechanical' }));
  assert.equal(mech.number, 'MJC-1');
  await assert.rejects(save(reception, edit(mech, { notes: 'Forbidden' })), /job_save_forbidden/);
  await assert.rejects(save(supervisor, create('MJC-1')), /job_number_exists/);
  await assert.rejects(save(mechanical, create('MJC-2', { department: 'Mechanical', jobType: 'INSURANCE' })), /job_save_invalid_type/);
  assert.equal((await save(mechanical, edit(mech, { notes: 'Mechanical edit' }))).job.notes, 'Mechanical edit');

  const caseId = 'qa-b6-case-approved';
  await db.query(`insert into qa_b1.job_intake(id,department,kind,details,approval)
    values($1,'Bodyshop','INSURANCE',$2,'{"approved":true,"reference":"QA-approved","parts":["part-hold"]}')`,
    [caseId, { ...details, insuranceCompany: 'QA insurer' }]);
  await assert.rejects(save(supervisor, create('12222', { jobType: 'INSURANCE' })), /job_save_approval_required/);
  const insuranceRequest = create('12222', { jobType: 'INSURANCE', intakeId: caseId, intakeRevision: 0 });
  await db.exec("alter table qa_b1.job_save_history add constraint b6_test_failure check (false) not valid");
  await assert.rejects(save(supervisor, insuranceRequest), /b6_test_failure/);
  assert.equal(await readJobCard(query, manager, 'Bodyshop', '12222'), null);
  assert.equal(await query('select job_id as result from qa_b1.job_intake where id=$1', [caseId]), null);
  await db.exec('alter table qa_b1.job_save_history drop constraint b6_test_failure');
  const insurance = await save(supervisor, insuranceRequest);
  assert.equal(insurance.job.approvalReference, 'QA-approved');
  assert.equal(await query('select job_id as result from qa_b1.job_intake where id=$1', [caseId]), insurance.jobId);
  await assert.rejects(save(supervisor, { ...insuranceRequest, requestId: randomUUID(), number: '12223' }), /job_save_stale_intake/);
  assert.deepEqual(await query('select approval as result from qa_b1.job_intake where id=$1', [caseId]),
    { approved: true, reference: 'QA-approved', parts: ['part-hold'] });

  const aid = 'qa-b1-assignment-b6', sid = 'qa-b1-session-b6';
  const assignment = { id: aid, emp: 'qa-b1-emp-b6', job: corrected.jobId, suggested: 60, completed: false };
  const session = { id: sid, emp: assignment.emp, job: assignment.job, assignmentId: aid, start: Date.now()-6000, end: null };
  await db.query('insert into qa_b1.assignment_records(id,record,source_revision,record_position) values($1,$2,1,1)', [aid, assignment]);
  await db.query('insert into qa_b1.session_records(id,record,source_revision,record_position) values($1,$2,1,1)', [sid, session]);
  await db.query(`update qa_b1.management_jobs set record=record||$2::jsonb where id=$1`, [corrected.jobId,
    { parts: [{ id: 'P1' }], consumables: [{ id: 'C1' }], costing: { amount: 5 }, approval: { reference: 'QA' } }]);
  const fresh = await readJobCard(query, manager, 'Bodyshop', corrected.number);
  const live = (await readJobCardLiveStatus(query, supervisor)).rows[0];
  assert.equal(live.job_no, corrected.jobId);
  assert.equal(live.display_number, '12209');
  assert.equal(live.status, 'Working');
  const update = edit(fresh, { notes: 'Preserve sections and timers' }, {
    operation: 'FULL_EDIT', expectedJob: fresh.job,
    expectedAssignments: [{ id: aid, suggested: 60 }], allocations: [{ id: aid, minutes: 90 }]
  });
  const legacy = jobEditTransition(
    { jobs: [fresh.job], assign: [assignment], sessions: [session] },
    { role: 'Manager', id: 'qa-b4-b6-manager', name: 'Manager' },
    { ...update.edit, jobCard: fresh.jobId, reason: update.reason }, Date.now());
  assert.ok(legacy.ok);
  await db.exec("alter table qa_b1.job_save_history add constraint b6_test_failure check (false) not valid");
  await assert.rejects(save(manager, update), /b6_test_failure/);
  const rolledBack = await readJobProgress(query, manager, fresh.jobId);
  assert.equal(rolledBack.jobs[0].editRevision, fresh.job.editRevision);
  assert.equal(rolledBack.assign[0].suggested, 60);
  await db.exec("alter table qa_b1.job_save_history drop constraint b6_test_failure");

  // Insert a real B2 Finish between the context read and commit. The edit
  // must merge suggested hours into the newly completed assignment.
  const queryWithFinish = async (statement, args) => {
    const value = await query(statement, args);
    if (statement.includes('job_save_context')) {
      await query('select qa_b1.stop_period($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10) as result',
        [employee, fresh.jobId, aid, sid, 'qa-b1-request-b6', 'FINISH', session, assignment, '', 'qa']);
    }
    return value;
  };
  const final = await saveJobCard(queryWithFinish, manager, update);
  assert.deepEqual(final.job, legacy.job);
  const report = await readJobProgress(query, manager, fresh.jobId);
  assert.equal(report.jobs[0].status, 'Completed');
  assert.equal(report.jobs[0].displayNumber, '12209');
  assert.equal(report.assign[0].suggested, 90);
  assert.equal(report.assign[0].completed, true);
  assert.equal(report.sessions[0].finished, true);
  assert.deepEqual(report.jobs[0].parts, fresh.job.parts);
  assert.equal((await readLiveEmployees(query, supervisor)).rows[0].status, 'Available');
  assert.deepEqual(await save(manager, update), final);
  console.log('B6 QA passed role scope, Cash/Insurance/Mechanical saves, numbering and reuse, stale and replay guards, audit rollback, existing edit parity, timer handoff and B5 reports.');
} finally {
  await db.close();
}
