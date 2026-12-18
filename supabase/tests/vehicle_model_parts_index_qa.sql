begin;
do $$
declare v uuid; r jsonb; before_size bigint;after_size bigint;
begin
 select pg_column_size(data) into before_size from public.workshop_state where id='main';
 insert into zukait_vehicle.physical_vehicles(make,model,model_year) values('QA Index','Camry',2012) returning id into v;
 insert into zukait_vehicle.vehicle_visits(source_kind,source_id,vehicle_id,registration_entered,registration_key,registration_display) values('JOB_CARD','QA-MODELINDEX-1',v,'65432 M','65432M','65432-M');
 insert into public.workshop_v2_events(event_id,entity_id,event_type,payload) values
 ('QA-MODEL-L1','QA-PL-1','SPARE_PART_LIST_CREATED','{"listNo":"QA-PL-1","jobCard":"QA-MODELINDEX-1","vehicle":"QA Index","model":"Camry","year":2012,"registration":"65432 M"}'),
 ('QA-MODEL-L2','QA-PL-2','SPARE_PART_LIST_CREATED','{"listNo":"QA-PL-2","jobCard":"QA-MODELINDEX-2","vehicle":"QA Index","model":"CAMRY","year":2015,"registration":"65432 AA"}'),
 ('QA-MODEL-L3','QA-PL-3','SPARE_PART_LIST_CREATED','{"listNo":"QA-PL-3","jobCard":"QA-MODELINDEX-3","vehicle":"QA Index","model":"Camry","year":2016,"registration":"65432 B"}'),
 ('QA-MODEL-L4','QA-PL-4','SPARE_PART_LIST_CREATED','{"listNo":"QA-PL-4","jobCard":"QA-MODELINDEX-4","vehicle":"QA Index Camry","model":"","year":2013,"registration":"65432 C"}');
 insert into public.workshop_v2_spare_part_state(part_id,list_no,job_card,part_name,part_key,status,last_event_id) values
 ('QA-MODELINDEX-A','QA-PL-1','QA-MODELINDEX-1','Bumper','bumper','SUPERVISOR_VERIFIED','QA-A'),
 ('QA-MODELINDEX-B','QA-PL-2','QA-MODELINDEX-2','Lamp','lamp','ORDERED','QA-B'),
 ('QA-MODELINDEX-C','QA-PL-3','QA-MODELINDEX-3','Fender','fender','SUPERVISOR_VERIFIED','QA-C'),
 ('QA-MODELINDEX-D','QA-PL-1','QA-MODELINDEX-1','Returned','returned','RETURNED','QA-D'),
 ('QA-MODELINDEX-E','QA-PL-4','QA-MODELINDEX-4','Mirror','mirror','SUPERVISOR_VERIFIED','QA-E');
 insert into public.workshop_v2_events(event_id,entity_id,event_type,server_time,payload) values
 ('QA-A','QA-MODELINDEX-A','SPARE_PART_FINAL_PRICE_RECORDED',now()-interval '1 second','{"finalPrice":85}'),
 ('QA-A2','QA-MODELINDEX-A','SPARE_PART_MANAGER_CORRECTED',now(),'{"before":{"status":"SUPERVISOR_VERIFIED","purchaseAmount":85},"after":{"purchaseAmount":90}}'),
 ('QA-C','QA-MODELINDEX-C','SPARE_PART_FINAL_PRICE_RECORDED',now(),'{"finalPrice":50}'),
 ('QA-E','QA-MODELINDEX-E','SPARE_PART_FINAL_PRICE_RECORDED',now(),'{"finalPrice":25}');
 r:=public.zukait_vehicle_model_index('vehicles','QAINDEX','CAMRY',2012,2015);
 if not r->'rows' @> jsonb_build_array(jsonb_build_object('vehicle_id',v::text,'registration_display','65432-M')) then raise exception 'vehicle range failed'; end if;
 r:=public.zukait_vehicle_model_index('parts','QAINDEX','CAMRY',2012,2015);
 if jsonb_array_length(r->'rows')<>2 or not r->'rows' @> '[{"list_no":"QA-PL-1"},{"list_no":"QA-PL-4"}]'::jsonb then raise exception 'complete/range filter failed: %',r; end if;
 r:=public.zukait_vehicle_model_index('parts','QAINDEX','CAMRY',2012,2012);
 if jsonb_array_length(r->'rows')<>1 then raise exception 'single year filter failed';end if;
 r:=public.zukait_vehicle_model_index('detail','QAINDEX','CAMRY',2012,2015,'QA-PL-1');
 if r->'rows'<>'[{"name":"Bumper","price":90}]'::jsonb then raise exception 'corrected price or return filter failed: %',r;end if;
 if jsonb_array_length(public.zukait_vehicle_model_index('detail','QAINDEX','CAMRY',2012,2015,'QA-PL-2')->'rows')<>0 then raise exception 'pending list exposed';end if;
 if has_function_privilege('anon','public.zukait_vehicle_model_index(text,text,text,integer,integer,text,integer)','EXECUTE') or has_function_privilege('authenticated','public.zukait_vehicle_model_index(text,text,text,integer,integer,text,integer)','EXECUTE') then raise exception 'public grant';end if;
 select pg_column_size(data) into after_size from public.workshop_state where id='main';
 if before_size is distinct from after_size then raise exception 'snapshot changed';end if;
end $$;
rollback;
