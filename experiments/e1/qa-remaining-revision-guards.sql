-- QA only: migrate remaining legacy guards; retain existing access restrictions.
begin;
CREATE OR REPLACE FUNCTION private.qa_e1_allocate_candidate(p_actor_id text, p_operation text, p_request_id uuid, p_payload jsonb, p_changed_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
 PERFORM private.qa_e1_assert_projection_revision(rev);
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
end $function$;
CREATE OR REPLACE FUNCTION private.qa_e1_apply_legacy_reconciliation(p_expected_revision bigint, p_candidate jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
 PERFORM private.qa_e1_assert_projection_revision(rev);
 if (private.qa_timer_read_compatible()->'assign') is distinct from p_candidate->'assign' or (private.qa_timer_read_compatible()->'sessions') is distinct from p_candidate->'sessions' or (private.qa_timer_read_compatible()->'employeeTimeActionAudit') is distinct from p_candidate->'employeeTimeActionAudit' then raise exception 'e1_reconciliation_parity_failed'; end if;
 -- No persistent use until sequence alignment and snapshot commit are integrated.
 return plan||jsonb_build_object('projection_applied',true,'snapshot_updated',false);
end $function$;
CREATE OR REPLACE FUNCTION private.qa_e1_rebase_unchanged_projection(p_expected_revision bigint, p_previous_snapshot jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare d jsonb; rev bigint; c jsonb; section text; n bigint;
begin
 select data,revision into strict d,rev from public.workshop_state where id='main' for update;
 if rev is distinct from p_expected_revision then raise exception 'e1_stale_revision' using errcode='55000'; end if;
 c:=private.qa_e1_classify_snapshot(p_previous_snapshot);
 if c->>'classification' is distinct from 'UNRELATED_OR_NO_CHANGE' then raise exception 'e1_rebase_conflict' using errcode='55000'; end if;
 -- Exclusive table locks prevent candidate writes during revision rebasing.
 lock table private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records in share row exclusive mode;
 if exists(select 1 from private.qa_timer_assignment_records where source_revision>rev) or exists(select 1 from private.qa_timer_session_records where source_revision>rev) or exists(select 1 from private.qa_timer_audit_records where source_revision>rev) then raise exception 'e1_future_revision' using errcode='55000'; end if;
 update private.qa_e1_projection_metadata set snapshot_revision=rev where singleton;
 if private.qa_timer_read_compatible() is distinct from d then raise exception 'e1_rebase_parity_failed' using errcode='55000'; end if;
 return jsonb_build_object('ok',true,'source_revision',rev,'record_content_unchanged',true);
end $function$;
CREATE OR REPLACE FUNCTION private.qa_timer_atomic_start(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; s jsonb; audit jsonb; now_ms bigint;
BEGIN
 PERFORM private.qa_e1_assert_projection_revision((SELECT revision FROM public.workshop_state WHERE id='main' FOR SHARE));
IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') OR p_revision IS NULL THEN RAISE EXCEPTION 'invalid_input'; END IF;
PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
SELECT record INTO audit FROM private.qa_timer_audit_records WHERE request_id=p_request;
IF FOUND THEN
IF audit->>'emp' IS DISTINCT FROM p_emp OR audit->>'job' IS DISTINCT FROM p_job OR audit->>'assignmentId' IS DISTINCT FROM p_assignment OR audit->>'sessionId' IS DISTINCT FROM p_session OR audit->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
RETURN audit;
END IF;
SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'completed'='true' OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_open'; END IF;
IF a.record_revision<>p_revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
IF p_job='ID001' OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'active_or_id001_unsupported'; END IF;
LOCK TABLE private.qa_timer_session_records,private.qa_timer_audit_records IN SHARE ROW EXCLUSIVE MODE;
now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
s:=jsonb_build_object('id',p_session,'assignmentId',p_assignment,'job',p_job,'emp',p_emp,'start',now_ms,'end',NULL,'paused',false,'finished',false,'rework',coalesce(a.record->>'rework'='true',false),'v79Integrity',true,'serverAuthoritative',true,'serverStartedAt',now_ms);
audit:=jsonb_build_object('id',p_request,'type','START','emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',NULL,'serverAt',now_ms,'status','Working','confirmed',true,'deviceId','');
INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT p_session,(select snapshot_revision from private.qa_e1_projection_metadata where singleton),s,coalesce(max(record_position),0)+1 FROM private.qa_timer_session_records;
INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) SELECT p_request,(select snapshot_revision from private.qa_e1_projection_metadata where singleton),audit,coalesce(max(record_position),0)+1 FROM private.qa_timer_audit_records;
RETURN audit;
END $function$;
CREATE OR REPLACE FUNCTION private.qa_timer_start_id001_validated(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_expected_assignment jsonb, p_expected_open_sessions jsonb, p_expected_idle_assignments jsonb, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') THEN RAISE EXCEPTION 'invalid_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN prior;
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- The compatible reader validates the whole snapshot before application validation.
 -- Lock the private rows through readback too, including all sibling waiting rows.
 LOCK TABLE private.qa_timer_assignment_records,private.qa_timer_session_records,private.qa_timer_audit_records IN SHARE ROW EXCLUSIVE MODE;
 PERFORM private.qa_e1_assert_projection_revision(r);
 SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'completed'='true' OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_open'; END IF;
 IF a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF opens IS DISTINCT FROM p_expected_open_sessions OR holds IS DISTINCT FROM p_expected_idle_assignments THEN RAISE EXCEPTION 'stale_waiting_records'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(opens) x WHERE x->>'job' IS DISTINCT FROM 'ID001') OR (p_job='ID001' AND jsonb_array_length(opens)>0) THEN RAISE EXCEPTION 'employee_time_already_active'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=p_session) THEN RAISE EXCEPTION 'employee_time_session_id_conflict'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 -- Match employeeTimeTransition exactly: merge closing fields; retain original
 -- start, assignment identity, reason, rework and every other metadata field.
 FOR idle IN SELECT * FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY record_position,id FOR UPDATE LOOP
  IF (idle.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'waiting_start_in_future'; END IF;
  UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'finished',true,'paused',false,'serverFinishedAt',now_ms,'serverAuthoritative',true,'autoStoppedForNormalWork',true,'autoStoppedAt',now_ms),record_revision=record_revision+1 WHERE id=idle.id;
  stopped_sessions:=stopped_sessions||jsonb_build_array(idle.id);
  SELECT * INTO hold FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id=idle.record->>'assignmentId' AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  IF FOUND THEN
   UPDATE private.qa_timer_assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'autoStoppedForNormalWork',true),record_revision=record_revision+1 WHERE id=hold.id;
   -- Transition audit lists one matching assignment per closed session.
   stopped_assignments:=stopped_assignments||jsonb_build_array(hold.id);
  END IF;
 END LOOP;
 s:=jsonb_build_object('id',p_session,'assignmentId',p_assignment,'job',p_job,'emp',p_emp,'start',now_ms,'end',NULL,'paused',false,'finished',false,'rework',coalesce(a.record->>'rework'='true',false),'v79Integrity',true,'serverAuthoritative',true,'serverStartedAt',now_ms);
 IF p_job='ID001' THEN s:=s||'{"idealCard":true,"idealSafeVersion":1}'; END IF;
 audit:=jsonb_build_object('id',p_request,'type','START','emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',CASE WHEN p_job='ID001' THEN 'ID001' ELSE 'Working' END,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 IF jsonb_array_length(stopped_sessions)>0 THEN audit:=audit||jsonb_build_object('autoStoppedSessionIds',stopped_sessions,'autoStoppedAssignmentIds',stopped_assignments); END IF;
 INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT p_session,r,s,coalesce(max(record_position),0)+1 FROM private.qa_timer_session_records;
 INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) SELECT p_request,r,audit,coalesce(max(record_position),0)+1 FROM private.qa_timer_audit_records;
 RETURN audit;
END $function$;
CREATE OR REPLACE FUNCTION private.qa_timer_start_row_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_expected_assignment jsonb, p_expected_open_sessions jsonb, p_expected_idle_assignments jsonb, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa66-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa66-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa66-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa66-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa66-request-%' THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-assignment-%') OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-session-%') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_emp,p_job,p_assignment,p_session,p_request]) x WHERE x IS NULL OR btrim(x)='') THEN RAISE EXCEPTION 'invalid_input'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM 'START' THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN prior;
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- Candidate is owner-only and used exclusively with rollback fixtures.
 -- Never run concurrently with legacy MAX+1 writers or snapshot rebuilds.
 -- Candidate must only be invoked in isolated QA test transactions.
 PERFORM private.qa_e1_assert_projection_revision(r);
 SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'completed'='true' OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_open'; END IF;
 IF a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF opens IS DISTINCT FROM p_expected_open_sessions OR holds IS DISTINCT FROM p_expected_idle_assignments THEN RAISE EXCEPTION 'stale_waiting_records'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(opens) x WHERE x->>'job' IS DISTINCT FROM 'ID001') OR (p_job='ID001' AND jsonb_array_length(opens)>0) THEN RAISE EXCEPTION 'employee_time_already_active'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=p_session) THEN RAISE EXCEPTION 'employee_time_session_id_conflict'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 -- Match employeeTimeTransition exactly: merge closing fields; retain original
 -- start, assignment identity, reason, rework and every other metadata field.
 FOR idle IN SELECT * FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY record_position,id FOR UPDATE LOOP
  IF (idle.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'waiting_start_in_future'; END IF;
  UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'finished',true,'paused',false,'serverFinishedAt',now_ms,'serverAuthoritative',true,'autoStoppedForNormalWork',true,'autoStoppedAt',now_ms),record_revision=record_revision+1 WHERE id=idle.id;
  stopped_sessions:=stopped_sessions||jsonb_build_array(idle.id);
  SELECT * INTO hold FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id=idle.record->>'assignmentId' AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  IF FOUND THEN
   UPDATE private.qa_timer_assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'autoStoppedForNormalWork',true),record_revision=record_revision+1 WHERE id=hold.id;
   -- Transition audit lists one matching assignment per closed session.
   stopped_assignments:=stopped_assignments||jsonb_build_array(hold.id);
  END IF;
 END LOOP;
 s:=jsonb_build_object('id',p_session,'assignmentId',p_assignment,'job',p_job,'emp',p_emp,'start',now_ms,'end',NULL,'paused',false,'finished',false,'rework',coalesce(a.record->>'rework'='true',false),'v79Integrity',true,'serverAuthoritative',true,'serverStartedAt',now_ms);
 IF p_job='ID001' THEN s:=s||'{"idealCard":true,"idealSafeVersion":1}'; END IF;
 audit:=jsonb_build_object('id',p_request,'type','START','emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',CASE WHEN p_job='ID001' THEN 'ID001' ELSE 'Working' END,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 IF jsonb_array_length(stopped_sessions)>0 THEN audit:=audit||jsonb_build_object('autoStoppedSessionIds',stopped_sessions,'autoStoppedAssignmentIds',stopped_assignments); END IF;
 INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT p_session,r,s,nextval('private.qa_timer_candidate_session_pos'::regclass);
 INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) SELECT p_request,r,audit,nextval('private.qa_timer_candidate_audit_pos'::regclass);
 RETURN audit;
