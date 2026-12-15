-- Package 2.2B.1 isolated candidate. No new stock registry or price authority.
CREATE OR REPLACE FUNCTION public.zukait_material_master_atomic(
 p_session_hash text,p_request_id text,p_expected_revision bigint,p_command jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; op text; mid text; nm text; u text; cat text; dep text; old_row jsonb; new_row jsonb; idx bigint; at_ms bigint; fp text; prior public.zukait_stock_request_receipts%rowtype; committed jsonb; result jsonb; bid text; pid text; rate numeric; eff bigint; why text; material jsonb; brand jsonb; actual_row jsonb; new_actual jsonb; actual_lines jsonb; applicable jsonb; ar record; li record; changed_actuals jsonb:='[]'; audit_rows jsonb:='[]'; event jsonb; actor_name text; n integer:=0;
BEGIN
 SELECT sc.user_id,sc.display_name INTO a,actor_name FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$' OR p_expected_revision IS NULL OR p_expected_revision<0 OR jsonb_typeof(p_command) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_MATERIAL_COMMAND'; END IF;
 op:=p_command->>'operation';
 IF op IS NULL OR op NOT IN ('CREATE','CATEGORY','BRAND','PRICE_CREATE','PRICE_CORRECT') THEN RAISE EXCEPTION 'INVALID_MATERIAL_COMMAND'; END IF;
 fp:=md5(p_command::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'MATERIAL_MASTER' OR prior.fingerprint<>fp THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision<>p_expected_revision THEN RETURN jsonb_build_object('ok',false,'code','MATERIAL_REVISION_CONFLICT','revision',w.revision); END IF;
 c:=coalesce(w.data->'consumables','{}'::jsonb);
 IF jsonb_typeof(c) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
 IF NOT c ? 'materials' THEN c:=jsonb_set(c,'{materials}','[]'); END IF;
 IF jsonb_typeof(c->'materials') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 IF op IN ('PRICE_CREATE','PRICE_CORRECT') THEN
  why:=btrim(coalesce(p_command->>'reason',''));
  IF length(why) NOT BETWEEN 1 AND 240 OR jsonb_typeof(p_command->'pricePerUnit') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'INVALID_PRICE'; END IF;
  rate:=round((p_command->>'pricePerUnit')::numeric,3);
  IF rate<0 OR (p_command->>'pricePerUnit')::numeric<0 OR rate>999999999 THEN RAISE EXCEPTION 'INVALID_PRICE'; END IF;
  IF NOT c ? 'prices' THEN c:=jsonb_set(c,'{prices}','[]'); END IF;
  IF jsonb_typeof(c->'prices') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
  IF op='PRICE_CORRECT' THEN
   pid:=p_command->>'priceId';
   SELECT x,ord-1 INTO STRICT old_row,idx FROM jsonb_array_elements(c->'prices') WITH ORDINALITY t(x,ord) WHERE x->>'id'=pid AND x->>'voided' IS DISTINCT FROM 'true';
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'audit','[]')) e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e->'receipt'->'changes')='array' THEN e->'receipt'->'changes' ELSE '[]'::jsonb END) ch
   WHERE e->>'type'='INVOICE_PRICE_APPLIED' AND ch->>'priceId'=pid AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'audit','[]')) z WHERE z->>'type'='INVOICE_PRICE_RECONCILED' AND z->>'applicationRequestId'=e->>'requestId')) THEN RAISE EXCEPTION 'INVOICE_PRICE_OWNED'; END IF;
   mid:=old_row->>'materialId';bid:=old_row->>'brandId';eff:=(old_row->>'effectiveFrom')::bigint;
   IF rate=(old_row->>'pricePerUnit')::numeric THEN RAISE EXCEPTION 'NO_PRICE_CHANGE'; END IF;
   new_row:=old_row||jsonb_build_object('pricePerUnit',rate,'correctedAt',at_ms,'correctedBy',a,'correctedByName',coalesce(actor_name,a),'correctedByRole','Manager');
   c:=jsonb_set(c,ARRAY['prices',idx::text],new_row,false);
  ELSE
   mid:=p_command->>'materialId';bid:=p_command->>'brandId';
   IF jsonb_typeof(p_command->'effectiveFrom') IS DISTINCT FROM 'number' OR (p_command->>'effectiveFrom')::numeric<>trunc((p_command->>'effectiveFrom')::numeric) THEN RAISE EXCEPTION 'INVALID_EFFECTIVE_DATE'; END IF;
   IF (p_command->>'effectiveFrom')::numeric NOT BETWEEN 0 AND 253402214400000 THEN RAISE EXCEPTION 'INVALID_EFFECTIVE_DATE'; END IF;
   eff:=(p_command->>'effectiveFrom')::bigint;
   IF mod(eff+14400000,86400000)<>0 THEN RAISE EXCEPTION 'INVALID_EFFECTIVE_DATE'; END IF;
   SELECT x INTO STRICT material FROM jsonb_array_elements(c->'materials') x WHERE x->>'id'=mid AND x->>'active' IS DISTINCT FROM 'false';
   SELECT x INTO STRICT brand FROM jsonb_array_elements(coalesce(c->'brands','[]')) x WHERE x->>'id'=bid AND x->>'active' IS DISTINCT FROM 'false';
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(c->'prices') x WHERE x->>'materialId'=mid AND x->>'brandId'=bid AND x->>'voided' IS DISTINCT FROM 'true' AND (x->>'effectiveFrom')::bigint>=eff AND (x->>'effectiveFrom')::bigint<eff+86400000) THEN RAISE EXCEPTION 'PRICE_DATE_DUPLICATE'; END IF;
   SELECT x INTO old_row FROM jsonb_array_elements(c->'prices') x WHERE x->>'materialId'=mid AND x->>'brandId'=bid AND x->>'voided' IS DISTINCT FROM 'true' AND (x->>'effectiveFrom')::bigint<eff ORDER BY (x->>'effectiveFrom')::bigint DESC,(x->>'createdAt')::bigint DESC LIMIT 1;
   pid:='price-'||gen_random_uuid()::text;
   new_row:=jsonb_build_object('id',pid,'materialId',mid,'brandId',bid,'unit',material->>'unit','pricePerUnit',rate,'effectiveFrom',eff,'createdAt',at_ms,'createdBy',a,'reason',why);
   c:=jsonb_set(c,'{prices}',c->'prices'||jsonb_build_array(new_row));
  END IF;
  event:=jsonb_build_object('id','material-master-'||p_request_id,'type',CASE WHEN op='PRICE_CORRECT' THEN 'PRICE_CORRECTED' WHEN old_row IS NULL THEN 'PRICE_CREATED' ELSE 'PRICE_CHANGED' END,'entityId',pid,'entityType','price','by',a,'at',at_ms,'reason',why,'before',old_row,'after',new_row);
  audit_rows:=audit_rows||jsonb_build_array(event);
  FOR ar IN SELECT x,ord-1 AS idx FROM jsonb_array_elements(coalesce(c->'actuals','[]')) WITH ORDINALITY t(x,ord)
   WHERE x->>'voided' IS DISTINCT FROM 'true' AND x->>'locked'='true' AND (x->>'actualAt')::bigint>=eff AND EXISTS(SELECT 1 FROM jsonb_array_elements(x->'lines') l WHERE l->>'materialId'=mid AND l->>'brandId'=bid)
  LOOP
   actual_row:=ar.x;
   SELECT x INTO applicable FROM jsonb_array_elements(c->'prices') x WHERE x->>'materialId'=mid AND x->>'brandId'=bid AND x->>'voided' IS DISTINCT FROM 'true' AND (x->>'effectiveFrom')::bigint<=(actual_row->>'actualAt')::bigint ORDER BY (x->>'effectiveFrom')::bigint DESC,(x->>'createdAt')::bigint DESC LIMIT 1;
   IF applicable->>'id' IS DISTINCT FROM pid THEN CONTINUE; END IF;
   SELECT jsonb_agg(CASE WHEN l->>'materialId'=mid AND l->>'brandId'=bid THEN l||jsonb_build_object('priceId',pid,'unitPriceSnapshot',rate,'lineCost',round(coalesce((l->>'actualQuantity')::numeric,(l->>'quantity')::numeric,0)*rate,3)) ELSE l END ORDER BY ord) INTO actual_lines FROM jsonb_array_elements(actual_row->'lines') WITH ORDINALITY t(l,ord);
   IF actual_lines IS NOT DISTINCT FROM actual_row->'lines' THEN CONTINUE; END IF;
   new_actual:=actual_row||jsonb_build_object('lines',actual_lines,'totalCost',(SELECT round(coalesce(sum((l->>'lineCost')::numeric),0),3) FROM jsonb_array_elements(actual_lines) l),'priceRecalculatedAt',at_ms,'priceRecalculatedBy',a,'correctedAt',at_ms,'correctedBy',a,'correctedByName',coalesce(actor_name,a),'correctedByRole','Manager','correctionReason',why);
   c:=jsonb_set(c,ARRAY['actuals',ar.idx::text],new_actual,false);
   changed_actuals:=changed_actuals||jsonb_build_array(new_actual);
   n:=n+1;
   audit_rows:=audit_rows||jsonb_build_array(jsonb_build_object('id','material-master-'||p_request_id||'-actual-'||n,'type','ACTUAL_PRICE_RECALCULATED','entityId',actual_row->>'id','entityType','actual','jobCard',actual_row->>'jobCard','by',a,'at',at_ms,'reason',why,'before',actual_row,'after',new_actual));
  END LOOP;
 ELSIF op='BRAND' THEN
  nm:=btrim(coalesce(p_command->>'name',''));
  IF length(nm) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_BRAND_NAME'; END IF;
  IF NOT c ? 'brands' THEN c:=jsonb_set(c,'{brands}','[]'); END IF;
  IF jsonb_typeof(c->'brands') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(c->'brands') x WHERE x->>'active' IS DISTINCT FROM 'false' AND lower(btrim(x->>'name'))=lower(nm)) THEN RAISE EXCEPTION 'BRAND_DUPLICATE'; END IF;
  mid:='brand-'||gen_random_uuid()::text;
  new_row:=jsonb_build_object('id',mid,'name',nm,'active',true,'createdAt',at_ms,'createdBy',a);
  c:=jsonb_set(c,'{brands}',c->'brands'||jsonb_build_array(new_row));
 ELSE
 cat:=p_command->>'category';
 IF cat IS NULL OR cat NOT IN ('Paint','Consumable') THEN RAISE EXCEPTION 'INVALID_MATERIAL_CATEGORY'; END IF;
 IF op='CREATE' THEN
  nm:=btrim(coalesce(p_command->>'name','')); u:=p_command->>'unit'; dep:=p_command->>'department';
  IF length(nm) NOT BETWEEN 1 AND 200 OR u IS NULL OR u NOT IN ('Liter','kg','Piece') OR dep IS NULL OR dep NOT IN ('Painting','Mechanical','Both') THEN RAISE EXCEPTION 'INVALID_MATERIAL_COMMAND'; END IF;
  IF cat='Paint' AND dep<>'Painting' THEN RAISE EXCEPTION 'PAINT_ONLY_MATERIAL'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(c->'materials') x WHERE x->>'active' IS DISTINCT FROM 'false' AND lower(btrim(x->>'name'))=lower(nm)) THEN RAISE EXCEPTION 'MATERIAL_DUPLICATE'; END IF;
  mid:='mat-'||gen_random_uuid()::text;
  new_row:=jsonb_build_object('id',mid,'name',nm,'unit',u,'category',cat,'department',dep,'active',true,'createdAt',at_ms,'createdBy',a);
  c:=jsonb_set(c,'{materials}',c->'materials'||jsonb_build_array(new_row));
 ELSE
  mid:=p_command->>'materialId';
  SELECT x,ord-1 INTO STRICT old_row,idx FROM jsonb_array_elements(c->'materials') WITH ORDINALITY t(x,ord) WHERE x->>'id'=mid AND x->>'active' IS DISTINCT FROM 'false';
  IF old_row->>'category'=cat THEN RAISE EXCEPTION 'NO_CATEGORY_CHANGE'; END IF;
  IF cat='Paint' AND coalesce(old_row->>'department','Unassigned') NOT IN ('Painting','Unassigned') THEN RAISE EXCEPTION 'PAINT_ONLY_MATERIAL'; END IF;
  new_row:=old_row||jsonb_build_object('category',cat,'categoryChangedAt',at_ms,'categoryChangedBy',a);
  c:=jsonb_set(c,ARRAY['materials',idx::text],new_row,false);
 END IF;
 END IF;
 IF op NOT IN ('PRICE_CREATE','PRICE_CORRECT') THEN
 audit_rows:=jsonb_build_array(jsonb_build_object('id','material-master-'||p_request_id,'type',CASE WHEN op='CREATE' THEN 'MATERIAL_CREATED' WHEN op='BRAND' THEN 'BRAND_CREATED' ELSE 'MATERIAL_CATEGORY_CHANGED' END,'entityId',mid,'by',a,'at',at_ms,'before',old_row,'after',new_row));
 END IF;
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]')||audit_rows);
 committed:=public.zukait_commit_workshop_state_sections(w.revision,jsonb_build_object('consumables',c),ARRAY[]::text[],a,'[]'::jsonb);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state s CROSS JOIN LATERAL jsonb_array_elements(s.data->'consumables'->(CASE WHEN op='BRAND' THEN 'brands' WHEN op IN ('PRICE_CREATE','PRICE_CORRECT') THEN 'prices' ELSE 'materials' END)) x WHERE s.id='main' AND x=new_row) THEN RAISE EXCEPTION 'MATERIAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','changedActuals',changed_actuals,'audit',audit_rows);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result) VALUES(p_request_id,a,'MATERIAL_MASTER',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_material_master_atomic(text,text,bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_material_master_atomic(text,text,bigint,jsonb) TO service_role;
