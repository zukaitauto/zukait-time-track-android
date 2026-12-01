-- QA-only synthetic candidate; no live routing, no shared-state updates.
-- Use only in isolated QA rollback tests, never alongside legacy MAX+1 writers.
BEGIN;
CREATE FUNCTION private.qa_timer_stop_row_candidate(
 p_emp text,p_job text,p_assignment text,p_session text,p_request text,p_type text,
 p_expected_session jsonb,p_expected_assignment jsonb,p_reason text,p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO pg_catalog AS $f$
DECLARE r bigint; s private.qa_timer_session_records%ROWTYPE; a private.qa_timer_assignment_records%ROWTYPE;
 prior jsonb; receipt jsonb; now_ms bigint; status text; changed boolean:=false; done boolean; completed_ms bigint;
BEGIN
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa66-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa66-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa66-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa66-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa66-request-%' OR p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH','STOP_ID001') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
 IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM p_type THEN RAISE EXCEPTION 'request_conflict'; END IF;
 RETURN jsonb_build_object('audit',prior,'duplicate',true);
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- All productive finishes for the same job must serialize the completion projection.
 IF p_job<>'ID001' THEN PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_job:'||p_job,0)); END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>r) THEN RAISE EXCEPTION 'stale_snapshot'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-assignment-%') OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-session-%') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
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
END $f$;
REVOKE ALL ON FUNCTION private.qa_timer_stop_row_candidate(text,text,text,text,text,text,jsonb,jsonb,text,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
