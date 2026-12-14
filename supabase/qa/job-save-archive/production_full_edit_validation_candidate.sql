CREATE OR REPLACE FUNCTION private.workshop_manager_edit_delta(p_before jsonb, p_after jsonb, p_job_no text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  section text;
  old_items jsonb;
  new_items jsonb;
  changes jsonb;
  delta jsonb := '{}'::jsonb;
  old_count integer;
begin
  if (case when jsonb_typeof(p_before)='object' and jsonb_typeof(p_after)='object' then exists(select 1 from jsonb_each(p_before) b full join jsonb_each(p_after) a using(key) where key not in ('jobs','assign','jobEdits','suggestedEdits') and b.value is distinct from a.value) else (p_before - array['jobs','assign','jobEdits','suggestedEdits'])
     is distinct from (p_after - array['jobs','assign','jobEdits','suggestedEdits']) end) then
    return null;
  end if;

  foreach section in array array['jobs','assign'] loop
    old_items := coalesce(p_before->section,'[]'::jsonb);
    new_items := coalesce(p_after->section,'[]'::jsonb);
    if jsonb_typeof(old_items)<>'array' or jsonb_typeof(new_items)<>'array'
       or jsonb_array_length(old_items)<>jsonb_array_length(new_items)
       or (p_before ? section) is distinct from (p_after ? section) then
      return null;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'position',o.pos-1,'before',o.item,'after',n.item
    ) order by o.pos),'[]'::jsonb)
    into changes
    from jsonb_array_elements(old_items) with ordinality o(item,pos)
    join jsonb_array_elements(new_items) with ordinality n(item,pos) using(pos)
    where o.item is distinct from n.item;
    if exists (
      select from jsonb_array_elements(changes) c
      where c#>>array['before',case section when 'jobs' then 'no' else 'job' end] is distinct from p_job_no
         or c#>>array['after',case section when 'jobs' then 'no' else 'job' end] is distinct from p_job_no
    ) then return null; end if;
    delta := jsonb_set(delta,array[section],changes);
  end loop;

  foreach section in array array['jobEdits','suggestedEdits'] loop
    old_items := coalesce(p_before->section,'[]'::jsonb);
    new_items := coalesce(p_after->section,'[]'::jsonb);
    if jsonb_typeof(old_items)<>'array' or jsonb_typeof(new_items)<>'array' then return null; end if;
    old_count := jsonb_array_length(old_items);
    if jsonb_array_length(new_items)<old_count then return null; end if;
    if jsonb_array_length(new_items)=old_count then
      if old_items is distinct from new_items then return null; end if;
      changes:='[]'::jsonb;
    else
      -- Compare the complete historical prefix once instead of extracting a
      -- growing JSONB array element repeatedly for every historical row.
      if old_count>0 and old_items is distinct from jsonb_path_query_array(
        new_items,'$[0 to $lastOld]',jsonb_build_object('lastOld',old_count-1)
      ) then return null; end if;
      -- Extract only the appended range without materializing the whole audit array.
      changes:=jsonb_path_query_array(new_items,'$[$first to last]',
        jsonb_build_object('first',old_count));
    end if;
    if exists (select from jsonb_array_elements(changes) c where c->>'job' is distinct from p_job_no)
    then return null; end if;
    delta := jsonb_set(delta,array[section],jsonb_build_object(
      'count',old_count,'was_present',p_before ? section,
      'is_present',p_after ? section,'added',changes));
  end loop;
  return delta;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.zukait_staff_full_job_edit_compact(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare old_other jsonb; next_other jsonb; old_count bigint; next_count bigint; old_audit jsonb; next_audit jsonb; rc public.workshop_receptions; snapshot public.workshop_state; before_projection public.workshop_state; old_job jsonb; next_job jsonb;
 desired text; prior_location text; movement_date date; movement_at timestamptz; last_movement_at timestamptz; moved boolean:=false; result jsonb; next_live jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve the established Reception -> direct identity -> workshop state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 select (jsonb_agg(x order by ord) filter(where x->>'no'=p_job_card))->0,count(*) filter(where x->>'no'=p_job_card),jsonb_agg(x order by ord) filter(where x->>'no'<>p_job_card) into old_job,old_count,old_other from jsonb_array_elements(snapshot.data->'jobs') with ordinality a(x,ord);
 select (jsonb_agg(x order by ord) filter(where x->>'no'=p_job_card))->0,count(*) filter(where x->>'no'=p_job_card),jsonb_agg(x order by ord) filter(where x->>'no'<>p_job_card) into next_job,next_count,next_other from jsonb_array_elements(p_data->'jobs') with ordinality a(x,ord);
 old_audit:=coalesce(snapshot.data->'jobEdits','[]'); next_audit:=coalesce(p_data->'jobEdits','[]');
 if old_job is null or next_job is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(old_job->>'delivered','false')='true' or upper(trim(coalesce(old_job->>'status','')))='DELIVERED'
    or nullif(old_job->>'deliveryDate','') is not null or coalesce(old_job->>'deliveredAt','') not in ('','0','false') then raise exception 'job_edit_manager_required';end if;
 if coalesce(old_job->>'cancelled','false')='true' or coalesce(old_job->>'archived','false')='true' or coalesce(old_job->>'deleted','false')='true' or p_job_card='ID001' or upper(coalesce(old_job->>'status','')) in ('CANCELLED','ARCHIVED','DELETED') then raise exception 'job_not_available';end if;
 if (snapshot.data-'jobs'-'jobEdits') is distinct from (p_data-'jobs'-'jobEdits') or
    old_other is distinct from next_other or next_count<>1 or old_count<>1
    or (old_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements']) is distinct from (next_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements'])
    or coalesce((next_job->>'editRevision')::bigint,-1)<>coalesce((old_job->>'editRevision')::bigint,0)+1
    or jsonb_array_length(next_audit)<>jsonb_array_length(old_audit)+1
    or next_audit-(jsonb_array_length(next_audit)-1) is distinct from old_audit
    or (next_audit->-1->>'by') is distinct from p_actor_id
    or (next_audit->-1->>'job') is distinct from p_job_card
    or (next_audit->-1->>'reason') is distinct from trim(p_reason)
    or (nullif(old_job->>'finalInvoiceAmount','') is not null and (old_job->'amount' is distinct from next_job->'amount' or old_job->'invoiceDate' is distinct from next_job->'invoiceDate'))
    or (upper(coalesce(old_job->>'jobType',''))<>'INSURANCE' and upper(coalesce(next_job->>'jobType',''))='INSURANCE') then
   raise exception 'job_edit_protected_fields';end if;

 prior_location:=coalesce(rc.location,old_job->>'receptionLocation','VIW');
 desired:=coalesce(next_job->>'receptionLocation',prior_location);
 if desired not in ('VIW','VWC') then raise exception 'reception_vehicle_location_invalid'; end if;
 if desired<>prior_location then
  if coalesce((old_job->>'delivered')::boolean,false) or coalesce((old_job->>'cancelled')::boolean,false)
    or coalesce((old_job->>'archived')::boolean,false) or upper(coalesce(old_job->>'status','')) in ('DELIVERED','CANCELLED','ARCHIVED','DELETED')
    or rc.closed_at is not null or rc.released_date is not null or rc.outcome is not null then raise exception 'reception_vehicle_location_closed'; end if;
  if rc.rc_no is not null then
   if rc.repair_status='CTL' and desired='VWC' then raise exception 'reception_ctl_release_required'; end if;
   -- Effective date is selected in Oman; recorded_at remains the real audit time.
   begin
    movement_date:=coalesce(nullif(next_job->>'receptionLocationDate','')::date,(now() at time zone 'Asia/Muscat')::date);
   exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'reception_vehicle_location_invalid_date';
   end;
   select max(occurred_at) into last_movement_at from public.workshop_reception_movements where rc_no=rc.rc_no;
   if movement_date>(now() at time zone 'Asia/Muscat')::date or
      (last_movement_at is not null and movement_date<(last_movement_at at time zone 'Asia/Muscat')::date) then
     raise exception 'reception_vehicle_location_invalid_date';
   end if;
   movement_at:=case when movement_date=(now() at time zone 'Asia/Muscat')::date then now()
       else (movement_date::timestamp+interval '12 hours') at time zone 'Asia/Muscat' end;
   if last_movement_at is not null and movement_at<last_movement_at then movement_at:=last_movement_at; end if;
   insert into public.workshop_reception_movements(rc_no,from_location,to_location,occurred_at,actor_id,reason)
    values(rc.rc_no,rc.location,desired,movement_at,p_actor_id,trim(p_reason));
   perform set_config('zukait.compact_reception_projection',
     jsonb_build_array(txid_current(),rc.rc_no,p_job_card,p_actor_id)::text,true);
   update public.workshop_receptions set location=desired,updated_by=p_actor_id where rc_no=rc.rc_no;
   perform set_config('zukait.compact_reception_projection','',true);
   insert into public.workshop_reception_audit(rc_no,operation,actor_id,before_data,after_data,reason)
    select rc.rc_no,'MOVE',p_actor_id,to_jsonb(rc),to_jsonb(r),trim(p_reason) from public.workshop_receptions r where r.rc_no=rc.rc_no;
   moved:=true;
  end if;
 end if;
 -- Reception's existing projection trigger may have advanced the state revision.
 before_projection:=snapshot;
 select * into snapshot from public.workshop_state where id='main';
 perform private.capture_manager_job_projection(before_projection,snapshot,p_job_card);
 select coalesce(jsonb_agg(x||jsonb_build_object('state_revision',snapshot.revision+1)),'[]') into next_live from jsonb_array_elements(coalesce(p_live,'[]')) x;
 result:=public.zukait_staff_edit_identity_compact(snapshot.revision,p_data,p_actor_id,p_job_card,p_reason,next_live);
 -- A failed edit must roll back its location movement and audit as well.
 if moved and not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 return result;
end $function$
;
