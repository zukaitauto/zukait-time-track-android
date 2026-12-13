-- Disposable PostgreSQL rehearsal only.
BEGIN;
\i supabase/staged/JOB_EDIT_ARCHIVE_ACTIVATION_ROLLBACK_REVIEW.sql
\i supabase/qa/job-edits-synthetic-fixture.sql
UPDATE public.workshop_state SET data=jsonb_set(data,'{jobEdits}',(SELECT jsonb_agg(payload ORDER BY position) FROM qa_job_edits_fixture)),revision=revision+1 WHERE id='main';
DO $test$
DECLARE s public.workshop_state; cur public.workshop_state; expected jsonb; candidate jsonb; result jsonb; activated bigint; rolled bigint; edit jsonb:='{"job":"QA-ROLLBACK","operation":"JOB_CARD_EDIT","by":"QA","at":1}';
BEGIN
 SELECT * INTO STRICT s FROM public.workshop_state WHERE id='main';
 IF has_function_privilege('service_role','private.activate_job_edit_archive_review(bigint,integer)','EXECUTE') OR has_function_privilege('service_role','private.rollback_job_edit_archive_review(bigint)','EXECUTE') THEN RAISE EXCEPTION 'operator permissions exposed'; END IF;
 BEGIN
  PERFORM private.activate_job_edit_archive_review(s.revision-1,13871);
  RAISE EXCEPTION 'stale activation accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'archive_revision_changed' THEN RAISE; END IF; END;
 activated:=private.activate_job_edit_archive_review(s.revision,13871);
 SELECT * INTO STRICT cur FROM public.workshop_state WHERE id='main';
 IF cur.revision<>activated OR private.expand_job_edit_archive(cur.data) IS DISTINCT FROM s.data OR jsonb_array_length(cur.data->'jobEdits')<>100 THEN RAISE EXCEPTION 'activation mismatch'; END IF;
 BEGIN
  PERFORM private.activate_job_edit_archive_review(cur.revision,13871);
  RAISE EXCEPTION 'duplicate activation accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'archive_invalid_source' THEN RAISE; END IF; END;
 candidate:=jsonb_set(jsonb_set(cur.data,'{expenses}','[{"id":"QA-ROLLBACK-EXPENSE","amount":42}]'),'{jobEdits}',(cur.data->'jobEdits')||jsonb_build_array(edit));
 result:=public.zukait_commit_workshop_state_v2(cur.revision,candidate,'QA-ROLLBACK','[]');
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'post-activation write rejected %',result; END IF;
 SELECT * INTO STRICT cur FROM public.workshop_state WHERE id='main';
 expected:=private.expand_job_edit_archive(cur.data);
 BEGIN
  PERFORM private.rollback_job_edit_archive_review(activated);
  RAISE EXCEPTION 'stale rollback accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'archive_revision_changed' THEN RAISE; END IF; END;
 rolled:=private.rollback_job_edit_archive_review(cur.revision);
 IF NOT EXISTS(SELECT 1 FROM public.workshop_state WHERE id='main' AND revision=rolled AND data=expected AND NOT(data?'jobEditArchive')) THEN RAISE EXCEPTION 'rollback lost data'; END IF;
 IF jsonb_array_length(expected->'jobEdits')<>13972 OR expected->'expenses' IS DISTINCT FROM '[{"id":"QA-ROLLBACK-EXPENSE","amount":42}]'::jsonb THEN RAISE EXCEPTION 'post-activation transactions lost'; END IF;
 IF (SELECT count(*) FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=s.revision)<>13871 THEN RAISE EXCEPTION 'baseline lost'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.workshop_state_history WHERE revision=cur.revision AND private.expand_job_edit_archive(data)=expected) THEN RAISE EXCEPTION 'historical compact recovery failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass AND tgname='zukait_job_edit_archive_assertion' AND tgenabled='O') THEN RAISE EXCEPTION 'archive guard disabled'; END IF;
 RAISE NOTICE 'PASS 13871 archived / 100 retained; activation and rollback rehearsal: exact recovery, stale rejection, duplicate protection, post-activation writes and historical baseline retained';
END $test$;
ROLLBACK;