END $function$;
CREATE OR REPLACE FUNCTION public.qa_timer_start_validated(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_expected_assignment jsonb, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; r bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 SELECT * INTO STRICT a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 PERFORM private.qa_e1_assert_projection_revision(r);
 IF a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_assignment'; END IF;
 RETURN private.qa_timer_atomic_start_with_audit(p_emp,p_job,p_assignment,p_session,p_request,a.record_revision,p_client_at,p_device_id);
END $function$;
CREATE OR REPLACE FUNCTION private.qa_timer_stop_row_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_type text, p_expected_session jsonb, p_expected_assignment jsonb, p_reason text, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r bigint; s private.qa_timer_session_records%ROWTYPE; a private.qa_timer_assignment_records%ROWTYPE;
 prior jsonb; receipt jsonb; now_ms bigint; status text; changed boolean:=false; done boolean; completed_ms bigint;
BEGIN
 IF p_emp IS NULL OR p_emp NOT LIKE 'qa66-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa66-job-%' AND p_job<>'ID001') OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa66-assignment-%' OR p_session IS NULL OR p_session NOT LIKE 'qa66-session-%' OR p_request IS NULL OR p_request NOT LIKE 'qa66-request-%' OR p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH','STOP_ID001') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||p_emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_request:'||p_request,0));
 SELECT record INTO prior FROM private.qa_timer_audit_records WHERE request_id=p_request;
 IF FOUND THEN
 IF prior->>'emp' IS DISTINCT FROM p_emp OR prior->>'job' IS DISTINCT FROM p_job OR prior->>'assignmentId' IS DISTINCT FROM p_assignment OR prior->>'sessionId' IS DISTINCT FROM p_session OR prior->>'type' IS DISTINCT FROM p_type THEN RAISE EXCEPTION 'request_conflict'; END IF;
 RETURN jsonb_build_object('audit',prior,'duplicate',true);
 END IF;
 SELECT revision INTO STRICT r FROM public.workshop_state WHERE id='main' FOR SHARE;
 -- All productive finishes for the same job must serialize the completion projection.
 IF p_job<>'ID001' THEN PERFORM pg_advisory_xact_lock(hashtextextended('qa_timer_job:'||p_job,0)); END IF;
 PERFORM private.qa_e1_assert_projection_revision(r);
 IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-assignment-%') OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND id NOT LIKE 'qa66-session-%') THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 SELECT * INTO a FROM private.qa_timer_assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR a.record->>'emp' IS DISTINCT FROM p_emp OR a.record->>'job' IS DISTINCT FROM p_job OR a.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_owned'; END IF;
 SELECT * INTO s FROM private.qa_timer_session_records WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR s.record->>'emp' IS DISTINCT FROM p_emp OR s.record->>'job' IS DISTINCT FROM p_job OR s.record->>'assignmentId' IS DISTINCT FROM p_assignment OR s.record->>'cancelled'='true' THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 IF s.record IS DISTINCT FROM p_expected_session OR a.record IS DISTINCT FROM p_expected_assignment THEN RAISE EXCEPTION 'stale_records'; END IF;
 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 IF s.record->>'end' IS NOT NULL THEN
 IF p_type='PAUSE' AND s.record->>'paused'='true' THEN status:='Paused';
 ELSIF p_type IN ('FINISH','STOP_ID001') AND s.record->>'finished'='true' THEN status:='Available';
 ELSE RAISE EXCEPTION 'employee_time_session_closed'; END IF;
 ELSE
 IF (s.record->>'start')::numeric>now_ms THEN RAISE EXCEPTION 'session_start_in_future'; END IF;
 IF p_type='PAUSE' THEN
 IF p_job='ID001' THEN RAISE EXCEPTION 'employee_time_id001_pause_forbidden'; END IF;
 UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'paused',true,'finished',false,'pauseReason',left(btrim(coalesce(p_reason,'')),240),'serverPausedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
 status:='Paused';
 ELSE
 IF p_type='STOP_ID001' AND p_job<>'ID001' THEN RAISE EXCEPTION 'employee_time_not_id001'; END IF;
 UPDATE private.qa_timer_session_records SET record=record||jsonb_build_object('end',now_ms,'paused',false,'finished',true,'serverFinishedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
 UPDATE private.qa_timer_assignment_records SET record=record||jsonb_build_object('completed',true,'completedAt',now_ms,'cancelled',false),record_revision=record_revision+1 WHERE id=p_assignment;
 status:='Available'; changed:=true;
 END IF;
 END IF;
 receipt:=jsonb_build_object('id',p_request,'type',p_type,'emp',p_emp,'job',p_job,'assignmentId',p_assignment,'sessionId',p_session,'clientAt',CASE WHEN p_client_at=0 OR p_client_at::text IN ('NaN','Infinity','-Infinity') THEN NULL ELSE p_client_at END,'serverAt',now_ms,'status',status,'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) VALUES(p_request,r,receipt,nextval('private.qa_timer_candidate_audit_pos'));
 IF changed AND p_job<>'ID001' THEN
 SELECT count(*)>0 AND coalesce(bool_and(record->>'completed' IS NOT DISTINCT FROM 'true'),false),greatest(max(coalesce((record->>'completedAt')::bigint,0)),now_ms) INTO done,completed_ms FROM private.qa_timer_assignment_records WHERE record->>'job'=p_job AND record->>'cancelled' IS DISTINCT FROM 'true';
 END IF;
 -- Projection only: jobs/lastActions persistence is explicitly deferred.
 RETURN jsonb_build_object('audit',receipt,'duplicate',false,'job_projection',CASE WHEN changed AND p_job<>'ID001' THEN jsonb_build_object('status',CASE WHEN done THEN 'Completed' ELSE 'Open' END,'completedAt',CASE WHEN done THEN completed_ms ELSE NULL END) ELSE NULL END);
END $function$;
commit;
