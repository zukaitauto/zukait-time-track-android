-- Use the same fresh UUID in b3.run for each phase; prepend helpers per connection.
-- Schedule worker once in QA, then run manual from a separate backend when the
-- worker holds the employee lock. Empty app traffic suffices for the idle employee.
-- phase: helpers
CREATE OR REPLACE FUNCTION pg_temp.bid(kind text,suffix text DEFAULT '') RETURNS text LANGUAGE sql AS
 $$ SELECT 'qa-b1-'||kind||'-b3-'||current_setting('b3.run')::uuid::text||suffix $$;
CREATE OR REPLACE FUNCTION pg_temp.require(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS
 $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',msg; END IF; END $$;
-- phase: setup
DO $$
DECLARE k text; emp text; job text; start_at bigint;
BEGIN
 FOREACH k IN ARRAY ARRAY['work','idle'] LOOP
  emp:=pg_temp.bid('emp',k);
  job:=CASE WHEN k='idle' THEN 'ID001' ELSE pg_temp.bid('job') END;
  start_at:=extract(epoch FROM (CASE WHEN k='idle' THEN timestamptz '2026-12-02 18:30+04' ELSE timestamptz '2026-12-02 12:30+04' END))*1000;
  INSERT INTO qa_b1.assignment_records(id,source_revision,record_position,record) VALUES(pg_temp.bid('assignment',k),1,
   nextval('qa_b1.candidate_session_pos'),jsonb_build_object('id',pg_temp.bid('assignment',k),'job',job,'emp',emp));
  INSERT INTO qa_b1.session_records(id,source_revision,record_position,record) VALUES(pg_temp.bid('session',k),1,
   nextval('qa_b1.candidate_session_pos'),jsonb_build_object('id',pg_temp.bid('session',k),'job',job,'emp',emp,
   'assignmentId',pg_temp.bid('assignment',k),'start',start_at,'end',null));
 END LOOP;
 INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
 VALUES(pg_temp.bid('emp','work'),'B3 QA race','Employee','Mechanical',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
 INSERT INTO public.staff_sessions(token_hash,user_id) VALUES(gen_random_uuid()::text,pg_temp.bid('emp','work'));
END $$;
-- phase: worker
SELECT pg_temp.require(qa_b1.run_duty_end()=2,'closed-app worker missed a period');
DO $$
DECLARE k bigint:=hashtextextended('qa_b1_employee:'||pg_temp.bid('emp','work'),0);
 deadline timestamptz:=clock_timestamp()+interval '30 seconds';
BEGIN
 LOOP
  EXIT WHEN EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objsubid=1
   AND classid::bigint=((k>>32)&4294967295) AND objid::bigint=(k&4294967295)
   AND pg_backend_pid()=ANY(pg_blocking_pids(pid)));
  IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'manual action did not overlap worker'; END IF;
  PERFORM pg_sleep(0.05);
 END LOOP;
END $$;
-- phase: manual
DO $$
DECLARE r jsonb;
BEGIN
 SELECT qa_b1.stop_period(t.token_hash,pg_temp.bid('job'),a.id,s.id,pg_temp.bid('request'),'PAUSE',s.record,a.record,
  'manual',123,'device') INTO STRICT r FROM public.staff_sessions t,qa_b1.session_records s,qa_b1.assignment_records a
  WHERE t.user_id=pg_temp.bid('emp','work') AND s.id=pg_temp.bid('session','work') AND a.id=pg_temp.bid('assignment','work');
 RAISE EXCEPTION 'stale Pause accepted';
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'stale_records' THEN RAISE; END IF;
END $$;
-- phase: verify
DO $$
DECLARE k text; s jsonb; boundary bigint;
BEGIN
 FOREACH k IN ARRAY ARRAY['work','idle'] LOOP
  SELECT record INTO STRICT s FROM qa_b1.session_records WHERE id=pg_temp.bid('session',k);
  boundary:=extract(epoch FROM (CASE WHEN k='idle' THEN timestamptz '2026-12-02 19:00+04' ELSE timestamptz '2026-12-02 13:00+04' END))*1000;
  PERFORM pg_temp.require((s->>'end')::bigint=boundary AND (s->>'end')::bigint-(s->>'start')::bigint=1800000
   AND (s->>'finished')::boolean=(k='idle') AND (s->>'paused')::boolean=(k='work'),'incorrect boundary');
  PERFORM pg_temp.require((SELECT count(*)=1 FROM qa_b1.audit_records WHERE record->>'sessionId'=s->>'id'
   AND (record->>'serverAt')::bigint=boundary),'missing or duplicate receipt');
  PERFORM pg_temp.require((SELECT count(*)=1 FROM qa_b1.session_records WHERE record->>'emp'=pg_temp.bid('emp',k)),'duplicate session');
 END LOOP;
 PERFORM pg_temp.require(qa_b1.run_duty_end()=0 AND NOT EXISTS(SELECT FROM qa_b1.audit_records WHERE request_id=pg_temp.bid('request')),'unexpected retry mutation');
END $$;
-- phase: cleanup
DELETE FROM qa_b1.audit_records WHERE record->>'emp' IN (pg_temp.bid('emp','work'),pg_temp.bid('emp','idle'));
DELETE FROM qa_b1.session_records WHERE record->>'emp' IN (pg_temp.bid('emp','work'),pg_temp.bid('emp','idle'));
DELETE FROM qa_b1.assignment_records WHERE record->>'emp' IN (pg_temp.bid('emp','work'),pg_temp.bid('emp','idle'));
DELETE FROM public.staff_sessions WHERE user_id=pg_temp.bid('emp','work');
DELETE FROM public.staff_credentials WHERE user_id=pg_temp.bid('emp','work');
