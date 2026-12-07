-- Owner-only QA regression. The clock override, identities, transfers and every
-- test row are rolled back together. Other connections retain the real clock.
BEGIN;
CREATE OR REPLACE FUNCTION qa_b1.clock_ms() RETURNS bigint LANGUAGE sql VOLATILE
 SET search_path=pg_catalog AS $$ SELECT current_setting('b3.test_ms')::bigint $$;
CREATE FUNCTION pg_temp.ms(t text) RETURNS bigint LANGUAGE sql AS
 $$ SELECT (extract(epoch FROM t::timestamp AT TIME ZONE 'Asia/Muscat')*1000)::bigint $$;
CREATE FUNCTION pg_temp.at_time(t text) RETURNS void LANGUAGE sql AS
 $$ SELECT set_config('b3.test_ms',pg_temp.ms(t)::text,true) $$;
CREATE FUNCTION pg_temp.check_it(ok boolean,description text) RETURNS void LANGUAGE plpgsql AS
 $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',description; END IF; END $$;
CREATE FUNCTION pg_temp.begin_work(aid text,sid text,rid text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT qa_b1.start_period(current_setting('b3.token'),a.record->>'job',a.id,sid,rid,a.record,
  (SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.session_records WHERE record->>'emp'=a.record->>'emp' AND record->>'end' IS NULL),
  (SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.assignment_records WHERE record->>'emp'=a.record->>'emp' AND record->>'job'='ID001'),
  123,'B3 device') FROM qa_b1.assignment_records a WHERE a.id=aid
$$;
CREATE FUNCTION pg_temp.stop_work(sid text,action text,rid text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT qa_b1.stop_period(current_setting('b3.token'),a.record->>'job',a.id,s.id,rid,action,s.record,a.record,
  'parts',123,'B3 device') FROM qa_b1.session_records s JOIN qa_b1.assignment_records a ON a.id=s.record->>'assignmentId' WHERE s.id=sid
$$;
DO $$
DECLARE
 u text:=gen_random_uuid()::text; emp text:='qa-b1-emp-'||u; tok text:=gen_random_uuid()::text;
 aid text:='qa-b1-assignment-'||u; sid text:='qa-b1-session-'||u; rid text:='qa-b1-request-'||u;
 job text:='qa-b1-job-'||u; k text; x text; t bigint; r jsonb; before_row jsonb; duty_end bigint;
BEGIN
 PERFORM set_config('b3.token',tok,true);
 INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
 VALUES(emp,'B3 fixture','Employee','Mechanical',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
 INSERT INTO public.staff_sessions(user_id,token_hash) VALUES(emp,tok);
 FOREACH k IN ARRAY ARRAY['idle1','idle2','idle3','work'] LOOP
  INSERT INTO qa_b1.assignment_records(id,source_revision,record_position,record) VALUES
   (aid||k,1,nextval('qa_b1.candidate_session_pos'),jsonb_build_object('id',aid||k,'emp',emp,
    'job',CASE WHEN k='work' THEN job ELSE 'ID001' END,'idealRegistrationKey','QA123','idealReason','waiting'));
 END LOOP;
 FOREACH x IN ARRAY ARRAY['2026-12-02 07:59','2026-12-02 13:00','2026-12-02 14:59','2026-12-02 19:00','2026-12-04 10:00'] LOOP
  PERFORM pg_temp.at_time(x);
  BEGIN PERFORM pg_temp.begin_work(aid||'idle1',sid||'1',rid||'1'); RAISE EXCEPTION 'off-duty ID001 accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'id001_outside_duty' THEN RAISE; END IF; END;
 END LOOP;
 PERFORM pg_temp.check_it(NOT qa_b1.in_duty(pg_temp.ms('2026-12-02 10:00'),'[{"dateKey":"2026-12-02"}]'),'holiday ignored');
 PERFORM pg_temp.at_time('2026-12-02 08:00');
 r:=pg_temp.begin_work(aid||'idle1',sid||'1',rid||'1');
 PERFORM pg_temp.check_it(r=pg_temp.begin_work(aid||'idle1',sid||'1',rid||'1'),'Start replay');
 PERFORM pg_temp.at_time('2026-12-02 08:30');
 r:=pg_temp.stop_work(sid||'1','STOP_ID001',rid||'stop');
 PERFORM pg_temp.check_it(r->>'type'='STOP_ID001' AND r=pg_temp.stop_work(sid||'1','STOP_ID001',rid||'stop'),'Stop replay');
 BEGIN PERFORM pg_temp.stop_work(sid||'1','FINISH',rid||'stop'); RAISE EXCEPTION 'conflicting receipt accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
 SELECT record INTO STRICT before_row FROM qa_b1.session_records WHERE id=sid||'1';
 PERFORM pg_temp.check_it(before_row->>'finished'='true' AND (before_row->>'end')::bigint-(before_row->>'start')::bigint=1800000,'ID001 duration');
 -- Use the installed legacy transfer/reversal authority with a closed B3 period.
 PERFORM public.zukait_v2_apply_preliminary_link_event(rid||'link',sid||'1','ID001_PRELIMINARY_LINKED','qa-supervisor',jsonb_build_object('jobCard',job));
 PERFORM pg_temp.check_it((SELECT job_card=upper(job) AND reversed_at IS NULL FROM public.workshop_v2_preliminary_links WHERE session_id=sid||'1'),'transfer failed');
 PERFORM public.zukait_v2_apply_preliminary_link_event(rid||'reverse',sid||'1','ID001_PRELIMINARY_REVERSED','qa-manager','{"reason":"QA verification"}');
 PERFORM pg_temp.check_it((SELECT reversal_reason='QA verification' AND linked_event_id=rid||'link' AND reversed_event_id=rid||'reverse'
  FROM public.workshop_v2_preliminary_links WHERE session_id=sid||'1') AND before_row=(SELECT record FROM qa_b1.session_records WHERE id=sid||'1'),'transfer history');

 PERFORM pg_temp.begin_work(aid||'idle2',sid||'2',rid||'2');
 PERFORM pg_temp.at_time('2026-12-02 09:00');
 r:=pg_temp.begin_work(aid||'work',sid||'work',rid||'work');
 PERFORM pg_temp.check_it(r->'autoStoppedSessionIds'=jsonb_build_array(sid||'2') AND
  (SELECT record->'end'=r->'serverAt' FROM qa_b1.session_records WHERE id=sid||'2') AND
  (SELECT count(*)=1 FROM qa_b1.session_records WHERE record->>'emp'=emp AND record->>'end' IS NULL),'handoff overlap');
 BEGIN PERFORM pg_temp.begin_work(aid||'idle3',sid||'3',rid||'3'); RAISE EXCEPTION 'ID001 over productive work';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'employee_time_already_active' THEN RAISE; END IF; END;
 PERFORM pg_temp.at_time('2026-12-02 13:07');
 duty_end:=pg_temp.ms('2026-12-02 13:00');
 BEGIN
  EXECUTE format('ALTER TABLE qa_b1.audit_records ADD CONSTRAINT b3_test_failure CHECK(request_id<>%L)','duty-end:'||sid||'work');
  PERFORM qa_b1.run_duty_end(); RAISE EXCEPTION 'missing audit failure';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM pg_temp.check_it((SELECT record->>'end' IS NULL AND record_revision=1 FROM qa_b1.session_records WHERE id=sid||'work')
  AND NOT EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id='duty-end:'||sid||'work'),'partial duty transaction');
 PERFORM pg_temp.check_it(qa_b1.run_duty_end()=1,'worker missed lunch');
 PERFORM pg_temp.check_it(qa_b1.run_duty_end()=0,'duplicate tick');
 PERFORM pg_temp.check_it((SELECT (record->>'end')::bigint=duty_end AND record->>'paused'='true' FROM qa_b1.session_records WHERE id=sid||'work'),'late lunch timestamp');
 PERFORM pg_temp.at_time('2026-12-02 15:00');
 PERFORM pg_temp.begin_work(aid||'idle3',sid||'3',rid||'3');
 PERFORM pg_temp.at_time('2026-12-02 19:03');
 -- A deliberate productive restart before the delayed worker caps ID001 at 19:00.
 PERFORM pg_temp.begin_work(aid||'work',sid||'resume',rid||'resume');
 PERFORM pg_temp.check_it((SELECT record->>'finished'='true' AND (record->>'end')::bigint=pg_temp.ms('2026-12-02 19:00')
  FROM qa_b1.session_records WHERE id=sid||'3') AND (SELECT record->>'idealRegistrationKey'='QA123' AND record->>'completed'='true'
  AND (record->>'completedAt')::bigint=pg_temp.ms('2026-12-02 19:00') FROM qa_b1.assignment_records WHERE id=aid||'idle3'),'late ID001 handoff');
 PERFORM pg_temp.at_time('2026-12-02 19:23');
 PERFORM pg_temp.stop_work(sid||'resume','PAUSE',rid||'manual');
 PERFORM pg_temp.begin_work(aid||'work',sid||'again',rid||'again');
 PERFORM pg_temp.stop_work(sid||'again','FINISH',rid||'finish');
 PERFORM pg_temp.check_it((SELECT status='Completed' FROM qa_b1.job_completion WHERE job_completion.job='qa-b1-job-'||u),'manual Finish');
 t:=pg_temp.ms('2026-12-03 19:00');
 PERFORM pg_temp.check_it(qa_b1.due_at(jsonb_build_object('start',t,'job',job,'autoOvertime',true),'[]')=t,'unapproved continuation');
 PERFORM pg_temp.check_it(qa_b1.due_at(jsonb_build_object('start',t,'job',job,'autoOvertime',true,'overtimeApprovedAt',t),'[]')
  =pg_temp.ms('2026-12-05 13:00'),'approved overtime or Friday');
 -- Exercise approved and unapproved continuation records through the worker.
 FOREACH k IN ARRAY ARRAY['approved','unapproved'] LOOP
  INSERT INTO qa_b1.session_records(id,source_revision,record_position,record)
  VALUES(sid||k,1,nextval('qa_b1.candidate_session_pos'),jsonb_build_object('id',sid||k,'start',t,'end',null,
   'emp',emp||k,'job',job,'assignmentId',aid||k,'autoOvertime',true,'overtimeApprovedAt',CASE WHEN k='approved' THEN t ELSE 0 END));
 END LOOP;
 PERFORM pg_temp.at_time('2026-12-04 18:00');
 PERFORM pg_temp.check_it(qa_b1.run_duty_end()=1,'Friday overtime eligibility');
 PERFORM pg_temp.check_it((SELECT record->>'end' IS NULL FROM qa_b1.session_records WHERE id=sid||'approved')
  AND (SELECT (record->>'end')::bigint=t FROM qa_b1.session_records WHERE id=sid||'unapproved'),'overtime cutoff');
 PERFORM pg_temp.at_time('2026-12-05 14:00');
 PERFORM pg_temp.check_it(qa_b1.run_duty_end()=1 AND (SELECT record->>'end' IS NOT NULL FROM qa_b1.session_records WHERE id=sid||'unapproved'),'next duty tick');
 PERFORM pg_temp.check_it((SELECT (record->>'end')::bigint=pg_temp.ms('2026-12-05 13:00') FROM qa_b1.session_records WHERE id=sid||'approved'),'approved period closed at wrong boundary');
 PERFORM pg_temp.check_it((SELECT count(*)=3 FROM qa_b1.audit_records WHERE record->>'emp'=emp AND record->>'job'='ID001' AND record->>'type'='START')
  AND NOT EXISTS(SELECT FROM qa_b1.job_completion WHERE job_completion.job='ID001'),'ID001 classification');
END $$;
ROLLBACK;
