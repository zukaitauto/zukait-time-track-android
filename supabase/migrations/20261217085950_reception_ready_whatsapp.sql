-- Append-only manual WhatsApp confirmations; no workshop snapshot writes.
BEGIN;
CREATE TABLE IF NOT EXISTS public.workshop_ready_whatsapp_receipts (
 request_id uuid PRIMARY KEY,
 job_id text NOT NULL CHECK (length(job_id) BETWEEN 1 AND 200),
 job_card text NOT NULL CHECK (length(job_card) BETWEEN 1 AND 200),
 qc_revision bigint NOT NULL CHECK (qc_revision >= 0),
 registration text NOT NULL,
 vehicle text NOT NULL,
 recipient text NOT NULL CHECK (recipient ~ '^[1-9][0-9]{7,14}$'),
 message text NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
 actor_id text NOT NULL,
 actor_name text NOT NULL,
 confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS workshop_ready_whatsapp_job_idx
 ON public.workshop_ready_whatsapp_receipts(job_id, qc_revision, confirmed_at DESC, request_id DESC);
ALTER TABLE public.workshop_ready_whatsapp_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workshop_ready_whatsapp_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.workshop_ready_whatsapp_receipts TO service_role;
CREATE OR REPLACE VIEW public.workshop_ready_whatsapp_latest WITH (security_invoker=true) AS
 SELECT DISTINCT ON (job_id) job_id, qc_revision, request_id, confirmed_at, actor_name
 FROM public.workshop_ready_whatsapp_receipts ORDER BY job_id, confirmed_at DESC, request_id DESC;
REVOKE ALL ON public.workshop_ready_whatsapp_latest FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workshop_ready_whatsapp_latest TO service_role;
-- Only the authenticated edge route can call this. The revision lock ensures
-- the exact QC-verified snapshot did not change between validation and insert.
CREATE OR REPLACE FUNCTION public.zukait_confirm_ready_whatsapp(
 p_expected_revision bigint,p_request_id uuid,p_job_id text,p_job_card text,p_qc_revision bigint,
 p_registration text,p_vehicle text,p_recipient text,p_message text,p_actor_id text,p_actor_name text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE current_revision bigint; prior public.workshop_ready_whatsapp_receipts%ROWTYPE;
BEGIN
 SELECT * INTO prior FROM public.workshop_ready_whatsapp_receipts WHERE request_id=p_request_id;
 IF NOT FOUND THEN
  SELECT revision INTO current_revision FROM public.workshop_state WHERE id='main' FOR SHARE;
  IF current_revision IS DISTINCT FROM p_expected_revision THEN RETURN jsonb_build_object('ok',false,'code','whatsapp_revision_conflict'); END IF;
  INSERT INTO public.workshop_ready_whatsapp_receipts(request_id,job_id,job_card,qc_revision,registration,vehicle,recipient,message,actor_id,actor_name)
  VALUES(p_request_id,p_job_id,p_job_card,p_qc_revision,p_registration,p_vehicle,p_recipient,p_message,p_actor_id,p_actor_name)
  ON CONFLICT(request_id) DO NOTHING;
  SELECT * INTO prior FROM public.workshop_ready_whatsapp_receipts WHERE request_id=p_request_id;
 END IF;
 IF prior.request_id IS NULL OR (prior.job_id,prior.job_card,prior.qc_revision,prior.registration,prior.vehicle,prior.recipient,prior.message,prior.actor_id)
 IS DISTINCT FROM (p_job_id,p_job_card,p_qc_revision,p_registration,p_vehicle,p_recipient,p_message,p_actor_id) THEN
  RETURN jsonb_build_object('ok',false,'code','whatsapp_request_conflict');
 END IF;
 RETURN jsonb_build_object('ok',true,'receipt',jsonb_build_object('request_id',prior.request_id,'confirmed_at',prior.confirmed_at,'actor_name',prior.actor_name,'qc_revision',prior.qc_revision));
END;
$$;
REVOKE ALL ON FUNCTION public.zukait_confirm_ready_whatsapp(bigint,uuid,text,text,bigint,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_confirm_ready_whatsapp(bigint,uuid,text,text,bigint,text,text,text,text,text,text) TO service_role;
COMMIT;
