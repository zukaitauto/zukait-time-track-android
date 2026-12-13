-- Run after job-edits-synthetic-fixture.sql in the same transaction; rollback afterwards.
INSERT INTO private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload)
SELECT 999999999999001,position,payload->>'job',payload FROM qa_job_edits_fixture WHERE position<=8230;
DO $$
DECLARE s jsonb;c jsonb;x jsonb;r bigint:=999999999999001;k text;expected text;
BEGIN
SELECT jsonb_set(data-'jobEditArchive','{jobEdits}',(SELECT jsonb_agg(payload ORDER BY position) FROM qa_job_edits_fixture)) INTO STRICT s FROM public.workshop_state WHERE id='main';
c:=private.preview_compact_job_edit_archive(s,r);
IF private.expand_job_edit_archive(c) IS DISTINCT FROM s OR private.normalize_job_edit_archive_candidate(c,s) IS DISTINCT FROM c OR private.normalize_job_edit_archive_candidate(c,c) IS DISTINCT FROM c THEN RAISE EXCEPTION 'roundtrip failed'; END IF;
FOREACH k IN ARRAY ARRAY['sessions','assignments','jobs','checklists','qc','users'] LOOP
x:=jsonb_set(c,ARRAY[k],jsonb_build_array(jsonb_build_object('syntheticTest',true)));
IF private.normalize_job_edit_archive_candidate(c,x) IS DISTINCT FROM x THEN RAISE EXCEPTION 'section failed: %',k; END IF;
END LOOP;
x:=jsonb_set(c,'{jobEdits}',(c->'jobEdits')||jsonb_build_array(c->'jobEdits'->0));
IF private.normalize_job_edit_archive_candidate(c,x) IS DISTINCT FROM x THEN RAISE EXCEPTION 'append failed'; END IF;
FOR k,x,expected IN SELECT * FROM (VALUES
('duplicate',jsonb_set(c,'{jobEdits}',(c->'jobEdits')||(SELECT jsonb_agg(payload ORDER BY position) FROM qa_job_edits_fixture WHERE position<=8230)),'job_edit_archive_duplicate_prefix'),
('legacy',jsonb_set(s,'{jobEdits,0}','{}'),'job_edit_archive_refresh_required'),
('tail',jsonb_set(c,'{jobEdits,0}','{}'),'job_edit_archive_refresh_required'),
('marker',jsonb_set(c,'{jobEditArchive,prefixCount}','8231'),'job_edit_archive_marker_changed'),
('truncate',jsonb_set(c,'{jobEdits}','[]'),'job_edit_archive_refresh_required')) v LOOP
BEGIN
PERFORM private.normalize_job_edit_archive_candidate(c,x);
RAISE EXCEPTION 'unexpected acceptance: %',k;
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>expected THEN RAISE; END IF; END;
END LOOP;
DELETE FROM private.workshop_job_edit_audit_baseline WHERE snapshot_revision=r AND position=100;
BEGIN
PERFORM private.normalize_job_edit_archive_candidate(c,c);
RAISE EXCEPTION 'unexpected acceptance of missing archive';
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'job_edit_archive_missing_prefix' THEN RAISE; END IF; END;
END $$;
SELECT 'PASS' AS regression;
