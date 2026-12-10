CREATE OR REPLACE FUNCTION public.zukait_stock_mechanical_issue(p_session_hash text, p_request_id text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_actor text;
 v_role text;
 v_department text;
 v_jc text := upper(trim(coalesce(p_data->>'jobCard','')));
 v_kind text := coalesce(p_data->>'kind','issued');
 v_payload jsonb := p_data->'lines';
 v_fp text;
 v_receipt public.zukait_stock_request_receipts%rowtype;
 v_item public.zukait_stock_balances%rowtype;
 v_line record;
 v_issue_id bigint;
 v_qty numeric;
 v_price numeric;
 v_cost numeric;
 v_inventory_cost numeric;
 v_total numeric := 0;
 v_index int := 0;
 v_response jsonb;
begin
 if p_session_hash is null or p_session_hash='' then
   raise exception 'STOCK_FORBIDDEN' using errcode='42501';end if;
 if p_request_id is null or length(trim(p_request_id))<1 or length(p_request_id)>120
    or p_request_id !~ '^[a-zA-Z0-9_.:-]+$' then
    raise exception 'REQUEST_ID_REQUIRED' using errcode='22023';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>2048
    then raise exception 'INVALID_STOCK_PAYLOAD' using errcode='22023';end if;
 if v_kind not in ('issued','additional') then
    raise exception 'INVALID_ISSUE_KIND' using errcode='22023';end if;
 if v_jc='' or length(v_jc)>36 or v_jc !~ '^[A-Z0-9_. -]+$' then
    raise exception 'INVALID_MECHANICAL_JOB' using errcode='22023';end if;
 if jsonb_typeof(v_payload) is distinct from 'array'
    or jsonb_array_length(v_payload) not between 1 and 20 then
    raise exception 'INVALID_ISSUE_LINES' using errcode='22023';end if;

 -- Re-read current staff session and department within this stock transaction.
 select sc.user_id,sc.role,sc.department into v_actor,v_role,v_department
 from public.staff_sessions ss
 join public.staff_credentials sc on ss.user_id=sc.user_id
 where ss.token_hash=p_session_hash and ss.revoked_at is null
   and sc.active=true and coalesce(sc.must_change,false)=false;
 if v_actor is null or v_role not in ('Manager','Mechanical Supervisor') then
    raise exception 'MECHANICAL_STOCK_FORBIDDEN' using errcode='42501';end if;
 -- No generic Bodyshop Supervisor can write Mechanical stock.

 -- One small authoritative Mechanical JC lookup; never load workshop_state.
 if not exists (
   select 1 from zukait_mechanical.checklists c where upper(c.job_card)=v_jc
 ) and not exists (
   select 1 from zukait_mechanical.intake_jobs c where upper(c.job_card)=v_jc
 ) then raise exception 'MECHANICAL_JOB_NOT_FOUND' using errcode='22023';end if;

 -- Same request can never write twice, even from two simultaneous phones.
 perform pg_catalog.pg_advisory_xact_lock(
   pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 v_fp := pg_catalog.md5('MECHANICAL_ISSUE:'||p_data::text);
 select * into v_receipt from public.zukait_stock_request_receipts
    where request_id=p_request_id;
 if found then
   if v_receipt.actor_id<>v_actor or v_receipt.action<>'MECHANICAL_ISSUE'
      or v_receipt.fingerprint<>v_fp then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
   return v_receipt.result;
 end if;

 -- Confirm unique (materialId,brandId) and valid numeric quantities BEFORE saving.
 if exists (
   select 1 from pg_catalog.jsonb_array_elements(v_payload) as x(item)
   where pg_catalog.jsonb_typeof(x.item)<>'object'
      or not (x.item ? 'materialId' and x.item ? 'brandId' and x.item ? 'quantity')
      or coalesce(x.item->>'quantity','') !~ '^[0-9]+([.][0-9]+)?$'
      or (x.item->>'quantity')::numeric<=0
      or pg_catalog.round((x.item->>'quantity')::numeric,4)<>(x.item->>'quantity')::numeric
      or coalesce(x.item->>'materialId','')=''
      or coalesce(x.item->>'brandId','')=''
 ) then raise exception 'INVALID_ISSUE_LINE' using errcode='22023';end if;
 if (select count(*) from pg_catalog.jsonb_array_elements(v_payload)) <>
    (select count(distinct (x.item->>'materialId')||'|'||(x.item->>'brandId'))
      from pg_catalog.jsonb_array_elements(v_payload) as x(item)) then
   raise exception 'DUPLICATE_MATERIAL_BRAND' using errcode='22023';end if;

 -- Lock all selected balances in a deterministic order to avoid deadlocks.
 -- A competing purchase/issue/reservation for a brand sees updated stock.
 for v_line in
   select x.item->>'materialId' as material_id,
          x.item->>'brandId' as brand_id,
          (x.item->>'quantity')::numeric as qty
   from pg_catalog.jsonb_array_elements(v_payload) as x(item)
   order by 1,2
 loop
   select * into v_item from public.zukait_stock_balances
     where material_id=v_line.material_id and brand_id=v_line.brand_id
     for update;
   if not found then raise exception 'OPENING_STOCK_REQUIRED' using errcode='22023';end if;
   if not exists (select 1 from public.zukait_stock_material_keys m
      where m.material_id=v_line.material_id and m.active=true
        and m.department in ('Mechanical','Both'))
      or not exists (select 1 from public.zukait_stock_brand_keys b
      where b.brand_id=v_line.brand_id and b.active=true) then
      raise exception 'STOCK_MASTER_KEY_NOT_FOUND' using errcode='22023';end if;
   if v_item.unit='Piece' and trunc(v_line.qty)<>v_line.qty then
      raise exception 'PIECE_WHOLE_REQUIRED' using errcode='22023';end if;
   -- Signed available stock is permitted.
 end loop;

 insert into public.zukait_stock_mechanical_issues(job_card,issue_kind,actor_id,request_id)
   values(v_jc,v_kind,v_actor,p_request_id) returning id into v_issue_id;
 for v_line in
   select x.item->>'materialId' as material_id,
          x.item->>'brandId' as brand_id,
          (x.item->>'quantity')::numeric as qty
   from pg_catalog.jsonb_array_elements(v_payload) as x(item)
   order by 1,2
 loop
   select * into v_item from public.zukait_stock_balances
     where material_id=v_line.material_id and brand_id=v_line.brand_id for update;
   v_qty:=v_line.qty;
   v_price:=case when v_item.physical<=0 or v_item.stock_value<=0 then public.zukait_stock_assignment_price(v_item.material_id,v_item.brand_id,v_item.unit) else pg_catalog.round(v_item.stock_value/v_item.physical,8) end;
   v_cost:=pg_catalog.round(v_price*v_qty,8);
   v_inventory_cost:=case when v_item.physical<=v_qty then v_item.stock_value else least(v_item.stock_value,v_cost) end;
   update public.zukait_stock_balances set
      physical=physical-v_qty,
      stock_value=stock_value-v_inventory_cost,
      updated_at=now()
     where material_id=v_line.material_id and brand_id=v_line.brand_id;
   insert into public.zukait_stock_mechanical_lines
      (issue_id,material_id,brand_id,unit,quantity,locked_unit_cost,locked_cost)
      values (v_issue_id,v_line.material_id,v_line.brand_id,v_item.unit,v_qty,v_price,v_cost);
   v_index:=v_index+1;
   insert into public.zukait_stock_movements
     (material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,
      job_card,actor_id,request_id,note)
     values(v_line.material_id,v_line.brand_id,'MECHANICAL_ISSUE',-v_qty,0,-v_inventory_cost,
      v_jc,v_actor,'mech:'||pg_catalog.md5(p_request_id)||':'||v_index,'Final on issue');
   v_total:=v_total+v_cost;
 end loop;
 v_response:=pg_catalog.jsonb_build_object(
    'issueId',v_issue_id,'jobCard',v_jc,'lineCount',v_index,
    'totalCost',v_total,'final',true,'kind',v_kind);
 insert into public.zukait_stock_request_receipts
   (request_id,actor_id,action,fingerprint,result)
   values(p_request_id,v_actor,'MECHANICAL_ISSUE',v_fp,v_response);
 return v_response;
end
$function$;
CREATE OR REPLACE FUNCTION public.zukait_stock_mechanical_return(p_session_hash text, p_request_id text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_actor text;
 v_role text;
 v_line public.zukait_stock_mechanical_lines%rowtype;
 v_issue public.zukait_stock_mechanical_issues%rowtype;
 v_balance public.zukait_stock_balances%rowtype;
 v_receipt public.zukait_stock_request_receipts%rowtype;
 v_line_id bigint;
 v_qty numeric;
 v_rem numeric;
 v_credit numeric;
 v_eligible_qty numeric;
 v_inventory_credit numeric;
 v_fp text;
 v_reason text:=trim(coalesce(p_data->>'reason',''));
 v_return_id bigint;
 v_result jsonb;
begin
 if p_request_id is null or length(p_request_id) not between 1 and 120
    or p_request_id !~ '^[a-zA-Z0-9_.:-]+$' then
    raise exception 'REQUEST_ID_REQUIRED' using errcode='22023';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>600
    then raise exception 'INVALID_STOCK_PAYLOAD' using errcode='22023';end if;
 if coalesce(p_data->>'lineId','') !~ '^[1-9][0-9]{0,17}$' then
    raise exception 'INVALID_RETURN_LINE' using errcode='22023';end if;
 if coalesce(p_data->>'quantity','') !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'INVALID_RETURN_QUANTITY' using errcode='22023';end if;
 if length(v_reason) not between 5 and 180 then
    raise exception 'RETURN_REASON_REQUIRED' using errcode='22023';end if;
 v_line_id:=(p_data->>'lineId')::bigint;
 v_qty:=(p_data->>'quantity')::numeric;
 if v_qty<=0 or pg_catalog.round(v_qty,4)<>v_qty then
    raise exception 'INVALID_RETURN_QUANTITY' using errcode='22023';end if;

 select sc.user_id::text,sc.role into v_actor,v_role
 from public.staff_sessions ss
 join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=p_session_hash and ss.revoked_at is null
   and sc.active=true and coalesce(sc.must_change,false)=false;
 if v_actor is null or v_role not in ('Manager','Mechanical Supervisor') then
    raise exception 'MECHANICAL_STOCK_FORBIDDEN' using errcode='42501';end if;

 -- Identical request replays return identical receipt. Different payload or
 -- actor with same request id is an error, not an additional credit.
 perform pg_catalog.pg_advisory_xact_lock(
   pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 v_fp:=pg_catalog.md5('MECHANICAL_RETURN:'||p_data::text);
 select * into v_receipt from public.zukait_stock_request_receipts
 where request_id=p_request_id;
 if found then
   if v_receipt.action<>'MECHANICAL_RETURN' or v_receipt.actor_id<>v_actor
       or v_receipt.fingerprint<>v_fp then
     raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
   return v_receipt.result;
 end if;

 -- Serialises two competing returns against the same original issue line.
 select * into v_line from public.zukait_stock_mechanical_lines
 where id=v_line_id for update;
 if not found then raise exception 'MECHANICAL_LINE_NOT_FOUND' using errcode='22023';end if;
 select * into v_issue from public.zukait_stock_mechanical_issues
 where id=v_line.issue_id;
 if not found then raise exception 'MECHANICAL_LINE_NOT_FOUND' using errcode='22023';end if;
 if upper(trim(coalesce(p_data->>'jobCard',''))) is distinct from v_issue.job_card then
   raise exception 'MECHANICAL_LINE_NOT_FOUND' using errcode='22023';end if;
 v_rem:=v_line.quantity-v_line.returned_qty;
 if v_rem<=0 or v_qty>v_rem then
   raise exception 'RETURN_EXCEEDS_ISSUED' using errcode='23514';end if;
 if v_line.unit='Piece' and pg_catalog.trunc(v_qty)<>v_qty then
   raise exception 'PIECE_WHOLE_REQUIRED' using errcode='22023';end if;

 select * into v_balance from public.zukait_stock_balances
 where material_id=v_line.material_id and brand_id=v_line.brand_id for update;
 if not found or v_balance.unit<>v_line.unit then
   raise exception 'STOCK_UNIT_CONFLICT' using errcode='23514';end if;
 -- The last partial return gets the remaining original cost. This caps
 -- accumulated return credit exactly at the original final issue cost.
 v_credit:=case when v_qty=v_rem
   then v_line.locked_cost-v_line.return_credit
   else least(v_line.locked_cost-v_line.return_credit,
              pg_catalog.round(v_qty*v_line.locked_unit_cost,8)) end;
 if v_credit<0 then raise exception 'STOCK_VALUATION_CONFLICT' using errcode='23514';end if;
 v_eligible_qty:=case when public.zukait_stock_cutoff_eligible(v_issue.issued_at) then v_qty else 0 end;
 v_inventory_credit:=case when v_eligible_qty=0 then 0 else round(v_credit*least(v_eligible_qty,greatest(0,v_balance.physical+v_eligible_qty))/v_qty,8) end;
 update public.zukait_stock_balances
 set physical=physical+v_eligible_qty,stock_value=stock_value+v_inventory_credit,updated_at=now()
 where material_id=v_line.material_id and brand_id=v_line.brand_id;
 update public.zukait_stock_mechanical_lines
 set returned_qty=returned_qty+v_qty,return_credit=return_credit+v_credit
 where id=v_line_id;
 insert into public.zukait_stock_mechanical_returns(
  line_id,request_id,actor_id,quantity,credit,reason)
 values(v_line_id,p_request_id,v_actor,v_qty,v_credit,v_reason)
 returning id into v_return_id;
 insert into public.zukait_stock_movements(
   material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,
   job_card,actor_id,request_id,note)
 values(v_line.material_id,v_line.brand_id,'MECHANICAL_RETURN',
   v_eligible_qty,0,v_inventory_credit,v_issue.job_card,v_actor,
   'mechreturn:'||pg_catalog.md5(p_request_id),
   'Return issue line '||v_line_id||': '||v_reason);
 v_result:=pg_catalog.jsonb_build_object(
   'returnId',v_return_id,'lineId',v_line_id,'jobCard',v_issue.job_card,
   'quantity',v_qty,'credit',v_credit,
   'remaining',v_rem-v_qty,'final',true);
 insert into public.zukait_stock_request_receipts(
   request_id,actor_id,action,fingerprint,result)
 values(p_request_id,v_actor,'MECHANICAL_RETURN',v_fp,v_result);
 return v_result;
end $function$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_mechanical_issue(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_mechanical_issue(text,text,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_mechanical_return(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_mechanical_return(text,text,jsonb) TO service_role;