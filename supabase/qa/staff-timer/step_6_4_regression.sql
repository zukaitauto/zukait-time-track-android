-- Run only against omqgkqknbdcnotabffek. Every fixture and injected trigger rolls back.
DO $t$
DECLARE original jsonb:=private.qa_timer_read_compatible(); before_rows jsonb;
 eid text:='qa64-'||gen_random_uuid(); aid text:=eid||'-a'; hid text:=eid||'-h'; sid text:=eid||'-s'; rid text:=eid||'-r';
 target jsonb; idle jsonb; holding jsonb; opens jsonb; holds jsonb; outcome jsonb; audit jsonb; actual jsonb; scenario text; expected_error text; r bigint; t bigint;
BEGIN
 SELECT revision INTO r FROM public.workshop_state WHERE id='main';
 FOREACH scenario IN ARRAY ARRAY['normal','resume','id001_start','auto_close','duplicate','stale_target','stale_idle_session','stale_idle_assignment','missing_target','completed_target','wrong_owner','productive_conflict','session_conflict','stale_source','future_waiting','partial_failure','unauthorized'] LOOP
 BEGIN
  target:=jsonb_build_object('id',aid,'emp',eid,'job','QA64-JC','completed',false,'cancelled',false,'rework',true,'metadata',jsonb_build_object('retain',1));
  holding:=jsonb_build_object('id',hid,'emp',eid,'job','ID001','completed',false,'reason','parts','metadata',jsonb_build_object('retain',2));
  idle:=jsonb_build_object('id',sid,'emp',eid,'job','ID001','assignmentId',hid,'start',1000,'end',null,'reason','parts','metadata',jsonb_build_object('retain',3));
  INSERT INTO private.qa_timer_assignment_records VALUES(aid,r,target,10001,1),(hid,r,holding,10002,1);
  IF scenario NOT IN ('normal','resume','id001_start') THEN
   INSERT INTO private.qa_timer_session_records VALUES(sid,r,idle,10001,1);
  END IF;
  IF scenario='resume' THEN INSERT INTO private.qa_timer_session_records VALUES(sid||'-paused',r,idle||jsonb_build_object('id',sid||'-paused','job','QA64-JC','assignmentId',aid,'end',2000,'paused',true,'finished',false),10002,1); END IF;
  IF scenario='auto_close' THEN
   INSERT INTO private.qa_timer_assignment_records VALUES(hid||'2',r,holding||jsonb_build_object('id',hid||'2'),10003,1);
   INSERT INTO private.qa_timer_session_records VALUES(sid||'2',r,idle||jsonb_build_object('id',sid||'2','assignmentId',hid||'2','start',2000),10003,1);
  END IF;
  IF scenario='id001_start' THEN target:=target||'{"job":"ID001"}'; UPDATE private.qa_timer_assignment_records SET record=target WHERE id=aid; END IF;
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO opens FROM private.qa_timer_session_records WHERE record->>'emp'=eid AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true';
  SELECT coalesce(jsonb_agg(record ORDER BY record_position,id),'[]') INTO holds FROM private.qa_timer_assignment_records WHERE record->>'emp'=eid AND record->>'job'='ID001' AND record->>'cancelled' IS DISTINCT FROM 'true';
  expected_error:=NULL;
  CASE scenario
   WHEN 'stale_target' THEN UPDATE private.qa_timer_assignment_records SET record=record||'{"reason":"changed"}' WHERE id=aid; expected_error:='stale_assignment';
   WHEN 'stale_idle_session' THEN UPDATE private.qa_timer_session_records SET record=record||'{"reason":"changed"}' WHERE id=sid; expected_error:='stale_waiting_records';
   WHEN 'stale_idle_assignment' THEN UPDATE private.qa_timer_assignment_records SET record=record||'{"reason":"changed"}' WHERE id=hid; expected_error:='stale_waiting_records';
   WHEN 'missing_target' THEN DELETE FROM private.qa_timer_assignment_records WHERE id=aid; expected_error:='assignment_not_open';
   WHEN 'completed_target' THEN UPDATE private.qa_timer_assignment_records SET record=record||'{"completed":true}' WHERE id=aid; expected_error:='assignment_not_open';
   WHEN 'wrong_owner' THEN UPDATE private.qa_timer_assignment_records SET record=record||'{"emp":"someone_else"}' WHERE id=aid; expected_error:='assignment_not_open';
   WHEN 'productive_conflict' THEN INSERT INTO private.qa_timer_session_records VALUES(sid||'-work',r,idle||jsonb_build_object('id',sid||'-work','job','OTHER'),10004,1); opens:=opens||jsonb_build_array(idle||jsonb_build_object('id',sid||'-work','job','OTHER')); expected_error:='employee_time_already_active';
   WHEN 'session_conflict' THEN INSERT INTO private.qa_timer_session_records VALUES(sid||'-new',r,idle||jsonb_build_object('id',sid||'-new','emp','unrelated','end',2000),10004,1); expected_error:='employee_time_session_id_conflict';
   WHEN 'stale_source' THEN UPDATE private.qa_timer_session_records SET source_revision=r-1 WHERE id=sid; expected_error:='stale_snapshot';
   WHEN 'future_waiting' THEN UPDATE private.qa_timer_session_records SET record=record||'{"start":9999999999999}' WHERE id=sid; opens:=jsonb_build_array(idle||'{"start":9999999999999}'); expected_error:='waiting_start_in_future';
   WHEN 'partial_failure' THEN
    -- This check fails at audit INSERT, after ID001 UPDATE and new session INSERT.
    EXECUTE format('ALTER TABLE private.qa_timer_audit_records ADD CONSTRAINT qa64_injected_failure CHECK (request_id <> %L)',rid);
    expected_error:='new row for relation "qa_timer_audit_records" violates check constraint "qa64_injected_failure"';
   ELSE NULL;
  END CASE;
  before_rows:=jsonb_build_array((SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM private.qa_timer_assignment_records x),(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM private.qa_timer_session_records x),(SELECT jsonb_agg(to_jsonb(x) ORDER BY request_id) FROM private.qa_timer_audit_records x));
  IF scenario='unauthorized' THEN
   BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.qa_timer_start_id001_validated_probe(eid,'QA64-JC',aid,sid||'-new',rid,target,opens,holds,123,'device');
    RAISE EXCEPTION 'unauthorized accepted';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RESET ROLE;
  ELSIF expected_error IS NOT NULL THEN
   BEGIN
    SET LOCAL ROLE service_role;
    PERFORM public.qa_timer_start_id001_validated_probe(eid,'QA64-JC',aid,sid||'-new',rid,target,opens,holds,123,'device');
    RAISE EXCEPTION 'unexpected acceptance %',scenario;
   EXCEPTION WHEN OTHERS THEN IF SQLERRM IS DISTINCT FROM expected_error THEN RAISE; END IF; END;
   RESET ROLE;
  ELSE
   SET LOCAL ROLE service_role;
   outcome:=public.qa_timer_start_id001_validated_probe(eid,target->>'job',aid,sid||'-new',rid,target,opens,holds,123,'device');
   RESET ROLE;
   audit:=outcome->'audit'; t:=(audit->>'serverAt')::bigint;
   IF outcome->>'rolled_back' IS DISTINCT FROM 'true' OR outcome->'session'->>'start' IS DISTINCT FROM t::text OR audit->>'clientAt'<>'123' OR audit->>'deviceId'<>'device' OR audit->>'emp'<>eid OR audit->>'id'<>rid THEN RAISE EXCEPTION 'audit/session mismatch %',scenario; END IF;
   IF scenario='id001_start' AND (outcome->'session'->>'idealCard'<>'true' OR audit->>'status'<>'ID001') THEN RAISE EXCEPTION 'ID001 start changed'; END IF;
   IF jsonb_array_length(opens)>0 THEN
    IF jsonb_array_length(outcome->'closed_sessions')<>jsonb_array_length(opens) OR jsonb_array_length(audit->'autoStoppedSessionIds')<>jsonb_array_length(opens) THEN RAISE EXCEPTION 'closed count'; END IF;
    FOR actual IN SELECT value FROM jsonb_array_elements(outcome->'closed_sessions') LOOP
     IF actual->>'end'<>t::text OR actual->>'serverFinishedAt'<>t::text OR actual->>'autoStoppedAt'<>t::text OR actual->>'finished'<>'true' OR actual->>'paused'<>'false' OR actual->'metadata' IS DISTINCT FROM idle->'metadata' OR actual->>'reason'<>'parts' OR (actual->>'start')::bigint>=t THEN RAISE EXCEPTION 'waiting metadata/time changed'; END IF;
    END LOOP;
    FOR actual IN SELECT value FROM jsonb_array_elements(outcome->'closed_assignments') LOOP
     IF actual->>'completedAt'<>t::text OR actual->>'completed'<>'true' OR actual->'metadata' IS DISTINCT FROM holding->'metadata' OR actual->>'reason'<>'parts' THEN RAISE EXCEPTION 'assignment metadata changed'; END IF;
    END LOOP;
   END IF;
   IF scenario='duplicate' THEN
    -- Commit inside this fixture subtransaction only, then retry and conflict.
    SET LOCAL ROLE service_role;
    audit:=private.qa_timer_start_id001_validated(eid,'QA64-JC',aid,sid||'-new',rid,target,opens,holds,123,'device');
    actual:=private.qa_timer_start_id001_validated(eid,'QA64-JC',aid,sid||'-new',rid,target,opens,holds,456,'changed');
    IF actual IS DISTINCT FROM audit THEN RAISE EXCEPTION 'duplicate changed receipt'; END IF;
    BEGIN
     PERFORM private.qa_timer_start_id001_validated(eid,'OTHER',aid,sid||'-new',rid,target,opens,holds,123,'device'); RAISE EXCEPTION 'conflict accepted';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
    RESET ROLE;
   END IF;
  END IF;
  IF scenario<>'duplicate' AND before_rows IS DISTINCT FROM jsonb_build_array((SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM private.qa_timer_assignment_records x),(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM private.qa_timer_session_records x),(SELECT jsonb_agg(to_jsonb(x) ORDER BY request_id) FROM private.qa_timer_audit_records x)) THEN RAISE EXCEPTION 'rollback changed rows %',scenario; END IF;
  RAISE NOTICE 'PASS %',scenario;
  RAISE EXCEPTION USING ERRCODE='ZX065',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'ZX065' THEN NULL;
 END;
 END LOOP;
 IF private.qa_timer_read_compatible() IS DISTINCT FROM original THEN RAISE EXCEPTION 'baseline changed'; END IF;
END $t$;
SELECT 'PASS: 17 Step 6.4 database scenarios, all fixtures rolled back' AS result;
