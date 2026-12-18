-- Read-only Vehicle Master dashboard search. Intake and VIN verification stay exact.
create or replace function public.zukait_vehicle_master_number_search(p_registration text, p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare k text; result jsonb;
begin
 k:=nullif(upper(regexp_replace(p_registration,'[^A-Za-z0-9]','','g')),'');
 if k is null or length(k)<2 or length(k)>32 or p_page is null or p_page not between 0 and 100 then
  return jsonb_build_object('candidates','[]'::jsonb,'has_more',false);
 end if;
 with found as (
  select pv.id::text as vehicle_id,pv.make,pv.model,pv.model_year as year,
   pv.identity_status,(pv.vin_key is not null) as vin_available,right(pv.vin_key,4) as vin_last4,
   vv.registration_key,
   case when vv.registration_key ~ '^[0-9]+[A-Z]+$'
        then regexp_replace(vv.registration_key,'^([0-9]+)([A-Z]+)$','\1-\2')
        else min(vv.registration_display) end as registration_display,
   count(*)::integer as visits,max(vv.recorded_at) as last_seen
  from zukait_vehicle.vehicle_visits vv
  join zukait_vehicle.physical_vehicles pv on pv.id=vv.vehicle_id
  where vv.registration_key=k or (k ~ '^[0-9]+$' and vv.registration_key ~ ('^'||k||'[A-Z]+$'))
  group by pv.id,vv.registration_key
  order by vv.registration_key,last_seen desc,pv.id::text limit 26 offset p_page*25
 ), page as (select * from found order by registration_key,last_seen desc,vehicle_id limit 25)
 select jsonb_build_object('candidates',coalesce((select jsonb_agg(to_jsonb(page) order by registration_key,last_seen desc,vehicle_id) from page),'[]'::jsonb),'has_more',(select count(*)>25 from found)) into result;
 return result;
end $$;
revoke all on function public.zukait_vehicle_master_number_search(text,integer) from public,anon,authenticated;
grant execute on function public.zukait_vehicle_master_number_search(text,integer) to service_role;

-- Selected profile only; contact is a recorded visit contact, never inferred ownership.
create or replace function public.zukait_vehicle_master_selected_profile(p_actor text,p_vehicle uuid,p_registration text)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare k text; staff_role text; result jsonb;
begin
 select role into staff_role from public.staff_credentials where user_id=p_actor and active;
 if staff_role is null or staff_role not in ('Manager','Supervisor','Receptionist') then raise exception 'vehicle_history_forbidden'; end if;
 k:=nullif(upper(regexp_replace(p_registration,'[^A-Za-z0-9]','','g')),'');
 select jsonb_build_object('vehicle_id',pv.id,'registration_key',v.registration_key,
  'registration_display',case when v.registration_key ~ '^[0-9]+[A-Z]+$' then regexp_replace(v.registration_key,'^([0-9]+)([A-Z]+)$','\1-\2') else v.registration_display end,
  'make',pv.make,'model',pv.model,'year',pv.model_year,'vin',pv.vin_key,
  'identity_status',pv.identity_status,
  'customer',coalesce(nullif(d.identity->>'customer',''),nullif(d.identity->>'customerName',''),nullif(r.details->>'customer','')),
  'contact',coalesce(nullif(d.identity->>'mobile',''),nullif(d.identity->>'customerMobile',''),nullif(r.details->>'contact','')),
  'recorded_at',v.recorded_at)
 into result
 from zukait_vehicle.vehicle_visits v
 join zukait_vehicle.physical_vehicles pv on pv.id=v.vehicle_id
 left join public.workshop_direct_job_identity d on v.source_kind='JOB_CARD' and d.job_card=v.source_id
 left join public.workshop_receptions r on (v.source_kind='RECEPTION' and r.rc_no=v.source_id) or (v.source_kind='JOB_CARD' and r.job_card=v.source_id)
 where v.vehicle_id=p_vehicle and v.registration_key=k
 order by v.recorded_at desc,v.source_kind,v.source_id,r.rc_no limit 1;
 if result is null then raise exception 'vehicle_history_unknown_vehicle';end if;
 return result;
end $$;
revoke all on function public.zukait_vehicle_master_selected_profile(text,uuid,text) from public,anon,authenticated;
grant execute on function public.zukait_vehicle_master_selected_profile(text,uuid,text) to service_role;
