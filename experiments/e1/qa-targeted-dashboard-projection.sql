-- QA-only targeted employee dashboard projection. Does not write live tables.
BEGIN;
CREATE OR REPLACE FUNCTION private.qa_e1_employee_dashboard(p_emp text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE d jsonb; rev bigint; u jsonb; s jsonb; a jsonb; j jsonb; status text:='Available'; assignments jsonb;
BEGIN
 SELECT data,revision INTO STRICT d,rev FROM public.workshop_state WHERE id='main';
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE source_revision<>rev)
 OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE source_revision<>rev)
 OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE source_revision<>rev) THEN RAISE EXCEPTION 'stale_snapshot'; END IF;
 SELECT value INTO STRICT u FROM jsonb_array_elements(d->'users') WHERE value->>'id'=p_emp AND value->>'role'='Employee';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO assignments FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'completed' IS DISTINCT FROM 'true' AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT record INTO s FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'end' IS NULL ORDER BY (record->>'start')::bigint DESC,id DESC LIMIT 1;
 IF s IS NULL THEN
 SELECT record INTO s FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY (record->>'start')::bigint DESC,id DESC LIMIT 1;
 IF s->>'paused' IS DISTINCT FROM 'true' THEN s:=NULL; END IF;
 END IF;
 IF s IS NOT NULL THEN
 SELECT record INTO a FROM private.qa_timer_assignment_records WHERE id=s->>'assignmentId' AND record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF a IS NULL THEN
 SELECT record INTO a FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'job'=s->>'job' AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY coalesce((record->>'assignedAt')::bigint,0) DESC,id DESC LIMIT 1;
 END IF;
 IF s->>'job'='ID001' AND s->>'end' IS NULL THEN status:='ID001';
 ELSIF a IS NULL OR a->>'completed'='true' THEN s:=NULL;a:=NULL;
 ELSIF s->>'end' IS NOT NULL THEN status:='Paused';
 ELSIF s->>'overtime'='true' OR s->>'autoOvertime'='true' OR coalesce((s->>'overtimeStartedAt')::bigint,0)>0 THEN status:='Overtime';
 ELSE status:='Working'; END IF;
 END IF;
 IF s IS NOT NULL THEN SELECT value INTO j FROM jsonb_array_elements(d->'jobs') WHERE value->>'no'=s->>'job' LIMIT 1; END IF;
 RETURN jsonb_build_object('employee_id',p_emp,'status',status,'assignment_id',a->>'id','session_id',s->>'id','job_no',s->>'job','suggested_minutes',coalesce((a->>'suggested')::numeric,0),'vehicle',coalesce(j->>'vehicle',''),'registration',coalesce(j->>'reg',''),'assignments',assignments,'source_revision',rev,'preview_only',true);
END $fn$;
REVOKE ALL ON FUNCTION private.qa_e1_employee_dashboard(text) FROM public,anon,authenticated,service_role;
COMMIT;