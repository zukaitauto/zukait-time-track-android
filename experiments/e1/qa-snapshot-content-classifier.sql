-- QA only: compare timer content, independently of unrelated snapshot revisions.
-- No authority switch, trigger, or operational writer changes.
create or replace function private.qa_e1_classify_snapshot(p_candidate jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $fn$
declare d jsonb; rev bigint; projected jsonb; section text; changed text[]:='{}'; diverged text[]:='{}';
begin
 if jsonb_typeof(p_candidate) is distinct from 'object' then raise exception 'e1_invalid_snapshot' using errcode='22023'; end if;
 select data,revision into strict d,rev from public.workshop_state where id='main' for share;
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share mode;
 projected:=jsonb_build_object(
 'assign',(select coalesce(jsonb_agg(record order by record_position,id),'[]'::jsonb) from private.qa_timer_assignment_records),
 'sessions',(select coalesce(jsonb_agg(record order by record_position,id),'[]'::jsonb) from private.qa_timer_session_records),
 'employeeTimeActionAudit',(select coalesce(jsonb_agg(record order by record_position,request_id),'[]'::jsonb) from private.qa_timer_audit_records));
 foreach section in array array['assign','sessions','employeeTimeActionAudit'] loop
  if jsonb_typeof(p_candidate->section) is distinct from 'array' then raise exception 'e1_missing_timer_section: %',section using errcode='22023'; end if;
  if p_candidate->section is distinct from d->section then changed:=array_append(changed,section); end if;
  if projected->section is distinct from d->section then diverged:=array_append(diverged,section); end if;
 end loop;
 return jsonb_build_object('snapshot_revision',rev,'legacy_changed_sections',to_jsonb(changed),'projection_diverged_sections',to_jsonb(diverged),'classification',case when cardinality(diverged)>0 then 'AUTHORITY_CONFLICT' when cardinality(changed)>0 then 'LEGACY_TIMER_CHANGE' else 'UNRELATED_OR_NO_CHANGE' end);
end $fn$;
revoke all on function private.qa_e1_classify_snapshot(jsonb) from public,anon,authenticated,service_role;
