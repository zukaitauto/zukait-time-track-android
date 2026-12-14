-- Run on QA only. The archive and all workshop writes are rolled back.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '12s';
DO $test$
DECLARE
  original public.workshop_state%ROWTYPE;
  expanded jsonb;
  compact jsonb;
  live jsonb;
  page jsonb;
  response jsonb;
  prefix_count integer;
  new_audit jsonb := '{"job":"STEP4-FIXTURE","reason":"QA tail"}';
BEGIN
  SELECT * INTO STRICT original FROM public.workshop_state WHERE id='main' FOR UPDATE;
  IF original.data ? 'jobEditArchive' OR jsonb_array_length(original.data->'jobEdits') < 2 THEN
    RAISE EXCEPTION 'Step 4 requires an inactive QA archive with at least two audit records';
  END IF;
  IF has_function_privilege('anon','public.zukait_job_edit_all_page(bigint,integer,bigint)','EXECUTE')
     OR has_function_privilege('authenticated','public.zukait_job_edit_current_page(text,bigint,integer,bigint)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.zukait_job_edit_all_page(bigint,integer,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'archive RPC permissions failed';
  END IF;

  prefix_count := jsonb_array_length(original.data->'jobEdits');
  INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
    SELECT original.revision,pos,coalesce(nullif(entry->>'job',''),entry#>>'{old,no}',entry#>>'{newValue,no}'),entry
    FROM jsonb_array_elements(original.data->'jobEdits') WITH ORDINALITY e(entry,pos);
  compact := original.data || jsonb_build_object(
    'jobEditArchive',jsonb_build_object('snapshotRevision',original.revision,'prefixCount',prefix_count),
    'jobEdits','[]'::jsonb
  );
  PERFORM set_config('zukait.archive_activation_revision',original.revision::text,true);
  UPDATE public.workshop_state SET revision=original.revision+1,data=compact WHERE id='main';

  -- The actual legacy snapshot writer normalizes a full prefix before updating.
  expanded := jsonb_set(original.data,'{jobEdits}',(original.data->'jobEdits')||jsonb_build_array(new_audit));
  response := public.zukait_commit_workshop_state_v2(original.revision+1,expanded,'QA-STEP4','[]');
  IF response->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'legacy full save failed'; END IF;
  SELECT data INTO live FROM public.workshop_state WHERE id='main';
  IF live IS DISTINCT FROM jsonb_set(compact,'{jobEdits}',jsonb_build_array(new_audit)) THEN
    RAISE EXCEPTION 'legacy save duplicated audit or changed a workshop section';
  END IF;

  page := public.zukait_job_edit_all_page(NULL,2,NULL);
  IF page#>'{rows,0,payload}' IS DISTINCT FROM new_audit
     OR page#>'{rows,1,payload}' IS DISTINCT FROM original.data->'jobEdits'->-1 THEN
    RAISE EXCEPTION 'history page did not cross the tail/archive boundary';
  END IF;
  page := public.zukait_job_edit_all_page((page->>'next_position')::bigint,100,original.revision+2);
  IF jsonb_array_length(page->'rows') IS DISTINCT FROM least(prefix_count-1,100) THEN
    RAISE EXCEPTION 'second page did not preserve audit multiplicity';
  END IF;
  page := public.zukait_job_edit_current_page('STEP4-FIXTURE',NULL,10,NULL);
  IF jsonb_array_length(page->'rows') IS DISTINCT FROM 1
     OR page#>'{rows,0,payload}' IS DISTINCT FROM new_audit THEN
    RAISE EXCEPTION 'job-scoped history failed';
  END IF;
  IF public.zukait_job_edit_all_page(2,2,original.revision+1)->>'code' IS DISTINCT FROM 'audit_revision_changed' THEN
    RAISE EXCEPTION 'stale history cursor accepted';
  END IF;

  BEGIN
    PERFORM public.zukait_commit_workshop_state_v2(original.revision+2,compact,'QA-STEP4','[]');
    RAISE EXCEPTION 'deleted tail was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'job_edit_archive_refresh_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.zukait_commit_workshop_state_v2(original.revision+2,jsonb_set(expanded,'{jobEdits,0}','{}'),'QA-STEP4','[]');
    RAISE EXCEPTION 'modified prefix was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'job_edit_archive_refresh_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.zukait_commit_workshop_state_v2(original.revision+2,
      jsonb_set(live,'{jobEdits}',(live->'jobEdits')||(original.data->'jobEdits')),'QA-STEP4','[]');
    RAISE EXCEPTION 'duplicated prefix was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'job_edit_archive_duplicate_prefix' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.workshop_state SET data=live-'jobEditArchive' WHERE id='main';
    RAISE EXCEPTION 'direct marker removal was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'job_edit_archive_marker_changed' THEN RAISE; END IF;
  END;
  IF public.zukait_job_edit_legacy_current(original.revision+2)->'jobEdits' IS DISTINCT FROM expanded->'jobEdits' THEN
    RAISE EXCEPTION 'historical reconstruction failed';
  END IF;
END
$test$;
ROLLBACK;
