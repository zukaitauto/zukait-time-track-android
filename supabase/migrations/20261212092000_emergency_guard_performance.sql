-- Preserve the three emergency guard definitions already deployed in production.
-- Requires existing Reception and Mechanical authority schemas.
CREATE OR REPLACE FUNCTION public.zukait_reception_vehicle_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare job_masters jsonb:='{}'::jsonb; r public.workshop_receptions; master jsonb; quotes jsonb;
 jobs jsonb; prior_jobs jsonb; linked_job_count bigint;
 estimate_counts jsonb;
 linked_estimate_ids text[]; stale_estimate_ids text[]; jobs_changed boolean:=false; quotes_changed boolean:=false;
begin
 if new.id<>'main' then return new; end if;
 jobs:=coalesce(new.data->'jobs','[]');
 quotes:=coalesce(new.data->'estimates','[]');
 if tg_op='UPDATE' then prior_jobs:=coalesce(old.data->'jobs','[]');else prior_jobs:='[]';end if;
 for r in select * from public.workshop_receptions where job_card is not null loop
  -- Do not let a stale full-state save unlink or remove a linked job.
  master:=public.zukait_reception_job_identity(r);
  select count(*) into linked_job_count from jsonb_array_elements(jobs) j where j->>'no'=r.job_card;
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
  if new.data ? 'estimates' and tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(prior_jobs) j where j->>'no'=r.job_card) then
   select array_agg(q.estimate_id),array_agg(q.estimate_id) filter (where q.identity_snapshot is distinct from (select public.zukait_reception_identity(r.details,r.insurance_id)))
     into linked_estimate_ids,stale_estimate_ids
   from public.workshop_reception_estimates q where q.rc_no=r.rc_no;
   select coalesce(jsonb_agg(case when e->>'jobCard'=r.job_card or e->>'id'=any(linked_estimate_ids) then
     e||coalesce((select jsonb_object_agg(k,v) from jsonb_each(jsonb_build_object('receptionNo',r.rc_no,'customerName',master->>'customerName','mobile',master->>'mobile',
      'makeModel',master->>'vehicle','year',master->>'year','registration',master->>'reg',
      'vin',master->>'vin','claimNo',master->>'claimNo','insuranceCompany',master->>'insuranceCompany')) kv(k,v)
      where e ? k or e->>'id'=any(stale_estimate_ids)),'{}'::jsonb)
     else e end order by n),'[]') into quotes from jsonb_array_elements(quotes) with ordinality a(e,n);
   quotes_changed:=true;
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

