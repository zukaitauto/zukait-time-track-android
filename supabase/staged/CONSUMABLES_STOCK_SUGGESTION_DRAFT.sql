-- STAGED ONLY: internal server-side draft reservation foundation.
-- Requires compact stock foundation and command RPC. Do not install in production
-- before the authenticated job-card workflow, publish/issue lifecycle and QA are complete.
-- The calling server must independently authorize the open Painting job card and
-- provide a stable draft ID. Never expose this RPC directly to a browser.
begin;
create table if not exists public.zukait_stock_suggestion_drafts (
  draft_id text primary key check (length(draft_id) between 1 and 100),
  job_card text not null check (length(job_card) between 1 and 36),
  owner_id text not null,
  revision integer not null default 0 check (revision>=0),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  published_by text,
  issued_at timestamptz,
  issued_by text
);
create table if not exists public.zukait_stock_suggestion_draft_lines (
  draft_id text not null references public.zukait_stock_suggestion_drafts(draft_id),
  material_id text not null,
  brand_id text not null,
  reservation_id uuid not null unique references public.zukait_stock_reservations(id),
  primary key(draft_id,material_id,brand_id)
);
alter table public.zukait_stock_suggestion_drafts enable row level security;
alter table public.zukait_stock_suggestion_draft_lines enable row level security;
revoke all on public.zukait_stock_suggestion_drafts,public.zukait_stock_suggestion_draft_lines from public,anon,authenticated;
grant select,insert,update,delete on public.zukait_stock_suggestion_drafts,public.zukait_stock_suggestion_draft_lines to service_role;

create or replace function public.zukait_stock_save_suggestion_draft(
  p_session_hash text,p_request_id text,p_draft_id text,p_job_card text,
  p_expected_revision integer,p_lines jsonb
) returns jsonb
language plpgsql security invoker set search_path=''
as $fn$
declare
  v_actor text; v_role text;
  v_job text:=upper(trim(coalesce(p_job_card,'')));
  v_draft public.zukait_stock_suggestion_drafts%rowtype;
  v_receipt public.zukait_stock_request_receipts%rowtype;
  v_key text; v_hash text; v_child text;
  v_row record; v_res public.zukait_stock_reservations%rowtype;
  v_reply jsonb; v_result jsonb;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_draft_id is null or p_draft_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or v_job='' or length(v_job)>36 or p_expected_revision is null or p_expected_revision<0
     or p_lines is null or jsonb_typeof(p_lines)<>'array' then
    raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023';
  end if;
  if jsonb_array_length(p_lines)>50 or octet_length(p_lines::text)>16384 then
    raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023';
  end if;
  -- Explicit numeric validation before casts or rounding; unknown fields rejected.
  if exists(select 1 from jsonb_array_elements(p_lines) e
    where jsonb_typeof(e)<>'object' or not (e ?& array['materialId','brandId','quantity'])
       or e - 'materialId' - 'brandId' - 'quantity' <> '{}'::jsonb
       or jsonb_typeof(e->'materialId')<>'string' or jsonb_typeof(e->'brandId')<>'string'
       or length(trim(e->>'materialId')) not between 1 and 120
       or length(trim(e->>'brandId')) not between 1 and 120
       or jsonb_typeof(e->'quantity')<>'number') then
    raise exception 'INVALID_SUGGESTION_LINE' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_lines) e
     where (e->>'quantity')::numeric<=0 or (e->>'quantity')::numeric>=100000000000000
       or round((e->>'quantity')::numeric,4)<>(e->>'quantity')::numeric)
     or exists(select 1 from jsonb_array_elements(p_lines) e
       group by e->>'materialId',e->>'brandId' having count(*)>1) then
    raise exception 'INVALID_SUGGESTION_LINE' using errcode='22023';
  end if;
  v_key:='suggestion-draft:'||p_request_id;
  v_hash:=md5(jsonb_build_array(p_draft_id,v_job,p_expected_revision,p_lines)::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_DRAFT' or v_receipt.fingerprint<>v_hash then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';
    end if;
    return v_receipt.result;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||p_draft_id,0));
  insert into public.zukait_stock_suggestion_drafts(draft_id,job_card,owner_id)
    values(p_draft_id,v_job,v_actor) on conflict(draft_id) do nothing;
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=p_draft_id for update;
  if v_draft.job_card<>v_job or (v_draft.owner_id<>v_actor and v_role<>'Manager') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if v_draft.published_at is not null then
    raise exception 'SUGGESTION_DRAFT_PUBLISHED' using errcode='23505';
  end if;
  if v_draft.revision<>p_expected_revision then
    raise exception 'SUGGESTION_REVISION_CONFLICT' using errcode='23505';
  end if;
  -- Deterministic pair order. Existing single-item RPC handles locking, audit,
  -- weighted-average cost lots and quantity changes. Any error rolls back ALL lines.
  for v_row in
    with desired as (
      select e->>'materialId' material_id,e->>'brandId' brand_id,(e->>'quantity')::numeric qty
      from jsonb_array_elements(p_lines) e
    ), existing as (
      select material_id,brand_id,reservation_id
      from public.zukait_stock_suggestion_draft_lines where draft_id=p_draft_id
    )
    select coalesce(d.material_id,x.material_id) material_id,
      coalesce(d.brand_id,x.brand_id) brand_id,d.qty,x.reservation_id
    from desired d full join existing x using(material_id,brand_id)
    order by 1,2
  loop
    v_child:='suggestion-line:'||md5(jsonb_build_array(v_key,v_row.material_id,v_row.brand_id)::text);
    if v_row.reservation_id is not null then
      select * into v_res from public.zukait_stock_reservations where id=v_row.reservation_id for update;
      if not found or v_res.job_card<>v_job or v_res.status<>'reserved'
         or v_res.material_id<>v_row.material_id or v_res.brand_id<>v_row.brand_id then
        raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
      end if;
    end if;
    if v_row.qty is not null and not exists(
      select 1 from public.zukait_stock_material_keys m
      join public.zukait_stock_brand_keys b on b.brand_id=v_row.brand_id
      where m.material_id=v_row.material_id and m.active and b.active
        and m.department in ('Painting','Both')
        and (m.unit<>'Piece' or trunc(v_row.qty)=v_row.qty)
    ) then
      raise exception 'INVALID_SUGGESTION_STOCK_PAIR' using errcode='22023';
    end if;
    if v_row.qty is null then
      perform public.zukait_stock_command(p_session_hash,v_child,'CANCEL',
        jsonb_build_object('reservationId',v_row.reservation_id));
      delete from public.zukait_stock_suggestion_draft_lines
        where draft_id=p_draft_id and reservation_id=v_row.reservation_id;
    elsif v_row.reservation_id is null then
      v_reply:=public.zukait_stock_command(p_session_hash,v_child,'RESERVE',
        jsonb_build_object('materialId',v_row.material_id,'brandId',v_row.brand_id,
          'jobCard',v_job,'quantity',v_row.qty));
      insert into public.zukait_stock_suggestion_draft_lines(draft_id,material_id,brand_id,reservation_id)
        values(p_draft_id,v_row.material_id,v_row.brand_id,(v_reply->>'reservationId')::uuid);
    elsif v_res.reserved_qty<>v_row.qty then
      perform public.zukait_stock_command(p_session_hash,v_child,'CHANGE',
        jsonb_build_object('reservationId',v_row.reservation_id,'quantity',v_row.qty));
    end if;
  end loop;
  update public.zukait_stock_suggestion_drafts set revision=revision+1,updated_at=now()
    where draft_id=p_draft_id returning * into v_draft;
  select jsonb_build_object('draftId',p_draft_id,'jobCard',v_job,'revision',v_draft.revision,
    'lines',coalesce(jsonb_agg(jsonb_build_object('materialId',l.material_id,'brandId',l.brand_id,
      'reservationId',l.reservation_id,'quantity',r.reserved_qty)
      order by l.material_id,l.brand_id),'[]'::jsonb))
    into v_result from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id where l.draft_id=p_draft_id;
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(v_key,v_actor,'SUGGESTION_DRAFT',v_hash,v_result);
  return v_result;
