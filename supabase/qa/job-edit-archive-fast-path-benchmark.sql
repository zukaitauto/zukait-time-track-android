-- Run after fixture in a separate transaction; rollback afterwards.
INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
SELECT 999999999999001,position,payload->>'job',payload FROM qa_job_edits_fixture WHERE position<=8230;
CREATE TEMP TABLE qa_bench(mode text, operation text, ms double precision);
CREATE TEMP TABLE qa_states(mode text primary key,data jsonb);
INSERT INTO qa_states SELECT 'full',jsonb_set(data-'jobEditArchive','{jobEdits}',(SELECT jsonb_agg(payload ORDER BY position) FROM qa_job_edits_fixture)) FROM public.workshop_state WHERE id='main';
INSERT INTO qa_states SELECT 'compact',private.preview_compact_job_edit_archive(data,999999999999001) FROM qa_states WHERE mode='full';
DO $$ DECLARE d text; fast text:=' IF p_candidate->''jobEditArchive'' = marker AND incoming = old_tail THEN RETURN p_candidate; END IF;'; BEGIN
SELECT pg_get_functiondef('private.normalize_job_edit_archive_candidate(jsonb,jsonb)'::regprocedure) INTO d;
IF position(fast in d)=0 THEN RAISE EXCEPTION 'patch missing'; END IF;
d:=replace(d,'private.normalize_job_edit_archive_candidate(','pg_temp.qa_old_normalize('); EXECUTE replace(d,fast,''); END $$;
DO $$ DECLARE i int;m text;s jsonb;x jsonb;y jsonb;t timestamptz;n bigint; BEGIN
FOR i IN 1..10 LOOP
FOREACH m IN ARRAY ARRAY['full','compact'] LOOP
t:=clock_timestamp(); SELECT data INTO s FROM qa_states WHERE mode=m; n:=octet_length(s::text); INSERT INTO qa_bench VALUES(m,'read_and_serialize',1000*extract(epoch from clock_timestamp()-t));
t:=clock_timestamp(); UPDATE qa_states SET data=jsonb_set(data,'{benchmarkTimer}',to_jsonb(i)) WHERE mode=m; INSERT INTO qa_bench VALUES(m,'json_timer_update',1000*extract(epoch from clock_timestamp()-t));
END LOOP;
SELECT data INTO s FROM qa_states WHERE mode='compact'; x:=jsonb_set(s,'{benchmarkTimer}',to_jsonb(i+1));
t:=clock_timestamp(); y:=pg_temp.qa_old_normalize(s,x); INSERT INTO qa_bench VALUES('old','normalization',1000*extract(epoch from clock_timestamp()-t)); IF y IS DISTINCT FROM x THEN RAISE EXCEPTION 'old mismatch'; END IF;
t:=clock_timestamp(); y:=private.normalize_job_edit_archive_candidate(s,x); INSERT INTO qa_bench VALUES('new','normalization',1000*extract(epoch from clock_timestamp()-t)); IF y IS DISTINCT FROM x THEN RAISE EXCEPTION 'new mismatch'; END IF;
END LOOP; END $$;
SELECT mode,operation,count(*) samples,round(avg(ms)::numeric,2) avg_ms,round(percentile_cont(0.5) within group(order by ms)::numeric,2) median_ms,round(max(ms)::numeric,2) max_ms FROM qa_bench GROUP BY mode,operation ORDER BY operation,mode;
