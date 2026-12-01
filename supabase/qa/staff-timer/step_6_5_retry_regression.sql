-- QA ONLY: synthetic test rows are rolled back.
DO $t$
DECLARE emp text:='qa65-emp-20261201b'; job text:='qa65-job-20261201b'; aid text:='qa65-assignment-20261201b'; sid text:='qa65-session-20261201b'; rid text:='qa65-request-20261201b'; a jsonb; r jsonb; prior jsonb; v bigint;
BEGIN
 SELECT revision INTO v FROM public.workshop_state WHERE id='main';
 a:=jsonb_build_object('id',aid,'emp',emp,'job',job,'completed',false,'cancelled',false);
 BEGIN
 INSERT INTO private.qa_timer_assignment_records(id,source_revision,record,record_position) SELECT aid,v,a,coalesce(max(record_position),0)+1 FROM private.qa_timer_assignment_records;
 BEGIN
 PERFORM private.qa_timer_step65_fixture_start(emp,job,aid,sid,rid,a||'{"completed":true}', '[]','[]',1000,'first');
 RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stale_assignment' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=rid) OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=sid) THEN RAISE EXCEPTION 'failed request persisted'; END IF;
 r:=private.qa_timer_step65_fixture_start(emp,job,aid,sid,rid,a,'[]','[]',2000,'retry');
 prior:=private.qa_timer_step65_fixture_start(emp,job,aid,sid,rid,a,'[]','[]',3000,'other-device');
 IF r IS DISTINCT FROM prior OR (r->>'clientAt')::numeric<>2000 THEN RAISE EXCEPTION 'retry changed receipt'; END IF;
 BEGIN PERFORM private.qa_timer_step65_fixture_start(emp,job,aid,sid||'-other',rid,a,'[]','[]',2000,'retry'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM private.qa_timer_step65_fixture_start(emp||'-other',job,aid,sid,rid,a,'[]','[]',2000,'retry'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request_conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM private.qa_timer_step65_fixture_start(emp,job,aid,sid||'-new',rid||'-new',a,jsonb_build_array((SELECT record FROM private.qa_timer_session_records WHERE id=sid)),'[]',2000,'retry'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'employee_time_already_active' THEN RAISE; END IF; END;
 BEGIN PERFORM private.qa_timer_step65_fixture_start('real-user',job,aid,sid,rid,a,'[]','[]',2000,'retry'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'qa65_fixture_only' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM private.qa_timer_session_records WHERE record->>'emp'=emp)<>1 OR (SELECT count(*) FROM private.qa_timer_audit_records WHERE record->>'emp'=emp)<>1 THEN RAISE EXCEPTION 'duplicate rows'; END IF;
 RAISE EXCEPTION USING ERRCODE='ZX065',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'ZX065' THEN NULL;
 END;
END $t$;
SELECT 'PASS' AS status, 'stale failure, retry, exact replay, conflicting session, cross-employee conflict, distinct-request active conflict, fixture guard, one session/receipt' AS coverage,
has_function_privilege('anon','private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)','execute') AS anon_exec,
has_function_privilege('authenticated','private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)','execute') AS auth_exec,
has_function_privilege('service_role','private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)','execute') AS service_exec;