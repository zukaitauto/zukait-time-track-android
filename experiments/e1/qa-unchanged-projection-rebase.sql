-- QA-only transactional rebase for unrelated snapshot saves.
-- Called AFTER a validated legacy snapshot write, within its transaction.
-- Never reconciles changed timer content or overwrites history.
create or replace function private.qa_e1_rebase_unchanged_projection(p_expected_revision bigint,p_previous_snapshot jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $fn$
declare d jsonb; rev bigint; c jsonb; section text; n bigint;
begin
 select data,revision into strict d,rev from public.workshop_state where id='main' for update;
 if rev is distinct from p_expected_revision then raise exception 'e1_stale_revision' using errcode='55000'; end if;
 c:=private.qa_e1_classify_snapshot(p_previous_snapshot);
 if c->>'classification' is distinct from 'UNRELATED_OR_NO_CHANGE' then raise exception 'e1_rebase_conflict' using errcode='55000'; end if;
 -- Exclusive table locks prevent candidate writes during revision rebasing.
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode;
 if exists(select 1 from private.qa_timer_assignment_records where source_revision>rev) or exists(select 1 from private.qa_timer_session_records where source_revision>rev) or exists(select 1 from private.qa_timer_audit_records where source_revision>rev) then raise exception 'e1_future_revision' using errcode='55000'; end if;
 update private.qa_timer_assignment_records set source_revision=rev where source_revision<>rev;
 update private.qa_timer_session_records set source_revision=rev where source_revision<>rev;
 update private.qa_timer_audit_records set source_revision=rev where source_revision<>rev;
 if private.qa_timer_read_compatible() is distinct from d then raise exception 'e1_rebase_parity_failed' using errcode='55000'; end if;
 return jsonb_build_object('ok',true,'source_revision',rev,'record_content_unchanged',true);
end $fn$;
revoke all on function private.qa_e1_rebase_unchanged_projection(bigint,jsonb) from public,anon,authenticated,service_role;
