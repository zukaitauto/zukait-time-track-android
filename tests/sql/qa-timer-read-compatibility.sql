-- QA-only snapshot reader; requires verified QA tables. Not a production migration.
CREATE OR REPLACE FUNCTION private.qa_timer_read_compatible()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE d jsonb; r bigint; reconstructed jsonb;
BEGIN
 SELECT data,revision INTO STRICT d,r FROM public.workshop_state WHERE id='main';
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>r) OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>r) THEN RAISE EXCEPTION 'QA timer snapshot stale'; END IF;
 IF (SELECT count(*) FROM private.qa_timer_assignment_records)<>jsonb_array_length(d->'assign') OR (SELECT count(*) FROM private.qa_timer_session_records)<>jsonb_array_length(d->'sessions') OR (SELECT count(*) FROM private.qa_timer_audit_records)<>jsonb_array_length(d->'employeeTimeActionAudit') THEN RAISE EXCEPTION 'QA timer snapshot count mismatch'; END IF;
 reconstructed:=d||jsonb_build_object(
 'assign',(SELECT coalesce(jsonb_agg(t.record ORDER BY x.pos),'[]'::jsonb) FROM jsonb_array_elements(d->'assign') WITH ORDINALITY x(v,pos) LEFT JOIN private.qa_timer_assignment_records t ON t.id=x.v->>'id'),
 'sessions',(SELECT coalesce(jsonb_agg(t.record ORDER BY x.pos),'[]'::jsonb) FROM jsonb_array_elements(d->'sessions') WITH ORDINALITY x(v,pos) LEFT JOIN private.qa_timer_session_records t ON t.id=x.v->>'id'),
 'employeeTimeActionAudit',(SELECT coalesce(jsonb_agg(t.record ORDER BY x.pos),'[]'::jsonb) FROM jsonb_array_elements(d->'employeeTimeActionAudit') WITH ORDINALITY x(v,pos) LEFT JOIN private.qa_timer_audit_records t ON t.request_id=x.v->>'id'));
 IF reconstructed IS DISTINCT FROM d THEN RAISE EXCEPTION 'QA timer snapshot parity mismatch'; END IF;
 RETURN reconstructed;
END $function$

REVOKE ALL ON FUNCTION private.qa_timer_read_compatible() FROM PUBLIC,anon,authenticated;
SELECT private.qa_timer_read_compatible()=data AS exact_parity FROM public.workshop_state WHERE id='main';
