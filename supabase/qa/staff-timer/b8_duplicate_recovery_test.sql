-- B8 duplicate recovery regression. Execute the complete script as ONE SQL statement batch.
-- Requires QA B1-B3 dependencies and existing B8 functions; synthetic employee only.
-- The corrected B8 employee function is installed temporarily, with all changes rolled back.
BEGIN;
CREATE OR REPLACE FUNCTION qa_b1.clock_ms()
RETURNS bigint LANGUAGE sql VOLATILE SET search_path=pg_catalog
AS $$ SELECT (extract(epoch FROM timestamptz '2026-12-07 09:00:00+04')*1000)::bigint $$;

-- The test should load corrected B8 function text here using CREATE OR REPLACE,
-- but the test intentionally fails closed if the corrected version is not present.
DO $test$
DECLARE
  emp text:='qa-b1-emp-b8-'||replace(gen_random_uuid()::text,'-','');
  token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  suffix text:=replace(gen_random_uuid()::text,'-','');
  aid text; job text; sid1 text; sid2 text;
  c1 jsonb; c2 jsonb; c3 jsonb; c4 jsonb;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; d1 jsonb; d2 jsonb;
  finished_revision bigint; n_sessions bigint; n_audits bigint;
  fname text; expected text;
BEGIN
  -- Fail closed until caller loads corrected function within this transaction.
  SELECT pg_get_functiondef('public.zukait_qa_b8_employee_time(text,jsonb)'::regprocedure)
    INTO fname;
  IF position('ORDER BY (record->>''end'' IS NULL) DESC' IN fname)=0
    OR position('IF latest->>''end'' IS NOT NULL AND latest->>''paused'' IS DISTINCT FROM ''true'' THEN latest:=NULL' IN fname)=0
  THEN RAISE EXCEPTION 'Corrected B8 timer function is not installed. Abort without changing QA.'; END IF;

  aid:='qa-b1-assignment-b8-'||suffix;
  job:='qa-b1-job-b8-'||suffix;
  sid1:='qa-b1-session-b8-s1-'||suffix;
  sid2:='qa-b1-session-b8-s3-'||suffix;
  INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
   VALUES(emp,'B8 isolated duplicate QA','Employee','Mechanical',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
  INSERT INTO public.staff_sessions(user_id,token_hash)
   VALUES(emp,token);
  INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
   VALUES(aid,jsonb_build_object('id',aid,'emp',emp,'job',job,'completed',false,'cancelled',false),1,nextval('qa_b1.candidate_session_pos'));
  c1:=jsonb_build_object('job',job,'assignment_id',aid,'action_id','b8-start-'||suffix,'event_type','START','new_session_id','s1-'||suffix,'client_time',1000,'device_id','qa-test');
  c2:=jsonb_build_object('job',job,'assignment_id',aid,'action_id','b8-pause-'||suffix,'event_type','PAUSE','session_id',sid1,'client_time',2000,'device_id','qa-test');
  c3:=jsonb_build_object('job',job,'assignment_id',aid,'action_id','b8-resume-'||suffix,'event_type','START','new_session_id','s3-'||suffix,'client_time',3000,'device_id','qa-test');
  c4:=jsonb_build_object('job',job,'assignment_id',aid,'action_id','b8-finish-'||suffix,'event_type','FINISH','session_id',sid2,'client_time',4000,'device_id','qa-test');

  r1:=public.zukait_qa_b8_employee_time(token,c1);
  IF (r1->>'ok')::boolean IS DISTINCT FROM true OR (r1->>'duplicate')::boolean IS DISTINCT FROM false
  THEN RAISE EXCEPTION 'first START was not a fresh successful request: %',r1; END IF;
  PERFORM pg_sleep(0.02);
  r2:=public.zukait_qa_b8_employee_time(token,c2);
  IF (r2->>'ok')::boolean IS DISTINCT FROM true OR (r2->>'duplicate')::boolean IS DISTINCT FROM false
  THEN RAISE EXCEPTION 'first PAUSE was not a fresh successful request: %',r2; END IF;
  PERFORM pg_sleep(0.02);
  r3:=public.zukait_qa_b8_employee_time(token,c3);
  IF (r3->>'ok')::boolean IS DISTINCT FROM true OR (r3->>'duplicate')::boolean IS DISTINCT FROM false
  THEN RAISE EXCEPTION 'RESUME START was not a fresh successful request: %',r3; END IF;
  PERFORM pg_sleep(0.02);
  r4:=public.zukait_qa_b8_employee_time(token,c4);
  IF (r4->>'ok')::boolean IS DISTINCT FROM true OR (r4->>'duplicate')::boolean IS DISTINCT FROM false
    OR r4->>'status' IS DISTINCT FROM 'Available'
  THEN RAISE EXCEPTION 'FINISH did not close work: %',r4; END IF;
  finished_revision:=(r4->>'server_revision')::bigint;

  SELECT count(*) INTO n_sessions FROM qa_b1.session_records WHERE record->>'emp'=emp;
  SELECT count(*) INTO n_audits FROM qa_b1.audit_records WHERE record->>'emp'=emp;
  IF n_sessions<>2 OR n_audits<>4
  THEN RAISE EXCEPTION 'incorrect initial counts: sessions %, audits %',n_sessions,n_audits; END IF;

  d1:=public.zukait_qa_b8_employee_time(token,c1);
  d2:=public.zukait_qa_b8_employee_time(token,c2);
  IF (d1->>'duplicate')::boolean IS DISTINCT FROM true
    OR (d2->>'duplicate')::boolean IS DISTINCT FROM true
    OR d1->>'status' IS DISTINCT FROM 'Available'
    OR d2->>'status' IS DISTINCT FROM 'Available'
    OR (d1->>'server_revision')::bigint IS DISTINCT FROM finished_revision
    OR (d2->>'server_revision')::bigint IS DISTINCT FROM finished_revision
    OR d1->>'audit'->>'id' IS DISTINCT FROM c1->>'action_id'
    OR d2->>'audit'->>'id' IS DISTINCT FROM c2->>'action_id'
  THEN RAISE EXCEPTION 'duplicate response mismatch: % %',d1,d2; END IF;

  SELECT count(*) INTO n_sessions FROM qa_b1.session_records WHERE record->>'emp'=emp;
  SELECT count(*) INTO n_audits FROM qa_b1.audit_records WHERE record->>'emp'=emp;
  IF n_sessions<>2 OR n_audits<>4
  THEN RAISE EXCEPTION 'duplicate replay inserted data: sessions %, audits %',n_sessions,n_audits; END IF;
  RAISE NOTICE 'B8 regression PASS: fresh commands=4, duplicates=2, sessions=2, audits=4, revision=%; transaction rolls back',finished_revision;
END $test$;
ROLLBACK;
