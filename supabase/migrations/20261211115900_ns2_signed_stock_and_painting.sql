-- Install after the compact stock schema and the existing Workshop state commit RPC.
-- One migration transaction keeps the signed stock command and Painting guard in step.
DO $prerequisites$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY[
  'workshop_state','staff_credentials','staff_sessions',
  'zukait_stock_balances','zukait_stock_reservations','zukait_stock_reservation_lots',
  'zukait_stock_material_keys','zukait_stock_brand_keys','zukait_stock_movements',
  'zukait_stock_request_receipts','zukait_purchase_invoices',
  'zukait_stock_mechanical_issues','zukait_stock_mechanical_lines','zukait_stock_mechanical_returns'
 ] LOOP
  IF to_regclass('public.'||relation) IS NULL THEN
   RAISE EXCEPTION 'NS2 requires existing public.%',relation;
  END IF;
 END LOOP;
 IF to_regprocedure('public.zukait_commit_workshop_state_v2(bigint,jsonb,text,jsonb)') IS NULL THEN
  RAISE EXCEPTION 'NS2 requires the existing Workshop CAS commit';
 END IF;
END
$prerequisites$;

-- Authoritative definition read from the isolated QA catalogue.
DO $sections$
DECLARE
 current_function oid:=to_regprocedure('public.zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)');
 expected_source text:=$body$
declare snapshot public.workshop_state%rowtype;
begin
  if jsonb_typeof(p_sections) is distinct from 'object' or p_removed is null
     or array_position(p_removed,null) is not null or p_sections ?| p_removed then
    return jsonb_build_object('ok',false,'code','invalid_workshop_sections');
  end if;
  select * into snapshot from public.workshop_state where id='main' for update;
  if not found then
    return jsonb_build_object('ok',false,'code','missing','revision',0);
  end if;
  if snapshot.revision is distinct from p_expected_revision then
    return jsonb_build_object('ok',false,'code','conflict','revision',snapshot.revision);
  end if;
  return public.zukait_commit_workshop_state_v2(
    p_expected_revision, (snapshot.data - p_removed) || p_sections, p_changed_by, p_live
  );
end;
$body$;
BEGIN
 IF current_function IS NULL THEN
  EXECUTE $create$CREATE FUNCTION public.zukait_commit_workshop_state_sections(
    p_expected_revision bigint,p_sections jsonb,p_removed text[],p_changed_by text,p_live jsonb
   ) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $create$
   ||quote_literal(expected_source);
 ELSIF NOT EXISTS(
  SELECT FROM pg_proc p WHERE p.oid=current_function AND NOT p.prosecdef
   AND p.prorettype='jsonb'::regtype
   AND p.proargnames=ARRAY['p_expected_revision','p_sections','p_removed','p_changed_by','p_live']
   AND p.proconfig=ARRAY['search_path=""']
   AND btrim(p.prosrc)=btrim(expected_source)
 ) THEN
  RAISE EXCEPTION 'Review the installed Workshop section commit before applying NS2';
 END IF;
END
$sections$;
REVOKE ALL ON FUNCTION public.zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)
 TO service_role;

ALTER TABLE public.zukait_stock_balances
 DROP CONSTRAINT IF EXISTS zukait_stock_balances_physical_check,
 DROP CONSTRAINT IF EXISTS zukait_stock_balances_reserved_check,
 DROP CONSTRAINT IF EXISTS zukait_stock_balances_check;
DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.zukait_stock_balances'::regclass
   AND conname='zukait_stock_balances_reserved_nonnegative') THEN
  ALTER TABLE public.zukait_stock_balances ADD CONSTRAINT zukait_stock_balances_reserved_nonnegative CHECK (reserved >= 0);
 END IF;
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.zukait_stock_balances'::regclass
    AND conname='zukait_stock_balances_reserved_nonnegative' AND convalidated
    AND pg_get_constraintdef(oid)='CHECK ((reserved >= (0)::numeric))')
 OR EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.zukait_stock_balances'::regclass AND contype='c'
   AND pg_get_constraintdef(oid) ~ 'reserved <= physical|physical >= ') THEN
  RAISE EXCEPTION 'Unexpected stock balance constraints';
 END IF;
END
$constraints$;


-- Assignment cutoff.
-- QA candidate: retain unknown historical lot dates as NULL until verified.
ALTER TABLE public.zukait_stock_reservation_lots
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE public.zukait_stock_reservation_lots
  ALTER COLUMN assigned_at SET DEFAULT now();
