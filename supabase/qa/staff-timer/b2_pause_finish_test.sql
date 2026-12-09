-- QA owner integration test. Set b2.run to a fresh UUID in each connection.
-- Prepend "helpers" to each phase. Commit phases separately. Run finish_a and
-- finish_b on separate connections, starting B while A holds the Job Card lock.
-- Always run cleanup with the same UUID.
-- phase: helpers
CREATE OR REPLACE FUNCTION pg_temp.bid(kind text, suffix text DEFAULT '') RETURNS text
LANGUAGE sql AS $$ SELECT 'qa-b1-'||kind||'-b2-'||current_setting('b2.run')::uuid::text||suffix $$;
CREATE OR REPLACE FUNCTION pg_temp.require(ok boolean, problem text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',problem; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.start_work(worker text, period text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT qa_b1.start_period(s.token_hash,pg_temp.bid('job'),a.id,pg_temp.bid('session',period),
  pg_temp.bid('request','start'||period),a.record,'[]','[]',111,'start device')
 FROM public.staff_sessions s JOIN qa_b1.assignment_records a ON a.record->>'emp'=s.user_id
 WHERE s.user_id=pg_temp.bid('emp',worker) AND a.id=pg_temp.bid('assignment',worker)
$$;
CREATE OR REPLACE FUNCTION pg_temp.stop_work(actor text, worker text, period text, action text,
 request text, retry boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $$
 SELECT qa_b1.stop_period(s.token_hash,pg_temp.bid('job'),a.id,p.id,pg_temp.bid('request',request),
  action,CASE WHEN retry THEN '{}'::jsonb ELSE p.record END,CASE WHEN retry THEN '{}'::jsonb ELSE a.record END,
  ' waiting for parts ',CASE WHEN retry THEN 999 ELSE 222 END,CASE WHEN retry THEN 'retry' ELSE 'stop device' END)
 FROM public.staff_sessions s,qa_b1.assignment_records a,qa_b1.session_records p
 WHERE s.user_id=pg_temp.bid('emp',actor) AND a.id=pg_temp.bid('assignment',worker)
 AND p.id=pg_temp.bid('session',period)
$$;
-- phase: setup
DO $$
DECLARE w text; a text; e text; role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM pg_temp.require(NOT has_schema_privilege(role_name,'qa_b1','USAGE') AND NOT has_function_privilege(
   role_name,'qa_b1.stop_period(text,text,text,text,text,text,jsonb,jsonb,text,double precision,text)','EXECUTE'),'role can call B2');
 END LOOP;
 FOREACH w IN ARRAY ARRAY['a','b','cancelled'] LOOP
  a:=pg_temp.bid('assignment',w); e:=pg_temp.bid('emp',w);
  INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position) VALUES
   (a,jsonb_build_object('id',a,'emp',e,'job',pg_temp.bid('job'),'cancelled',w='cancelled'),1,
    nextval('qa_b1.candidate_session_pos'));
  IF w='cancelled' THEN CONTINUE; END IF;
  INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
   VALUES(e,'B2 QA fixture','Employee','Mechanical',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
  INSERT INTO public.staff_sessions(user_id,token_hash)
   VALUES(e,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''));
  PERFORM pg_temp.require(pg_temp.start_work(w,w)->>'type'='START','B1 Start failed');
 END LOOP;
END $$;
-- phase: pause
DO $$
DECLARE r jsonb;
BEGIN
 BEGIN
  PERFORM pg_temp.stop_work('b','a','a','PAUSE','wrong');
  RAISE EXCEPTION 'accepted another employee assignment';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'assignment_not_owned' THEN RAISE; END IF; END;
 BEGIN
  PERFORM pg_temp.stop_work('b','b','a','FINISH','wrong');
  RAISE EXCEPTION 'accepted another employee session';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'session_not_owned' THEN RAISE; END IF; END;
 r:=pg_temp.stop_work('a','a','a','PAUSE','pause');
 PERFORM pg_temp.require(r->>'status'='Paused' AND r->>'emp'=pg_temp.bid('emp','a'),'invalid pause receipt');
 PERFORM pg_temp.require((SELECT record->>'completed' IS DISTINCT FROM 'true' FROM qa_b1.assignment_records
  WHERE id=pg_temp.bid('assignment','a')) AND NOT EXISTS(SELECT FROM qa_b1.job_completion WHERE job=pg_temp.bid('job')),'pause completed work');
END $$;
-- phase: recover_resume
DO $$
DECLARE prior jsonb; stopped jsonb; started jsonb; resumed jsonb;
BEGIN
 SELECT record INTO STRICT prior FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request','pause');
 SELECT record INTO STRICT stopped FROM qa_b1.session_records WHERE id=pg_temp.bid('session','a');
 SELECT record INTO STRICT started FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request','starta');
 PERFORM pg_temp.require(stopped->'start'=started->'serverAt' AND stopped->'end'=prior->'serverAt'
  AND (stopped->>'end')::bigint>(stopped->>'start')::bigint AND stopped->'serverPausedAt'=stopped->'end'
  AND stopped->>'pauseReason'='waiting for parts','pause duration or metadata mismatch');
 PERFORM pg_temp.require(prior=pg_temp.stop_work('a','a','a','PAUSE','pause',true),'lost Pause receipt');
 BEGIN
  PERFORM pg_temp.stop_work('a','a','a','FINISH','pause',true);
  RAISE EXCEPTION 'conflicting retry accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
 resumed:=pg_temp.start_work('a','resumed');
 PERFORM pg_temp.require(resumed->>'type'='START' AND (resumed->>'serverAt')::bigint >= (stopped->>'end')::bigint
  AND stopped=(SELECT record FROM qa_b1.session_records WHERE id=pg_temp.bid('session','a')),'Resume changed paused history');
