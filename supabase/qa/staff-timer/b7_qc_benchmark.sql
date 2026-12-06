-- Hosted QA only. Run inside BEGIN/ROLLBACK. Both paths save the same
-- precomputed Painting QC decision and history on the same logical fixture.
-- Timing covers SQL and excludes JavaScript and network transport.
INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
 VALUES('qa-b6-sup002','QA Painting','Supervisor','Bodyshop',gen_random_uuid()::text,gen_random_uuid()::text,true,false);
INSERT INTO public.staff_sessions(user_id,token_hash) VALUES('qa-b6-sup002','qa-b7-benchmark');
INSERT INTO qa_b1.management_jobs(id,department,record)
 SELECT 'qa-b1-job-b7-load-'||n,'Bodyshop',
 jsonb_build_object('no','qa-b1-job-b7-load-'||n,'status','Completed','jobType','CASH',
 'notes',repeat('QA job note ',15),'parts',jsonb_build_array(jsonb_build_object('total',25)),
 'consumables',jsonb_build_array(jsonb_build_object('total',12)),'costing',jsonb_build_object('labour',2.5))
 FROM generate_series(1,1800)n;
INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
 SELECT 'qa-b1-assignment-b7-load-'||n,jsonb_build_object('id','qa-b1-assignment-b7-load-'||n,
 'job','qa-b1-job-b7-load-'||(1+(n-1)%1800),'emp','qa-b1-emp-load-'||(1+n%40),
 'completed',true,'completedAt',1796187600000,'suggested',60),1,n FROM generate_series(1,3600)n;
INSERT INTO qa_b1.session_records(id,record,source_revision,record_position)
 SELECT 'qa-b1-session-b7-load-'||n,jsonb_build_object('id','qa-b1-session-b7-load-'||n,
 'job','qa-b1-job-b7-load-'||(1+(n-1)%1800),'emp','qa-b1-emp-load-'||(1+n%40),
 'assignmentId','qa-b1-assignment-b7-load-'||(1+(n-1)%3600),
 'start',1796184000000+n,'end',1796187600000+n,'finished',true),1,n FROM generate_series(1,7200)n;
ANALYZE qa_b1.management_jobs;
ANALYZE qa_b1.assignment_records;
ANALYZE qa_b1.session_records;

CREATE TEMP TABLE b7_legacy_snapshot(revision bigint PRIMARY KEY,data jsonb);
CREATE TEMP TABLE b7_legacy_history(revision bigint PRIMARY KEY,data jsonb);
INSERT INTO b7_legacy_snapshot SELECT 1,jsonb_build_object(
 'jobs',(SELECT jsonb_agg(record ORDER BY id) FROM qa_b1.management_jobs WHERE id LIKE 'qa-b1-job-b7-load-%'),
 'assign',(SELECT jsonb_agg(record ORDER BY record_position) FROM qa_b1.assignment_records WHERE id LIKE 'qa-b1-assignment-b7-load-%'),
 'sessions',(SELECT jsonb_agg(record ORDER BY record_position) FROM qa_b1.session_records WHERE id LIKE 'qa-b1-session-b7-load-%'),
 'audit',(SELECT jsonb_agg(jsonb_build_object('id',n,'reason',repeat('QA historical context ',10))) FROM generate_series(1,3000)n));

