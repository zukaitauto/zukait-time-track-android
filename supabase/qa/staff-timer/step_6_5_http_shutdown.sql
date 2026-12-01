BEGIN;
UPDATE private.qa65_http_gate SET enabled=false,expires_at='-infinity' WHERE id;
REVOKE ALL ON FUNCTION public.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.qa_timer_step65_fixture_start(text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
SELECT public.qa65_http_enabled() enabled;