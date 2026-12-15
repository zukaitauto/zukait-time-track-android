-- Run against isolated QA only. Each competing session rolls back.
\set ON_ERROR_STOP on
BEGIN;
SELECT revision AS rev FROM public.workshop_state WHERE id='main' \gset
SELECT user_id AS actor FROM public.staff_credentials WHERE active AND role='Employee' ORDER BY user_id LIMIT 1 \gset
SET LOCAL ROLE service_role;
SELECT public.zukait_commit_workshop_time_rows(:rev, :'actor','employee',jsonb_build_object('lastActions',jsonb_build_object(:'actor','qa-concurrency-probe'))) AS result \gset
SELECT (:'result'::jsonb->>'ok')='true' AS passed \gset
\if :passed
\else
\quit 1
\endif
SELECT pg_sleep(2);
ROLLBACK;
