-- Private QA only. B4/B6 Job Card rows and B1–B4 work rows are authoritative.
CREATE TABLE qa_b1.qc_receipts (
 request_id uuid PRIMARY KEY,
 job_id text NOT NULL REFERENCES qa_b1.management_jobs(id),
 actor_id text NOT NULL,
 command jsonb NOT NULL,
 result jsonb NOT NULL
);
CREATE INDEX b7_qc_receipts_by_job ON qa_b1.qc_receipts(job_id);

-- Mechanical task context is scoped to one checklist and comes from the QA
-- checklist authority. A QC save never rewrites it.
CREATE TABLE qa_b1.qc_mechanical_context (
 job_id text PRIMARY KEY REFERENCES qa_b1.management_jobs(id),
 records jsonb NOT NULL CHECK (jsonb_typeof(records)='object')
);
REVOKE ALL ON qa_b1.qc_receipts,qa_b1.qc_mechanical_context FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION qa_b1.qc_context(token text,c jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor jsonb; prior qa_b1.qc_receipts%ROWTYPE; j qa_b1.management_jobs%ROWTYPE;
 dept text:=c->>'department'; op text:=c->>'operation';
BEGIN
 IF jsonb_typeof(c) IS DISTINCT FROM 'object' OR length(c::text)>8192
  OR coalesce(c->>'requestId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'qc_invalid_request'; END IF;
 actor:=qa_b1.job_save_actor(token,dept);
 IF (dept='Mechanical' AND (op IS NULL OR op NOT IN ('MECHANICAL_QC','MECHANICAL_DELIVER')))
   OR (dept='Bodyshop' AND (op IS NULL OR op NOT IN (
   'PAINTING_QC','FINAL_QC','DELIVER','REOPEN_DELIVERED','REOPEN_ADDITIONAL','REOPEN_REPEAT',
   'CASH_AMOUNT_UPDATE','FINAL_INVOICE_CORRECTION','FINAL_INVOICE_ENTRY','DELIVERY_DATE_CORRECTION')))
 THEN RAISE EXCEPTION 'bad_qc_operation'; END IF;

 SELECT * INTO prior FROM qa_b1.qc_receipts WHERE request_id=(c->>'requestId')::uuid;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor->>'id' OR prior.command IS DISTINCT FROM c
  THEN RAISE EXCEPTION 'qc_request_reused'; END IF;
  RETURN jsonb_build_object('receipt',prior.result);
 END IF;
 SELECT * INTO j FROM qa_b1.management_jobs WHERE id=c->>'jobId' AND department=dept;
 IF NOT FOUND THEN RAISE EXCEPTION 'job_not_available'; END IF;
 IF c->>'expectedNumber' IS DISTINCT FROM coalesce(j.display_number,j.id)
 THEN RAISE EXCEPTION 'job_save_stale_number'; END IF;
 RETURN jsonb_build_object('actor',actor,'job',j.record,
  'completion',(SELECT jsonb_build_object('status',status,'completedAt',completed_at) FROM qa_b1.job_completion WHERE job=j.id),
  'assign',(SELECT coalesce(jsonb_agg(record ORDER BY id),'[]') FROM qa_b1.assignment_records
    WHERE record->>'job'=j.id AND record->>'cancelled' IS DISTINCT FROM 'true'),
  'sessions',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'job',record->'job',
    'start',record->'start','end',record->'end','paused',record->'paused') ORDER BY id),'[]')
    FROM qa_b1.session_records WHERE record->>'job'=j.id AND record->>'cancelled' IS DISTINCT FROM 'true'),
  'users',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.user_id,'role',u.role,
    'department',u.department,'active',u.active) ORDER BY u.user_id),'[]')
    FROM public.staff_credentials u WHERE u.user_id=c->>'employeeId' OR (dept='Mechanical' AND u.user_id IN
    (SELECT record->>'emp' FROM qa_b1.assignment_records WHERE record->>'job'=j.id))),
  'mechanical',(SELECT records FROM qa_b1.qc_mechanical_context WHERE job_id=j.id));
