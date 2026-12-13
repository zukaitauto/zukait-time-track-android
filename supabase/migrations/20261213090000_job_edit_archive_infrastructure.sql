-- Archive infrastructure only; does not activate compaction or rewrite workshop data.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE IF NOT EXISTS private.workshop_job_edit_audit_baseline (
 snapshot_revision bigint NOT NULL, position bigint NOT NULL, job_no text NOT NULL, payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_revision,position)
);
CREATE INDEX IF NOT EXISTS workshop_job_edit_audit_baseline_page_idx ON private.workshop_job_edit_audit_baseline(snapshot_revision,job_no,position DESC);
ALTER TABLE private.workshop_job_edit_audit_baseline ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.workshop_job_edit_audit_baseline FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.workshop_job_edit_audit_baseline TO service_role;
GRANT USAGE ON SCHEMA private TO service_role;
CREATE OR REPLACE FUNCTION private.expand_job_edit_archive(p_state jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE marker jsonb:=p_state->'jobEditArchive'; r bigint; n bigint; actual bigint; lo bigint; hi bigint; prefix jsonb;
BEGIN
 IF marker IS NULL THEN RETURN p_state; END IF;
 IF jsonb_typeof(marker) IS DISTINCT FROM 'object' OR coalesce(marker->>'snapshotRevision','') !~ '^[0-9]{1,15}$' OR coalesce(marker->>'prefixCount','') !~ '^[1-9][0-9]{0,14}$' OR jsonb_typeof(p_state->'jobEdits') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_archive_marker'; END IF;
 r:=(marker->>'snapshotRevision')::bigint;n:=(marker->>'prefixCount')::bigint;
 SELECT count(*),min(position),max(position),jsonb_agg(payload ORDER BY position) INTO actual,lo,hi,prefix FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=r;
 IF actual<>n OR lo<>1 OR hi<>n THEN RAISE EXCEPTION 'archive_incomplete'; END IF;
 RETURN jsonb_set(p_state-'jobEditArchive','{jobEdits}',prefix||(p_state->'jobEdits'));
END $function$
;

CREATE OR REPLACE FUNCTION private.normalize_job_edit_archive_candidate(p_current jsonb, p_candidate jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
 marker jsonb := p_current->'jobEditArchive';
 old_tail jsonb := coalesce(p_current->'jobEdits','[]'::jsonb);
 incoming jsonb := coalesce(p_candidate->'jobEdits','[]'::jsonb);
 prefix_count bigint; source_revision bigint; n bigint; lo bigint; hi bigint;
 archived_prefix jsonb; remainder jsonb;
BEGIN
 IF jsonb_typeof(p_current) IS DISTINCT FROM 'object' OR jsonb_typeof(p_candidate) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'job_edit_archive_invalid_state';
 END IF;
 IF marker IS NULL THEN
  IF p_candidate->'jobEditArchive' = marker AND incoming = old_tail THEN RETURN p_candidate; END IF;
 IF p_candidate ? 'jobEditArchive' THEN RAISE EXCEPTION 'job_edit_archive_marker_forbidden'; END IF;
  RETURN p_candidate;
 END IF;
 IF jsonb_typeof(marker) IS DISTINCT FROM 'object'
    OR coalesce(marker->>'snapshotRevision','') !~ '^[0-9]{1,15}$'
    OR coalesce(marker->>'prefixCount','') !~ '^[1-9][0-9]{0,14}$'
    OR jsonb_typeof(old_tail) IS DISTINCT FROM 'array'
    OR jsonb_typeof(incoming) IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'job_edit_archive_invalid_state';
 END IF;
 prefix_count := (marker->>'prefixCount')::bigint;
 source_revision := (marker->>'snapshotRevision')::bigint;
 SELECT count(*),min(position),max(position) INTO n,lo,hi
 FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=source_revision;
 IF n<>prefix_count OR lo<>1 OR hi<>prefix_count THEN RAISE EXCEPTION 'job_edit_archive_missing_prefix'; END IF;

 IF p_candidate->'jobEditArchive' = marker AND incoming = old_tail THEN RETURN p_candidate; END IF;
 IF p_candidate ? 'jobEditArchive' THEN
  IF p_candidate->'jobEditArchive' IS DISTINCT FROM marker THEN RAISE EXCEPTION 'job_edit_archive_marker_changed'; END IF;
  remainder := incoming;
 ELSE
  -- Legacy full snapshots may only be compacted when the original archived
  -- prefix is an exact ordered match, including multiplicity.
  IF jsonb_array_length(incoming)<prefix_count THEN RAISE EXCEPTION 'job_edit_archive_refresh_required'; END IF;
  IF EXISTS(SELECT 1 FROM private.workshop_job_edit_audit_baseline b
      WHERE b.snapshot_revision=source_revision
        AND incoming->((b.position-1)::integer) IS DISTINCT FROM b.payload)
  THEN RAISE EXCEPTION 'job_edit_archive_refresh_required'; END IF;
  SELECT coalesce(jsonb_agg(e.payload ORDER BY e.pos),'[]'::jsonb) INTO remainder
  FROM jsonb_array_elements(incoming) WITH ORDINALITY e(payload,pos) WHERE e.pos>prefix_count;
 END IF;

 -- A compact candidate must preserve every existing tail record in order.
 IF jsonb_array_length(remainder)<jsonb_array_length(old_tail)
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_tail) WITH ORDINALITY e(payload,pos)
     WHERE remainder->((e.pos-1)::integer) IS DISTINCT FROM e.payload)
 THEN RAISE EXCEPTION 'job_edit_archive_refresh_required'; END IF;

 -- Reject a reintroduced full prefix (or appended copy of it) with a marker.
 -- Never deduplicate individual equal-valued audit records.
 IF jsonb_array_length(remainder)-jsonb_array_length(old_tail)>=prefix_count THEN
   SELECT jsonb_agg(b.payload ORDER BY b.position) INTO archived_prefix
   FROM private.workshop_job_edit_audit_baseline b WHERE b.snapshot_revision=source_revision;
   IF EXISTS(SELECT 1 FROM generate_series(jsonb_array_length(old_tail),jsonb_array_length(remainder)-prefix_count) AS start(pos)
     WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(archived_prefix) WITH ORDINALITY e(payload,ord)
       WHERE remainder->((start.pos+e.ord-1)::integer) IS DISTINCT FROM e.payload))
   THEN RAISE EXCEPTION 'job_edit_archive_duplicate_prefix'; END IF;
 END IF;
 RETURN jsonb_set(jsonb_set(p_candidate,'{jobEdits}',remainder,true),'{jobEditArchive}',marker,true);
