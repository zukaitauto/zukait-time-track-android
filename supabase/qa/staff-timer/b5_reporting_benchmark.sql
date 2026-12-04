-- Run after the B5 fixture inside the same rollback transaction on QA.
INSERT INTO qa_b1.session_records(id,record,source_revision,record_position)
SELECT 'qa-b1-session-b5-history-'||n,jsonb_build_object('id','qa-b1-session-b5-history-'||n,
 'assignmentId','qa-b1-assignment-b5-other','job','qa-b1-job-b5-other',
 'emp','qa-b1-emp-b5-'||(1+n%5),'start',1760000000000+n*60000::bigint,
 'end',1760000000000+(n+1)*60000::bigint,'finished',true),1,100+n
FROM generate_series(1,12000) n;
ANALYZE qa_b1.session_records;
ANALYZE qa_b1.assignment_records;

CREATE TEMP TABLE b5_benchmark(path text, execution_ms numeric, shared_blocks int, bytes int);
DO $bench$
DECLARE
 baseline text := $query$
  SELECT jsonb_build_object(
   'sessions',(SELECT jsonb_agg(record ORDER BY record_position,id) FROM qa_b1.session_records),
   'assign',(SELECT jsonb_agg(record ORDER BY record_position,id) FROM qa_b1.assignment_records),
   'jobs',(SELECT jsonb_agg(record) FROM qa_b1.management_jobs),
   'users',(SELECT jsonb_agg(jsonb_build_object('id',user_id,'name',display_name,'role',role,'department',department))
    FROM public.staff_credentials WHERE user_id LIKE 'qa-b1-emp-b5-%'),
   'workshopHolidays',qa_b1.holidays()) AS result
 $query$;
 query text;
 candidate record;
 plan jsonb;
 bytes int;
BEGIN
 FOR trial IN 1..7 LOOP
  FOR candidate IN SELECT * FROM (VALUES
    ('legacy_snapshot',baseline),
    ('row_live',$query$select qa_b1.reporting_snapshot('b5-token-qa-b4-b5-manager','live') as result$query$),
    ('row_employee',$query$select qa_b1.reporting_snapshot('b5-token-qa-b4-b5-manager','employee','qa-b1-emp-b5-4') as result$query$),
    ('row_job',$query$select qa_b1.reporting_snapshot('b5-token-qa-b4-b5-manager','job','qa-b1-job-b5') as result$query$)
  ) paths(name,sql) LOOP
   query:=candidate.sql;
   EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '||query INTO plan;
   EXECUTE 'SELECT octet_length(result::text) FROM ('||query||') q' INTO bytes;
   IF trial>1 THEN
    INSERT INTO b5_benchmark VALUES(candidate.name,(plan->0->>'Execution Time')::numeric,
     coalesce((plan->0->'Plan'->>'Shared Hit Blocks')::int,0)+coalesce((plan->0->'Plan'->>'Shared Read Blocks')::int,0),
     bytes);
   END IF;
  END LOOP;
 END LOOP;
END $bench$;
SELECT path,round(percentile_cont(0.5) within group(order by execution_ms)::numeric,3) AS median_ms,
 percentile_cont(0.5) within group(order by shared_blocks) AS median_shared_blocks,max(bytes) AS json_bytes
FROM b5_benchmark GROUP BY path ORDER BY path;
