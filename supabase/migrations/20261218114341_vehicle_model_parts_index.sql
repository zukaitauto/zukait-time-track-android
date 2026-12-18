-- On-demand model and purchase reference index. No snapshot changes or copied records.
create or replace function public.zukait_vehicle_model_index(p_kind text,p_make text default '',p_model text default '',p_from integer default 0,p_to integer default 0,p_list text default '',p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare result jsonb;
begin
 if p_kind not in ('makes','models','vehicles','parts','detail') or p_page is null or p_page not between 0 and 100
 or length(coalesce(p_make,''))>80 or length(coalesce(p_model,''))>120 or length(coalesce(p_list,''))>80
 or (p_kind in ('vehicles','parts','detail') and (p_from is null or p_to is null or p_from<1900 or p_to>2100 or p_from>p_to or coalesce(p_make,'')='' or coalesce(p_model,'')=''))
 then raise exception 'vehicle_model_invalid_filter'; end if;
 with raw as (
  select 'vehicle' as kind,pv.id::text as id,pv.make,pv.model,pv.model_year as year,
   v.registration_key,v.registration_display,v.recorded_at as seen, null::text as job_card
  from zukait_vehicle.physical_vehicles pv join zukait_vehicle.vehicle_visits v on v.vehicle_id=pv.id
  union all
  select 'job',j.job_card,j.vehicle_make,j.vehicle_model,j.vehicle_year,
   upper(regexp_replace(j.registration,'[^A-Za-z0-9]','','g')),j.registration,j.updated_at,j.job_card
  from public.workshop_v2_jobcards j
  union all
  select 'job',e.payload->>'jobCard',e.payload->>'vehicle',e.payload->>'model',
   case when e.payload->>'year' ~ '^[0-9]{4}$' then (e.payload->>'year')::integer end,
   upper(regexp_replace(e.payload->>'registration','[^A-Za-z0-9]','','g')),e.payload->>'registration',e.server_time,e.payload->>'jobCard'
  from public.workshop_v2_events e
  where e.event_type='SPARE_PART_LIST_CREATED' and not exists(select 1 from public.workshop_v2_jobcards j where j.job_card=e.payload->>'jobCard')
 ), known_makes as (
  select distinct upper(btrim(make)) as make from raw where nullif(btrim(model),'') is not null and nullif(btrim(make),'') is not null
 ), split as (
  select r.*,case when nullif(btrim(r.model),'') is null and km.make is not null then km.make else r.make end as mk,
   case when nullif(btrim(r.model),'') is null and km.make is not null then btrim(substr(r.make,length(km.make)+1)) else r.model end as md
  from raw r left join lateral(select make from known_makes where upper(btrim(r.make)) like make||' %' order by length(make) desc limit 1)km on true
 ), norm as (
  select *,upper(regexp_replace(mk,'[^A-Za-z0-9]','','g')) as make_key,upper(regexp_replace(md,'[^A-Za-z0-9]','','g')) as model_key
  from split where nullif(btrim(mk),'') is not null and nullif(btrim(md),'') is not null
 ), matched as (
  select * from norm where make_key=p_make and model_key=p_model and year between p_from and p_to
 ), selected_jobs as (
  select distinct on(job_card) job_card,mk,md,year,registration_display from matched where kind='job' and job_card is not null order by job_card,seen desc nulls last
 ), active_parts as (
  select s.list_no,s.job_card,s.part_id,s.part_name,s.status,price.amount
  from public.workshop_v2_spare_part_state s
  join selected_jobs j on j.job_card=s.job_card
  left join lateral(
   select case when q.val ~ '^[0-9]+(\.[0-9]+)?$' then q.val::numeric end as amount from (
    select case when e.event_type='SPARE_PART_FINAL_PRICE_RECORDED' then e.payload->>'finalPrice'
      when e.event_type='SPARE_PART_COMMERCIAL_UPDATED' then e.payload->>'purchaseAmount'
      when e.event_type='SPARE_PART_STATUS_CHANGED' then null
      else e.payload->'after'->>'purchaseAmount' end as val
    from public.workshop_v2_events e
    where e.entity_id=s.part_id and (
      e.event_type='SPARE_PART_FINAL_PRICE_RECORDED'
      or (e.event_type='SPARE_PART_COMMERCIAL_UPDATED' and e.payload ? 'purchaseAmount')
      or (e.event_type in ('SPARE_PART_ITEM_EDITED','SPARE_PART_MANAGER_CORRECTED','SPARE_PART_SUPERVISOR_CORRECTED','SPARE_PART_RETURN_CANCELLED') and e.payload->'after' ? 'purchaseAmount')
      or (e.event_type='SPARE_PART_STATUS_CHANGED' and e.payload->>'to'='RETURNED'))
    order by e.server_time desc,e.revision desc,e.event_id desc limit 1
   )q
  )price on true
  where p_kind in ('parts','detail') and s.status<>'RETURNED'
   and not exists(select 1 from public.workshop_v2_events e where e.entity_id=s.part_id and e.event_type='SPARE_PART_ITEM_EDITED' and nullif(e.payload->'after'->>'deletedAt','') is not null)
 ), completed as (
  select list_no,job_card from active_parts group by list_no,job_card
  having bool_and(status in ('SUPERVISOR_VERIFIED','DENTER_CHECKED','SUPERVISOR_CONFIRMED','FITTED') and amount is not null and amount>0)
 ), options as (
  select make_key as key,min(upper(btrim(mk))) as label from norm where p_kind='makes' group by make_key
  union all
  select model_key,min(upper(btrim(md))) from norm where p_kind='models' and make_key=p_make group by model_key
 ), vehicles as (
  select distinct on(id,registration_key) id as vehicle_id,registration_key,
   case when registration_key ~ '^[0-9]+[A-Z]+$' then regexp_replace(registration_key,'^([0-9]+)([A-Z]+)$','\1-\2') else registration_display end as registration_display,
   mk as make,md as model,year,seen
  from matched where kind='vehicle' order by id,registration_key,seen desc
 ), output as (
  select key as sort_key,jsonb_build_object('key',key,'label',label) as row from options
  union all
  select registration_key||vehicle_id,to_jsonb(vehicles)-'seen' from vehicles where p_kind='vehicles'
  union all
  select c.list_no,jsonb_build_object('list_no',c.list_no,'year',j.year,'registration_display',j.registration_display) from completed c join selected_jobs j using(job_card) where p_kind='parts'
  union all
  select a.part_id,jsonb_build_object('name',a.part_name,'price',a.amount) from active_parts a join completed c using(list_no,job_card) where p_kind='detail' and a.list_no=p_list
 ), windowed as (
  select * from output order by sort_key limit (case when p_kind in ('makes','models') then 1001 else 26 end) offset (case when p_kind in ('makes','models') then 0 else p_page*25 end)
 ), page as (select * from windowed order by sort_key limit (case when p_kind in ('makes','models') then 1000 else 25 end))
 select jsonb_build_object('rows',coalesce((select jsonb_agg(row order by sort_key) from page),'[]'::jsonb),
 'has_more',(select count(*)>(case when p_kind in ('makes','models') then 1000 else 25 end) from windowed)) into result;
 return result;
end $$;
revoke all on function public.zukait_vehicle_model_index(text,text,text,integer,integer,text,integer) from public,anon,authenticated;
grant execute on function public.zukait_vehicle_model_index(text,text,text,integer,integer,text,integer) to service_role;
