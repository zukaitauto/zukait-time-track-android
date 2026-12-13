-- Staged, owner-only archive rotation. No activation or scheduling on install.
-- Historical markers read their immutable prefix of the same append-only stream.
BEGIN;
DO $migration$
DECLARE sig text; d text; old_text text; new_text text;
BEGIN
 FOREACH sig IN ARRAY ARRAY['private.expand_job_edit_archive(jsonb)','private.normalize_job_edit_archive_candidate(jsonb,jsonb)','public.zukait_job_edit_archive_prefix(bigint,bigint)'] LOOP
  d:=pg_get_functiondef(sig::regprocedure);
  IF sig LIKE 'private.expand%' THEN
   old_text:='WHERE snapshot_revision=r;';
   new_text:='WHERE snapshot_revision=r AND position<=n;';
   -- n is the requested prefix length here.
  ELSIF sig LIKE 'private.normalize%' THEN
   old_text:='WHERE snapshot_revision=source_revision;';
   new_text:='WHERE snapshot_revision=source_revision AND position<=prefix_count;';
  ELSE
   old_text:='WHERE snapshot_revision=p_snapshot_revision;';
   new_text:='WHERE snapshot_revision=p_snapshot_revision AND position<=p_prefix_count;';
  END IF;
  IF position(new_text in d)=0 THEN
   IF (length(d)-length(replace(d,old_text,'')))/length(old_text)<>1 THEN RAISE EXCEPTION 'archive_rotation_reader_drift: %',sig; END IF;
   d:=replace(d,old_text,new_text);
  END IF;
  IF sig LIKE 'private.normalize%' THEN
   old_text:='WHERE b.snapshot_revision=source_revision'; new_text:='WHERE b.snapshot_revision=source_revision AND b.position<=prefix_count';
   IF position(new_text in d)=0 THEN
    IF (length(d)-length(replace(d,old_text,'')))/length(old_text)<>2 THEN RAISE EXCEPTION 'archive_rotation_normalizer_drift'; END IF;
    d:=replace(d,old_text,new_text);
   END IF;
  END IF;
  EXECUTE d;
 END LOOP;
END $migration$;
CREATE OR REPLACE FUNCTION private.rotate_job_edit_archive_review(p_expected_revision bigint,p_keep integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE s public.workshop_state; marker jsonb; r bigint; n bigint; moved integer; candidate jsonb; tail jsonb; actual bigint; hi bigint;
BEGIN
 IF p_keep IS NULL OR p_keep<1 OR p_keep>1000 THEN RAISE EXCEPTION 'archive_invalid_keep'; END IF;
 LOCK TABLE public.workshop_state IN ACCESS EXCLUSIVE MODE;
 SELECT * INTO STRICT s FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF s.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'archive_revision_changed'; END IF;
 marker:=s.data->'jobEditArchive';
 IF marker IS NULL OR jsonb_typeof(s.data->'jobEdits') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'archive_not_active'; END IF;
 r:=(marker->>'snapshotRevision')::bigint; n:=(marker->>'prefixCount')::bigint;
 PERFORM private.expand_job_edit_archive(s.data);
 moved:=greatest(0,jsonb_array_length(s.data->'jobEdits')-p_keep);
 IF moved=0 THEN RETURN jsonb_build_object('ok',true,'unchanged',true,'revision',s.revision,'moved',0); END IF;
 SELECT count(*),max(position) INTO actual,hi FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=r;
 IF actual<>n OR hi<>n THEN RAISE EXCEPTION 'archive_stream_head_mismatch'; END IF;
 INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
 SELECT r,n+e.pos,coalesce(e.payload->>'job',''),e.payload FROM jsonb_array_elements(s.data->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE e.pos<=moved;
 SELECT coalesce(jsonb_agg(e.payload ORDER BY e.pos),'[]') INTO tail FROM jsonb_array_elements(s.data->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE e.pos>moved;
 candidate:=jsonb_set(jsonb_set(s.data,'{jobEdits}',tail),'{jobEditArchive,prefixCount}',to_jsonb(n+moved));
 IF private.expand_job_edit_archive(candidate) IS DISTINCT FROM private.expand_job_edit_archive(s.data) THEN RAISE EXCEPTION 'archive_rotation_round_trip_failed'; END IF;
 INSERT INTO public.workshop_state_history(revision,data,updated_at,updated_by) VALUES(s.revision,s.data,s.updated_at,s.updated_by) ON CONFLICT(revision) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.workshop_state_history WHERE revision=s.revision AND data=s.data) THEN RAISE EXCEPTION 'archive_history_conflict'; END IF;
 ALTER TABLE public.workshop_state DISABLE TRIGGER zukait_job_edit_archive_assertion;
 UPDATE public.workshop_state SET data=candidate,revision=s.revision+1,updated_at=now(),updated_by='archive-rotation' WHERE id='main';
 ALTER TABLE public.workshop_state ENABLE TRIGGER zukait_job_edit_archive_assertion;
 RETURN jsonb_build_object('ok',true,'revision',s.revision+1,'moved',moved,'prefixCount',n+moved);
END $fn$;
REVOKE ALL ON FUNCTION private.rotate_job_edit_archive_review(bigint,integer) FROM PUBLIC,anon,authenticated,service_role;
-- Rotate within the same authoritative write, only after the existing
-- assertion trigger has validated the unrotated candidate. No scheduler,
-- extra revision, full archive copy or separate maintenance transaction.
CREATE OR REPLACE FUNCTION private.rotate_job_edit_archive_on_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE marker jsonb; r bigint; n bigint; moved integer; actual bigint; hi bigint; tail jsonb;
BEGIN
 IF NEW.id<>'main' OR OLD.data->'jobEditArchive' IS NULL OR NEW.data->'jobEditArchive' IS DISTINCT FROM OLD.data->'jobEditArchive' THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.data->'jobEdits') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'archive_invalid_tail'; END IF;
 -- Batch rotation to avoid archive work for every individual edit.
 IF jsonb_array_length(NEW.data->'jobEdits')<200 THEN RETURN NEW; END IF;
 PERFORM private.normalize_job_edit_archive_candidate(OLD.data,NEW.data);
 marker:=NEW.data->'jobEditArchive'; r:=(marker->>'snapshotRevision')::bigint; n:=(marker->>'prefixCount')::bigint;
 moved:=jsonb_array_length(NEW.data->'jobEdits')-100;
 SELECT count(*),max(position) INTO actual,hi FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=r;
 IF actual<>n OR hi<>n THEN RAISE EXCEPTION 'archive_stream_head_mismatch'; END IF;
 INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
 SELECT r,n+e.pos,coalesce(e.payload->>'job',''),e.payload FROM jsonb_array_elements(NEW.data->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE e.pos<=moved;
 SELECT coalesce(jsonb_agg(e.payload ORDER BY e.pos),'[]') INTO tail FROM jsonb_array_elements(NEW.data->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE e.pos>moved;
 NEW.data:=jsonb_set(jsonb_set(NEW.data,'{jobEdits}',tail),'{jobEditArchive,prefixCount}',to_jsonb(n+moved));
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.rotate_job_edit_archive_on_write() FROM PUBLIC,anon,authenticated,service_role;
-- Explicit enablement is deferred until return-value/CAS and history
-- compatibility are verified. A BEFORE trigger would change NEW.data,
-- while some existing commands verify the original candidate exactly.
-- Therefore install no trigger in this review file.
COMMIT;
