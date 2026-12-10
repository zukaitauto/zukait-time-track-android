-- QA candidate: atomic Painting Actual/NIL batch through the existing stock authority.
-- NIL requires explicit zero actual for every open reservation; no implicit stock deduction.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_batch(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_nil boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_actor text; v_fp text; v_prior public.zukait_stock_request_receipts%rowtype; l jsonb; i integer:=0; receipts jsonb:='[]'::jsonb; r jsonb; q numeric; rid uuid;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_job_card IS NULL OR trim(p_job_card)='' OR upper(trim(p_job_card))='ID001' OR p_nil IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF (SELECT count(DISTINCT value->>'reservationId') FROM jsonb_array_elements(p_lines))<>jsonb_array_length(p_lines) THEN RAISE EXCEPTION 'DUPLICATE_OR_MISSING_RESERVATION'; END IF;
 SELECT sc.user_id INTO v_actor FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF v_actor IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 v_fp:=pg_catalog.md5('PAINTING_ACTUAL_BATCH:'||jsonb_build_object('job',upper(trim(p_job_card)),'lines',p_lines,'nil',p_nil)::text);
 SELECT * INTO v_prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF v_prior.actor_id<>v_actor OR v_prior.action<>'PAINTING_ACTUAL_BATCH' OR v_prior.fingerprint<>v_fp THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN v_prior.result;
 END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(p_lines) ORDER BY value->>'materialId',value->>'brandId',value->>'reservationId' LOOP
  i:=i+1; rid:=(l->>'reservationId')::uuid; q:=(l->>'actualQuantity')::numeric;
  IF q IS NULL OR q<0 OR (p_nil AND q<>0) THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.zukait_stock_reservations WHERE id=rid AND job_card=upper(trim(p_job_card)) AND material_id=l->>'materialId' AND brand_id=l->>'brandId') THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  r:=public.zukait_stock_command(p_session_hash,p_request_id||'-actual-'||i,'FINALISE',jsonb_build_object('reservationId',rid,'actualQuantity',q));
  receipts:=receipts||jsonb_build_array(r);
 END LOOP;
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result) VALUES(p_request_id,v_actor,'PAINTING_ACTUAL_BATCH',v_fp,receipts);
 RETURN receipts;
END $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) TO service_role;
