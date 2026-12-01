-- QA ONLY. Never apply to production.
CREATE OR REPLACE FUNCTION public.qa_timer_start_validated_probe(p_emp text,p_job text,p_assignment text,p_session text,p_request text,p_expected_assignment jsonb,p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog' AS $fn$
DECLARE v_result jsonb; v_state jsonb;
BEGIN
 BEGIN
  v_result:=public.qa_timer_start_validated(p_emp,p_job,p_assignment,p_session,p_request,p_expected_assignment,p_client_at,p_device_id);
  v_state:=private.qa_timer_read_compatible();
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_state->'sessions') s WHERE s->>'id'=p_session AND s->>'emp'=p_emp) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_state->'employeeTimeActionAudit') a WHERE a=v_result) THEN RAISE EXCEPTION 'qa_timer_probe_readback_failed'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX032',MESSAGE='qa_timer_probe_rollback';
 EXCEPTION WHEN SQLSTATE 'ZX032' THEN NULL;
 END;
 RETURN jsonb_build_object('audit',v_result,'rolled_back',true);
END $fn$;
REVOKE ALL ON FUNCTION public.qa_timer_start_validated_probe(text,text,text,text,text,jsonb,double precision,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qa_timer_start_validated_probe(text,text,text,text,text,jsonb,double precision,text) TO service_role;