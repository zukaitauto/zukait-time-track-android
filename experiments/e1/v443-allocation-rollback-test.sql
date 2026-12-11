-- E1 V443 integration staging bundle. Owner-only QA; never auto-install.
-- Requires existing QA projection schema, sequences and compatible reader.
-- No operational writer or reader cutover is authorized by this bundle.
BEGIN;
-- Owner-only QA candidate; no production migration or API activation.
create or replace function private.qa_e1_allocate_operational_candidate(
 p_actor_id text,p_operation text,p_request_id text,p_payload jsonb,p_changed_by text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog as $fn$
declare
 emp text; job text; mins integer; req text; aid text; rev bigint;
 prior jsonb; a jsonb; audit jsonb; pos bigint; now_ms bigint;
begin
 if p_operation is distinct from 'ALLOCATE_NEW' or p_actor_id is null or p_actor_id is distinct from p_changed_by or coalesce(p_request_id,'') !~ '^tm-[a-zA-Z0-9-]{16,100}$' or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'invalid_input'; end if;
 emp:=p_payload->>'targetEmployeeId'; job:=p_payload->>'jobCard';
 if emp is null or job is null or upper(job)='ID001' then raise exception 'qa66_fixture_only'; end if;
 if coalesce(p_payload->>'minutes','') !~ '^[0-9]{1,5}$' then raise exception 'invalid_minutes'; end if;
 mins:=(p_payload->>'minutes')::integer;
 if mins not between 1 and 60000 then raise exception 'invalid_minutes'; end if;
 req:=p_request_id; aid:=req||'-assignment';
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
 if not exists(select 1 from public.workshop_state w cross join lateral jsonb_array_elements(w.data->'users') u where w.id='main' and u->>'id'=emp and u->>'role'='Employee' and u->>'active' is distinct from 'false') then raise exception 'invalid_target_employee'; end if;
 if exists(select 1 from private.qa_timer_assignment_records where record->>'emp'=emp and record->>'job'=job) then raise exception 'duplicate_assignment'; end if;
 -- Sequence-backed positions permit independent employee allocations.
 -- Reconciliation must align all three sequences before enabling candidate writes.
 pos:=nextval('private.qa_timer_candidate_assignment_pos'::regclass);
 now_ms:=floor(extract(epoch from clock_timestamp())*1000);
 a:=jsonb_build_object('id',aid,'emp',emp,'job',job,'suggested',mins,'completed',false,'cancelled',false,'rework',false,'assignedBy',p_actor_id,'assignedAt',now_ms,'timeManagementRevision',1);
 audit:=jsonb_build_object('command',jsonb_build_object('operation','ALLOCATE_NEW','jobCard',job,'targetEmployeeId',emp,'minutes',mins),'by',p_actor_id,'at',now_ms,'source','Time Management','changedMinutes',mins,'minutes',0,'id',req,'type','ALLOCATE_NEW','actorId',p_actor_id,'actorRole','Supervisor','emp',emp,'job',job,'assignmentId',aid,'payload',p_payload,'before',null,'after',a,'serverAt',now_ms,'confirmed',true,'ok',true,'duplicate',false);
 insert into private.qa_timer_assignment_records(id,source_revision,record,record_position) values(aid,rev,a,pos);
 insert into private.qa_timer_audit_records(request_id,source_revision,record,record_position) values(req,rev,audit,nextval('private.qa_timer_candidate_audit_pos'::regclass));
 return audit;
end $fn$;
revoke all on function private.qa_e1_allocate_operational_candidate(text,text,text,jsonb,text) from public,anon,authenticated,service_role;


-- QA-only authority cutover gate. Install only in the isolated QA project.
-- Never switch operational readers to candidate records until all writers are migrated.
create or replace function private.qa_e1_assert_snapshot_parity()
returns bigint language plpgsql security invoker set search_path=pg_catalog as $fn$
declare baseline jsonb; rev bigint; projected jsonb;
begin
 select data,revision into strict baseline,rev from public.workshop_state where id='main' for share;
 -- Freeze candidate writers while checking all three projections.
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share mode;
 projected:=private.qa_timer_read_compatible();
 if projected is distinct from baseline then
   raise exception 'e1_authority_diverged' using errcode='55000';
 end if;
 return rev;
end $fn$;
revoke all on function private.qa_e1_assert_snapshot_parity() from public,anon,authenticated,service_role;


-- QA-only, owner-invoked candidate guard; not a trigger or operational cutover.
-- Must be used under the same transaction as the legacy write when integrated.

CREATE OR REPLACE FUNCTION private.qa_e1_assert_legacy_snapshot_safe(p_expected_revision bigint,p_candidate jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE baseline jsonb; projected jsonb; rev bigint; section text;
BEGIN
 IF jsonb_typeof(p_candidate) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'e1_invalid_snapshot' USING ERRCODE='22023'; END IF;
 SELECT data,revision INTO STRICT baseline,rev FROM public.workshop_state WHERE id='main' FOR SHARE;
 IF p_expected_revision IS DISTINCT FROM rev THEN RAISE EXCEPTION 'e1_stale_revision' USING ERRCODE='55000'; END IF;
 -- Freeze candidate writes until the calling transaction finishes.
 LOCK TABLE private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records IN SHARE MODE;
 projected:=private.qa_timer_read_compatible();
 FOREACH section IN ARRAY ARRAY['assign','sessions','employeeTimeActionAudit'] LOOP
  IF p_candidate->section IS DISTINCT FROM projected->section THEN
   RAISE EXCEPTION 'e1_legacy_overwrite_blocked: %',section USING ERRCODE='55000';
  END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION private.qa_e1_assert_legacy_snapshot_safe(bigint,jsonb) FROM public,anon,authenticated,service_role;

DO $test$ DECLARE d jsonb; rev bigint; emp text; actor text; job text; payload jsonb; receipt jsonb; replay jsonb; req text:='tm-e1-v443-test-00000001'; BEGIN
select data,revision into strict d,rev from public.workshop_state where id='main' for update;
lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode;
delete from private.qa_timer_assignment_records; delete from private.qa_timer_session_records; delete from private.qa_timer_audit_records;
insert into private.qa_timer_assignment_records(id,source_revision,record,record_position) select x->>'id',rev,x,n from jsonb_array_elements(d->'assign') with ordinality v(x,n);
insert into private.qa_timer_session_records(id,source_revision,record,record_position) select x->>'id',rev,x,n from jsonb_array_elements(d->'sessions') with ordinality v(x,n);
insert into private.qa_timer_audit_records(request_id,source_revision,record,record_position) select x->>'id',rev,x,n from jsonb_array_elements(d->'employeeTimeActionAudit') with ordinality v(x,n);
update private.qa_e1_projection_metadata set snapshot_revision=rev where singleton;
perform private.qa_e1_assert_snapshot_parity();
select user_id into actor from public.staff_credentials where role='Supervisor' and active limit 1;
select u->>'id',j->>'no' into emp,job from jsonb_array_elements(d->'users') u cross join jsonb_array_elements(d->'jobs') j join public.staff_credentials c on c.role='Employee' and c.active where c.user_id=u->>'id' and u->>'role'='Employee' and u->>'active' is distinct from 'false' and j->>'no'<>'ID001' and j->>'delivered' is distinct from 'true' and j->>'archived' is distinct from 'true' and j->>'deleted' is distinct from 'true' and j->>'cancelled' is distinct from 'true' and not exists(select 1 from private.qa_timer_assignment_records a where a.record->>'emp'=u->>'id' and a.record->>'job'=j->>'no') limit 1;
if emp is null or actor is null then raise exception 'no eligible fixture'; end if;
execute format('alter sequence private.qa_timer_candidate_assignment_pos restart with %s',(select coalesce(max(record_position),0)+1 from private.qa_timer_assignment_records));
execute format('alter sequence private.qa_timer_candidate_audit_pos restart with %s',(select coalesce(max(record_position),0)+1 from private.qa_timer_audit_records));
payload:=jsonb_build_object('targetEmployeeId',emp,'jobCard',job,'minutes',30);
receipt:=private.qa_e1_allocate_operational_candidate(actor,'ALLOCATE_NEW',req,payload,actor);
replay:=private.qa_e1_allocate_operational_candidate(actor,'ALLOCATE_NEW',req,payload,actor);
if receipt->>'ok' is distinct from 'true' or replay->>'duplicate' is distinct from 'true' then raise exception 'receipt failure'; end if;
if (select count(*) from private.qa_timer_assignment_records where id=req||'-assignment')<>1 or (select count(*) from private.qa_timer_audit_records where request_id=req)<>1 then raise exception 'duplicate rows'; end if;
begin perform private.qa_e1_assert_legacy_snapshot_safe(rev,d); raise exception 'guard failed'; exception when sqlstate '55000' then if sqlerrm not like 'e1_legacy_overwrite_blocked:%' then raise; end if; end;
end $test$;
select 'PASS: exact snapshot parity, allocation, replay, single audit and overwrite rejection' as result; rollback;