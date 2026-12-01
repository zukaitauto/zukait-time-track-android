-- QA ONLY. Archived applied migration. Never apply to production.
CREATE OR REPLACE FUNCTION private.qa_timer_atomic_start_with_audit(p_emp text,p_job text,p_assignment text,p_session text,p_request text,p_revision bigint,p_client_at double precision,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog' AS $fn$
DECLARE prior jsonb; audit jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 audit:=private.qa_timer_atomic_start(p_emp,p_job,p_assignment,p_session,p_request,p_revision);
 IF prior IS NOT NULL THEN RETURN audit; END IF;
 audit:=audit||jsonb_build_object('clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'deviceId',left(coalesce(p_device_id,''),160));
 UPDATE private.qa_timer_audit_records SET record=audit WHERE request_id=p_request;
 RETURN audit;
END $fn$;
REVOKE ALL ON FUNCTION private.qa_timer_atomic_start_with_audit(text,text,text,text,text,bigint,double precision,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.qa_timer_atomic_start_with_audit(text,text,text,text,text,bigint,double precision,text) TO service_role;
GRANT EXECUTE ON FUNCTION private.qa_timer_atomic_start(text,text,text,text,text,bigint) TO service_role;
GRANT UPDATE ON private.qa_timer_assignment_records TO service_role;
GRANT INSERT ON private.qa_timer_session_records,private.qa_timer_audit_records TO service_role;
GRANT UPDATE ON private.qa_timer_audit_records TO service_role;
