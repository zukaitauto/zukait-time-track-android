-- QA only: synthetic fixtures; rollback on success or failure.
DO $t$
DECLARE a private.qa_timer_assignment_records%ROWTYPE; original jsonb; expected jsonb; outcome jsonb; uid text:=gen_random_uuid()::text; aid text:='qa-probe-a-'||uid; emp text:='qa-probe-e-'||uid; sid text:='qa-probe-s-'||uid; rid text:='qa-probe-r-'||uid;
BEGIN
 original:=private.qa_timer_read_compatible();
 BEGIN
 SELECT * INTO STRICT a FROM private.qa_timer_assignment_records LIMIT 1;
 expected:=a.record||jsonb_build_object('id',aid,'emp',emp,'job','qa-probe-job','completed',false,'cancelled',false);
 INSERT INTO private.qa_timer_assignment_records(id,source_revision,record,record_position,record_revision) SELECT aid,a.source_revision,expected,max(record_position)+1,1 FROM private.qa_timer_assignment_records;
 -- A paused prior session exercises the database Resume prerequisite.
 INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position,record_revision) SELECT sid||'-paused',a.source_revision,jsonb_build_object('id',sid||'-paused','emp',emp,'job','qa-probe-job','assignmentId',aid,'start',1000,'end',2000,'paused',true,'finished',false),max(record_position)+1,1 FROM private.qa_timer_session_records;
 SET LOCAL ROLE service_role;
 outcome:=public.qa_timer_start_validated_probe(emp,'qa-probe-job',aid,sid,rid,expected,12345,'probe-device');
 IF outcome->>'rolled_back' IS DISTINCT FROM 'true' OR outcome->'audit'->>'deviceId' IS DISTINCT FROM 'probe-device' OR (outcome->'audit'->>'clientAt')::numeric IS DISTINCT FROM 12345::numeric THEN RAISE EXCEPTION 'probe audit failed'; END IF;
 IF EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=sid) OR EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id=rid) OR NOT EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id=sid||'-paused' AND record->>'paused'='true') THEN RAISE EXCEPTION 'probe rollback failed'; END IF;
 BEGIN
 PERFORM public.qa_timer_start_validated_probe(emp,'qa-probe-job',aid,sid,rid,expected||'{"completed":true}'::jsonb,12345,'probe-device');
 RAISE EXCEPTION 'stale probe accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stale_assignment' THEN RAISE; END IF; END;
 RESET ROLE;
 RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
 IF private.qa_timer_read_compatible() IS DISTINCT FROM original OR (SELECT data FROM public.workshop_state WHERE id='main') IS DISTINCT FROM original THEN RAISE EXCEPTION 'fixture rollback failed'; END IF;
END $t$;
SELECT 'qa_probe_resume_prerequisite_audit_stale_assignment_rollback_passed' AS result;