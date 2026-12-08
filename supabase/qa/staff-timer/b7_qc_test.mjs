import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import { saveJobCard } from './b6_job_cards.mjs';
import { readJobProgress } from './b5_reporting.mjs';
import { readQcCard, saveQc } from './b7_qc.mjs';
import { qcTransition } from '../../functions/workshop-api/qc_delivery_rules.js';

const sql = name => readFileSync(new URL(name + '.sql', import.meta.url), 'utf8');
const db = new PGlite();
const query = async (q,args=[]) => (await db.query(q,args)).rows[0]?.result;
const create = (department,number) => saveJobCard(query,'manager',{
  requestId:randomUUID(), operation:'CREATE', department, number, jobType:'CASH',
  received:true, details:{make:'QA',model:'Car',reg:'A100',customer:'Fixture',mobile:'1000'},
  reason:'QA synthetic card'
});
const command = (card,operation,expectedQcRevision=0,fields={}) => ({
  requestId:randomUUID(),jobId:card.jobId,expectedNumber:card.number,department:card.job.department,
  operation,expectedQcRevision,...fields
});
const save = (actor,cmd) => saveQc(query,actor,cmd);
const start = Date.parse('2026-12-02T08:00:00+04:00'), hour = 3600000;

async function insertWork(card, suffix, employee, extra={}) {
  const assignment = {id:'qa-b1-assignment-b7-'+suffix,job:card.jobId,emp:employee,
    completed:true,completedAt:start+hour,suggested:60,...extra};
  const period = {id:'qa-b1-session-b7-'+suffix,job:card.jobId,emp:employee,
    assignmentId:assignment.id,start,end:start+hour,finished:true};
  await db.query('insert into qa_b1.assignment_records(id,record,source_revision,record_position) values($1,$2,1,1)',[assignment.id,assignment]);
  await db.query('insert into qa_b1.session_records(id,record,source_revision,record_position) values($1,$2,1,1)',[period.id,period]);
  return {assignment,period};
}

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
      ('qa-b4-b7-manager','Manager','Manager','Management',true,false),
      ('qa-b6-sup001','Final QC','Supervisor','Bodyshop',true,false),
      ('qa-b6-sup002','Painting QC','Supervisor','Bodyshop',true,false),
      ('qa-b1-emp-b7-mech','Mechanic','Employee','Mechanic',true,false),
      ('qa-b4-b6-supervisor','Supervisor','Supervisor','Bodyshop',true,false),
      ('qa-b6-reception','Reception','Receptionist','Reception',true,false),
      ('qa-b6-sup003','Mechanical Supervisor','Mechanical Supervisor','Mechanical',true,false),
      ('qa-b1-emp-b6','Employee','Employee','Denter',true,false);
    insert into public.staff_sessions values
      ('qa-b4-b7-manager','manager',null),('qa-b6-sup001','final',null),('qa-b6-sup002','paint',null),
      ('qa-b1-emp-b7-mech','technician',null),('qa-b4-b6-supervisor','supervisor',null),
      ('qa-b6-reception','reception',null),('qa-b6-sup003','mechanical',null),('qa-b1-emp-b6','employee',null);
  `);
  for (const file of ['b1_start_resume','b2_pause_finish','b3_duty','b4_management','b5_reporting','b6_job_cards','b7_qc']) {
    await db.exec(sql(file));
  }
  const body = await create('Bodyshop','B7-1');
  const paint = (revision,result,reason='') => command(body,'PAINTING_QC',revision,{result,reason});
  const final = (revision,result,reason='') => command(body,'FINAL_QC',revision,{result,reason});
  await assert.rejects(save('paint',paint(0,'PASS')), /work_not_finished/);
  const {assignment,period} = await insertWork(body,'body','qa-b1-emp-b6');
  await db.query("insert into qa_b1.job_completion values($1,'Completed',$2)",[body.jobId,assignment.completedAt]);
  const preserved = {parts:[{id:'part',total:30}],consumables:[{id:'paint',total:20}],costing:{labour:2.5},
    approvalReference:'QA-approved',previousAudit:[{id:'prior'}]};
  await db.query('update qa_b1.management_jobs set record=record||$2 where id=$1',[body.jobId,preserved]);
  await assert.rejects(save('manager',paint(0,'PASS')), /qc_permission_denied/);
  await assert.rejects(save('final',paint(0,'PASS')), /qc_permission_denied/);
  await assert.rejects(save('employee',paint(0,'PASS')), /job_save_forbidden/);
  await assert.rejects(save('final',final(0,'PASS')), /painting_qc_required/);
  await assert.rejects(save('final',command(body,'DELIVER')), /both_qc_required/);
  await assert.rejects(save('paint',paint(0,'FAIL')), /qc_failure_reason_required/);

  const fail = paint(0,'FAIL','Paint finish requires correction');
  const failed = await save('paint',fail);
  assert.equal(failed.status.stage,'PAINTING_QC');
  assert.deepEqual(await save('paint',fail),failed);
  await assert.rejects(save('paint',{...fail,result:'PASS'}), /qc_request_reused/);
  const expected = qcTransition({jobs:[{...body.job,...preserved,status:'Completed',completedAt:assignment.completedAt}],
    assign:[assignment],sessions:[period]}, {id:'SUP002',role:'Supervisor',name:'Painting QC'},
    {...fail,jobCard:body.jobId},failed.job.qcWorkflow.painting.at);
  assert.deepEqual(failed.job,expected.job);
  await assert.rejects(save('paint',paint(0,'PASS')), /qc_conflict/);
  assert.equal((await save('paint',paint(1,'PASS'))).status.stage,'FINAL_QC');
  assert.equal((await save('final',final(2,'FAIL','Check fit and finish'))).status.stage,'FINAL_QC');
  await assert.rejects(save('final',command(body,'DELIVER',3)), /both_qc_required/);
  const ready = await save('final',final(3,'PASS'));
  assert.equal(ready.status.deliveryReady,true);
  const delivered = await save('final',command(body,'DELIVER',4));
  assert.equal(delivered.status.stage,'DELIVERED');
  const deliveredReport = await readJobProgress(query,'manager',body.jobId);
  assert.equal(deliveredReport.jobs[0].status,'Delivered');
  for (const [field,value] of Object.entries(preserved)) assert.deepEqual(deliveredReport.jobs[0][field],value);
  assert.deepEqual(deliveredReport.sessions,[period]);

  const repeat = command(body,'REOPEN_REPEAT',5,{employeeId:assignment.emp,mistakeEmployeeId:assignment.emp,
    minutes:45,reason:'Repeat due to paint defect'});
  await assert.rejects(save('paint',repeat), /manager_required/);
  await db.exec('alter table qa_b1.qc_receipts add constraint b7_test_failure check (false) not valid');
  await assert.rejects(save('manager',repeat), /b7_test_failure/);
  assert.equal((await readJobProgress(query,'manager',body.jobId)).progress.allocated,1);
  await db.exec('alter table qa_b1.qc_receipts drop constraint b7_test_failure');
  const reopened = await save('manager',repeat);
  assert.deepEqual(await save('manager',repeat),reopened);
  assert.equal(reopened.status.stage,'WORK_PENDING');
  const report = await readJobProgress(query,'manager',body.jobId);
  assert.equal(report.jobs[0].status,'Open');
  const retryAssignment = report.assign.find(a=>a.id===reopened.assignmentId);
  assert.ok(retryAssignment?.rework);
  assert.equal(retryAssignment.mistakeEmp,assignment.emp);
  assert.equal(retryAssignment.repeatCycleNo,1);
  assert.deepEqual(report.sessions,[period]);
  await assert.rejects(save('final',command(body,'DELIVER',6)), /work_not_finished/);

  // A normal repeat session charges the same five-hour first-cycle deduction.
  await db.query('insert into qa_b1.session_records(id,record,source_revision,record_position) values($1,$2,1,2)',[
    'qa-b1-session-b7-repeat',{...period,id:'qa-b1-session-b7-repeat',assignmentId:retryAssignment.id,
      start:start+hour,end:start+1.5*hour,rework:true}]);
  const employeeData = await query("select qa_b1.reporting_snapshot('manager','employee',$1) result",[assignment.emp]);
  const js = readFileSync(new URL('../../../app/src/main/assets/v74_updates.js',import.meta.url),'utf8');
  const incentive = {window:{},state:employeeData,Date:class extends Date {static now(){return start+3*hour;}}};
  vm.runInNewContext(js.slice(js.indexOf('/* V107 INCENTIVE'),js.indexOf('/* V108 retired')),incentive);
  assert.equal(incentive.window.incentiveFor(assignment.emp,start+2*hour).repeat,300);

  const mechanical = await create('Mechanical','MJC-B7');
  const checklistId='b7-checklist',taskId='b7-task';
  const mechanicalWork=await insertWork(mechanical,'mechanical','qa-b1-emp-b7-mech',{
    mechanicalChecklistId:checklistId,mechanicalTaskId:taskId});
  await db.query('insert into qa_b1.qc_mechanical_context values($1,$2)',[mechanical.jobId,{
    checklists:[{id:checklistId,manualJobCard:{number:mechanical.jobId}}],
    tasks:[{id:taskId,checklistId,title:'Mechanical verification'}],
    links:[{taskId,assignmentId:mechanicalWork.assignment.id,employeeId:mechanicalWork.assignment.emp}]
  }]);
  const mechanicalCommand = (op,rev,fields={}) => command(mechanical,op,rev,{deviceId:'qa',...fields});
  const view = await readQcCard(query,'mechanical',mechanicalCommand('MECHANICAL_QC',0));
  const token = {expectedWorkToken:view.status.workToken};
  await assert.rejects(save('mechanical',mechanicalCommand('MECHANICAL_DELIVER',0,token)), /mechanical_delivery_not_ready/);
  const mcFail = await save('mechanical',mechanicalCommand('MECHANICAL_QC',0,{...token,result:'FAIL',reason:'Road test failed'}));
  assert.equal(mcFail.status.deliveryReady,false);
  await assert.rejects(save('mechanical',mechanicalCommand('MECHANICAL_DELIVER',1,token)), /mechanical_delivery_not_ready/);
  const mcPassCommand = mechanicalCommand('MECHANICAL_QC',1,{...token,result:'PASS',reason:''});
  const mcPass = await save('mechanical',mcPassCommand);
  assert.equal(mcPass.status.deliveryReady,true);
  const mcDelivered = await save('mechanical',mechanicalCommand('MECHANICAL_DELIVER',2,token));
  assert.equal(mcDelivered.status.delivered,true);
  assert.equal(mcDelivered.job.status,'Delivered');
  assert.deepEqual(await save('mechanical',mcPassCommand),{
    ok:true,duplicate:true,requestId:mcPassCommand.requestId,requiresReadinessRefresh:true});

  const racing = await create('Bodyshop','B7-RACE');
  const activeAssignment = {id:'qa-b1-assignment-b7-race',job:racing.jobId,emp:assignment.emp,completed:false,suggested:60};
  const activePeriod = {id:'qa-b1-session-b7-race',job:racing.jobId,emp:assignment.emp,
    assignmentId:activeAssignment.id,start:Date.now()-1000,end:null};
  await db.query('insert into qa_b1.assignment_records(id,record,source_revision,record_position) values($1,$2,1,1)',
    [activeAssignment.id,activeAssignment]);
  await db.query('insert into qa_b1.session_records(id,record,source_revision,record_position) values($1,$2,1,1)',
    [activePeriod.id,activePeriod]);
  const amount = command(racing,'CASH_AMOUNT_UPDATE',0,{amount:25});
  const raceTimer = async (q,args) => {
    if (q.includes('qc_commit')) await query('select qa_b1.stop_period($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10) result',
      ['employee',racing.jobId,activeAssignment.id,activePeriod.id,'qa-b1-request-b7-race','FINISH',activePeriod,activeAssignment,'','qa']);
    return query(q,args);
  };
  await assert.rejects(saveQc(raceTimer,'paint',amount),/qc_conflict/);
  const firstQc = command(racing,'PAINTING_QC',0,{result:'PASS',reason:''});
  const raceJobEdit = async (q,args) => {
    if(q.includes('qc_commit')) await saveJobCard(query,'manager',{
      requestId:randomUUID(),operation:'EDIT',department:'Bodyshop',expectedNumber:racing.number,
      jobId:racing.jobId,reason:'Concurrent notes edit',
      edit:{operation:'EDIT',expectedEditRevision:0,patch:{notes:'Keep this edit'}}
    });
    return query(q,args);
  };
  await assert.rejects(saveQc(raceJobEdit,'paint',firstQc),/qc_conflict/);
  const afterRace = await save('paint',firstQc);
  assert.equal(afterRace.job.notes,'Keep this edit');
  assert.equal(afterRace.status.stage,'FINAL_QC');
  assert.equal((await readJobProgress(query,'manager',racing.jobId)).sessions[0].finished,true);
  await assert.rejects(save('paint',command(racing,'PAINTING_QC',0,{result:'FAIL',reason:'Stale'})),/qc_conflict/);

  console.log('B7 passed Painting and Final QC, Mechanical approval and delivery, role and readiness guards, repeat incentive, stale/replay checks, atomic rollback and B5 reporting.');
} finally {
  await db.close();
}
