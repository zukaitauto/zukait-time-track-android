DO $t$
BEGIN
 IF EXISTS(SELECT 1 FROM private.qa_timer_audit_records WHERE request_id LIKE 'qa65-request-%-failure')
 OR EXISTS(SELECT 1 FROM private.qa_timer_session_records WHERE id LIKE 'qa65-session-%-failure')
 THEN RAISE EXCEPTION 'failed request persisted'; END IF;
 IF (SELECT count(*) FROM private.qa_timer_audit_records WHERE request_id LIKE 'qa65-request-%')<>2 THEN RAISE EXCEPTION 'expected exactly 2 receipts before repair'; END IF;
 IF (SELECT count(*) FROM private.qa_timer_session_records WHERE id LIKE 'qa65-session-%-failure-idle0' AND record_revision=1 AND record->>'end' IS NULL AND record->>'start'='4102444800000')<>1 THEN RAISE EXCEPTION 'failed request changed waiting'; END IF;
END $t$;
SELECT 'PASS failed request left no new session/receipt and waiting remained unchanged' status;