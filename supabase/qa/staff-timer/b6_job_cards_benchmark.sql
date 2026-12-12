-- Run on QA inside a transaction that rolls back these fixtures.
-- Compares the JSON snapshot read, archive and update pattern with B6 reads
-- and writes. Timing covers SQL execution, excluding transport and JS.
INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
 VALUES('qa-b6-benchmark','QA B6','Manager','Management',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
INSERT INTO public.staff_sessions(user_id,token_hash) VALUES('qa-b6-benchmark','qa-b6-benchmark-session');
INSERT INTO qa_b1.management_jobs(id,department,display_number,record)
 SELECT 'qa-b1-job-b6-load-'||n,'Bodyshop','B6BENCH-'||n,
 jsonb_build_object('no','qa-b1-job-b6-load-'||n,'displayNumber','B6BENCH-'||n,
 'jobType','CASH','department','Bodyshop','notes','Initial','editRevision',0,'status','Open',
 'reg','QA'||n,'parts',jsonb_build_array(jsonb_build_object('item','QA part','amount',25)),
 'consumables',jsonb_build_array(jsonb_build_object('item','QA consumable','amount',12)),
 'costing',jsonb_build_object('parts',25,'consumables',12))
 FROM generate_series(1,1800)n;
INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
 SELECT 'qa-b1-assignment-b6-load-'||n,jsonb_build_object('id','qa-b1-assignment-b6-load-'||n,
 'job','qa-b1-job-b6-load-'||(1+n%1800),'suggested',60,'emp','qa-b1-emp-b6-load-'||(1+n%40)),1,n
 FROM generate_series(1,3600)n;
INSERT INTO qa_b1.session_records(id,record,source_revision,record_position)
 SELECT 'qa-b1-session-b6-load-'||n,jsonb_build_object('id','qa-b1-session-b6-load-'||n,
 'job','qa-b1-job-b6-load-'||(1+n%1800),'assignmentId','qa-b1-assignment-b6-load-'||(1+n%3600),
 'emp','qa-b1-emp-b6-load-'||(1+n%40),'start',1796184000000+n,'end',1796185800000+n),1,n
 FROM generate_series(1,7200)n;
CREATE TEMP TABLE b6_legacy_snapshot(revision bigint PRIMARY KEY, data jsonb);
CREATE TEMP TABLE b6_legacy_history(revision bigint PRIMARY KEY, data jsonb);
INSERT INTO b6_legacy_snapshot
SELECT 1,jsonb_build_object(
 'jobs',(SELECT jsonb_agg(record ORDER BY id) FROM qa_b1.management_jobs WHERE id LIKE 'qa-b1-job-b6-load-%'),
 'assign',(SELECT jsonb_agg(record ORDER BY record_position) FROM qa_b1.assignment_records WHERE id LIKE 'qa-b1-assignment-b6-load-%'),
 'sessions',(SELECT jsonb_agg(record ORDER BY record_position) FROM qa_b1.session_records WHERE id LIKE 'qa-b1-session-b6-load-%'),
 'audit',(SELECT jsonb_agg(jsonb_build_object('id','audit'||n,'job','qa-b1-job-b6-load-'||(1+n%1800),
 'operation','QA fixture','note',repeat('historical context ',10))) FROM generate_series(1,3000)n));
ANALYZE qa_b1.management_jobs;

CREATE FUNCTION pg_temp.b6_legacy_save(op text, new_job jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE old_state jsonb; new_state jsonb; old_revision bigint;
BEGIN
 SELECT revision,data INTO old_revision,old_state FROM b6_legacy_snapshot FOR UPDATE;
 IF op='EDIT' THEN
  new_state:=jsonb_set(old_state,'{jobs}',(SELECT jsonb_agg(
    CASE WHEN j->>'no'=new_job->>'no' THEN new_job ELSE j END ORDER BY i)
    FROM jsonb_array_elements(old_state->'jobs') WITH ORDINALITY a(j,i)));
 ELSE
  new_state:=jsonb_set(old_state,'{jobs}',old_state->'jobs'||jsonb_build_array(new_job));
 END IF;
 new_state:=jsonb_set(new_state,'{audit}',old_state->'audit'||jsonb_build_array(
   jsonb_build_object('operation',op,'job',new_job->>'no')));
 INSERT INTO b6_legacy_history VALUES(old_revision,old_state);
 UPDATE b6_legacy_snapshot SET revision=old_revision+1,data=new_state WHERE revision=old_revision;
 RETURN jsonb_build_object('read_bytes',octet_length(old_state::text),'write_bytes',octet_length(new_state::text));
END $$;

CREATE TEMP TABLE b6_results(path text, duration numeric, accessed int, request_bytes int);
DO $bench$
DECLARE
 token text:='qa-b6-benchmark-session'; target text:='qa-b1-job-b6-load-1'; display text:='B6BENCH-1';
 old_job jsonb; edited jsonb; created jsonb; edit_cmd jsonb; create_cmd jsonb; ctx jsonb; plan jsonb;
 explain jsonb; stmt text; label text; input_bytes int; i int;
BEGIN
 FOR i IN 1..7 LOOP
  SELECT record INTO old_job FROM qa_b1.management_jobs WHERE id=target;
  edited:=old_job||jsonb_build_object('notes','Edit '||i,'editRevision',(old_job->>'editRevision')::int+1);
  edit_cmd:=jsonb_build_object('requestId',gen_random_uuid(),'operation','EDIT','department','Bodyshop',
    'jobId',target,'expectedNumber',display,'reason','QA benchmark','edit',jsonb_build_object(
    'operation','EDIT','expectedEditRevision',old_job->'editRevision','patch',jsonb_build_object('notes','Edit '||i)));
  ctx:=qa_b1.job_save_context(token,edit_cmd);
  plan:=jsonb_build_object('job',edited,'allocations','[]'::jsonb);
  create_cmd:=jsonb_build_object('requestId',gen_random_uuid(),'operation','CREATE','department','Bodyshop',
    'number','B6BENCH-NEW-'||i,'jobType','CASH','received',true,'reason','QA benchmark',
    'details',jsonb_build_object('make','QA','model','Vehicle','reg','ABC','customer','Test','mobile','100'));
  FOREACH label IN ARRAY ARRAY['legacy_edit','row_edit','row_create','legacy_create'] LOOP
   CASE label
    WHEN 'legacy_edit' THEN
     SELECT octet_length(data::text) INTO input_bytes FROM b6_legacy_snapshot;
     stmt:=format('select pg_temp.b6_legacy_save(%L,%L::jsonb)','EDIT',edited);
    WHEN 'row_edit' THEN
     input_bytes:=octet_length(ctx::text)+octet_length(plan::text);
     stmt:=format('with state as materialized (select qa_b1.job_save_context(%L,%L::jsonb) ctx)
       select qa_b1.job_save_commit(%L,%L::jsonb,state.ctx,%L::jsonb) from state',token,edit_cmd,token,edit_cmd,plan);
    WHEN 'row_create' THEN
     input_bytes:=octet_length(create_cmd::text);
     stmt:=format('select qa_b1.job_save_commit(%L,%L::jsonb,null,null)',token,create_cmd);
    WHEN 'legacy_create' THEN
     SELECT record INTO created FROM qa_b1.management_jobs WHERE display_number=create_cmd->>'number';
     SELECT octet_length(data::text) INTO input_bytes FROM b6_legacy_snapshot;
     stmt:=format('select pg_temp.b6_legacy_save(%L,%L::jsonb)','CREATE',created);
   END CASE;
   EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '||stmt INTO explain;
   IF i>1 THEN
    INSERT INTO b6_results VALUES(label,(explain->0->>'Execution Time')::numeric,
      coalesce((explain->0->'Plan'->>'Shared Hit Blocks')::int,0)+coalesce((explain->0->'Plan'->>'Shared Read Blocks')::int,0)
      +coalesce((explain->0->'Plan'->>'Local Hit Blocks')::int,0)+coalesce((explain->0->'Plan'->>'Local Read Blocks')::int,0),
      input_bytes);
   END IF;
  END LOOP;
  IF (SELECT j FROM b6_legacy_snapshot s,jsonb_array_elements(s.data->'jobs') j WHERE j->>'no'=target)
    IS DISTINCT FROM (SELECT record FROM qa_b1.management_jobs WHERE id=target)
    OR (SELECT j FROM b6_legacy_snapshot s,jsonb_array_elements(s.data->'jobs') j WHERE j->>'no'=created->>'no')
    IS DISTINCT FROM created THEN RAISE EXCEPTION 'b6_save_parity_failed'; END IF;
 END LOOP;
END $bench$;
SELECT path,round(percentile_cont(.5) within group(order by duration)::numeric,3) AS median_ms,
 percentile_cont(.5) within group(order by accessed) AS median_blocks,
 round(percentile_cont(.5) within group(order by request_bytes)::numeric) AS median_input_bytes
FROM b6_results GROUP BY path ORDER BY path;
