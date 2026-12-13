-- A.3.8: preserve archive completeness checks; skip unchanged tail validation.
DO $patch$
DECLARE d text; needle text:=' IF p_candidate ? ''jobEditArchive'' THEN'; fast text:=' IF p_candidate->''jobEditArchive'' = marker AND incoming = old_tail THEN RETURN p_candidate; END IF;';
BEGIN
SELECT pg_get_functiondef('private.normalize_job_edit_archive_candidate(jsonb,jsonb)'::regprocedure) INTO d;
IF position(fast in d)>0 THEN RETURN; END IF;
IF position(needle in d)=0 OR position('job_edit_archive_missing_prefix' in d)=0 THEN RAISE EXCEPTION 'archive_patch_prerequisite_missing'; END IF;
EXECUTE replace(d,needle,fast||chr(10)||needle);
END $patch$;
