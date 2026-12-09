-- QA preview only. No operational writes or client grants.
begin;
create or replace function public.qa_e1_dashboard_preview(p_actor_id text,p_employee_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and (role in ('Manager','Supervisor') or (role='Employee' and user_id=p_employee_id))) then raise exception 'qa_e1_permission_denied'; end if;
 return private.qa_e1_employee_dashboard(p_employee_id);
end $fn$;
revoke all on function public.qa_e1_dashboard_preview(text,text) from public,anon,authenticated,service_role;
grant execute on function public.qa_e1_dashboard_preview(text,text) to service_role;

create or replace function public.qa_e1_timer_workflow_preview(p_actor_id text,p_job text,p_employee_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare req text:='tm-'||gen_random_uuid()::text; aid text; sid text:='qa-e1-session-'||gen_random_uuid()::text; sid2 text:='qa-e1-session-'||gen_random_uuid()::text; a jsonb; s jsonb; holds jsonb; x jsonb; stages jsonb:='[]';
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role='Supervisor') then raise exception 'qa_e1_permission_denied'; end if;
 if exists(select 1 from private.qa_timer_session_records where record->>'emp'=p_employee_id and record->>'end' is null and record->>'cancelled' is distinct from 'true') then raise exception 'qa_e1_active_timer'; end if;
 begin
  aid:=req||'-assignment';
  perform private.qa_e1_allocate_operational_candidate(p_actor_id,'ALLOCATE_NEW',req,jsonb_build_object('jobCard',p_job,'targetEmployeeId',p_employee_id,'minutes',60),p_actor_id);
  select record into strict a from private.qa_timer_assignment_records where id=aid;
  select coalesce(jsonb_agg(record order by record_position,id),'[]') into holds from private.qa_timer_assignment_records where record->>'emp'=p_employee_id and record->>'job'='ID001' and record->>'cancelled' is distinct from 'true';
  x:=private.qa_e1_employee_dashboard(p_employee_id);
  if not exists(select 1 from jsonb_array_elements(x->'assignments') v where v->>'id'=aid) then raise exception 'qa_e1_missing_allocation'; end if;
  stages:=stages||jsonb_build_array('Allocated');
  perform private.qa_e1_timer_start_candidate(p_employee_id,p_job,aid,sid,'qa-e1-timer-'||gen_random_uuid()::text,a,'[]'::jsonb,holds,0::double precision,'qa-preview');
  if private.qa_e1_employee_dashboard(p_employee_id)->>'status' is distinct from 'Working' then raise exception 'qa_e1_start_mismatch'; end if;
  stages:=stages||jsonb_build_array('Working');
  select record into strict s from private.qa_timer_session_records where id=sid;
  perform private.qa_e1_timer_stop_candidate(p_employee_id,p_job,aid,sid,'qa-e1-timer-'||gen_random_uuid()::text,'PAUSE',s,a,'QA preview',0::double precision,'qa-preview');
  if private.qa_e1_employee_dashboard(p_employee_id)->>'status' is distinct from 'Paused' then raise exception 'qa_e1_pause_mismatch'; end if;
  stages:=stages||jsonb_build_array('Paused');
  perform private.qa_e1_timer_start_candidate(p_employee_id,p_job,aid,sid2,'qa-e1-timer-'||gen_random_uuid()::text,a,'[]'::jsonb,holds,0::double precision,'qa-preview');
  if private.qa_e1_employee_dashboard(p_employee_id)->>'session_id' is distinct from sid2 then raise exception 'qa_e1_resume_mismatch'; end if;
  stages:=stages||jsonb_build_array('Resumed');
  select record into strict s from private.qa_timer_session_records where id=sid2;
  perform private.qa_e1_timer_stop_candidate(p_employee_id,p_job,aid,sid2,'qa-e1-timer-'||gen_random_uuid()::text,'FINISH',s,a,'',0::double precision,'qa-preview');
  x:=private.qa_e1_employee_dashboard(p_employee_id);
  if x->>'status' is distinct from 'Available' or exists(select 1 from jsonb_array_elements(x->'assignments') v where v->>'id'=aid) then raise exception 'qa_e1_finish_mismatch'; end if;
  stages:=stages||jsonb_build_array('Available');
  raise exception using errcode='ZQ002',message='qa_e1_workflow_rollback';
 exception when sqlstate 'ZQ002' then
  if sqlerrm<>'qa_e1_workflow_rollback' or jsonb_array_length(stages)<>5 then raise; end if;
 end;
 return jsonb_build_object('ok',true,'preview_only',true,'persisted',false,'stages',stages);
end $fn$;
revoke all on function public.qa_e1_timer_workflow_preview(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.qa_e1_timer_workflow_preview(text,text,text) to service_role;
commit;