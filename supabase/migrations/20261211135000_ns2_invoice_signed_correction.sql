-- NS2 invoice signed quantity/value reconciliation. Existing invoice schema and audit required.
-- Preserve original purchase movements; only correct the latest movement for each pair.
create or replace function public.zukait_purchase_invoice_correct_lines(p_session_hash text,p_request_id text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 v_actor text; v_role text; v_row public.zukait_purchase_invoices%rowtype;
 v_prior public.zukait_purchase_invoice_audit%rowtype; v_item public.zukait_stock_balances%rowtype;
 v_id uuid; v_revision integer; v_reason text; v_before jsonb; v_after jsonb; v_receipt jsonb;
 v_old jsonb; v_new jsonb; v_lines jsonb:='[]'; v_m text; v_b text; v_method text;
 v_qty numeric; v_price numeric; v_total numeric; v_rate numeric; v_sum numeric:=0;
 v_delta numeric; v_cost_delta numeric; v_last text; v_request text; v_idx integer:=0; v_changed boolean:=false;
begin
 select sc.user_id::text,sc.role into v_actor,v_role from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=nullif(p_session_hash,'') and ss.revoked_at is null and sc.active and not coalesce(sc.must_change,false);
 if v_actor is null or v_role is null or v_role not in ('Manager','Accountant') then raise exception 'MANAGER_ONLY' using errcode='42501'; end if;
 if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,128}$' then raise exception 'REQUEST_ID_REQUIRED'; end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>65536 then raise exception 'INVALID_INVOICE_CORRECTION'; end if;
 if exists(select 1 from jsonb_object_keys(p_data) k where k not in ('invoiceId','expectedRevision','lines','reason')) then raise exception 'INVALID_INVOICE_CORRECTION';end if;
 v_id:=(p_data->>'invoiceId')::uuid; v_revision:=(p_data->>'expectedRevision')::integer; v_reason:=trim(coalesce(p_data->>'reason',''));
 if length(v_reason) not between 5 and 500 or jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'INVALID_INVOICE_CORRECTION'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-invoice-correction:'||p_request_id,0));
 select * into v_prior from public.zukait_purchase_invoice_audit where request_id=p_request_id;
 if found then
  if v_prior.actor_id<>v_actor or v_prior.fingerprint<>p_data then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505'; end if;
  return v_prior.receipt;
 end if;
 select * into v_row from public.zukait_purchase_invoices where id=v_id for update;
 if not found then raise exception 'INVOICE_NOT_FOUND'; end if;
 if v_row.status<>'posted' then raise exception 'INVOICE_CANCELLED';end if;
 if v_revision is distinct from v_row.revision then raise exception 'INVOICE_REVISION_CONFLICT'; end if;
 if exists(select 1 from public.zukait_invoice_price_applications where invoice_id=v_id and reconciled_at is null) then raise exception 'INVOICE_PRICE_RECONCILIATION_REQUIRED';end if;
 if jsonb_array_length(p_data->'lines')<>jsonb_array_length(v_row.lines) then raise exception 'INVOICE_PAIR_SET_CHANGE_REQUIRES_REVIEW'; end if;
 if exists(select 1 from jsonb_array_elements(p_data->'lines') x group by x->>'materialId',x->>'brandId' having count(*)>1) then raise exception 'DUPLICATE_MATERIAL_BRAND'; end if;
 v_before:=jsonb_build_object('revision',v_row.revision,'lines',v_row.lines,'totalAmount',v_row.total_amount);
 for v_old in select x from jsonb_array_elements(v_row.lines) x order by x->>'materialId',x->>'brandId' loop
  v_idx:=v_idx+1;v_m:=v_old->>'materialId';v_b:=v_old->>'brandId';
  select x into v_new from jsonb_array_elements(p_data->'lines') x where x->>'materialId'=v_m and x->>'brandId'=v_b;
  if not found or v_new->>'unit' is distinct from v_old->>'unit' then raise exception 'INVOICE_PAIR_SET_CHANGE_REQUIRES_REVIEW'; end if;
  if coalesce(v_new->>'quantity','') !~ '^\d{1,7}(\.\d{1,4})?$' or coalesce(v_new->>'price','') !~ '^\d{1,9}(\.\d{1,3})?$' then raise exception 'INVALID_INVOICE_LINE'; end if;
  v_qty:=(v_new->>'quantity')::numeric;v_price:=(v_new->>'price')::numeric;v_method:=v_new->>'priceMethod';
  if v_qty<=0 or v_price<=0 or v_method is null or v_method not in ('unit','total') then raise exception 'INVALID_INVOICE_LINE'; end if;
  if v_old->>'unit'='Piece' and trunc(v_qty)<>v_qty then raise exception 'PIECE_WHOLE_REQUIRED'; end if;
  v_total:=case when v_method='unit' then round(v_qty*v_price,3) else v_price end;
  v_rate:=case when v_method='unit' then v_price else round(v_total/v_qty,3) end;
  if v_total<=0 or v_rate<=0 or v_total>999999999.999 or v_rate>999999999.999 then raise exception 'INVALID_LINE_TOTAL'; end if;
  v_sum:=v_sum+v_total;if v_sum>999999999.999 then raise exception 'INVALID_INVOICE_TOTAL';end if;
  if (v_qty,v_price,v_method) is distinct from ((v_old->>'quantity')::numeric,(v_old->>'price')::numeric,v_old->>'priceMethod') then
   select * into v_item from public.zukait_stock_balances where material_id=v_m and brand_id=v_b for update;
   if not found or v_item.unit is distinct from v_old->>'unit' then raise exception 'STOCK_UNIT_CONFLICT';end if;
   select request_id into v_last from public.zukait_stock_movements where material_id=v_m and brand_id=v_b order by id desc limit 1;
   if v_last is distinct from coalesce(v_old->>'lastStockMovementRequestId',v_old->>'stockReceiptId') then raise exception 'INVOICE_STOCK_USED_OR_CHANGED'; end if;
   v_delta:=v_qty-(v_old->>'quantity')::numeric;
   -- Reconstruct the original inventory contribution, not the invoice expense.
   select coalesce(sum(cost_delta),0) into v_cost_delta from public.zukait_stock_movements
    where material_id=v_m and brand_id=v_b and (request_id=v_old->>'stockReceiptId' or request_id like 'invoice-correction:'||v_id::text||':%');
   v_cost_delta:=round(v_total*least(v_qty,greatest(0,v_item.physical+v_delta))/v_qty,8)-v_cost_delta;
   if v_item.stock_value+v_cost_delta<0 then raise exception 'INVOICE_STOCK_CORRECTION_UNSAFE';end if;
   v_request:='invoice-correction:'||v_id::text||':'||(v_row.revision+1)::text||':'||v_idx::text;
   update public.zukait_stock_balances set physical=physical+v_delta,stock_value=stock_value+v_cost_delta,updated_at=now() where material_id=v_m and brand_id=v_b;
   insert into public.zukait_stock_movements(material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,actor_id,request_id,note)
   values(v_m,v_b,'ADJUST',v_delta,0,v_cost_delta,v_actor,v_request,'Invoice correction '||v_id::text||': '||left(v_reason,160));
   v_old:=v_old||jsonb_build_object('quantity',v_qty,'price',v_price,'priceMethod',v_method,'unitPrice',v_rate,'totalAmount',v_total,'lastStockMovementRequestId',v_request);
   v_changed:=true;
  end if;
  v_lines:=v_lines||jsonb_build_array(v_old);
 end loop;
 if not v_changed then raise exception 'NO_INVOICE_CHANGE';end if;
 update public.zukait_purchase_invoices set lines=v_lines,total_amount=v_sum,revision=revision+1 where id=v_id returning * into v_row;
 v_after:=jsonb_build_object('revision',v_row.revision,'lines',v_row.lines,'totalAmount',v_row.total_amount);
 v_receipt:=to_jsonb(v_row)-'fingerprint'-'invoice_key';
 insert into public.zukait_purchase_invoice_audit(request_id,invoice_id,actor_id,fingerprint,reason,before_header,after_header,receipt)
 values(p_request_id,v_id,v_actor,p_data,v_reason,v_before,v_after,v_receipt);
 return v_receipt;
