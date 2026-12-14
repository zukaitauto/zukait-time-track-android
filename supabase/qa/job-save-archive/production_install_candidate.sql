-- Production-derived installation candidate; does not activate archive.
-- Requires production baseline table and existing workshop schema.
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

-- Production-derived candidate; baseline md5 848a89eaff3a35dfce840cc2d8c75aea.
-- Preserve all existing estimate projection and identity checks.
CREATE OR REPLACE FUNCTION public.zukait_reception_vehicle_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare job_masters jsonb:='{}'::jsonb; r public.workshop_receptions; master jsonb; quotes jsonb;
 jobs jsonb; prior_jobs jsonb; linked_job_count bigint;
 estimate_counts jsonb; job_counts jsonb; prior_job_ids jsonb; has_estimates boolean;
 linked_estimate_ids text[]; stale_estimate_ids text[]; jobs_changed boolean:=false; quotes_changed boolean:=false;
begin
 if new.id<>'main' then return new; end if;
 jobs:=coalesce(new.data->'jobs','[]');
 quotes:=coalesce(new.data->'estimates','[]');
 if tg_op='UPDATE' then prior_jobs:=coalesce(old.data->'jobs','[]');else prior_jobs:='[]';end if;
 has_estimates:=new.data ? 'estimates';
 select coalesce(jsonb_object_agg(no,n),'{}') into job_counts from (select j->>'no' no,count(*) n from jsonb_array_elements(jobs) j where j->>'no' is not null group by 1) q;
 select coalesce(jsonb_object_agg(j->>'no',true),'{}') into prior_job_ids from jsonb_array_elements(prior_jobs) j where j->>'no' is not null;
 for r in select * from public.workshop_receptions where job_card is not null loop
  -- Do not let a stale full-state save unlink or remove a linked job.
  master:=public.zukait_reception_job_identity(r);
  linked_job_count:=coalesce((job_counts->>r.job_card)::bigint,0);
  if linked_job_count<>1 then raise exception 'reception_linked_job_required'; end if;
  job_masters:=job_masters||jsonb_build_object(r.job_card,master);
  jobs_changed:=true;
  if estimate_counts is null and exists (
    select 1 from public.workshop_reception_estimates q where q.rc_no=r.rc_no
  ) then
    -- Identity projection never changes estimate IDs, so reuse these counts for the whole save.
    select coalesce(jsonb_object_agg(estimate_id, occurrences),'{}'::jsonb)
      into estimate_counts
    from (
      select e->>'id' as estimate_id,count(*) as occurrences
      from jsonb_array_elements(quotes) e
      where e->>'id' is not null
      group by e->>'id'
    ) counts;
  end if;
  if estimate_counts is not null and exists (
    select 1 from public.workshop_reception_estimates q
    where q.rc_no=r.rc_no and coalesce(estimate_counts->>q.estimate_id,'0')<>'1'
  ) then raise exception 'reception_linked_estimate_required'; end if;
  if has_estimates and tg_op='UPDATE' and prior_job_ids ? r.job_card then
   select array_agg(q.estimate_id),array_agg(q.estimate_id) filter (where q.identity_snapshot is distinct from (select public.zukait_reception_identity(r.details,r.insurance_id)))
     into linked_estimate_ids,stale_estimate_ids
   from public.workshop_reception_estimates q where q.rc_no=r.rc_no;
   select coalesce(jsonb_agg(case when e->>'jobCard'=r.job_card or e->>'id'=any(linked_estimate_ids) then
     e||coalesce((select jsonb_object_agg(k,v) from jsonb_each(jsonb_build_object('receptionNo',r.rc_no,'customerName',master->>'customerName','mobile',master->>'mobile',
      'makeModel',master->>'vehicle','year',master->>'year','registration',master->>'reg',
      'vin',master->>'vin','claimNo',master->>'claimNo','insuranceCompany',master->>'insuranceCompany')) kv(k,v)
      where e ? k or e->>'id'=any(stale_estimate_ids)),'{}'::jsonb)
     else e end order by n),'[]') into quotes from jsonb_array_elements(quotes) with ordinality a(e,n);
   quotes_changed:=true;
  end if;
 end loop;
 if jobs_changed then
 select jsonb_agg(case when job_masters ? (j->>'no') then
 (j-array['vehicleMake','vehicleModel','modelYear','vehicleYear','model_year','vehicle_year','registration','registrationNo','registration_no','VIN','vinNumber','chassis','chassisNo','claimNumber','claim_no','claim','name','phone','customerMobile','insurance_company','job_type'])||(job_masters->(j->>'no')) else j end order by pos) into jobs
 from jsonb_array_elements(jobs) with ordinality a(j,pos);
 end if;
 if jobs_changed and new.data->'jobs' is distinct from jobs then new.data:=jsonb_set(new.data,'{jobs}',jobs);end if;
 if quotes_changed and new.data->'estimates' is distinct from quotes then new.data:=jsonb_set(new.data,'{estimates}',quotes);end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_v2(p_expected_revision bigint, p_data jsonb, p_changed_by text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_revision bigint;
  v_current jsonb;
  v_current_updated_at timestamptz;
  v_current_updated_by text;
  v_next bigint;
  v_item jsonb;
  v_ids text[];
  v_saved jsonb;
  v_consumables_delta jsonb;
  v_paint_delta jsonb;
  v_assignment_delta jsonb;
begin
  select revision, data, updated_at, updated_by
    into v_revision, v_current, v_current_updated_at, v_current_updated_by
    from public.workshop_state
   where id = 'main'
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing', 'revision', 0);
  end if;

  if v_revision <> p_expected_revision then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'revision', v_revision,
      'data', v_current
    );
  end if;

  p_data := private.normalize_job_edit_archive_candidate(v_current, p_data);

  -- An identical submission is not a new business revision. Keep CAS above this guard.
  v_next := v_revision;
  if v_current is distinct from coalesce(p_data, '{}'::jsonb) then
  if v_current->'consumables' is distinct from p_data->'consumables' then
    v_consumables_delta:=private.workshop_consumables_edit_delta(v_current,p_data);
  end if;
  if v_current->'paintPurchasing' is distinct from p_data->'paintPurchasing'
     or v_current->'paintCosting' is distinct from p_data->'paintCosting' then
    v_paint_delta:=private.workshop_paint_edit_delta(v_current,p_data);
  end if;
  -- Skip rebuilding the full JSON documents when neither assignment field changed.
  if jsonb_typeof(v_current) is distinct from 'object'
     or jsonb_typeof(p_data) is distinct from 'object'
     or v_current->'assign' is distinct from p_data->'assign'
     or v_current->'lastActions' is distinct from p_data->'lastActions' then
    if (v_current - array['assign','lastActions']) = (p_data - array['assign','lastActions']) then
      v_assignment_delta:=private.workshop_time_edit_delta(v_current,p_data);
    end if;
  end if;
  if v_consumables_delta is null and v_paint_delta is null and v_assignment_delta is null then
  insert into public.workshop_state_history(revision,data,updated_at,updated_by)
  values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
  on conflict (revision) do nothing;
  end if;

  v_next := v_revision + 1;

  update public.workshop_state
     set revision = v_next,
         data = coalesce(p_data, '{}'::jsonb),
         updated_at = now(),
         updated_by = p_changed_by
   where id = 'main' returning data into v_saved;

  if v_consumables_delta is not null then
    if v_saved is distinct from p_data then
      v_consumables_delta:=private.workshop_consumables_edit_delta(v_current,v_saved);
    end if;
    if v_consumables_delta is not null and
       private.undo_workshop_consumables_edit(v_saved,v_consumables_delta)=v_current then
      insert into private.workshop_time_edit_revision(prior_revision,prior_updated_at,prior_updated_by,delta)
      values(v_revision,v_current_updated_at,v_current_updated_by,jsonb_build_object('consumables',v_consumables_delta));
    else
  insert into public.workshop_state_history(revision,data,updated_at,updated_by)
  values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
  on conflict (revision) do nothing;
    end if;
  elsif v_paint_delta is not null then
    if v_saved is distinct from p_data then
      v_paint_delta:=private.workshop_paint_edit_delta(v_current,v_saved);
    end if;
    if v_paint_delta is not null and
       private.undo_workshop_paint_edit(v_saved,v_paint_delta)=v_current then
      insert into private.workshop_time_edit_revision(prior_revision,prior_updated_at,prior_updated_by,delta)
      values(v_revision,v_current_updated_at,v_current_updated_by,jsonb_build_object('paint',v_paint_delta));
    else
      insert into public.workshop_state_history(revision,data,updated_at,updated_by)
      values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
      on conflict (revision) do nothing;
    end if;
  elsif v_assignment_delta is not null then
    if v_saved is distinct from p_data then
      v_assignment_delta:=null;
      if (v_current - array['assign','lastActions']) = (v_saved - array['assign','lastActions']) then
        v_assignment_delta:=private.workshop_time_edit_delta(v_current,v_saved);
      end if;
    end if;
    if v_assignment_delta is not null and
       private.undo_workshop_time_edit(v_saved,v_assignment_delta)=v_current then
      insert into private.workshop_time_edit_revision(prior_revision,prior_updated_at,prior_updated_by,delta)
      values(v_revision,v_current_updated_at,v_current_updated_by,v_assignment_delta);
    else
      insert into public.workshop_state_history(revision,data,updated_at,updated_by)
      values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
      on conflict (revision) do nothing;
    end if;
  end if;

  end if;

  v_ids := array[]::text[];

  for v_item in
    select value from jsonb_array_elements(coalesce(p_live, '[]'::jsonb))
  loop
    if nullif(v_item->>'employee_id','') is null then
      continue;
    end if;

    v_ids := array_append(v_ids, v_item->>'employee_id');

    insert into public.workshop_live_status(
      employee_id, employee_name, department, status,
      job_no, assignment_id, session_id, session_start,
      suggested_minutes, vehicle, registration, overtime,
      state_revision, updated_at, updated_by
    ) values (
      v_item->>'employee_id',
      coalesce(v_item->>'employee_name', v_item->>'employee_id'),
      coalesce(v_item->>'department',''),
      case
        when v_item->>'status' in ('Available','Working','Paused','ID001','Overtime')
          then v_item->>'status'
        else 'Available'
      end,
      nullif(v_item->>'job_no',''),
      nullif(v_item->>'assignment_id',''),
      nullif(v_item->>'session_id',''),
      nullif(v_item->>'session_start','')::bigint,
      coalesce(nullif(v_item->>'suggested_minutes','')::numeric,0),
      coalesce(v_item->>'vehicle',''),
      coalesce(v_item->>'registration',''),
      coalesce((v_item->>'overtime')::boolean,false),
      v_next,
      now(),
      p_changed_by
    )
    on conflict (employee_id) do update set
      employee_name = excluded.employee_name,
      department = excluded.department,
      status = excluded.status,
      job_no = excluded.job_no,
      assignment_id = excluded.assignment_id,
      session_id = excluded.session_id,
      session_start = excluded.session_start,
      suggested_minutes = excluded.suggested_minutes,
      vehicle = excluded.vehicle,
      registration = excluded.registration,
      overtime = excluded.overtime,
      state_revision = excluded.state_revision,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
    where row(workshop_live_status.employee_name, workshop_live_status.department, workshop_live_status.status, workshop_live_status.job_no, workshop_live_status.assignment_id, workshop_live_status.session_id, workshop_live_status.session_start, workshop_live_status.suggested_minutes, workshop_live_status.vehicle, workshop_live_status.registration, workshop_live_status.overtime, workshop_live_status.state_revision, workshop_live_status.updated_by)
      is distinct from row(excluded.employee_name, excluded.department, excluded.status, excluded.job_no, excluded.assignment_id, excluded.session_id, excluded.session_start, excluded.suggested_minutes, excluded.vehicle, excluded.registration, excluded.overtime, excluded.state_revision, excluded.updated_by);
  end loop;

  if coalesce(array_length(v_ids,1),0) > 0 then
    delete from public.workshop_live_status
     where not (employee_id = any(v_ids));
  end if;

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$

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
