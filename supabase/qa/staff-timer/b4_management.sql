-- QA-owner backend only. These synthetic bodyshop Job Cards supply the job
-- metadata required by the existing time-management rules. No snapshot writer.
CREATE TABLE qa_b1.management_jobs (
 id text PRIMARY KEY CHECK (id LIKE 'qa-b1-job-%'),
 department text NOT NULL,
 record jsonb NOT NULL CHECK (record ? 'no' AND record->>'no'=id)
);
CREATE SEQUENCE qa_b1.management_assignment_pos;
SELECT setval('qa_b1.management_assignment_pos',greatest(1,coalesce(max(record_position),0)+1),false)
 FROM qa_b1.assignment_records;
CREATE INDEX b4_employee_periods ON qa_b1.session_records ((record->>'emp'),id);
REVOKE ALL ON qa_b1.management_jobs,qa_b1.management_assignment_pos FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION qa_b1.management_context(token text,c jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE actor jsonb; j jsonb; receipt jsonb; people text[]:=array_remove(ARRAY[c->>'employeeId',c->>'targetEmployeeId'],NULL);
BEGIN
 SELECT jsonb_build_object('id',u.user_id,'role',u.role,'department',u.department,'name',u.display_name)
 INTO actor FROM public.staff_sessions s JOIN public.staff_credentials u ON u.user_id=s.user_id
 WHERE s.token_hash=token AND s.revoked_at IS NULL AND u.active AND NOT u.must_change;
 IF actor IS NULL OR actor->>'id' NOT LIKE 'qa-b4-%' OR actor->>'role' NOT IN ('Manager','Supervisor')
 THEN RAISE EXCEPTION 'time_permission_denied'; END IF;
 IF NOT (c ?& ARRAY['employeeId','job','operation','requestId']) OR c->>'employeeId' IS NULL OR
    EXISTS(SELECT FROM unnest(people) e WHERE e NOT LIKE 'qa-b1-emp-%') OR
    coalesce(c->>'requestId','') !~ '^tm-[a-zA-Z0-9-]{16,100}$' THEN RAISE EXCEPTION 'invalid_command'; END IF;
 IF c->>'operation' NOT IN ('ALLOCATE','REALLOCATE','CANCEL_UNSTARTED','ADD','REDUCE','CORRECT_SESSION','ADD_SESSION',
   'CANCEL_SESSION','REOPEN','LINK_ID001','REVERSE_ID001') OR (actor->>'role'<>'Manager' AND c->>'operation' IN
   ('CORRECT_SESSION','ADD_SESSION','CANCEL_SESSION','REOPEN','REVERSE_ID001')) THEN RAISE EXCEPTION 'time_permission_denied'; END IF;
 SELECT record INTO j FROM qa_b1.management_jobs WHERE id=c->>'job' AND department='Bodyshop';
 IF NOT FOUND THEN RAISE EXCEPTION 'department_scope'; END IF;
 SELECT record INTO receipt FROM qa_b1.audit_records WHERE request_id=c->>'requestId';
 IF FOUND THEN
  IF receipt->>'by' IS DISTINCT FROM actor->>'id' OR receipt->'command' IS DISTINCT FROM c THEN RAISE EXCEPTION 'time_request_reused'; END IF;
  RETURN jsonb_build_object('receipt',receipt);
 END IF;
 RETURN jsonb_build_object('actor',actor,'jobs',jsonb_build_array(j),'workshopHolidays',qa_b1.holidays(),
  'users',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',user_id,'role',role,'active',active,'department',department) ORDER BY user_id),'[]')
   FROM public.staff_credentials WHERE user_id=ANY(people)),
  'assign',(SELECT coalesce(jsonb_agg(record ORDER BY id),'[]') FROM qa_b1.assignment_records
   WHERE record->>'emp'=ANY(people) OR record->>'job'=c->>'job'),
  'sessions',(SELECT coalesce(jsonb_agg(record ORDER BY id),'[]') FROM qa_b1.session_records WHERE record->>'emp'=ANY(people)));
END $$;

