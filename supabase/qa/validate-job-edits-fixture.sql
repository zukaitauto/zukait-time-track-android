-- Run in the same session as the fixture.
WITH metrics AS (
 SELECT count(*) AS records, count(distinct position) AS unique_positions,
 octet_length(jsonb_agg(payload ORDER BY position)::text) AS json_bytes,
 count(*) FILTER (WHERE NOT (payload ?& ARRAY['job','operation','before','after','reason','by','byName','at']) OR (payload->'after'->>'editRevision')::int <> (payload->'before'->>'editRevision')::int+1) AS invalid_records
 FROM pg_temp.qa_job_edits_fixture
)
SELECT *, CASE WHEN records=13971 AND unique_positions=13971 AND invalid_records=0 AND json_bytes BETWEEN 11000000 AND 13000000 THEN 'PASS' ELSE 'FAIL' END AS result FROM metrics;
