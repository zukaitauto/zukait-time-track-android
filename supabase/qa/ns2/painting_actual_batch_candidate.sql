-- QA candidate: atomic Painting Actual/NIL batch through the existing stock authority.
-- Actual quantities are aggregated by material/brand; omitted reservations finalise at zero.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_batch(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_nil boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_actor text; v_fp text; v_prior public.zukait_stock_request_receipts%rowtype; l jsonb; pair record; rr record; remaining numeric; take numeric; i integer:=0; receipts jsonb:='[]'::jsonb; r jsonb; q numeric; rid uuid;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_job_card IS NULL OR trim(p_job_card)='' OR upper(trim(p_job_card))='ID001' OR p_nil IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF jsonb_array_length(p_lines)>100 THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE coalesce(x->>'materialId','')='' OR coalesce(x->>'brandId','')='' OR x->>'actualQuantity' IS NULL OR (x->>'actualQuantity')::numeric<0 OR x->>'actualQuantity' IN ('NaN','Infinity','-Infinity') OR (p_nil AND (x->>'actualQuantity')::numeric<>0)) THEN RAISE EXCEPTION 'INVALID_ACTUAL_LINE'; END IF;
 IF (SELECT count(DISTINCT (value->>'materialId',value->>'brandId')) FROM jsonb_array_elements(p_lines))<>jsonb_array_length(p_lines) THEN RAISE EXCEPTION 'DUPLICATE_MATERIAL_PAIR'; END IF;
 SELECT sc.user_id INTO v_actor FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF v_actor IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 v_fp:=pg_catalog.md5('PAINTING_ACTUAL_BATCH:'||jsonb_build_object('job',upper(trim(p_job_card)),'lines',p_lines,'nil',p_nil)::text);
 SELECT * INTO v_prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF v_prior.actor_id<>v_actor OR v_prior.action<>'PAINTING_ACTUAL_BATCH' OR v_prior.fingerprint<>v_fp THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN v_prior.result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-painting-job:'||upper(trim(p_job_card)),0));
 FOR pair IN
  SELECT material_id,brand_id FROM public.zukait_stock_reservations WHERE job_card=upper(trim(p_job_card)) AND status='reserved'
  UNION SELECT value->>'materialId',value->>'brandId' FROM jsonb_array_elements(p_lines)
  ORDER BY 1,2
 LOOP
  SELECT coalesce(sum((value->>'actualQuantity')::numeric),0) INTO remaining FROM jsonb_array_elements(p_lines) WHERE value->>'materialId'=pair.material_id AND value->>'brandId'=pair.brand_id;
  FOR rr IN SELECT id,reserved_qty,row_number() over(order by created_at,id) AS rn,count(*) over() AS cnt FROM public.zukait_stock_reservations WHERE job_card=upper(trim(p_job_card)) AND status='reserved' AND material_id=pair.material_id AND brand_id=pair.brand_id ORDER BY created_at,id LOOP
   take:=case when rr.rn=rr.cnt then remaining else least(remaining,rr.reserved_qty) end;
   i:=i+1;
   r:=public.zukait_stock_command(p_session_hash,p_request_id||'-actual-'||i,'FINALISE',jsonb_build_object('reservationId',rr.id,'actualQuantity',take));
   receipts:=receipts||jsonb_build_array(r);
   remaining:=remaining-take;
  END LOOP;
  IF remaining>0 THEN
   i:=i+1;
   r:=public.zukait_stock_painting_actual_only(p_session_hash,p_request_id||'-only-'||i,upper(trim(p_job_card)),pair.material_id,pair.brand_id,remaining);
   receipts:=receipts||jsonb_build_array(r);
  END IF;
 END LOOP;
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result) VALUES(p_request_id,v_actor,'PAINTING_ACTUAL_BATCH',v_fp,receipts);
 RETURN receipts;
END $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) TO service_role;

-- Commit the existing workshop Actual record and the shared stock movements together.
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
