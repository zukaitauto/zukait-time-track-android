-- QA candidate only. Run inside a transaction; do not enable in production.
-- Preserve existing function definitions, ACLs and active-employee deletion guards.
BEGIN;
DO $patch$
DECLARE f text; original text; revised text; sig regprocedure;
DECLARE old_pred text; new_pred text;
BEGIN
sig := 'private.commit_workshop_time_changes(bigint,jsonb,text,jsonb)'::regprocedure;
original := pg_get_functiondef(sig);
IF original NOT LIKE '%sc.active%' OR original NOT LIKE '%sc.role%' THEN RAISE EXCEPTION 'active employee protection missing'; END IF;
old_pred := 'row(workshop_live_status.employee_name, workshop_live_status.department, workshop_live_status.status, workshop_live_status.job_no, workshop_live_status.assignment_id, workshop_live_status.session_id, workshop_live_status.session_start, workshop_live_status.suggested_minutes, workshop_live_status.vehicle, workshop_live_status.registration, workshop_live_status.overtime, workshop_live_status.state_revision, workshop_live_status.updated_by)';
-- Match the complete existing predicate using whitespace-insensitive regex.
new_pred := 'where (current_setting(''zukait.selective_timer_write'',true) IS DISTINCT FROM ''on'' AND (\1)) OR workshop_live_status.state_revision IS NULL OR workshop_live_status.state_revision < 1 OR workshop_live_status.state_revision > excluded.state_revision OR row(workshop_live_status.employee_name, workshop_live_status.department, workshop_live_status.status, workshop_live_status.job_no, workshop_live_status.assignment_id, workshop_live_status.session_id, workshop_live_status.session_start, workshop_live_status.suggested_minutes, workshop_live_status.vehicle, workshop_live_status.registration, workshop_live_status.overtime) IS DISTINCT FROM row(excluded.employee_name, excluded.department, excluded.status, excluded.job_no, excluded.assignment_id, excluded.session_id, excluded.session_start, excluded.suggested_minutes, excluded.vehicle, excluded.registration, excluded.overtime)';
revised := regexp_replace(original, 'where[[:space:]]+(row\(workshop_live_status\.[^;]+?is distinct from row\(excluded\.[^;]+?\));', new_pred || ';', 'i');
IF revised = original THEN RAISE EXCEPTION 'writer predicate mismatch'; END IF;
EXECUTE revised;
sig := 'public.zukait_refresh_live_status_from_state(jsonb,bigint,text)'::regprocedure;
original := pg_get_functiondef(sig);
IF original NOT LIKE '%sc.active%' OR original NOT LIKE '%sc.role%' THEN RAISE EXCEPTION 'refresh deletion guard missing'; END IF;
revised := replace(original, 'updated_by = excluded.updated_by;', 'updated_by = excluded.updated_by WHERE current_setting(''zukait.selective_timer_write'',true) IS DISTINCT FROM ''on'' OR workshop_live_status.state_revision IS NULL OR workshop_live_status.state_revision < 1 OR workshop_live_status.state_revision > excluded.state_revision OR row(workshop_live_status.employee_name, workshop_live_status.department, workshop_live_status.status, workshop_live_status.job_no, workshop_live_status.assignment_id, workshop_live_status.session_id, workshop_live_status.session_start, workshop_live_status.suggested_minutes, workshop_live_status.vehicle, workshop_live_status.registration, workshop_live_status.overtime) IS DISTINCT FROM row(excluded.employee_name, excluded.department, excluded.status, excluded.job_no, excluded.assignment_id, excluded.session_id, excluded.session_start, excluded.suggested_minutes, excluded.vehicle, excluded.registration, excluded.overtime);');
IF revised = original THEN RAISE EXCEPTION 'refresh predicate mismatch'; END IF;
EXECUTE revised;
END
$patch$;
-- Deliberately rollback: installation and activation require real timer parity tests.
ROLLBACK;
