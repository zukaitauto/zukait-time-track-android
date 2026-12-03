begin;
set local lock_timeout='5s';
create schema if not exists private;
grant usage on schema private to service_role;

-- Existing stable_job values and every business/historical reference stay put.
-- current_number is the sole reusable display-number claim. Aliases are history.
create table private.workshop_job_identity_control(
 singleton boolean primary key default true check(singleton),
 epoch bigint not null default 1 check(epoch>0),
 enabled boolean not null default false
);
insert into private.workshop_job_identity_control default values;
alter table private.workshop_job_identity_control enable row level security;
revoke all on private.workshop_job_identity_control from public,anon,authenticated;
grant select,update on private.workshop_job_identity_control to service_role;

create unique index workshop_job_current_number_normalized
 on public.workshop_job_numbers(public.zukait_job_number_key(current_number));

create table private.workshop_job_creation_identity(
 request_id uuid primary key,actor_id text not null,
 command jsonb not null,stable_job text not null unique,
 result jsonb,created_at timestamptz not null default now()
);
alter table private.workshop_job_creation_identity enable row level security;
revoke all on private.workshop_job_creation_identity from public,anon,authenticated;
grant select,insert,update on private.workshop_job_creation_identity to service_role;

create function private.workshop_job_identity_changed() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' and old.current_number is distinct from new.current_number
 or tg_op='INSERT' and exists(select 1 from public.workshop_job_number_aliases
   where number=public.zukait_job_number_key(new.current_number) and stable_job<>new.stable_job) then
  update private.workshop_job_identity_control set epoch=epoch+1 where singleton;
 end if;
 return new;
end$$;
revoke all on function private.workshop_job_identity_changed() from public,anon,authenticated;
grant execute on function private.workshop_job_identity_changed() to service_role;
create trigger job_identity_number_changed after insert or update of current_number
 on public.workshop_job_numbers for each row execute function private.workshop_job_identity_changed();

create or replace view public.workshop_job_number_directory with(security_invoker=true) as
 select a.number,a.stable_job,n.current_number
 from public.workshop_job_number_aliases a join public.workshop_job_numbers n using(stable_job)
 where exists(select 1 from public.workshop_job_number_audit h where h.stable_job=n.stable_job)
 and not (select enabled from private.workshop_job_identity_control where singleton)
 union all
 select n.current_number,n.stable_job,n.current_number
 from public.workshop_job_numbers n
 where (select enabled from private.workshop_job_identity_control where singleton)
 and (n.current_number<>n.stable_job or exists(select 1 from public.workshop_job_number_audit h where h.stable_job=n.stable_job));

-- One aggregate relationship row avoids PostgREST's 1000-row embedded limit.
create function public.workshop_session_job_identity(public.staff_sessions)
returns table(epoch bigint,enabled boolean,directory jsonb)
language sql stable security invoker set search_path=public,pg_temp rows 1 as $$
 select c.epoch,c.enabled,(select coalesce(jsonb_agg(d order by d.stable_job),'[]') from public.workshop_job_number_directory d)
 from private.workshop_job_identity_control c where singleton;
$$;
revoke all on function public.workshop_session_job_identity(public.staff_sessions) from public,anon,authenticated;
grant execute on function public.workshop_session_job_identity(public.staff_sessions) to service_role;

