-- Allow Reception estimates to be created/edited after a Job Card is opened.
-- Keep the existing closed-case protections (outcome, repair status and release date).
-- When a Job Card already exists, persist its public Job Card number on the estimate.

DO $$
DECLARE
  v_oid regprocedure := 'public.zukait_reception_estimate_command(text,jsonb)'::regprocedure;
  v_def text;
  v_old_guard text := 'if r.job_card is not null or r.outcome is not null or r.repair_status<>''PENDING'' or r.released_date is not null then raise exception ''reception_case_closed''; end if;';
  v_new_guard text := 'if r.outcome is not null or r.repair_status<>''PENDING'' or r.released_date is not null then raise exception ''reception_case_closed''; end if;';
  v_old_job text := '''jobCard'','''',';
  v_new_job text := '''jobCard'',coalesce(r.job_card,'''') ,';
BEGIN
  v_def := pg_get_functiondef(v_oid);

  IF position(v_old_guard in v_def) > 0 THEN
    v_def := replace(v_def, v_old_guard, v_new_guard);
  ELSIF position(v_new_guard in v_def) = 0 THEN
    RAISE EXCEPTION 'Unexpected estimate eligibility guard; refusing to patch';
  END IF;

  IF position(v_old_job in v_def) > 0 THEN
    v_def := replace(v_def, v_old_job, v_new_job);
  ELSIF position(v_new_job in v_def) = 0 THEN
    RAISE EXCEPTION 'Unexpected estimate Job Card assignment; refusing to patch';
  END IF;

  EXECUTE v_def;
END $$;
