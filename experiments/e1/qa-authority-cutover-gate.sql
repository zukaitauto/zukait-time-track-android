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