END;
$function$
;

CREATE OR REPLACE FUNCTION private.preview_compact_job_edit_archive(p_state jsonb, p_source_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE n bigint;lo bigint;hi bigint; tail jsonb; compact jsonb;
BEGIN
 IF p_state ? 'jobEditArchive' OR jsonb_typeof(p_state->'jobEdits') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_source_state'; END IF;
 SELECT count(*),min(position),max(position) INTO n,lo,hi FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=p_source_revision;
 IF n<1 OR lo<>1 OR hi<>n OR n>jsonb_array_length(p_state->'jobEdits') THEN RAISE EXCEPTION 'archive_incomplete'; END IF;
 IF EXISTS(SELECT 1 FROM private.workshop_job_edit_audit_baseline b WHERE snapshot_revision=p_source_revision AND b.payload IS DISTINCT FROM (p_state->'jobEdits')->((b.position-1)::integer)) THEN RAISE EXCEPTION 'archive_prefix_mismatch'; END IF;
 SELECT coalesce(jsonb_agg(e.payload ORDER BY e.pos),'[]'::jsonb) INTO tail FROM jsonb_array_elements(p_state->'jobEdits') WITH ORDINALITY e(payload,pos) WHERE pos>n;
 compact:=jsonb_set(jsonb_set(p_state,'{jobEdits}',tail),'{jobEditArchive}',jsonb_build_object('snapshotRevision',p_source_revision,'prefixCount',n));
 IF private.expand_job_edit_archive(compact) IS DISTINCT FROM p_state THEN RAISE EXCEPTION 'archive_round_trip_mismatch'; END IF;
 RETURN compact;
END $function$
;

CREATE OR REPLACE FUNCTION public.zukait_job_edit_archive_prefix(p_snapshot_revision bigint, p_prefix_count bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE n bigint; lo bigint; hi bigint; entries jsonb;
BEGIN
 IF p_snapshot_revision IS NULL OR p_snapshot_revision<0 OR p_prefix_count IS NULL OR p_prefix_count<1 THEN
  RETURN jsonb_build_object('ok',false,'code','invalid_archive_marker');
 END IF;
 SELECT count(*),min(position),max(position),jsonb_agg(payload ORDER BY position)
 INTO n,lo,hi,entries FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=p_snapshot_revision;
 IF n<>p_prefix_count OR lo<>1 OR hi<>p_prefix_count THEN
  RETURN jsonb_build_object('ok',false,'code','archive_incomplete');
 END IF;
 RETURN jsonb_build_object('ok',true,'snapshotRevision',p_snapshot_revision,'prefixCount',p_prefix_count,'entries',entries);
END $function$
;

CREATE OR REPLACE FUNCTION private.assert_workshop_job_edit_archive()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 marker jsonb := OLD.data->'jobEditArchive';
 candidate_marker jsonb := NEW.data->'jobEditArchive';
 normalized jsonb;
BEGIN
 IF OLD.id <> 'main' THEN RETURN NEW; END IF;
 IF marker IS NULL THEN
  -- Activation is a separately reviewed operation; until then forbid markers.
  IF candidate_marker IS NOT NULL THEN RAISE EXCEPTION 'job_edit_archive_activation_required'; END IF;
  RETURN NEW;
 END IF;
 IF candidate_marker IS DISTINCT FROM marker THEN RAISE EXCEPTION 'job_edit_archive_marker_changed'; END IF;
 IF NEW.data->'jobEdits' IS NOT DISTINCT FROM OLD.data->'jobEdits' THEN RETURN NEW; END IF;
 normalized:=private.normalize_job_edit_archive_candidate(OLD.data,NEW.data);
 IF normalized IS DISTINCT FROM NEW.data THEN RAISE EXCEPTION 'job_edit_archive_not_normalized'; END IF;
 RETURN NEW;
END;
$function$
;
REVOKE ALL ON FUNCTION private.expand_job_edit_archive(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.expand_job_edit_archive(jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.normalize_job_edit_archive_candidate(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.normalize_job_edit_archive_candidate(jsonb,jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.preview_compact_job_edit_archive(jsonb,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.preview_compact_job_edit_archive(jsonb,bigint) TO service_role;
REVOKE ALL ON FUNCTION public.zukait_job_edit_archive_prefix(bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zukait_job_edit_archive_prefix(bigint,bigint) TO service_role;
REVOKE ALL ON FUNCTION private.assert_workshop_job_edit_archive() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.assert_workshop_job_edit_archive() TO service_role;

-- Patch the existing authoritative CAS, rather than replacing its other behavior.
DO $install$
DECLARE d text; needle text:='  v_next := v_revision;'; patch text:='  p_data := private.normalize_job_edit_archive_candidate(v_current,coalesce(p_data,''{}''::jsonb));';
BEGIN
 SELECT pg_get_functiondef('public.zukait_commit_workshop_state_v2(bigint,jsonb,text,jsonb)'::regprocedure) INTO d;
 IF position(patch in d)=0 THEN
  IF position(needle in d)=0 THEN needle:='  v_next := v_revision + 1;'; END IF;
  IF position(needle in d)=0 OR position('for update' in lower(d))=0 OR position('v_current' in d)=0 THEN RAISE EXCEPTION 'archive_commit_prerequisite_missing'; END IF;
  -- Older CAS definitions capture history before v_next; normalize before that capture.
  IF position('  insert into public.workshop_state_history(revision,data,updated_at,updated_by)' in d)>0
     AND position('  insert into public.workshop_state_history(revision,data,updated_at,updated_by)' in d)<position(needle in d) THEN
   needle:='  insert into public.workshop_state_history(revision,data,updated_at,updated_by)';
  END IF;
  IF (length(d)-length(replace(d,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'archive_commit_anchor_ambiguous'; END IF;
  EXECUTE replace(d,needle,patch||chr(10)||needle);
 END IF;
END $install$;
DO $trigger$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass AND tgname='zukait_job_edit_archive_assertion' AND NOT tgisinternal) THEN
  CREATE TRIGGER zukait_job_edit_archive_assertion AFTER UPDATE OF data ON public.workshop_state FOR EACH ROW EXECUTE FUNCTION private.assert_workshop_job_edit_archive();
 END IF;
END $trigger$;
