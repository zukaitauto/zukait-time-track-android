-- Package 2.2A.1: isolated correction candidate; existing material pairs only. No automatic activation.
-- Reuses the stock RETURN authority, retains original prices and exact JSONB.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_correct_atomic(
 p_session_hash text,p_request_id text,p_actual_id text,p_expected_revision bigint,
 p_lines jsonb,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; w public.workshop_state%rowtype; c jsonb; old_row jsonb; next_row jsonb;
 prior public.zukait_stock_request_receipts%rowtype; fp text; idx bigint;
 line jsonb; req jsonb; sr jsonb; rr public.zukait_stock_reservations%rowtype;
 target numeric; remaining numeric; qty numeric; original_qty numeric;
 net_qty numeric; n integer:=0; changed boolean:=false;
 next_lines jsonb:='[]'::jsonb; returns jsonb:='[]'::jsonb;
 total numeric:=0; committed jsonb; result jsonb; at_ms bigint;
 additions jsonb:='[]'::jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$'
 OR nullif(btrim(p_actual_id),'') IS NULL OR p_expected_revision IS NULL
 OR length(coalesce(btrim(p_reason),'')) NOT BETWEEN 1 AND 240
 OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE
 jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number'
 OR nullif(x->>'materialId','') IS NULL OR nullif(x->>'brandId','') IS NULL)
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE (x->>'quantity')::numeric<0)
 OR (SELECT count(DISTINCT (x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x)<>jsonb_array_length(p_lines)
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 fp:=md5(jsonb_build_object('actual',p_actual_id,'lines',p_lines,'reason',btrim(p_reason))::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ACTUAL_CORRECT' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision<>p_expected_revision THEN RETURN jsonb_build_object('ok',false,'code','ACTUAL_REVISION_CONFLICT','revision',w.revision); END IF;
 c:=w.data->'consumables';
 SELECT x,ord-1 INTO old_row,idx FROM jsonb_array_elements(c->'actuals') WITH ORDINALITY t(x,ord) WHERE x->>'id'=p_actual_id;
 IF old_row IS NULL OR old_row->>'department' IS DISTINCT FROM 'Painting'
 OR old_row->>'locked' IS DISTINCT FROM 'true' OR old_row->>'voided'='true'
 OR old_row->>'nilActual'='true' OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 OR jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ACTUAL_NOT_CORRECTABLE'; END IF;
 IF jsonb_array_length(old_row->'lines')<>jsonb_array_length(p_lines)
 OR (SELECT count(DISTINCT (x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(old_row->'lines') x)<>jsonb_array_length(p_lines)
 THEN RAISE EXCEPTION 'ACTUAL_PAIR_SET_CHANGE_UNSUPPORTED'; END IF;
 -- Validate receipts against authoritative reservation rows before any stock mutation.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(old_row->'stockReceipts') x
 LEFT JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
 WHERE r.id IS NULL OR r.job_card IS DISTINCT FROM old_row->>'jobCard'
 OR r.material_id IS DISTINCT FROM x->>'materialId' OR r.brand_id IS DISTINCT FROM x->>'brandId'
 OR r.status<>'finalised')
 OR (SELECT count(DISTINCT x->>'reservationId') FROM jsonb_array_elements(old_row->'stockReceipts') x)<>jsonb_array_length(old_row->'stockReceipts')
 THEN RAISE EXCEPTION 'ACTUAL_RECEIPT_IDENTITY_CONFLICT'; END IF;
 FOR line IN SELECT x FROM jsonb_array_elements(old_row->'lines') x ORDER BY x->>'materialId',x->>'brandId' LOOP
  SELECT x INTO req FROM jsonb_array_elements(p_lines) x WHERE x->>'materialId'=line->>'materialId' AND x->>'brandId'=line->>'brandId';
  IF NOT FOUND THEN RAISE EXCEPTION 'ACTUAL_PAIR_SET_CHANGE_UNSUPPORTED'; END IF;
  original_qty:=(line->>'actualQuantity')::numeric; target:=(req->>'quantity')::numeric;
  IF original_qty IS NULL OR (line->>'unitPriceSnapshot') IS NULL
  OR (line->>'unit'='Piece' AND trunc(target)<>target) THEN RAISE EXCEPTION 'INVALID_ACTUAL_QUANTITY'; END IF;
  SELECT coalesce(sum(r.actual_qty-r.returned_qty),0) INTO net_qty
  FROM jsonb_array_elements(old_row->'stockReceipts') x JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
  WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId';
  IF net_qty<>original_qty THEN RAISE EXCEPTION 'ACTUAL_STOCK_BASELINE_CONFLICT'; END IF;
  IF target>original_qty THEN
   -- Never turn a historical correction into a new post-cutoff deduction.
   IF NOT public.zukait_stock_cutoff_eligible(to_timestamp((old_row->>'actualAt')::numeric/1000))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_row->'stockReceipts') x
      JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
      JOIN public.zukait_stock_reservation_lots l ON l.reservation_id=r.id
      WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId'
        AND NOT public.zukait_stock_cutoff_eligible(l.assigned_at))
   THEN RAISE EXCEPTION 'HISTORICAL_ACTUAL_INCREASE_REVIEW_REQUIRED'; END IF;
   n:=n+1;
   sr:=public.zukait_stock_painting_actual_only(p_session_hash,p_request_id||'-inc-'||n,
    old_row->>'jobCard',line->>'materialId',line->>'brandId',target-original_qty);
   additions:=additions||jsonb_build_array(sr);
   changed:=true;
  END IF;
  remaining:=greatest(0,original_qty-target);
  IF remaining>0 THEN changed:=true; END IF;
  FOR rr IN SELECT r.* FROM jsonb_array_elements(old_row->'stockReceipts') x
   JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
   WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId'
   ORDER BY r.created_at DESC,r.id DESC FOR UPDATE OF r LOOP
   EXIT WHEN remaining=0;
   qty:=least(remaining,rr.actual_qty-rr.returned_qty);
   IF qty>0 THEN
    n:=n+1;
    sr:=public.zukait_stock_command(p_session_hash,p_request_id||'-ret-'||n,'RETURN',
      jsonb_build_object('reservationId',rr.id,'quantity',qty,'reason',btrim(p_reason)));
    returns:=returns||jsonb_build_array(sr); remaining:=remaining-qty;
   END IF;
  END LOOP;
  IF remaining<>0 THEN RAISE EXCEPTION 'ACTUAL_STOCK_BASELINE_CONFLICT'; END IF;
  line:=line||jsonb_build_object('actualQuantity',target,'lineCost',round(target*(line->>'unitPriceSnapshot')::numeric,3),
   'overIssued',NOT coalesce((line->>'actualOnly')::boolean,false) AND target>coalesce((line->>'issuedQuantity')::numeric,0));
  next_lines:=next_lines||jsonb_build_array(line); total:=total+(line->>'lineCost')::numeric;
 END LOOP;
 IF NOT changed THEN RAISE EXCEPTION 'NO_QUANTITY_CHANGE'; END IF;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 next_row:=old_row||jsonb_build_object('lines',next_lines,'totalCost',total,'correctedAt',at_ms,'correctedBy',a,
 'correctedByRole','Manager','correctionReason',btrim(p_reason),
 'stockReceipts',old_row->'stockReceipts'||additions,
 'stockReturnReceipts',coalesce(old_row->'stockReturnReceipts','[]'::jsonb)||returns);
 c:=jsonb_set(c,ARRAY['actuals',idx::text],next_row,false);
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
 'id','actual-correct-'||p_request_id,'type','ACTUAL_CORRECTED','entityId',p_actual_id,
 'by',a,'role','Manager','at',at_ms,'reason',btrim(p_reason),'before',old_row,'after',next_row)));
 committed:=public.zukait_commit_painting_actual_section(w.revision,a,c,false);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state saved,
 jsonb_array_elements(saved.data->'consumables'->'actuals') x WHERE saved.id='main' AND x=next_row)
 THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',next_row,'revision',committed->'revision','changedIssues','[]'::jsonb,'audit',jsonb_build_array(c->'audit'->-1));
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ACTUAL_CORRECT',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text) TO service_role;
