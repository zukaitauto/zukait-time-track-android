-- QA-verified candidate function definitions. Review against production before deployment.
-- Archive activation deliberately excluded pending security review.

CREATE OR REPLACE FUNCTION private.guard_employee_session_overlaps()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE conflict_found boolean;
cache_new_sessions jsonb; cache_old_sessions jsonb;
begin
cache_new_sessions:=new.data->'sessions';
cache_old_sessions:=old.data->'sessions';
IF cache_new_sessions IS NOT DISTINCT FROM cache_old_sessions THEN RETURN NEW; END IF;
IF jsonb_typeof(cache_new_sessions) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'employee_sessions_invalid'; END IF;
WITH old_rows AS MATERIALIZED (SELECT x FROM jsonb_array_elements(coalesce(cache_old_sessions,'[]'::jsonb)) x),
new_rows AS MATERIALIZED (SELECT x, ord FROM jsonb_array_elements(cache_new_sessions) WITH ORDINALITY t(x,ord)),
changed AS MATERIALIZED (SELECT n.* FROM new_rows n WHERE NOT EXISTS (SELECT 1 FROM old_rows o WHERE o.x->>'id'=n.x->>'id' AND o.x->>'emp' IS NOT DISTINCT FROM n.x->>'emp' AND o.x->>'start' IS NOT DISTINCT FROM n.x->>'start' AND o.x->>'end' IS NOT DISTINCT FROM n.x->>'end'))
SELECT EXISTS (SELECT 1 FROM changed a JOIN new_rows b ON a.ord<>b.ord AND a.x->>'emp'=b.x->>'emp' WHERE
CASE WHEN a.x->>'start' ~ '^[0-9]+$' AND b.x->>'start' ~ '^[0-9]+$' AND coalesce(a.x->>'end','') ~ '^[0-9]*$' AND coalesce(b.x->>'end','') ~ '^[0-9]*$' THEN
(a.x->>'start')::numeric < coalesce(nullif(nullif(b.x->>'end',''),'0')::numeric,'Infinity'::numeric)
AND (b.x->>'start')::numeric < coalesce(nullif(nullif(a.x->>'end',''),'0')::numeric,'Infinity'::numeric)
ELSE false END) INTO conflict_found;
IF conflict_found THEN RAISE EXCEPTION 'employee_session_overlap' USING ERRCODE='23514', DETAIL='Employee already has work recorded during this period.'; END IF;
RETURN NEW;
END $function$;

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
  if (case when jsonb_typeof(p_before)='object' and jsonb_typeof(p_after)='object' then exists(select 1 from (select key from jsonb_object_keys(p_before) k(key) union select key from jsonb_object_keys(p_after) k(key)) keys where key not in ('jobs','assign','jobEdits','suggestedEdits') and (p_before->key) is distinct from (p_after->key)) else (p_before - array['jobs','assign','jobEdits','suggestedEdits']) is distinct from (p_after - array['jobs','assign','jobEdits','suggestedEdits']) end) then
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
$function$;

