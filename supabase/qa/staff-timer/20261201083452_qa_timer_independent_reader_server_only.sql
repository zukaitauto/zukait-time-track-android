-- QA ONLY: omqgkqknbdcnotabffek. Never apply to production.
-- Archived exact applied QA migration; deliberately outside automatic migrations.
CREATE OR REPLACE FUNCTION private.qa_timer_read_compatible() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'pg_catalog' AS $function$
DECLARE d jsonb; r bigint;
BEGIN
 SELECT data,revision INTO STRICT d,r FROM public.workshop_state WHERE id='main';
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>r) THEN RAISE EXCEPTION 'QA timer snapshot stale'; END IF;
 RETURN d||jsonb_build_object(
 'assign',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]'::jsonb) FROM private.qa_timer_assignment_records),
 'sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]'::jsonb) FROM private.qa_timer_session_records),
 'employeeTimeActionAudit',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,request_id),'[]'::jsonb) FROM private.qa_timer_audit_records));
END $function$;
REVOKE ALL ON FUNCTION private.qa_timer_read_compatible() FROM PUBLIC,anon,authenticated;
GRANT SELECT ON private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records TO service_role;
GRANT EXECUTE ON FUNCTION private.qa_timer_read_compatible() TO service_role;
CREATE OR REPLACE FUNCTION public.qa_timer_read_compatible() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'pg_catalog' AS $$ SELECT private.qa_timer_read_compatible() $$;
REVOKE ALL ON FUNCTION public.qa_timer_read_compatible() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qa_timer_read_compatible() TO service_role;