end
$fn$;
revoke all on function public.zukait_stock_save_suggestion_draft(text,text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_stock_save_suggestion_draft(text,text,text,text,integer,jsonb) to service_role;
-- Internal transition only. The final workflow must call this in the SAME
-- transaction as publishing the legacy suggestion list; never as a separate
-- browser request. Publishing freezes the draft, without stock movements.
create or replace function public.zukait_stock_publish_suggestion_draft(
  p_session_hash text,p_request_id text,p_draft_id text,p_expected_revision integer
) returns jsonb
language plpgsql security invoker set search_path=''
as $publish$
declare
  v_actor text; v_role text;
  v_draft public.zukait_stock_suggestion_drafts%rowtype;
  v_receipt public.zukait_stock_request_receipts%rowtype;
  v_key text; v_hash text; v_result jsonb;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_draft_id is null or p_draft_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_expected_revision is null or p_expected_revision<1 then
    raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023';
  end if;
  v_key:='suggestion-draft:'||p_request_id;
  v_hash:=md5(jsonb_build_array(p_draft_id,p_expected_revision)::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_PUBLISH'
       or v_receipt.fingerprint<>v_hash then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';
    end if;
    return v_receipt.result;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||p_draft_id,0));
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=p_draft_id for update;
  if not found or (v_draft.owner_id<>v_actor and v_role<>'Manager') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if v_draft.published_at is not null then
    raise exception 'SUGGESTION_DRAFT_PUBLISHED' using errcode='23505';
  end if;
  if v_draft.revision<>p_expected_revision then
    raise exception 'SUGGESTION_REVISION_CONFLICT' using errcode='23505';
  end if;
  -- Lock reservations in deterministic order and reject incomplete or closed lines.
  perform r.id from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    where l.draft_id=p_draft_id order by l.material_id,l.brand_id for update of r;
  if not found or exists(
    select 1 from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    where l.draft_id=p_draft_id and
      (r.status<>'reserved' or r.reserved_qty<=0 or r.job_card<>v_draft.job_card
       or r.material_id<>l.material_id or r.brand_id<>l.brand_id)
  ) then
    raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
  end if;
  update public.zukait_stock_suggestion_drafts set published_at=now(),published_by=v_actor,
      revision=revision+1,updated_at=now()
    where draft_id=p_draft_id returning * into v_draft;
  select jsonb_build_object('draftId',p_draft_id,'jobCard',v_draft.job_card,
    'revision',v_draft.revision,'publishedAt',v_draft.published_at,'publishedBy',v_actor,
    'lines',jsonb_agg(jsonb_build_object('materialId',l.material_id,'brandId',l.brand_id,
      'reservationId',l.reservation_id,'quantity',r.reserved_qty) order by l.material_id,l.brand_id))
    into v_result from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id where l.draft_id=p_draft_id;
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(v_key,v_actor,'SUGGESTION_PUBLISH',v_hash,v_result);
  return v_result;
