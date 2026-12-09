-- Isolated QA preflight for legacy timer reconciliation.
-- Accepts only append/update changes; audit records are immutable.
-- Does not mutate snapshots or projections; must precede integration.
create or replace function private.qa_e1_plan_legacy_reconciliation(p_expected_revision bigint,p_candidate jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $fn$
declare d jsonb; rev bigint; c jsonb; section text; old_items jsonb; new_items jsonb; result jsonb:='{}'; adds bigint; edits bigint;
begin
 select data,revision into strict d,rev from public.workshop_state where id='main' for share;
 if rev is distinct from p_expected_revision then raise exception 'e1_stale_revision' using errcode='55000'; end if;
 c:=private.qa_e1_classify_snapshot(p_candidate);
 if c->>'classification'='AUTHORITY_CONFLICT' then raise exception 'e1_reconciliation_conflict' using errcode='55000'; end if;
 foreach section in array array['assign','sessions','employeeTimeActionAudit'] loop
  old_items:=d->section; new_items:=p_candidate->section;
  if exists(select 1 from jsonb_array_elements(new_items) x where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'id','')='') then raise exception 'e1_invalid_record_identity: %',section using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(new_items) x group by x->>'id' having count(*)>1) then raise exception 'e1_duplicate_record_identity: %',section using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(old_items) x where not exists(select 1 from jsonb_array_elements(new_items) y where y->>'id'=x->>'id')) then raise exception 'e1_record_removal_blocked: %',section using errcode='55000'; end if;
  select count(*) into adds from jsonb_array_elements(new_items) y where not exists(select 1 from jsonb_array_elements(old_items) x where x->>'id'=y->>'id');
  select count(*) into edits from jsonb_array_elements(old_items) x join jsonb_array_elements(new_items) y on x->>'id'=y->>'id' where x is distinct from y;
  if section='employeeTimeActionAudit' and edits>0 then raise exception 'e1_audit_rewrite_blocked' using errcode='55000'; end if;
  result:=result||jsonb_build_object(section,jsonb_build_object('insert',adds,'update',edits));
 end loop;
 return jsonb_build_object('ok',true,'snapshot_revision',rev,'changes',result,'preview_only',true);
end $fn$;
revoke all on function private.qa_e1_plan_legacy_reconciliation(bigint,jsonb) from public,anon,authenticated,service_role;
