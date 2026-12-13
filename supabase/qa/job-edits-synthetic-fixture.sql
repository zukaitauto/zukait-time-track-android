-- A.3.1: session-local fixture; run validation in the same SQL session.
CREATE TEMP TABLE IF NOT EXISTS qa_job_edits_fixture (position integer PRIMARY KEY, payload jsonb NOT NULL);
TRUNCATE pg_temp.qa_job_edits_fixture;
INSERT INTO pg_temp.qa_job_edits_fixture
SELECT i, jsonb_build_object(
 'job','JC'||lpad((12000+i%191)::text,5,'0'),
 'operation',case when i%2=0 then 'JOB_CARD_EDIT' else 'JOB_CARD_SNAPSHOT_EDIT' end,
 'before',jsonb_build_object('no','JC'||lpad((12000+i%191)::text,5,'0'),'status','Open','editRevision',i,'workDescription','Synthetic repair description '||repeat(md5(i::text),7)),
 'after',jsonb_build_object('no','JC'||lpad((12000+i%191)::text,5,'0'),'status','Open','editRevision',i+1,'workDescription','Synthetic revised description '||repeat(md5((i+1)::text),7)),
 'reason','Synthetic QA correction','by','QA'||lpad((i%10)::text,3,'0'),'byName','Synthetic QA actor',
 'at',to_char(timestamp '2026-12-01 00:00:00'+i*interval '1 minute','YYYY-MM-DD"T"HH24:MI:SS')||'Z')
FROM generate_series(1,13971) AS g(i);
