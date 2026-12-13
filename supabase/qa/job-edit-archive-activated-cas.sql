-- Disposable PostgreSQL only. Never execute on shared QA or production.
BEGIN;
-- Create the staff authority record before projecting synthetic live status.
INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
VALUES('QA-CAS-EMP','QA Employee','Employee','DENTING','synthetic-only','synthetic-only',true,false);
\i supabase/qa/job-edits-synthetic-fixture.sql
INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
SELECT 999999999999002,position,payload->>'job',payload FROM qa_job_edits_fixture WHERE position<=8230;
-- Seed a synthetic activated state in this disposable transaction only.
-- The guard remains enabled throughout all subsequent writes.
ALTER TABLE public.workshop_state DISABLE TRIGGER zukait_job_edit_archive_assertion;
UPDATE public.workshop_state SET data=private.preview_compact_job_edit_archive(
 jsonb_set(data-'jobEditArchive','{jobEdits}',(SELECT jsonb_agg(payload ORDER BY position) FROM qa_job_edits_fixture)),999999999999002)
 WHERE id='main';
ALTER TABLE public.workshop_state ENABLE TRIGGER zukait_job_edit_archive_assertion;
DO $test$
DECLARE s public.workshop_state; cur public.workshop_state; original jsonb; candidate jsonb; result jsonb; entry jsonb:='{"job":"QA-CAS","operation":"JOB_CARD_EDIT","by":"QA","at":1}'; k text;
BEGIN
 SELECT * INTO STRICT s FROM public.workshop_state WHERE id='main';
 original:=private.expand_job_edit_archive(s.data);
 IF jsonb_array_length(original->'jobEdits')<>13971 THEN RAISE EXCEPTION 'fixture incorrect'; END IF;
 -- Exercise authoritative CAS, not just the normalization helper.
 FOREACH k IN ARRAY ARRAY['jobs','users','assign','sessions','qc','checklists'] LOOP
  SELECT * INTO STRICT cur FROM public.workshop_state WHERE id='main';
  candidate:=jsonb_set(cur.data,ARRAY[k],CASE k
   WHEN 'jobs' THEN '[{"no":"QA-CAS","jobType":"CASH","status":"Open","synthetic":true}]'::jsonb
   WHEN 'users' THEN '[{"id":"QA-CAS-EMP","name":"QA Employee","role":"Employee","department":"DENTING","synthetic":true}]'::jsonb
   WHEN 'assign' THEN '[{"id":"QA-CAS-A","job":"QA-CAS","emp":"QA-CAS-EMP","suggested":10,"completed":false,"synthetic":true}]'::jsonb
   WHEN 'sessions' THEN '[{"id":"QA-CAS-S","assignmentId":"QA-CAS-A","job":"QA-CAS","emp":"QA-CAS-EMP","start":1000,"end":2000,"synthetic":true}]'::jsonb
   ELSE '[{"synthetic":true}]'::jsonb END);
  result:=public.zukait_commit_workshop_state_v2(cur.revision,candidate,'QA-CAS','[]');
  IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CAS rejected %: %',k,result; END IF;
  IF (SELECT data FROM public.workshop_state WHERE id='main') IS DISTINCT FROM candidate THEN RAISE EXCEPTION 'CAS lost update %',k; END IF;
 END LOOP;
 SELECT * INTO STRICT cur FROM public.workshop_state WHERE id='main';
 result:=public.zukait_commit_workshop_state_v2(s.revision,s.data,'QA-stale','[]');
 IF result->>'code' IS DISTINCT FROM 'conflict' OR (SELECT data FROM public.workshop_state WHERE id='main') IS DISTINCT FROM cur.data THEN RAISE EXCEPTION 'stale save not rejected'; END IF;
 candidate:=jsonb_set(private.expand_job_edit_archive(cur.data),'{jobEdits}',(original->'jobEdits')||jsonb_build_array(entry));
 result:=public.zukait_commit_workshop_state_v2(cur.revision,candidate,'QA-legacy','[]');
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'legacy append rejected %',result; END IF;
 SELECT * INTO STRICT cur FROM public.workshop_state WHERE id='main';
 IF private.expand_job_edit_archive(cur.data) IS DISTINCT FROM candidate OR jsonb_array_length(cur.data->'jobEdits')<>5742 THEN RAISE EXCEPTION 'legacy append or compact preservation failed'; END IF;
 BEGIN
  PERFORM public.zukait_commit_workshop_state_v2(cur.revision,jsonb_set(cur.data,'{jobEdits,0}','{}'),'QA-tamper','[]');
  RAISE EXCEPTION 'tamper accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'job_edit_archive_refresh_required' THEN RAISE; END IF; END;
 IF (SELECT data FROM public.workshop_state WHERE id='main') IS DISTINCT FROM cur.data THEN RAISE EXCEPTION 'rejected write changed state'; END IF;
 IF (SELECT count(*) FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=999999999999002)<>8230 THEN RAISE EXCEPTION 'baseline changed'; END IF;
 RAISE NOTICE 'PASS activated archive CAS: six unrelated writes, stale CAS rejection, legacy append, exact recovery, tamper rejection and baseline preservation';
END $test$;
ROLLBACK;
