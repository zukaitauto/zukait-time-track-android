-- Owner-only QA candidate for the Bodyshop allocation path.
create or replace function private.qa_e1_allocate_operational_candidate(
 p_actor_id text,p_operation text,p_request_id text,p_payload jsonb,p_changed_by text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog as $fn$
declare
 emp text; job text; job_card text; expected_epoch text; mins integer;
 req text; aid text; rev bigint; snapshot jsonb; job_record jsonb;
 prior jsonb; a jsonb; audit jsonb; pos bigint; now_ms bigint;
begin
 if p_operation is distinct from 'ALLOCATE_NEW' or p_actor_id is null or p_actor_id is distinct from p_changed_by or coalesce(p_request_id,'') !~ '^tm-[a-zA-Z0-9-]{16,100}$' or jsonb_typeof(p_payload) is distinct from 'object' then
  raise exception 'invalid_input';
 end if;

 emp:=nullif(btrim(p_payload->>'targetEmployeeId'),'');
 job_card:=nullif(upper(btrim(p_payload->>'jobCard')),'');
 job:=nullif(btrim(p_payload->>'stableJob'),'');
 expected_epoch:=p_payload->>'jobIdentityEpoch';
 if emp is null or job_card is null or job is null or upper(job)='ID001' or job_card='ID001'
    or coalesce(expected_epoch,'') !~ '^[0-9]{1,19}$' then
  raise exception 'invalid_job_identity';
 end if;
 if coalesce(p_payload->>'minutes','') !~ '^[0-9]{1,5}$' then raise exception 'invalid_minutes'; end if;
 mins:=(p_payload->>'minutes')::integer;
 if mins not between 1 and 60000 then raise exception 'invalid_minutes'; end if;

 req:=p_request_id; aid:=req||'-assignment';
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||emp,0));
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||req,0));
 -- Lock credentials in user ID order so an in-flight role or department change
 -- cannot invalidate an authorization decision before the receipt commits.
 perform 1 from public.staff_credentials where user_id in (p_actor_id,emp) order by user_id for share;
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and role='Supervisor' and active is true) then
  raise exception 'supervisor_required';
 end if;
 if not exists(select 1 from public.staff_credentials where user_id=emp and role='Employee' and active is true) then
  raise exception 'invalid_target_employee';
 end if;
 if exists(
  select 1 from public.staff_credentials
  where user_id in (p_actor_id,emp)
    and lower(btrim(coalesce(department,''))) not in ('workshop','bodyshop','body shop','denter','denting','painter','painting')
 ) then
  raise exception 'department_scope';
 end if;

 select record into prior from private.qa_timer_audit_records where request_id=req;
 if found then
  if prior->>'actorId' is distinct from p_actor_id or prior->>'type' is distinct from 'ALLOCATE_NEW' or prior->'payload' is distinct from p_payload then
   raise exception 'request_conflict';
  end if;
  return prior||jsonb_build_object('duplicate',true);
 end if;

 -- Snapshot records are stored by stable job key. A current number and its
 -- epoch must agree with that key for every new request. Retired aliases
 -- cannot be used to start an allocation.
 select revision,data into strict rev,snapshot from public.workshop_state where id='main' for share;
 if not exists(
  select 1 from private.workshop_job_identity_control c
  join public.workshop_job_numbers n on n.stable_job=job
  where c.singleton and c.enabled and c.epoch::text=expected_epoch
    and upper(btrim(n.current_number))=job_card
 ) then
  raise exception 'job_identity_stale';
 end if;
 select j into job_record from jsonb_array_elements(snapshot->'jobs') j where j->>'no'=job;
 if job_record is null or job_record->>'delivered'='true' or job_record->>'archived'='true'
    or job_record->>'deleted'='true' or job_record->>'cancelled'='true'
    or lower(btrim(job_record->>'status')) in ('closed','delivered','cancelled','canceled','archived','deleted') then
  raise exception 'job_inactive_or_missing';
 end if;
 if lower(btrim(coalesce(job_record->>'department','bodyshop'))) in ('mechanic','mechanical') then
  raise exception 'department_scope';
 end if;
 if not exists(
  select 1 from jsonb_array_elements(snapshot->'users') u
  where u->>'id'=emp and u->>'role'='Employee' and u->>'active' is distinct from 'false'
 ) then
  raise exception 'invalid_target_employee';
 end if;
 -- Finish uses the same job lock when it calculates job completion.
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_job:'||job,0));
 if exists(select 1 from private.qa_timer_assignment_records where source_revision<>rev)
    or exists(select 1 from private.qa_timer_session_records where source_revision<>rev)
    or exists(select 1 from private.qa_timer_audit_records where source_revision<>rev) then
  raise exception 'stale_snapshot';
 end if;
 if exists(select 1 from private.qa_timer_assignment_records where record->>'emp'=emp and record->>'job'=job) then
  raise exception 'duplicate_assignment';
 end if;

 pos:=nextval('private.qa_timer_candidate_assignment_pos'::regclass);
 now_ms:=floor(extract(epoch from clock_timestamp())*1000);
 a:=jsonb_build_object('id',aid,'emp',emp,'job',job,'suggested',mins,'completed',false,'cancelled',false,'rework',false,'assignedBy',p_actor_id,'assignedAt',now_ms,'timeManagementRevision',1);
 audit:=jsonb_build_object(
  'command',jsonb_build_object('operation','ALLOCATE_NEW','jobCard',job,'targetEmployeeId',emp,'minutes',mins),
  'by',p_actor_id,'at',now_ms,'source','Time Management','changedMinutes',mins,'minutes',0,
  'id',req,'type','ALLOCATE_NEW','actorId',p_actor_id,'actorRole','Supervisor','emp',emp,'job',job,
  'assignmentId',aid,'payload',p_payload,'before',null,'after',a,'serverAt',now_ms,'confirmed',true,'ok',true,'duplicate',false
 );
 insert into private.qa_timer_assignment_records(id,source_revision,record,record_position) values(aid,rev,a,pos);
 insert into private.qa_timer_audit_records(request_id,source_revision,record,record_position) values(req,rev,audit,nextval('private.qa_timer_candidate_audit_pos'::regclass));
 return audit;
end $fn$;
revoke all on function private.qa_e1_allocate_operational_candidate(text,text,text,jsonb,text) from public,anon,authenticated,service_role;