end $fn$;
revoke all on function public.zukait_purchase_invoice_correct_lines(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_purchase_invoice_correct_lines(text,text,jsonb) to service_role;

-- Cancellation is a compensating ledger transaction; never delete the invoice,
-- its original purchase movements, or any of its historical reference keys.
create or replace function public.zukait_purchase_invoice_cancel(p_session_hash text,p_request_id text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 v_actor text; v_role text; v_row public.zukait_purchase_invoices%rowtype;
 v_prior public.zukait_purchase_invoice_audit%rowtype; v_item public.zukait_stock_balances%rowtype;
 v_id uuid; v_revision integer; v_reason text; v_line jsonb; v_last text;
 v_m text;v_b text;v_q numeric;v_cost numeric;v_idx integer:=0;v_before jsonb;v_after jsonb;v_receipt jsonb;
begin
 select sc.user_id::text,sc.role into v_actor,v_role from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=nullif(p_session_hash,'') and ss.revoked_at is null and sc.active and not coalesce(sc.must_change,false);
 if v_actor is null or v_role is null or v_role not in ('Manager','Accountant') then raise exception 'MANAGER_ONLY' using errcode='42501';end if;
 if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,128}$' then raise exception 'REQUEST_ID_REQUIRED';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>4096 then raise exception 'INVALID_INVOICE_CORRECTION';end if;
 if exists(select 1 from jsonb_object_keys(p_data) k where k not in ('invoiceId','expectedRevision','reason')) then raise exception 'INVALID_INVOICE_CORRECTION';end if;
 v_id:=(p_data->>'invoiceId')::uuid;v_revision:=(p_data->>'expectedRevision')::integer;v_reason:=trim(coalesce(p_data->>'reason',''));
 if length(v_reason) not between 5 and 500 then raise exception 'INVALID_INVOICE_CORRECTION';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-invoice-correction:'||p_request_id,0));
 select * into v_prior from public.zukait_purchase_invoice_audit where request_id=p_request_id;
 if found then
  if v_prior.actor_id<>v_actor or v_prior.fingerprint<>p_data then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
  return v_prior.receipt;
 end if;
 select * into v_row from public.zukait_purchase_invoices where id=v_id for update;
 if not found then raise exception 'INVOICE_NOT_FOUND';end if;
 if v_row.status<>'posted' then raise exception 'INVOICE_CANCELLED';end if;
 if v_revision is distinct from v_row.revision then raise exception 'INVOICE_REVISION_CONFLICT';end if;
 if exists(select 1 from public.zukait_invoice_price_applications where invoice_id=v_id and reconciled_at is null) then raise exception 'INVOICE_PRICE_RECONCILIATION_REQUIRED';end if;
 v_before:=jsonb_build_object('revision',v_row.revision,'status',v_row.status,'lines',v_row.lines,'totalAmount',v_row.total_amount);
 for v_line in select x from jsonb_array_elements(v_row.lines) x order by x->>'materialId',x->>'brandId' loop
  v_idx:=v_idx+1;v_m:=v_line->>'materialId';v_b:=v_line->>'brandId';v_q:=(v_line->>'quantity')::numeric;v_cost:=(v_line->>'totalAmount')::numeric;
  select * into v_item from public.zukait_stock_balances where material_id=v_m and brand_id=v_b for update;
  if not found or v_item.unit is distinct from v_line->>'unit' then raise exception 'STOCK_UNIT_CONFLICT';end if;
  select request_id into v_last from public.zukait_stock_movements where material_id=v_m and brand_id=v_b order by id desc limit 1;
  if v_last is distinct from coalesce(v_line->>'lastStockMovementRequestId',v_line->>'stockReceiptId') then raise exception 'INVOICE_STOCK_USED_OR_CHANGED';end if;
  -- Reverse only inventory value actually credited by this invoice and its corrections.
  select coalesce(sum(cost_delta),0) into v_cost from public.zukait_stock_movements
   where material_id=v_m and brand_id=v_b and (request_id=v_line->>'stockReceiptId' or request_id like 'invoice-correction:'||v_id::text||':%');
  if v_item.stock_value-v_cost<0 then raise exception 'INVOICE_STOCK_CORRECTION_UNSAFE';end if;
  update public.zukait_stock_balances set physical=physical-v_q,stock_value=stock_value-v_cost,updated_at=now() where material_id=v_m and brand_id=v_b;
  insert into public.zukait_stock_movements(material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,actor_id,request_id,note)
  values(v_m,v_b,'ADJUST',-v_q,0,-v_cost,v_actor,'invoice-cancel:'||v_id::text||':'||v_idx::text,'Invoice cancellation '||v_id::text||': '||left(v_reason,160));
 end loop;
 update public.zukait_purchase_invoices set status='cancelled',revision=revision+1 where id=v_id returning * into v_row;
 v_after:=jsonb_build_object('revision',v_row.revision,'status',v_row.status,'totalAmount',v_row.total_amount);
 v_receipt:=to_jsonb(v_row)-'fingerprint'-'invoice_key';
 insert into public.zukait_purchase_invoice_audit(request_id,invoice_id,actor_id,fingerprint,reason,before_header,after_header,receipt)
 values(p_request_id,v_id,v_actor,p_data,v_reason,v_before,v_after,v_receipt);
 return v_receipt;
end $fn$;
revoke all on function public.zukait_purchase_invoice_cancel(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_purchase_invoice_cancel(text,text,jsonb) to service_role;

