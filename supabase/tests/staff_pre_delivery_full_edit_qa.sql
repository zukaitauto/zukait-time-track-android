-- Run with staged STAFF_PRE_DELIVERY_FULL_EDIT.sql in a disposable QA transaction.
-- Existing linked/direct fixtures only; no persistent updates.
do $qa$
declare actor_id text; r text; jc text; j jsonb; snapshot public.workshop_state; after_state jsonb; proposed jsonb; ix int; result jsonb; live jsonb; edit_reason text:='QA staff full edit fixture'; k text; c text; delivered_no text;
begin
 select coalesce(jsonb_agg(to_jsonb(s)),'[]') into live from public.workshop_live_status s;
 for k in select unnest(array['linked','direct']) loop
  select x->>'no',x into jc,j from public.workshop_state s cross join lateral jsonb_array_elements(s.data->'jobs') x
  where s.id='main' and coalesce(x->>'delivered','false')='false' and coalesce(x->>'cancelled','false')='false' and coalesce(x->>'archived','false')='false'
  and nullif(x->>'deliveryDate','') is null and coalesce(x->>'deliveredAt','0') in ('0','') and x->>'no'<>'ID001'
  and upper(coalesce(x->>'jobType','')) in ('CASH','CREDIT','INSURANCE')
  and ((k='linked' and exists(select 1 from public.workshop_receptions rc where rc.job_card=x->>'no' and rc.closed_at is null and rc.outcome is null and rc.released_date is null))
    or (k='direct' and exists(select 1 from public.workshop_direct_job_identity d where d.job_card=x->>'no') and not exists(select 1 from public.workshop_receptions rc where rc.job_card=x->>'no')))
  limit 1;
  if jc is null then raise exception 'QA needs % fixture',k;end if;
  for r in select unnest(array['Supervisor','Receptionist']) loop
   select user_id into actor_id from public.staff_credentials where active and role=r limit 1;
   select * into snapshot from public.workshop_state where id='main';
   select (ord-1)::int,x into ix,j from jsonb_array_elements(snapshot.data->'jobs') with ordinality a(x,ord) where x->>'no'=jc;
   c:='QA Staff Contact '||r;
   proposed:=j||jsonb_build_object('notes','QA staff note '||r,'customer',c,'customerName',c,'editRevision',coalesce((j->>'editRevision')::int,0)+1);
   after_state:=jsonb_set(snapshot.data,array['jobs',ix::text],proposed);
   after_state:=jsonb_set(after_state,'{jobEdits}',coalesce(snapshot.data->'jobEdits','[]')||jsonb_build_array(jsonb_build_object('job',jc,'operation','JOB_CARD_EDIT','before',j,'after',proposed,'reason',edit_reason,'by',actor_id,'at',1)));
   if actor_id is null then raise exception 'QA role missing';end if;
   result:=public.zukait_staff_full_job_edit(snapshot.revision,after_state,actor_id,jc,edit_reason,live);
   if result->>'ok'<>'true' or result->'job'->>'customer' is distinct from c then raise exception 'QA % staff edit unsuccessful: %',k,result->>'code';end if;
   if (select data->'assign' from public.workshop_state where id='main') is distinct from snapshot.data->'assign' or (select data->'sessions' from public.workshop_state where id='main') is distinct from snapshot.data->'sessions' then raise exception 'QA work history changed';end if;
   if k='linked' and not exists(select 1 from public.workshop_receptions rc where rc.job_card=jc and rc.details->>'customer'=c) then raise exception 'linked contact not synchronized';end if;
   if k='direct' and not exists(select 1 from public.workshop_direct_job_identity d where d.job_card=jc and coalesce(d.identity->>'customer',d.identity->>'customerName')=c) then raise exception 'direct contact not synchronized';end if;
  end loop;
 end loop;
 select * into snapshot from public.workshop_state where id='main';
 select x->>'no' into delivered_no from jsonb_array_elements(snapshot.data->'jobs') x where coalesce(x->>'delivered','false')='true' or upper(coalesce(x->>'status',''))='DELIVERED' limit 1;
 if delivered_no is null then raise exception 'QA delivered fixture missing';end if;
 for r in select unnest(array['Supervisor','Receptionist']) loop
  select user_id into actor_id from public.staff_credentials where active and role=r limit 1;
  begin perform public.zukait_staff_full_job_edit(snapshot.revision,snapshot.data,actor_id,delivered_no,edit_reason,live);raise exception 'delivered edit allowed';exception when raise_exception then if sqlerrm<>'job_edit_manager_required' then raise;end if;end;
  begin perform public.zukait_staff_full_job_edit_compact(snapshot.revision,snapshot.data,actor_id,delivered_no,edit_reason,live);raise exception 'compact delivered edit allowed';exception when raise_exception then if sqlerrm<>'job_edit_manager_required' then raise;end if;end;
 end loop;
 if has_function_privilege('anon','public.zukait_staff_full_job_edit(bigint,jsonb,text,text,text,jsonb)','execute') or has_function_privilege('authenticated','public.zukait_staff_full_job_edit_compact(bigint,jsonb,text,text,text,jsonb)','execute') then raise exception 'public exposure';end if;
end $qa$;
