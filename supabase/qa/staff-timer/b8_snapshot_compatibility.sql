-- Apply only together with the reconciled backfill and row-write rehearsal
-- schema. Activation is explicit, revision-bound and QA-only at this stage.
CREATE TABLE qa_b8.compatibility_events (
 legacy_revision bigint NOT NULL,
 section text NOT NULL,
 original_id text NOT NULL,
 before_position bigint,
 before_record jsonb,
 after_position bigint,
 after_record jsonb,
 PRIMARY KEY(legacy_revision,section,original_id)
);
REVOKE ALL ON qa_b8.compatibility_events FROM PUBLIC,anon,authenticated,service_role;

-- All application roles already pass through existing permission and workflow
-- checks before reaching this AFTER trigger. The database exception rolls
-- back the snapshot, rows, associated workflow writes and history together.
CREATE FUNCTION qa_b8.commit_snapshot_compatibility() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 section_name text;
 key_name text;
 prior_section jsonb;
 next_section jsonb;
 desired jsonb;
 source_matches boolean;
 sections constant text[]:=ARRAY['jobs','assign','sessions','employeeTimeActionAudit'];
BEGIN
 IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'b8_snapshot_replacement_forbidden' USING ERRCODE='55000'; END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR jsonb_typeof(NEW.data) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'b8_snapshot_replacement_forbidden' USING ERRCODE='55000'; END IF;
 IF OLD.id<>'main' THEN RETURN NEW; END IF;
 IF NOT EXISTS (SELECT FROM unnest(sections) s WHERE NEW.data->s IS DISTINCT FROM OLD.data->s)
 THEN RETURN NEW; END IF;
 IF NEW.revision IS NULL OR NEW.revision<=OLD.revision
 THEN RAISE EXCEPTION 'b8_snapshot_revision_not_advanced' USING ERRCODE='55000'; END IF;
 PERFORM 1 FROM qa_b8.row_head WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_compatibility_not_initialized' USING ERRCODE='55000'; END IF;

 FOREACH section_name IN ARRAY sections LOOP
  prior_section:=OLD.data->section_name;
  next_section:=NEW.data->section_name;
  IF prior_section IS NOT DISTINCT FROM next_section THEN CONTINUE; END IF;
  IF jsonb_typeof(next_section) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'b8_invalid_compatibility_section: %',section_name USING ERRCODE='55000'; END IF;
  key_name:=CASE WHEN section_name='jobs' THEN 'no' ELSE 'id' END;

  SELECT coalesce(jsonb_agg(record ORDER BY position),'[]')=prior_section INTO source_matches
  FROM qa_b8.current_records WHERE section=section_name;
  IF source_matches IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'b8_compatibility_previous_rows_differ: %',section_name USING ERRCODE='55000'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('original_id',record->>key_name,'position',position,'record',record)),'[]')
  INTO desired FROM jsonb_array_elements(next_section) WITH ORDINALITY n(record,position);
  IF EXISTS (
   SELECT FROM jsonb_to_recordset(desired) n(original_id text)
   GROUP BY original_id HAVING original_id IS NULL OR btrim(original_id)='' OR count(*)>1
  ) THEN RAISE EXCEPTION 'b8_compatibility_invalid_identity: %',section_name USING ERRCODE='55000'; END IF;

  INSERT INTO qa_b8.compatibility_events
  SELECT NEW.revision,section_name,coalesce(o.original_id,n.original_id),o.position,o.record,n.position,n.record
  FROM (SELECT original_id,position,record FROM qa_b8.current_records WHERE section=section_name) o
  FULL JOIN jsonb_to_recordset(desired) n(original_id text,position bigint,record jsonb) USING(original_id)
  WHERE (o.position,o.record) IS DISTINCT FROM (n.position,n.record);
  -- Preserve positional order even when existing positions swap. Prior
  -- versions remain in the append-only event rows in the same transaction.
  DELETE FROM qa_b8.current_records r USING qa_b8.compatibility_events d
  WHERE d.legacy_revision=NEW.revision AND d.section=section_name
    AND r.section=d.section AND r.original_id=d.original_id;
  INSERT INTO qa_b8.current_records(section,original_id,position,record)
  SELECT d.section,d.original_id,d.after_position,d.after_record FROM qa_b8.compatibility_events d
  WHERE d.legacy_revision=NEW.revision AND d.section=section_name AND d.after_position IS NOT NULL;

  IF (SELECT coalesce(jsonb_agg(record ORDER BY position),'[]') FROM qa_b8.current_records WHERE section=section_name)
     IS DISTINCT FROM next_section
  THEN RAISE EXCEPTION 'b8_compatibility_reconciliation_failed: %',section_name USING ERRCODE='55000'; END IF;
 END LOOP;
 UPDATE qa_b8.row_head SET revision=NEW.revision WHERE singleton;
 RETURN NEW;
END $$;

CREATE FUNCTION qa_b8.enable_snapshot_compatibility(checkpoint bigint) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 LOCK TABLE public.workshop_state IN ACCESS EXCLUSIVE MODE;
 PERFORM qa_b8.open_row_rehearsal(checkpoint);
 CREATE TRIGGER b8_compatible_workshop_write
 AFTER INSERT OR UPDATE OR DELETE ON public.workshop_state
 FOR EACH ROW EXECUTE FUNCTION qa_b8.commit_snapshot_compatibility();
 CREATE TRIGGER b8_compatible_workshop_truncate
 BEFORE TRUNCATE ON public.workshop_state
 FOR EACH STATEMENT EXECUTE FUNCTION qa_b8.commit_snapshot_compatibility();
END $$;
REVOKE ALL ON FUNCTION qa_b8.commit_snapshot_compatibility(),qa_b8.enable_snapshot_compatibility(bigint)
 FROM PUBLIC,anon,authenticated,service_role;

-- A compatibility rollback can leave the latest legacy document in place,
-- because every protected change was committed in the same transaction.
CREATE FUNCTION qa_b8.disable_snapshot_compatibility() RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE source_revision bigint; source_data jsonb;
BEGIN
 LOCK TABLE public.workshop_state IN ACCESS EXCLUSIVE MODE;
 SELECT revision,data INTO STRICT source_revision,source_data FROM public.workshop_state WHERE id='main';
 IF EXISTS (
  SELECT FROM unnest(ARRAY['jobs','assign','sessions','employeeTimeActionAudit']) s
  WHERE source_data->s IS DISTINCT FROM (
    SELECT coalesce(jsonb_agg(record ORDER BY position),'[]') FROM qa_b8.current_records WHERE section=s
  )
 ) THEN RAISE EXCEPTION 'b8_compatibility_rollback_not_reconciled'; END IF;
 DROP TRIGGER b8_compatible_workshop_write ON public.workshop_state;
 DROP TRIGGER b8_compatible_workshop_truncate ON public.workshop_state;
 RETURN source_revision;
END $$;
REVOKE ALL ON FUNCTION qa_b8.disable_snapshot_compatibility() FROM PUBLIC,anon,authenticated,service_role;