end
$publish$;
revoke all on function public.zukait_stock_publish_suggestion_draft(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.zukait_stock_publish_suggestion_draft(text,text,text,integer) to service_role;
-- STAGED: internal issue primitive. No API or live workflow activation.
create or replace function public.zukait_stock_issue_suggestion_draft(
  p_session_hash text,p_request_id text,p_draft_id text,p_expected_revision integer
) returns jsonb
language plpgsql security invoker set search_path=''
as $issue$
declare
  v_actor text; v_role text;
  v_draft public.zukait_stock_suggestion_drafts%rowtype;
  v_receipt public.zukait_stock_request_receipts%rowtype;
  v_key text; v_hash text; v_result jsonb;
  v_row record; v_child text;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_draft_id is null or p_draft_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_expected_revision is null or p_expected_revision<1 then
    raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023';
  end if;
  v_key:='suggestion-draft:'||p_request_id;
  v_hash:=md5(jsonb_build_array(p_draft_id,p_expected_revision)::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_ISSUE'
       or v_receipt.fingerprint<>v_hash then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';
    end if;
    return v_receipt.result;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||p_draft_id,0));
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=p_draft_id for update;
  if not found or (v_draft.owner_id<>v_actor and v_role<>'Manager') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if v_draft.published_at is null then
    raise exception 'SUGGESTION_DRAFT_NOT_PUBLISHED' using errcode='23505';
  end if;
  if v_draft.issued_at is not null then
    raise exception 'SUGGESTION_DRAFT_ISSUED' using errcode='23505';
  end if;
  if v_draft.revision<>p_expected_revision then
    raise exception 'SUGGESTION_REVISION_CONFLICT' using errcode='23505';
  end if;
  -- Lock reservations in deterministic order and reject incomplete or closed lines.
  perform r.id from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    where l.draft_id=p_draft_id order by l.material_id,l.brand_id for update of r;
  if not found or exists(
    select 1 from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    where l.draft_id=p_draft_id and
      (r.status<>'reserved' or r.reserved_qty<=0 or r.job_card<>v_draft.job_card
       or r.material_id<>l.material_id or r.brand_id<>l.brand_id)
  ) then
    raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
  end if;
  -- An issue transfers the entire published reservation to physical stock out.
  -- FINALISE is the existing inventory-ledger primitive, NOT a legacy Actual
  -- Materials write. Later unused material returns need a separate audited path.
  for v_row in
    select l.material_id,l.brand_id,l.reservation_id,r.reserved_qty
      from public.zukait_stock_suggestion_draft_lines l
      join public.zukait_stock_reservations r on r.id=l.reservation_id
      where l.draft_id=p_draft_id order by l.material_id,l.brand_id
  loop
    v_child:='suggestion-issue:'||md5(jsonb_build_array(v_key,v_row.material_id,v_row.brand_id)::text);
    perform public.zukait_stock_command(p_session_hash,v_child,'FINALISE',
      jsonb_build_object('reservationId',v_row.reservation_id,'actualQuantity',v_row.reserved_qty));
  end loop;
  update public.zukait_stock_suggestion_drafts set issued_at=now(),issued_by=v_actor,
      revision=revision+1,updated_at=now()
    where draft_id=p_draft_id returning * into v_draft;
  select jsonb_build_object('draftId',p_draft_id,'jobCard',v_draft.job_card,
    'revision',v_draft.revision,'publishedAt',v_draft.published_at,'issuedAt',v_draft.issued_at,'issuedBy',v_actor,
    'lines',jsonb_agg(jsonb_build_object('materialId',l.material_id,'brandId',l.brand_id,
      'reservationId',l.reservation_id,'quantity',r.actual_qty,'inventoryCost',r.final_cost) order by l.material_id,l.brand_id))
    into v_result from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id where l.draft_id=p_draft_id;
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(v_key,v_actor,'SUGGESTION_ISSUE',v_hash,v_result);
  return v_result;
