-- QA candidate: atomic Painting Actual/NIL batch through the existing stock authority.
-- NIL requires explicit zero actual for every open reservation; no implicit stock deduction.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_batch(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_nil boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE l jsonb; i integer:=0; receipts jsonb:='[]'::jsonb; r jsonb; q numeric; rid uuid;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_job_card IS NULL OR trim(p_job_card)='' OR upper(trim(p_job_card))='ID001' OR p_nil IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL_BATCH'; END IF;
 IF (SELECT count(DISTINCT value->>'reservationId') FROM jsonb_array_elements(p_lines))<>jsonb_array_length(p_lines) THEN RAISE EXCEPTION 'DUPLICATE_OR_MISSING_RESERVATION'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  i:=i+1; rid:=(l->>'reservationId')::uuid; q:=(l->>'actualQuantity')::numeric;
  IF q IS NULL OR q<0 OR (p_nil AND q<>0) THEN RAISE EXCEPTION 'INVALID_PAINTING_ACTUAL'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.zukait_stock_reservations WHERE id=rid AND job_card=upper(trim(p_job_card)) AND material_id=l->>'materialId' AND brand_id=l->>'brandId') THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  r:=public.zukait_stock_command(p_session_hash,p_request_id||'-actual-'||i,'FINALISE',jsonb_build_object('reservationId',rid,'actualQuantity',q));
  receipts:=receipts||jsonb_build_array(r);
 END LOOP;
 RETURN receipts;
END $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean) TO service_role;
