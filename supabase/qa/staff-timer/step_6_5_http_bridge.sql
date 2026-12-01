-- QA omqgkqknbdcnotabffek ONLY. Default off, expiring synthetic persistence gate.
CREATE TABLE private.qa65_http_gate (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), enabled boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL DEFAULT '-infinity');
ALTER TABLE private.qa65_http_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.qa65_http_gate FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.qa65_http_gate TO service_role;
CREATE POLICY qa65_service_gate ON private.qa65_http_gate FOR SELECT TO service_role USING(true);
INSERT INTO private.qa65_http_gate(id) VALUES(true);
CREATE FUNCTION public.qa65_http_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT enabled AND expires_at>now() FROM private.qa65_http_gate WHERE id),false)
$f$;
REVOKE ALL ON FUNCTION public.qa65_http_enabled() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qa65_http_enabled() TO service_role;

CREATE FUNCTION private.qa65_http_start(
 p_token_hash text,p_emp text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE audit jsonb;
BEGIN
 -- Shared row lock makes disable wait for any in-flight writer to finish.
 PERFORM 1 FROM private.qa65_http_gate WHERE id AND enabled AND expires_at>now() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'qa65_disabled'; END IF;
 IF p_emp NOT LIKE 'qa65-emp-%' THEN RAISE EXCEPTION 'qa65_fixture_only'; END IF;
 PERFORM 1 FROM public.staff_sessions s JOIN public.staff_credentials c ON c.user_id=s.user_id
 WHERE s.token_hash=p_token_hash AND s.user_id=p_emp AND s.revoked_at IS NULL
 AND c.active AND NOT c.must_change AND c.role='Employee' FOR SHARE OF s,c;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_session'; END IF;
 audit:=private.qa_timer_step65_fixture_start(p_emp,p_job,p_assignment,p_session,p_request,
 p_expected_assignment,p_expected_open_sessions,p_expected_idle_assignments,p_client_at,p_device_id);
 RETURN audit;
END $f$;

REVOKE ALL ON FUNCTION private.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.qa65_http_start(
 p_token_hash text,p_emp text,p_job text,p_assignment text,p_session text,p_request text,
 p_expected_assignment jsonb,p_expected_open_sessions jsonb,p_expected_idle_assignments jsonb,
 p_client_at double precision,p_device_id text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT private.qa65_http_start(p_token_hash,p_emp,p_job,p_assignment,p_session,p_request,
 p_expected_assignment,p_expected_open_sessions,p_expected_idle_assignments,p_client_at,p_device_id)
$f$;
REVOKE ALL ON FUNCTION public.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
