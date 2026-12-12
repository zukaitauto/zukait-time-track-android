-- QA only. This timer candidate consumes E1 allocations by stable Job Card key.
-- Existing timer functions untouched; job and lastActions persistence not enabled.
BEGIN;
CREATE OR REPLACE FUNCTION private.qa_e1_timer_start_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_expected_assignment jsonb, p_expected_open_sessions jsonb, p_expected_idle_assignments jsonb, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 IF p_emp IS NULL OR p_job IS NULL OR upper(p_job)='ID001' OR coalesce(p_assignment,'') !~ '^tm-[a-zA-Z0-9-]{16,100}-assignment$' OR coalesce(p_session,'') !~ '^qa-e1-session-[a-zA-Z0-9-]{16,100}$' OR coalesce(p_request,'') !~ '^qa-e1-timer-[a-zA-Z0-9-]{16,100}$'  THEN RAISE EXCEPTION 'qa_e1_invalid_candidate_input'; END IF;

 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') THEN RAISE EXCEPTION 'invalid_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 PERFORM 1 FROM public.staff_credentials WHERE user_id=p_emp AND active AND role='Employee' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'qa_e1_employee_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=left(p_assignment,length(p_assignment)-11) AND record->>'type'='ALLOCATE_NEW' AND record->>'assignmentId'=p_assignment AND record->>'emp'=p_emp AND record->>'job'=p_job) THEN RAISE EXCEPTION 'qa_e1_candidate_assignment_required'; END IF;
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN prior;
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- Candidate is owner-only and used exclusively with rollback fixtures.
 -- Never run concurrently with legacy MAX+1 writers or snapshot rebuilds.
 -- Owner-only rollback tests; no operational cutover.
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>r)
 OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>r)
 OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>r) THEN RAISE EXCEPTION 'stale_snapshot'; END IF;
 SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'completed'='true' OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_open'; END IF;
 IF a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF opens IS DISTINCT FROM p_expected_open_sessions OR holds IS DISTINCT FROM p_expected_idle_assignments THEN RAISE EXCEPTION 'stale_waiting_records'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(opens) x WHERE x->>'job' IS DISTINCT FROM 'ID001') OR (p_job='ID001' AND jsonb_array_length(opens)>0) THEN RAISE EXCEPTION 'employee_time_already_active'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=p_session) THEN RAISE EXCEPTION 'employee_time_session_id_conflict'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 -- Match employeeTimeTransition exactly: merge closing fields; retain original
 -- start, assignment identity, reason, rework and every other metadata field.
 FOR idle IN SELECT * FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY record_position,id FOR UPDATE LOOP
  IF (idle.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'waiting_start_in_future'; END IF;
  UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'finished',true,'paused',false,'serverFinishedAt',now_ms,'serverAuthoritative',true,'autoStoppedForNormalWork',true,'autoStoppedAt',now_ms),record_revision=record_revision+1 WHERE id=idle.id;
  stopped_sessions:=stopped_sessions||jsonb_build_array(idle.id);
  SELECT * INTO hold FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id=idle.record->>'assignmentId' AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  IF FOUND THEN
   UPDATE private.qa_timer_assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'autoStoppedForNormalWork',true),record_revision=record_revision+1 WHERE id=hold.id;
   -- Transition audit lists one matching assignment per closed session.
   stopped_assignments:=stopped_assignments||jsonb_build_array(hold.id);
  END IF;
 END LOOP;
 s:=jsonb_build_object('id',p_session,'assignmentId',p_assignment,'job',p_job,'emp',p_emp,'start',now_ms,'end',NULL,'paused',false,'finished',false,'rework',coalesce(a.record->>'rework'='true',false),'v79Integrity',true,'serverAuthoritative',true,'serverStartedAt',now_ms);
 IF p_job='ID001' THEN s:=s||'{"idealCard":true,"idealSafeVersion":1}'; END IF;
 audit:=jsonb_build_object('id',p_request,'type','START','emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',CASE WHEN p_job='ID001' THEN 'ID001' ELSE 'Working' END,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 IF jsonb_array_length(stopped_sessions)>0 THEN audit:=audit||jsonb_build_object('autoStoppedSessionIds',stopped_sessions,'autoStoppedAssignmentIds',stopped_assignments); END IF;
 INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT p_session,r,s,nextval('private.qa_timer_candidate_session_pos'::regclass);
 INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) SELECT p_request,r,audit,nextval('private.qa_timer_candidate_audit_pos'::regclass);
 RETURN audit;
