-- QA ONLY. Run using the QA database owner. Synthetic records are rolled back.
DO $test$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; baseline jsonb; before_state jsonb; after_state jsonb; result jsonb; suffix text:=gen_random_uuid()::text; sid text:='qa-test-session-'||suffix; rid text:='qa-test-request-'||suffix; aid text:='qa-test-assignment-'||suffix; eid text:='qa-test-employee-'||suffix;
BEGIN
 baseline:=private.qa_timer_read_compatible();
 IF baseline IS DISTINCT FROM (SELECT data FROM public.workshop_state WHERE id='main') THEN RAISE EXCEPTION 'initial parity failed'; END IF;
 IF NOT has_function_privilege('service_role','public.qa_timer_read_compatible()','execute') OR has_function_privilege('anon','public.qa_timer_read_compatible()','execute') OR has_function_privilege('authenticated','public.qa_timer_read_compatible()','execute') THEN RAISE EXCEPTION 'reader permission check failed'; END IF;
 BEGIN
 SELECT * INTO STRICT a FROM private.qa_timer_assignment_records LIMIT 1;
 INSERT INTO private.qa_timer_assignment_records(id,source_revision,record,record_position,record_revision) SELECT aid,a.source_revision,a.record||jsonb_build_object('id',aid,'emp',eid,'job','qa-test-job','completed',false,'cancelled',false),max(record_position)+1,1 FROM private.qa_timer_assignment_records;
 before_state:=private.qa_timer_read_compatible();
 result:=private.qa_timer_atomic_start(eid,'qa-test-job',aid,sid,rid,1);
 after_state:=private.qa_timer_read_compatible();
 IF jsonb_array_length(after_state->'sessions')<>jsonb_array_length(before_state->'sessions')+1 OR jsonb_array_length(after_state->'employeeTimeActionAudit')<>jsonb_array_length(before_state->'employeeTimeActionAudit')+1 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(after_state->'sessions') x WHERE x->>'id'=sid) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(after_state->'employeeTimeActionAudit') x WHERE x->>'id'=rid) OR (after_state-'sessions'-'employeeTimeActionAudit') IS DISTINCT FROM (before_state-'sessions'-'employeeTimeActionAudit') OR (SELECT data FROM public.workshop_state WHERE id='main') IS DISTINCT FROM baseline THEN RAISE EXCEPTION 'reader test failed'; END IF;
 RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='test rollback';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
 IF private.qa_timer_read_compatible() IS DISTINCT FROM baseline THEN RAISE EXCEPTION 'rollback failed'; END IF;
END $test$;
SELECT 'independent_start_reader_and_rollback_passed' AS result;