CREATE OR REPLACE FUNCTION public.zukait_reception_cancel_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare jobs jsonb; prior_jobs jsonb; r public.workshop_receptions;c public.workshop_reception_job_cancellations;j jsonb;k text;before_rows jsonb;after_rows jsonb;
begin
 if new.id<>'main' then return new;end if;
 jobs:=coalesce(new.data->'jobs','[]');
 if tg_op='UPDATE' then prior_jobs:=old.data->'jobs'; end if;
 for r in select * from public.workshop_receptions where job_card is not null loop
  select e into j from jsonb_array_elements(jobs) e where e->>'no'=r.job_card;
  select * into c from public.workshop_reception_job_cancellations where rc_no=r.rc_no;
  if c.rc_no is null then
   if lower(coalesce(j->>'cancelled','false')) not in ('false','0','') or upper(trim(coalesce(j->>'status',''))) in ('CANCELLED','CANCELED') or upper(trim(coalesce(j->>'workflowStage','')))='CANCELLED' then raise exception 'reception_cancellation_command_required';end if;
  else
   if lower(coalesce(j->>'delivered','false')) not in ('false','0','') or lower(coalesce(j->>'deleted','false')) not in ('false','0','') or lower(coalesce(j->>'archived','false')) not in ('false','0','') then raise exception 'reception_cancelled_job_delivery_forbidden';end if;
   if tg_op='UPDATE' then
    if exists(select 1 from jsonb_array_elements(prior_jobs) x where x->>'no'=r.job_card and (x->'qcWorkflow' is distinct from j->'qcWorkflow' or x->'completedAt' is distinct from j->'completedAt')) then raise exception 'reception_cancelled_work_history_protected';end if;
    foreach k in array array['assign','sessions'] loop
     select coalesce(jsonb_agg(e order by e->>'id'),'[]') into before_rows from jsonb_array_elements(coalesce(old.data->k,'[]')) e where e->>'job'=r.job_card or (k='sessions' and e->>'preliminaryLinkedJob'=r.job_card);
     select coalesce(jsonb_agg(e order by e->>'id'),'[]') into after_rows from jsonb_array_elements(coalesce(new.data->k,'[]')) e where e->>'job'=r.job_card or (k='sessions' and e->>'preliminaryLinkedJob'=r.job_card);
     if before_rows is distinct from after_rows then raise exception 'reception_cancelled_work_history_protected';end if;
    end loop;
   end if;
   jobs:=(select jsonb_agg(case when e->>'no'=r.job_card then e||jsonb_build_object('status','Cancelled','workflowStage','CANCELLED','cancelled',true,'cancellationDate',c.cancellation_date,'cancelReason',c.reason,'cancelledBy',c.actor_id,'cancelledByName',c.actor_name,'cancelledAt',floor(extract(epoch from c.recorded_at)*1000)) else e end order by n) from jsonb_array_elements(jobs) with ordinality a(e,n));
  end if;
 end loop;
 if new.data->'jobs' is distinct from jobs and new.data ? 'jobs' then new.data:=jsonb_set(new.data,'{jobs}',jobs); end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION zukait_mechanical.protect_assignment_authority()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare registered record; department text; by_id jsonb; old_by_id jsonb; link record; candidate jsonb; previous jsonb; field text; source_ids text[]; repeat_logs jsonb; jobs_cache jsonb; assign_cache jsonb;
begin
 -- Disabling new commands must never disable protection of existing handovers.
 if new.data is not distinct from old.data then return new;end if;
 if not exists(select 1 from zukait_mechanical.checklists) then return new;end if;
 select s.department into department from zukait_mechanical.settings s where singleton;
 jobs_cache:=new.data->'jobs'; assign_cache:=new.data->'assign';
 for registered in select c.job_card from zukait_mechanical.checklists c loop
  perform zukait_mechanical.assert_separate_job(jsonb_build_object('jobs',jobs_cache,'assign',assign_cache),registered.job_card,department);
 end loop;
 if jsonb_typeof(assign_cache) is distinct from 'array' then raise exception 'mechanical_authority_conflict';end if;
 if exists(select 1 from jsonb_array_elements(assign_cache) a group by a->>'id' having count(*)>1) then raise exception 'mechanical_authority_conflict';end if;
 select coalesce(jsonb_object_agg(a->>'id',a) filter(where a->>'id' is not null),'{}') into by_id from jsonb_array_elements(assign_cache) a;
 select coalesce(jsonb_object_agg(a->>'id',a) filter(where a->>'id' is not null),'{}') into old_by_id from jsonb_array_elements(coalesce(old.data->'assign','[]')) a;
 if exists(select 1 from zukait_mechanical.repeat_repairs) then
  if jsonb_typeof(new.data->'reworkLogs') is distinct from 'array' then raise exception 'mechanical_authority_conflict';end if;
  select coalesce(jsonb_object_agg(id,jsonb_build_object('count',n,'log',item)),'{}') into repeat_logs from (select r->>'id' id,count(*) n,jsonb_agg(r)->0 item from jsonb_array_elements(new.data->'reworkLogs') r where r->>'id' is not null group by r->>'id') x;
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
 if exists(select 1 from jsonb_array_elements(coalesce(new.data->'sessions','[]')) s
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
