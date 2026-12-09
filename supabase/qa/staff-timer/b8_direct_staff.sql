-- Private QA edge transport. Database role checks in B4–B7 remain authoritative.
-- The authenticated browser cannot call this dispatcher or submit a row plan.
CREATE FUNCTION public.zukait_qa_b8_staff(p_token_hash text,p_method text,p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text;
BEGIN
 SELECT c.user_id INTO actor FROM public.staff_credentials c JOIN public.staff_sessions s ON s.user_id=c.user_id
 WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND c.active AND NOT c.must_change
 AND ((c.role IN ('Manager','Supervisor') AND c.user_id ~ '^qa-b4-b8-(manager|supervisor)-')
 OR (c.role IN ('Supervisor','Mechanical Supervisor') AND c.user_id ~ '^qa-b6-sup00[123]$'))
 FOR SHARE OF s,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;
 IF jsonb_typeof(p_args) IS DISTINCT FROM 'array' OR octet_length(p_args::text)>250000
 THEN RAISE EXCEPTION 'b8_invalid_staff_command'; END IF;
 CASE p_method
 WHEN 'clock_ms' THEN RETURN to_jsonb(qa_b1.clock_ms());
 WHEN 'management_context' THEN RETURN qa_b1.management_context(p_token_hash,p_args->0);
 WHEN 'management_commit' THEN RETURN qa_b1.management_commit(p_token_hash,p_args->0,p_args->1,p_args->2);
 WHEN 'job_save_context' THEN RETURN qa_b1.job_save_context(p_token_hash,p_args->0);
 WHEN 'job_save_create' THEN RETURN qa_b1.job_save_commit(p_token_hash,p_args->0,NULL,NULL);
 WHEN 'job_save_edit' THEN RETURN qa_b1.job_save_commit(p_token_hash,p_args->0,p_args->1,p_args->2);
 WHEN 'job_by_display_number' THEN RETURN qa_b1.job_by_display_number(p_token_hash,p_args->>0,p_args->>1);
 WHEN 'qc_context' THEN RETURN qa_b1.qc_context(p_token_hash,p_args->0);
 WHEN 'qc_commit' THEN RETURN qa_b1.qc_commit(p_token_hash,p_args->0,p_args->1,p_args->2);
 WHEN 'employee_report' THEN
   IF coalesce(p_args->>0,'') NOT LIKE 'qa-b1-emp-b8-%' THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;
   RETURN qa_b1.reporting_snapshot(p_token_hash,'employee',p_args->>0);
 WHEN 'job_report' THEN RETURN qa_b1.reporting_snapshot(p_token_hash,'job',p_args->>0);
 ELSE RAISE EXCEPTION 'b8_invalid_staff_command';
 END CASE;
END $$;
REVOKE ALL ON FUNCTION public.zukait_qa_b8_staff(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zukait_qa_b8_staff(text,text,jsonb) TO service_role;