-- Typed dispatcher: same HTTP/database round trip as the original RPC, with
-- numbering-version validation in the SAME transaction as every mutation.
create function public.zukait_job_identity_rpc(p_name text,p_args jsonb,p_epoch bigint,p_write boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare f record; candidates integer:=0; selected oid; args_sql text; arg record;
 result jsonb; control private.workshop_job_identity_control;
begin
 if p_name !~ '^zukait_[a-z0-9_]+$' or p_name='zukait_job_identity_rpc' or jsonb_typeof(p_args) is distinct from 'object' then raise exception 'job_identity_invalid_rpc';end if;
 if p_write then perform pg_advisory_xact_lock(714203,1);end if;
 select * into control from private.workshop_job_identity_control where singleton;
 if control.enabled and p_write and p_epoch is distinct from control.epoch then raise exception 'job_identity_stale';end if;
 for f in select p.* from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname=p_name and p.prokind='f'
 and has_function_privilege(current_user,p.oid,'execute') loop
  if p_args ?& coalesce(f.proargnames[1:(f.pronargs-f.pronargdefaults)],array[]::text[])
  and not exists(select 1 from jsonb_object_keys(p_args) k where not k=any(coalesce(f.proargnames[1:f.pronargs],array[]::text[]))) then
   selected:=f.oid;candidates:=candidates+1;
  end if;
 end loop;
 if candidates<>1 then raise exception 'job_identity_rpc_signature';end if;
 select * into f from pg_proc where oid=selected;
 args_sql:='';
 for arg in select f.proargnames[i] name,f.proargtypes[i-1] typ
  from generate_series(1,f.pronargs) i where p_args ? f.proargnames[i] loop
  if args_sql<>'' then args_sql:=args_sql||',';end if;
  args_sql:=args_sql||format('%I => ',arg.name)||case
   when arg.typ='jsonb'::regtype then format('($1->%L)',arg.name)
   when arg.typ='json'::regtype then format('($1->%L)::json',arg.name)
   when exists(select 1 from pg_type where oid=arg.typ and typelem<>0 and typcategory='A') then
    format('case when $1->%L=''null''::jsonb then null else array(select jsonb_array_elements_text($1->%L))::%s end',arg.name,arg.name,format_type(arg.typ,null))
   else format('($1->>%L)::%s',arg.name,format_type(arg.typ,null)) end;
 end loop;
 if f.proretset then
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]''::jsonb) from public.%I(%s) r',p_name,args_sql) into result using p_args;
 elsif f.prorettype='void'::regtype then
  execute format('select public.%I(%s)',p_name,args_sql) using p_args;result:='null';
 else
  execute format('select to_jsonb(public.%I(%s))',p_name,args_sql) into result using p_args;
 end if;
 return result;
end$$;
revoke all on function public.zukait_job_identity_rpc(text,jsonb,bigint,boolean) from public,anon,authenticated;
grant execute on function public.zukait_job_identity_rpc(text,jsonb,bigint,boolean) to service_role;

-- Keep the legacy implementation available only while the rollout is disabled.
alter function public.zukait_job_number_guard() rename to zukait_job_number_guard_legacy;
-- Existing triggers still point at the old OID; explicitly replace them below.
create function public.zukait_job_number_guard() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
declare stable text;
begin
 if tg_table_name='workshop_state' then
  if tg_op='UPDATE' and new.data->'jobs' is not distinct from old.data->'jobs' then return new;end if;
  if exists(select 1 from jsonb_array_elements(coalesce(new.data->'jobs','[]')) j group by j->>'no' having count(*)>1) then raise exception 'job_number_duplicate';end if;
  for stable in select j->>'no' from jsonb_array_elements(coalesce(new.data->'jobs','[]')) j loop
   if not exists(select 1 from public.workshop_job_numbers where stable_job=stable) then
    if (select enabled from private.workshop_job_identity_control where singleton) then raise exception 'job_identity_allocation_required';end if;
    if exists(select 1 from public.workshop_job_number_aliases where number=public.zukait_job_number_key(stable) and stable_job<>stable) then raise exception 'job_number_duplicate';end if;
    insert into public.workshop_job_numbers values(stable,stable);
    insert into public.workshop_job_number_aliases values(public.zukait_job_number_key(stable),stable);
   end if;
  end loop;
 else
  stable:=new.job_card;
  if not exists(select 1 from public.workshop_job_numbers where stable_job=stable) then
   if (select enabled from private.workshop_job_identity_control where singleton) then raise exception 'job_identity_allocation_required';end if;
   if exists(select 1 from public.workshop_job_number_aliases where number=public.zukait_job_number_key(stable) and stable_job<>stable) then raise exception 'job_number_duplicate';end if;
   insert into public.workshop_job_numbers values(stable,stable);
   insert into public.workshop_job_number_aliases values(public.zukait_job_number_key(stable),stable) on conflict do nothing;
  end if;
 end if;
 return new;
