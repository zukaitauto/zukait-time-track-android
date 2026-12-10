-- QA candidate: Actual-only consumption through existing stock authority.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_only(p_session_hash text,p_request_id text,p_job_card text,p_material text,p_brand text,p_quantity numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb; f jsonb;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_quantity IS NULL OR p_quantity<=0 OR p_quantity::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'INVALID_ACTUAL_ONLY'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.zukait_stock_material_keys WHERE material_id=p_material AND active AND department IN ('Painting','Both')) THEN RAISE EXCEPTION 'INVALID_PAINTING_MATERIAL'; END IF;
 r:=public.zukait_stock_command(p_session_hash,p_request_id||'-reserve','RESERVE',jsonb_build_object('materialId',p_material,'brandId',p_brand,'jobCard',p_job_card,'quantity',p_quantity));
 f:=public.zukait_stock_command(p_session_hash,p_request_id||'-finalise','FINALISE',jsonb_build_object('reservationId',r->>'reservationId','actualQuantity',p_quantity));
 RETURN f;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_only(text,text,text,text,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_only(text,text,text,text,text,numeric) TO service_role;