CREATE OR REPLACE FUNCTION public.zukait_reception_cancel_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.workshop_receptions;c public.workshop_reception_job_cancellations;j jsonb;k text;before_rows jsonb;after_rows jsonb;
cache_new_jobs jsonb; cache_old_jobs jsonb; cache_old_assign jsonb; cache_old_sessions jsonb; cache_new_assign jsonb; cache_new_sessions jsonb;
begin
cache_new_jobs:=new.data->'jobs';
cache_old_jobs:=old.data->'jobs';
cache_old_assign:=old.data->'assign';
cache_old_sessions:=old.data->'sessions';
cache_new_assign:=new.data->'assign';
cache_new_sessions:=new.data->'sessions';
 if new.id<>'main' then return new;end if;
 for r in select * from public.workshop_receptions where job_card is not null loop
  select e into j from jsonb_array_elements(coalesce(cache_new_jobs,'[]')) e where e->>'no'=r.job_card;
  select * into c from public.workshop_reception_job_cancellations where rc_no=r.rc_no;
  if c.rc_no is null then
   if lower(coalesce(j->>'cancelled','false')) not in ('false','0','') or upper(trim(coalesce(j->>'status',''))) in ('CANCELLED','CANCELED') or upper(trim(coalesce(j->>'workflowStage','')))='CANCELLED' then raise exception 'reception_cancellation_command_required';end if;
  else
   if lower(coalesce(j->>'delivered','false')) not in ('false','0','') or lower(coalesce(j->>'deleted','false')) not in ('false','0','') or lower(coalesce(j->>'archived','false')) not in ('false','0','') then raise exception 'reception_cancelled_job_delivery_forbidden';end if;
   if tg_op='UPDATE' then
    if exists(select 1 from jsonb_array_elements(cache_old_jobs) x where x->>'no'=r.job_card and (x->'qcWorkflow' is distinct from j->'qcWorkflow' or x->'completedAt' is distinct from j->'completedAt')) then raise exception 'reception_cancelled_work_history_protected';end if;
    foreach k in array array['assign','sessions'] loop
     select coalesce(jsonb_agg(e order by e->>'id'),'[]') into before_rows from jsonb_array_elements(coalesce((case k when 'assign' then cache_old_assign else cache_old_sessions end),'[]')) e where e->>'job'=r.job_card or (k='sessions' and e->>'preliminaryLinkedJob'=r.job_card);
     select coalesce(jsonb_agg(e order by e->>'id'),'[]') into after_rows from jsonb_array_elements(coalesce((case k when 'assign' then cache_new_assign else cache_new_sessions end),'[]')) e where e->>'job'=r.job_card or (k='sessions' and e->>'preliminaryLinkedJob'=r.job_card);
     if before_rows is distinct from after_rows then raise exception 'reception_cancelled_work_history_protected';end if;
    end loop;
   end if;
   cache_new_jobs:=(select jsonb_agg(case when e->>'no'=r.job_card then e||jsonb_build_object('status','Cancelled','workflowStage','CANCELLED','cancelled',true,'cancellationDate',c.cancellation_date,'cancelReason',c.reason,'cancelledBy',c.actor_id,'cancelledByName',c.actor_name,'cancelledAt',floor(extract(epoch from c.recorded_at)*1000)) else e end order by n) from jsonb_array_elements(cache_new_jobs) with ordinality a(e,n));
  end if;
 end loop;
 if new.data->'jobs' is distinct from cache_new_jobs then new.data:=jsonb_set(new.data,'{jobs}',cache_new_jobs);end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION public.zukait_reception_vehicle_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare job_masters jsonb:='{}'::jsonb; r public.workshop_receptions; master jsonb; quotes jsonb;
 jobs jsonb; prior_jobs jsonb; linked_job_count bigint;
 estimate_counts jsonb; job_counts jsonb; prior_job_ids jsonb; quote_job_ids jsonb; quote_ids jsonb;
 linked_estimate_ids text[]; stale_estimate_ids text[]; jobs_changed boolean:=false; quotes_changed boolean:=false;
