-- QA-only reads over the B1–B4 authority. Each STABLE call uses one MVCC
-- snapshot, including identity, session ownership, allocation and completion.
CREATE INDEX b5_assignment_employee ON qa_b1.assignment_records ((record->>'emp'));
CREATE INDEX b5_repeat_employee ON qa_b1.assignment_records ((record->>'mistakeEmp'))
 WHERE record->>'rework'='true';
CREATE INDEX b5_assignment_job ON qa_b1.assignment_records ((record->>'job'));
CREATE INDEX b5_session_job ON qa_b1.session_records ((record->>'job'));
CREATE INDEX b5_session_link ON qa_b1.session_records ((record->>'preliminaryLinkedJob'))
 WHERE record ? 'preliminaryLinkedJob';
CREATE INDEX b5_latest_period ON qa_b1.session_records
 ((record->>'emp'), ((record->>'start')::bigint) DESC NULLS LAST, id DESC)
 WHERE record->>'cancelled' IS DISTINCT FROM 'true';
CREATE INDEX b5_latest_open_period ON qa_b1.session_records
 ((record->>'emp'), ((record->>'start')::bigint) DESC NULLS LAST, id DESC)
 WHERE record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'end' IS NULL;

CREATE FUNCTION qa_b1.reporting_snapshot(token text, scope text, subject text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 actor public.staff_credentials%ROWTYPE;
 result jsonb;
BEGIN
 SELECT u.* INTO actor FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=token AND s.revoked_at IS NULL AND u.active AND NOT u.must_change;
 IF NOT FOUND OR NOT (
    (actor.role IN ('Manager','Supervisor') AND actor.user_id LIKE 'qa-b4-%')
    OR (actor.role='Employee' AND actor.user_id LIKE 'qa-b1-emp-%')
 ) THEN RAISE EXCEPTION 'report_permission_denied'; END IF;

 IF scope='live' AND subject IS NULL AND actor.role IN ('Manager','Supervisor') THEN
  WITH leaves AS MATERIALIZED (
   SELECT l->>'emp' AS emp FROM public.workshop_state w
   CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.data->'leaves','[]')) l
   WHERE w.id='main' AND l->>'cancelled' IS DISTINCT FROM 'true'
     AND l->>'date'=to_char(statement_timestamp() AT TIME ZONE 'Asia/Muscat','YYYY-MM-DD')
  ), employees AS (
   SELECT * FROM public.staff_credentials WHERE user_id LIKE 'qa-b1-emp-%' AND role='Employee' AND active
  ), candidate AS (
   SELECT u.user_id,u.display_name,u.department,coalesce(open.record,latest.record) AS s
   FROM employees u
   LEFT JOIN LATERAL (
    SELECT record FROM qa_b1.session_records
    WHERE record->>'emp'=u.user_id AND record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'end' IS NULL
    ORDER BY (record->>'start')::bigint DESC NULLS LAST,id DESC LIMIT 1
   ) open ON true
   LEFT JOIN LATERAL (
    SELECT record FROM qa_b1.session_records
    WHERE open.record IS NULL AND record->>'emp'=u.user_id AND record->>'cancelled' IS DISTINCT FROM 'true'
    ORDER BY (record->>'start')::bigint DESC NULLS LAST,id DESC LIMIT 1
   ) latest ON true
  ), resolved AS (
   SELECT c.*,coalesce(direct.record,fallback.record) AS a
   FROM candidate c
   LEFT JOIN qa_b1.assignment_records direct ON direct.id=c.s->>'assignmentId'
    AND direct.record->>'cancelled' IS DISTINCT FROM 'true'
   LEFT JOIN LATERAL (
    SELECT record FROM qa_b1.assignment_records
    WHERE direct.id IS NULL AND record->>'emp'=c.user_id AND record->>'job'=c.s->>'job'
      AND record->>'cancelled' IS DISTINCT FROM 'true'
    ORDER BY coalesce((record->>'assignedAt')::bigint,0) DESC,record_position,id LIMIT 1
   ) fallback ON true
  ), statuses AS (
   SELECT r.*, CASE
    WHEN s IS NOT NULL AND s->>'end' IS NULL AND s->>'job'='ID001' THEN 'ID001'
    WHEN a IS NOT NULL AND a->>'completed' IS DISTINCT FROM 'true' AND s->>'end' IS NULL THEN
      CASE WHEN s->>'overtime'='true' OR s->>'autoOvertime'='true'
        OR coalesce((s->>'overtimeStartedAt')::bigint,0)>0 THEN 'Overtime' ELSE 'Working' END
    WHEN a IS NOT NULL AND a->>'completed' IS DISTINCT FROM 'true'
      AND s->>'end' IS NOT NULL AND s->>'paused'='true' THEN 'Paused'
    WHEN EXISTS (SELECT FROM leaves l WHERE l.emp=r.user_id) THEN 'Leave'
    ELSE 'Available' END AS status
   FROM resolved r
  )
  SELECT jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object(
   'employee_id',r.user_id,'employee_name',r.display_name,'department',r.department,'status',r.status,
   'job_no',coalesce(r.s->>'job',''),'assignment_id',coalesce(r.a->>'id',''),
   'session_id',coalesce(r.s->>'id',''),'session_start',r.s->'start',
   'suggested_minutes',coalesce(r.a->'suggested','0'),'overtime',r.status='Overtime',
   'vehicle',coalesce(j.record->>'vehicle',''),'registration',coalesce(j.record->>'reg',''))
   ORDER BY r.display_name,r.user_id),'[]')) INTO result
  FROM (
   SELECT user_id,display_name,department,status,
     CASE WHEN status NOT IN ('Available','Leave') THEN s END AS s,
     CASE WHEN status NOT IN ('Available','Leave') THEN a END AS a
   FROM statuses
  ) r LEFT JOIN qa_b1.management_jobs j ON j.id=r.s->>'job';
  RETURN result;
 END IF;

 IF scope='employee' AND subject LIKE 'qa-b1-emp-%' AND
   (actor.role IN ('Manager','Supervisor') OR (actor.role='Employee' AND actor.user_id=subject)) THEN
  WITH repeat_workers AS MATERIALIZED (
   SELECT distinct record->>'emp' AS emp FROM qa_b1.assignment_records
   WHERE actor.role IN ('Manager','Supervisor') AND record->>'rework'='true' AND record->>'mistakeEmp'=subject
     AND record->>'cancelled' IS DISTINCT FROM 'true'
  ), report_workers AS MATERIALIZED (
   SELECT subject AS emp UNION SELECT emp FROM repeat_workers
  ), assignments AS MATERIALIZED (
   SELECT a.* FROM report_workers w JOIN qa_b1.assignment_records a ON a.record->>'emp'=w.emp
  ), periods AS MATERIALIZED (
   SELECT s.* FROM report_workers w JOIN qa_b1.session_records s ON s.record->>'emp'=w.emp
  ), job_ids AS (
   SELECT record->>'job' AS id FROM assignments WHERE record->>'emp'=subject
   UNION SELECT coalesce(record->>'preliminaryLinkedJob',record->>'job') FROM periods WHERE record->>'emp'=subject
  )
  SELECT jsonb_build_object(
   'assign',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM assignments),
   'sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM periods),
   'jobs',(SELECT coalesce(jsonb_agg(j.record ORDER BY j.id),'[]') FROM job_ids i
     JOIN qa_b1.management_jobs j ON j.id=i.id),
   'users',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.user_id,'name',u.display_name,
     'department',u.department,'role',u.role,'active',u.active)),'[]')
     FROM public.staff_credentials u WHERE u.user_id=subject AND u.role='Employee'),
   'workshopHolidays',qa_b1.holidays(),
   'leaves',(SELECT coalesce(jsonb_agg(l ORDER BY position),'[]') FROM public.workshop_state w
     CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.data->'leaves','[]')) WITH ORDINALITY as x(l,position)
     WHERE w.id='main' AND l->>'emp'=subject)) INTO result;
  RETURN result;
 END IF;

 IF scope='job' AND actor.role='Manager' AND subject LIKE 'qa-b1-job-%' THEN
  WITH assignments AS MATERIALIZED (
   SELECT * FROM qa_b1.assignment_records WHERE record->>'job'=subject
  ), periods AS MATERIALIZED (
   SELECT * FROM qa_b1.session_records WHERE record->>'job'=subject OR
     (record ? 'preliminaryLinkedJob' AND record->>'preliminaryLinkedJob'=subject)
  ), people AS (
   SELECT record->>'emp' AS id FROM assignments UNION SELECT record->>'emp' FROM periods
  )
  SELECT jsonb_build_object(
   'assign',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM assignments),
   'sessions',(SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') FROM periods),
   'jobs',(SELECT coalesce(jsonb_agg(record || jsonb_build_object(
      'status',CASE WHEN j.record->>'delivered'='true' THEN 'Delivered'
        ELSE coalesce(c.status,j.record->>'status','Open') END,'completed',c.status IS NOT DISTINCT FROM 'Completed',
      'completedAt',c.completed_at)),'[]') FROM qa_b1.management_jobs j
     LEFT JOIN qa_b1.job_completion c ON c.job=j.id WHERE j.id=subject),
   'progress',(SELECT jsonb_build_object(
     'allocated',count(*) FILTER (WHERE record->>'cancelled' IS DISTINCT FROM 'true'),
     'completed',count(*) FILTER (WHERE record->>'cancelled' IS DISTINCT FROM 'true' AND record->>'completed'='true'))
     FROM assignments),
   'users',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.user_id,'name',u.display_name,
     'department',u.department,'role',u.role,'active',u.active) ORDER BY u.user_id),'[]')
     FROM people p JOIN public.staff_credentials u ON u.user_id=p.id),
   'completion',(SELECT jsonb_build_object('status',status,'completedAt',completed_at)
      FROM qa_b1.job_completion WHERE job=subject),
   'workshopHolidays',qa_b1.holidays()) INTO result;
  RETURN result;
 END IF;
 RAISE EXCEPTION 'report_permission_denied';
END $$;

REVOKE ALL ON FUNCTION qa_b1.reporting_snapshot(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
