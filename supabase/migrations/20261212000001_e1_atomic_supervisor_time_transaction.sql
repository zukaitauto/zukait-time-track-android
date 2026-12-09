-- Isolated QA allocation candidate. Not a production migration.
-- Owner-only rollback fixtures may reference existing eligible QA Job Cards.
-- Never create a synthetic Job Card by bypassing the identity guard.
begin;
-- Owner-only QA migration: sequence setup must run with candidate writers quiesced.
set local lock_timeout='3s';
lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode;
create sequence if not exists private.qa_timer_candidate_assignment_pos as bigint;
do $positions$
declare a bigint; s bigint; t bigint;
begin
 select greatest(coalesce(max(record_position),0),(select last_value from private.qa_timer_candidate_assignment_pos))+1 into a from private.qa_timer_assignment_records;
 select greatest(coalesce(max(record_position),0),(select last_value from private.qa_timer_candidate_session_pos))+1 into s from private.qa_timer_session_records;
 select greatest(coalesce(max(record_position),0),(select last_value from private.qa_timer_candidate_audit_pos))+1 into t from private.qa_timer_audit_records;
 execute format('alter sequence private.qa_timer_candidate_assignment_pos restart with %s',a);
 execute format('alter sequence private.qa_timer_candidate_session_pos restart with %s',s);
 execute format('alter sequence private.qa_timer_candidate_audit_pos restart with %s',t);
end $positions$;
revoke all on sequence private.qa_timer_candidate_assignment_pos from public,anon,authenticated,service_role;
create or replace function private.qa_e1_allocate_candidate(
 p_actor_id text,p_operation text,p_request_id uuid,p_payload jsonb,p_changed_by text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog as $fn$
declare
 emp text; job text; mins integer; req text; aid text; rev bigint;
 prior jsonb; a jsonb; audit jsonb; pos bigint; now_ms bigint;
begin
 if p_operation is distinct from 'ALLOCATE_NEW' or p_actor_id is null or p_actor_id is distinct from p_changed_by or p_request_id is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'invalid_input'; end if;
 emp:=p_payload->>'targetEmployeeId'; job:=p_payload->>'jobCard';
 if emp is null or emp not like 'qa66-emp-%' or job is null or job='ID001' then raise exception 'qa66_fixture_only'; end if;
 if coalesce(p_payload->>'minutes','') !~ '^[0-9]{1,5}$' then raise exception 'invalid_minutes'; end if;
 mins:=(p_payload->>'minutes')::integer;
 if mins not between 1 and 60000 then raise exception 'invalid_minutes'; end if;
 req:='qa66-request-'||p_request_id::text; aid:='qa66-assignment-'||p_request_id::text;
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||emp,0));
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||req,0));
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and role='Supervisor' and active is true) then raise exception 'supervisor_required'; end if;
 select record into prior from private.qa_timer_audit_records where request_id=req;
 if found then
  if prior->>'actorId' is distinct from p_actor_id or prior->>'type' is distinct from 'ALLOCATE_NEW' or prior->'payload' is distinct from p_payload then raise exception 'request_conflict'; end if;
  return prior||jsonb_build_object('duplicate',true);
 end if;
 if not exists(select 1 from public.staff_credentials where user_id=emp and role='Employee' and active is true) then raise exception 'invalid_target_employee'; end if;
 select revision into strict rev from public.workshop_state where id='main' for share;
 if not exists(select 1 from public.workshop_state w cross join lateral jsonb_array_elements(w.data->'jobs') j where w.id='main' and j->>'no'=job and j->>'delivered' is distinct from 'true' and j->>'archived' is distinct from 'true' and j->>'deleted' is distinct from 'true' and j->>'cancelled' is distinct from 'true') then raise exception 'job_inactive_or_missing'; end if;
 if exists(select 1 from private.qa_timer_assignment_records where source_revision<>rev) or exists(select 1 from private.qa_timer_session_records where source_revision<>rev) or exists(select 1 from private.qa_timer_audit_records where source_revision<>rev) then raise exception 'stale_snapshot'; end if;
 if exists(select 1 from private.qa_timer_assignment_records where record->>'emp'=emp and id not like 'qa66-assignment-%') or exists(select 1 from private.qa_timer_session_records where record->>'emp'=emp and id not like 'qa66-session-%') then raise exception 'qa66_fixture_only'; end if;
 if exists(select 1 from private.qa_timer_assignment_records where record->>'emp'=emp and record->>'job'=job and record->>'completed' is distinct from 'true' and record->>'cancelled' is distinct from 'true') then raise exception 'duplicate_assignment'; end if;
 -- Sequence-backed positions permit independent employee allocations.
 -- Reconciliation must align all three sequences before enabling candidate writes.
 pos:=nextval('private.qa_timer_candidate_assignment_pos'::regclass);
 now_ms:=floor(extract(epoch from clock_timestamp())*1000);
 a:=jsonb_build_object('id',aid,'emp',emp,'job',job,'suggested',mins,'completed',false,'cancelled',false,'rework',false,'assignedBy',p_actor_id,'assignedAt',now_ms);
 audit:=jsonb_build_object('id',req,'type','ALLOCATE_NEW','actorId',p_actor_id,'actorRole','Supervisor','emp',emp,'job',job,'assignmentId',aid,'payload',p_payload,'before',null,'after',a,'serverAt',now_ms,'confirmed',true,'ok',true,'duplicate',false);
 insert into private.qa_timer_assignment_records(id,source_revision,record,record_position) values(aid,rev,a,pos);
 insert into private.qa_timer_audit_records(request_id,source_revision,record,record_position) values(req,rev,audit,nextval('private.qa_timer_candidate_audit_pos'::regclass));
 return audit;
end $fn$;
revoke all on function private.qa_e1_allocate_candidate(text,text,uuid,jsonb,text) from public,anon,authenticated,service_role;
commit;
