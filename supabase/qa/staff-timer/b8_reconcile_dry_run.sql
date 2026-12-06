-- Read-only cutover preflight. Compare the legacy source and current candidate
-- in one PostgreSQL snapshot. Return counts only, including malformed and
-- ambiguous identities, so an operator cannot mistake a partial copy for parity.
WITH source AS MATERIALIZED (
 SELECT revision,data FROM public.workshop_state WHERE id='main'
), sections(name,id_key,candidate_prefix) AS (
 VALUES ('jobs','no','qa-b1-job-'),('assign','id','qa-b1-assignment-'),
        ('sessions','id','qa-b1-session-'),('employeeTimeActionAudit','id','qa-b1-request-')
), materialized AS MATERIALIZED (
 SELECT s.name,s.candidate_prefix,e.record,e.record->>s.id_key id
 FROM sections s CROSS JOIN source w
 CROSS JOIN LATERAL jsonb_array_elements(
   CASE WHEN jsonb_typeof(w.data->s.name)='array' THEN w.data->s.name ELSE '[]' END
 ) e(record)
), legacy AS MATERIALIZED (
 SELECT name,id,count(*) qty,(array_agg(record))[1] record
 FROM materialized GROUP BY name,id
), candidate AS MATERIALIZED (
 SELECT 'jobs'::text name,id,record FROM qa_b1.management_jobs
 UNION ALL SELECT 'assign',id,record FROM qa_b1.assignment_records
 UNION ALL SELECT 'sessions',id,record FROM qa_b1.session_records
 UNION ALL SELECT 'employeeTimeActionAudit',request_id,record FROM qa_b1.audit_records
), reconciliation AS (
 SELECT coalesce(l.name,c.name) name, count(*) FILTER (WHERE l.qty IS NOT NULL) source_identifiers,
  count(*) FILTER (WHERE c.id IS NOT NULL) candidate_rows,
  coalesce(sum(l.qty) FILTER (WHERE l.id IS NULL OR btrim(l.id)=''),0) missing_identifier_rows,
  count(*) FILTER (WHERE l.qty>1) duplicate_identifiers,
  count(*) FILTER (WHERE l.qty IS NOT NULL AND c.id IS NULL) missing_from_candidate,
  count(*) FILTER (WHERE l.qty IS NULL AND c.id IS NOT NULL) candidate_only,
  count(*) FILTER (WHERE l.qty=1 AND c.id IS NOT NULL AND l.record IS DISTINCT FROM c.record) changed_records
 FROM legacy l FULL JOIN candidate c ON l.name=c.name AND l.id=c.id
 GROUP BY coalesce(l.name,c.name)
)
SELECT s.name,w.revision AS source_revision,
 (w.data ? s.name AND jsonb_typeof(w.data->s.name)='array') AS valid_source_section,
 coalesce(r.source_identifiers,0) source_identifiers,
 coalesce(r.candidate_rows,0) candidate_rows,
 coalesce(r.missing_identifier_rows,0) missing_identifier_rows,
 coalesce(r.duplicate_identifiers,0) duplicate_identifiers,
 coalesce(r.missing_from_candidate,0) missing_from_candidate,
 coalesce(r.candidate_only,0) candidate_only,
 coalesce(r.changed_records,0) changed_records,
 (SELECT count(*) FROM materialized l WHERE l.name=s.name
   AND l.id NOT LIKE s.candidate_prefix||'%' AND NOT (s.name='jobs' AND l.id='ID001')) fixture_namespace_mismatches
FROM sections s LEFT JOIN reconciliation r USING(name) LEFT JOIN source w ON true
ORDER BY s.name;
