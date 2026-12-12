CREATE OR REPLACE FUNCTION public.zukait_reception_cancel_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare jobs jsonb; prior_jobs jsonb; r public.workshop_receptions;c public.workshop_reception_job_cancellations;j jsonb;k text;before_rows jsonb;after_rows jsonb;
begin
 if new.id<>'main' then if new.data->'jobs' is distinct from jobs and new.data ? 'jobs' then new.data:=jsonb_set(new.data,'{jobs}',jobs); end if;
 return new;end if;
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
 return new;
end;$function$
;
