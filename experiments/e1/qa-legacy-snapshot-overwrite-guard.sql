-- QA-only, owner-invoked candidate guard; not a trigger or operational cutover.
-- Must be used under the same transaction as the legacy write when integrated.
BEGIN;
CREATE OR REPLACE FUNCTION private.qa_e1_assert_legacy_snapshot_safe(p_expected_revision bigint,p_candidate jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE baseline jsonb; projected jsonb; rev bigint; section text;
BEGIN
 IF jsonb_typeof(p_candidate) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'e1_invalid_snapshot' USING ERRCODE='22023'; END IF;
 SELECT data,revision INTO STRICT baseline,rev FROM public.workshop_state WHERE id='main' FOR SHARE;
 IF p_expected_revision IS DISTINCT FROM rev THEN RAISE EXCEPTION 'e1_stale_revision' USING ERRCODE='55000'; END IF;
 -- Freeze candidate writes until the calling transaction finishes.
 LOCK TABLE private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records IN SHARE MODE;
 projected:=private.qa_timer_read_compatible();
 FOREACH section IN ARRAY ARRAY['assign','sessions','employeeTimeActionAudit'] LOOP
  IF p_candidate->section IS DISTINCT FROM projected->section THEN
   RAISE EXCEPTION 'e1_legacy_overwrite_blocked: %',section USING ERRCODE='55000';
  END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION private.qa_e1_assert_legacy_snapshot_safe(bigint,jsonb) FROM public,anon,authenticated,service_role;
COMMIT;
