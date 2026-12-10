-- QA candidate: atomic Painting reservation batch; no client activation.
-- Each line has a stable request suffix and either a new reservation or an existing one.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_reserve_batch(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE l jsonb; i integer:=0; receipts jsonb:='[]'::jsonb; r jsonb; op text; d jsonb;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_job_card IS NULL OR trim(p_job_card)='' OR upper(trim(p_job_card))='ID001' OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PAINTING_BATCH'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_PAINTING_BATCH'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  i:=i+1;
  IF l->>'reservationId' IS NULL THEN
   op:='RESERVE'; d:=jsonb_build_object('materialId',l->>'materialId','brandId',l->>'brandId','jobCard',upper(trim(p_job_card)),'quantity',l->'quantity');
  ELSE
   IF NOT EXISTS(SELECT 1 FROM public.zukait_stock_reservations WHERE id=(l->>'reservationId')::uuid AND job_card=upper(trim(p_job_card)) AND material_id=l->>'materialId' AND brand_id=l->>'brandId') THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
   op:='CHANGE'; d:=jsonb_build_object('reservationId',l->>'reservationId','quantity',l->'quantity');
  END IF;
  r:=public.zukait_stock_command(p_session_hash,p_request_id||'-line-'||i,op,d);
  receipts:=receipts||jsonb_build_array(r);
 END LOOP;
 RETURN receipts;
END $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_painting_reserve_batch(text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_reserve_batch(text,text,text,jsonb) TO service_role;
