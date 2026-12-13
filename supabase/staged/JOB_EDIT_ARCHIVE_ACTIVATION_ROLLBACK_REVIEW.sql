-- REVIEW ONLY: do not deploy or execute against production without owner approval,
-- verified coherent backup, compatible backend deployment and maintenance window.
-- Installation defines owner-only functions; no activation is performed.
CREATE OR REPLACE FUNCTION private.activate_job_edit_archive_review(p_expected_revision bigint,p_prefix_count integer)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE s public.workshop_state; candidate jsonb; n bigint;
BEGIN
 LOCK TABLE public.workshop_state IN ACCESS EXCLUSIVE MODE;
 SELECT * INTO STRICT s FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF s.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'archive_revision_changed'; END IF;
 IF s.data ? 'jobEditArchive' OR jsonb_typeof(s.data->'jobEdits') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'archive_invalid_source'; END IF;
 IF p_prefix_count IS NULL OR p_prefix_count<1 OR p_prefix_count>jsonb_array_length(s.data->'jobEdits') THEN RAISE EXCEPTION 'archive_invalid_count'; END IF;
 IF EXISTS(SELECT 1 FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=s.revision) THEN RAISE EXCEPTION 'archive_baseline_exists'; END IF;
 INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
 SELECT s.revision,e.pos,coalesce(e.payload->>'job',''),e.payload FROM jsonb_array_elements(s.data->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE e.pos<=p_prefix_count;
 candidate:=private.preview_compact_job_edit_archive(s.data,s.revision);
 IF private.expand_job_edit_archive(candidate) IS DISTINCT FROM s.data THEN RAISE EXCEPTION 'archive_round_trip_failed'; END IF;
 INSERT INTO public.workshop_state_history(revision,data,updated_at,updated_by) VALUES(s.revision,s.data,s.updated_at,s.updated_by) ON CONFLICT(revision) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.workshop_state_history WHERE revision=s.revision AND data=s.data) THEN RAISE EXCEPTION 'archive_history_conflict'; END IF;
 ALTER TABLE public.workshop_state DISABLE TRIGGER zukait_job_edit_archive_assertion;
 UPDATE public.workshop_state SET data=candidate,revision=s.revision+1,updated_at=now(),updated_by='archive-activation' WHERE id='main';
 ALTER TABLE public.workshop_state ENABLE TRIGGER zukait_job_edit_archive_assertion;
 RETURN s.revision+1;
END $fn$;
CREATE OR REPLACE FUNCTION private.rollback_job_edit_archive_review(p_expected_revision bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE s public.workshop_state; candidate jsonb;
BEGIN
 LOCK TABLE public.workshop_state IN ACCESS EXCLUSIVE MODE;
 SELECT * INTO STRICT s FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF s.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'archive_revision_changed'; END IF;
 IF NOT (s.data ? 'jobEditArchive') THEN RAISE EXCEPTION 'archive_not_active'; END IF;
 candidate:=private.expand_job_edit_archive(s.data);
 IF candidate-'jobEdits' IS DISTINCT FROM s.data-'jobEdits'-'jobEditArchive' THEN RAISE EXCEPTION 'archive_rollback_changed_sections'; END IF;
 INSERT INTO public.workshop_state_history(revision,data,updated_at,updated_by) VALUES(s.revision,s.data,s.updated_at,s.updated_by) ON CONFLICT(revision) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.workshop_state_history WHERE revision=s.revision AND data=s.data) THEN RAISE EXCEPTION 'archive_history_conflict'; END IF;
 ALTER TABLE public.workshop_state DISABLE TRIGGER zukait_job_edit_archive_assertion;
 UPDATE public.workshop_state SET data=candidate,revision=s.revision+1,updated_at=now(),updated_by='archive-rollback' WHERE id='main';
 ALTER TABLE public.workshop_state ENABLE TRIGGER zukait_job_edit_archive_assertion;
 -- Retain the baseline indefinitely: historical compact snapshots still reference it.
 RETURN s.revision+1;
END $fn$;
REVOKE ALL ON FUNCTION private.activate_job_edit_archive_review(bigint,integer) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.rollback_job_edit_archive_review(bigint) FROM PUBLIC,anon,authenticated,service_role;
