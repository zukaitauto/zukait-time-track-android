-- A1.3 read-only preflight. Run only in QA before staging real identities.
-- Counts only; never repair or discard historical records automatically.
WITH src AS (SELECT revision,data FROM public.workshop_state WHERE id='main'),
sections(name,id_key) AS (VALUES ('jobs','no'),('assign','id'),('sessions','id'),('employeeTimeActionAudit','id')),
rows AS (
 SELECT s.name,e.value AS record, nullif(btrim(e.value->>s.id_key),'') AS id
 FROM src CROSS JOIN sections s
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(data->s.name)='array' THEN data->s.name ELSE '[]'::jsonb END) e
), duplicates AS (SELECT name,id,count(*) n FROM rows WHERE id IS NOT NULL GROUP BY name,id HAVING count(*)>1),
checks AS (
 SELECT 'missing_identity' AS issue,count(*) AS affected FROM rows WHERE id IS NULL
 UNION ALL SELECT 'duplicate_identity',coalesce(sum(n),0)::bigint FROM duplicates
 UNION ALL SELECT 'multiple_open_sessions',count(*) FROM (
 SELECT record->>'emp' FROM rows WHERE name='sessions' AND record->>'end' IS NULL AND record->>'cancelled' IS DISTINCT FROM 'true' GROUP BY record->>'emp' HAVING count(*)>1) q
 UNION ALL SELECT 'session_assignment_mismatch',count(*) FROM rows s WHERE s.name='sessions' AND s.record->>'cancelled' IS DISTINCT FROM 'true' AND s.record->>'end' IS NULL AND NOT EXISTS (
 SELECT 1 FROM rows a WHERE a.name='assign' AND a.id=s.record->>'assignmentId' AND a.record->>'emp'=s.record->>'emp' AND a.record->>'job'=s.record->>'job')
 UNION ALL SELECT 'invalid_section',count(*) FROM src CROSS JOIN sections WHERE jsonb_typeof(data->name) IS DISTINCT FROM 'array'
 UNION ALL SELECT 'missing_source',CASE WHEN EXISTS(SELECT 1 FROM src) THEN 0 ELSE 1 END
)
SELECT (SELECT revision FROM src) AS source_revision,issue,affected FROM checks ORDER BY issue;
