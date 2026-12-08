-- =============================================================================
-- B8 DUPLICATE RECOVERY TEST
-- Synthetic employee regression test for b8_employee timer function
-- Use: corrected GitHub function within BEGIN/ROLLBACK transaction
-- =============================================================================

BEGIN;

-- 1. Create BRAND NEW synthetic employee (never used before, b8- pattern)
INSERT INTO public.staff_credentials (user_id, display_name, role, department, active, must_change, password_hash, password_salt, password_iterations)
VALUES ('qa-b1-emp-b8-regression', 'B8 Regression Test', 'Employee', 'RegressionDept', true, false, 'hashed_password', 'salt', 210000);

INSERT INTO public.staff_sessions (user_id, token_hash, revoked_at)
VALUES ('qa-b1-emp-b8-regression', 'token-b8-regression-001', NULL);

-- 2. Open assignment record (not completed, not cancelled)
INSERT INTO qa_b1.assignment_records (id, record, record_position, record_revision, source_revision)
VALUES ('qa-b1-assignment-b8-regression',
    jsonb_build_object('emp', 'qa-b1-emp-b8-regression', 'job', 'qa-b1-job-b8-regression', 'completed', false, 'cancelled', false),
    1, 1, 1);

-- 3. STEP 1: FIRST START (should be duplicate=false - first session ever)
--    Exact original START payload from test history
SELECT 'STEP1:START' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s1-start", "event_type": "START", "new_session_id": "s1", "client_time": "1000", "device_id": "dev-001"}'::jsonb) AS s1_start_result;

-- 4. STEP 2: PAUSE after first START
--    Exact original PAUSE payload from test history
SELECT 'STEP2:PAUSE' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s2-pause", "event_type": "PAUSE", "session_id": "qa-b1-session-b8-s1", "client_time": "2000", "device_id": "dev-001"}'::jsonb) AS s2_pause_result;

-- 5. STEP 3: Second START (resume after PAUSE)
--    Exact original RESUME payload from test history
SELECT 'STEP3:RESUME' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s3-resume", "event_type": "START", "new_session_id": "s3", "client_time": "3000", "device_id": "dev-001"}'::jsonb) AS s3_resume_result;

-- 6. STEP 4: FINISH after resume
--    Exact original FINISH payload from test history
SELECT 'STEP4:FINISH' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s4-finish", "event_type": "FINISH", "session_id": "qa-b1-session-b8-s3", "client_time": "4000", "device_id": "dev-001"}'::jsonb) AS s4_finish_result;

-- 7. STEP 5: REPLAY original START payload (exact original, should be duplicate=true)
--    Uses exact original action_id and session_id from earlier test session
SELECT 'STEP5:REPLAY START' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s1-start", "event_type": "START", "new_session_id": "s1", "client_time": "1000", "device_id": "dev-001"}'::jsonb) AS replay_s1_start_result;

-- 7b. ASSERTIONS for REPLAY START:
--   - status = 'Available'
--   - duplicate = true
--   - audit_id = 'b8-regression-s1-start' (original preserved)
--   - server_revision = same as s4_finish_result (invariant)
--   - session_count unchanged or predictable

-- 8. STEP 6: REPLAY original PAUSE payload (exact original, should be duplicate=true)
--    Uses exact original action_id and session_id from earlier test session
SELECT 'STEP6:REPLAY PAUSE' AS test_phase;
SELECT public.zukait_qa_b8_employee_time('token-b8-regression-001'::text,
    '{"job": "qa-b1-job-b8-regression", "assignment_id": "qa-b1-assignment-b8-regression", "action_id": "b8-regression-s2-pause", "event_type": "PAUSE", "session_id": "qa-b1-session-b8-s1", "client_time": "2000", "device_id": "dev-001"}'::jsonb) AS replay_s2_pause_result;

-- 8b. ASSERTIONS for REPLAY PAUSE:
--   - status = 'Available'
--   - duplicate = true
--   - audit_id = 'b8-regression-s2-pause' (original preserved)
--   - server_revision = same as replay_s1_start (invariant)
--   - session_count predictable

-- 9. VERIFICATION: Count sessions and audits BEFORE ROLLBACK
SELECT 'VERIFICATION_BEFORE' AS test_phase;
SELECT 'session_count_before:' AS metric, COUNT(*) AS value FROM qa_b1.session_records;
SELECT 'audit_count_before:' AS metric, COUNT(*) AS value FROM qa_b1.audit_records;

-- 10. ROLLBACK: restore clean state (no permanent changes)
ROLLBACK;

-- 10b. VERIFICATION AFTER ROLLBACK: should be zero
SELECT 'VERIFICATION_AFTER' AS test_phase;
SELECT 'employee_count_after:' AS metric, COUNT(*) AS value FROM public.staff_credentials WHERE user_id = 'qa-b1-emp-b8-regression';
SELECT 'session_count_after:' AS metric, COUNT(*) AS value FROM qa_b1.session_records;
SELECT 'audit_count_after:' AS metric, COUNT(*) AS value FROM qa_b1.audit_records;
SELECT 'assignment_count_after:' AS metric, COUNT(*) AS value FROM qa_b1.assignment_records;

-- 11. Clean up any residual synthetic employee
DELETE FROM public.staff_credentials WHERE user_id = 'qa-b1-emp-b8-regression';
DELETE FROM public.staff_sessions WHERE user_id = 'qa-b1-emp-b8-regression';
DELETE FROM qa_b1.session_records WHERE id LIKE 'qa-b1-session-b8%';
DELETE FROM qa_b1.assignment_records WHERE id = 'qa-b1-assignment-b8-regression';
DELETE FROM qa_b1.audit_records WHERE request_id LIKE 'b8-regression%';

END;