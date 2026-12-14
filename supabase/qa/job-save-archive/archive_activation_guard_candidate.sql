-- Candidate only: install guard; activation is a separate administrator transaction.
BEGIN;
CREATE OR REPLACE FUNCTION private.assert_workshop_job_edit_archive()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE marker jsonb:=OLD.data->'jobEditArchive'; candidate jsonb:=NEW.data->'jobEditArchive';
BEGIN
 IF OLD.id <> 'main' THEN RETURN NEW; END IF;
 IF marker IS NULL THEN
  IF candidate IS NOT NULL THEN
   IF session_user <> 'postgres' OR current_user <> 'postgres'
      OR current_setting('zukait.archive_activation_revision',true) IS DISTINCT FROM OLD.revision::text
      OR NEW.revision <> OLD.revision+1
      OR candidate->>'snapshotRevision' IS DISTINCT FROM OLD.revision::text
      OR private.expand_job_edit_archive(NEW.data) IS DISTINCT FROM OLD.data
   THEN RAISE EXCEPTION 'job_edit_archive_activation_required'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF candidate IS DISTINCT FROM marker THEN RAISE EXCEPTION 'job_edit_archive_marker_changed'; END IF;
 IF NEW.data->'jobEdits' IS NOT DISTINCT FROM OLD.data->'jobEdits' THEN RETURN NEW; END IF;
 IF private.normalize_job_edit_archive_candidate(OLD.data,NEW.data) IS DISTINCT FROM NEW.data THEN
  RAISE EXCEPTION 'job_edit_archive_not_normalized';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.assert_workshop_job_edit_archive() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zukait_job_edit_archive_assertion ON public.workshop_state;
DROP TRIGGER IF EXISTS zz_job_edit_archive_guard ON public.workshop_state;
CREATE TRIGGER zz_job_edit_archive_guard BEFORE UPDATE ON public.workshop_state
FOR EACH ROW EXECUTE FUNCTION private.assert_workshop_job_edit_archive();
COMMIT;
