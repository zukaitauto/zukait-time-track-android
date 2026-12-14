-- Production-derived candidate; baseline md5 848a89eaff3a35dfce840cc2d8c75aea.
-- Preserve all existing estimate projection and identity checks.
CREATE OR REPLACE FUNCTION public.zukait_reception_vehicle_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare job_masters jsonb:='{}'::jsonb; r public.workshop_receptions; master jsonb; quotes jsonb;
 jobs jsonb; prior_jobs jsonb; linked_job_count bigint;
 estimate_counts jsonb; job_counts jsonb; prior_job_ids jsonb; has_estimates boolean;
 linked_estimate_ids text[]; stale_estimate_ids text[]; jobs_changed boolean:=false; quotes_changed boolean:=false;
begin
 if new.id<>'main' then return new; end if;
 jobs:=coalesce(new.data->'jobs','[]');
 quotes:=coalesce(new.data->'estimates','[]');
 if tg_op='UPDATE' then prior_jobs:=coalesce(old.data->'jobs','[]');else prior_jobs:='[]';end if;
 has_estimates:=new.data ? 'estimates';
 select coalesce(jsonb_object_agg(no,n),'{}') into job_counts from (select j->>'no' no,count(*) n from jsonb_array_elements(jobs) j where j->>'no' is not null group by 1) q;
 select coalesce(jsonb_object_agg(j->>'no',true),'{}') into prior_job_ids from jsonb_array_elements(prior_jobs) j where j->>'no' is not null;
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
  if has_estimates and tg_op='UPDATE' and prior_job_ids ? r.job_card then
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
