-- Isolated QA candidate. Applies a validated legacy projection delta only.
-- Caller must keep the authoritative snapshot update in the same transaction.
-- Until integrated, use exclusively inside rollback tests.
create or replace function private.qa_e1_apply_legacy_reconciliation(p_expected_revision bigint,p_candidate jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $fn$
declare plan jsonb; section text; tbl text; idcol text; item jsonb; ordinal bigint; old_record jsonb; old_pos bigint; maxpos bigint; rev bigint; d jsonb;
begin
 select data,revision into strict d,rev from public.workshop_state where id='main' for update;
 if rev is distinct from p_expected_revision then raise exception 'e1_stale_revision' using errcode='55000'; end if;
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode;
 plan:=private.qa_e1_plan_legacy_reconciliation(rev,p_candidate);
 foreach section in array array['assign','sessions','employeeTimeActionAudit'] loop
  tbl:=case section when 'assign' then 'qa_timer_assignment_records' when 'sessions' then 'qa_timer_session_records' else 'qa_timer_audit_records' end;
  idcol:=case section when 'employeeTimeActionAudit' then 'request_id' else 'id' end;
  -- Retain existing ordering; refuse reorder or insertion between existing rows.
  if (select jsonb_agg(x->>'id' order by n) from jsonb_array_elements(p_candidate->section) with ordinality v(x,n) where exists(select 1 from jsonb_array_elements(d->section) o where o->>'id'=x->>'id')) is distinct from (select jsonb_agg(x->>'id' order by n) from jsonb_array_elements(d->section) with ordinality v(x,n)) then raise exception 'e1_record_reorder_blocked: %',section using errcode='55000'; end if;
  if exists(select 1 from jsonb_array_elements(p_candidate->section) with ordinality v(x,n) where n<=jsonb_array_length(d->section) and x->>'id' is distinct from d->section->(n::integer-1)->>'id') then raise exception 'e1_nonappend_insert_blocked: %',section using errcode='55000'; end if;
  execute format('select coalesce(max(record_position),0) from private.%I',tbl) into maxpos;
  for item,ordinal in select x,n from jsonb_array_elements(p_candidate->section) with ordinality v(x,n) loop
   execute format('select record,record_position from private.%I where %I=$1',tbl,idcol) into old_record,old_pos using item->>'id';
   if old_record is null then
    maxpos:=maxpos+1;
    execute format('insert into private.%I(%I,source_revision,record,record_position) values($1,$2,$3,$4)',tbl,idcol) using item->>'id',rev,item,maxpos;
   elsif old_record is distinct from item then
    if section='employeeTimeActionAudit' then raise exception 'e1_audit_rewrite_blocked'; end if;
    execute format('update private.%I set record=$1,record_revision=record_revision+1,source_revision=$2 where %I=$3',tbl,idcol) using item,rev,item->>'id';
   end if;
  end loop;
 end loop;
 if exists(select 1 from private.qa_timer_assignment_records where source_revision<>rev) or exists(select 1 from private.qa_timer_session_records where source_revision<>rev) or exists(select 1 from private.qa_timer_audit_records where source_revision<>rev) then raise exception 'e1_projection_stale'; end if;
 if (private.qa_timer_read_compatible()->'assign') is distinct from p_candidate->'assign' or (private.qa_timer_read_compatible()->'sessions') is distinct from p_candidate->'sessions' or (private.qa_timer_read_compatible()->'employeeTimeActionAudit') is distinct from p_candidate->'employeeTimeActionAudit' then raise exception 'e1_reconciliation_parity_failed'; end if;
 -- No persistent use until sequence alignment and snapshot commit are integrated.
 return plan||jsonb_build_object('projection_applied',true,'snapshot_updated',false);
end $fn$;
revoke all on function private.qa_e1_apply_legacy_reconciliation(bigint,jsonb) from public,anon,authenticated,service_role;
