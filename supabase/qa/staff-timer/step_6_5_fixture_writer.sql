CREATE OR REPLACE FUNCTION private.qa_timer_step65_fixture_start(
 p_emp text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog AS $f$
BEGIN
 -- Only explicitly reserved synthetic identifiers. No real employees or records.
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa65-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa65-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa65-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa65-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa65-request-%' THEN RAISE EXCEPTION 'qa65_fixture_only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 PERFORM 1 FROM public.workshop_state WHERE id='main' FOR SHARE;
 LOCK TABLE private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa65-assignment-%') OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa65-session-%') THEN RAISE EXCEPTION 'qa65_fixture_only'; END IF;
 RETURN private.qa_timer_start_id001_validated(p_emp,p_job,p_assignment,p_session,p_request,p_expected_assignment,p_expected_open_sessions,p_expected_idle_assignments,p_client_at,p_device_id);
END $f$;
REVOKE ALL ON FUNCTION private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;