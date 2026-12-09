-- QA only. Central trigger stays disabled except during rollback tests.
-- Snapshot UPDATE already holds the authoritative row lock. Existing candidate
-- writers acquire FOR SHARE on that row before changing projection records.
-- NOWAIT table locks fail closed for unexpected direct projection writers.
create or replace function private.qa_e1_central_snapshot_sync()
returns trigger language plpgsql security definer set search_path=pg_catalog set lock_timeout='2s' as $fn$
declare section text; tbl text; idcol text; seq text; prior jsonb; target jsonb; projected jsonb; mx bigint; lastpos bigint;
begin
 if old.id is distinct from 'main' then return new; end if;
 if new.id is distinct from old.id or new.revision is null or new.revision<old.revision then raise exception 'e1_invalid_snapshot_revision'; end if;
 if new.data is distinct from old.data and new.revision<=old.revision then raise exception 'e1_snapshot_revision_not_advanced'; end if;
 if new.data is not distinct from old.data and new.revision=old.revision then return new; end if;
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode nowait;
 foreach section in array array['assign','sessions','employeeTimeActionAudit'] loop
  tbl:=case section when 'assign' then 'qa_timer_assignment_records' when 'sessions' then 'qa_timer_session_records' else 'qa_timer_audit_records' end;
  idcol:=case when section='employeeTimeActionAudit' then 'request_id' else 'id' end;
  seq:=case section when 'assign' then 'qa_timer_candidate_assignment_pos' when 'sessions' then 'qa_timer_candidate_session_pos' else 'qa_timer_candidate_audit_pos' end;
  prior:=old.data->section; target:=new.data->section;
  if jsonb_typeof(prior) is distinct from 'array' or jsonb_typeof(target) is distinct from 'array' then raise exception 'e1_missing_timer_section: %',section using errcode='22023'; end if;
  execute format('select coalesce(jsonb_agg(record order by record_position,%I),''[]''::jsonb) from private.%I',idcol,tbl) into projected;
  if projected is distinct from prior then raise exception 'e1_reconciliation_conflict: %',section using errcode='55000'; end if;
  if prior is distinct from target then
   if jsonb_array_length(target)<jsonb_array_length(prior) then raise exception 'e1_record_removal_blocked: %',section using errcode='55000'; end if;
   if exists(select 1 from jsonb_array_elements(target) x where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'id','')='') or exists(select 1 from jsonb_array_elements(target) x group by x->>'id' having count(*)>1) then raise exception 'e1_invalid_record_identity: %',section using errcode='22023'; end if;
   if exists(select 1 from jsonb_array_elements(prior) with ordinality a(x,n) join jsonb_array_elements(target) with ordinality b(y,m) on n=m where x->>'id' is distinct from y->>'id' or (section='employeeTimeActionAudit' and x is distinct from y)) then raise exception 'e1_record_order_or_audit_conflict: %',section using errcode='55000'; end if;
   -- One set-based update instead of a per-record SELECT and UPDATE loop.
   execute format('update private.%I t set record=v.x,record_revision=t.record_revision+1,source_revision=$2 from jsonb_array_elements($1) v(x) where t.%I=v.x->>''id'' and t.record is distinct from v.x',tbl,idcol) using target,new.revision;
   if jsonb_array_length(target)>jsonb_array_length(prior) then
    execute format('select coalesce(max(record_position),0) from private.%I',tbl) into mx;
    execute format('select last_value from private.%I',seq) into lastpos;
    if mx>=lastpos then perform setval(format('private.%I',seq)::regclass,mx,true); end if;
    execute format('insert into private.%I(%I,source_revision,record,record_position) select x->>''id'',$2,x,nextval($3::regclass) from jsonb_array_elements($1) with ordinality v(x,n) where n>$4 order by n',tbl,idcol) using target,new.revision,format('private.%I',seq),jsonb_array_length(prior);
   end if;
  end if;
  -- Still required by legacy readers. Does not increment individual record revisions.
  execute format('update private.%I set source_revision=$1 where source_revision is distinct from $1',tbl) using new.revision;
  execute format('select coalesce(jsonb_agg(record order by record_position,%I),''[]''::jsonb) from private.%I',idcol,tbl) into projected;
  if projected is distinct from target then raise exception 'e1_reconciliation_parity_failed: %',section using errcode='55000'; end if;
 end loop;
 return new;
end $fn$;
revoke all on function private.qa_e1_central_snapshot_sync() from public,anon,authenticated,service_role;
