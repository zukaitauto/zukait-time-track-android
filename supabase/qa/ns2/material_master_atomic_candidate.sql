-- Package 2.2B.1 isolated candidate. No new stock registry or price authority.
CREATE OR REPLACE FUNCTION public.zukait_material_master_atomic(
 p_session_hash text,p_request_id text,p_expected_revision bigint,p_command jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; op text; mid text; nm text; u text; cat text; dep text; old_row jsonb; new_row jsonb; idx bigint; at_ms bigint; fp text; prior public.zukait_stock_request_receipts%rowtype; committed jsonb; result jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$' OR p_expected_revision IS NULL OR p_expected_revision<0 OR jsonb_typeof(p_command) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_MATERIAL_COMMAND'; END IF;
 op:=p_command->>'operation';
 IF op IS NULL OR op NOT IN ('CREATE','CATEGORY','BRAND') THEN RAISE EXCEPTION 'INVALID_MATERIAL_COMMAND'; END IF;
 fp:=md5(p_command::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'MATERIAL_MASTER' OR prior.fingerprint<>fp THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision<>p_expected_revision THEN RAISE EXCEPTION 'MATERIAL_REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
 c:=coalesce(w.data->'consumables','{}'::jsonb);
 IF jsonb_typeof(c) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
 IF NOT c ? 'materials' THEN c:=jsonb_set(c,'{materials}','[]'); END IF;
 IF jsonb_typeof(c->'materials') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_MATERIAL_MASTER'; END IF;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 IF op='BRAND' THEN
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
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]')||jsonb_build_array(jsonb_build_object('id','material-master-'||p_request_id,'type',CASE WHEN op='CREATE' THEN 'MATERIAL_CREATED' WHEN op='BRAND' THEN 'BRAND_CREATED' ELSE 'MATERIAL_CATEGORY_CHANGED' END,'entityId',mid,'by',a,'at',at_ms,'before',old_row,'after',new_row)));
 committed:=public.zukait_commit_workshop_state_sections(w.revision,jsonb_build_object('consumables',c),ARRAY[]::text[],a,'[]'::jsonb);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state s CROSS JOIN LATERAL jsonb_array_elements(s.data->'consumables'->(CASE WHEN op='BRAND' THEN 'brands' ELSE 'materials' END)) x WHERE s.id='main' AND x=new_row) THEN RAISE EXCEPTION 'MATERIAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision');
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result) VALUES(p_request_id,a,'MATERIAL_MASTER',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_material_master_atomic(text,text,bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_material_master_atomic(text,text,bigint,jsonb) TO service_role;
