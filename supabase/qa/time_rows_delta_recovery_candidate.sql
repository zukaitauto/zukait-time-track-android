-- Apply before enabling the isolated Edge candidate. The existing workshop
-- revision, history, and live-status triggers remain the shared authority.
CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_time_rows(
  p_expected_revision bigint, p_actor text, p_kind text, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  snapshot public.workshop_state%ROWTYPE;
  section text;
  delta jsonb;
  current_rows jsonb;
  next_data jsonb;
  allowed text[];
  trim_count integer;
  allocation_receipt jsonb;
  recovery_delta jsonb;
BEGIN
  IF p_kind = 'employee' THEN
    allowed := ARRAY['jobs','assign','sessions','employeeTimeActionAudit','lastActions'];
  ELSIF p_kind = 'allocation' THEN
    allowed := ARRAY['assign','additionalActions','suggestedEdits','cancelledAssignments','lastActions'];
  ELSE
    RETURN jsonb_build_object('ok',false,'code','invalid_time_kind');
  END IF;
  IF NOT EXISTS (
    SELECT FROM public.staff_credentials
    WHERE user_id = p_actor AND active
      AND ((p_kind='employee' AND role='Employee')
        OR (p_kind='allocation' AND role IN ('Manager','Supervisor')))
  ) THEN
    RETURN jsonb_build_object('ok',false,'code','time_permission_denied');
  END IF;
  SELECT * INTO snapshot FROM public.workshop_state WHERE id='main' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
  IF snapshot.revision IS DISTINCT FROM p_expected_revision THEN
    RETURN jsonb_build_object('ok',false,'code','conflict','revision',snapshot.revision);
  END IF;
  IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object' OR p_patch = '{}'::jsonb THEN
    RETURN jsonb_build_object('ok',false,'code','invalid_time_patch');
  END IF;
  IF p_kind='allocation' AND jsonb_typeof(p_patch->'additionalActions'->'append')='array' THEN
    FOR allocation_receipt IN
      SELECT value FROM jsonb_array_elements(p_patch->'additionalActions'->'append')
      WHERE value->'command'->>'operation'='ALLOCATE_NEW'
    LOOP
      IF allocation_receipt->>'by' IS DISTINCT FROM p_actor OR NOT EXISTS (
        SELECT FROM public.staff_credentials WHERE user_id=p_actor AND active AND role='Supervisor'
      ) OR NOT EXISTS (
        SELECT FROM public.staff_credentials
        WHERE user_id=allocation_receipt->>'emp' AND active AND role='Employee'
      ) THEN
        RETURN jsonb_build_object('ok',false,'code','time_permission_denied');
      END IF;
    END LOOP;
  END IF;
  next_data := snapshot.data;
  FOR section, delta IN SELECT key,value FROM jsonb_each(p_patch) LOOP
    IF NOT section = ANY(allowed) THEN
      RETURN jsonb_build_object('ok',false,'code','invalid_time_section');
    END IF;
    current_rows := nullif(next_data->section,'null'::jsonb);
    IF section = 'lastActions' THEN
      IF jsonb_typeof(delta) IS DISTINCT FROM 'object' OR delta - p_actor <> '{}'::jsonb THEN
        RETURN jsonb_build_object('ok',false,'code','invalid_time_patch');
      END IF;
      current_rows := coalesce(current_rows,'{}'::jsonb) || delta;
    ELSE
      current_rows := coalesce(current_rows,'[]'::jsonb);
      IF jsonb_typeof(current_rows) <> 'array'
         OR jsonb_typeof(delta->'replace') IS DISTINCT FROM 'object'
         OR jsonb_typeof(delta->'append') IS DISTINCT FROM 'array'
         OR coalesce(delta->>'trim','') !~ '^[0-9]{1,9}$' THEN
        RETURN jsonb_build_object('ok',false,'code','invalid_time_patch');
      END IF;
      trim_count := (delta->>'trim')::integer;
      IF trim_count > jsonb_array_length(current_rows)
         OR (trim_count <> 0 AND section <> 'employeeTimeActionAudit')
         OR EXISTS (
           SELECT FROM jsonb_each(delta->'replace') replacements(idx, row_data)
           WHERE CASE WHEN idx ~ '^(0|[1-9][0-9]{0,8})$' THEN
             idx::integer >= jsonb_array_length(current_rows)-trim_count
             OR jsonb_typeof(row_data) <> 'object'
             OR row_data->>(CASE WHEN section='jobs' THEN 'no' ELSE 'id' END)
                IS DISTINCT FROM (current_rows->(idx::integer+trim_count))->>(CASE WHEN section='jobs' THEN 'no' ELSE 'id' END)
           ELSE true END
         ) THEN
        RETURN jsonb_build_object('ok',false,'code','invalid_time_patch');
      END IF;
      SELECT coalesce(jsonb_agg(coalesce(delta->'replace'->(ord-trim_count-1)::text,value) ORDER BY ord),'[]')
        INTO current_rows
        FROM jsonb_array_elements(current_rows) WITH ORDINALITY AS rows(value,ord)
        WHERE ord > trim_count;
      current_rows := current_rows || (delta->'append');
    END IF;
    next_data := jsonb_set(next_data,ARRAY[section],current_rows,true);
  END LOOP;
  recovery_delta := private.workshop_time_edit_delta(snapshot.data,next_data);
  IF recovery_delta IS NOT NULL AND private.undo_workshop_time_edit(next_data,recovery_delta) IS NOT DISTINCT FROM snapshot.data THEN
    INSERT INTO private.workshop_time_edit_revision(prior_revision,prior_updated_at,prior_updated_by,delta)
      VALUES(snapshot.revision,snapshot.updated_at,snapshot.updated_by,recovery_delta);
  ELSE
  INSERT INTO public.workshop_state_history(revision,data,updated_at,updated_by)
    VALUES(snapshot.revision,snapshot.data,snapshot.updated_at,snapshot.updated_by)
    ON CONFLICT (revision) DO NOTHING;
  END IF;
  UPDATE public.workshop_state SET data=next_data, revision=snapshot.revision+1,
    updated_at=now(), updated_by=p_actor WHERE id='main';
  RETURN jsonb_build_object('ok',true,'revision',snapshot.revision+1);
END
$$;
REVOKE ALL ON FUNCTION public.zukait_commit_workshop_time_rows(bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_commit_workshop_time_rows(bigint,text,text,jsonb) TO service_role;
