DO $t$
DECLARE a jsonb; s jsonb; n int;
BEGIN
 SELECT count(*) INTO n FROM private.qa_timer_audit_records WHERE request_id LIKE 'qa65-request-%';
 IF n<>3 THEN RAISE EXCEPTION 'expected 3 persisted receipts, got %',n; END IF;
 FOR a IN SELECT record FROM private.qa_timer_audit_records WHERE request_id LIKE 'qa65-request-%' LOOP
  SELECT record INTO STRICT s FROM private.qa_timer_session_records WHERE id=a->>'sessionId';
  IF s->>'start' IS DISTINCT FROM a->>'serverAt' THEN RAISE EXCEPTION 'productive start mismatch'; END IF;
  IF (SELECT count(*) FROM private.qa_timer_session_records WHERE record->>'emp'=a->>'emp' AND record->>'job'<>'ID001')<>1 THEN RAISE EXCEPTION 'duplicate productive period'; END IF;
  IF EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE record->>'emp'=a->>'emp' AND record->>'job'='ID001' AND
   (record->>'end' IS DISTINCT FROM s->>'start' OR record_revision<>2 OR record->>'start'<>'1000' OR record->>'reason'<>'parts' OR record->'metadata'<>'{"preserve":3}'::jsonb)) THEN RAISE EXCEPTION 'waiting session mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM private.qa_timer_assignment_records WHERE record->>'emp'=a->>'emp' AND record->>'job'='ID001' AND
   (record->>'completed'<>'true' OR record->>'completedAt' IS DISTINCT FROM s->>'start' OR record_revision<>2 OR record->'metadata'<>'{"preserve":2}'::jsonb)) THEN RAISE EXCEPTION 'waiting assignment mismatch'; END IF;
 END LOOP;
END $t$;
SELECT jsonb_build_object(
 'status','PASS','receipts',(SELECT jsonb_agg(to_jsonb(t) ORDER BY request_id) FROM private.qa_timer_audit_records t WHERE request_id LIKE 'qa65-request-%'),
 'sessions',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM private.qa_timer_session_records t WHERE id LIKE 'qa65-session-%'),
 'assignments',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM private.qa_timer_assignment_records t WHERE id LIKE 'qa65-assignment-%'),
 'gate_enabled',public.qa65_http_enabled(),
 'permissions',(SELECT jsonb_agg(jsonb_build_object('role',r,'function',f,'execute',has_function_privilege(r,f,'EXECUTE'))) FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN unnest(ARRAY[
 'public.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)',
 'private.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)',
 'private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text)']) f)
) evidence;