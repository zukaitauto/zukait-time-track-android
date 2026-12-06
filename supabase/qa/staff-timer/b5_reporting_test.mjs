import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { employeeMonthReport } from '../../../app/src/main/assets/monthly_employee_performance.js';
import { completedRanking } from '../../../app/src/main/assets/workshop_performance.js';
import { employeeTimeToken, allocationToken } from '../../functions/workshop-api/time_management_rules.js';
import { manageTime } from './b4_management.mjs';
import { readEmployeeReport, readJobProgress, readLiveEmployees } from './b5_reporting.mjs';

const sql = name => readFileSync(new URL(name + '.sql', import.meta.url), 'utf8');
const source = name => readFileSync(new URL('../../../app/src/main/assets/' + name, import.meta.url), 'utf8');
const db = new PGlite();
const query = async (statement, args = []) => (await db.query(statement, args)).rows[0]?.result;
const token = id => 'b5-token-' + id;
const manager = token('qa-b4-b5-manager'), supervisor = token('qa-b4-b5-supervisor');
const employee = 'qa-b1-emp-b5-4', job = 'qa-b1-job-b5';
const start = 1796184000000, half = 1800000, at = start + 4 * half;
const statuses = async (actor = manager) => (await readLiveEmployees(query, actor)).rows;
const report = () => readEmployeeReport(query, manager, employee);
const jobReport = () => readJobProgress(query, manager, job);

function dailyReport(state) {
  const app = source('v74_updates.js');
  const from = app.indexOf('window.v253OpenEmployeeDailyReport=function(');
  const to = app.indexOf('   const lower=', from);
  const context = { window: {}, me: { id: employee, role: 'Employee' }, state, H: 'ID001', Date, Intl,
    esc: String, openModal() {} };
  vm.runInNewContext(app.slice(from, to), context);
  context.window.v253OpenEmployeeDailyReport('2026-12-02', '');
  return JSON.parse(JSON.stringify(context.window.v253EmployeeShareData.rows));
}

function labour(state) {
  const context = { window: {}, state, Date: class extends Date { static now() { return at; } },
    setTimeout() {}, document: { querySelector() {}, getElementById() {}, createElement() { return {}; },
      head: { appendChild() {} } }, MutationObserver: class { observe() {} } };
  vm.runInNewContext(source('job_cost_summary_v128.js'), context);
  return context.window.v128JobCostData(job).labour;
}

function incentive(state) {
  const js = source('v74_updates.js');
  const context = { window: {}, state, Date: class extends Date { static now() { return at; } } };
  vm.runInNewContext(js.slice(js.indexOf('/* V107 INCENTIVE'), js.indexOf('/* V108 retired')), context);
  return JSON.parse(JSON.stringify(context.window.incentiveFor(employee, at)));
}

function legacyLive(state) {
  const js = readFileSync(new URL('../../functions/workshop-api/index.ts', import.meta.url), 'utf8');
  const start = js.indexOf('function computeLiveStatus(');
  const end = js.indexOf('// Only the small, previously verified projection', start);
  return JSON.parse(JSON.stringify(vm.runInNewContext(
    stripTypeScriptTypes(js.slice(start, end)) + ';computeLiveStatus(state, 1, "")', { state })));
}

const legacy = () => query(`select jsonb_build_object(
 'workshopHolidays',qa_b1.holidays(),
 'users',(select jsonb_agg(jsonb_build_object('id',user_id,'role',role,'department',department,'name',display_name,'active',active))
   from public.staff_credentials where role='Employee'),
 'jobs',(select jsonb_agg(record) from qa_b1.management_jobs),
 'assign',(select jsonb_agg(record order by record_position,id) from qa_b1.assignment_records),
 'sessions',(select jsonb_agg(record order by record_position,id) from qa_b1.session_records)) as result`);
const ordered = rows => rows.filter(row => row.id === employee);
async function compareReports() {
  const full = await legacy(), scoped = await report();
  assert.deepEqual(dailyReport(scoped), dailyReport(full));
  for (const filter of ['completed','uncompleted','all']) {
    assert.deepEqual(ordered(employeeMonthReport(scoped,'2026-12',at,filter).employees),
      ordered(employeeMonthReport(full,'2026-12',at,filter).employees));
  }
  assert.deepEqual(ordered(completedRanking(scoped,'2026-12',at)), ordered(completedRanking(full,'2026-12',at)));
  assert.equal(labour(await jobReport()), labour(full));
  assert.deepEqual(incentive(scoped), incentive(full));
  assert.equal(incentive(scoped).repeat, 300);
}

