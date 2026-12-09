-- QA-only, outside the production migration and function deployment paths.
-- Start and Resume share START receipts, as in employeeTimeTransition.
-- Based on step_6_6_row_candidate.sql at 8a74125a5cc5f45b6893befeaa9f8ac2d02c431a.
CREATE SCHEMA qa_b1;
REVOKE ALL ON SCHEMA qa_b1 FROM PUBLIC, anon, authenticated, service_role;

-- Copy only table definitions. Legacy snapshot writers have no path to these rows.
CREATE TABLE qa_b1.assignment_records (LIKE private.qa_timer_assignment_records INCLUDING ALL);
CREATE TABLE qa_b1.session_records (LIKE private.qa_timer_session_records INCLUDING ALL);
CREATE TABLE qa_b1.audit_records (LIKE private.qa_timer_audit_records INCLUDING ALL);
CREATE SEQUENCE qa_b1.candidate_session_pos AS bigint;
CREATE SEQUENCE qa_b1.candidate_audit_pos AS bigint;

CREATE FUNCTION qa_b1.start_period(
 p_token_hash text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO pg_catalog AS $f$
DECLARE p_emp text; a qa_b1.assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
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
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(opens) x WHERE x->>'job' IS DISTINCT FROM 'ID001') OR (p_job='ID001' AND jsonb_array_length(opens)>0) THEN RAISE EXCEPTION 'employee_time_already_active'; END IF;
 IF EXISTS(SELECT 1 FROM qa_b1.session_records WHERE id=p_session) THEN RAISE EXCEPTION 'employee_time_session_id_conflict'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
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
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA qa_b1 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA qa_b1 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA qa_b1 FROM PUBLIC, anon, authenticated, service_role;