END $function$
;
REVOKE ALL ON FUNCTION private.qa_e1_timer_start_candidate(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.qa_e1_timer_stop_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_type text, p_expected_session jsonb, p_expected_assignment jsonb, p_reason text, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r bigint; s private.qa_timer_session_records%ROWTYPE; a private.qa_timer_assignment_records%ROWTYPE;
 prior jsonb; receipt jsonb; now_ms bigint; status text; changed boolean:=false; done boolean; completed_ms bigint;
BEGIN
 IF p_emp IS NULL OR p_job IS NULL OR upper(p_job)='ID001' OR coalesce(p_assignment,'') !~ '^tm-[a-zA-Z0-9-]{16,100}-assignment$' OR coalesce(p_session,'') !~ '^qa-e1-session-[a-zA-Z0-9-]{16,100}$' OR coalesce(p_request,'') !~ '^qa-e1-timer-[a-zA-Z0-9-]{16,100}$' OR p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH') THEN RAISE EXCEPTION 'qa_e1_invalid_candidate_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 PERFORM 1 FROM public.staff_credentials WHERE user_id=p_emp AND active AND role='Employee' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'qa_e1_employee_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=left(p_assignment,length(p_assignment)-11) AND record->>'type'='ALLOCATE_NEW' AND record->>'assignmentId'=p_assignment AND record->>'emp'=p_emp AND record->>'job'=p_job) THEN RAISE EXCEPTION 'qa_e1_candidate_assignment_required'; END IF;
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
 IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM p_type THEN RAISE EXCEPTION 'request_conflict'; END IF;
 RETURN jsonb_build_object('audit',prior,'duplicate',true);
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- All productive finishes for the same job must serialize the completion projection.
 IF p_job<>'ID001' THEN PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_job:'||p_job,0)); END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>r) THEN RAISE EXCEPTION 'stale_snapshot'; END IF;

 SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_owned'; END IF;
 SELECT * INTO s FROM private.qa_timer_session_records WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR s.record->>'emp' IS DISTINCT FROM p_emp OR s.record->>'job' IS DISTINCT FROM p_job OR s.record->>'assignmentId' IS DISTINCT FROM p_assignment OR s.record->>'cancelled'='true' THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 IF s.record IS DISTINCT FROM p_expected_session OR a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_records'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 IF s.record->>'end' IS NOT NULL THEN
 IF p_type='PAUSE' AND s.record->>'paused'='true' THEN status:='Paused';
 ELSIF p_type IN ('FINISH','STOP_ID001') AND s.record->>'finished'='true' THEN status:='Available';
 ELSE RAISE EXCEPTION 'employee_time_session_closed'; END IF;
 ELSE
 IF (s.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'session_start_in_future'; END IF;
 IF p_type='PAUSE' THEN
 IF p_job='ID001' THEN RAISE EXCEPTION 'employee_time_id001_pause_forbidden'; END IF;
 UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'paused',true,'finished',false,'pauseReason',left(btrim(coalesce(p_reason,'')),240),'serverPausedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
 status:='Paused';
 ELSE
 IF p_type='STOP_ID001' AND p_job<>'ID001' THEN RAISE EXCEPTION 'employee_time_not_id001'; END IF;
 UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'paused',false,'finished',true,'serverFinishedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
 UPDATE private.qa_timer_assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'cancelled',false),record_revision=record_revision+1 WHERE id=p_assignment;
 status:='Available'; changed:=true;
 END IF;
 END IF;
 receipt:=jsonb_build_object('id',p_request,'type',p_type,'emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',status,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) VALUES(p_request,r,receipt,nextval('private.qa_timer_candidate_audit_pos'));
 IF changed AND p_job<>'ID001' THEN
 SELECT count(*)>0 AND coalesce(bool_and(record->>'completed' IS NOT DISTINCT FROM 'true'),false),greatest(max(coalesce((record->>'completedAt')::bigint,0)),now_ms) INTO done,completed_ms FROM private.qa_timer_assignment_records WHERE record->>'job'=p_job AND record->>'cancelled' IS DISTINCT FROM 'true';
 END IF;
 -- Projection only: jobs/lastActions persistence is explicitly deferred.
 RETURN jsonb_build_object('audit',receipt,'duplicate',false,'job_projection',CASE WHEN changed AND p_job<>'ID001' THEN jsonb_build_object('status',CASE WHEN done THEN 'Completed' ELSE 'Open' END,'completedAt',CASE WHEN done THEN completed_ms ELSE NULL END) ELSE NULL END);
END $function$
;
REVOKE ALL ON FUNCTION private.qa_e1_timer_stop_candidate(text,text,text,text,text,text,jsonb,jsonb,text,double precision,text) FROM public,anon,authenticated,service_role;

COMMIT;