const command = (operation, fields = {}) => ({
  operation, employeeId: employee, job, reason: 'B5 reporting integration', requestId: 'tm-' + randomUUID(), ...fields
});
async function update(actor, operation, fields) {
  const request = command(operation, fields);
  const state = await report();
  request.expectedSource = allocationToken(state.assign.find(a => a.id === request.assignmentId));
  request.expectedSessions = employeeTimeToken(state, employee);
  return manageTime(query, actor, request);
}

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema private;
    create table private.qa_timer_assignment_records(id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table private.qa_timer_session_records(like private.qa_timer_assignment_records including all);
    create table private.qa_timer_audit_records(request_id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table public.staff_credentials(user_id text primary key,display_name text,role text,department text,password_hash text,password_salt text,active boolean,must_change boolean);
    create table public.staff_sessions(user_id text,token_hash text primary key,revoked_at timestamptz);
    create table public.workshop_state(id text primary key,data jsonb);
    insert into public.workshop_state values ('main',jsonb_build_object('leaves',jsonb_build_array(
      jsonb_build_object('emp','qa-b1-emp-b5-5','date',to_char(now() at time zone 'Asia/Muscat','YYYY-MM-DD')))));
  `);
  for (const file of ['b1_start_resume','b2_pause_finish','b3_duty','b4_management','b5_reporting','b5_reporting_fixture']) {
    await db.exec(sql(file));
  }
  const rows = await statuses();
  assert.deepEqual(rows, await statuses(supervisor));
  assert.deepEqual(rows.map(row => row.status), ['Working','Paused','ID001','Available','Leave']);
  const expected = legacyLive(await legacy());
  const { state_revision, updated_by, ...legacyFields } = expected[0];
  assert.deepEqual(rows[0], legacyFields);
  for (const row of rows) {
    const old = expected.find(r => r.employee_id === row.employee_id);
    assert.equal(row.status, row.employee_id.endsWith('-5') ? 'Leave' : old.status);
  }
  assert.equal(rows[0].registration, 'QA123');
  assert.equal(rows[3].session_id, '');
  assert.equal(await query(`select has_function_privilege('anon','qa_b1.reporting_snapshot(text,text,text)','EXECUTE') as result`), false);
  await assert.rejects(statuses(token(employee)), /report_permission_denied/);
  await assert.rejects(statuses(token('qa-b4-b5-purchaser')), /report_permission_denied/);
  await assert.rejects(readEmployeeReport(query, token(employee), 'qa-b1-emp-b5-1'), /report_permission_denied/);
  assert.deepEqual(await readEmployeeReport(query, token(employee), employee), await report());
  await compareReports();

  // The first read after a committed B4 command sees the new values.
  const period = 'qa-b1-session-b5-4', assignmentId = 'qa-b1-assignment-b5-4';
  await update(manager, 'CORRECT_SESSION', { assignmentId, sessionId: period, start, end: start + half / 2, workStatus: 'FINISHED' });
  assert.equal((await report()).sessions.find(s => s.id === period).end, start + half / 2);
  await compareReports();

  const before = await jobReport();
  const allocated = await manageTime(query, supervisor, command('ALLOCATE', { employeeId: 'qa-b1-emp-b5-5', minutes: 45 }));
  assert.equal((await jobReport()).progress.allocated, before.progress.allocated + 1);
  assert.equal((await jobReport()).assign.find(a => a.id === allocated.changes.assign[0].after.id).suggested, 45);

  const id001 = (await report()).sessions.find(s => s.job === 'ID001');
  const originalCost = labour(await jobReport());
  const input = { assignmentId: id001.assignmentId, sessionId: id001.id, expectedSession: id001 };
  await manageTime(query, supervisor, command('LINK_ID001', input));
  const transferred = (await report()).sessions.find(s => s.id === id001.id);
  assert.equal(transferred.preliminaryLinkedJob, job);
  assert.equal(labour(await jobReport()), originalCost + 1.25);
  assert.equal(employeeMonthReport(await report(),'2026-12',at).employees[0].id001, 0);
  await compareReports();
  await manageTime(query, manager, command('REVERSE_ID001', { ...input, expectedSession: transferred }));
  assert.equal(labour(await jobReport()), originalCost);
  assert.equal(employeeMonthReport(await report(),'2026-12',at).employees[0].id001, 30);
  await compareReports();

  // The repeat deduction belongs to the technician recorded as responsible,
  // even when a different technician performed the corrective work.
  await db.exec(`update qa_b1.assignment_records set record=record||'{"emp":"qa-b1-emp-b5-2","mistakeEmp":"qa-b1-emp-b5-4"}'
    where id='qa-b1-assignment-b5-6';
    update qa_b1.session_records set record=record||'{"emp":"qa-b1-emp-b5-2"}' where id='qa-b1-session-b5-6';`);
  await compareReports();
  assert.deepEqual(await readEmployeeReport(query, supervisor, employee), await report());
  const own = await readEmployeeReport(query, token(employee), employee);
  assert.ok(own.sessions.every(s => s.emp === employee));
  assert.ok(own.assign.every(a => a.emp === employee));
  console.log('B5 passed live status, access, daily and monthly parity, completed efficiency, B4 corrections and allocations, and ID001 costing and reversal.');
} finally {
  await db.close();
}