END $$;

-- Plans come only from the QA adapter and are revalidated against their
-- exact scoped inputs after acquiring the B2/B4/B6 job lock. Assignment
-- locks serialize Start/Resume, then period locks serialize duty closures.
CREATE FUNCTION qa_b1.qc_commit(token text,c jsonb,expected jsonb,plan jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE ctx jsonb; req uuid; target text:=c->>'jobId'; next_job jsonb;
 new_assignment jsonb; reply jsonb; op text:=c->>'operation';
BEGIN
 PERFORM 1 FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=token FOR SHARE OF s,u;
 IF c ? 'employeeId' THEN
  PERFORM 1 FROM public.staff_credentials WHERE user_id=c->>'employeeId' FOR SHARE;
 END IF;
 ctx:=qa_b1.qc_context(token,c);
 IF ctx ? 'receipt' THEN
  IF c->>'department'='Mechanical' THEN
   RETURN jsonb_build_object('ok',true,'duplicate',true,'requestId',c->>'requestId','requiresReadinessRefresh',true);
  END IF;
  RETURN ctx->'receipt';
 END IF;
 req:=(c->>'requestId')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b7_request:'||req,0));
 ctx:=qa_b1.qc_context(token,c);
 IF ctx ? 'receipt' THEN
  IF c->>'department'='Mechanical' THEN
   RETURN jsonb_build_object('ok',true,'duplicate',true,'requestId',c->>'requestId','requiresReadinessRefresh',true);
  END IF;
  RETURN ctx->'receipt';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_job:'||target,0));
 PERFORM 1 FROM qa_b1.management_jobs WHERE id=target FOR UPDATE;
 PERFORM 1 FROM qa_b1.assignment_records WHERE record->>'job'=target
   AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY id FOR SHARE;
 PERFORM 1 FROM qa_b1.session_records WHERE record->>'job'=target
   AND record->>'cancelled' IS DISTINCT FROM 'true' ORDER BY id FOR SHARE;
 IF c->>'department'='Mechanical' THEN
  PERFORM 1 FROM qa_b1.qc_mechanical_context WHERE job_id=target FOR SHARE;
 END IF;
 ctx:=qa_b1.qc_context(token,c);
 IF ctx IS DISTINCT FROM expected THEN RAISE EXCEPTION 'qc_conflict'; END IF;
 next_job:=plan->'job';
 IF next_job->>'no' IS DISTINCT FROM target OR next_job->'displayNumber' IS DISTINCT FROM (ctx->'job'->'displayNumber')
 THEN RAISE EXCEPTION 'qc_invalid_plan'; END IF;
 UPDATE qa_b1.management_jobs SET record=next_job WHERE id=target;

 IF op IN ('REOPEN_REPEAT','REOPEN_ADDITIONAL') THEN
  new_assignment:=plan->'assignment';
  IF new_assignment->>'id' IS DISTINCT FROM 'qa-b1-assignment-'||req
     OR new_assignment->>'job' IS DISTINCT FROM target
     OR new_assignment->>'emp' IS DISTINCT FROM c->>'employeeId'
     OR new_assignment->'completed' IS DISTINCT FROM 'false'
  THEN RAISE EXCEPTION 'qc_invalid_repeat_plan'; END IF;
  INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
  VALUES(new_assignment->>'id',new_assignment,1,nextval('qa_b1.management_assignment_pos'));
  INSERT INTO qa_b1.job_completion(job,status,completed_at) VALUES(target,'Open',null)
   ON CONFLICT(job) DO UPDATE SET status='Open',completed_at=null;
 END IF;

 reply:=jsonb_build_object('ok',true,'job',next_job,'status',plan->'status',
  'assignmentId',new_assignment->>'id');
 INSERT INTO qa_b1.qc_receipts VALUES(req,target,ctx->'actor'->>'id',c,reply);
 RETURN reply;
END $$;

REVOKE ALL ON FUNCTION qa_b1.qc_context(text,jsonb),qa_b1.qc_commit(text,jsonb,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
