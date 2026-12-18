begin;
do $$
declare a uuid; b uuid; c uuid; r jsonb; k text;
begin
 insert into zukait_vehicle.physical_vehicles(make,model,model_year) values('QA Toyota','Camry',2012) returning id into a;
 insert into zukait_vehicle.physical_vehicles(make,model,model_year) values('QA Nissan','Sunny',2014) returning id into b;
 insert into zukait_vehicle.physical_vehicles(make,model,model_year) values('QA Other','Near number',2020) returning id into c;
 insert into zukait_vehicle.vehicle_visits(source_kind,source_id,vehicle_id,registration_entered,registration_key,registration_display) values
 ('JOB_CARD','QA-NUM-'||a,a,'32621 m','32621M','32621-M'),
 ('JOB_CARD','QA-NUM2-'||a,a,'32621-M','32621M','32621-M'),
 ('JOB_CARD','QA-NUM-'||b,b,'32621-AA','32621AA','32621-AA'),
 ('JOB_CARD','QA-NUM-'||c,c,'326210-M','326210M','326210-M');
 r:=public.zukait_vehicle_master_number_search('32621',0);
 if not (r->'candidates' @> jsonb_build_array(jsonb_build_object('vehicle_id',a::text,'registration_display','32621-M','visits',2),jsonb_build_object('vehicle_id',b::text,'registration_display','32621-AA'))) then raise exception 'Numeric search failed'; end if;
 if exists(select 1 from jsonb_array_elements(r->'candidates') x where x->>'vehicle_id'=c::text) then raise exception 'Incorrect prefix match';end if;
 foreach k in array array['32621 m','32621 M','32621-m','32621-M'] loop
  r:=public.zukait_vehicle_master_number_search(k,0);
  if not (r->'candidates' @> jsonb_build_array(jsonb_build_object('vehicle_id',a::text,'registration_display','32621-M'))) or exists(select 1 from jsonb_array_elements(r->'candidates') x where x->>'vehicle_id'=b::text) then raise exception 'Exact normalization failed: %',k;end if;
 end loop;
 if has_function_privilege('anon','public.zukait_vehicle_master_number_search(text,integer)','EXECUTE') or has_function_privilege('authenticated','public.zukait_vehicle_master_selected_profile(text,uuid,text)','EXECUTE') then raise exception 'Unauthorized grant';end if;
end $$;
rollback;