END $$;
-- phase: rollback
DO $$
DECLARE original_session jsonb; original_assignment jsonb; broken text;
BEGIN
 SELECT to_jsonb(s) INTO STRICT original_session FROM qa_b1.session_records s WHERE id=pg_temp.bid('session','resumed');
 SELECT to_jsonb(a) INTO STRICT original_assignment FROM qa_b1.assignment_records a WHERE id=pg_temp.bid('assignment','a');
 BEGIN
  EXECUTE format('ALTER TABLE qa_b1.audit_records ADD CONSTRAINT b2_injected_failure CHECK(request_id<>%L)',pg_temp.bid('request','fail'));
  PERFORM pg_temp.stop_work('a','a','resumed','FINISH','fail');
  RAISE EXCEPTION 'missing failure';
 EXCEPTION WHEN check_violation THEN
  GET STACKED DIAGNOSTICS broken=CONSTRAINT_NAME;
  PERFORM pg_temp.require(broken='b2_injected_failure','unexpected failure');
 END;
 PERFORM pg_temp.require(original_session=(SELECT to_jsonb(s) FROM qa_b1.session_records s WHERE id=pg_temp.bid('session','resumed'))
  AND original_assignment=(SELECT to_jsonb(a) FROM qa_b1.assignment_records a WHERE id=pg_temp.bid('assignment','a'))
  AND NOT EXISTS(SELECT FROM qa_b1.job_completion WHERE job=pg_temp.bid('job'))
  AND NOT EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request','fail')),'partial Finish survived');
END $$;
-- phase: finish_a
SELECT pg_temp.require(pg_temp.stop_work('a','a','resumed','FINISH','finish_a')->>'status'='Available','first Finish failed');
SELECT pg_temp.require((SELECT status='Open' AND completed_at IS NULL FROM qa_b1.job_completion WHERE job=pg_temp.bid('job')),'premature Job Card completion');
-- Require a second backend to block on this exact Job Card before releasing A.
DO $$
DECLARE lock_key bigint:=hashtextextended('qa_b1_job:'||pg_temp.bid('job'),0);
 deadline timestamptz:=clock_timestamp()+interval '25 seconds';
BEGIN
 LOOP
  EXIT WHEN EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objsubid=1
   AND classid::bigint=((lock_key>>32)&4294967295) AND objid::bigint=(lock_key&4294967295)
   AND pg_backend_pid()=ANY(pg_blocking_pids(pid)));
  IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'no concurrent Finish on this Job Card'; END IF;
  PERFORM pg_sleep(0.05);
 END LOOP;
END $$;
-- phase: finish_b
SELECT pg_temp.require(pg_temp.stop_work('b','b','b','FINISH','finish_b')->>'status'='Available','second Finish failed');
-- phase: verify
DO $$
DECLARE w text; period text; receipt jsonb; started jsonb; stopped jsonb;
BEGIN
 FOREACH w IN ARRAY ARRAY['a','b'] LOOP
  period:=CASE WHEN w='a' THEN 'resumed' ELSE 'b' END;
  SELECT record INTO STRICT receipt FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request','finish_'||w);
  PERFORM pg_temp.require(receipt=pg_temp.stop_work(w,w,period,'FINISH','finish_'||w,true) AND receipt->>'deviceId'='stop device','lost Finish receipt');
  SELECT record INTO STRICT started FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request','start'||period);
  SELECT record INTO STRICT stopped FROM qa_b1.session_records WHERE id=pg_temp.bid('session',period);
  PERFORM pg_temp.require(stopped->'start'=started->'serverAt' AND stopped->'end'=receipt->'serverAt'
   AND stopped->'end'=stopped->'serverFinishedAt' AND stopped->>'finished'='true'
   AND (stopped->>'end')::bigint>(stopped->>'start')::bigint,'Finish duration mismatch');
  PERFORM pg_temp.require((SELECT record->'completedAt'=receipt->'serverAt' AND record->>'completed'='true'
   FROM qa_b1.assignment_records WHERE id=pg_temp.bid('assignment',w)),'assignment completion mismatch');
 END LOOP;
 PERFORM pg_temp.require((SELECT status='Completed' AND completed_at=(
  SELECT max((record->>'completedAt')::bigint) FROM qa_b1.assignment_records WHERE record->>'job'=pg_temp.bid('job'))
  FROM qa_b1.job_completion WHERE job=pg_temp.bid('job')),'final Job Card mismatch');
 PERFORM pg_temp.require((SELECT count(*)=6 FROM qa_b1.audit_records WHERE record->>'job'=pg_temp.bid('job'))
  AND (SELECT count(*)=3 FROM qa_b1.session_records WHERE record->>'job'=pg_temp.bid('job')),'extra audits or periods');
END $$;
-- phase: cleanup
DELETE FROM qa_b1.audit_records WHERE record->>'job'=pg_temp.bid('job');
DELETE FROM qa_b1.session_records WHERE record->>'job'=pg_temp.bid('job');
DELETE FROM qa_b1.assignment_records WHERE record->>'job'=pg_temp.bid('job');
DELETE FROM qa_b1.job_completion WHERE job=pg_temp.bid('job');
DELETE FROM public.staff_sessions WHERE user_id IN (pg_temp.bid('emp','a'),pg_temp.bid('emp','b'));
DELETE FROM public.staff_credentials WHERE user_id IN (pg_temp.bid('emp','a'),pg_temp.bid('emp','b'));
