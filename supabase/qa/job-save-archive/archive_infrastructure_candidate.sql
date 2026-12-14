-- Inactive archive infrastructure candidate; no activation or state mutation.
-- Requires existing private.workshop_job_edit_audit_baseline and dependency review.
BEGIN;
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
END $function$;

CREATE OR REPLACE FUNCTION private.job_edit_audit_all_page_from_state(p_data jsonb, p_revision bigint, p_before_position bigint, p_limit integer, p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE marker jsonb:=p_data->'jobEditArchive'; edits jsonb:=coalesce(p_data->'jobEdits','[]'::jsonb); prefix_count bigint:=0; source_revision bigint; n bigint; lo bigint; hi bigint; top_position bigint; bottom_position bigint; page_size integer:=greatest(1,least(coalesce(p_limit,50),100)); result jsonb;
BEGIN
 IF p_before_position IS NOT NULL AND (p_before_position<1 OR p_expected_revision IS NULL) THEN RETURN jsonb_build_object('ok',false,'code','invalid_audit_cursor'); END IF;
 IF p_expected_revision IS NOT NULL AND p_expected_revision<>p_revision THEN RETURN jsonb_build_object('ok',false,'code','audit_revision_changed','revision',p_revision); END IF;
 IF jsonb_typeof(edits)<>'array' THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
 IF marker IS NOT NULL THEN
  IF jsonb_typeof(marker)<>'object' OR coalesce(marker->>'snapshotRevision','') !~ '^[0-9]{1,15}$' OR coalesce(marker->>'prefixCount','') !~ '^[1-9][0-9]{0,14}$' THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
  source_revision:=(marker->>'snapshotRevision')::bigint; prefix_count:=(marker->>'prefixCount')::bigint;
  IF source_revision>p_revision THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
  SELECT count(*),min(position),max(position) INTO n,lo,hi FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=source_revision;
  IF n<>prefix_count OR lo<>1 OR hi<>prefix_count THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
 END IF;
 top_position:=least(prefix_count+jsonb_array_length(edits),coalesce(p_before_position-1,prefix_count+jsonb_array_length(edits)));
 bottom_position:=greatest(1,top_position-page_size+1);
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.audit_position DESC),'[]'::jsonb) INTO result FROM (
 SELECT position AS audit_position,payload FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=source_revision AND position BETWEEN bottom_position AND top_position
 UNION ALL SELECT pos AS audit_position,edits->((pos-prefix_count-1)::integer) AS payload FROM generate_series(greatest(bottom_position,prefix_count+1),top_position) pos
 ) q;
 RETURN jsonb_build_object('ok',true,'revision',p_revision,'rows',result,'next_position',CASE WHEN top_position>=bottom_position AND bottom_position>1 THEN bottom_position ELSE NULL END);
END;
$function$;

CREATE OR REPLACE FUNCTION private.job_edit_audit_page_from_state(p_data jsonb, p_revision bigint, p_job_no text, p_before_position bigint, p_limit integer, p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
 marker jsonb := p_data->'jobEditArchive';
 prefix_count bigint := 0;
 source_revision bigint;
 n bigint; lo bigint; hi bigint;
 page_size integer := greatest(1,least(coalesce(p_limit,50),100));
 response jsonb;
BEGIN
 IF p_job_no IS NULL OR btrim(p_job_no)='' OR (p_before_position IS NOT NULL AND (p_before_position<1 OR p_expected_revision IS NULL)) THEN
   RETURN jsonb_build_object('ok',false,'code','invalid_audit_cursor');
 END IF;
 IF p_expected_revision IS NOT NULL AND p_expected_revision<>p_revision THEN
   RETURN jsonb_build_object('ok',false,'code','audit_revision_changed','revision',p_revision);
 END IF;
 IF jsonb_typeof(coalesce(p_data->'jobEdits','[]'::jsonb)) <> 'array' THEN
   RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable');
 END IF;
 IF marker IS NOT NULL THEN
   IF jsonb_typeof(marker)<>'object' OR coalesce(marker->>'snapshotRevision','') !~ '^[0-9]{1,15}$'
      OR coalesce(marker->>'prefixCount','') !~ '^[1-9][0-9]{0,14}$' THEN
     RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable');
   END IF;
   source_revision:=(marker->>'snapshotRevision')::bigint;
   prefix_count:=(marker->>'prefixCount')::bigint;
   IF source_revision>p_revision THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
   SELECT count(*),min(position),max(position) INTO n,lo,hi FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=source_revision;
   IF n<>prefix_count OR lo<>1 OR hi<>prefix_count THEN RETURN jsonb_build_object('ok',false,'code','audit_history_unavailable'); END IF;
 END IF;
 WITH matched AS MATERIALIZED (
   SELECT q.audit_position,q.payload FROM (
     SELECT b.position AS audit_position,b.payload
     FROM private.workshop_job_edit_audit_baseline b
     WHERE source_revision IS NOT NULL AND b.snapshot_revision=source_revision AND b.job_no=p_job_no
     AND (p_before_position IS NULL OR b.position<p_before_position)
     UNION ALL
     SELECT prefix_count+e.pos AS audit_position,e.payload
     FROM jsonb_array_elements(coalesce(p_data->'jobEdits','[]'::jsonb)) WITH ORDINALITY e(payload,pos)
     WHERE coalesce(nullif(e.payload->>'job',''),e.payload#>>'{old,no}',e.payload#>>'{newValue,no}')=p_job_no
     AND (p_before_position IS NULL OR prefix_count+e.pos<p_before_position)
   ) q ORDER BY audit_position DESC LIMIT page_size+1
 ), page AS (
   SELECT * FROM matched ORDER BY audit_position DESC LIMIT page_size
 )
 SELECT jsonb_build_object('ok',true,'revision',p_revision,
   'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.audit_position DESC) FROM page p),'[]'::jsonb),
   'next_position',CASE WHEN (SELECT count(*) FROM matched)>page_size THEN (SELECT min(audit_position) FROM page) ELSE NULL END)
 INTO response;
 RETURN response;
END;
$function$;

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
$function$;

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
END $function$;

CREATE OR REPLACE FUNCTION public.zukait_job_edit_all_page(p_before_position bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_expected_revision bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT private.job_edit_audit_all_page_from_state(s.data,s.revision,p_before_position,p_limit,p_expected_revision) FROM public.workshop_state s WHERE s.id='main'),jsonb_build_object('ok',false,'code','workshop_state_missing'));
$function$;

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
END $function$;

CREATE OR REPLACE FUNCTION public.zukait_job_edit_current_page(p_job_no text, p_before_position bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_expected_revision bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT private.job_edit_audit_page_from_state(s.data,s.revision,p_job_no,p_before_position,p_limit,p_expected_revision)
 FROM public.workshop_state s WHERE s.id='main'),jsonb_build_object('ok',false,'code','workshop_state_missing'));
