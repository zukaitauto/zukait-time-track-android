-- QA preview only: the authenticated fixture cohort has exactly one timer
-- authority. The existing B1–B3 locks, checks and receipt store own mutations.
CREATE FUNCTION public.zukait_qa_b8_employee_time(p_token_hash text,p_command jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 actor record; target_job text:=p_command->>'job'; aid text:=p_command->>'assignment_id';
 action_id text:=p_command->>'action_id'; operation text:=upper(p_command->>'event_type');
 sid text; rid text; assignment jsonb; period jsonb; opens jsonb; holds jsonb;
 receipt jsonb; receipt_revision bigint; was_saved boolean; live jsonb; latest jsonb;
BEGIN
 SELECT u.user_id,u.display_name,u.department INTO actor
 FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND u.active AND NOT u.must_change
  AND u.role='Employee' AND u.user_id LIKE 'qa-b1-emp-b8-%' FOR SHARE OF s,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;
 IF jsonb_typeof(p_command) IS DISTINCT FROM 'object' OR length(p_command::text)>8192
 OR coalesce(operation,'') NOT IN ('START','PAUSE','FINISH','STOP_ID001')
 OR coalesce(action_id,'') !~ '^[A-Za-z0-9_-]{1,100}$'
 OR coalesce(aid,'') NOT LIKE 'qa-b1-assignment-%'
 OR (coalesce(target_job,'') NOT LIKE 'qa-b1-job-%' AND target_job IS DISTINCT FROM 'ID001')
 THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
 IF operation='START' THEN
  sid:=p_command->>'new_session_id';
  IF coalesce(sid,'') !~ '^[A-Za-z0-9_-]{1,100}$' THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
  sid:='qa-b1-session-b8-'||sid;
 ELSE
  sid:=p_command->>'session_id';
  IF coalesce(sid,'') NOT LIKE 'qa-b1-session-%' THEN RAISE EXCEPTION 'b8_invalid_timer_command'; END IF;
 END IF;
 rid:='qa-b1-request-b8-'||action_id;

 -- Read the same narrow context B1–B3 compare, after taking their employee
 -- lock. A same-employee request cannot invalidate its own context here.
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||actor.user_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||rid,0));
 SELECT EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id=rid) INTO was_saved;
 SELECT record INTO assignment FROM qa_b1.assignment_records WHERE id=aid AND record->>'emp'=actor.user_id;
 IF operation='START' THEN
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM qa_b1.session_records
   WHERE record->>'emp'=actor.user_id AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM qa_b1.assignment_records
   WHERE record->>'emp'=actor.user_id AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  receipt:=qa_b1.start_period(p_token_hash,target_job,aid,sid,rid,assignment,opens,holds,
    coalesce((p_command->>'client_time')::double precision,0),p_command->>'device_id');
 ELSE
  SELECT record INTO period FROM qa_b1.session_records WHERE id=sid AND record->>'emp'=actor.user_id;
  receipt:=qa_b1.stop_period(p_token_hash,target_job,aid,sid,rid,operation,period,assignment,
    p_command->>'reason',coalesce((p_command->>'client_time')::double precision,0),p_command->>'device_id');
 END IF;

 SELECT record_position INTO STRICT receipt_revision FROM qa_b1.audit_records WHERE request_id=rid;
 SELECT record INTO assignment FROM qa_b1.assignment_records WHERE id=aid AND record->>'emp'=actor.user_id;
 SELECT record INTO period FROM qa_b1.session_records WHERE id=sid AND record->>'emp'=actor.user_id;
 SELECT record_position INTO receipt_revision FROM qa_b1.audit_records WHERE record->>'emp'=actor.user_id ORDER BY record_position DESC LIMIT 1;
 SELECT record INTO latest FROM qa_b1.session_records
  WHERE record->>'emp'=actor.user_id AND record->>'cancelled' IS DISTINCT FROM 'true'
  ORDER BY (record->>'end' IS NULL) DESC,(record->>'start')::bigint DESC NULLS LAST,id DESC LIMIT 1;
 IF latest->>'end' IS NOT NULL AND latest->>'paused' IS DISTINCT FROM 'true' THEN latest:=NULL; END IF;
 live:=jsonb_build_object('employee_id',actor.user_id,'employee_name',actor.display_name,
   'department',actor.department,'status',CASE WHEN latest IS NULL THEN 'Available'
    WHEN latest->>'end' IS NOT NULL THEN 'Paused' WHEN latest->>'job'='ID001' THEN 'ID001' ELSE 'Working' END,
   'job_no',coalesce(latest->>'job',''),'assignment_id',coalesce(latest->>'assignmentId',''),
   'session_id',coalesce(latest->>'id',''),'session_start',latest->'start','state_revision',receipt_revision);
 RETURN jsonb_build_object('ok',true,'audit',receipt||jsonb_build_object('id',action_id),
   'duplicate',was_saved,'server_revision',receipt_revision,'server_time',qa_b1.clock_ms(),
   'status',live->>'status','live_row',live,'assignment',assignment,'session',period,
   'closed_sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.session_records
     WHERE record->>'emp'=actor.user_id AND id IN (SELECT jsonb_array_elements_text(coalesce(receipt->'autoStoppedSessionIds','[]')))),
   'closed_assignments',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM qa_b1.assignment_records
     WHERE record->>'emp'=actor.user_id AND id IN (SELECT jsonb_array_elements_text(coalesce(receipt->'autoStoppedAssignmentIds','[]')))));
