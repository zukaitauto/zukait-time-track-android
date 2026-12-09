-- Deterministic Oman duty-hour clock; restore the original function by rollback.
BEGIN;
CREATE OR REPLACE FUNCTION qa_b1.clock_ms() RETURNS bigint LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$ SELECT (extract(epoch FROM timestamptz '2026-12-07 09:00:00+04')*1000)::bigint $$;
-- Run as QA owner. Each scenario rolls back its synthetic account and timer rows.
DO $test$
DECLARE
 scenario text; emp text; token_hash text; job text; aid text; sid text; rid text;
 target jsonb; waiting jsonb; paused jsonb; opens jsonb; holds jsonb;
 receipt jsonb; replay jsonb; period jsonb; expected_error text; actor_token text;
 role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_schema_privilege(role_name,'qa_b1','USAGE') OR
     has_function_privilege(role_name,'qa_b1.start_period(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)','EXECUTE')
  THEN RAISE EXCEPTION 'unexpected B1 access for %', role_name; END IF;
 END LOOP;
 FOREACH scenario IN ARRAY ARRAY['start','resume','id001_start','resume_from_id001','wrong_owner',
     'invalid_session','manager','revoked','conflicting_retry','overlap','stale_wait','late_failure'] LOOP
  BEGIN
   emp:='qa-b1-emp-'||gen_random_uuid();
   token_hash:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
   job:=CASE WHEN scenario='id001_start' THEN 'ID001' ELSE 'qa-b1-job-test' END;
   aid:='qa-b1-assignment-test'; sid:='qa-b1-session-new'; rid:='qa-b1-request-test';
   target:=jsonb_build_object('id',aid,'job',job,'emp',emp,'rework',true);
   IF scenario='wrong_owner' THEN target:=target||jsonb_build_object('emp',emp||'-other'); END IF;
   opens:='[]'; holds:='[]';
   INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
    VALUES(emp,'B1 QA fixture',CASE WHEN scenario='manager' THEN 'Manager' ELSE 'Employee' END,
      'Mechanical',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
   INSERT INTO public.staff_sessions(token_hash,user_id,revoked_at)
    VALUES(token_hash,emp,CASE WHEN scenario='revoked' THEN now() END);
   actor_token:=CASE WHEN scenario='invalid_session' THEN '' ELSE token_hash END;
   INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position) VALUES(aid,target,1,101);
   IF job='ID001' THEN holds:=jsonb_build_array(target); END IF;
   IF scenario IN ('resume','resume_from_id001') THEN
    paused:=jsonb_build_object('id','qa-b1-session-paused','job',job,'emp',emp,'assignmentId',aid,
      'start',1000,'end',2000,'paused',true,'pauseReason','parts');
    INSERT INTO qa_b1.session_records(id,record,source_revision,record_position) VALUES(paused->>'id',paused,1,nextval('qa_b1.candidate_session_pos'));
   END IF;
   IF scenario IN ('resume_from_id001','stale_wait','late_failure','overlap') THEN
    waiting:=jsonb_build_object('id','qa-b1-session-wait','job','ID001','emp',emp,
      'assignmentId','qa-b1-assignment-wait','start',qa_b1.clock_ms()-60000,'end',null,'reason','parts');
    IF scenario='overlap' THEN waiting:=waiting||jsonb_build_object('job',job,'assignmentId',aid);
    ELSE
     holds:=jsonb_build_array(jsonb_build_object('id',waiting->>'assignmentId','job','ID001','emp',emp));
     INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
      VALUES(waiting->>'assignmentId',holds->0,1,102);
    END IF;
    INSERT INTO qa_b1.session_records(id,record,source_revision,record_position) VALUES(waiting->>'id',waiting,1,nextval('qa_b1.candidate_session_pos'));
    IF scenario<>'stale_wait' THEN opens:=jsonb_build_array(waiting); END IF;
   END IF;
   IF scenario='late_failure' THEN
    ALTER TABLE qa_b1.audit_records ADD CONSTRAINT b1_fail_insert CHECK(request_id <> 'qa-b1-request-test');
   END IF;
   expected_error:=CASE scenario WHEN 'wrong_owner' THEN 'assignment_not_open' WHEN 'invalid_session' THEN 'invalid_session'
    WHEN 'manager' THEN 'invalid_session' WHEN 'revoked' THEN 'invalid_session' WHEN 'overlap' THEN 'employee_time_already_active'
    WHEN 'stale_wait' THEN 'stale_waiting_records' WHEN 'late_failure' THEN '23514' END;
   BEGIN
    receipt:=qa_b1.start_period(actor_token,job,aid,sid,rid,target,opens,holds,123,'first device');
    IF expected_error IS NOT NULL THEN RAISE EXCEPTION 'unexpected acceptance'; END IF;
   EXCEPTION WHEN OTHERS THEN
    IF expected_error IS DISTINCT FROM SQLERRM AND expected_error IS DISTINCT FROM SQLSTATE THEN RAISE; END IF;
   END;
   IF expected_error IS NOT NULL THEN
    IF EXISTS(SELECT FROM qa_b1.session_records WHERE id=sid) OR EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id=rid)
     OR EXISTS(SELECT FROM qa_b1.session_records WHERE id='qa-b1-session-wait' AND record<>waiting)
     OR EXISTS(SELECT FROM qa_b1.assignment_records WHERE id='qa-b1-assignment-wait' AND record<>holds->0)
    THEN RAISE EXCEPTION 'partial write'; END IF;
   ELSE
    SELECT record INTO STRICT period FROM qa_b1.session_records WHERE id=sid;
    IF receipt IS DISTINCT FROM (SELECT record FROM qa_b1.audit_records WHERE request_id=rid)
     OR receipt->>'type' IS DISTINCT FROM 'START' OR period->'start' IS DISTINCT FROM receipt->'serverAt'
     OR period->>'rework' IS DISTINCT FROM 'true' OR receipt->>'deviceId' IS DISTINCT FROM 'first device'
    THEN RAISE EXCEPTION 'incorrect receipt or session'; END IF;
    replay:=qa_b1.start_period(actor_token,job,aid,sid,rid,target,opens,holds,456,'retry device');
    IF replay IS DISTINCT FROM receipt OR (SELECT count(*) FROM qa_b1.session_records WHERE record->>'emp'=emp AND record->>'end' IS NULL)<>1
    THEN RAISE EXCEPTION 'incorrect replay'; END IF;
    IF scenario='conflicting_retry' THEN
     BEGIN
      PERFORM qa_b1.start_period(actor_token,job,aid,sid||'-other',rid,target,opens,holds,123,'device');
      RAISE EXCEPTION 'conflicting retry accepted';
     EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
    END IF;
    IF scenario IN ('resume','resume_from_id001') AND paused IS DISTINCT FROM (SELECT record FROM qa_b1.session_records WHERE id=paused->>'id')
    THEN RAISE EXCEPTION 'paused history changed'; END IF;
    IF scenario='id001_start' AND (receipt->>'status' IS DISTINCT FROM 'ID001' OR period->>'idealCard' IS DISTINCT FROM 'true'
     OR period->>'idealSafeVersion' IS DISTINCT FROM '1') THEN RAISE EXCEPTION 'ID001 start mismatch'; END IF;
    IF scenario='resume_from_id001' AND (
     (SELECT record->'end' FROM qa_b1.session_records WHERE id=waiting->>'id') IS DISTINCT FROM period->'start'
     OR (SELECT record->'completedAt' FROM qa_b1.assignment_records WHERE id=waiting->>'assignmentId') IS DISTINCT FROM period->'start'
     OR receipt->'autoStoppedSessionIds' IS DISTINCT FROM jsonb_build_array(waiting->>'id')
     OR receipt->'autoStoppedAssignmentIds' IS DISTINCT FROM jsonb_build_array(waiting->>'assignmentId'))
    THEN RAISE EXCEPTION 'ID001 closure mismatch'; END IF;
   END IF;
   RAISE EXCEPTION USING ERRCODE='ZB101', MESSAGE='rollback B1 fixture';
  EXCEPTION WHEN SQLSTATE 'ZB101' THEN NULL;
  END;
 END LOOP;
END $test$;

ROLLBACK;
