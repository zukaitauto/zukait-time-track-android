-- Owner-only QA rehearsal on the reconciled records. The Workshop API has no
-- route here. Rehearse inside a transaction and roll it back on hosted QA.
CREATE TABLE qa_b8.row_head (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 revision bigint NOT NULL,
 source_revision bigint NOT NULL REFERENCES qa_b8.backfill_checkpoints(revision)
);
CREATE TABLE qa_b8.current_records (
 section text NOT NULL CHECK(section IN ('jobs','assign','sessions','employeeTimeActionAudit')),
 original_id text NOT NULL CHECK(btrim(original_id)<>''),
 position bigint NOT NULL CHECK(position>0),
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(section,original_id),
 UNIQUE(section,position),
 CHECK ((record->>CASE WHEN section='jobs' THEN 'no' ELSE 'id' END) IS NOT DISTINCT FROM original_id)
);
CREATE TABLE qa_b8.write_receipts (
 request_id uuid PRIMARY KEY,
 actor_id text NOT NULL,
 expected_revision bigint NOT NULL,
 revision bigint NOT NULL UNIQUE,
 changes jsonb NOT NULL,
 prior_rows jsonb NOT NULL
);

CREATE FUNCTION qa_b8.open_row_rehearsal(checkpoint bigint) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE source_data jsonb;
BEGIN
 SELECT data INTO source_data FROM public.workshop_state
 WHERE id='main' AND revision=checkpoint FOR SHARE;
 IF source_data IS NULL OR qa_b8.reconstruct_snapshot(checkpoint) IS DISTINCT FROM source_data THEN
  RAISE EXCEPTION 'b8_rehearsal_checkpoint_stale';
 END IF;
 INSERT INTO qa_b8.row_head(revision,source_revision) VALUES(checkpoint,checkpoint);
 INSERT INTO qa_b8.current_records
 SELECT section,original_id,position,record FROM qa_b8.backfill_records WHERE revision=checkpoint;
END $$;

-- Trusted mutation plans contain only affected domain rows. The revision lock
-- serializes commits and exact retries. Authorization and domain validation
-- remain the caller's responsibility, so this is never granted to API roles.
CREATE FUNCTION qa_b8.commit_row_rehearsal(
 req uuid, actor text, expected bigint, changes jsonb
) RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 head bigint; receipt qa_b8.write_receipts%ROWTYPE; delta jsonb;
 row_section text; row_id text; body jsonb; previous jsonb; before_rows jsonb:='[]';
BEGIN
 IF req IS NULL OR nullif(btrim(actor),'') IS NULL OR expected IS NULL
    OR jsonb_typeof(changes) IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'b8_invalid_row_request';
 END IF;
 IF jsonb_array_length(changes) NOT BETWEEN 1 AND 100 OR EXISTS (
   SELECT FROM jsonb_array_elements(changes) d GROUP BY d->>'section',d->>'id' HAVING count(*)>1
 ) THEN RAISE EXCEPTION 'b8_invalid_row_request'; END IF;
 SELECT revision INTO head FROM qa_b8.row_head WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_rehearsal_closed'; END IF;
 IF EXISTS (
  SELECT FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass AND tgname='b8_compatible_workshop_write'
 ) THEN RAISE EXCEPTION 'b8_compatibility_owns_writes'; END IF;
 SELECT * INTO receipt FROM qa_b8.write_receipts WHERE request_id=req;
 IF FOUND THEN
  IF receipt.actor_id IS DISTINCT FROM actor OR receipt.expected_revision IS DISTINCT FROM expected
     OR receipt.changes IS DISTINCT FROM changes THEN RAISE EXCEPTION 'b8_request_id_conflict'; END IF;
  RETURN receipt.revision;
 END IF;
 IF head<>expected THEN RAISE EXCEPTION 'b8_row_revision_conflict'; END IF;

 FOR delta IN SELECT value FROM jsonb_array_elements(changes) LOOP
  row_section:=delta->>'section'; row_id:=delta->>'id'; body:=delta->'record';
  IF row_section IS NULL OR row_section NOT IN ('jobs','assign','sessions','employeeTimeActionAudit')
     OR nullif(btrim(row_id),'') IS NULL OR jsonb_typeof(body) IS DISTINCT FROM 'object'
     OR (body->>CASE WHEN row_section='jobs' THEN 'no' ELSE 'id' END) IS DISTINCT FROM row_id THEN
    RAISE EXCEPTION 'b8_invalid_row_patch';
  END IF;
  SELECT record INTO previous FROM qa_b8.current_records
  WHERE section=row_section AND original_id=row_id;
  IF row_section='employeeTimeActionAudit' AND FOUND THEN RAISE EXCEPTION 'b8_audit_append_only'; END IF;
  before_rows:=before_rows||jsonb_build_array(jsonb_build_object('section',row_section,'id',row_id,'record',previous));
  IF previous IS NULL THEN
   INSERT INTO qa_b8.current_records
   SELECT row_section,row_id,coalesce(max(position),0)+1,body
   FROM qa_b8.current_records WHERE section=row_section;
  ELSE
   UPDATE qa_b8.current_records SET record=body WHERE section=row_section AND original_id=row_id;
  END IF;
 END LOOP;

 INSERT INTO qa_b8.write_receipts(request_id,actor_id,expected_revision,revision,changes,prior_rows)
 VALUES(req,actor,expected,head+1,changes,before_rows);
 UPDATE qa_b8.row_head SET revision=head+1 WHERE singleton;
 RETURN head+1;
END $$;

-- Reconstruct the latest committed domain rows and merge them with the
-- latest legacy-owned sections. Return a recovery document without writing it.
CREATE FUNCTION qa_b8.project_latest_recovery() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 h qa_b8.row_head%ROWTYPE; w record; staged jsonb; projected jsonb;
 sections constant text[]:=ARRAY['jobs','assign','sessions','employeeTimeActionAudit'];
BEGIN
 SELECT * INTO h FROM qa_b8.row_head WHERE singleton;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_rehearsal_closed'; END IF;
 SELECT revision,data INTO w FROM public.workshop_state WHERE id='main';
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_legacy_snapshot_missing'; END IF;
 staged:=qa_b8.reconstruct_snapshot(h.source_revision);
 IF EXISTS (SELECT FROM unnest(sections) s WHERE w.data->s IS DISTINCT FROM staged->s) THEN
  RAISE EXCEPTION 'b8_legacy_scope_changed';
 END IF;
 SELECT jsonb_object_agg(s.name,coalesce(r.records,'[]'::jsonb)) INTO projected
 FROM unnest(sections) s(name)
 LEFT JOIN LATERAL (
  SELECT jsonb_agg(record ORDER BY position) records FROM qa_b8.current_records WHERE section=s.name
 ) r ON true;
 RETURN jsonb_build_object('row_revision',h.revision,'legacy_revision',w.revision,
   'data',(w.data-sections)||projected);
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA qa_b8 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA qa_b8 FROM PUBLIC,anon,authenticated,service_role;
