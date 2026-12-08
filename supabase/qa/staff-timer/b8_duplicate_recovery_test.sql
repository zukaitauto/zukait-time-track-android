-- B8 duplicate recovery regression. Execute the complete script as ONE SQL statement batch.
-- Requires QA B1-B3 dependencies and existing B8 functions; synthetic employee only.
-- The corrected B8 employee function is installed temporarily, with all changes rolled back.
BEGIN;
CREATE OR REPLACE FUNCTION qa_b1.clock_ms()
RETURNS bigint LANGUAGE sql VOLATILE SET search_path=pg_catalog
AS $$ SELECT (extract(epoch FROM timestamptz '2026-12-07 09:00:00+04' + (clock_timestamp()-transaction_timestamp()))*1000)::bigint $$;

CREATE OR REPLACE FUNCTION public.zukait_qa_b8_employee_time(p_token_hash text,p_command jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $
DECLARE
 actor record; target_job text:=p_command->>'job'; aid text:=p_command->>'assignment_id';
 action_id text:=p_command->>'action_id'; operation text:=upper(p_command->>'event_type');
 sid text; rid text; assignment jsonb; period jsonb; opens jsonb; holds jsonb;
 receipt jsonb; receipt_revision bigint; was_saved boolean; live jsonb; latest jsonb;
BEGIN
 SELECT u.user_id,u.display_name,u.department INTO actor
 FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND u.active AND NOT u.must_change
  AND u.role='Employee' AND u.user_id LIKE 'qa-b1-emp-b8-%' FOR SHARE OF s,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;
 IF jsonb_typeof(p_command) IS DISTINCT FROM 'object' OR length(p_command::text)>8192
 OR coalesce(operation,'') NOT IN ('START','PAUSE','FINISH','STOP_ID001')
 OR coalesce(action_id,'') !~ '^[A-Za-z0-9_-]{1,100}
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
  IF (r1->>'ok')::boolean IS DISTINCT FROM true OR (r1->>'duplicate')::boolean IS DISTINCT FROM false OR r1->>'status' IS DISTINCT FROM 'Working'
  THEN RAISE EXCEPTION 'first START was not a fresh successful request: %',r1; END IF;
  PERFORM pg_sleep(0.02);
  r2:=public.zukait_qa_b8_employee_time(token,c2);
  IF (r2->>'ok')::boolean IS DISTINCT FROM true OR (r2->>'duplicate')::boolean IS DISTINCT FROM false OR r2->>'status' IS DISTINCT FROM 'Paused'
  THEN RAISE EXCEPTION 'first PAUSE was not a fresh successful request: %',r2; END IF;
  PERFORM pg_sleep(0.02);
  r3:=public.zukait_qa_b8_employee_time(token,c3);
  IF (r3->>'ok')::boolean IS DISTINCT FROM true OR (r3->>'duplicate')::boolean IS DISTINCT FROM false OR r3->>'status' IS DISTINCT FROM 'Working'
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
    OR d1->'audit'->>'id' IS DISTINCT FROM c1->>'action_id'
    OR d2->'audit'->>'id' IS DISTINCT FROM c2->>'action_id'
  THEN RAISE EXCEPTION 'duplicate response mismatch: % %',d1,d2; END IF;

  SELECT count(*) INTO n_sessions FROM qa_b1.session_records WHERE record->>'emp'=emp;
  SELECT count(*) INTO n_audits FROM qa_b1.audit_records WHERE record->>'emp'=emp;
  IF n_sessions<>2 OR n_audits<>4
  THEN RAISE EXCEPTION 'duplicate replay inserted data: sessions %, audits %',n_sessions,n_audits; END IF;
  RAISE NOTICE 'B8 regression PASS: fresh commands=4, duplicates=2, sessions=2, audits=4, revision=%; transaction rolls back',finished_revision;
END $test$;
ROLLBACK;

 OR coalesce(aid,'') NOT LIKE 'qa-b1-assignment-%'
 OR (coalesce(target_job,'') NOT LIKE 'qa-b1-job-%' AND target_job IS DISTINCT FROM 'ID001')
 THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
 IF operation='START' THEN
  sid:=p_command->>'new_session_id';
  IF coalesce(sid,'') !~ '^[A-Za-z0-9_-]{1,100}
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
    OR d1->'audit'->>'id' IS DISTINCT FROM c1->>'action_id'
    OR d2->'audit'->>'id' IS DISTINCT FROM c2->>'action_id'
  THEN RAISE EXCEPTION 'duplicate response mismatch: % %',d1,d2; END IF;

  SELECT count(*) INTO n_sessions FROM qa_b1.session_records WHERE record->>'emp'=emp;
  SELECT count(*) INTO n_audits FROM qa_b1.audit_records WHERE record->>'emp'=emp;
  IF n_sessions<>2 OR n_audits<>4
  THEN RAISE EXCEPTION 'duplicate replay inserted data: sessions %, audits %',n_sessions,n_audits; END IF;
  RAISE NOTICE 'B8 regression PASS: fresh commands=4, duplicates=2, sessions=2, audits=4, revision=%; transaction rolls back',finished_revision;
END $test$;
ROLLBACK;
 THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
  sid:='qa-b1-session-b8-'||sid;
 ELSE
  sid:=p_command->>'session_id';
  IF coalesce(sid,'') NOT LIKE 'qa-b1-session-%' THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
 END IF;
 rid:='qa-b1-request-b8-'||action_id;

 -- Read the same narrow context B1–B3 compare, after taking their employee
 -- lock. A same-employee request cannot invalidate its own context here.
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||actor.user_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||rid,0));
 SELECT EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id=rid) INTO was_saved;
 SELECT record INTO assignment FROM qa_b1.assignment_records WHERE id=aid AND record->>'emp'=actor.user_id;
 IF operation='START' THEN
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM qa_b1.session_records
   WHERE record->>'emp'=actor.user_id AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM qa_b1.assignment_records
   WHERE record->>'emp'=actor.user_id AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  receipt:=qa_b1.start_period(p_token_hash,target_job,aid,sid,rid,assignment,opens,holds,
    coalesce((p_command->>'client_time')::double precision,0),p_command->>'device_id');
 ELSE
  SELECT record INTO period FROM qa_b1.session_records WHERE id=sid AND record->>'emp'=actor.user_id;
  receipt:=qa_b1.stop_period(p_token_hash,target_job,aid,sid,rid,operation,period,assignment,
    p_command->>'reason',coalesce((p_command->>'client_time')::double precision,0),p_command->>'device_id');
 END IF;

 SELECT record_position INTO STRICT receipt_revision FROM qa_b1.audit_records WHERE request_id=rid;
 SELECT record INTO assignment FROM qa_b1.assignment_records WHERE id=aid AND record->>'emp'=actor.user_id;
 SELECT record INTO period FROM qa_b1.session_records WHERE id=sid AND record->>'emp'=actor.user_id;
 SELECT record_position INTO receipt_revision FROM qa_b1.audit_records WHERE record->>'emp'=actor.user_id ORDER BY record_position DESC LIMIT 1;
 SELECT record INTO latest FROM qa_b1.session_records
  WHERE record->>'emp'=actor.user_id AND record->>'cancelled' IS DISTINCT FROM 'true'
  ORDER BY (record->>'end' IS NULL) DESC,(record->>'start')::bigint DESC NULLS LAST,id DESC LIMIT 1;
 IF latest->>'end' IS NOT NULL AND latest->>'paused' IS DISTINCT FROM 'true' THEN latest:=NULL; END IF;
 live:=jsonb_build_object('employee_id',actor.user_id,'employee_name',actor.display_name,
   'department',actor.department,'status',CASE WHEN latest IS NULL THEN 'Available'
    WHEN latest->>'end' IS NOT NULL THEN 'Paused' WHEN latest->>'job'='ID001' THEN 'ID001' ELSE 'Working' END,
   'job_no',coalesce(latest->>'job',''),'assignment_id',coalesce(latest->>'assignmentId',''),
   'session_id',coalesce(latest->>'id',''),'session_start',latest->'start','state_revision',receipt_revision);
 RETURN jsonb_build_object('ok',true,'audit',receipt||jsonb_build_object('id',action_id),
   'duplicate',was_saved,'server_revision',receipt_revision,'server_time',qa_b1.clock_ms(),
   'status',live->>'status','live_row',live,'assignment',assignment,'session',period,
   'closed_sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.session_records
     WHERE record->>'emp'=actor.user_id AND id IN (SELECT jsonb_array_elements_text(coalesce(receipt->'autoStoppedSessionIds','[]')))),
   'closed_assignments',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.assignment_records
     WHERE record->>'emp'=actor.user_id AND id IN (SELECT jsonb_array_elements_text(coalesce(receipt->'autoStoppedAssignmentIds','[]')))));
END $;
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
    OR d1->'audit'->>'id' IS DISTINCT FROM c1->>'action_id'
    OR d2->'audit'->>'id' IS DISTINCT FROM c2->>'action_id'
  THEN RAISE EXCEPTION 'duplicate response mismatch: % %',d1,d2; END IF;

  SELECT count(*) INTO n_sessions FROM qa_b1.session_records WHERE record->>'emp'=emp;
  SELECT count(*) INTO n_audits FROM qa_b1.audit_records WHERE record->>'emp'=emp;
  IF n_sessions<>2 OR n_audits<>4
  THEN RAISE EXCEPTION 'duplicate replay inserted data: sessions %, audits %',n_sessions,n_audits; END IF;
  RAISE NOTICE 'B8 regression PASS: fresh commands=4, duplicates=2, sessions=2, audits=4, revision=%; transaction rolls back',finished_revision;
END $test$;
ROLLBACK;
