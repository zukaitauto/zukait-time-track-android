// QA-only integration test. query(text, parameters) returns the "result" column.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
const incentiveSource=fs.readFileSync(new URL('../../../app/src/main/assets/v74_updates.js',import.meta.url),'utf8');
const incentiveStart=incentiveSource.indexOf('/* V107 INCENTIVE FINAL AUTHORITY');
const incentiveEnd=incentiveSource.indexOf('/* V108 retired',incentiveStart);
assert.ok(incentiveStart>=0&&incentiveEnd>incentiveStart);
function incentiveRead(data,emp,at){const ctx={state:data,window:{},Date,Math,console};vm.runInNewContext(incentiveSource.slice(incentiveStart,incentiveEnd),ctx);return ctx.window.incentiveFor(emp,at);}

import { allocationToken, employeeTimeToken } from '../../functions/workshop-api/time_management_rules.js';
import { completedRanking } from '../../../app/src/main/assets/workshop_performance.js';
import { manageTime } from './b4_management.mjs';

export async function testB4(query, race, launch) {
  const run=randomUUID(), job='qa-b1-job-'+run, e='qa-b1-emp-'+run, other=e+'b';
  const manager='qa-b4-manager-'+run, supervisor='qa-b4-supervisor-'+run, mech='qa-b4-mech-'+run;
  const tokens=Object.fromEntries([manager,supervisor,mech,e,other].map(id=>[id,randomUUID()]));
  const rid=()=>'tm-'+randomUUID(), reason='Verified workshop record';
  const cmd=(operation,extra={})=>({operation,requestId:rid(),employeeId:e,job,reason,...extra});
  const context=(c,actor=manager)=>query('select qa_b1.management_context($1,$2) as result',[tokens[actor],c]);
  const act=(actor,c)=>manageTime(query,tokens[actor],c);
  const view=()=>context(cmd('ADD_SESSION'));
  const status=()=>query('select status as result from qa_b1.job_completion where job=$1',[job]);
  const base=Date.parse('2026-12-02T08:00:00+04:00'), half=1800000;
  const akey='qa-b1-assignment-'+run+'idle', skey='qa-b1-session-'+run+'idle';
  async function change(op,aid,extra={}) {
    const c=cmd(op,{assignmentId:aid,...extra}), v=await context(c);
    c.expectedSource=allocationToken(v.assign.find(a=>a.id===aid));
    c.expectedSessions=employeeTimeToken(v,c.employeeId);
    return c;
  }
  try {
    const people=[[manager,'Manager','Management'],[supervisor,'Supervisor','Workshop'],[mech,'Mechanical Supervisor','Mechanic'],[e,'Employee','Denter'],[other,'Employee','Painter']];
    await query(`with users_added as (insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
      select x->>0,'B4 fixture',x->>1,x->>2,gen_random_uuid()::text,gen_random_uuid()::text,true,false from jsonb_array_elements($1::jsonb) x returning user_id)
      insert into public.staff_sessions(user_id,token_hash) select user_id,$2::jsonb->>user_id from users_added`,[people,tokens]);
    await query(`insert into qa_b1.management_jobs(id,department,record) values
     ($1,'Bodyshop',jsonb_build_object('no',$1::text,'registrationKey','QA123','status','Open')),
     ($1||'-mc','Mechanical',jsonb_build_object('no',$1||'-mc'))`,[job]);
    const alloc=cmd('ALLOCATE',{minutes:60});
    const first=await act(supervisor,alloc), aid=first.changes.assign[0].after.id;
    assert.deepEqual(await act(supervisor,alloc),first);
    const employeeReport=await query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[e],e]);
    assert.ok(employeeReport.assign.some(x=>x.id===aid&&x.emp===e&&!x.cancelled));
    assert.ok(employeeReport.jobs.some(x=>x.no===job));
    const otherReport=await query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[other],other]);
    assert.ok(!otherReport.assign.some(x=>x.id===aid));
    await assert.rejects(query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[other],e]),/report_permission_denied/);
    console.log('PASS management allocation visible in employee reporting authority; foreign employee denied');
    await assert.rejects(act(supervisor,{...alloc,minutes:90}),/time_request_reused/);
    await assert.rejects(act(supervisor,{...alloc,requestId:rid()}),/duplicate_assignment/);
    for(const who of [mech,e]) await assert.rejects(act(who,cmd('ALLOCATE',{minutes:1})),/time_permission_denied/);
    await assert.rejects(act(supervisor,cmd('ALLOCATE',{job:job+'-mc',minutes:5})),/department_scope/);
    await assert.rejects(act(supervisor,cmd('ADD_SESSION')), /time_permission_denied/);
    const inc=await act(supervisor,await change('ADD',aid,{minutes:30}));
    assert.equal(inc.changes.assign[0].after.suggested,90);
    const dec=await act(supervisor,await change('REDUCE',aid,{minutes:30}));
    assert.equal(dec.changes.assign[0].after.suggested,60);
    const moved=await act(supervisor,await change('REALLOCATE',aid,{targetEmployeeId:other}));
    assert.equal(moved.changes.assign[0].after.cancelled,true);
    const dest=moved.changes.assign.find(x=>!x.before).after;
    assert.equal(dest.emp,other);assert.equal(dest.transferredFrom,aid);
    await act(supervisor,await change('CANCEL_UNSTARTED',dest.id,{employeeId:other}));
    const next=await act(supervisor,cmd('ALLOCATE',{minutes:60})), work=next.changes.assign[0].after.id;
    const request=await change('ADD_SESSION',work,{start:base,end:base+2*half,workStatus:'PAUSED'});
    const added=await act(manager,request), period=added.changes.sessions[0].after;
    assert.deepEqual(await act(manager,request),added);
    const incentiveBefore=incentiveRead(await query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[manager],e]),e,base+4*half);
    assert.equal(incentiveBefore.achieved,60);
    await assert.rejects(act(manager,await change('ADD_SESSION',work,{start:base+half,end:base+2*half,workStatus:'PAUSED'})),/overlap/);
    await assert.rejects(act(supervisor,await change('REALLOCATE',work,{targetEmployeeId:other})),/already_started/);
    const corrected=await act(manager,await change('CORRECT_SESSION',work,{sessionId:period.id,start:base,end:base+half,workStatus:'FINISHED'}));
    assert.deepEqual(corrected.changes.sessions[0].before,period);
    assert.equal(corrected.changes.sessions[0].after.end,base+half);assert.equal(await status(),'Completed');
    const v=await view();
    assert.equal(completedRanking(v,'2026-12',base+4*half)[0].efficiency,200);
    const report=await query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[manager],e]);
    const ranking=completedRanking(report,'2026-12',base+4*half);
    assert.equal(ranking[0].efficiency,200);
    assert.equal(ranking[0].suggested,60);
    assert.equal(ranking[0].actual,30);
    const incentiveAfter=incentiveRead(report,e,base+4*half);
    assert.equal(incentiveAfter.achieved,30);
    assert.equal(incentiveAfter.target,incentiveBefore.target);
    assert.equal(incentiveAfter.repeat,0);
    assert.equal(incentiveAfter.incentive,Math.max(0,incentiveAfter.achieved-incentiveAfter.target-incentiveAfter.repeat));
    console.log('PASS actual incentive authority reads corrected QA time, target unchanged, achieved reduced by 30 minutes');
    const jobReport=await query("select qa_b1.reporting_snapshot($1,'job',$2) as result",[tokens[manager],job]);
    assert.equal(jobReport.progress.completed,1);
    assert.equal(jobReport.completion.status,'Completed');
    console.log('PASS manager reporting readback and existing completed-work efficiency calculation');
    await act(manager,await change('REOPEN',work));assert.equal(await status(),'Open');
    await query(`insert into qa_b1.assignment_records(id,record,source_revision,record_position) values
     ($1,jsonb_build_object('id',$1::text,'job','ID001','emp',$2::text,'completed',true,'idealRegistrationKey','QA123'),1,nextval('qa_b1.management_assignment_pos'))`,[akey,e]);
    await query(`insert into qa_b1.session_records(id,record,source_revision,record_position) values
     ($1,jsonb_build_object('id',$1::text,'assignmentId',$2::text,'job','ID001','emp',$3::text,'start',$4::bigint,'end',$5::bigint,'finished',true),1,nextval('qa_b1.candidate_session_pos'))`,[skey,akey,e,base+half,base+2*half]);
    const idle=(await view()).sessions.find(s=>s.id===skey);
    const link=cmd('LINK_ID001',{assignmentId:akey,sessionId:skey,expectedSession:idle});
    const linked=await act(supervisor,link);assert.deepEqual(await act(supervisor,link),linked);
    const linkedRow=linked.changes.sessions[0].after;
    assert.equal(linkedRow.preliminaryLinkedJob,job);assert.equal(linkedRow.end,idle.end);
    const reverse=cmd('REVERSE_ID001',{assignmentId:akey,sessionId:skey,expectedSession:linkedRow});
    await assert.rejects(act(supervisor,reverse),/time_permission_denied/);
    const reversal=await act(manager,reverse);assert.deepEqual(reversal.changes.sessions[0].before,linkedRow);
    assert.equal(reversal.changes.sessions[0].after.preliminaryReversalEventId,reverse.requestId);
    assert.equal(reversal.changes.sessions[0].after.job,'ID001');
    const idleReport=await query("select qa_b1.reporting_snapshot($1,'employee',$2) as result",[tokens[manager],e]);
    const idleIncentive=incentiveRead(idleReport,e,base+4*half);
    assert.equal(idleIncentive.achieved,60,'ID001 duty time included exactly once after transfer reversal');
    assert.equal(idleIncentive.target,incentiveAfter.target);
    console.log('PASS actual incentive authority includes ID001 exactly once after management transfer reversal');
    const before=await view(), failure=await change('ADD_SESSION',work,{start:base+3*half,end:base+4*half,workStatus:'FINISHED'});
    const constraint='b4_test_'+run.replaceAll('-','');
    // Generate only a transient QA check bound to this one synthetic request.
    await query(`alter table qa_b1.audit_records add constraint ${constraint} check(request_id<>'${failure.requestId}')`,[]);
    try { await assert.rejects(act(manager,failure),/check constraint/); }
    finally { await query('alter table qa_b1.audit_records drop constraint '+constraint,[]); }
    assert.deepEqual(await view(),before);assert.equal(await status(),'Open');
    const aid2=(await act(supervisor,cmd('ALLOCATE',{employeeId:other,minutes:30}))).changes.assign[0].after.id;
    // Pause or Finish on one employee must invalidate that employee's pending
    // correction/allocation while another assignment on this JC remains open.
    for (const [who,op,employee,assignment] of [[manager,'ADD_SESSION',e,work],[supervisor,'CANCEL_UNSTARTED',other,aid2]]) {
      const c=await change(op,assignment,{employeeId:employee,start:base+3*half,end:base+4*half,workStatus:'PAUSED'});
      await race({query,manageTime,token:tokens[who],command:c,employeeToken:tokens[employee],employee,assignment,job,run});
    }
    assert.equal(await status(),'Open');
    // Scope duty-end conflict to a new isolated employee and session, not the global worker.
    const dutyEmp=e+'-duty', dutyAid='qa-b1-assignment-'+run+'-duty', dutySid='qa-b1-session-'+run+'-duty';
    const dutyToken=randomUUID(), dutyRequest='qa-b1-request-'+run+'-duty-manual';
    // Allocate through the same management path rather than competing assignment sequences.
    await query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'Duty fixture','Employee','Denter',gen_random_uuid()::text,gen_random_uuid()::text,true,false)",[dutyEmp]);
    tokens[dutyEmp]=dutyToken;
    try{
      await query("insert into public.staff_sessions(user_id,token_hash) values($1,$2)",[dutyEmp,dutyToken]);
      await query("insert into qa_b1.assignment_records(id,record,source_revision,record_position) values($1,jsonb_build_object('id',$1::text,'emp',$2::text,'job',$3::text,'completed',false),1,nextval('qa_b1.management_assignment_pos'))",[dutyAid,dutyEmp,job]);
      await query("insert into qa_b1.session_records(id,record,source_revision,record_position) values($1,jsonb_build_object('id',$1::text,'emp',$2::text,'job',$3::text,'assignmentId',$4::text,'start',$5::bigint,'end',null),1,nextval('qa_b1.candidate_session_pos'))",[dutySid,dutyEmp,job,dutyAid,base+4.5*3600000]);
      const originalSession=await query("select record as result from qa_b1.session_records where id=$1",[dutySid]);
      const originalAssignment=await query("select record as result from qa_b1.assignment_records where id=$1",[dutyAid]);
      const cutoff=base+5*3600000;
      for(const id of [dutyEmp,dutySid]) assert.match(id,/^qa-b1-[a-zA-Z0-9-]+$/);
      const lock="hashtextextended('qa_b1_employee:"+dutyEmp+"',0)";
      const finishDuty=await launch(`DO $race$
      DECLARE deadline timestamptz:=clock_timestamp()+interval '35 seconds';
      BEGIN
        IF NOT qa_b1.close_due('${dutyEmp}','${dutySid}',${cutoff},'[]'::jsonb) THEN RAISE EXCEPTION 'duty fixture not closed'; END IF;
        LOOP
          EXIT WHEN EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objsubid=1
            AND classid::bigint=((${lock}>>32)&4294967295) AND objid::bigint=(${lock}&4294967295)
            AND pg_backend_pid()=ANY(pg_blocking_pids(pid)));
          IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'manual Pause did not contend'; END IF;
          PERFORM pg_sleep(.05);
        END LOOP;
      END $race$;`);
      try {
        let held=false;
        for(let i=0;i<50;i++){
          held=await query(`select exists(select from pg_locks where granted and locktype='advisory' and objsubid=1 and classid::bigint=((${lock}>>32)&4294967295) and objid::bigint=(${lock}&4294967295)) as result`,[]);
          if(held)break;
          await new Promise(resolve=>setTimeout(resolve,200));
        }
        assert.ok(held,'duty worker did not acquire employee lock');
        await assert.rejects(query("select qa_b1.stop_period($1,$2,$3,$4,$5,'PAUSE',$6,$7,'manual',0,'QA') as result",[dutyToken,job,dutyAid,dutySid,dutyRequest,originalSession,originalAssignment]),/stale_records/);
      } finally { await finishDuty(); }
      assert.equal(await query("select qa_b1.close_due($1,$2,$3,'[]'::jsonb) as result",[dutyEmp,dutySid,cutoff]),false);
      const closed=await query("select record as result from qa_b1.session_records where id=$1",[dutySid]);
      assert.equal(closed.end,cutoff);assert.equal(closed.paused,true);
      assert.equal(await query("select count(*)::int as result from qa_b1.audit_records where request_id=$1",['duty-end:'+dutySid]),1);
      assert.equal(await query("select count(*)::int as result from qa_b1.audit_records where request_id=$1",[dutyRequest]),0);
      console.log('PASS simultaneous isolated duty-end/manual Pause lock contention, exact cutoff and duplicate tick protection');
    }finally{
      await query("update public.staff_sessions set revoked_at=now() where user_id=$1",[dutyEmp]);
      await query("delete from qa_b1.session_records where id=$1 and record->>'emp'=$2",[dutySid,dutyEmp]);
      await query("delete from qa_b1.assignment_records where id=$1 and record->>'emp'=$2",[dutyAid,dutyEmp]);
    }
    return 'B4 permissions, allocation, correction, accounting inputs, transfer, replay, rollback and both timer races passed';
  } finally {
    await query('delete from qa_b1.audit_records where record->>\'job\'=$1',[job]);
    await query('delete from qa_b1.session_records where record->>\'emp\' in ($1,$2)',[e,other]);
    await query('delete from qa_b1.assignment_records where record->>\'emp\' in ($1,$2)',[e,other]);
    await query('delete from qa_b1.job_completion where job=$1',[job]);
    await query("delete from qa_b1.management_jobs where id in ($1,$1||'-mc')",[job]);
    await query('delete from public.staff_sessions where user_id in (select jsonb_array_elements_text($1::jsonb))',[Object.keys(tokens)]);
    await query('delete from public.staff_credentials where user_id in (select jsonb_array_elements_text($1::jsonb))',[Object.keys(tokens)]);
  }
}

