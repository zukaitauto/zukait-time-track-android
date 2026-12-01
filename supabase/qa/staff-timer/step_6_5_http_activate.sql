BEGIN;
GRANT EXECUTE ON FUNCTION private.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qa65_http_start(text,text,text,text,text,text,jsonb,jsonb,jsonb,double precision,text) TO service_role;
UPDATE private.qa65_http_gate SET enabled=true,expires_at=now()+interval '20 minutes' WHERE id;
COMMIT;
SELECT public.qa65_http_enabled() AS enabled;