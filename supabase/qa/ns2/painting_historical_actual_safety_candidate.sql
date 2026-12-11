-- Interim QA safety candidate, not full historical Actual compatibility.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_atomic(
 p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_nil boolean,p_row jsonb,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; existing jsonb; j jsonb; row_data jsonb; stock jsonb; committed jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 c:=case when jsonb_typeof(w.data->'consumables')='object' then w.data->'consumables' else '{}'::jsonb end;
 IF jsonb_typeof(c->'actuals') IS DISTINCT FROM 'array' THEN c:=jsonb_set(c,'{actuals}','[]'::jsonb); END IF;
 SELECT x INTO existing FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x WHERE x->>'clientRequestId'=p_request_id;
 IF FOUND THEN
  IF existing->>'createdBy' IS DISTINCT FROM a OR existing->>'jobCard' IS DISTINCT FROM p_job_card
    OR existing->>'requestFingerprint' IS DISTINCT FROM p_row->>'requestFingerprint' THEN
   RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505';
  END IF;
  RETURN jsonb_build_object('ok',true,'receipt',existing,'revision',w.revision,'replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ACTUAL_REVISION_CONFLICT' USING errcode='40001'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]'::jsonb)) x WHERE x->>'no'=p_job_card;
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
    OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true' THEN
  RAISE EXCEPTION 'JOB_CARD_INELIGIBLE';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x
   WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'voided' IS DISTINCT FROM 'true') THEN
  RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(w.data->'pendingMaterialNil','[]'::jsonb)) x
   WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'kind'='consumables' AND x->>'active'='true') THEN
  RAISE EXCEPTION 'MATERIAL_NIL_ALREADY_MARKED';
 END IF;
 IF jsonb_typeof(p_row) IS DISTINCT FROM 'object' OR nullif(p_row->>'requestFingerprint','') IS NULL
 OR (SELECT coalesce(jsonb_agg(jsonb_build_object('materialId',x->'materialId','brandId',x->'brandId',
   'actualQuantity',x->'actualQuantity') ORDER BY position),'[]'::jsonb)
   FROM jsonb_array_elements(p_row->'lines') WITH ORDINALITY t(x,position)) IS DISTINCT FROM p_lines THEN
  RAISE EXCEPTION 'ACTUAL_LINES_MISMATCH';
 END IF;
 -- Receipt-free active issues need explicit historical reconciliation before stock finalisation.
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x
 WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true'
 AND jsonb_typeof(x->'stockReceipts') IS DISTINCT FROM 'array') THEN
  RAISE EXCEPTION 'HISTORICAL_ACTUAL_RECONCILIATION_REQUIRED';
 END IF;
 stock:=public.zukait_stock_painting_actual_batch(p_session_hash,p_request_id,p_job_card,p_lines,p_nil);
 row_data:=p_row||jsonb_build_object('id','actual-'||p_request_id,'clientRequestId',p_request_id,'jobCard',p_job_card,
  'department','Painting','locked',true,'createdBy',a,'nilActual',p_nil,'stockReceipts',stock);
 committed:=public.zukait_commit_workshop_state_sections(p_expected_revision=>w.revision,p_changed_by=>a,
  p_live=>'[]'::jsonb,p_sections=>jsonb_build_object('consumables',c||jsonb_build_object('actuals',
    coalesce(c->'actuals','[]'::jsonb)||jsonb_build_array(row_data))),p_removed=>ARRAY[]::text[]);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
  SELECT FROM public.workshop_state saved,
    jsonb_array_elements(saved.data->'consumables'->'actuals') actual
  WHERE saved.id='main' AND actual=row_data
 ) THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',row_data,'revision',committed->'revision');
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint) TO service_role;