// launch starts the SQL in an independent QA backend and returns a completion
// function. Only generated synthetic identifiers are interpolated into worker SQL.
export function timerRace(launch) {
  return async ({query,token,command,employee,assignment,job}) => {
    for (const value of [employee,assignment,job]) assert.match(value,/^qa-b1-[a-zA-Z0-9-]+$/);
    const id=randomUUID(), lock="hashtextextended('qa_b1_employee:" +employee+"',0)";
    const sql=`DO $race$
    DECLARE a jsonb; holds jsonb; started jsonb; deadline timestamptz:=clock_timestamp()+interval '35 seconds';
    BEGIN
     SELECT record INTO STRICT a FROM qa_b1.assignment_records WHERE id='${assignment}';
     SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM qa_b1.assignment_records
      WHERE record->>'emp'='${employee}' AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
     started:=qa_b1.start_period((SELECT token_hash FROM public.staff_sessions WHERE user_id='${employee}'),
       '${job}','${assignment}','qa-b1-session-${id}','qa-b1-request-${id}',a,'[]',holds,0,'race');
     IF started->>'type'<>'START' THEN RAISE EXCEPTION 'employee did not start'; END IF;
     LOOP
      EXIT WHEN EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objsubid=1
       AND classid::bigint=((${lock}>>32)&4294967295) AND objid::bigint=(${lock}&4294967295)
       AND pg_backend_pid()=ANY(pg_blocking_pids(pid)));
      IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'no concurrent writer'; END IF;
      PERFORM pg_sleep(.05);
     END LOOP;
    END $race$;`;
    let finished;
    const intercept=async (statement,parameters)=>{
      if(statement.includes('management_commit')) {
        finished=await launch(sql);
        for(let i=0;i<50;i++) {
          if(await query(`select exists(select from pg_locks where granted and locktype='advisory' and objsubid=1
           and classid::bigint=((${lock}>>32)&4294967295) and objid::bigint=(${lock}&4294967295)) as result`,[])) break;
          await new Promise(resolve=>setTimeout(resolve,200));
        }
      }
      return query(statement,parameters);
    };
    try { await assert.rejects(manageTime(intercept,token,command),/management_rows_changed/); }
    finally { if(finished) await finished(); }
    assert.equal(await query("select count(*)::int as result from qa_b1.audit_records where request_id=$1",['qa-b1-request-'+id]),1);
    assert.equal(await query("select count(*)::int as result from qa_b1.audit_records where request_id=$1",[command.requestId]),0);
  };
}

// Run with a QA owner connection in QA_DATABASE_URL.
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const {Pool}=await import('pg');
  const connectionString=process.env.QA_DATABASE_URL;
  if (!connectionString) throw new Error('QA_DATABASE_URL required');
  const pool=new Pool({connectionString});
  const query=async (sql,args=[])=>{
    const params=args.map(v=>v !== null && typeof v==='object' ? JSON.stringify(v) : v);
    const result=await pool.query(sql,params);
    return result.rows[0]?.result ?? null;
  };
  const launch=async sql=>{
    const running=pool.query(sql).then(()=>null,error=>error);
    return async ()=>{const error=await running;if(error)throw error;};
  };
  try { console.log(await testB4(query,timerRace(launch),launch)); }
  finally { await pool.end(); }
}
