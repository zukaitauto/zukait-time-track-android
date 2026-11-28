-- Staged Vehicle Master history: physical ID only, never a plate join.
-- Requires customer identity and ownership foundation. Historical contact
-- identities are returned only to Managers. No claims, costs or timings.
begin;
create or replace function public.zukait_vehicle_master_history(
 p_actor text,p_vehicle uuid,p_section text,p_page integer default 0
) returns jsonb language plpgsql stable security invoker
set search_path=pg_catalog,public,zukait_vehicle,zukait_customer,zukait_mechanical
as $$
declare staff_role text; vehicle jsonb; result jsonb;
begin
 select role into staff_role from public.staff_credentials where user_id=p_actor and active;
 if staff_role is null or staff_role not in ('Manager','Supervisor','Receptionist') then
  raise exception 'vehicle_history_forbidden';
 end if;
 if p_vehicle is null or p_section is null or p_section not in ('visits','repairs','checklists','registrations','ownership') or p_page is null or p_page not between 0 and 100 then
  raise exception 'vehicle_history_invalid_filter';
 end if;
 if p_section='ownership' and staff_role<>'Manager' then raise exception 'vehicle_history_forbidden';end if;
 select jsonb_build_object('vehicle_id',id,'make',make,'model',model,'year',model_year,'identity_status',identity_status,
  'vin_last4',right(vin_key,4)) into vehicle
 from zukait_vehicle.physical_vehicles where id=p_vehicle;
 if vehicle is null then raise exception 'vehicle_history_unknown_vehicle';end if;
 if p_section<>'ownership' then
  with found as (
   select v.source_kind,v.source_id,v.registration_display,v.recorded_at,
     case when v.source_kind='RECEPTION' then r.job_card
          when v.source_kind='JOB_CARD' then v.source_id end as job_card,
     case when v.source_kind='RECEPTION' then r.job_type
          when mc.job_card is not null then 'MECHANICAL'
          else coalesce(d.identity->>'jobType',d.identity->>'job_type') end as job_type,
     case when staff_role='Manager' then
       case when v.source_kind='RECEPTION' then r.details->>'customer'
            else coalesce(nullif(d.identity->>'customer',''),d.identity->>'customerName') end end as visit_contact
   from zukait_vehicle.vehicle_visits v
   left join public.workshop_receptions r on v.source_kind='RECEPTION' and r.rc_no=v.source_id
   left join public.workshop_direct_job_identity d on v.source_kind='JOB_CARD' and d.job_card=v.source_id
   left join zukait_mechanical.checklists mc on v.source_kind='JOB_CARD' and mc.job_card=v.source_id
   where v.vehicle_id=p_vehicle
     and (p_section in ('visits','registrations') or (p_section='repairs' and v.source_kind='JOB_CARD') or (p_section='checklists' and v.source_kind='RECEPTION'))
   order by v.recorded_at desc,v.source_kind,v.source_id limit 26 offset p_page*25
  ), page as (select * from found order by recorded_at desc,source_kind,source_id limit 25)
  select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(page)) order by recorded_at desc,source_kind,source_id) from page),'[]'::jsonb),'has_more',(select count(*)>25 from found)) into result;
 else
  with found as (
   select o.id as period_id,o.valid_from,o.valid_until,c.id as customer_id,c.display_name as customer_name
   from zukait_vehicle.ownership_periods o
   left join zukait_customer.customers c on c.id::text=o.customer_reference
   where o.vehicle_id=p_vehicle
   order by o.valid_from desc,o.id limit 26 offset p_page*25
  ), page as (select * from found order by valid_from desc,period_id limit 25)
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page) order by valid_from desc,period_id) from page),'[]'::jsonb),'has_more',(select count(*)>25 from found)) into result;
 end if;
 return result||jsonb_build_object('vehicle',vehicle,'coverage','recorded_identity_links_only');
end $$;
revoke all on function public.zukait_vehicle_master_history(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.zukait_vehicle_master_history(text,uuid,text,integer) to service_role;
commit;
