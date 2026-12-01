-- QA ONLY. Never apply to production.
CREATE OR REPLACE FUNCTION public.qa_timer_start_validated(p_emp text,p_job text,p_assignment text,p_session text,p_request text,p_expected_assignment jsonb,p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog' AS $fn$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; r bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 SELECT * INTO STRICT a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF a.source_revision<>r OR a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 RETURN private.qa_timer_atomic_start_with_audit(p_emp,p_job,p_assignment,p_session,p_request,a.record_revision,p_client_at,p_device_id);
END $fn$;
REVOKE ALL ON FUNCTION public.qa_timer_start_validated(text,text,text,text,text,jsonb,double precision,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qa_timer_start_validated(text,text,text,text,text,jsonb,double precision,text) TO service_role;