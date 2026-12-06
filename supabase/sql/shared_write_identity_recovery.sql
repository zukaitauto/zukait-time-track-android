-- No new business tables: reuse existing immutable command receipts and number authority.
create or replace function public.zukait_v2_commit_job_identity(p_actor_id text,p_event jsonb)
returns jsonb language plpgsql set search_path=public,pg_temp as $fn$
declare req uuid; claim text; stable text; receipt private.workshop_job_creation_identity;
 command jsonb:=jsonb_build_object('action','v2_commit_event','event',p_event-array['schemaVersion','syncState','serverTime','jobIdentityEpoch']);
 event_rows jsonb; result jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Manager','Supervisor')) then raise exception 'job_create_forbidden';end if;
 if p_event->>'type' is distinct from 'JOB_CREATED' or nullif(p_event->>'eventId','') is null or length(p_event->>'eventId')>200
 or coalesce(nullif(p_event->>'actorId',''),p_actor_id)<>p_actor_id then raise exception 'invalid_event';end if;
 perform pg_advisory_xact_lock(714203,1);
 req:=md5('v2-job:'||p_actor_id||':'||(p_event->>'eventId'))::uuid;
 select * into receipt from private.workshop_job_creation_identity where request_id=req;
 if found then
  if receipt.actor_id<>p_actor_id or receipt.command<>command then raise exception 'event_id_conflict';end if;
  select jsonb_agg(x||'{"inserted":false}'::jsonb) into event_rows from jsonb_array_elements(receipt.result->'events') x;
 else
  -- Legacy events already have their own exact fingerprint. Never allocate again.
  if exists(select 1 from public.workshop_v2_events where event_id=p_event->>'eventId') then
   select jsonb_agg(to_jsonb(r)) into event_rows from public.zukait_v2_commit_event(p_event->>'eventId',p_event->>'entityId',p_actor_id,p_event->>'deviceId','JOB_CREATED',(p_event->>'clientTime')::timestamptz,(p_event->>'serverRevision')::bigint,p_event->'payload') r;
  else
   claim:=upper(trim(p_event->'payload'->>'jobCard'));
   if claim is null or claim !~ '^[A-Z0-9][A-Z0-9/-]{0,39}$' or claim='ID001' or upper(trim(p_event->>'entityId')) is distinct from claim then raise exception 'reception_invalid_job_number';end if;
   if exists(select 1 from public.workshop_job_numbers where public.zukait_job_number_key(current_number)=public.zukait_job_number_key(claim)) then raise exception 'job_number_duplicate';end if;
   stable:='J'||upper(md5('v2-job:'||p_actor_id||':'||(p_event->>'eventId')));
   insert into private.workshop_job_creation_identity(request_id,actor_id,command,stable_job) values(req,p_actor_id,command,stable);
   insert into public.workshop_job_numbers(stable_job,current_number) values(stable,claim);
   insert into public.workshop_job_number_aliases(number,stable_job) values(public.zukait_job_number_key(claim),stable) on conflict do nothing;
   select jsonb_agg(to_jsonb(r)) into event_rows from public.zukait_v2_commit_event(p_event->>'eventId',stable,p_actor_id,p_event->>'deviceId','JOB_CREATED',(p_event->>'clientTime')::timestamptz,(p_event->>'serverRevision')::bigint,jsonb_set(p_event->'payload','{jobCard}',to_jsonb(stable))) r;
   update private.workshop_job_creation_identity set result=jsonb_build_object('events',event_rows) where request_id=req;
  end if;
 end if;
 return jsonb_build_object('events',event_rows,'number_rows',(select coalesce(jsonb_agg(d),'[]') from public.workshop_job_number_directory d),'identity_epoch',(select epoch from private.workshop_job_identity_control where singleton));
end $fn$;
revoke all on function public.zukait_v2_commit_job_identity(text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_v2_commit_job_identity(text,jsonb) to service_role;

-- Read-only outcome recovery. A stale epoch may confirm a proven receipt, never execute a write.
create or replace function public.zukait_confirm_write_receipt(p_actor_id text,p_action text,p_request jsonb)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $fn$
declare actor_role text; id text; receipt private.workshop_job_creation_identity;
 legacy public.workshop_reception_commands; result jsonb; event_row jsonb;
begin
 select role into actor_role from public.staff_credentials where user_id=p_actor_id and active;
 if actor_role is null then return null;end if;
 if p_action='reception' and actor_role in ('Manager','Supervisor','Receptionist') then
  id:=p_request->'command'->>'request_id';
  if coalesce(id,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null;end if;
  if p_request->'command'->>'operation'='ACCESS' and actor_role<>'Manager' then return null;end if;
  select r.* into receipt from private.workshop_job_creation_identity r where r.request_id=id::uuid and r.actor_id=p_actor_id and r.command=p_request->'command' and r.result->>'ok'='true';
  if found then result:=receipt.result;
  else
   select r.* into legacy from public.workshop_reception_commands r where r.request_id=id::uuid and r.actor_id=p_actor_id and r.command=p_request->'command' and r.result->>'ok'='true';
   if found then result:=legacy.result;end if;
  end if;
 elsif p_action='v2_commit_event' and actor_role in ('Manager','Supervisor') and p_request->'event'->>'type'='JOB_CREATED' then
  id:=p_request->'event'->>'eventId';
  select * into receipt from private.workshop_job_creation_identity where request_id=md5('v2-job:'||p_actor_id||':'||id)::uuid and actor_id=p_actor_id and command=jsonb_build_object('action',p_action,'event',(p_request->'event')-array['schemaVersion','syncState','serverTime','jobIdentityEpoch']);
  if found then
   event_row:=receipt.result->'events'->0;
   result:=jsonb_build_object('ok',true,'event_id',event_row->'event_id','server_time',event_row->'server_time','server_revision',event_row->'revision','inserted',false);
  end if;
 end if;
 if result is null then return null;end if;
 return result||jsonb_build_object('ok',true,'duplicate',true,'confirmed_receipt',true);
end $fn$;
revoke all on function public.zukait_confirm_write_receipt(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_confirm_write_receipt(text,text,jsonb) to service_role;

