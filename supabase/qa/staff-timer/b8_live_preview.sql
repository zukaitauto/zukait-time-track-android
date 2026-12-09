-- QA only. Service-role RPC for the separate read-only workshop-api preview.
-- Recheck the authenticated fixture role and filter out all unrelated fixtures.
CREATE FUNCTION public.zukait_qa_b8_live_status(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS (
   SELECT FROM public.staff_sessions s
   JOIN public.staff_credentials u ON u.user_id=s.user_id
   WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND u.active AND NOT u.must_change
     AND ((u.role='Manager' AND u.user_id LIKE 'qa-b4-b8-manager-%')
        OR (u.role='Supervisor' AND u.user_id LIKE 'qa-b4-b8-supervisor-%'))
 ) THEN RAISE EXCEPTION 'b8_preview_forbidden'; END IF;

 RETURN jsonb_build_object(
   'rows',(SELECT coalesce(jsonb_agg(r ORDER BY position),'[]')
     FROM jsonb_array_elements(qa_b1.job_card_live_snapshot(p_token_hash)->'rows') WITH ORDINALITY x(r,position)
     WHERE r->>'employee_id' LIKE 'qa-b1-emp-b8-%'),
   'revision',(SELECT revision FROM public.workshop_state WHERE id='main'));
END $$;
REVOKE ALL ON FUNCTION public.zukait_qa_b8_live_status(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zukait_qa_b8_live_status(text) TO service_role;
