-- Validation script for synthetic Job Card edit records
-- Run this after applying the synthetic fixture to verify data integrity

-- Check total record count
SELECT 'Record Count' as metric, COUNT(*) as value FROM public.qa_job_edits_synthetic
UNION ALL
SELECT 'Unique Job Cards', COUNT(DISTINCT job_card)::text FROM public.qa_job_edits_synthetic
UNION ALL
SELECT 'Unique Editors', COUNT(DISTINCT edited_by)::text FROM public.qa_job_edits_synthetic
UNION ALL
SELECT 'JOB_CARD_EDIT Records', COUNT(*)::text FROM public.qa_job_edits_synthetic WHERE operation = 'JOB_CARD_EDIT'
UNION ALL
SELECT 'JOB_CARD_SNAPSHOT_EDIT Records', COUNT(*)::text FROM public.qa_job_edits_synthetic WHERE operation = 'JOB_CARD_SNAPSHOT_EDIT'
UNION ALL
SELECT 'Data Size (bytes)', pg_total_relation_size('public.qa_job_edits_synthetic')::text
UNION ALL
SELECT 'Index Count', COUNT(*)::text FROM pg_indexes WHERE tablename = 'qa_job_edits_synthetic'
UNION ALL
SELECT 'Indexes Valid',
    CASE WHEN COUNT(*) = 3 THEN 'PASS' ELSE 'FAIL' END
FROM pg_indexes WHERE tablename = 'qa_job_edits_synthetic';

-- Sample data verification
SELECT 'Sample Record' as check,
    id, job_card, operation, edited_by, edited_at,
    jsonb_pretty(before_data) as before_sample,
    jsonb_pretty(after_data) as after_sample
FROM public.qa_job_edits_synthetic
WHERE operation = 'JOB_CARD_EDIT'
ORDER BY id
LIMIT 1;

-- Verify editRevision increments
SELECT 'Edit Revision Check' as check,
    CASE
        WHEN SUM(CASE WHEN (after_data->>'editRevision')::integer = (before_data->>'editRevision')::integer + 1 THEN 1 ELSE 0 END) = COUNT(*)
        THEN 'PASS'
        ELSE 'FAIL'
    END as result
FROM public.qa_job_edits_synthetic;

-- Verify job cards follow expected pattern
SELECT 'Job Card Format Check' as check,
    CASE WHEN COUNT(*) FILTER (WHERE job_card ~ '^JC[0-9]{4}$') = COUNT(*)
         THEN 'PASS'
         ELSE 'FAIL'
    END as result
FROM public.qa_job_edits_synthetic;

-- Verify data consistency
SELECT 'Data Consistency' as check,
    CASE
        WHEN COUNT(*) FILTER (WHERE before_data IS NOT NULL AND after_data IS NOT NULL) = COUNT(*)
        THEN 'PASS'
        ELSE 'FAIL'
    END as result
FROM public.qa_job_edits_synthetic;