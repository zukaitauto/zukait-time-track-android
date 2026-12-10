-- Atomic QA upgrade from 11006ae. Apply after the B1 and B2 SQL migrations.
-- A QA scheduler may call run_duty_end(); no scheduler or public route is installed.
CREATE FUNCTION qa_b1.clock_ms() RETURNS bigint LANGUAGE sql VOLATILE
SET search_path=pg_catalog AS $$ SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint $$;

CREATE FUNCTION qa_b1.holidays() RETURNS jsonb LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT data->'workshopHolidays' FROM public.workshop_state WHERE id='main'),'[]'::jsonb)
$$;
CREATE FUNCTION qa_b1.closed_day(day date, holidays jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog AS $$
 SELECT extract(isodow FROM day)=5 OR EXISTS(
  SELECT FROM jsonb_array_elements(holidays) h
  WHERE left(coalesce(nullif(h->>'date',''),nullif(h->>'dateKey',''),h->>'day',h#>>'{}'),10)=to_char(day,'YYYY-MM-DD'))
$$;
CREATE FUNCTION qa_b1.in_duty(t bigint, holidays jsonb) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$
 SELECT NOT qa_b1.closed_day(d::date,holidays) AND
  ((d::time>=time '08:00' AND d::time<time '13:00') OR (d::time>=time '15:00' AND d::time<time '19:00'))
 FROM (SELECT to_timestamp(t/1000.0) AT TIME ZONE 'Asia/Muscat' AS d) s
$$;
-- The first eligible boundary after the original start also handles missed ticks.
-- An explicitly restarted productive period is allowed outside duty. A synthetic
-- overtime continuation needs approval; an ID001 period never earns overtime.
CREATE FUNCTION qa_b1.due_at(s jsonb, holidays jsonb) RETURNS bigint LANGUAGE plpgsql STABLE STRICT
SET search_path=pg_catalog AS $$
DECLARE
 t bigint:=(s->>'start')::bigint;
 local_start timestamp:=to_timestamp(t/1000.0) AT TIME ZONE 'Asia/Muscat';
 d date:=local_start::date;
 boundary timestamp;
BEGIN
 IF t IS NULL THEN RAISE EXCEPTION 'invalid_session_start'; END IF;
 IF NOT qa_b1.in_duty(t,holidays) AND (s->>'job'='ID001' OR
    (s->>'autoOvertime'='true' AND coalesce(nullif(s->>'overtimeApprovedAt','')::bigint,0)<=0)) THEN RETURN t; END IF;
 LOOP
  IF NOT qa_b1.closed_day(d,holidays) THEN
   boundary:=d+time '13:00';
   IF boundary>local_start THEN EXIT; END IF;
   boundary:=d+time '19:00';
   IF boundary>local_start THEN EXIT; END IF;
  END IF;
  d:=d+1;
 END LOOP;
 RETURN (extract(epoch FROM boundary AT TIME ZONE 'Asia/Muscat')*1000)::bigint;
END $$;

-- Employee and session are rechecked under the same employee lock as B1/B2.
CREATE FUNCTION qa_b1.close_due(emp text,sid text,as_of_ms bigint,holidays jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 s qa_b1.session_records%ROWTYPE;
 boundary bigint;
 idle boolean;
 rid text:='duty-end:'||sid;
 fields jsonb;
BEGIN
 IF emp NOT LIKE 'qa-b1-emp-%' OR sid NOT LIKE 'qa-b1-session-%' THEN RAISE EXCEPTION 'qa_b1_fixture_only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||emp,0));
 SELECT * INTO s FROM qa_b1.session_records WHERE id=sid AND record->>'emp'=emp FOR UPDATE;
 IF NOT FOUND OR s.record->>'end' IS NOT NULL OR s.record->>'cancelled'='true' THEN RETURN false; END IF;
 boundary:=qa_b1.due_at(s.record,holidays);
 IF boundary>as_of_ms THEN RETURN false; END IF;
 idle:=s.record->>'job'='ID001';
 fields:=jsonb_build_object('end',boundary,'finished',idle,'paused',NOT idle,'closeReason','SERVER_DUTY_END','serverAuthoritative',true);
 IF idle THEN
  fields:=fields||jsonb_build_object('autoStopped',true,'autoStoppedAt',boundary,'autoStopReason','ID001 duty window ended','serverFinishedAt',boundary);
  UPDATE qa_b1.assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',boundary,
   'autoStopped',true,'autoStopReason','Duty hours ended'),record_revision=record_revision+1
   WHERE id=s.record->>'assignmentId' AND record->>'emp'=emp AND record->>'job'='ID001'
   AND record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'completed' IS DISTINCT FROM 'true';
 ELSE
  fields:=fields||jsonb_build_object('autoPausedAt',boundary,'serverPausedAt',boundary,'autoPauseReason','Server pause at exact duty boundary');
 END IF;
 UPDATE qa_b1.session_records SET record=record||fields,record_revision=record_revision+1 WHERE id=sid;
 INSERT INTO qa_b1.audit_records(request_id,record,source_revision,record_position)
 VALUES(rid,jsonb_build_object('id',rid,'type',CASE WHEN idle THEN 'STOP_ID001' ELSE 'PAUSE' END,
  'emp',emp,'job',s.record->>'job','assignmentId',s.record->>'assignmentId','sessionId',sid,
  'serverAt',boundary,'confirmed',true,'status',CASE WHEN idle THEN 'Available' ELSE 'Paused' END,
  'closeReason','SERVER_DUTY_END','deviceId','server'),s.source_revision,nextval('qa_b1.candidate_audit_pos'));
 RETURN true;
END $$;

CREATE INDEX b3_open_periods ON qa_b1.session_records ((record->>'emp'),id)
 WHERE record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
CREATE FUNCTION qa_b1.run_duty_end() RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 now_ms bigint:=qa_b1.clock_ms(); holidays jsonb:=qa_b1.holidays(); candidate record; closed integer:=0;
BEGIN
 FOR candidate IN SELECT id,record->>'emp' AS emp FROM qa_b1.session_records
  WHERE record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true'
  AND qa_b1.due_at(record,holidays)<=now_ms ORDER BY record->>'emp',id LIMIT 100 LOOP
  IF qa_b1.close_due(candidate.emp,candidate.id,now_ms,holidays) THEN closed:=closed+1; END IF;
 END LOOP;
 RETURN closed;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA qa_b1 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION qa_b1.start_period(
 p_token_hash text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO pg_catalog AS $f$
DECLARE p_emp text; a qa_b1.assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 holidays jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 -- The caller supplies a server-validated session hash, never an employee ID.
 SELECT s.user_id INTO p_emp
 FROM public.staff_sessions s JOIN public.staff_credentials c ON c.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL
   AND c.role='Employee' AND c.active AND NOT c.must_change FOR SHARE OF s,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_session'; END IF;
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa-b1-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa-b1-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa-b1-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa-b1-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa-b1-request-%' THEN RAISE EXCEPTION 'qa_b1_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM qa_b1.assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa-b1-assignment-%') OR EXISTS(SELECT 1 FROM qa_b1.session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa-b1-session-%') THEN RAISE EXCEPTION 'qa_b1_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') THEN RAISE EXCEPTION 'invalid_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||p_request,0));
 SELECT record INTO prior FROM qa_b1.audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN prior;
 END IF;
 SELECT * INTO a FROM qa_b1.assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'completed'='true' OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_open'; END IF;
 r:=a.source_revision;
 IF a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM qa_b1.session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM qa_b1.assignment_records WHERE record->>'emp'=p_emp AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF opens IS DISTINCT FROM p_expected_open_sessions OR holds IS DISTINCT FROM p_expected_idle_assignments THEN RAISE EXCEPTION 'stale_waiting_records'; END IF;
 now_ms:=qa_b1.clock_ms();
 IF p_job='ID001' OR opens<>'[]' THEN holidays:=qa_b1.holidays(); END IF;
 IF p_job='ID001' AND NOT qa_b1.in_duty(now_ms,holidays) THEN RAISE EXCEPTION 'id001_outside_duty'; END IF;
 -- The caller's snapshots have already been validated. Settle overdue periods
 -- before deciding whether an active period blocks Start or Resume.
 FOR idle IN SELECT value AS period FROM jsonb_array_elements(opens) LOOP
  IF qa_b1.close_due(p_emp,idle.period->>'id',now_ms,holidays) THEN
   SELECT coalesce(jsonb_agg(value),'[]') INTO opens FROM jsonb_array_elements(opens)
    WHERE value->>'id'<>idle.period->>'id';
   IF idle.period->>'job'='ID001' AND idle.period->>'assignmentId'=p_assignment THEN
    RAISE EXCEPTION 'assignment_not_open';
   END IF;
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(opens) x WHERE x->>'job' IS DISTINCT FROM 'ID001') OR (p_job='ID001' AND jsonb_array_length(opens)>0) THEN RAISE EXCEPTION 'employee_time_already_active'; END IF;
 IF EXISTS(SELECT 1 FROM qa_b1.session_records WHERE id=p_session) THEN RAISE EXCEPTION 'employee_time_session_id_conflict'; END IF;
 -- Match employeeTimeTransition exactly: merge closing fields; retain original
 -- start, assignment identity, reason, rework and every other metadata field.
 FOR idle IN SELECT * FROM qa_b1.session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY record_position,id FOR UPDATE LOOP
  IF (idle.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'waiting_start_in_future'; END IF;
  UPDATE qa_b1.session_records SET record=record||jsonb_build_object('end',now_ms,'finished',true,'paused',false,'serverFinishedAt',now_ms,'serverAuthoritative',true,'autoStoppedForNormalWork',true,'autoStoppedAt',now_ms),record_revision=record_revision+1 WHERE id=idle.id;
  stopped_sessions:=stopped_sessions||jsonb_build_array(idle.id);
  SELECT * INTO hold FROM qa_b1.assignment_records WHERE record->>'emp'=p_emp AND id=idle.record->>'assignmentId' AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  IF FOUND THEN
   UPDATE qa_b1.assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'autoStoppedForNormalWork',true),record_revision=record_revision+1 WHERE id=hold.id;
   -- Transition audit lists one matching assignment per closed session.
   stopped_assignments:=stopped_assignments||jsonb_build_array(hold.id);
  END IF;
 END LOOP;
 s:=jsonb_build_object('id',p_session,'assignmentId',p_assignment,'job',p_job,'emp',p_emp,'start',now_ms,'end',NULL,'paused',false,'finished',false,'rework',coalesce(a.record->>'rework'='true',false),'v79Integrity',true,'serverAuthoritative',true,'serverStartedAt',now_ms);
 IF p_job='ID001' THEN s:=s||'{"idealCard":true,"idealSafeVersion":1}'; END IF;
 audit:=jsonb_build_object('id',p_request,'type','START','emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',CASE WHEN p_job='ID001' THEN 'ID001' ELSE 'Working' END,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 IF jsonb_array_length(stopped_sessions)>0 THEN audit:=audit||jsonb_build_object('autoStoppedSessionIds',stopped_sessions,'autoStoppedAssignmentIds',stopped_assignments); END IF;
 INSERT INTO qa_b1.session_records(id,source_revision,record,record_position) SELECT p_session,r,s,nextval('qa_b1.candidate_session_pos'::regclass);
 INSERT INTO qa_b1.audit_records(request_id,source_revision,record,record_position) SELECT p_request,r,audit,nextval('qa_b1.candidate_audit_pos'::regclass);
 RETURN audit;
END $f$;

CREATE OR REPLACE FUNCTION qa_b1.stop_period(
 p_token_hash text, p_job text, p_assignment text, p_session text, p_request text,
 p_type text, p_expected_session jsonb, p_expected_assignment jsonb,
 p_reason text, p_client_at double precision, p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog AS $f$
DECLARE
 emp text;
 assignment qa_b1.assignment_records%ROWTYPE;
 period qa_b1.session_records%ROWTYPE;
 receipt jsonb;
 now_ms bigint;
 done boolean;
 completed_ms bigint;
BEGIN
 SELECT s.user_id INTO emp
 FROM public.staff_sessions s JOIN public.staff_credentials c ON c.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL
   AND c.role='Employee' AND c.active AND NOT c.must_change FOR SHARE OF s,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_session'; END IF;
 IF emp NOT LIKE 'qa-b1-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa-b1-job-%' AND p_job<>'ID001')
    OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa-b1-assignment-%'
    OR p_session IS NULL OR p_session NOT LIKE 'qa-b1-session-%'
    OR p_request IS NULL OR p_request NOT LIKE 'qa-b1-request-%' THEN
  RAISE EXCEPTION 'qa_b1_fixture_only';
 END IF;
 IF p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH','STOP_ID001') THEN RAISE EXCEPTION 'invalid_action'; END IF;

 IF p_type='STOP_ID001' AND p_job<>'ID001' THEN RAISE EXCEPTION 'employee_time_not_id001'; END IF;

 -- Same lock order and request namespace as B1, including cross-action retries.
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||p_request,0));
 SELECT record INTO receipt FROM qa_b1.audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF receipt->>'emp' IS DISTINCT FROM emp OR receipt->>'job' IS DISTINCT FROM p_job
     OR receipt->>'assignmentId' IS DISTINCT FROM p_assignment OR receipt->>'sessionId' IS DISTINCT FROM p_session
     OR receipt->>'type' IS DISTINCT FROM p_type THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN receipt;
 END IF;
 IF p_type='FINISH' AND p_job<>'ID001' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_job:'||p_job,0));
 END IF;
 SELECT * INTO assignment FROM qa_b1.assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR assignment.record->>'emp' IS DISTINCT FROM emp OR assignment.record->>'job' IS DISTINCT FROM p_job
    OR assignment.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_owned'; END IF;
 SELECT * INTO period FROM qa_b1.session_records WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR period.record->>'emp' IS DISTINCT FROM emp OR period.record->>'job' IS DISTINCT FROM p_job
    OR period.record->>'assignmentId' IS DISTINCT FROM p_assignment OR period.record->>'cancelled'='true'
    THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 IF period.record IS DISTINCT FROM p_expected_session OR assignment.record IS DISTINCT FROM p_expected_assignment
    THEN RAISE EXCEPTION 'stale_records'; END IF;

 now_ms:=qa_b1.clock_ms();
 IF period.record->>'end' IS NULL AND qa_b1.close_due(emp,p_session,now_ms,qa_b1.holidays()) THEN
  SELECT * INTO STRICT period FROM qa_b1.session_records WHERE id=p_session;
 END IF;
 IF period.record->>'end' IS NOT NULL THEN
  IF (p_type='PAUSE' AND period.record->>'paused' IS DISTINCT FROM 'true')
     OR (p_type IN ('FINISH','STOP_ID001') AND period.record->>'finished' IS DISTINCT FROM 'true') THEN
   RAISE EXCEPTION 'employee_time_session_closed';
  END IF;
 ELSE
  IF period.record->>'start' IS NULL OR (period.record->>'start')::numeric>now_ms
     THEN RAISE EXCEPTION 'invalid_session_start'; END IF;
  IF p_type='PAUSE' THEN
   IF p_job='ID001' THEN RAISE EXCEPTION 'employee_time_id001_pause_forbidden'; END IF;
   UPDATE qa_b1.session_records SET record=record||jsonb_build_object(
    'end',now_ms,'paused',true,'finished',false,'pauseReason',left(btrim(coalesce(p_reason,'')),240),
    'serverPausedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
  ELSE
   UPDATE qa_b1.session_records SET record=record||jsonb_build_object(
    'end',now_ms,'paused',false,'finished',true,'serverFinishedAt',now_ms,'serverAuthoritative',true),
    record_revision=record_revision+1 WHERE id=p_session;
   UPDATE qa_b1.assignment_records SET record=record||jsonb_build_object(
    'completed',true,'completedAt',now_ms,'cancelled',false),record_revision=record_revision+1 WHERE id=p_assignment;
   IF p_job<>'ID001' THEN
    SELECT bool_and(record->>'completed' IS NOT DISTINCT FROM 'true'),
           greatest(max((record->>'completedAt')::bigint),now_ms)
     INTO done,completed_ms FROM qa_b1.assignment_records
     WHERE record->>'job'=p_job AND record->>'cancelled' IS DISTINCT FROM 'true';
    INSERT INTO qa_b1.job_completion(job,status,completed_at)
     VALUES (p_job,CASE WHEN done THEN 'Completed' ELSE 'Open' END,CASE WHEN done THEN completed_ms END)
     ON CONFLICT(job) DO UPDATE SET status=excluded.status,completed_at=excluded.completed_at;
   END IF;
  END IF;
 END IF;
 receipt:=jsonb_build_object('id',p_request,'type',p_type,'emp',emp,'job',p_job,
  'assignmentId',p_assignment,'sessionId',p_session,
  'clientAt',CASE WHEN p_client_at<>0 AND p_client_at::text NOT IN ('NaN','Infinity','-Infinity') THEN p_client_at END,
  'serverAt',now_ms,'status',CASE WHEN p_type='PAUSE' THEN 'Paused' ELSE 'Available' END,
  'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 INSERT INTO qa_b1.audit_records(request_id,source_revision,record,record_position)
 VALUES(p_request,period.source_revision,receipt,nextval('qa_b1.candidate_audit_pos'));
 RETURN receipt;
END $f$;
