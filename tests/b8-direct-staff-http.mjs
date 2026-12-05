import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
const api='https://omqgkqknbdcnotabffek.supabase.co/functions/v1/workshop-api-b8-preview';
const key=process.env.ZUKAIT_B8_TEST_KEY;
const id=process.env.ZUKAIT_B8_TEST_JOB_REQUEST;
const tokens=Object.fromEntries(['manager','supervisor','employee','painting'].map(
  role=>[role,process.env['ZUKAIT_B8_TEST_'+role.toUpperCase()]]));
assert.ok(key && id && Object.values(tokens).every(Boolean),'dedicated QA fixtures required');
const jobId='qa-b1-job-'+id, employeeId='qa-b1-emp-b8-staff-http';
const scope={jobId,department:'Bodyshop',expectedNumber:'B8STAFFHTTP'};

async function call(role,action,command={},expected=200){
  const {stdout}=await run('curl',['--silent','--show-error','--max-time','20',
    '--header','apikey: '+key,'--header','content-type: application/json',
    '--header','x-zukait-session: '+tokens[role],'--data',JSON.stringify({...command,action}),
    '--write-out','\n%{http_code}',api]);
  const split=stdout.lastIndexOf('\n');
  const body=JSON.parse(stdout.slice(0,split)), status=Number(stdout.slice(split+1));
  assert.equal(status,expected,action+': '+String(body.code??'ok'));
  return body;
}
const create={operation:'CREATE',requestId:id,department:scope.department,number:scope.expectedNumber,
  jobType:'CASH',received:true,reason:'QA direct integration',
  details:{make:'Fixture',model:'Workshop',reg:'QA-01',customer:'Fixture',mobile:'1000'}};
const saved=await call('manager','b8_job_card_save',create);
assert.equal(saved.jobId,jobId);
assert.deepEqual(await call('manager','b8_job_card_save',create),saved);
const allocation=await call('supervisor','time_management',{operation:'ALLOCATE',job:jobId,
  employeeId,requestId:'tm-'+randomUUID(),minutes:60,reason:'QA allocation'});
const assignment=allocation.audit.changes.assign[0].after.id;
const started=await call('employee','employee_time_action',{
  job:jobId,assignment_id:assignment,event_type:'START',action_id:randomUUID(),new_session_id:randomUUID()});
const stopped=await call('employee','employee_time_action',{
  job:jobId,assignment_id:assignment,event_type:'FINISH',action_id:randomUUID(),session_id:started.session.id});
assert.equal(stopped.assignment.completed,true);
const qc={...scope,operation:'PAINTING_QC',expectedQcRevision:0,result:'PASS',reason:'QA inspection',requestId:randomUUID()};
await call('manager','b8_qc_save',qc,403);
const accepted=await call('painting','b8_qc_save',qc);
assert.equal(accepted.status.stage,'FINAL_QC');
assert.deepEqual(await call('painting','b8_qc_save',qc),accepted);
const report=await call('manager','b8_job_report',{jobId});
assert.equal(report.jobs[0].status,'Completed');
assert.equal(report.progress.completed,1);
assert.equal(report.sessions[0].finished,true);
const personal=await call('manager','b8_employee_report',{employeeId});
assert.equal(personal.sessions[0].id,started.session.id);
console.log('Hosted B8 staff preview passed Job Card create/replay, Supervisor allocation, Employee Start/Finish, Painting QC roles/replay and both row reports.');
