-- QA-only E1 bridge: central trigger is the sole projection writer.
CREATE OR REPLACE FUNCTION private.qa_e1_commit_legacy_bridge(p_expected_revision bigint,p_candidate jsonb,p_changed_by text,p_live jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $function$
DECLARE d jsonb; rev bigint; result jsonb;
BEGIN
 SELECT data,revision INTO STRICT d,rev FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF rev IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'e1_stale_revision' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass AND tgname='zzz_qa_e1_central_snapshot_sync' AND tgenabled IN ('O','A')) THEN RAISE EXCEPTION 'e1_sync_trigger_required'; END IF;
 PERFORM private.qa_e1_assert_snapshot_parity();
 p_candidate:=private.normalize_job_edit_archive_candidate(d,p_candidate);
 result:=public.zukait_commit_workshop_state_v2(rev,p_candidate,p_changed_by,p_live);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'e1_legacy_commit_rejected'; END IF;
 IF private.qa_e1_assert_snapshot_parity() IS DISTINCT FROM (result->>'revision')::bigint THEN RAISE EXCEPTION 'e1_commit_parity_failed'; END IF;
 RETURN result||jsonb_build_object('projection_verified',true,'qa_bridge',true);
END $function$;