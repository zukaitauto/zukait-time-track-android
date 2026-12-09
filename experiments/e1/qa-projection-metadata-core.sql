-- QA only. Keep centralized trigger disabled outside rollback tests.
begin;
create table if not exists private.qa_e1_projection_metadata (singleton boolean primary key check(singleton), snapshot_revision bigint not null);
revoke all on private.qa_e1_projection_metadata from public,anon,authenticated,service_role;
do $init$ begin
 perform private.qa_e1_assert_snapshot_parity();
 insert into private.qa_e1_projection_metadata values(true,(select revision from public.workshop_state where id='main')) on conflict(singleton) do nothing;
end $init$;
create or replace function private.qa_e1_assert_projection_revision(p_revision bigint)
returns void language plpgsql stable security invoker set search_path=pg_catalog as $fn$
begin
 if (select snapshot_revision from private.qa_e1_projection_metadata where singleton) is distinct from p_revision then raise exception 'stale_snapshot' using errcode='55000'; end if;
end $fn$;
revoke all on function private.qa_e1_assert_projection_revision(bigint) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.qa_e1_allocate_operational_candidate(p_actor_id text, p_operation text, p_request_id text, p_payload jsonb, p_changed_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
 PERFORM private.qa_e1_assert_projection_revision(rev);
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
end $function$;
CREATE OR REPLACE FUNCTION private.qa_e1_central_snapshot_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET lock_timeout TO '2s'
AS $function$
declare section text; tbl text; idcol text; seq text; prior jsonb; target jsonb; projected jsonb; mx bigint; lastpos bigint;
begin
 if old.id is distinct from 'main' then return new; end if;
 if new.id is distinct from old.id or new.revision is null or new.revision<old.revision then raise exception 'e1_invalid_snapshot_revision'; end if;
 if new.data is distinct from old.data and new.revision<=old.revision then raise exception 'e1_snapshot_revision_not_advanced'; end if;
 if new.data is not distinct from old.data and new.revision=old.revision then return new; end if;
 perform private.qa_e1_assert_projection_revision(old.revision);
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
  -- Historical record revisions remain untouched.
  execute format('select coalesce(jsonb_agg(record order by record_position,%I),''[]''::jsonb) from private.%I',idcol,tbl) into projected;
  if projected is distinct from target then raise exception 'e1_reconciliation_parity_failed: %',section using errcode='55000'; end if;
 end loop;
 update private.qa_e1_projection_metadata set snapshot_revision=new.revision where singleton;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION private.qa_e1_employee_dashboard(p_emp text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE d jsonb; rev bigint; u jsonb; s jsonb; a jsonb; j jsonb; status text:='Available'; assignments jsonb;
BEGIN
 SELECT data,revision INTO STRICT d,rev FROM public.workshop_state WHERE id='main';
 PERFORM private.qa_e1_assert_projection_revision(rev);
 SELECT value INTO STRICT u FROM jsonb_array_elements(d->'users') WHERE value->>'id'=p_emp AND value->>'role'='Employee';
 SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO assignments FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'completed' IS DISTINCT FROM 'true' AND record->>'cancelled' IS DISTINCT FROM 'true';
 SELECT record INTO s FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'end' IS NULL ORDER BY (record->>'start')::bigint DESC,id DESC LIMIT 1;
 IF s IS NULL THEN
 SELECT record INTO s FROM private.qa_timer_session_records WHERE record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY (record->>'start')::bigint DESC,id DESC LIMIT 1;
 IF s->>'paused' IS DISTINCT FROM 'true' THEN s:=NULL; END IF;
 END IF;
 IF s IS NOT NULL THEN
 SELECT record INTO a FROM private.qa_timer_assignment_records WHERE id=s->>'assignmentId' AND record->>'emp'=p_emp AND record->>'cancelled' IS DISTINCT FROM 'true';
 IF a IS NULL THEN
 SELECT record INTO a FROM private.qa_timer_assignment_records WHERE record->>'emp'=p_emp AND record->>'job'=s->>'job' AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY coalesce((record->>'assignedAt')::bigint,0) DESC,id DESC LIMIT 1;
 END IF;
 IF s->>'job'='ID001' AND s->>'end' IS NULL THEN status:='ID001';
 ELSIF a IS NULL OR a->>'completed'='true' THEN s:=NULL;a:=NULL;
 ELSIF s->>'end' IS NOT NULL THEN status:='Paused';
 ELSIF s->>'overtime'='true' OR s->>'autoOvertime'='true' OR coalesce((s->>'overtimeStartedAt')::bigint,0)>0 THEN status:='Overtime';
 ELSE status:='Working'; END IF;
 END IF;
 IF s IS NOT NULL THEN SELECT value INTO j FROM jsonb_array_elements(d->'jobs') WHERE value->>'no'=s->>'job' LIMIT 1; END IF;
 RETURN jsonb_build_object('employee_id',p_emp,'status',status,'assignment_id',a->>'id','session_id',s->>'id','job_no',s->>'job','suggested_minutes',coalesce((a->>'suggested')::numeric,0),'vehicle',coalesce(j->>'vehicle',''),'registration',coalesce(j->>'reg',''),'assignments',assignments,'source_revision',rev,'preview_only',true);
END $function$;
CREATE OR REPLACE FUNCTION private.qa_e1_timer_start_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_expected_assignment jsonb, p_expected_open_sessions jsonb, p_expected_idle_assignments jsonb, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; idle record; hold record;
 r bigint; now_ms bigint; prior jsonb; s jsonb; audit jsonb; opens jsonb; holds jsonb;
 stopped_sessions jsonb:='[]'; stopped_assignments jsonb:='[]';
BEGIN
 IF p_emp IS NULL OR p_job IS NULL OR upper(p_job)='ID001' OR coalesce(p_assignment,'') !~ '^tm-[a-zA-Z0-9-]{16,100}-assignment$' OR coalesce(p_session,'') !~ '^qa-e1-session-[a-zA-Z0-9-]{16,100}$' OR coalesce(p_request,'') !~ '^qa-e1-timer-[a-zA-Z0-9-]{16,100}$'  THEN RAISE EXCEPTION 'qa_e1_invalid_candidate_input'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_credentials WHERE user_id=p_emp AND active AND role='Employee') THEN RAISE EXCEPTION 'qa_e1_employee_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=left(p_assignment,length(p_assignment)-11) AND record->>'type'='ALLOCATE_NEW' AND record->>'assignmentId'=p_assignment AND record->>'emp'=p_emp AND record->>'job'=p_job) THEN RAISE EXCEPTION 'qa_e1_candidate_assignment_required'; END IF;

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
 -- Owner-only rollback tests; no operational cutover.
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
CREATE OR REPLACE FUNCTION private.qa_e1_timer_stop_candidate(p_emp text, p_job text, p_assignment text, p_session text, p_request text, p_type text, p_expected_session jsonb, p_expected_assignment jsonb, p_reason text, p_client_at double precision, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r bigint; s private.qa_timer_session_records%ROWTYPE; a private.qa_timer_assignment_records%ROWTYPE;
 prior jsonb; receipt jsonb; now_ms bigint; status text; changed boolean:=false; done boolean; completed_ms bigint;
BEGIN
 IF p_emp IS NULL OR p_job IS NULL OR upper(p_job)='ID001' OR coalesce(p_assignment,'') !~ '^tm-[a-zA-Z0-9-]{16,100}-assignment$' OR coalesce(p_session,'') !~ '^qa-e1-session-[a-zA-Z0-9-]{16,100}$' OR coalesce(p_request,'') !~ '^qa-e1-timer-[a-zA-Z0-9-]{16,100}$' OR p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH') THEN RAISE EXCEPTION 'qa_e1_invalid_candidate_input'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_credentials WHERE user_id=p_emp AND active AND role='Employee') THEN RAISE EXCEPTION 'qa_e1_employee_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=left(p_assignment,length(p_assignment)-11) AND record->>'type'='ALLOCATE_NEW' AND record->>'assignmentId'=p_assignment AND record->>'emp'=p_emp AND record->>'job'=p_job) THEN RAISE EXCEPTION 'qa_e1_candidate_assignment_required'; END IF;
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
CREATE OR REPLACE FUNCTION private.qa_timer_read_compatible()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE d jsonb; r bigint;
BEGIN
 SELECT data,revision INTO STRICT d,r FROM public.workshop_state WHERE id='main';
 PERFORM private.qa_e1_assert_projection_revision(r);
 RETURN d||jsonb_build_object(
 'assign',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]'::jsonb) FROM private.qa_timer_assignment_records),
 'sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]'::jsonb) FROM private.qa_timer_session_records),
 'employeeTimeActionAudit',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,request_id),'[]'::jsonb) FROM private.qa_timer_audit_records));
END $function$;
commit;
