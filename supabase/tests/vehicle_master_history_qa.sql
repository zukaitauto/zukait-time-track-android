-- Run only inside disposable QA transaction with staged foundations.
do $qa$
declare mgr text; v1 uuid; v2 uuid; x jsonb; c1 uuid; s text:=replace(gen_random_uuid()::text,'-','');
begin
 select user_id into mgr from public.staff_credentials where active and role='Manager' limit 1;
 insert into zukait_vehicle.physical_vehicles(make,model) values('QA','First') returning id into v1;
 insert into zukait_vehicle.physical_vehicles(make,model) values('QA','Second') returning id into v2;
 insert into zukait_vehicle.vehicle_visits(source_kind,source_id,vehicle_id,registration_entered,registration_key,registration_display)
 values('JOB_CARD','QA-A-'||s,v1,'QA 123','QA123','QA 123'),('JOB_CARD','QA-B-'||s,v2,'QA 123','QA123','QA 123'),('RECEPTION','QA-C-'||s,v1,'QA 456','QA456','QA 456');
 insert into zukait_customer.customers(display_name,created_by) values('QA Owner',mgr) returning id into c1;
 insert into zukait_vehicle.ownership_periods(vehicle_id,customer_reference,valid_from,confirmed_by) values(v1,c1::text,current_date-1,mgr);
 x:=public.zukait_vehicle_master_history(mgr,v1,'visits',0);
 if jsonb_array_length(x->'rows')<>2 or exists(select 1 from jsonb_array_elements(x->'rows') a where a->>'source_id'='QA-B-'||s) then raise exception 'plate reuse isolation failed';end if;
 if not exists(select 1 from jsonb_array_elements(x->'rows') a where a->>'registration_display'='QA 456') then raise exception 'plate history missing';end if;
 x:=public.zukait_vehicle_master_history(mgr,v1,'ownership',0);
 if jsonb_array_length(x->'rows')<>1 or x->'rows'->0->>'customer_name'<>'QA Owner' then raise exception 'owner history failed';end if;
 begin perform public.zukait_vehicle_master_history('unknown',v1,'visits',0);raise exception 'denial failed';exception when raise_exception then if sqlerrm<>'vehicle_history_forbidden' then raise;end if;end;
 if has_function_privilege('anon','public.zukait_vehicle_master_history(text,uuid,text,integer)','execute') or has_function_privilege('authenticated','public.zukait_vehicle_master_history(text,uuid,text,integer)','execute') then raise exception 'public access';end if;
end $qa$;