CREATE FUNCTION pg_temp.b7_legacy_save(next_job jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE baseline b7_legacy_snapshot%ROWTYPE; next_state jsonb;
BEGIN
 SELECT * INTO baseline FROM b7_legacy_snapshot FOR UPDATE;
 SELECT jsonb_set(baseline.data,'{jobs}',jsonb_agg(
    CASE WHEN j->>'no'=next_job->>'no' THEN next_job ELSE j END ORDER BY i))
 INTO next_state FROM jsonb_array_elements(baseline.data->'jobs') WITH ORDINALITY a(j,i);
 INSERT INTO b7_legacy_history VALUES(baseline.revision,baseline.data);
 UPDATE b7_legacy_snapshot SET revision=baseline.revision+1,data=next_state WHERE revision=baseline.revision;
END $$;

CREATE TEMP TABLE b7_measurements(path text, duration numeric, accessed int, payload_bytes int);
DO $bench$
DECLARE target text:='qa-b1-job-b7-load-1'; token text:='qa-b7-benchmark'; cmd jsonb; ctx jsonb; plan jsonb;
 next_job jsonb; event jsonb; workflow jsonb; fingerprint text; explained jsonb; stmt text;
 bytes int; i int; label text;
BEGIN
 FOR i IN 1..7 LOOP
  cmd:=jsonb_build_object('requestId',gen_random_uuid(),'department','Bodyshop','operation','PAINTING_QC',
    'expectedQcRevision',i-1,'result','PASS','jobId',target,'expectedNumber',target);
  ctx:=qa_b1.qc_context(token,cmd);
  -- The existing rules serialize sorted work arrays. This fixture includes
  -- only ASCII synthetic IDs and primitive timestamps.
  fingerprint:=replace(jsonb_build_array(
    (SELECT jsonb_agg(jsonb_build_array(a->>'id',a->>'emp',true,a->'completedAt',false) ORDER BY a->>'id')
     FROM jsonb_array_elements(ctx->'assign') a),
    (SELECT jsonb_agg(jsonb_build_array(s->>'id',s->'start',s->'end',false) ORDER BY s->>'id')
     FROM jsonb_array_elements(ctx->'sessions') s))::text,', ',',');
  event:=jsonb_build_object('result','PASS','reason','','at',1796188000000+i,'by','SUP002','name','QA Painting');
  workflow:=jsonb_build_object('revision',i,'painting',event,'fingerprint',fingerprint,'history',
    coalesce(ctx->'job'->'qcWorkflow'->'history','[]')||jsonb_build_array(event||'{"operation":"PAINTING_QC"}'));
  next_job:=(ctx->'job')||jsonb_build_object('qcPassed',false,'qcWorkflow',workflow);
  plan:=jsonb_build_object('job',next_job,'status',jsonb_build_object('stage','FINAL_QC','deliveryReady',false));
  FOREACH label IN ARRAY ARRAY['legacy_snapshot','row_qc'] LOOP
   IF label='legacy_snapshot' THEN
    SELECT octet_length(data::text) INTO bytes FROM b7_legacy_snapshot;
    stmt:=format('select pg_temp.b7_legacy_save(%L::jsonb)',next_job);
   ELSE
    bytes:=octet_length(ctx::text)+octet_length(plan::text);
    stmt:=format('with x as materialized (select qa_b1.qc_context(%L,%L::jsonb) ctx)
       select qa_b1.qc_commit(%L,%L::jsonb,x.ctx,%L::jsonb) from x',token,cmd,token,cmd,plan);
   END IF;
   EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '||stmt INTO explained;
   IF i>1 THEN
    INSERT INTO b7_measurements SELECT label,(explained->0->>'Execution Time')::numeric,
      coalesce((p->>'Shared Hit Blocks')::int,0)+coalesce((p->>'Shared Read Blocks')::int,0)
      +coalesce((p->>'Local Hit Blocks')::int,0)+coalesce((p->>'Local Read Blocks')::int,0),bytes
    FROM (SELECT explained->0->'Plan' AS p) e;
   END IF;
  END LOOP;
  IF (SELECT j FROM b7_legacy_snapshot,jsonb_array_elements(data->'jobs') j WHERE j->>'no'=target)
     IS DISTINCT FROM (SELECT record FROM qa_b1.management_jobs WHERE id=target)
  THEN RAISE EXCEPTION 'b7_qc_parity_failed'; END IF;
 END LOOP;
END $bench$;
SELECT path,round(percentile_cont(.5) within group(order by duration)::numeric,3) AS median_ms,
 percentile_cont(.5) within group(order by accessed) AS median_blocks,
 round(percentile_cont(.5) within group(order by payload_bytes)::numeric) AS median_input_bytes
FROM b7_measurements GROUP BY path ORDER BY path;