begin
 if new.id<>'main' then return new; end if;
 jobs:=coalesce(new.data->'jobs','[]');
 quotes:=coalesce(new.data->'estimates','[]');
 if tg_op='UPDATE' then prior_jobs:=coalesce(old.data->'jobs','[]');else prior_jobs:='[]';end if;
 select coalesce(jsonb_object_agg(id,n),'{}'::jsonb) into job_counts from (select j->>'no' id,count(*) n from jsonb_array_elements(jobs) j where j->>'no' is not null group by 1) c;
 select coalesce(jsonb_object_agg(id,true),'{}'::jsonb) into prior_job_ids from (select distinct j->>'no' id from jsonb_array_elements(prior_jobs) j where j->>'no' is not null) c;
 select coalesce(jsonb_object_agg(id,true),'{}'::jsonb) into quote_job_ids from (select distinct e->>'jobCard' id from jsonb_array_elements(quotes) e where e->>'jobCard' is not null) c;
 select coalesce(jsonb_object_agg(id,true),'{}'::jsonb) into quote_ids from (select distinct e->>'id' id from jsonb_array_elements(quotes) e where e->>'id' is not null) c;
 for r in select * from public.workshop_receptions where job_card is not null loop
  -- Do not let a stale full-state save unlink or remove a linked job.
  master:=public.zukait_reception_job_identity(r);
  linked_job_count:=coalesce((job_counts->>r.job_card)::bigint,0);
  if linked_job_count<>1 then raise exception 'reception_linked_job_required'; end if;
  job_masters:=job_masters||jsonb_build_object(r.job_card,master);
  jobs_changed:=true;
  if estimate_counts is null and exists (
    select 1 from public.workshop_reception_estimates q where q.rc_no=r.rc_no
  ) then
    -- Identity projection never changes estimate IDs, so reuse these counts for the whole save.
    select coalesce(jsonb_object_agg(estimate_id, occurrences),'{}'::jsonb)
      into estimate_counts
    from (
      select e->>'id' as estimate_id,count(*) as occurrences
      from jsonb_array_elements(quotes) e
      where e->>'id' is not null
      group by e->>'id'
    ) counts;
  end if;
  if estimate_counts is not null and exists (
    select 1 from public.workshop_reception_estimates q
    where q.rc_no=r.rc_no and coalesce(estimate_counts->>q.estimate_id,'0')<>'1'
  ) then raise exception 'reception_linked_estimate_required'; end if;
  if new.data ? 'estimates' and tg_op='UPDATE' and prior_job_ids ? r.job_card then
   select array_agg(q.estimate_id),array_agg(q.estimate_id) filter (where q.identity_snapshot is distinct from (select public.zukait_reception_identity(r.details,r.insurance_id)))
     into linked_estimate_ids,stale_estimate_ids
   from public.workshop_reception_estimates q where q.rc_no=r.rc_no;
   if quote_job_ids ? r.job_card or exists(select 1 from unnest(linked_estimate_ids) q(id) where quote_ids ? q.id) then
   select coalesce(jsonb_agg(case when e->>'jobCard'=r.job_card or e->>'id'=any(linked_estimate_ids) then
     e||coalesce((select jsonb_object_agg(k,v) from jsonb_each(jsonb_build_object('receptionNo',r.rc_no,'customerName',master->>'customerName','mobile',master->>'mobile',
      'makeModel',master->>'vehicle','year',master->>'year','registration',master->>'reg',
      'vin',master->>'vin','claimNo',master->>'claimNo','insuranceCompany',master->>'insuranceCompany')) kv(k,v)
      where e ? k or e->>'id'=any(stale_estimate_ids)),'{}'::jsonb)
     else e end order by n),'[]') into quotes from jsonb_array_elements(quotes) with ordinality a(e,n);
   quotes_changed:=true;
   end if;
  end if;
 end loop;
 if jobs_changed then
 select jsonb_agg(case when job_masters ? (j->>'no') then
 (j-array['vehicleMake','vehicleModel','modelYear','vehicleYear','model_year','vehicle_year','registration','registrationNo','registration_no','VIN','vinNumber','chassis','chassisNo','claimNumber','claim_no','claim','name','phone','customerMobile','insurance_company','job_type'])||(job_masters->(j->>'no')) else j end order by pos) into jobs
 from jsonb_array_elements(jobs) with ordinality a(j,pos);
 end if;
 if jobs_changed and new.data->'jobs' is distinct from jobs then new.data:=jsonb_set(new.data,'{jobs}',jobs);end if;
 if quotes_changed and new.data->'estimates' is distinct from quotes then new.data:=jsonb_set(new.data,'{estimates}',quotes);end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.zukait_refresh_live_status_from_state(p_data jsonb, p_revision bigint, p_changed_by text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  cached_users jsonb := coalesce(p_data->'users','[]'::jsonb);
  cached_sessions jsonb := coalesce(p_data->'sessions','[]'::jsonb);
  cached_assign jsonb := coalesce(p_data->'assign','[]'::jsonb);
  cached_jobs jsonb := coalesce(p_data->'jobs','[]'::jsonb);
  v_user jsonb;
  v_emp text;
  v_session jsonb;
  v_latest jsonb;
  v_assignment jsonb;
  v_job jsonb;
  v_status text;
  v_ids text[] := array[]::text[];
  v_completed boolean;
  v_cancelled boolean;
  v_overtime boolean;
begin
  for v_user in
    select value
    from jsonb_array_elements(cached_users)
    where value->>'role' = 'Employee'
  loop
    v_emp := v_user->>'id';
    if nullif(v_emp,'') is null then
      continue;
    end if;

    v_ids := array_append(v_ids, v_emp);
    v_session := null;
    v_latest := null;
    v_assignment := null;
    v_job := null;
    v_status := 'Available';
    v_overtime := false;

    select s
      into v_session
      from jsonb_array_elements(cached_sessions) s
     where s->>'emp' = v_emp
       and ((not (s ? 'end')) or s->'end' = 'null'::jsonb or coalesce(s->>'end','') in ('','null','0'))
     order by coalesce(nullif(s->>'start','')::bigint,0) desc,
              coalesce(s->>'id','') desc
     limit 1;

    if v_session is not null then
      if nullif(v_session->>'assignmentId','') is not null then
        select a into v_assignment
          from jsonb_array_elements(cached_assign) a
         where a->>'id' = v_session->>'assignmentId'
           and coalesce((nullif(a->>'cancelled',''))::boolean,false) = false
         limit 1;
      end if;

      if v_assignment is null then
        select a into v_assignment
          from jsonb_array_elements(cached_assign) a
         where a->>'emp' = v_emp
           and a->>'job' = v_session->>'job'
           and coalesce((nullif(a->>'cancelled',''))::boolean,false) = false
         order by coalesce(nullif(a->>'assignedAt','')::bigint,0) desc
         limit 1;
      end if;

      v_completed := coalesce((nullif(v_assignment->>'completed',''))::boolean,false);
      v_cancelled := coalesce((nullif(v_assignment->>'cancelled',''))::boolean,false);

      if v_session->>'job' = 'ID001' then
        v_status := 'ID001';
      elsif v_assignment is null or v_completed or v_cancelled then
        v_session := null;
        v_assignment := null;
        v_status := 'Available';
      else
        v_overtime :=
          coalesce((nullif(v_session->>'overtime',''))::boolean,false)
          or coalesce((nullif(v_session->>'autoOvertime',''))::boolean,false)
          or coalesce(nullif(v_session->>'overtimeStartedAt','')::bigint,0) > 0;
        v_status := case when v_overtime then 'Overtime' else 'Working' end;
      end if;
    else
      select s
        into v_latest
        from jsonb_array_elements(cached_sessions) s
       where s->>'emp' = v_emp
       order by coalesce(nullif(s->>'start','')::bigint,0) desc,
                coalesce(s->>'id','') desc
       limit 1;

      if v_latest is not null
         and coalesce((nullif(v_latest->>'paused',''))::boolean,false) = true
         and v_latest->'end' is not null
         and v_latest->>'end' not in ('','null')
      then
        if nullif(v_latest->>'assignmentId','') is not null then
          select a into v_assignment
            from jsonb_array_elements(cached_assign) a
           where a->>'id' = v_latest->>'assignmentId'
             and coalesce((nullif(a->>'cancelled',''))::boolean,false) = false
           limit 1;
        end if;

        if v_assignment is null then
          select a into v_assignment
            from jsonb_array_elements(cached_assign) a
           where a->>'emp' = v_emp
             and a->>'job' = v_latest->>'job'
             and coalesce((nullif(a->>'cancelled',''))::boolean,false) = false
           order by coalesce(nullif(a->>'assignedAt','')::bigint,0) desc
           limit 1;
        end if;

        v_completed := coalesce((nullif(v_assignment->>'completed',''))::boolean,false);
        v_cancelled := coalesce((nullif(v_assignment->>'cancelled',''))::boolean,false);

        if v_assignment is not null and not v_completed and not v_cancelled then
          v_session := v_latest;
          v_status := 'Paused';
        else
          v_assignment := null;
          v_status := 'Available';
        end if;
      end if;
    end if;

    if v_session is not null then
      select j into v_job
        from jsonb_array_elements(cached_jobs) j
       where j->>'no' = v_session->>'job'
       limit 1;
    end if;

    insert into public.workshop_live_status(
      employee_id, employee_name, department, status,
      job_no, assignment_id, session_id, session_start,
      suggested_minutes, vehicle, registration, overtime,
      state_revision, updated_at, updated_by
    ) values (
      v_emp,
      coalesce(v_user->>'name',v_emp),
      coalesce(v_user->>'department',''),
      v_status,
      case when v_session is null then null else nullif(v_session->>'job','') end,
      case when v_assignment is null then null else nullif(v_assignment->>'id','') end,
      case when v_session is null then null else nullif(v_session->>'id','') end,
      case when v_session is null then null else nullif(v_session->>'start','')::bigint end,
      case when v_assignment is null then 0 else coalesce(nullif(v_assignment->>'suggested','')::numeric,0) end,
      coalesce(v_job->>'vehicle',''),
      coalesce(v_job->>'reg',''),
      v_status = 'Overtime',
      p_revision,
      now(),
      p_changed_by
    )
    on conflict (employee_id) do update set
      employee_name = excluded.employee_name,
      department = excluded.department,
      status = excluded.status,
      job_no = excluded.job_no,
      assignment_id = excluded.assignment_id,
      session_id = excluded.session_id,
      session_start = excluded.session_start,
      suggested_minutes = excluded.suggested_minutes,
      vehicle = excluded.vehicle,
      registration = excluded.registration,
      overtime = excluded.overtime,
      state_revision = excluded.state_revision,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
  end loop;

  if coalesce(array_length(v_ids,1),0) > 0 then
    delete from public.workshop_live_status ls
    where not (ls.employee_id = any(v_ids))
      and not exists (select 1 from public.staff_credentials sc where sc.user_id=ls.employee_id and sc.active and sc.role='Employee');
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_full_job_edit_compact(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rc public.workshop_receptions; snapshot public.workshop_state; before_projection public.workshop_state; old_job jsonb; next_job jsonb;
 old_jobs jsonb; next_jobs jsonb; old_other jsonb; next_other jsonb; old_count bigint; next_count bigint; desired text; prior_location text; movement_date date; movement_at timestamptz; last_movement_at timestamptz; moved boolean:=false; result jsonb; next_live jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve the established Reception -> direct identity -> workshop state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 old_jobs:=snapshot.data->'jobs'; next_jobs:=p_data->'jobs';
 select (jsonb_agg(x order by ord) filter(where x->>'no'=p_job_card))->0,count(*) filter(where x->>'no'=p_job_card),jsonb_agg(x order by ord) filter(where x->>'no'<>p_job_card) into old_job,old_count,old_other from jsonb_array_elements(old_jobs) with ordinality a(x,ord);
 select (jsonb_agg(x order by ord) filter(where x->>'no'=p_job_card))->0,count(*) filter(where x->>'no'=p_job_card),jsonb_agg(x order by ord) filter(where x->>'no'<>p_job_card) into next_job,next_count,next_other from jsonb_array_elements(next_jobs) with ordinality a(x,ord);
 if old_job is null or next_job is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(old_job->>'delivered','false')='true' or upper(trim(coalesce(old_job->>'status','')))='DELIVERED'
    or nullif(old_job->>'deliveryDate','') is not null or coalesce(old_job->>'deliveredAt','') not in ('','0','false') then raise exception 'job_edit_manager_required';end if;
 if coalesce(old_job->>'cancelled','false')='true' or coalesce(old_job->>'archived','false')='true' or coalesce(old_job->>'deleted','false')='true' or p_job_card='ID001' or upper(coalesce(old_job->>'status','')) in ('CANCELLED','ARCHIVED','DELETED') then raise exception 'job_not_available';end if;
 if (case when jsonb_typeof(snapshot.data)='object' and jsonb_typeof(p_data)='object' then exists(select 1 from (select key from jsonb_object_keys(snapshot.data) k(key) union select key from jsonb_object_keys(p_data) k(key)) keys where key not in ('jobs','jobEdits') and (snapshot.data->key) is distinct from (p_data->key)) else (snapshot.data-'jobs'-'jobEdits') is distinct from (p_data-'jobs'-'jobEdits') end) or
    old_other is distinct from next_other or next_count<>1 or old_count<>1
    or (old_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements']) is distinct from (next_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements'])
    or coalesce((next_job->>'editRevision')::bigint,-1)<>coalesce((old_job->>'editRevision')::bigint,0)+1
    or jsonb_array_length(coalesce(p_data->'jobEdits','[]'))<>jsonb_array_length(coalesce(snapshot.data->'jobEdits','[]'))+1
    or coalesce(p_data->'jobEdits','[]')- (jsonb_array_length(p_data->'jobEdits')-1) is distinct from coalesce(snapshot.data->'jobEdits','[]')
    or (p_data->'jobEdits'->-1->>'by') is distinct from p_actor_id
    or (p_data->'jobEdits'->-1->>'job') is distinct from p_job_card
    or (p_data->'jobEdits'->-1->>'reason') is distinct from trim(p_reason)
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
end $function$;

CREATE OR REPLACE FUNCTION zukait_history.capture_state_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'zukait_history', 'public'
AS $function$
declare
  v_mode text;
  v_interval integer;
  v_set jsonb;
  v_removed text[];
  v_kind text;
  v_patches jsonb:='{}'::jsonb;
  v_pair record;
  v_patch jsonb;
begin
  select mode,checkpoint_interval into v_mode,v_interval
  from zukait_history.configuration where singleton=true;
  if coalesce(v_mode,'legacy')='legacy' then return new; end if;
  if new.revision = old.revision and new.data is not distinct from old.data then
    return new;
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'history_revision_not_sequential: % -> %',old.revision,new.revision;
  end if;

  if not exists (select 1 from zukait_history.revisions h where h.revision=old.revision) then
  insert into zukait_history.revisions(
    revision,kind,payload,updated_at,updated_by,state_digest)
  values (old.revision,'checkpoint',old.data,old.updated_at,old.updated_by,md5(old.data::text))
  on conflict (revision) do nothing;
  end if;

  if (new.revision % v_interval)=0 then
    v_kind:='checkpoint';
    v_set:=new.data;
    v_removed:='{}'::text[];
  else
    v_kind:='delta';
    select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb)
    into v_set
    from jsonb_each(new.data) e
    where (old.data->e.key) is distinct from e.value;

    select coalesce(array_agg(e.key),'{}'::text[])
    into v_removed
    from jsonb_each(old.data) e
    where not (new.data ? e.key);

    -- Only use a positional patch when it materially reduces bytes.
    -- Full replacement remains the fallback for large reorders or rewrites.
    for v_pair in
      select e.key,e.value,old.data->e.key as previous_value
      from jsonb_each(v_set) e
      where jsonb_typeof(e.value)='array'
        and jsonb_typeof(old.data->e.key)='array'
    loop
      v_patch:=zukait_history.make_array_patch(v_pair.previous_value,v_pair.value);
      if pg_column_size(v_patch)*5 <= pg_column_size(v_pair.value)*4 then
        v_set:=v_set-v_pair.key;
        v_patches:=jsonb_set(v_patches,array[v_pair.key],v_patch,true);
      end if;
    end loop;
  end if;

  insert into zukait_history.revisions(
    revision,kind,payload,removed_keys,array_patches,updated_at,updated_by,state_digest)
  values (
    new.revision,v_kind,v_set,v_removed,v_patches,
    new.updated_at,new.updated_by,md5(new.data::text)
  );
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION zukait_mechanical.protect_assignment_authority()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare registered record; department text; by_id jsonb; old_by_id jsonb; link record; candidate jsonb; previous jsonb; field text; source_ids text[]; repeat_logs jsonb;
cache_new_assign jsonb; cache_old_assign jsonb; cache_new_reworklogs jsonb; cache_new_sessions jsonb;
begin
cache_new_assign:=new.data->'assign';
cache_old_assign:=old.data->'assign';
cache_new_reworklogs:=new.data->'reworkLogs';
cache_new_sessions:=new.data->'sessions';
 -- Disabling new commands must never disable protection of existing handovers.
 if new.data is not distinct from old.data then return new;end if;
 if not exists(select 1 from zukait_mechanical.checklists) then return new;end if;
 select s.department into department from zukait_mechanical.settings s where singleton;
 for registered in select c.job_card from zukait_mechanical.checklists c loop
  perform zukait_mechanical.assert_separate_job(new.data,registered.job_card,department);
 end loop;
 if jsonb_typeof(cache_new_assign) is distinct from 'array' then raise exception 'mechanical_authority_conflict';end if;
 if exists(select 1 from jsonb_array_elements(cache_new_assign) a group by a->>'id' having count(*)>1) then raise exception 'mechanical_authority_conflict';end if;
 select coalesce(jsonb_object_agg(a->>'id',a) filter(where a->>'id' is not null),'{}') into by_id from jsonb_array_elements(cache_new_assign) a;
 select coalesce(jsonb_object_agg(a->>'id',a) filter(where a->>'id' is not null),'{}') into old_by_id from jsonb_array_elements(coalesce(cache_old_assign,'[]')) a;
 if exists(select 1 from zukait_mechanical.repeat_repairs) then
  if jsonb_typeof(cache_new_reworklogs) is distinct from 'array' then raise exception 'mechanical_authority_conflict';end if;
  select coalesce(jsonb_object_agg(id,jsonb_build_object('count',n,'log',item)),'{}') into repeat_logs from (select r->>'id' id,count(*) n,jsonb_agg(r)->0 item from jsonb_array_elements(cache_new_reworklogs) r where r->>'id' is not null group by r->>'id') x;
 end if;
 for link in select l.*,t.checklist_id,c.job_card,r.projection repeat_projection,r.log_projection,r.request_id repeat_request from zukait_mechanical.links l
  join zukait_mechanical.tasks t on t.id=l.task_id join zukait_mechanical.checklists c on c.id=t.checklist_id left join zukait_mechanical.repeat_repairs r on r.assignment_id=l.assignment_id
 loop
  candidate:=by_id->link.assignment_id::text;previous:=old_by_id->link.assignment_id::text;
  if candidate is null or candidate->>'emp' is distinct from link.employee_id
   or candidate->>'job' is distinct from link.job_card
   or candidate->>'mechanicalTaskId' is distinct from link.task_id::text
   or candidate->>'mechanicalChecklistId' is distinct from link.checklist_id::text
   or candidate->>'handoverFromAssignmentId' is distinct from link.predecessor_id::text
   or candidate->>'handedOverToAssignmentId' is distinct from link.successor_id::text
  then raise exception 'mechanical_authority_conflict';end if;
  if link.repeat_projection is not null then
   foreach field in array array['rework','repeatCycleId','repeatCycleNo','repeatReason','mistakeEmp','repeatSameEmployee','v125Cycle','assignedBy','assignedAt','mechanicalRepeatOfAssignmentId'] loop
    if candidate->field is distinct from link.repeat_projection->field then raise exception 'mechanical_authority_conflict';end if;
   end loop;
   if repeat_logs->link.repeat_request::text->'count' is distinct from '1'::jsonb or not coalesce((repeat_logs->link.repeat_request::text->'log') @> link.log_projection,false) then raise exception 'mechanical_authority_conflict';end if;
  end if;
  if link.successor_id is not null then
   if candidate->'completed' is distinct from 'true'::jsonb then raise exception 'mechanical_authority_conflict';end if;
   -- Once handed over, preserve the original allocation and completion stamp.
   -- Ordinary audited session corrections still belong to existing time rules.
   if previous->>'handedOverToAssignmentId'=link.successor_id::text then
    foreach field in array array['suggested','assignedBy','assignedAt','completedAt'] loop
     if candidate->field is distinct from previous->field then raise exception 'mechanical_authority_conflict';end if;
    end loop;
   end if;
  end if;
 end loop;
 -- Older full-state clients must not resume a completed handover source by
 -- inserting a fresh session while leaving completed=true on the assignment.
 select array_agg(assignment_id::text) into source_ids from zukait_mechanical.links where successor_id is not null;
 if source_ids is not null then
 if exists(select 1 from jsonb_array_elements(coalesce(cache_new_sessions,'[]')) s
  where s->>'assignmentId'=any(source_ids) and not coalesce((s->>'cancelled')::boolean,false)
   and not coalesce((s->>'voided')::boolean,false) and not coalesce((s->>'deleted')::boolean,false)
   and case when coalesce(s->>'start','') ~ '^[0-9]+$' and coalesce(s->>'end','') ~ '^[0-9]+$'
     then (s->>'start')::numeric<=0 or (s->>'end')::numeric<(s->>'start')::numeric or
       (s->>'end')::numeric>(by_id->(s->>'assignmentId')->>'completedAt')::numeric
     else true end)
 then raise exception 'mechanical_authority_conflict';end if;
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION zukait_mechanical.protect_delivery()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare current_jobs jsonb; next_jobs jsonb; next_counts jsonb; c record; before_job jsonb; after_job jsonb; permit zukait_mechanical.deliveries; field text; correction jsonb; delivered_jobs text[];
cache_new_jobs jsonb; cache_old_jobs jsonb; cache_new_assign jsonb; cache_old_assign jsonb; cache_new_sessions jsonb; cache_old_sessions jsonb;
begin
cache_new_jobs:=new.data->'jobs';
cache_old_jobs:=old.data->'jobs';
cache_new_assign:=new.data->'assign';
cache_old_assign:=old.data->'assign';
cache_new_sessions:=new.data->'sessions';
cache_old_sessions:=old.data->'sessions';
 if new.data is not distinct from old.data or not exists(select 1 from zukait_mechanical.checklists) then return new;end if;
 if jsonb_typeof(cache_new_jobs) is distinct from 'array' then raise exception 'mechanical_delivery_authority_conflict';end if;
 select coalesce(jsonb_object_agg(upper(trim(j->>'no')),j),'{}') into current_jobs from jsonb_array_elements(coalesce(cache_old_jobs,'[]')) j;
 select coalesce(jsonb_object_agg(no,value),'{}'),coalesce(jsonb_object_agg(no,n),'{}') into next_jobs,next_counts
 from (select upper(trim(j->>'no')) no,jsonb_agg(j)->0 value,count(*) n from jsonb_array_elements(cache_new_jobs) j where j->>'no' is not null group by upper(trim(j->>'no'))) x;
 -- No control locks here: legacy saves already hold workshop; reversing the
 -- order would deadlock against a Mechanical control->workshop writer.
 for c in select id,job_card from zukait_mechanical.checklists loop
  before_job:=current_jobs->upper(trim(c.job_card));after_job:=next_jobs->upper(trim(c.job_card));
  -- Preserve unrelated writes if legacy metadata has no current job at all.
  if before_job is null and after_job is null then continue;end if;
  if after_job is null or (next_counts->>upper(trim(c.job_card)))::bigint<>1 then raise exception 'mechanical_delivery_authority_conflict';end if;
  if not coalesce((before_job->>'delivered')::boolean,false) then
   if coalesce((after_job->>'delivered')::boolean,false) or after_job ? 'mechanicalDelivery' or upper(coalesce(after_job->>'status',''))='DELIVERED' then
    select * into permit from zukait_mechanical.deliveries where checklist_id=c.id and source_workshop_revision=old.revision and workshop_revision=new.revision;
    if not found or new.updated_by is distinct from permit.actor_id or (select jsonb_object_agg(k,after_job->k) from jsonb_object_keys(permit.projection) k) is distinct from permit.projection then raise exception 'mechanical_delivery_authority_conflict';end if;
   end if;
  else
   foreach field in array array['delivered','deliveredBy','deliveredByName','status','mechanicalDelivery','qcPassed'] loop
    if after_job->field is distinct from before_job->field then raise exception 'mechanical_delivery_authority_conflict';end if;
   end loop;
   if after_job->'deliveredAt' is distinct from before_job->'deliveredAt' then
    correction:=after_job->'deliveryAudit'->-1;
    if not exists(select 1 from public.staff_credentials where user_id=new.updated_by and role='Manager' and active)
     or correction->>'operation' is distinct from 'DELIVERY_DATE_CORRECTION' or correction->>'by' is distinct from new.updated_by
     or correction->'from' is distinct from before_job->'deliveredAt' or correction->'to' is distinct from after_job->'deliveredAt'
     or coalesce(correction->>'reason','')='' or length(correction->>'reason')>2000
     or coalesce((correction->>'to')::numeric,0)<=0
     or ((after_job->'deliveryAudit') - (jsonb_array_length(after_job->'deliveryAudit')-1)) is distinct from coalesce(before_job->'deliveryAudit','[]'::jsonb)
     or (after_job->'qcWorkflow'->>'revision')::bigint is distinct from coalesce((before_job->'qcWorkflow'->>'revision')::bigint,0)+1
     or after_job->'qcWorkflow'->'history' is distinct from (coalesce(before_job->'qcWorkflow'->'history','[]'::jsonb)||jsonb_build_array(correction))
    then raise exception 'mechanical_delivery_authority_conflict';end if;
   end if;
  end if;
 end loop;
 -- Preserve closed historical corrections, but an older full save cannot
 -- reopen allocations or append running periods to an actual delivered job.
 if cache_new_assign is distinct from cache_old_assign or cache_new_sessions is distinct from cache_old_sessions then
  select array_agg(upper(trim(registered.job_card))) into delivered_jobs from zukait_mechanical.deliveries d join zukait_mechanical.checklists registered on registered.id=d.checklist_id;
  if delivered_jobs is not null then
   if exists(select 1 from jsonb_array_elements(coalesce(cache_new_assign,'[]')) a where upper(trim(a->>'job'))=any(delivered_jobs) and not coalesce((a->>'cancelled')::boolean,false) and a->'completed' is distinct from 'true'::jsonb)
    or exists(select 1 from jsonb_array_elements(coalesce(cache_new_sessions,'[]')) s where upper(trim(s->>'job'))=any(delivered_jobs) and not coalesce((s->>'cancelled')::boolean,false) and not coalesce((s->>'voided')::boolean,false) and not coalesce((s->>'deleted')::boolean,false) and (s->>'end' is null or s->>'end' in ('','0','null')))
   then raise exception 'mechanical_delivery_authority_conflict';end if;
  end if;
 end if;
 return new;
end $function$;
