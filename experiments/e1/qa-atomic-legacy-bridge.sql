-- QA-only owner-invoked atomic bridge. Not a production route.
create or replace function private.qa_e1_commit_legacy_bridge(p_expected_revision bigint,p_candidate jsonb,p_changed_by text,p_live jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $fn$
declare d jsonb; rev bigint; result jsonb; seq text; tbl text; mx bigint; lastpos bigint;
begin
 select data,revision into strict d,rev from public.workshop_state where id='main' for update;
 if rev is distinct from p_expected_revision then raise exception 'e1_stale_revision' using errcode='55000'; end if;
 -- Existing writer normalizes job archive data; validate the normalized candidate.
 p_candidate:=private.normalize_job_edit_archive_candidate(d,p_candidate);
 perform private.qa_e1_apply_legacy_reconciliation(rev,p_candidate);
 result:=public.zukait_commit_workshop_state_v2(rev,p_candidate,p_changed_by,p_live);
 if result->>'ok' is distinct from 'true' then raise exception 'e1_legacy_commit_rejected'; end if;
 perform private.qa_e1_rebase_unchanged_projection((result->>'revision')::bigint,p_candidate);
 perform private.qa_e1_assert_snapshot_parity();
 -- Keep sequence allocation ahead of legacy inserts. Sequence advances are not rolled back.
 for seq,tbl in values ('qa_timer_candidate_assignment_pos','qa_timer_assignment_records'),('qa_timer_candidate_session_pos','qa_timer_session_records'),('qa_timer_candidate_audit_pos','qa_timer_audit_records') loop
  execute format('select coalesce(max(record_position),0) from private.%I',tbl) into mx;
  execute format('select last_value from private.%I',seq) into lastpos;
  if mx>=lastpos then perform setval(format('private.%I',seq)::regclass,mx,true); end if;
 end loop;
 return result||jsonb_build_object('projection_verified',true,'qa_bridge',true);
end $fn$;
revoke all on function private.qa_e1_commit_legacy_bridge(bigint,jsonb,text,jsonb) from public,anon,authenticated,service_role;
