-- Isolated QA only. Adapted from step_6_6_stop_row_candidate.sql at 8a74125.
-- This projection contains only the Job Card fields owned by timer completion.
CREATE TABLE qa_b1.job_completion (
 job text PRIMARY KEY CHECK (job LIKE 'qa-b1-job-%'),
 status text NOT NULL CHECK (status IN ('Open','Completed')),
 completed_at bigint,
 CHECK ((status = 'Completed') = (completed_at IS NOT NULL))
);
REVOKE ALL ON qa_b1.job_completion FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX b2_assignments_by_job ON qa_b1.assignment_records ((record->>'job'))
 WHERE record->>'cancelled' IS DISTINCT FROM 'true';

CREATE FUNCTION qa_b1.stop_period(
 p_token_hash text, p_job text, p_assignment text, p_session text, p_request text,
 p_type text, p_expected_session jsonb, p_expected_assignment jsonb,
 p_reason text, p_client_at double precision, p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog AS $f$
DECLARE
 emp text;
 assignment qa_b1.assignment_records%ROWTYPE;
 period qa_b1.session_records%ROWTYPE;
 receipt jsonb;
 now_ms bigint;
 done boolean;
 completed_ms bigint;
BEGIN
 SELECT s.user_id INTO emp
 FROM public.staff_sessions s JOIN public.staff_credentials c ON c.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL
   AND c.role='Employee' AND c.active AND NOT c.must_change FOR SHARE OF s,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_session'; END IF;
 IF emp NOT LIKE 'qa-b1-emp-%' OR p_job IS NULL OR (p_job NOT LIKE 'qa-b1-job-%' AND p_job<>'ID001')
    OR p_assignment IS NULL OR p_assignment NOT LIKE 'qa-b1-assignment-%'
    OR p_session IS NULL OR p_session NOT LIKE 'qa-b1-session-%'
    OR p_request IS NULL OR p_request NOT LIKE 'qa-b1-request-%' THEN
  RAISE EXCEPTION 'qa_b1_fixture_only';
 END IF;
 IF p_type IS NULL OR p_type NOT IN ('PAUSE','FINISH') THEN RAISE EXCEPTION 'invalid_action'; END IF;

 -- Same lock order and request namespace as B1, including cross-action retries.
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||emp,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||p_request,0));
 SELECT record INTO receipt FROM qa_b1.audit_records WHERE request_id=p_request;
 IF FOUND THEN
  IF receipt->>'emp' IS DISTINCT FROM emp OR receipt->>'job' IS DISTINCT FROM p_job
     OR receipt->>'assignmentId' IS DISTINCT FROM p_assignment OR receipt->>'sessionId' IS DISTINCT FROM p_session
     OR receipt->>'type' IS DISTINCT FROM p_type THEN RAISE EXCEPTION 'request_conflict'; END IF;
  RETURN receipt;
 END IF;
 IF p_type='FINISH' AND p_job<>'ID001' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_job:'||p_job,0));
 END IF;
 SELECT * INTO assignment FROM qa_b1.assignment_records WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND OR assignment.record->>'emp' IS DISTINCT FROM emp OR assignment.record->>'job' IS DISTINCT FROM p_job
    OR assignment.record->>'cancelled'='true' THEN RAISE EXCEPTION 'assignment_not_owned'; END IF;
 SELECT * INTO period FROM qa_b1.session_records WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR period.record->>'emp' IS DISTINCT FROM emp OR period.record->>'job' IS DISTINCT FROM p_job
    OR period.record->>'assignmentId' IS DISTINCT FROM p_assignment OR period.record->>'cancelled'='true'
    THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 IF period.record IS DISTINCT FROM p_expected_session OR assignment.record IS DISTINCT FROM p_expected_assignment
    THEN RAISE EXCEPTION 'stale_records'; END IF;

 now_ms:=floor(extract(epoch FROM clock_timestamp())*1000);
 IF period.record->>'end' IS NOT NULL THEN
  IF (p_type='PAUSE' AND period.record->>'paused' IS DISTINCT FROM 'true')
     OR (p_type='FINISH' AND period.record->>'finished' IS DISTINCT FROM 'true') THEN
   RAISE EXCEPTION 'employee_time_session_closed';
  END IF;
 ELSE
  IF period.record->>'start' IS NULL OR (period.record->>'start')::numeric>now_ms
     THEN RAISE EXCEPTION 'invalid_session_start'; END IF;
  IF p_type='PAUSE' THEN
   IF p_job='ID001' THEN RAISE EXCEPTION 'employee_time_id001_pause_forbidden'; END IF;
   UPDATE qa_b1.session_records SET record=record||jsonb_build_object(
    'end',now_ms,'paused',true,'finished',false,'pauseReason',left(btrim(coalesce(p_reason,'')),240),
    'serverPausedAt',now_ms,'serverAuthoritative',true),record_revision=record_revision+1 WHERE id=p_session;
  ELSE
   UPDATE qa_b1.session_records SET record=record||jsonb_build_object(
    'end',now_ms,'paused',false,'finished',true,'serverFinishedAt',now_ms,'serverAuthoritative',true),
    record_revision=record_revision+1 WHERE id=p_session;
   UPDATE qa_b1.assignment_records SET record=record||jsonb_build_object(
    'completed',true,'completedAt',now_ms,'cancelled',false),record_revision=record_revision+1 WHERE id=p_assignment;
   IF p_job<>'ID001' THEN
    SELECT bool_and(record->>'completed' IS NOT DISTINCT FROM 'true'),
           greatest(max((record->>'completedAt')::bigint),now_ms)
     INTO done,completed_ms FROM qa_b1.assignment_records
     WHERE record->>'job'=p_job AND record->>'cancelled' IS DISTINCT FROM 'true';
    INSERT INTO qa_b1.job_completion(job,status,completed_at)
     VALUES (p_job,CASE WHEN done THEN 'Completed' ELSE 'Open' END,CASE WHEN done THEN completed_ms END)
     ON CONFLICT(job) DO UPDATE SET status=excluded.status,completed_at=excluded.completed_at;
   END IF;
  END IF;
 END IF;
 receipt:=jsonb_build_object('id',p_request,'type',p_type,'emp',emp,'job',p_job,
  'assignmentId',p_assignment,'sessionId',p_session,
  'clientAt',CASE WHEN p_client_at<>0 AND p_client_at::text NOT IN ('NaN','Infinity','-Infinity') THEN p_client_at END,
  'serverAt',now_ms,'status',CASE WHEN p_type='PAUSE' THEN 'Paused' ELSE 'Available' END,
  'confirmed',true,'deviceId',left(coalesce(p_device_id,''),160));
 INSERT INTO qa_b1.audit_records(request_id,source_revision,record,record_position)
 VALUES(p_request,period.source_revision,receipt,nextval('qa_b1.candidate_audit_pos'));
 RETURN receipt;
END $f$;
REVOKE ALL ON FUNCTION qa_b1.stop_period(text,text,text,text,text,text,jsonb,jsonb,text,double precision,text)
 FROM PUBLIC, anon, authenticated, service_role;