END $$;
REVOKE ALL ON FUNCTION public.zukait_qa_b8_employee_time(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zukait_qa_b8_employee_time(text,jsonb) TO service_role;

CREATE INDEX b8_employee_receipt_revision ON qa_b1.audit_records ((record->>'emp'),record_position DESC);

CREATE FUNCTION public.zukait_qa_b8_employee_read(p_token_hash text,p_action text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor record; revision bigint; latest jsonb; result jsonb;
BEGIN
 SELECT u.user_id,u.display_name,u.department INTO actor
 FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND u.active AND NOT u.must_change
  AND u.role='Employee' AND u.user_id LIKE 'qa-b1-emp-b8-%';
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;
 SELECT record_position INTO revision FROM qa_b1.audit_records WHERE record->>'emp'=actor.user_id
 ORDER BY record_position DESC LIMIT 1;
 result:=jsonb_build_object('ok',true,'revision',coalesce(revision,0),'updated_at',statement_timestamp(),
   'updated_by',actor.user_id);
 IF p_action='load' THEN
  RETURN result||jsonb_build_object('data',qa_b1.reporting_snapshot(p_token_hash,'employee',actor.user_id));
 ELSIF p_action='revision' THEN RETURN result;
 ELSIF p_action='live_status' THEN
  SELECT record INTO latest FROM qa_b1.session_records
   WHERE record->>'emp'=actor.user_id AND record->>'cancelled' IS DISTINCT FROM 'true'
   ORDER BY (record->>'end' IS NULL) DESC,(record->>'start')::bigint DESC NULLS LAST,id DESC LIMIT 1;
  IF latest->>'end' IS NOT NULL AND latest->>'paused' IS DISTINCT FROM 'true' THEN latest:=NULL; END IF;
  RETURN result||jsonb_build_object('rows',jsonb_build_array(jsonb_build_object(
   'employee_id',actor.user_id,'employee_name',actor.display_name,'department',actor.department,
   'status',CASE WHEN latest IS NULL THEN 'Available' WHEN latest->>'end' IS NOT NULL THEN 'Paused'
                 WHEN latest->>'job'='ID001' THEN 'ID001' ELSE 'Working' END,
   'job_no',coalesce(latest->>'job',''),'assignment_id',coalesce(latest->>'assignmentId',''),
   'session_id',coalesce(latest->>'id',''),'session_start',latest->'start','state_revision',coalesce(revision,0))));
 END IF;
 RAISE EXCEPTION 'b8_preview_forbidden';
END $$;
REVOKE ALL ON FUNCTION public.zukait_qa_b8_employee_read(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zukait_qa_b8_employee_read(text,text) TO service_role;
