-- QA only. Not included in production deployment. No existing function replaced.
BEGIN;
CREATE SEQUENCE private.qa_timer_candidate_session_pos AS bigint;
CREATE SEQUENCE private.qa_timer_candidate_audit_pos AS bigint;
SELECT setval('private.qa_timer_candidate_session_pos',GREATEST(1,coalesce(max(record_position),0)+1),false) FROM private.qa_timer_session_records;
SELECT setval('private.qa_timer_candidate_audit_pos',GREATEST(1,coalesce(max(record_position),0)+1),false) FROM private.qa_timer_audit_records;
-- QA project omqgkqknbdcnotabffek ONLY. Intentionally outside deploy-all paths.
-- No shared-state writes; the HTTP surface calls only the rollback wrapper.
CREATE OR REPLACE FUNCTION private.qa_timer_start_row_candidate(
 p_emp text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO pg_catalog AS $f$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa66-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa66-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa66-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa66-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa66-request-%' THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-assignment-%') OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-session-%') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') THEN RAISE EXCEPTION 'invalid_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN prior;
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- Candidate is owner-only and used exclusively with rollback fixtures.
 -- Never run concurrently with legacy MAX+1 writers or snapshot rebuilds.
 -- Candidate must only be invoked in isolated QA test transactions.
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
END $f$;
REVOKE ALL ON FUNCTION private.qa_timer_start_row_candidate(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE private.qa_timer_candidate_session_pos,private.qa_timer_candidate_audit_pos FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