exception when unique_violation then raise exception 'job_number_duplicate';
end$$;
revoke all on function public.zukait_job_number_guard() from public,anon,authenticated;
grant execute on function public.zukait_job_number_guard() to service_role;
drop trigger job_number_namespace_state on public.workshop_state;
drop trigger job_number_namespace_projection on public.workshop_v2_jobcards;
create trigger job_number_namespace_state before insert or update of data on public.workshop_state for each row execute function public.zukait_job_number_guard();
create trigger job_number_namespace_projection before insert or update of job_card on public.workshop_v2_jobcards for each row execute function public.zukait_job_number_guard();

alter function public.zukait_reception_command(text,jsonb) rename to zukait_reception_identity_base_command;
create function public.zukait_reception_command(p_actor_id text,p_command jsonb) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare op text:=p_command->>'operation'; claim text; stable text; request uuid;
 receipt private.workshop_job_creation_identity; v_result jsonb; previous_context text;
begin
 if not (select enabled from private.workshop_job_identity_control where singleton)
 or op is null or op not in ('CREATE_JOB','CREATE_EXTERNAL_JOB','CREATE_DIRECT_JOB','CREATE_CHECKLIST_JOB') then
  return public.zukait_reception_identity_base_command(p_actor_id,p_command);
 end if;
 -- Checklist creation delegates to direct creation with the already allocated
 -- stable key. This private transaction context cannot be supplied in JSON.
 if p_command->>'job_card'=nullif(current_setting('zukait.identity_creation',true),'') then
  return public.zukait_reception_identity_base_command(p_actor_id,p_command);
 end if;
 perform pg_advisory_xact_lock(714203,1);
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active
  and (role in ('Manager','Supervisor','Receptionist') or role='Mechanical Supervisor' and user_id='SUP003'
   and current_setting('zukait.mechanical_intake_actor',true)=p_actor_id)) then raise exception 'reception_job_forbidden';end if;
 if coalesce(p_command->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'reception_request_required';end if;
 request:=(p_command->>'request_id')::uuid;
 select * into receipt from private.workshop_job_creation_identity where request_id=request;
 if found then
  if receipt.actor_id<>p_actor_id or receipt.command<>p_command then raise exception 'reception_request_conflict';end if;
  return receipt.result||jsonb_build_object('duplicate',true,'number_rows',(select coalesce(jsonb_agg(d),'[]') from public.workshop_job_number_directory d),'identity_epoch',(select epoch from private.workshop_job_identity_control where singleton));
 end if;
 -- A pre-upgrade retry must use its original receipt, never allocate again.
 if exists(select 1 from public.workshop_reception_commands where request_id=request) then
  return public.zukait_reception_identity_base_command(p_actor_id,p_command);
 end if;
 claim:=upper(trim(p_command->>'job_card'));
 if claim is null or claim !~ '^[A-Z0-9][A-Z0-9/-]{0,39}$' or claim='ID001' then raise exception 'reception_invalid_job_number';end if;
 if exists(select 1 from public.workshop_job_numbers where public.zukait_job_number_key(current_number)=public.zukait_job_number_key(claim)) then raise exception 'job_number_duplicate';end if;
 stable:='J'||upper(md5(p_actor_id||':'||request::text));
 insert into private.workshop_job_creation_identity(request_id,actor_id,command,stable_job) values(request,p_actor_id,p_command,stable);
 insert into public.workshop_job_numbers(stable_job,current_number) values(stable,claim);
 -- Preserve the first historical alias owner. Reuse claims live in numbers.
 insert into public.workshop_job_number_aliases(number,stable_job) values(public.zukait_job_number_key(claim),stable) on conflict do nothing;
 previous_context:=current_setting('zukait.identity_creation',true);
 perform set_config('zukait.identity_creation',stable,true);
 v_result:=public.zukait_reception_identity_base_command(p_actor_id,jsonb_set(p_command,'{job_card}',to_jsonb(stable)));
 perform set_config('zukait.identity_creation',coalesce(previous_context,''),true);
 if not coalesce((v_result->>'ok')::boolean,false) then raise exception 'job_identity_creation_failed';end if;
 update private.workshop_job_creation_identity c set result=v_result where c.request_id=request;
 return v_result||jsonb_build_object('number_rows',(select coalesce(jsonb_agg(d),'[]') from public.workshop_job_number_directory d),'identity_epoch',(select epoch from private.workshop_job_identity_control where singleton));
exception when unique_violation then raise exception 'job_number_duplicate';
end$$;
revoke all on function public.zukait_reception_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_reception_command(text,jsonb) to service_role;

alter function public.zukait_manager_numbered_job_edit(bigint,jsonb,text,text,text,jsonb,text,text,boolean) rename to zukait_manager_numbered_job_edit_legacy;
create function public.zukait_manager_numbered_job_edit(p_expected_revision bigint,p_data jsonb,p_actor_id text,p_job_card text,p_reason text,p_live jsonb,p_new_number text,p_expected_number text,p_confirmed boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare snapshot public.workshop_state; previous_number text; result jsonb;
begin
 if not (select enabled from private.workshop_job_identity_control where singleton) then
  return public.zukait_manager_numbered_job_edit_legacy(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live,p_new_number,p_expected_number,p_confirmed);
 end if;
 perform pg_advisory_xact_lock(714203,1);
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role='Manager') then raise exception 'job_edit_manager_required';end if;
 if p_confirmed is distinct from true then raise exception 'job_number_confirmation_required';end if;
 if p_new_number is null or p_new_number !~ '^[1-9][0-9]{0,9}$' or p_job_card='ID001' then raise exception 'job_number_invalid';end if;
 perform 1 from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict');end if;
 if not exists(select 1 from jsonb_array_elements(snapshot.data->'jobs') j where j->>'no'=p_job_card) then raise exception 'reception_job_not_found';end if;
 select current_number into previous_number from public.workshop_job_numbers where stable_job=p_job_card;
 if previous_number is distinct from p_expected_number then raise exception 'job_number_conflict';end if;
 if exists(select 1 from public.workshop_job_numbers where public.zukait_job_number_key(current_number)=p_new_number and stable_job<>p_job_card) then raise exception 'job_number_duplicate';end if;
 result:=public.zukait_manager_full_job_edit(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live);
 if not coalesce((result->>'ok')::boolean,false) then return result;end if;
 update public.workshop_job_numbers set current_number=p_new_number where stable_job=p_job_card;
 insert into public.workshop_job_number_aliases(number,stable_job) values(p_new_number,p_job_card) on conflict do nothing;
 if previous_number<>p_new_number then insert into public.workshop_job_number_audit(stable_job,from_number,to_number,actor_id,reason) values(p_job_card,previous_number,p_new_number,p_actor_id,p_reason);end if;
 return result||jsonb_build_object('data',(select data from public.workshop_state where id='main'),'number_rows',(select coalesce(jsonb_agg(d),'[]') from public.workshop_job_number_directory d),'identity_epoch',(select epoch from private.workshop_job_identity_control where singleton));
exception when unique_violation then raise exception 'job_number_duplicate';
end$$;
revoke all on function public.zukait_manager_numbered_job_edit(bigint,jsonb,text,text,text,jsonb,text,text,boolean) from public,anon,authenticated;
grant execute on function public.zukait_manager_numbered_job_edit(bigint,jsonb,text,text,text,jsonb,text,text,boolean) to service_role;

-- Read-only availability; never manufacture a job to test a number.
create function public.zukait_job_number_available(p_number text) returns jsonb
language sql stable security invoker set search_path=public,pg_temp as $$
 select jsonb_build_object('ok',true,'available',not exists(select 1 from public.workshop_job_numbers
 where public.zukait_job_number_key(current_number)=public.zukait_job_number_key(p_number)))
$$;
revoke all on function public.zukait_job_number_available(text) from public,anon,authenticated;
grant execute on function public.zukait_job_number_available(text) to service_role;
notify pgrst,'reload schema';
commit;