$function$;

CREATE OR REPLACE FUNCTION public.zukait_job_edit_legacy_current(p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT CASE WHEN revision<>p_expected_revision OR p_expected_revision IS NULL
   THEN jsonb_build_object('ok',false,'code','audit_revision_changed')
   WHEN NOT(data ? 'jobEditArchive') THEN jsonb_build_object('ok',false,'code','audit_history_unavailable')
   ELSE jsonb_build_object('ok',true,'revision',revision,'jobEdits',private.expand_job_edit_archive(data)->'jobEdits') END
 FROM public.workshop_state WHERE id='main'),jsonb_build_object('ok',false,'code','workshop_state_missing'));
$function$;
REVOKE ALL ON FUNCTION private.expand_job_edit_archive(p_state jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.expand_job_edit_archive(p_state jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.job_edit_audit_all_page_from_state(p_data jsonb, p_revision bigint, p_before_position bigint, p_limit integer, p_expected_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.job_edit_audit_all_page_from_state(p_data jsonb, p_revision bigint, p_before_position bigint, p_limit integer, p_expected_revision bigint) TO service_role;
REVOKE ALL ON FUNCTION private.job_edit_audit_page_from_state(p_data jsonb, p_revision bigint, p_job_no text, p_before_position bigint, p_limit integer, p_expected_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.job_edit_audit_page_from_state(p_data jsonb, p_revision bigint, p_job_no text, p_before_position bigint, p_limit integer, p_expected_revision bigint) TO service_role;
REVOKE ALL ON FUNCTION private.normalize_job_edit_archive_candidate(p_current jsonb, p_candidate jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.normalize_job_edit_archive_candidate(p_current jsonb, p_candidate jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.preview_compact_job_edit_archive(p_state jsonb, p_source_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.preview_compact_job_edit_archive(p_state jsonb, p_source_revision bigint) TO service_role;
REVOKE ALL ON FUNCTION public.zukait_job_edit_all_page(p_before_position bigint, p_limit integer, p_expected_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_job_edit_all_page(p_before_position bigint, p_limit integer, p_expected_revision bigint) TO service_role;
REVOKE ALL ON FUNCTION public.zukait_job_edit_archive_prefix(p_snapshot_revision bigint, p_prefix_count bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_job_edit_archive_prefix(p_snapshot_revision bigint, p_prefix_count bigint) TO service_role;
REVOKE ALL ON FUNCTION public.zukait_job_edit_current_page(p_job_no text, p_before_position bigint, p_limit integer, p_expected_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_job_edit_current_page(p_job_no text, p_before_position bigint, p_limit integer, p_expected_revision bigint) TO service_role;
REVOKE ALL ON FUNCTION public.zukait_job_edit_legacy_current(p_expected_revision bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_job_edit_legacy_current(p_expected_revision bigint) TO service_role;
COMMIT;
