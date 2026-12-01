-- QA-only composition, owner-only; do not activate alongside legacy writers.
BEGIN;
CREATE FUNCTION private.qa_timer_candidate_transition(
 p_state jsonb,p_emp text,p_job text,p_assignment text,p_session text,p_request text,p_type text,
 p_expected_assignment jsonb,p_expected_session jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_reason text,p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO pg_catalog AS $f$
DECLARE prior jsonb; receipt jsonb; result jsonb; projected jsonb; readback jsonb; before_session jsonb; duplicate_event boolean; changed boolean;
BEGIN
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa66-emp-%' OR p_request IS NULL OR p_request NOT LIKE 'qa66-request-%' OR p_type IS NULL OR p_type NOT IN ('START','PAUSE','FINISH','STOP_ID001') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 duplicate_event:=FOUND;
 IF p_type='START' THEN
 receipt:=private.qa_timer_start_row_candidate(p_emp,p_job,p_assignment,p_session,p_request,p_expected_assignment,p_expected_open_sessions,p_expected_idle_assignments,p_client_at,p_device_id);
 changed:=NOT duplicate_event;
 ELSE
 SELECT record INTO before_session FROM private.qa_timer_session_records WHERE id=p_session AND record->>'emp'=p_emp;
 result:=private.qa_timer_stop_row_candidate(p_emp,p_job,p_assignment,p_session,p_request,p_type,p_expected_session,p_expected_assignment,p_reason,p_client_at,p_device_id);
 receipt:=result->'audit';
 changed:=NOT duplicate_event AND before_session IS NOT NULL AND before_session->>'end' IS NULL;
 END IF;
 projected:=p_state;
 IF changed THEN
 projected:=private.qa_timer_candidate_projection(p_state,receipt,result->'job_projection');
 END IF;
 readback:=private.qa_timer_read_compatible();
 RETURN jsonb_build_object('audit',receipt,'duplicate',duplicate_event,'changed',changed,'state',projected||jsonb_build_object('assign',readback->'assign','sessions',readback->'sessions','employeeTimeActionAudit',readback->'employeeTimeActionAudit'));
END $f$;
REVOKE ALL ON FUNCTION private.qa_timer_candidate_transition(jsonb,text,text,text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