-- Only the trusted adapter can supply a transition plan. No client role has
-- schema usage or execute. Re-read authority and input rows after taking the
-- same employee/request/job locks as the employee timer transactions.
CREATE FUNCTION qa_b1.management_commit(token text,c jsonb,expected jsonb,plan jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE people text[]:=array_remove(ARRAY[c->>'employeeId',c->>'targetEmployeeId'],NULL);
 e text; ctx jsonb; entry jsonb; row_data jsonb; receipt jsonb; all_done boolean; last_end bigint;
BEGIN
 PERFORM 1 FROM public.staff_sessions s JOIN public.staff_credentials u ON s.user_id=u.user_id
 WHERE s.token_hash=token FOR SHARE OF s,u;
 PERFORM 1 FROM public.staff_credentials WHERE user_id=ANY(people) ORDER BY user_id FOR SHARE;
 FOR e IN SELECT DISTINCT x FROM unnest(people) x ORDER BY x LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_employee:'||e,0));
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_request:'||(c->>'requestId'),0));
 PERFORM pg_advisory_xact_lock(hashtextextended('qa_b1_job:'||(c->>'job'),0));
 PERFORM 1 FROM qa_b1.management_jobs WHERE id=c->>'job' FOR SHARE;
 ctx:=qa_b1.management_context(token,c);
 IF ctx ? 'receipt' THEN RETURN ctx->'receipt'; END IF;
 IF ctx IS DISTINCT FROM expected THEN RAISE EXCEPTION 'management_rows_changed'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(plan->'assign') LOOP
  row_data:=entry->'after';
  IF (row_data->>'emp'=ANY(people)) IS NOT TRUE OR row_data->>'id' NOT LIKE 'qa-b1-assignment-%'
   OR row_data->>'job' NOT IN (c->>'job','ID001') THEN RAISE EXCEPTION 'assignment_scope'; END IF;
  IF entry->'before'='null' THEN
   INSERT INTO qa_b1.assignment_records(id,source_revision,record_position,record)
   VALUES(row_data->>'id',1,nextval('qa_b1.management_assignment_pos'),row_data);
  ELSE
   UPDATE qa_b1.assignment_records SET record=row_data,record_revision=record_revision+1
    WHERE id=row_data->>'id' AND record=entry->'before';
   IF NOT FOUND THEN RAISE EXCEPTION 'management_rows_changed'; END IF;
  END IF;
 END LOOP;
 FOR entry IN SELECT value FROM jsonb_array_elements(plan->'sessions') LOOP
  row_data:=entry->'after';
  IF row_data->>'emp' IS DISTINCT FROM c->>'employeeId' OR row_data->>'id' NOT LIKE 'qa-b1-session-%'
   OR row_data->>'job' NOT IN (c->>'job','ID001') THEN RAISE EXCEPTION 'period_scope'; END IF;
  IF entry->'before'='null' THEN
   INSERT INTO qa_b1.session_records(id,source_revision,record_position,record)
   VALUES(row_data->>'id',1,nextval('qa_b1.candidate_session_pos'),row_data);
  ELSE
   UPDATE qa_b1.session_records SET record=row_data,record_revision=record_revision+1
    WHERE id=row_data->>'id' AND record=entry->'before';
   IF NOT FOUND THEN RAISE EXCEPTION 'management_rows_changed'; END IF;
  END IF;
 END LOOP;
 IF c->>'operation' NOT IN ('LINK_ID001','REVERSE_ID001') THEN
  SELECT coalesce(bool_and(record->>'completed' IS NOT DISTINCT FROM 'true'),false),
    max((record->>'completedAt')::bigint) INTO all_done,last_end FROM qa_b1.assignment_records
   WHERE record->>'job'=c->>'job' AND record->>'cancelled' IS DISTINCT FROM 'true';
  INSERT INTO qa_b1.job_completion(job,status,completed_at) VALUES(c->>'job',CASE WHEN all_done THEN 'Completed' ELSE 'Open' END,
    CASE WHEN all_done THEN last_end END) ON CONFLICT(job) DO UPDATE SET status=excluded.status,completed_at=excluded.completed_at;
 END IF;
 receipt:=jsonb_build_object('id',c->>'requestId','by',ctx->'actor'->>'id','role',ctx->'actor'->>'role','type',c->>'operation',
  'emp',c->>'employeeId','job',c->>'job','command',c,'serverAt',qa_b1.clock_ms(),'confirmed',true,'changes',plan);
 INSERT INTO qa_b1.audit_records(request_id,source_revision,record_position,record)
 VALUES(c->>'requestId',1,nextval('qa_b1.candidate_audit_pos'),receipt);
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION qa_b1.management_context(text,jsonb),qa_b1.management_commit(text,jsonb,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