end
$issue$;
revoke all on function public.zukait_stock_issue_suggestion_draft(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.zukait_stock_issue_suggestion_draft(text,text,text,integer) to service_role;
-- Primary-list boundary for the future Supervisor screen. A deterministic
-- server-side ID prevents two devices from independently reserving the same list.
-- Only the authoritative legacy job section is inspected, inside this transaction.
-- Measure the state-row lock and JSON lookup under real QA load before enabling.
create or replace function public.zukait_stock_primary_suggestion(
  p_session_hash text,p_operation text,p_job_card text,
  p_request_id text default null,p_expected_revision integer default null,p_lines jsonb default null
) returns jsonb
language plpgsql security invoker set search_path=''
as $primary$
declare
  v_actor text; v_role text;
  v_job text:=upper(trim(coalesce(p_job_card,'')));
  v_id text; v_state jsonb; v_matches jsonb; v_job_row jsonb;
  v_draft public.zukait_stock_suggestion_drafts%rowtype; v_result jsonb;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_operation is null or p_operation not in ('GET','SAVE','PUBLISH') or v_job='' or
     length(v_job)>36 or v_job='ID001' then
    raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023';
  end if;
  v_id:='primary:'||md5(v_job);
  -- Lock the same authoritative row legacy writers update; no full snapshot
  -- is sent through the API, and no workshop_state history is generated here.
  select data into v_state from public.workshop_state where id='main' for share;
  if not found or jsonb_typeof(v_state->'jobs') is distinct from 'array' then
    raise exception 'SUGGESTION_JOB_UNAVAILABLE' using errcode='22023';
  end if;
  select jsonb_agg(j) into v_matches from jsonb_array_elements(v_state->'jobs') j
    where upper(trim(coalesce(j->>'no','')))=v_job;
  if coalesce(jsonb_array_length(v_matches),0)<>1 then
    raise exception 'SUGGESTION_JOB_UNAVAILABLE' using errcode='22023';
  end if;
  v_job_row:=v_matches->0;
  if coalesce(v_job_row->>'deleted','false')<>'false'
     or coalesce(v_job_row->>'archived','false')<>'false'
     or coalesce(v_job_row->>'cancelled','false')<>'false'
     or coalesce(v_job_row->>'delivered','false')<>'false'
     or upper(coalesce(v_job_row->>'status','')) in ('DELIVERED','CANCELLED','CLOSED','ARCHIVED')
     or upper(coalesce(v_job_row->>'department',''))='MECHANICAL'
     or coalesce(v_job_row->>'mechanicalJob','false')<>'false'
     or nullif(v_job_row->>'mechanicalChecklistId','') is not null
     or (v_job_row->'mechanicalDelivery' is not null and v_job_row->'mechanicalDelivery'<>'null'::jsonb)
     then raise exception 'SUGGESTION_JOB_UNAVAILABLE' using errcode='22023';
  end if;
  -- An issued draft may be reopened read-only if its exact bridged issue
  -- remains present. Never mistake a historical list for a new reservation.
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=v_id;
  if found and (v_draft.job_card<>v_job or (v_draft.owner_id<>v_actor and v_role<>'Manager')) then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if v_draft.issued_at is not null and p_operation='GET' then
    if not exists(select 1 from jsonb_array_elements(coalesce(v_state#>'{consumables,issues}','[]'::jsonb)) i
      where i->>'id'='stock-issued:'||md5(v_job) and i->>'jobCard'=v_job
        and i->>'type'='issued' and i->>'department'='Painting'
        and i->'locked'='true'::jsonb and coalesce(i->>'voided','false')='false') then
      raise exception 'SUGGESTION_LEGACY_REVIEW_REQUIRED' using errcode='23505';
    end if;
  else
  -- Do not reserve historical or previously saved legacy material lists.
  -- Migration/reconciliation must handle these explicitly, not infer issuance.
  if exists(select 1 from jsonb_array_elements(coalesce(v_state#>'{consumables,issues}','[]'::jsonb)) i
     where upper(trim(coalesce(i->>'jobCard','')))=v_job and coalesce(i->>'voided','false')='false')
     or exists(select 1 from jsonb_array_elements(coalesce(v_state#>'{consumables,actuals}','[]'::jsonb)) i
     where upper(trim(coalesce(i->>'jobCard','')))=v_job and coalesce(i->>'voided','false')='false')
     then raise exception 'SUGGESTION_LEGACY_REVIEW_REQUIRED' using errcode='23505';
  end if;
  end if;
  if p_operation='SAVE' then
    return public.zukait_stock_save_suggestion_draft(p_session_hash,p_request_id,v_id,v_job,p_expected_revision,p_lines);
  end if;
  if p_operation='PUBLISH' then
    if p_lines is not null then raise exception 'INVALID_SUGGESTION_DRAFT' using errcode='22023'; end if;
    return public.zukait_stock_publish_suggestion_draft(p_session_hash,p_request_id,v_id,p_expected_revision);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||v_id,0));
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=v_id;
  if found and (v_draft.job_card<>v_job or (v_draft.owner_id<>v_actor and v_role<>'Manager')) then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  select jsonb_build_object('draftId',v_id,'jobCard',v_job,'revision',coalesce(v_draft.revision,0),
    'publishedAt',v_draft.published_at,'issuedAt',v_draft.issued_at,
    'lines',coalesce(jsonb_agg(jsonb_build_object('materialId',l.material_id,'brandId',l.brand_id,
      'reservationId',r.id,'quantity',case when r.status='finalised' then r.actual_qty else r.reserved_qty end,
      'returnedQuantity',r.returned_qty,'remainingIssuedQuantity',case when r.status='finalised' then r.actual_qty-r.returned_qty else 0 end)
      order by l.material_id,l.brand_id),'[]'::jsonb))
    into v_result from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id where l.draft_id=v_id;
  return v_result;
end
$primary$;
revoke all on function public.zukait_stock_primary_suggestion(text,text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_stock_primary_suggestion(text,text,text,text,integer,jsonb) to service_role;
-- Cancel an unissued suggestion, including a published suggestion. The
-- original publication and cancellation are retained in immutable receipts.
-- No physical stock or legacy costing rows are modified.
create or replace function public.zukait_stock_cancel_primary_suggestion(
 p_session_hash text,p_request_id text,p_job_card text,p_expected_revision integer,p_reason text
) returns jsonb language plpgsql security invoker set search_path=''
as $cancel$
declare
 v_actor text;v_role text;v_job text:=upper(trim(coalesce(p_job_card,'')));
 v_id text;v_key text;v_hash text;v_draft public.zukait_stock_suggestion_drafts%rowtype;
 v_receipt public.zukait_stock_request_receipts%rowtype;v_result jsonb;
begin
 select sc.user_id::text,sc.role into v_actor,v_role
 from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=p_session_hash and ss.revoked_at is null and sc.active=true and coalesce(sc.must_change,false)=false;
 if v_actor is null or v_role not in ('Manager','Supervisor') then raise exception 'STOCK_FORBIDDEN' using errcode='42501';end if;
 if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$' or v_job='' or v_job='ID001' or length(v_job)>36
    or p_expected_revision is null or p_expected_revision<1 or length(trim(coalesce(p_reason,''))) not between 5 and 240
 then raise exception 'INVALID_SUGGESTION_CANCEL' using errcode='22023';end if;
 v_key:='suggestion-cancel:'||p_request_id;v_id:='primary:'||md5(v_job);
 v_hash:=md5(jsonb_build_array(v_job,p_expected_revision,trim(p_reason))::text);
 -- Match the workshop-state -> receipt/draft lock order of the primary path.
 perform 1 from public.workshop_state where id='main' for share;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
 select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
 if found then
   if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_CANCEL' or v_receipt.fingerprint<>v_hash
   then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
   return v_receipt.result;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||v_id,0));
 select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=v_id for update;
 if not found or v_draft.job_card<>v_job then raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';end if;
 if v_draft.owner_id<>v_actor and v_role<>'Manager' then raise exception 'STOCK_FORBIDDEN' using errcode='42501';end if;
 if v_draft.issued_at is not null then raise exception 'SUGGESTION_DRAFT_ISSUED' using errcode='23505';end if;
 if v_draft.revision<>p_expected_revision then raise exception 'SUGGESTION_REVISION_CONFLICT' using errcode='23505';end if;
 -- Reuse the atomic empty-list save, with a separate deterministic child receipt.
 update public.zukait_stock_suggestion_drafts set published_at=null,published_by=null where draft_id=v_id;
 v_result:=public.zukait_stock_save_suggestion_draft(p_session_hash,'cancel-child:'||md5(v_key),v_id,v_job,p_expected_revision,'[]'::jsonb);
 v_result:=v_result||jsonb_build_object('cancelledAt',now(),'cancelledBy',v_actor,'cancelReason',trim(p_reason),'priorPublishedAt',v_draft.published_at);
 insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 values(v_key,v_actor,'SUGGESTION_CANCEL',v_hash,v_result);
 return v_result;
end
$cancel$;
revoke all on function public.zukait_stock_cancel_primary_suggestion(text,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.zukait_stock_cancel_primary_suggestion(text,text,text,integer,text) to service_role;

-- STAGED atomic bridge: the existing issued-material list is created only
-- when the published stock reservation is physically issued. Publishing alone
-- must remain a separate draft state, not an allowance for Actual Materials.
-- The server prepares p_issue using existing consumables issue rules and p_live
-- using the authoritative live-status projector, NEVER from client JSON.
create or replace function public.zukait_stock_commit_primary_issue(
  p_session_hash text,p_request_id text,p_job_card text,p_expected_draft_revision integer,
  p_expected_workshop_revision bigint,p_issue jsonb,p_live jsonb
) returns jsonb
language plpgsql security invoker set search_path=''
as $bridge$
declare
  v_actor text; v_role text; v_job text:=upper(trim(coalesce(p_job_card,'')));
  v_key text; v_hash text; v_receipt public.zukait_stock_request_receipts%rowtype;
  v_state jsonb; v_rev bigint; v_draft jsonb; v_stock jsonb; v_candidate jsonb;
  v_commit jsonb; v_result jsonb; v_expected_lines jsonb; v_issue_lines jsonb;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false
    for share of ss,sc;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_expected_draft_revision is null or p_expected_draft_revision<1
     or p_expected_workshop_revision is null or p_expected_workshop_revision<0
     or jsonb_typeof(p_issue) is distinct from 'object'
     or jsonb_typeof(p_live) is distinct from 'array' then
    raise exception 'INVALID_SUGGESTION_ISSUE' using errcode='22023';
  end if;
  v_key:='suggestion-bridge:'||p_request_id;
  v_hash:=md5(jsonb_build_array(v_job,p_expected_draft_revision,p_issue)::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_ISSUE_BRIDGE'
       or v_receipt.fingerprint<>v_hash then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';
    end if;
    return v_receipt.result;
  end if;
  -- The workshop lock is acquired before the draft/stock locks. The same
  -- authoritative job and revision are checked within this transaction.
  select data,revision into v_state,v_rev from public.workshop_state where id='main' for update;
  if not found or v_rev is distinct from p_expected_workshop_revision then
    raise exception 'SUGGESTION_WORKSHOP_REVISION_CONFLICT' using errcode='23505';
  end if;
  v_draft:=public.zukait_stock_primary_suggestion(p_session_hash,'GET',v_job);
  if (v_draft->>'revision')::integer is distinct from p_expected_draft_revision
     or v_draft->>'publishedAt' is null or v_draft->>'issuedAt' is not null then
    raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
  end if;
  if p_issue->>'id' is distinct from 'stock-issued:'||md5(v_job)
     or p_issue->>'clientRequestId' is distinct from v_key
     or p_issue->>'type' is distinct from 'issued'
     or p_issue->>'department' is distinct from 'Painting'
     or p_issue->>'jobCard' is distinct from v_job
     or p_issue->>'createdBy' is distinct from v_actor
     or p_issue->>'createdByRole' is distinct from v_role
     or p_issue->'locked' is distinct from 'true'::jsonb
     or p_issue ? 'voided'
     or jsonb_typeof(p_issue->'lines') is distinct from 'array'
     or jsonb_typeof(v_state#>'{consumables,issues}') is distinct from 'array'
     then raise exception 'INVALID_SUGGESTION_ISSUE' using errcode='22023';
  end if;
  -- Verify exact material/brand/quantity/unit correspondence; the inventory
  -- valuation is NOT copied to historical Job Card actual costing.
  select jsonb_agg(jsonb_build_array(l.material_id,l.brand_id,r.reserved_qty,b.unit)
    order by l.material_id,l.brand_id)
    into v_expected_lines from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    join public.zukait_stock_balances b on b.material_id=l.material_id and b.brand_id=l.brand_id
    where l.draft_id=v_draft->>'draftId' and r.status='reserved';
  select jsonb_agg(jsonb_build_array(e->>'materialId',e->>'brandId',e->'quantity',e->>'unit')
    order by e->>'materialId',e->>'brandId')
    into v_issue_lines from jsonb_array_elements(p_issue->'lines') e;
  if v_expected_lines is null or v_issue_lines is distinct from v_expected_lines then
    raise exception 'SUGGESTION_ISSUE_LINES_MISMATCH' using errcode='23505';
  end if;
  if exists(select 1 from jsonb_array_elements(v_state#>'{consumables,issues}') i
     where i->>'id'=p_issue->>'id' or i->>'clientRequestId'=v_key) then
    raise exception 'SUGGESTION_LEGACY_REVIEW_REQUIRED' using errcode='23505';
  end if;
  v_stock:=public.zukait_stock_issue_suggestion_draft(
    p_session_hash,'bridge-'||md5(v_key),v_draft->>'draftId',p_expected_draft_revision);
  v_candidate:=jsonb_set(v_state,'{consumables,issues}',
     (v_state#>'{consumables,issues}')||jsonb_build_array(p_issue),false);
  perform pg_catalog.set_config('zukait.stock_bridge_candidate',md5(v_candidate::text),true);
  v_commit:=public.zukait_commit_workshop_state_v2(v_rev,v_candidate,v_actor,p_live);
  perform pg_catalog.set_config('zukait.stock_bridge_candidate','',true);
  -- Throw, do not return a failure receipt: any stock write must roll back
  -- if the workshop commit is rejected or fails.
  if v_commit->>'ok' is distinct from 'true' then
    raise exception 'SUGGESTION_WORKSHOP_COMMIT_FAILED' using errcode='23505';
  end if;
  v_result:=jsonb_build_object('stock',v_stock,'issue',p_issue,'serverRevision',v_commit->'revision');
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(v_key,v_actor,'SUGGESTION_ISSUE_BRIDGE',v_hash,v_result);
  return v_result;
end
$bridge$;
revoke all on function public.zukait_stock_commit_primary_issue(text,text,text,integer,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_stock_commit_primary_issue(text,text,text,integer,bigint,jsonb,jsonb) to service_role;
-- STAGED return boundary. A physically returned quantity reverses the original
-- inventory cost lots, without rewriting the legacy issued list or actual costs.
-- After Actual Materials exist, require a separate reconciliation workflow.
create or replace function public.zukait_stock_return_primary_issue(
  p_session_hash text,p_request_id text,p_job_card text,p_reservation_id uuid,
  p_quantity numeric,p_reason text
) returns jsonb
language plpgsql security invoker set search_path=''
as $return$
declare
  v_actor text; v_role text; v_job text:=upper(trim(coalesce(p_job_card,'')));
  v_reason text:=trim(coalesce(p_reason,''));
  v_key text; v_hash text; v_id text;
  v_receipt public.zukait_stock_request_receipts%rowtype;
  v_draft public.zukait_stock_suggestion_drafts%rowtype;
  v_res public.zukait_stock_reservations%rowtype;
  v_state jsonb; v_unit text; v_result jsonb;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false
    for share of ss,sc;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or v_job='' or length(v_job)>36 or v_job='ID001'
     or p_reservation_id is null or p_quantity is null
     or p_quantity::text in ('NaN','Infinity','-Infinity')
     or p_quantity<=0 or p_quantity>=100000000000000
     or round(p_quantity,4)<>p_quantity or length(v_reason) not between 5 and 240 then
    raise exception 'INVALID_SUGGESTION_RETURN' using errcode='22023';
  end if;
  v_key:='suggestion-return:'||p_request_id;
  v_hash:=md5(jsonb_build_array(v_job,p_reservation_id,p_quantity,v_reason)::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if found then
    if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_RETURN'
       or v_receipt.fingerprint<>v_hash then
      raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';
    end if;
    return v_receipt.result;
  end if;
  select data into v_state from public.workshop_state where id='main' for share;
  if not found or jsonb_typeof(v_state#>'{consumables,issues}') is distinct from 'array'
     or jsonb_typeof(v_state#>'{consumables,actuals}') is distinct from 'array' then
    raise exception 'SUGGESTION_JOB_UNAVAILABLE' using errcode='22023';
  end if;
  v_id:='primary:'||md5(v_job);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-suggestion-draft:'||v_id,0));
  select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=v_id for update;
  if not found or v_draft.job_card<>v_job or (v_draft.owner_id<>v_actor and v_role<>'Manager') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if v_draft.issued_at is null or not exists(
    select 1 from jsonb_array_elements(v_state#>'{consumables,issues}') i
    where i->>'id'='stock-issued:'||md5(v_job) and i->>'jobCard'=v_job
      and i->>'department'='Painting' and i->>'type'='issued'
      and i->'locked'='true'::jsonb and coalesce(i->>'voided','false')='false'
  ) then raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505'; end if;
  if exists(select 1 from jsonb_array_elements(v_state#>'{consumables,actuals}') a
    where upper(trim(coalesce(a->>'jobCard','')))=v_job and coalesce(a->>'voided','false')='false')
    then raise exception 'SUGGESTION_ACTUAL_REVIEW_REQUIRED' using errcode='23505'; end if;
  select r.* into v_res from public.zukait_stock_suggestion_draft_lines l
    join public.zukait_stock_reservations r on r.id=l.reservation_id
    where l.draft_id=v_id and l.reservation_id=p_reservation_id
      and r.job_card=v_job and r.material_id=l.material_id and r.brand_id=l.brand_id
    for update of r;
  if not found or v_res.status<>'finalised' then
    raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
  end if;
  select unit into v_unit from public.zukait_stock_balances
    where material_id=v_res.material_id and brand_id=v_res.brand_id;
  if v_unit='Piece' and trunc(p_quantity)<>p_quantity then
    raise exception 'PIECE_WHOLE_REQUIRED' using errcode='22023';
  end if;
  if p_quantity>v_res.actual_qty-v_res.returned_qty then
    raise exception 'RETURN_EXCEEDS_ACTUAL' using errcode='22023';
  end if;
  v_result:=public.zukait_stock_command(p_session_hash,'suggestion-return-line:'||md5(v_key),'RETURN',
    jsonb_build_object('reservationId',p_reservation_id,'quantity',p_quantity,'reason',v_reason));
  select * into v_res from public.zukait_stock_reservations where id=p_reservation_id;
  v_result:=v_result||jsonb_build_object('jobCard',v_job,'returnedQuantity',v_res.returned_qty,
    'remainingIssuedQuantity',v_res.actual_qty-v_res.returned_qty,'returnCredit',v_res.return_credit);
  insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
    values(v_key,v_actor,'SUGGESTION_RETURN',v_hash,v_result);
  return v_result;
end
$return$;
revoke all on function public.zukait_stock_return_primary_issue(text,text,text,uuid,numeric,text) from public,anon,authenticated;
grant execute on function public.zukait_stock_return_primary_issue(text,text,text,uuid,numeric,text) to service_role;
-- Scoped receipt recovery for the server issue API. Generated issue timestamps
-- and live projections may change on retries; never regenerate a posted issue.
create or replace function public.zukait_stock_primary_issue_receipt(
  p_session_hash text,p_request_id text,p_job_card text,p_expected_revision integer,
  p_colour_code text,p_main_painter_id text
) returns jsonb
language plpgsql security invoker set search_path=''
as $receipt$
declare
  v_actor text; v_role text; v_key text;
  v_receipt public.zukait_stock_request_receipts%rowtype;
begin
  select sc.user_id::text,sc.role into v_actor,v_role
    from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
    where ss.token_hash=p_session_hash and ss.revoked_at is null
      and sc.active=true and coalesce(sc.must_change,false)=false;
  if v_actor is null or v_role not in ('Manager','Supervisor') then
    raise exception 'STOCK_FORBIDDEN' using errcode='42501';
  end if;
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
     or p_expected_revision is null or p_expected_revision<1 or p_expected_revision>=2147483647
     then raise exception 'INVALID_SUGGESTION_ISSUE' using errcode='22023'; end if;
  v_key:='suggestion-bridge:'||p_request_id;
  select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
  if not found then return null; end if;
  if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_ISSUE_BRIDGE'
     or v_receipt.result#>>'{issue,jobCard}' is distinct from upper(trim(coalesce(p_job_card,'')))
     or (v_receipt.result#>>'{stock,revision}')::integer is distinct from p_expected_revision+1
     or coalesce(v_receipt.result#>>'{issue,colourCode}','') is distinct from coalesce(p_colour_code,'')
     or coalesce(v_receipt.result#>>'{issue,mainPainterId}','') is distinct from coalesce(p_main_painter_id,'')
     then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505'; end if;
  return v_receipt.result;
end
$receipt$;
revoke all on function public.zukait_stock_primary_issue_receipt(text,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.zukait_stock_primary_issue_receipt(text,text,text,integer,text,text) to service_role;
-- STAGED actual-material commit boundary. For a primary stock-linked list,
-- final usage must match physical issued minus physically returned quantity.
-- Legacy actual pricing is prepared by the server's existing costing rules.
-- No inventory movement is repeated here; differences require an explicit
-- physical stock transaction, never an implicit return or historical repricing.
create or replace function public.zukait_stock_commit_primary_actual(
 p_session_hash text,p_request_id text,p_job_card text,p_expected_workshop_revision bigint,
 p_actual jsonb,p_live jsonb
) returns jsonb language plpgsql security invoker set search_path=''
as $actual$
declare
 v_actor text; v_role text; v_job text:=upper(trim(coalesce(p_job_card,'')));
 v_key text; v_id text; v_hash text; v_receipt public.zukait_stock_request_receipts%rowtype;
 v_state jsonb; v_rev bigint; v_draft public.zukait_stock_suggestion_drafts%rowtype;
 v_expected jsonb; v_reported jsonb; v_candidate jsonb; v_commit jsonb; v_result jsonb;
begin
 select sc.user_id::text,sc.role into v_actor,v_role
 from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=p_session_hash and ss.revoked_at is null
 and sc.active=true and coalesce(sc.must_change,false)=false for share of ss,sc;
 if v_actor is null or v_role not in ('Manager','Supervisor') then
   raise exception 'STOCK_FORBIDDEN' using errcode='42501';
 end if;
 if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
 or v_job='' or length(v_job)>36 or v_job='ID001'
 or p_expected_workshop_revision is null or p_expected_workshop_revision<0
 or jsonb_typeof(p_actual) is distinct from 'object'
 or jsonb_typeof(p_live) is distinct from 'array' then
   raise exception 'INVALID_SUGGESTION_ACTUAL' using errcode='22023';
 end if;
 v_key:='suggestion-actual:'||p_request_id;
 v_hash:=md5(jsonb_build_array(v_job,p_actual)::text);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||v_key,0));
 select * into v_receipt from public.zukait_stock_request_receipts where request_id=v_key;
 if found then
   if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_ACTUAL'
      or v_receipt.fingerprint<>v_hash then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
   return v_receipt.result;
 end if;
 select data,revision into v_state,v_rev from public.workshop_state where id='main' for update;
 if not found or v_rev is distinct from p_expected_workshop_revision then
   raise exception 'SUGGESTION_WORKSHOP_REVISION_CONFLICT' using errcode='23505';
 end if;
 -- Revalidate the authoritative open job and the bridged issue.
 perform public.zukait_stock_primary_suggestion(p_session_hash,'GET',v_job);
 v_id:='primary:'||md5(v_job);
 select * into v_draft from public.zukait_stock_suggestion_drafts where draft_id=v_id for update;
 if not found or v_draft.issued_at is null or (v_draft.owner_id<>v_actor and v_role<>'Manager') then
   raise exception 'SUGGESTION_RESERVATION_CONFLICT' using errcode='23505';
 end if;
 if jsonb_typeof(v_state#>'{consumables,actuals}') is distinct from 'array'
 or p_actual->>'id' is distinct from 'stock-actual:'||md5(v_job)
 or p_actual->>'clientRequestId' is distinct from v_key
 or p_actual->>'department' is distinct from 'Painting'
 or p_actual->>'jobCard' is distinct from v_job
 or p_actual->>'createdBy' is distinct from v_actor
 or p_actual->>'createdByRole' is distinct from v_role
 or p_actual->'locked' is distinct from 'true'::jsonb or p_actual ? 'voided'
 or jsonb_typeof(p_actual->'lines') is distinct from 'array' then
   raise exception 'INVALID_SUGGESTION_ACTUAL' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(v_state#>'{consumables,actuals}') a
   where upper(trim(coalesce(a->>'jobCard','')))=v_job or a->>'id'=p_actual->>'id'
      or a->>'clientRequestId'=v_key)
 or exists(select 1 from jsonb_array_elements(v_state#>'{consumables,issues}') i
   where upper(trim(coalesce(i->>'jobCard','')))=v_job and coalesce(i->>'voided','false')='false'
   and i->>'id' is distinct from 'stock-issued:'||md5(v_job)) then
   raise exception 'SUGGESTION_ACTUAL_REVIEW_REQUIRED' using errcode='23505';
 end if;
 select jsonb_agg(jsonb_build_array(l.material_id,l.brand_id,r.actual_qty-r.returned_qty,b.unit)
  order by l.material_id,l.brand_id) into v_expected
 from public.zukait_stock_suggestion_draft_lines l
 join public.zukait_stock_reservations r on r.id=l.reservation_id
 join public.zukait_stock_balances b on b.material_id=l.material_id and b.brand_id=l.brand_id
 where l.draft_id=v_id and r.status='finalised';
 select jsonb_agg(jsonb_build_array(e->>'materialId',e->>'brandId',e->'actualQuantity',e->>'unit')
   order by e->>'materialId',e->>'brandId') into v_reported from jsonb_array_elements(p_actual->'lines') e;
 if v_expected is null or v_reported is distinct from v_expected then
   raise exception 'SUGGESTION_ACTUAL_QUANTITY_MISMATCH' using errcode='23505';
 end if;
 v_candidate:=jsonb_set(v_state,'{consumables,actuals}',
    (v_state#>'{consumables,actuals}')||jsonb_build_array(p_actual),false);
 perform pg_catalog.set_config('zukait.stock_bridge_candidate',md5(v_candidate::text),true);
  v_commit:=public.zukait_commit_workshop_state_v2(v_rev,v_candidate,v_actor,p_live);
  perform pg_catalog.set_config('zukait.stock_bridge_candidate','',true);
 if v_commit->>'ok' is distinct from 'true' then raise exception 'SUGGESTION_WORKSHOP_COMMIT_FAILED' using errcode='23505';end if;
 v_result:=jsonb_build_object('actual',p_actual,'serverRevision',v_commit->'revision');
 insert into public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 values(v_key,v_actor,'SUGGESTION_ACTUAL',v_hash,v_result);
 return v_result;
end
$actual$;
revoke all on function public.zukait_stock_commit_primary_actual(text,text,text,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_stock_commit_primary_actual(text,text,text,bigint,jsonb,jsonb) to service_role;
-- Retry lookup for actual finalization: compare the original inputs, not
-- generated timestamps or price IDs that may change on a later retry.
create or replace function public.zukait_stock_primary_actual_receipt(
 p_session_hash text,p_request_id text,p_job_card text,p_actual_at bigint,p_lines jsonb
) returns jsonb language plpgsql security invoker set search_path=''
as $receipt$
declare
 v_actor text; v_role text; v_receipt public.zukait_stock_request_receipts%rowtype;
 v_expected jsonb; v_reported jsonb;
begin
 select sc.user_id::text,sc.role into v_actor,v_role
 from public.staff_sessions ss join public.staff_credentials sc on sc.user_id=ss.user_id
 where ss.token_hash=p_session_hash and ss.revoked_at is null and sc.active=true and coalesce(sc.must_change,false)=false;
 if v_actor is null or v_role not in ('Manager','Supervisor') then raise exception 'STOCK_FORBIDDEN' using errcode='42501';end if;
 if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_.:-]{1,100}$'
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)>50
    or p_actual_at is null or p_actual_at<=0 then raise exception 'INVALID_SUGGESTION_ACTUAL' using errcode='22023';end if;
 select * into v_receipt from public.zukait_stock_request_receipts where request_id='suggestion-actual:'||p_request_id;
 if not found then return null; end if;
 if v_receipt.actor_id<>v_actor or v_receipt.action<>'SUGGESTION_ACTUAL'
    or v_receipt.result#>>'{actual,jobCard}' is distinct from upper(trim(coalesce(p_job_card,'')))
    or (v_receipt.result#>>'{actual,actualAt}')::bigint is distinct from p_actual_at
    then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
 select jsonb_agg(jsonb_build_array(e->>'materialId',e->>'brandId',e->'actualQuantity') order by e->>'materialId',e->>'brandId')
 into v_expected from jsonb_array_elements(v_receipt.result#>'{actual,lines}') e;
 select jsonb_agg(jsonb_build_array(e->>'materialId',e->>'brandId',e->'quantity') order by e->>'materialId',e->>'brandId')
 into v_reported from jsonb_array_elements(p_lines) e;
 if v_reported is distinct from v_expected then raise exception 'REQUEST_ID_CONFLICT' using errcode='23505';end if;
 return v_receipt.result;
end
$receipt$;
revoke all on function public.zukait_stock_primary_actual_receipt(text,text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_stock_primary_actual_receipt(text,text,text,bigint,jsonb) to service_role;
-- Database-level legacy-write barrier. Protect linked materials even if an
-- older client reaches a different full-state or partial-update endpoint.
-- Only server-owned atomic bridges set the exact transaction-local candidate.
-- Unrelated job, timer, price-master and historical legacy edits remain allowed.
create or replace function public.zukait_stock_guard_legacy_workshop_write()
returns trigger language plpgsql security invoker set search_path=''
as $guard$
declare
 v_jobs text[]; v_before jsonb; v_after jsonb;
begin
 if old.id is distinct from 'main' or new.data is not distinct from old.data then return new;end if;
 if pg_catalog.current_setting('zukait.stock_bridge_candidate',true)=md5(new.data::text) then return new;end if;
 select array_agg(distinct d.job_card) into v_jobs from public.zukait_stock_suggestion_drafts d
 where d.issued_at is not null or exists(select 1 from public.zukait_stock_suggestion_draft_lines l where l.draft_id=d.draft_id);
 if v_jobs is null then
   -- Still reject a forged stock-linked marker when no drafts exist.
   v_jobs:=array[]::text[];
 end if;
 -- Compare sorted protected records, including marker-based forgeries and
 -- attempts to add a legacy additional/actual row to a reserved job.
 select coalesce(jsonb_agg(jsonb_build_array(kind,e) order by kind,e::text),'[]'::jsonb)
 into v_before from (
  select 'issues' kind,e from jsonb_array_elements(coalesce(old.data#>'{consumables,issues}','[]'::jsonb)) e
  union all select 'actuals',e from jsonb_array_elements(coalesce(old.data#>'{consumables,actuals}','[]'::jsonb)) e
 ) x where upper(trim(coalesce(e->>'jobCard','')))=any(v_jobs)
 or coalesce(e->>'id','') ~ '^stock-(issued|actual|additional):';
 select coalesce(jsonb_agg(jsonb_build_array(kind,e) order by kind,e::text),'[]'::jsonb)
 into v_after from (
  select 'issues' kind,e from jsonb_array_elements(coalesce(new.data#>'{consumables,issues}','[]'::jsonb)) e
  union all select 'actuals',e from jsonb_array_elements(coalesce(new.data#>'{consumables,actuals}','[]'::jsonb)) e
 ) x where upper(trim(coalesce(e->>'jobCard','')))=any(v_jobs)
 or coalesce(e->>'id','') ~ '^stock-(issued|actual|additional):';
 if v_before is distinct from v_after then
   raise exception 'STOCK_LINKED_MATERIAL_COMMAND_REQUIRED' using errcode='23505';
 end if;
 -- Do not allow cancellation/deletion/delivery of a job with active reserved
 -- quantities. Return or cancel the saved reservation first.
 if exists(
   select 1 from public.zukait_stock_suggestion_drafts d
   where d.issued_at is null and exists(select 1 from public.zukait_stock_suggestion_draft_lines l where l.draft_id=d.draft_id)
   and not exists(select 1 from jsonb_array_elements(coalesce(new.data->'jobs','[]'::jsonb)) j
    where upper(trim(coalesce(j->>'no','')))=d.job_card
      and coalesce(j->>'deleted','false')='false' and coalesce(j->>'archived','false')='false'
      and coalesce(j->>'cancelled','false')='false' and coalesce(j->>'delivered','false')='false'
      and upper(coalesce(j->>'status','')) not in ('DELIVERED','CANCELLED','CLOSED','ARCHIVED'))
 ) then raise exception 'STOCK_RESERVATION_JOB_CLOSE_BLOCKED' using errcode='23505';end if;
 return new;
end
$guard$;
revoke all on function public.zukait_stock_guard_legacy_workshop_write() from public,anon,authenticated;
grant execute on function public.zukait_stock_guard_legacy_workshop_write() to service_role;
drop trigger if exists zukait_stock_guard_legacy_workshop_write on public.workshop_state;
create trigger zukait_stock_guard_legacy_workshop_write before update of data on public.workshop_state
for each row execute function public.zukait_stock_guard_legacy_workshop_write();
commit;
