-- QA only. The B4/B5 job row remains the sole Job Card authority.
-- Its id and record.no are stable keys for timers, approvals and costing.
ALTER TABLE qa_b1.management_jobs ADD COLUMN display_number text
 CHECK (display_number ~ '^[A-Z0-9][A-Z0-9/-]{0,39}$' AND display_number<>'ID001');
CREATE UNIQUE INDEX b6_job_number ON qa_b1.management_jobs (display_number)
 WHERE display_number IS NOT NULL;

-- Intake/approval rows are populated by the trusted QA intake authority.
-- Approval data stays on the case. Only the link and revision change at save.
CREATE TABLE qa_b1.job_intake (
 id text PRIMARY KEY CHECK (id LIKE 'qa-b6-case-%'),
 department text NOT NULL CHECK (department IN ('Bodyshop','Mechanical')),
 kind text NOT NULL CHECK (kind IN ('CASH','CREDIT','INSURANCE')),
 revision bigint NOT NULL DEFAULT 0,
 details jsonb NOT NULL CHECK (jsonb_typeof(details)='object'),
 approval jsonb,
 closed boolean NOT NULL DEFAULT false,
 job_id text UNIQUE REFERENCES qa_b1.management_jobs(id)
);
CREATE TABLE qa_b1.job_save_history (
 request_id uuid PRIMARY KEY,
 job_id text NOT NULL REFERENCES qa_b1.management_jobs(id),
 actor_id text NOT NULL,
 command jsonb NOT NULL,
 before_job jsonb,
 result jsonb NOT NULL,
 allocation_changes jsonb NOT NULL DEFAULT '[]',
 saved_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX b6_job_save_history_by_job ON qa_b1.job_save_history (job_id,saved_at,request_id);

CREATE FUNCTION qa_b1.job_save_actor(token text, dept text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor public.staff_credentials%ROWTYPE;
BEGIN
 SELECT u.* INTO actor FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=token AND s.revoked_at IS NULL AND u.active AND NOT u.must_change
   AND (u.user_id LIKE 'qa-b4-%' OR u.user_id LIKE 'qa-b6-%');
 IF NOT FOUND OR dept IS NULL OR dept NOT IN ('Mechanical','Bodyshop') OR NOT (
  actor.role='Manager' OR
  (dept='Bodyshop' AND actor.role IN ('Receptionist','Supervisor') AND actor.user_id<>'qa-b6-sup003') OR
  (dept='Mechanical' AND actor.user_id='qa-b6-sup003' AND actor.role IN ('Supervisor','Mechanical Supervisor'))
 ) THEN RAISE EXCEPTION 'job_save_forbidden'; END IF;
 RETURN jsonb_build_object('id',actor.user_id,'role',actor.role,'name',actor.display_name);
END $$;

CREATE FUNCTION qa_b1.job_save_context(token text,c jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE actor jsonb; prior qa_b1.job_save_history%ROWTYPE; j qa_b1.management_jobs%ROWTYPE;
BEGIN
 IF jsonb_typeof(c) IS DISTINCT FROM 'object' OR length(c::text)>70000 OR
   coalesce(c->>'requestId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'job_save_invalid_request'; END IF;
 actor:=qa_b1.job_save_actor(token,c->>'department');
 SELECT * INTO prior FROM qa_b1.job_save_history WHERE request_id=(c->>'requestId')::uuid;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor->>'id' OR prior.command IS DISTINCT FROM c
  THEN RAISE EXCEPTION 'job_save_request_conflict'; END IF;
  RETURN jsonb_build_object('receipt',prior.result);
 END IF;
 IF c->>'operation'='CREATE' THEN RETURN jsonb_build_object('actor',actor); END IF;
 IF c->>'operation' IS DISTINCT FROM 'EDIT' THEN RAISE EXCEPTION 'job_save_invalid_operation'; END IF;
 -- Match both stable identity and the displayed number. A stale editor
 -- cannot accidentally target a new owner of a recycled display number.
 SELECT * INTO j FROM qa_b1.management_jobs WHERE id=c->>'jobId' AND department=c->>'department';
 IF NOT FOUND THEN RAISE EXCEPTION 'job_save_not_found'; END IF;
 IF c->>'expectedNumber' IS DISTINCT FROM coalesce(j.display_number,j.id)
 THEN RAISE EXCEPTION 'job_save_stale_number'; END IF;
 RETURN jsonb_build_object('actor',actor,'job',j.record,'assign',
   CASE WHEN actor->>'role'='Manager' AND c->'edit'->>'operation'='FULL_EDIT' THEN
    (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'job',record->'job',
      'emp',record->'emp','suggested',record->'suggested') ORDER BY record_position,id),'[]')
     FROM qa_b1.assignment_records WHERE record->>'job'=j.id AND record->>'cancelled' IS DISTINCT FROM 'true')
    ELSE '[]'::jsonb END);
END $$;

-- Only the QA backend supplies a plan, produced by the existing edit rules.
-- Save locks use the B2/B4 Job Card key. Allocation updates merge into the
-- current record, so a concurrent employee timer can retain all of its fields.
CREATE FUNCTION qa_b1.job_save_commit(token text,c jsonb,expected jsonb,plan jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 actor text; ctx jsonb; previous jsonb; next_job jsonb; reply jsonb; update_row jsonb;
 request uuid; target text; display text; dept text:=c->>'department'; job_kind text;
 intake qa_b1.job_intake%ROWTYPE; details jsonb;
 amount numeric; allocations jsonb:='[]'; changed_number text; changes_number boolean;
BEGIN
 PERFORM 1 FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=token FOR SHARE OF s,u;
 ctx:=qa_b1.job_save_context(token,c);
 IF ctx ? 'receipt' THEN RETURN ctx->'receipt'; END IF;
 request:=(c->>'requestId')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b6_request:'||request,0));
 ctx:=qa_b1.job_save_context(token,c);
 IF ctx ? 'receipt' THEN RETURN ctx->'receipt'; END IF;
 actor:=ctx->'actor'->>'id';
 IF jsonb_typeof(c->'reason') IS DISTINCT FROM 'string' OR length(trim(c->>'reason')) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'job_save_reason_required'; END IF;

 IF c->>'operation'='CREATE' THEN
  target:='qa-b1-job-'||request;
  display:=upper(trim(c->>'number'));
  IF display IS NULL OR display !~ '^[A-Z0-9][A-Z0-9/-]{0,39}$' OR display='ID001'
  THEN RAISE EXCEPTION 'job_number_invalid'; END IF;
  job_kind:=c->>'jobType';
  IF job_kind IS NULL OR job_kind NOT IN ('CASH','CREDIT','INSURANCE') OR (dept='Mechanical' AND job_kind='INSURANCE')
  THEN RAISE EXCEPTION 'job_save_invalid_type'; END IF;
  IF c->'received' IS DISTINCT FROM 'true' OR (job_kind='CREDIT' AND length(trim(coalesce(c->>'creditAccount',''))) NOT BETWEEN 1 AND 200)
  THEN RAISE EXCEPTION 'job_save_invalid_intake'; END IF;
  IF c ? 'intakeId' THEN
   SELECT * INTO intake FROM qa_b1.job_intake WHERE id=c->>'intakeId' AND department=dept AND job_intake.kind=job_kind FOR UPDATE;
   IF NOT FOUND OR intake.closed OR intake.job_id IS NOT NULL OR to_jsonb(intake.revision) IS DISTINCT FROM c->'intakeRevision'
   THEN RAISE EXCEPTION 'job_save_stale_intake'; END IF;
   details:=intake.details;
  ELSE
   details:=c->'details';
  END IF;
  IF job_kind='INSURANCE' AND (intake.id IS NULL OR intake.approval->'approved' IS DISTINCT FROM 'true' OR
    nullif(trim(intake.approval->>'reference'),'') IS NULL OR nullif(trim(details->>'insuranceCompany'),'') IS NULL)
  THEN RAISE EXCEPTION 'job_save_approval_required'; END IF;
  IF jsonb_typeof(details) IS DISTINCT FROM 'object' OR EXISTS (
    SELECT FROM unnest(ARRAY['make','model','reg','customer','mobile']) k
    WHERE jsonb_typeof(details->k) IS DISTINCT FROM 'string' OR length(trim(details->>k)) NOT BETWEEN 1 AND 200
  ) THEN RAISE EXCEPTION 'job_save_invalid_intake'; END IF;
  IF nullif(c->>'amount','') IS NOT NULL THEN
   IF c->>'amount' !~ '^[0-9]{1,12}([.][0-9]{1,3})?$' OR (c->>'amount')::numeric>1000000
   THEN RAISE EXCEPTION 'job_edit_invalid_amount'; END IF;
   amount:=(c->>'amount')::numeric;
  END IF;
  IF nullif(trim(details->>'year'),'') IS NOT NULL AND
     (trim(details->>'year') !~ '^[0-9]{4}$' OR trim(details->>'year') NOT BETWEEN '1900' AND '2100')
  THEN RAISE EXCEPTION 'job_save_invalid_intake'; END IF;
  IF length(regexp_replace(upper(coalesce(details->>'vin','')),'[^A-Z0-9]','','g'))>32
  THEN RAISE EXCEPTION 'job_save_invalid_intake'; END IF;
  next_job:=jsonb_build_object('no',target,'displayNumber',display,'department',dept,'workshopDepartment',dept,
    'make',trim(details->>'make'),'model',trim(details->>'model'),'vehicle',trim(details->>'make')||' '||trim(details->>'model'),
    'reg',upper(trim(details->>'reg')),'registrationKey',regexp_replace(upper(details->>'reg'),'[^A-Z0-9]','','g'),
    'customer',trim(details->>'customer'),'mobile',trim(details->>'mobile'),'jobType',job_kind,
    'status','Open','workflowStage','CREATED','editRevision',0,'createdBy',actor,'createdAt',qa_b1.clock_ms(),
    'year',trim(details->>'year'),'vin',regexp_replace(upper(details->>'vin'),'[^A-Z0-9]','','g'),
    'amount',amount,'workDescription',details->>'workDescription');
  IF intake.id IS NOT NULL THEN next_job:=next_job||jsonb_build_object('receptionNo',intake.id); END IF;
  IF job_kind='CREDIT' THEN next_job:=next_job||jsonb_build_object('creditAccount',trim(c->>'creditAccount')); END IF;
  IF job_kind='INSURANCE' THEN next_job:=next_job||jsonb_build_object('insuranceCompany',details->>'insuranceCompany',
    'approvalReference',intake.approval->>'reference'); END IF;
  INSERT INTO qa_b1.management_jobs(id,department,record,display_number) VALUES(target,dept,next_job,display);
  IF intake.id IS NOT NULL THEN
   UPDATE qa_b1.job_intake SET job_id=target,revision=revision+1 WHERE id=intake.id;
  END IF;
 ELSE
  target:=c->>'jobId';
  PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_job:'||target,0));
  PERFORM 1 FROM qa_b1.management_jobs WHERE id=target FOR UPDATE;
  ctx:=qa_b1.job_save_context(token,c);
  IF ctx ? 'receipt' THEN RETURN ctx->'receipt'; END IF;
  -- The edit validator sees no sessions. Compare precisely the inputs it
  -- depends on, ignoring timer progress flags in assignment rows.
  IF ctx->'actor' IS DISTINCT FROM expected->'actor' OR ctx->'job' IS DISTINCT FROM expected->'job'
    OR ctx->'assign' IS DISTINCT FROM expected->'assign'
  THEN RAISE EXCEPTION 'job_edit_conflict'; END IF;
  previous:=ctx->'job';
  next_job:=plan->'job';
  IF next_job->>'no' IS DISTINCT FROM target OR next_job->>'editRevision' IS NULL OR
    (next_job->>'editRevision')::bigint IS DISTINCT FROM coalesce((previous->>'editRevision')::bigint,0)+1 OR
    (dept='Mechanical' AND upper(coalesce(next_job->>'jobType','')) NOT IN ('CASH','CREDIT'))
  THEN RAISE EXCEPTION 'job_save_invalid_plan'; END IF;
  display:=c->>'expectedNumber';
  changes_number:=c->'edit' ? 'newJobNumber';
  IF changes_number THEN
   changed_number:=trim(c->'edit'->>'newJobNumber');
   IF ctx->'actor'->>'role'<>'Manager' OR c->'edit'->>'operation'<>'FULL_EDIT' OR
    c->'edit'->'numberChangeConfirmed' IS DISTINCT FROM 'true' OR changed_number IS NULL OR changed_number !~ '^[1-9][0-9]{0,9}$'
   THEN RAISE EXCEPTION 'job_save_number_change_forbidden'; END IF;
   display:=changed_number;
   next_job:=next_job||jsonb_build_object('displayNumber',display);
  END IF;
  IF c->'edit'->'patch' ? 'reg' THEN
   next_job:=next_job||jsonb_build_object('registrationKey',regexp_replace(upper(next_job->>'reg'),'[^A-Z0-9]','','g'));
  END IF;
  UPDATE qa_b1.management_jobs SET record=next_job,
    display_number=CASE WHEN changes_number THEN display ELSE display_number END WHERE id=target;
  allocations:=coalesce(plan->'allocations','[]');
  FOR update_row IN SELECT value FROM jsonb_array_elements(allocations) ORDER BY value->>'assignmentId' LOOP
   UPDATE qa_b1.assignment_records SET record=record||jsonb_build_object('suggested',update_row->'newMinutes'),
      record_revision=record_revision+1
   WHERE id=update_row->>'assignmentId' AND record->>'job'=target
     AND record->>'cancelled' IS DISTINCT FROM 'true' AND record->'suggested'=update_row->'oldMinutes';
   IF NOT FOUND THEN RAISE EXCEPTION 'job_edit_conflict'; END IF;
  END LOOP;
 END IF;
 reply:=jsonb_build_object('ok',true,'job',next_job,'jobId',target,'number',display);
 INSERT INTO qa_b1.job_save_history(request_id,job_id,actor_id,command,before_job,result,allocation_changes)
  VALUES(request,target,actor,c,previous,reply,allocations);
 RETURN reply;
EXCEPTION WHEN unique_violation THEN
 IF SQLERRM LIKE '%b6_job_number%' THEN RAISE EXCEPTION 'job_number_exists'; END IF;
 RAISE;
END $$;

-- Presentation keeps the stable job_no for timers and provides the current
-- display number only for cards already present in the B5 live projection.
CREATE FUNCTION qa_b1.job_card_live_snapshot(token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('rows',coalesce(jsonb_agg(
   r.row||jsonb_build_object('display_number',coalesce(j.display_number,r.row->>'job_no'))
   ORDER BY r.position),'[]'))
 FROM jsonb_array_elements(qa_b1.reporting_snapshot(token,'live')->'rows') WITH ORDINALITY r(row,position)
 LEFT JOIN qa_b1.management_jobs j ON j.id=r.row->>'job_no'
$$;

CREATE FUNCTION qa_b1.job_by_display_number(token text,dept text,number text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM qa_b1.job_save_actor(token,dept);
 RETURN (SELECT jsonb_build_object('jobId',id,'number',display_number,'job',record)
 FROM qa_b1.management_jobs WHERE display_number=upper(trim(number)) AND department=dept);
END $$;
REVOKE ALL ON qa_b1.job_intake,qa_b1.job_save_history FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION qa_b1.job_save_actor(text,text),qa_b1.job_save_context(text,jsonb),
 qa_b1.job_save_commit(text,jsonb,jsonb,jsonb),qa_b1.job_by_display_number(text,text,text),qa_b1.job_card_live_snapshot(text)
 FROM PUBLIC,anon,authenticated,service_role;
