import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {rowAuthorityPreview} from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';

const db = new PGlite();
const read = name => readFileSync(new URL('../supabase/qa/staff-timer/'+name+'.sql',import.meta.url),'utf8');
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema private;
    create table private.qa_timer_assignment_records(id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table private.qa_timer_session_records(like private.qa_timer_assignment_records including all);
    create table private.qa_timer_audit_records(request_id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
    create table public.staff_credentials(user_id text primary key,display_name text,role text,department text,active boolean,must_change boolean,password_hash text,password_salt text);
    create table public.staff_sessions(user_id text,token_hash text primary key,revoked_at timestamptz);
    create table public.workshop_state(id text primary key,data jsonb,revision bigint);
    insert into public.workshop_state values('main','{}',1);
  `);
  for (const phase of ['b1_start_resume','b2_pause_finish','b3_duty','b4_management','b5_reporting','b8_direct_employee_timer']) {
    await db.exec(read(phase));
  }
  await db.exec(readFileSync(new URL('../supabase/ARCHITECTURE_V2_ID001_PRELIMINARY_LINKS.sql',import.meta.url),'utf8'));
  for (const test of ['b1_start_resume_test','b3_duty_test']) {
    await db.exec(read(test));
    console.log('PASS '+test);
  }
  // Embedded PostgreSQL has one backend. Keep both Finish assertions and
  // skip only the wait for a second backend to hold a conflicting lock.
  const pauseFinish = read('b2_pause_finish_test');
  const lockWait = pauseFinish.indexOf('-- Require a second backend');
  const finishB = pauseFinish.indexOf('-- phase: finish_b');
  assert.ok(lockWait>0 && finishB>lockWait);
  await db.exec("set b2.run='37c3232e-58e2-4ce7-bde4-a858d354038a';");
  await db.exec(pauseFinish.slice(0,lockWait)+pauseFinish.slice(finishB));
  console.log('PASS B2 Pause, Resume, Finish, rollback and replay (serial fixture)');
  // Run the original scenarios against the installed function. The original
  // script temporarily replaces that function, which would mask integration errors.
  const duplicate = read('b8_duplicate_recovery_test');
  const replacement = duplicate.indexOf('CREATE OR REPLACE FUNCTION public.zukait_qa_b8_employee_time');
  const assertions = duplicate.indexOf('DO $test$');
  assert.ok(replacement>0 && assertions>replacement);
  await db.exec(duplicate.slice(0,replacement)+duplicate.slice(assertions));
  console.log('PASS B8 duplicate recovery against installed SQL');
  for (const signature of ['public.zukait_qa_b8_employee_time(text,jsonb)','public.zukait_qa_b8_employee_read(text,text)']) {
    for (const role of ['anon','authenticated','service_role']) {
      const result = await db.query("select has_function_privilege($1,$2,'execute') allowed",[role,signature]);
      assert.equal(result.rows[0].allowed,role==='service_role');
    }
  }

  const qa = 'https://omqgkqknbdcnotabffek.supabase.co';
  const employee = {id:'qa-b1-emp-b8-example',role:'Employee'};
  const rpc = async () => {throw new Error('Forbidden route reached the database');};
  const request = {project:qa,user:employee,action:'employee_time_action',rpc};
  assert.equal((await rowAuthorityPreview({...request,project:'https://pjknotnjkufadqavcmii.supabase.co'})).status,403);
  assert.equal((await rowAuthorityPreview({...request,user:{...employee,id:'staff'}})).status,403);
  assert.equal((await rowAuthorityPreview({...request,user:{...employee,role:'Manager'}})).status,403);
  assert.equal((await rowAuthorityPreview({...request,action:'save'})).status,403);
  console.log('PASS B8 project, role, action and RPC permission safeguards');

  const job = 'qa-b1-job-b8-api';
  const assignment = 'qa-b1-assignment-b8-api';
  const sessionHash = 'synthetic-api-session';
  await db.query("insert into staff_credentials values ($1,'API fixture','Employee','Mechanical',true,false,'qa','qa')",[employee.id]);
  await db.query('insert into staff_sessions(user_id,token_hash) values ($1,$2)',[employee.id,sessionHash]);
  await db.query("insert into qa_b1.assignment_records(id,source_revision,record_position,record) values ($1,1,nextval('qa_b1.candidate_session_pos'),$2)",
    [assignment,{id:assignment,emp:employee.id,job,completed:false,cancelled:false}]);
  const call = (action,command={}) => rowAuthorityPreview({project:qa,user:employee,action,command,sessionHash,rpc:async(name,args)=>{
    assert.ok(['zukait_qa_b8_employee_time','zukait_qa_b8_employee_read'].includes(name));
    const {rows} = await db.query('select public.'+name+'($1,$2) data',[args.p_token_hash,args.p_command??args.p_action]);
    return {data:rows[0].data};
  }});
  const start = {action_id:'b8-api-start',event_type:'START',new_session_id:'api-start',job,assignment_id:assignment};
  const saved = await call('employee_time_action',start);
  assert.equal(saved.status,200);
  assert.equal((await call('employee_time_action',start)).body.duplicate,true);
  const loaded = await call('load');
  assert.equal(loaded.status,200);
  assert.deepEqual(loaded.body.data.sessions.map(row=>row.id),[saved.body.session.id]);
  const live = await call('live_status');
  assert.equal(live.body.rows[0].status,'Working');
  console.log('PASS authenticated preview adapter save, replay and scoped readback against installed SQL');
} finally {
  await db.close();
}
