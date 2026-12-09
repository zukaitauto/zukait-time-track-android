-- QA centralized compatibility candidate. Install disabled pending regression.
-- Runs after existing BEFORE guards; existing history and live-status triggers remain.
begin;
create or replace function private.qa_e1_central_snapshot_sync()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
declare seq text; tbl text; mx bigint; lastpos bigint;
begin
 if old.id is distinct from 'main' then return new; end if;
 if new.id is distinct from old.id or new.revision is null or new.revision<old.revision then raise exception 'e1_invalid_snapshot_revision'; end if;
 if new.data is distinct from old.data and new.revision<=old.revision then raise exception 'e1_snapshot_revision_not_advanced'; end if;
 perform private.qa_e1_apply_legacy_reconciliation(old.revision,new.data);
 update private.qa_timer_assignment_records set source_revision=new.revision where source_revision<>new.revision;
 update private.qa_timer_session_records set source_revision=new.revision where source_revision<>new.revision;
 update private.qa_timer_audit_records set source_revision=new.revision where source_revision<>new.revision;
 for seq,tbl in values ('qa_timer_candidate_assignment_pos','qa_timer_assignment_records'),('qa_timer_candidate_session_pos','qa_timer_session_records'),('qa_timer_candidate_audit_pos','qa_timer_audit_records') loop
  execute format('select coalesce(max(record_position),0) from private.%I',tbl) into mx;
  execute format('select last_value from private.%I',seq) into lastpos;
  if mx>=lastpos then perform setval(format('private.%I',seq)::regclass,mx,true); end if;
 end loop;
 return new;
end $fn$;
revoke all on function private.qa_e1_central_snapshot_sync() from public,anon,authenticated,service_role;
create trigger zzz_qa_e1_central_snapshot_sync before update of data,revision on public.workshop_state for each row execute function private.qa_e1_central_snapshot_sync();
alter table public.workshop_state disable trigger zzz_qa_e1_central_snapshot_sync;
commit;