-- Explicit UTC instant equivalent to 2026-12-01 00:00 Asia/Muscat.
CREATE OR REPLACE FUNCTION public.zukait_stock_cutoff_eligible(p_assigned_at timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT coalesce(p_assigned_at >= timestamptz '2026-11-30 20:00:00+00', false) $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_cutoff_eligible(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_cutoff_eligible(timestamptz) TO service_role;

-- Assignment price fallback.
-- Read the existing approved effective-dated master only when inventory valuation is unavailable.
CREATE OR REPLACE FUNCTION public.zukait_stock_assignment_price(p_material text,p_brand text,p_unit text)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v_price numeric;
BEGIN
 SELECT (p->>'pricePerUnit')::numeric INTO v_price
 FROM public.workshop_state w CROSS JOIN LATERAL jsonb_array_elements(w.data->'consumables'->'prices') p
 WHERE w.id='main' AND p->>'materialId'=p_material AND p->>'brandId'=p_brand AND p->>'unit'=p_unit
 AND p->>'voided' IS DISTINCT FROM 'true'
 AND (p->>'effectiveFrom')::numeric <= extract(epoch from now())*1000
 ORDER BY (p->>'effectiveFrom')::numeric DESC,(p->>'createdAt')::numeric DESC NULLS LAST,p->>'id' DESC LIMIT 1;
 IF v_price IS NULL OR v_price<0 OR v_price::text IN ('NaN','Infinity','-Infinity') THEN
 RAISE EXCEPTION 'APPROVED_MATERIAL_PRICE_REQUIRED' USING errcode='22023'; END IF;
 RETURN v_price;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_assignment_price(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_assignment_price(text,text,text) TO service_role;

-- Eligible reservation.
-- NS2 6.3: calculate eligible reservation quantities from existing lots.
-- Unknown dates are excluded, not silently rewritten as December dates.
-- Read-only helper; balance mutations must use eligible deltas in step 6.4/6.5.
CREATE OR REPLACE FUNCTION public.zukait_stock_eligible_reserved(p_reservation_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
 SELECT coalesce(sum(l.quantity),0)
 FROM public.zukait_stock_reservation_lots l
 WHERE l.reservation_id=p_reservation_id
 AND public.zukait_stock_cutoff_eligible(l.assigned_at)
$$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_eligible_reserved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_eligible_reserved(uuid) TO service_role;

-- Signed stock command.
-- QA candidate only. Do not install independently of finalisation and valuation corrections.
create or replace function public.zukait_stock_command(
  p_session_hash text, p_request_id text, p_action text, p_data jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $stock$
declare
  v_actor text;
  v_role text;
  v_op text := upper(trim(coalesce(p_action,'')));
  v_hash text;
  v_receipt public.zukait_stock_request_receipts%rowtype;
  v_item public.zukait_stock_balances%rowtype;
  v_res public.zukait_stock_reservations%rowtype;
  v_lot record;
  v_material text := nullif(trim(coalesce(p_data->>'materialId','')),'');
  v_brand text := nullif(trim(coalesce(p_data->>'brandId','')),'');
  v_unit text;
  v_jc text := upper(trim(coalesce(p_data->>'jobCard','')));
  v_resid uuid;
  v_qty numeric;
  v_price numeric;
  v_total numeric := 0;
  v_delta numeric := 0;
  v_current numeric := 0;
  v_cost numeric := 0;
  v_left numeric := 0;
  v_part numeric := 0;
  v_pdelta numeric := 0;
  v_rdelta numeric := 0;
  v_eligible_before numeric := 0;
  v_eligible_actual numeric := 0;
  v_eligible_cost numeric := 0;
  v_cdelta numeric := 0;
  v_note text := trim(coalesce(p_data->>'reason',''));
  v_result jsonb;
begin
  if nullif(trim(coalesce(p_request_id,'')),'') is null or length(p_request_id)>128
    then raise exception 'REQUEST_ID_REQUIRED' using errcode='22023'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>2048
    then raise exception 'INVALID_STOCK_PAYLOAD' using errcode='22023'; end if;
  if v_op not in ('OPENING','PURCHASE','RESERVE','CHANGE','CANCEL','FINALISE','RETURN','ADJUST','MINIMUM')
    then raise exception 'UNKNOWN_STOCK_ACTION' using errcode='22023'; end if;
  -- Existing custom ZUKAIT staff auth, not Supabase auth.uid() / user metadata.
  select sc.user_id::text, sc.role
    into v_actor, v_role
    from public.staff_sessions ss
    join public.staff_credentials sc on sc.user_id=ss.user_id
   where ss.token_hash=p_session_hash
     and ss.revoked_at is null and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or (v_role not in ('Manager','Supervisor','Accountant') or (v_role='Accountant' and v_op not in ('OPENING','PURCHASE','ADJUST','MINIMUM')))
    then raise exception 'STOCK_FORBIDDEN' using errcode='42501'; end if;
  if v_op in ('OPENING','ADJUST','MINIMUM') and v_role not in ('Manager','Accountant')
    then raise exception 'MANAGER_ONLY' using errcode='42501'; end if;
  -- Accountant PURCHASE is permitted only inside an in-progress atomic invoice.
  -- A completed invoice cannot authorize another stock movement.
  if v_role='Accountant' and v_op='PURCHASE' and not exists (
    select 1 from public.zukait_purchase_invoices i
    cross join lateral (
      select x, row_number() over(order by x->>'materialId',x->>'brandId') as idx
      from jsonb_array_elements(i.fingerprint->'lines') x
    ) l
    where i.actor_id=v_actor and i.status='posted' and i.lines='[]'::jsonb
      and i.total_amount=0
      and p_request_id='invoice:'||i.id::text||':'||l.idx::text
      and p_data=jsonb_build_object('materialId',l.x->>'materialId','brandId',l.x->>'brandId',
          'quantity',(l.x->>'quantity')::numeric,'priceMethod','total','price',
          case when l.x->>'priceMethod'='unit' then round((l.x->>'quantity')::numeric*(l.x->>'price')::numeric,3)
          else (l.x->>'price')::numeric end,'reason','Purchase invoice '||i.id::text)
  ) then raise exception 'STOCK_FORBIDDEN' using errcode='42501'; end if;
  if length(v_note)>240 then raise exception 'STOCK_REASON_TOO_LONG' using errcode='22023'; end if;
  -- Prevent simultaneous identical request IDs from both inserting.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
  v_hash := md5(v_op || ':' || p_data::text);
  select * into v_receipt from public.zukait_stock_request_receipts
    where request_id=p_request_id;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>v_op or v_receipt.fingerprint<>v_hash
      then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505'; end if;
    return v_receipt.result;
  end if;
  if v_op in ('CHANGE','CANCEL','FINALISE','RETURN') then
    if coalesce(p_data->>'reservationId','')=''
      then raise exception 'RESERVATION_ID_REQUIRED' using errcode='22023'; end if;
    v_resid := (p_data->>'reservationId')::uuid;
    select * into v_res from public.zukait_stock_reservations
      where id=v_resid for update;
    if not found then raise exception 'RESERVATION_NOT_FOUND' using errcode='22023'; end if;
    if v_op<>'RETURN' and v_res.status<>'reserved'
      then raise exception 'RESERVATION_CLOSED' using errcode='22023'; end if;
    if v_op='RETURN' and v_res.status<>'finalised'
      then raise exception 'FINALISATION_REQUIRED' using errcode='22023'; end if;
    v_material:=v_res.material_id;
    v_brand:=v_res.brand_id;
    v_jc:=v_res.job_card;
  end if;
  if v_material is null or v_brand is null then
    raise exception 'MATERIAL_AND_BRAND_REQUIRED' using errcode='22023';
  end if;
  if v_op='OPENING' then
    -- Validate only against tiny, server-seeded keys; no reads of workshop_state.
    select mk.unit into v_unit from public.zukait_stock_material_keys mk
     where mk.material_id=v_material and mk.active=true;
    if v_unit is null or not exists (
      select 1 from public.zukait_stock_brand_keys bk where bk.brand_id=v_brand and bk.active=true
    ) then raise exception 'STOCK_MASTER_KEY_NOT_FOUND' using errcode='22023'; end if;
    v_qty := nullif(p_data->>'quantity','')::numeric;
    v_price := nullif(p_data->>'unitCost','')::numeric;
    -- Manager must explicitly attest a physically counted quantity and its
    -- source/reference. Never accept UI examples or an implied old balance.
    if p_data->>'countConfirmed' is distinct from 'true' or
       length(v_note) not between 5 and 180 then
      raise exception 'PHYSICAL_COUNT_CONFIRMATION_REQUIRED' using errcode='22023';end if;
    if v_qty is null or v_qty<=0 or v_price is null or v_price<=0 or
       pg_catalog.round(v_qty,4)<>v_qty then
      raise exception 'INVALID_OPENING' using errcode='22023';end if;
    if v_unit='Piece' and pg_catalog.trunc(v_qty)<>v_qty then
      raise exception 'PIECE_WHOLE_REQUIRED' using errcode='22023';end if;
    v_total:=v_qty*v_price;
    -- The Master-link creates a ZERO placeholder; an untouched placeholder
    -- may be opened exactly once, without losing any recorded stock value.
    insert into public.zukait_stock_balances(material_id,brand_id,unit,physical,reserved,stock_value)
      values(v_material,v_brand,v_unit,0,0,0)
      on conflict(material_id,brand_id) do nothing;
    select * into v_item from public.zukait_stock_balances
      where material_id=v_material and brand_id=v_brand for update;
    if v_item.unit<>v_unit or v_item.physical<>0 or v_item.reserved<>0
       or v_item.stock_value<>0 or exists (
         select 1 from public.zukait_stock_movements mov
          where mov.material_id=v_material and mov.brand_id=v_brand
            and mov.action in ('OPENING','PURCHASE','RESERVE','FINALISE','MECHANICAL_ISSUE','ADJUST')
       ) then raise exception 'OPENING_ALREADY_RECORDED' using errcode='23505';end if;
    update public.zukait_stock_balances set physical=v_qty,stock_value=v_total,
      updated_at=now()
      where material_id=v_material and brand_id=v_brand returning * into v_item;
    v_pdelta:=v_qty; v_cdelta:=v_total;
  else
    -- Brand-new materials can be purchased directly after their existing Master
    -- IDs are synced into the tiny catalog. No separate zero-balance setup click.
    if v_op='PURCHASE' then
      insert into public.zukait_stock_balances(material_id,brand_id,unit,physical,reserved,stock_value)
      select mk.material_id,bk.brand_id,mk.unit,0,0,0
        from public.zukait_stock_material_keys mk
        cross join public.zukait_stock_brand_keys bk
       where mk.material_id=v_material and mk.active=true
         and bk.brand_id=v_brand and bk.active=true
      on conflict (material_id,brand_id) do nothing;
    end if;
    select * into v_item from public.zukait_stock_balances
      where material_id=v_material and brand_id=v_brand for update;
    if not found then raise exception 'OPENING_STOCK_REQUIRED' using errcode='22023'; end if;
    if v_op in ('PURCHASE','RESERVE') then
      v_qty:=nullif(p_data->>'quantity','')::numeric;
      if v_qty is null or v_qty<=0
        then raise exception 'INVALID_QUANTITY' using errcode='22023'; end if;
    end if;
    if v_op='PURCHASE' then
      v_price:=nullif(p_data->>'price','')::numeric;
      if v_price is null or v_price<=0
        then raise exception 'INVALID_PRICE' using errcode='22023'; end if;
      if p_data->>'priceMethod'='total' then v_total:=v_price;
      elsif p_data->>'priceMethod'='unit' then v_total:=v_price*v_qty;
      else raise exception 'PRICE_METHOD_REQUIRED' using errcode='22023'; end if;
      -- NS2: purchases first cover the quantity deficit; only remaining units enter inventory valuation.
      v_cdelta := round(v_total * least(v_qty,greatest(0,v_item.physical+v_qty))/v_qty,8);
      update public.zukait_stock_balances
        set physical=physical+v_qty, stock_value=stock_value+v_cdelta, updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
      v_pdelta:=v_qty;
    elsif v_op='RESERVE' then
      if v_jc='' or length(v_jc)>36 then raise exception 'JOB_CARD_REQUIRED' using errcode='22023'; end if;
      -- NS2: reservations may exceed available stock.
      v_price:=case when v_item.physical<=0 or v_item.stock_value<=0 then public.zukait_stock_assignment_price(v_material,v_brand,v_item.unit) else v_item.stock_value/v_item.physical end;
      insert into public.zukait_stock_reservations(material_id,brand_id,job_card,reserved_qty,created_by)
        values(v_material,v_brand,v_jc,v_qty,v_actor) returning * into v_res;
      v_resid:=v_res.id;
      insert into public.zukait_stock_reservation_lots(reservation_id,quantity,unit_cost)
        values(v_resid,v_qty,v_price);
      update public.zukait_stock_balances set reserved=reserved+v_qty,updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
      v_rdelta:=v_qty; v_note:='Cost locked on suggestion';
    elsif v_op='CHANGE' then
      v_qty:=nullif(p_data->>'quantity','')::numeric;
      if v_qty is null or v_qty<0 then raise exception 'INVALID_QUANTITY' using errcode='22023'; end if;
      v_eligible_before:=public.zukait_stock_eligible_reserved(v_resid);
      v_delta:=v_qty-v_res.reserved_qty;
      -- NS2: additional reservations may exceed available stock.
      if v_delta>0 then
        v_price:=case when v_item.physical<=0 or v_item.stock_value<=0 then public.zukait_stock_assignment_price(v_material,v_brand,v_item.unit) else v_item.stock_value/v_item.physical end;
        insert into public.zukait_stock_reservation_lots(reservation_id,quantity,unit_cost)
          values(v_resid,v_delta,v_price);
      elsif v_delta<0 then
        v_left:=-v_delta;
        for v_lot in
          select id,quantity from public.zukait_stock_reservation_lots
          where reservation_id=v_resid order by id desc for update
        loop
          v_part:=least(v_left,v_lot.quantity);
          if v_part=v_lot.quantity then
            delete from public.zukait_stock_reservation_lots where id=v_lot.id;
          else
            update public.zukait_stock_reservation_lots
              set quantity=quantity-v_part where id=v_lot.id;
          end if;
          v_left:=v_left-v_part;
          exit when v_left=0;
        end loop;
        if v_left>0 then raise exception 'LOT_BALANCE_MISMATCH' using errcode='23514'; end if;
      end if;
      update public.zukait_stock_reservations set reserved_qty=v_qty,
        status=case when v_qty=0 then 'cancelled' else 'reserved' end
        where id=v_resid returning * into v_res;
      v_rdelta:=public.zukait_stock_eligible_reserved(v_resid)-v_eligible_before;
      update public.zukait_stock_balances set reserved=reserved+v_rdelta,updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
    elsif v_op='CANCEL' then
      v_rdelta:=-public.zukait_stock_eligible_reserved(v_resid);
      delete from public.zukait_stock_reservation_lots where reservation_id=v_resid;
      update public.zukait_stock_reservations set status='cancelled',reserved_qty=0
        where id=v_resid returning * into v_res;
      update public.zukait_stock_balances set reserved=reserved+v_rdelta,updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
    elsif v_op='FINALISE' then
      v_qty:=nullif(p_data->>'actualQuantity','')::numeric;
      if v_qty is null or v_qty<0 or v_qty::text in ('NaN','Infinity','-Infinity')
        then raise exception 'INVALID_ACTUAL_QUANTITY' using errcode='22023'; end if;
      -- Actual excess is a new eligible lot, not a historical assignment.
      -- Capture the original eligible reservation before adding the excess.
      v_eligible_before:=public.zukait_stock_eligible_reserved(v_resid);
      if v_qty>v_res.reserved_qty then
        v_price:=case when v_item.physical<=0 or v_item.stock_value<=0 then public.zukait_stock_assignment_price(v_material,v_brand,v_item.unit) else v_item.stock_value/v_item.physical end;
        insert into public.zukait_stock_reservation_lots(reservation_id,quantity,unit_cost)
          values(v_resid,v_qty-v_res.reserved_qty,v_price);
      end if;
      v_left:=v_qty;
      for v_lot in select id,quantity,unit_cost,assigned_at from public.zukait_stock_reservation_lots
          where reservation_id=v_resid order by assigned_at asc nulls first,id asc for update
      loop
        v_part:=least(v_left,v_lot.quantity);
        update public.zukait_stock_reservation_lots
          set used_qty=v_part where id=v_lot.id;
        v_cost:=v_cost+v_part*v_lot.unit_cost;
        if public.zukait_stock_cutoff_eligible(v_lot.assigned_at) then
          v_eligible_actual:=v_eligible_actual+v_part;
          v_eligible_cost:=v_eligible_cost+v_part*v_lot.unit_cost;
        end if;
        v_left:=v_left-v_part;
        exit when v_left=0;
      end loop;
      if v_left>0 then raise exception 'LOT_BALANCE_MISMATCH' using errcode='23514'; end if;
      -- Preserve locked job cost; inventory cannot consume more value than it holds.
      v_cdelta := -case when v_eligible_actual=0 then 0 when v_item.physical<=v_eligible_actual then v_item.stock_value else least(v_item.stock_value,v_eligible_cost) end;
      v_rdelta:=-v_eligible_before;
      update public.zukait_stock_reservations
        set status='finalised',reserved_qty=0,actual_qty=v_qty,final_cost=v_cost,finalised_at=now()
        where id=v_resid returning * into v_res;
      update public.zukait_stock_balances set
        physical=physical-v_eligible_actual, reserved=reserved+v_rdelta,
        stock_value=stock_value+v_cdelta,
        updated_at=now() where material_id=v_material and brand_id=v_brand
        returning * into v_item;
      v_pdelta:=-v_eligible_actual;
      v_note:='Actual finalisation; unused reservation released';
    elsif v_op='RETURN' then
      v_qty:=nullif(p_data->>'quantity','')::numeric;
      if v_qty is null or v_qty<=0 or v_qty>v_res.actual_qty-v_res.returned_qty
        then raise exception 'RETURN_EXCEEDS_ACTUAL' using errcode='22023'; end if;
      v_left:=v_qty;
      for v_lot in select id,used_qty,returned_qty,unit_cost,assigned_at
        from public.zukait_stock_reservation_lots
        where reservation_id=v_resid order by assigned_at desc nulls last,id desc for update
      loop
        v_part:=least(v_left,v_lot.used_qty-v_lot.returned_qty);
        if v_part>0 then
          update public.zukait_stock_reservation_lots set returned_qty=returned_qty+v_part
            where id=v_lot.id;
          v_cost:=v_cost+v_part*v_lot.unit_cost;
        if public.zukait_stock_cutoff_eligible(v_lot.assigned_at) then
          v_eligible_actual:=v_eligible_actual+v_part;
          v_eligible_cost:=v_eligible_cost+v_part*v_lot.unit_cost;
        end if;
          v_left:=v_left-v_part;
        end if;
        exit when v_left=0;
      end loop;
      if v_left>0 then raise exception 'RETURN_LOT_MISMATCH' using errcode='23514'; end if;
      update public.zukait_stock_reservations
        set returned_qty=returned_qty+v_qty,return_credit=return_credit+v_cost
        where id=v_resid returning * into v_res;
      -- Credit inventory only for units remaining above zero after the return.
      -- Job return credit remains based on the original locked lot cost.
      v_cdelta := case when v_eligible_actual=0 then 0 else round(v_eligible_cost * least(v_eligible_actual,greatest(0,v_item.physical+v_eligible_actual))/v_eligible_actual,8) end;
      update public.zukait_stock_balances
        set physical=physical+v_eligible_actual,stock_value=stock_value+v_cdelta,updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
      v_pdelta:=v_eligible_actual;
    elsif v_op='ADJUST' then
      if v_note='' then raise exception 'REASON_REQUIRED' using errcode='22023'; end if;
      v_qty:=nullif(p_data->>'countedQuantity','')::numeric;
      -- Physical count cannot be negative; outstanding reservations may exceed it.
      if v_qty is null or v_qty<0 or v_qty::text in ('NaN','Infinity','-Infinity')
        then raise exception 'INVALID_COUNTED_QUANTITY' using errcode='22023'; end if;
      v_delta:=v_qty-v_item.physical;
      v_price:=case when v_item.physical<=0 then 0 else v_item.stock_value/v_item.physical end;
      v_total:=v_delta*v_price;
      update public.zukait_stock_balances
        set physical=v_qty, stock_value=case when v_qty=0 then 0 else stock_value+v_total end,
            updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
      v_pdelta:=v_delta; v_cdelta:=v_total;
    elsif v_op='MINIMUM' then
      v_qty:=nullif(p_data->>'minimum','')::numeric;
      if v_qty is null or v_qty<0 then raise exception 'INVALID_MINIMUM' using errcode='22023'; end if;
      update public.zukait_stock_balances set minimum=v_qty,updated_at=now()
        where material_id=v_material and brand_id=v_brand returning * into v_item;
    end if;
  end if;
  -- One small movement per transaction; no workshop snapshot, no large payload.
  insert into public.zukait_stock_movements
    (material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,job_card,
     reservation_id,actor_id,request_id,note)
    values (v_material,v_brand,v_op,v_pdelta,v_rdelta,v_cdelta,
      nullif(v_jc,''),v_resid,v_actor,p_request_id,v_note);
  v_result:=pg_catalog.jsonb_build_object(
    'materialId',v_item.material_id,'brandId',v_item.brand_id,
    'physical',v_item.physical,'reserved',v_item.reserved,
    'available',v_item.physical-v_item.reserved,'unit',v_item.unit,
    'stockValue',v_item.stock_value,'averageCost',
       case when v_item.physical<=0 then 0 else v_item.stock_value/v_item.physical end,
    'minimum',v_item.minimum,'reservationId',v_resid,
    'costDelta',v_cdelta,'physicalDelta',v_pdelta,'reservedDelta',v_rdelta
  );
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(p_request_id,v_actor,v_op,v_hash,v_result);
  return v_result;
end
$stock$;
REVOKE ALL ON FUNCTION public.zukait_stock_command(text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_command(text,text,text,jsonb) TO service_role;

-- Mechanical signed stock.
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

-- Painting reserve batch.
-- QA candidate: atomic Painting reservation batch; no client activation.
-- Each line has a stable request suffix and either a new reservation or an existing one.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_reserve_batch(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_actor text; v_fp text; v_prior public.zukait_stock_request_receipts%rowtype; l jsonb; i integer:=0; receipts jsonb:='[]'::jsonb; r jsonb; op text; d jsonb;
BEGIN
 IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 16 AND 100 OR p_job_card IS NULL OR trim(p_job_card)='' OR upper(trim(p_job_card))='ID001' OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PAINTING_BATCH'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_PAINTING_BATCH'; END IF;
 SELECT sc.user_id INTO v_actor FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF v_actor IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 v_fp:=pg_catalog.md5('PAINTING_RESERVE_BATCH:'||jsonb_build_object('job',upper(trim(p_job_card)),'lines',p_lines)::text);
 SELECT * INTO v_prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF v_prior.actor_id<>v_actor OR v_prior.action<>'PAINTING_RESERVE_BATCH' OR v_prior.fingerprint<>v_fp THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN v_prior.result;
 END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(p_lines) ORDER BY value->>'materialId',value->>'brandId',value->>'reservationId' LOOP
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
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result) VALUES(p_request_id,v_actor,'PAINTING_RESERVE_BATCH',v_fp,receipts);
 RETURN receipts;
END $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_painting_reserve_batch(text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_reserve_batch(text,text,text,jsonb) TO service_role;

-- Painting actual only.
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

-- Painting actual batch.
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

-- Painting issue legacy guard.
-- QA candidate. Install with the three Painting issue command candidates.
CREATE OR REPLACE FUNCTION public.zukait_guard_painting_issue_state()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 old_section jsonb;
 new_section jsonb;
 old_issues jsonb;
 new_issues jsonb;
 protected_ids text[];
 old_rows jsonb;
 new_rows jsonb;
 old_audit jsonb;
 new_audit jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN old_section:=OLD.data->'consumables'; END IF;
 IF TG_OP<>'DELETE' THEN new_section:=NEW.data->'consumables'; END IF;
 IF old_section IS DISTINCT FROM new_section THEN
  -- The atomic commit helper scopes this authorization to the exact payload and revision.
  IF TG_OP='UPDATE' AND current_setting('zukait.painting_issue_commit',true)
   = OLD.revision::text||':'||md5(new_section::text) THEN
   RETURN NEW;
  END IF;
  old_issues:=CASE WHEN jsonb_typeof(old_section->'issues')='array' THEN old_section->'issues' ELSE '[]'::jsonb END;
  new_issues:=CASE WHEN jsonb_typeof(new_section->'issues')='array' THEN new_section->'issues' ELSE '[]'::jsonb END;
  SELECT array_agg(DISTINCT x->>'id') INTO protected_ids
  FROM jsonb_array_elements(old_issues||new_issues) x
  WHERE x->>'department'='Painting' AND jsonb_typeof(x->'stockReceipts')='array';
  IF protected_ids IS NOT NULL THEN
   -- Include every occurrence of an owned ID, even a duplicate stripped of stockReceipts.
   SELECT jsonb_agg(x ORDER BY x) INTO old_rows FROM jsonb_array_elements(old_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting' AND jsonb_typeof(x->'stockReceipts')='array');
   SELECT jsonb_agg(x ORDER BY x) INTO new_rows FROM jsonb_array_elements(new_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting' AND jsonb_typeof(x->'stockReceipts')='array');
   IF old_rows IS DISTINCT FROM new_rows THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
   SELECT jsonb_agg(x ORDER BY n) INTO old_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(old_section->'audit')='array' THEN old_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   SELECT jsonb_agg(x ORDER BY n) INTO new_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(new_section->'audit')='array' THEN new_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   IF old_audit IS DISTINCT FROM new_audit THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.zukait_guard_painting_issue_state() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.zukait_commit_painting_issue_section(
 p_expected_revision bigint,p_changed_by text,p_consumables jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 previous_scope text:=current_setting('zukait.painting_issue_commit',true);
 result jsonb;
BEGIN
 PERFORM set_config('zukait.painting_issue_commit',p_expected_revision::text||':'||md5(p_consumables::text),true);
 result:=public.zukait_commit_workshop_state_sections(p_expected_revision=>p_expected_revision,p_changed_by=>p_changed_by,
  p_live=>'[]'::jsonb,p_sections=>jsonb_build_object('consumables',p_consumables),p_removed=>ARRAY[]::text[]);
 PERFORM set_config('zukait.painting_issue_commit',coalesce(previous_scope,''),true);
 RETURN result;
END $$;
-- This helper is internal to the command functions. Do not grant it to service_role.
REVOKE ALL ON FUNCTION public.zukait_commit_painting_issue_section(bigint,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE TRIGGER zz_painting_issue_state_guard BEFORE INSERT OR UPDATE OF data OR DELETE ON public.workshop_state
FOR EACH ROW EXECUTE FUNCTION public.zukait_guard_painting_issue_state();

-- Painting issue atomic.
-- QA candidate: atomic Painting issue + stock reservation + existing section commit.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_atomic(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_row jsonb,p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; old jsonb; row_data jsonb; receipts jsonb; result jsonb; j jsonb; k text:=coalesce(p_row->>'type','issued');
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF k NOT IN ('issued','additional') THEN RAISE EXCEPTION 'INVALID_ISSUE_TYPE'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$' OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 OR jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_ISSUE'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-painting-issue:'||p_request_id,0));
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 c:=case when jsonb_typeof(w.data->'consumables')='object' then w.data->'consumables' else '{}'::jsonb end;
 SELECT x INTO old FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x WHERE x->>'clientRequestId'=p_request_id;
 IF FOUND THEN
 IF old->>'createdBy' IS DISTINCT FROM a OR old->>'requestFingerprint' IS DISTINCT FROM p_row->>'requestFingerprint' OR old->>'jobCard' IS DISTINCT FROM p_job_card OR old->>'type' IS DISTINCT FROM k OR old->'lines' IS DISTINCT FROM p_row->'lines' THEN RAISE EXCEPTION 'REQUEST_CONFLICT'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',old,'revision',w.revision,'replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]'::jsonb)) x WHERE upper(x->>'no')=upper(p_job_card);
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED') OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true' THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF (k='issued' AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'type'='issued' AND x->>'voided' IS DISTINCT FROM 'true')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'locked'='true' AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ISSUE_ALREADY_FINISHED'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE x ? 'reservationId' OR NOT EXISTS(SELECT 1 FROM public.zukait_stock_material_keys m WHERE m.material_id=x->>'materialId' AND m.active AND m.department IN ('Painting','Both'))) THEN RAISE EXCEPTION 'INVALID_PAINTING_MATERIAL'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_lines))<>(SELECT count(DISTINCT jsonb_build_array(x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x) THEN RAISE EXCEPTION 'DUPLICATE_MATERIAL_BRAND'; END IF;
 IF p_row->'lines' IS DISTINCT FROM p_lines THEN RAISE EXCEPTION 'ISSUE_LINES_MISMATCH'; END IF;
 receipts:=public.zukait_stock_painting_reserve_batch(p_session_hash,p_request_id,p_job_card,p_lines);
 row_data:=p_row||jsonb_build_object('id',k||'-'||p_request_id,'clientRequestId',p_request_id,'jobCard',p_job_card,'department','Painting','type',k,'locked',true,'createdBy',a,'createdAt',floor(extract(epoch from now())*1000),'stockReceipts',receipts);
 result:=public.zukait_commit_painting_issue_section(w.revision,a,c||jsonb_build_object('issues',coalesce(c->'issues','[]'::jsonb)||jsonb_build_array(row_data)));
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'ISSUE_COMMIT_UNCONFIRMED'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',row_data,'revision',result->'revision');
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint) TO service_role;

-- Painting issue correct atomic.
-- B1.2 QA candidate: quantity-only correction of existing Painting reservations.
-- Install only with the NS2 stock command and section commit dependencies.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_correct_atomic(
 p_session_hash text,p_request_id text,p_issue_id text,p_lines jsonb,p_reason text,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; actor_role text; actor_name text; w public.workshop_state%rowtype;
 prior public.zukait_stock_request_receipts%rowtype; fp text;
 c jsonb; old_row jsonb; new_row jsonb; j jsonb; l jsonb; patch jsonb;
 receipt jsonb; stock_result jsonb; res public.zukait_stock_reservations%rowtype;
 new_lines jsonb:='[]'; changes jsonb:='[]'; issues jsonb; audit jsonb;
 committed jsonb; result jsonb; q numeric; n integer:=0; at_ms bigint;
 reason text:=trim(coalesce(p_reason,''));
BEGIN
 SELECT sc.user_id,sc.role,sc.display_name INTO a,actor_role,actor_name
 FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$'
 OR nullif(trim(p_issue_id),'') IS NULL OR length(reason) NOT BETWEEN 1 AND 240
 OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_ISSUE_CORRECTION'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_ISSUE_CORRECTION'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE
 jsonb_typeof(x) IS DISTINCT FROM 'object' OR nullif(x->>'materialId','') IS NULL
 OR nullif(x->>'brandId','') IS NULL OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number'
 OR (x-'materialId'-'brandId'-'quantity') <> '{}'::jsonb)
 OR (SELECT count(*) FROM jsonb_array_elements(p_lines)) <>
 (SELECT count(DISTINCT jsonb_build_array(x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x)
 THEN RAISE EXCEPTION 'INVALID_CORRECTION_LINES'; END IF;
 -- Match issue/Actual transaction lock order: workshop first, then stock.
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WORKSHOP_NOT_FOUND'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 fp:=md5(jsonb_build_object('action','PAINTING_ISSUE_CORRECT','issue',p_issue_id,'lines',p_lines,'reason',reason)::text);
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ISSUE_CORRECT' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x INTO STRICT old_row FROM jsonb_array_elements(coalesce(c->'issues','[]')) x WHERE x->>'id'=p_issue_id;
 IF old_row->>'department' IS DISTINCT FROM 'Painting' OR coalesce(old_row->>'type','') NOT IN ('issued','additional')
 OR old_row->>'voided'='true' OR old_row->>'locked' IS DISTINCT FROM 'true'
 OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ISSUE_NOT_CORRECTABLE'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]')) x WHERE upper(x->>'no')=upper(old_row->>'jobCard');
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true'
 THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]')) x
 WHERE upper(x->>'jobCard')=upper(old_row->>'jobCard') AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS'; END IF;
 -- Only existing pairs may be corrected; no new reservation or repricing.
 IF jsonb_array_length(old_row->'lines')<>jsonb_array_length(old_row->'stockReceipts')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(old_row->'lines') y WHERE y->>'materialId'=x->>'materialId' AND y->>'brandId'=x->>'brandId'))
 THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
 FOR patch IN SELECT value FROM jsonb_array_elements(p_lines) ORDER BY value->>'materialId',value->>'brandId' LOOP
  SELECT x INTO STRICT l FROM jsonb_array_elements(old_row->'lines') x
  WHERE x->>'materialId'=patch->>'materialId' AND x->>'brandId'=patch->>'brandId';
  SELECT x INTO STRICT receipt FROM jsonb_array_elements(old_row->'stockReceipts') x
  WHERE x->>'materialId'=patch->>'materialId' AND x->>'brandId'=patch->>'brandId';
  SELECT * INTO STRICT res FROM public.zukait_stock_reservations WHERE id=(receipt->>'reservationId')::uuid FOR UPDATE;
  IF res.job_card IS DISTINCT FROM upper(old_row->>'jobCard') OR res.material_id IS DISTINCT FROM l->>'materialId'
  OR res.brand_id IS DISTINCT FROM l->>'brandId' OR res.status<>'reserved'
  OR res.reserved_qty IS DISTINCT FROM (l->>'quantity')::numeric
  THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  q:=(patch->>'quantity')::numeric;
  IF q<=0 OR round(q,4)<>q OR (l->>'unit'='Piece' AND trunc(q)<>q)
  THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
  IF q<>res.reserved_qty THEN
   n:=n+1;
   stock_result:=public.zukait_stock_command(p_session_hash,p_request_id||'-correct-'||n,'CHANGE',
    jsonb_build_object('reservationId',res.id,'quantity',q,'reason',reason));
   IF stock_result->>'reservationId' IS DISTINCT FROM res.id::text THEN RAISE EXCEPTION 'STOCK_CHANGE_UNCONFIRMED'; END IF;
   changes:=changes||jsonb_build_array(stock_result);
  END IF;
 END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'NO_QUANTITY_CHANGE'; END IF;
 SELECT jsonb_agg(CASE WHEN p.value IS NULL THEN t.value ELSE t.value||jsonb_build_object('quantity',p.value->'quantity') END ORDER BY t.pos)
 INTO new_lines FROM jsonb_array_elements(old_row->'lines') WITH ORDINALITY t(value,pos)
 LEFT JOIN jsonb_array_elements(p_lines) p(value) ON p.value->>'materialId'=t.value->>'materialId' AND p.value->>'brandId'=t.value->>'brandId';
 at_ms:=floor(extract(epoch from now())*1000);
 new_row:=old_row||jsonb_build_object('lines',new_lines,'correctedAt',at_ms,'correctedBy',a,
 'correctedByName',coalesce(actor_name,a),'correctedByRole',actor_role,'correctionReason',reason);
 SELECT jsonb_agg(CASE WHEN x.value->>'id'=p_issue_id THEN new_row ELSE x.value END ORDER BY x.pos)
 INTO issues FROM jsonb_array_elements(c->'issues') WITH ORDINALITY x(value,pos);
 audit:=jsonb_build_object('id','issue-correction-'||p_request_id,'type','ISSUE_CORRECTED','entityId',p_issue_id,
 'entityType',old_row->>'type','jobCard',old_row->>'jobCard','by',a,'at',at_ms,'reason',reason,
 'before',old_row,'after',new_row,'stockChanges',changes);
 committed:=public.zukait_commit_painting_issue_section(w.revision,a,c||jsonb_build_object('issues',issues,
 'audit',coalesce(c->'audit','[]')||jsonb_build_array(audit)));
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
 SELECT 1 FROM public.workshop_state s WHERE s.id='main' AND s.data->'consumables'->'issues'=issues
 AND s.data->'consumables'->'audit' @> jsonb_build_array(audit))
 THEN RAISE EXCEPTION 'ISSUE_CORRECTION_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','stockChanges',changes);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ISSUE_CORRECT',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint) TO service_role;

-- Painting issue cancel atomic.
-- QA candidate: atomic Painting assignment cancellation.
-- Install only with the NS2 stock command and section commit dependencies.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_cancel_atomic(
 p_session_hash text,p_request_id text,p_issue_id text,p_reason text,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; actor_role text; actor_name text; w public.workshop_state%rowtype;
 prior public.zukait_stock_request_receipts%rowtype; fp text;
 c jsonb; old_row jsonb; new_row jsonb; j jsonb; l jsonb; patch jsonb;
 receipt jsonb; stock_result jsonb; res public.zukait_stock_reservations%rowtype;
 new_lines jsonb:='[]'; changes jsonb:='[]'; issues jsonb; audit jsonb;
 committed jsonb; result jsonb; q numeric; n integer:=0; at_ms bigint;
 reason text:=trim(coalesce(p_reason,''));
BEGIN
 SELECT sc.user_id,sc.role,sc.display_name INTO a,actor_role,actor_name
 FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$'
 OR nullif(trim(p_issue_id),'') IS NULL OR length(reason) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'INVALID_ISSUE_CANCELLATION'; END IF;
 -- Match issue/Actual transaction lock order: workshop first, then stock.
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WORKSHOP_NOT_FOUND'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 fp:=md5(jsonb_build_object('action','PAINTING_ISSUE_CANCEL','issue',p_issue_id,'reason',reason)::text);
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ISSUE_CANCEL' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x INTO STRICT old_row FROM jsonb_array_elements(coalesce(c->'issues','[]')) x WHERE x->>'id'=p_issue_id;
 IF old_row->>'department' IS DISTINCT FROM 'Painting' OR coalesce(old_row->>'type','') NOT IN ('issued','additional')
 OR old_row->>'voided'='true' OR old_row->>'locked' IS DISTINCT FROM 'true'
 OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ISSUE_NOT_CANCELLABLE'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]')) x WHERE upper(x->>'no')=upper(old_row->>'jobCard');
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true'
 THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]')) x
 WHERE upper(x->>'jobCard')=upper(old_row->>'jobCard') AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS'; END IF;
 IF jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(old_row->'lines') NOT BETWEEN 1 AND 100 OR jsonb_array_length(old_row->'lines')<>jsonb_array_length(old_row->'stockReceipts') THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(old_row->'lines') ORDER BY value->>'materialId',value->>'brandId' LOOP
  SELECT x INTO STRICT receipt FROM jsonb_array_elements(old_row->'stockReceipts') x
  WHERE x->>'materialId'=l->>'materialId' AND x->>'brandId'=l->>'brandId';
  SELECT * INTO STRICT res FROM public.zukait_stock_reservations WHERE id=(receipt->>'reservationId')::uuid FOR UPDATE;
  IF res.job_card IS DISTINCT FROM upper(old_row->>'jobCard') OR res.material_id IS DISTINCT FROM l->>'materialId'
  OR res.brand_id IS DISTINCT FROM l->>'brandId' OR res.status<>'reserved'
  OR res.reserved_qty IS DISTINCT FROM (l->>'quantity')::numeric
  THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  n:=n+1;
  stock_result:=public.zukait_stock_command(p_session_hash,p_request_id||'-cancel-'||n,'CHANGE',jsonb_build_object('reservationId',res.id,'quantity',0,'reason',reason));
  IF stock_result->>'reservationId' IS DISTINCT FROM res.id::text OR NOT EXISTS(SELECT 1 FROM public.zukait_stock_reservations z WHERE z.id=res.id AND z.reserved_qty=0 AND z.status='cancelled') THEN RAISE EXCEPTION 'STOCK_CANCEL_UNCONFIRMED'; END IF;
  changes:=changes||jsonb_build_array(stock_result);
 END LOOP;
 at_ms:=floor(extract(epoch from now())*1000);
 new_row:=old_row||jsonb_build_object('voided',true,'voidedAt',at_ms,'voidedBy',a,
 'voidedByName',coalesce(actor_name,a),'voidedByRole',actor_role,'voidReason',reason);
 SELECT jsonb_agg(CASE WHEN x.value->>'id'=p_issue_id THEN new_row ELSE x.value END ORDER BY x.pos)
 INTO issues FROM jsonb_array_elements(c->'issues') WITH ORDINALITY x(value,pos);
 audit:=jsonb_build_object('id','issue-cancellation-'||p_request_id,'type','ISSUE_VOIDED','entityId',p_issue_id,
 'entityType',old_row->>'type','jobCard',old_row->>'jobCard','by',a,'at',at_ms,'reason',reason,
 'before',old_row,'after',new_row,'stockChanges',changes);
 committed:=public.zukait_commit_painting_issue_section(w.revision,a,c||jsonb_build_object('issues',issues,
 'audit',coalesce(c->'audit','[]')||jsonb_build_array(audit)));
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
 SELECT 1 FROM public.workshop_state s WHERE s.id='main' AND s.data->'consumables'->'issues'=issues
 AND s.data->'consumables'->'audit' @> jsonb_build_array(audit))
 THEN RAISE EXCEPTION 'ISSUE_CANCELLATION_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','stockChanges',changes);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ISSUE_CANCEL',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) TO service_role;
