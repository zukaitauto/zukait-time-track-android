-- Private, revision-bound preparation for cutover. The existing workshop writer
-- retains authority while these rows are staged. Nothing routes writes here.
CREATE SCHEMA qa_b8;
REVOKE ALL ON SCHEMA qa_b8 FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE qa_b8.backfill_checkpoints (
 revision bigint PRIMARY KEY,
 other_sections jsonb NOT NULL,
 source_sha256 text NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE qa_b8.backfill_records (
 revision bigint NOT NULL REFERENCES qa_b8.backfill_checkpoints(revision),
 section text NOT NULL CHECK (section IN ('jobs','assign','sessions','employeeTimeActionAudit')),
 original_id text NOT NULL CHECK (btrim(original_id)<>''),
 position bigint NOT NULL CHECK (position>0),
 record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'),
 PRIMARY KEY (revision,section,original_id),
 UNIQUE (revision,section,position),
 CHECK ((record->>CASE WHEN section='jobs' THEN 'no' ELSE 'id' END) IS NOT DISTINCT FROM original_id)
);

CREATE FUNCTION qa_b8.reconstruct_snapshot(checkpoint_revision bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT c.other_sections || jsonb_object_agg(sections.name,coalesce(r.records,'[]'::jsonb))
 FROM qa_b8.backfill_checkpoints c
 CROSS JOIN (VALUES ('jobs'),('assign'),('sessions'),('employeeTimeActionAudit')) AS sections(name)
 LEFT JOIN LATERAL (
  SELECT jsonb_agg(record ORDER BY position) AS records
  FROM qa_b8.backfill_records
  WHERE revision=c.revision AND section=sections.name
 ) r ON true
 WHERE c.revision=checkpoint_revision
 GROUP BY c.revision,c.other_sections
$$;

CREATE FUNCTION qa_b8.stage_workshop_snapshot(expected_revision bigint) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 source_data jsonb;
 source_revision bigint;
 reconstructed jsonb;
 sections constant text[]:=ARRAY['jobs','assign','sessions','employeeTimeActionAudit'];
 source_hash text;
BEGIN
 -- Bind the capture and equality check to one current committed snapshot.
 -- Legacy writers can resume as soon as this transaction ends.
 SELECT revision,data INTO source_revision,source_data
 FROM public.workshop_state WHERE id='main' FOR SHARE;
 IF NOT FOUND OR source_revision IS DISTINCT FROM expected_revision
 THEN RAISE EXCEPTION 'b8_source_revision_changed'; END IF;
 IF jsonb_typeof(source_data) IS DISTINCT FROM 'object' OR EXISTS (
  SELECT FROM unnest(sections) s WHERE jsonb_typeof(source_data->s) IS DISTINCT FROM 'array'
 ) THEN RAISE EXCEPTION 'b8_invalid_source_sections'; END IF;

 source_hash:=encode(sha256(convert_to(source_data::text,'UTF8')),'hex');
 INSERT INTO qa_b8.backfill_checkpoints(revision,other_sections,source_sha256)
 VALUES(source_revision,source_data-sections,source_hash) ON CONFLICT(revision) DO NOTHING;
 IF FOUND THEN
  INSERT INTO qa_b8.backfill_records(revision,section,original_id,position,record)
  SELECT source_revision,s,
    r.record->>CASE WHEN s='jobs' THEN 'no' ELSE 'id' END,r.position,r.record
  FROM unnest(sections) s
  CROSS JOIN LATERAL jsonb_array_elements(source_data->s) WITH ORDINALITY r(record,position);
 END IF;

 reconstructed:=qa_b8.reconstruct_snapshot(source_revision);
 IF reconstructed IS DISTINCT FROM source_data OR NOT EXISTS (
  SELECT FROM qa_b8.backfill_checkpoints WHERE revision=source_revision AND source_sha256=source_hash
 ) THEN RAISE EXCEPTION 'b8_snapshot_reconciliation_failed'; END IF;
 RETURN jsonb_build_object('source_revision',source_revision,'exact_match',true,
  'jobs',jsonb_array_length(reconstructed->'jobs'),
  'assignments',jsonb_array_length(reconstructed->'assign'),
  'sessions',jsonb_array_length(reconstructed->'sessions'),
  'timer_audits',jsonb_array_length(reconstructed->'employeeTimeActionAudit'));
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA qa_b8 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA qa_b8 FROM PUBLIC, anon, authenticated, service_role;
