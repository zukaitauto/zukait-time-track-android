-- Read-only V439 release prerequisite checks; no business data is returned.
with expected(signature,volatility) as (
 values ('public.zukait_v2_commit_job_identity(text,jsonb)','v'),
        ('public.zukait_confirm_write_receipt(text,text,jsonb)','s')
)
select e.signature,
 p.oid is not null as installed,
 coalesce(not p.prosecdef,false) as invoker_only,
 coalesce(p.provolatile::text=e.volatility,false) as volatility_ok,
 coalesce(p.proconfig @> array['search_path=public, pg_temp'],false) as search_path_ok,
 coalesce(not has_function_privilege('anon',p.oid,'EXECUTE'),false) as anon_denied,
 coalesce(not has_function_privilege('authenticated',p.oid,'EXECUTE'),false) as authenticated_denied,
 coalesce(has_function_privilege('service_role',p.oid,'EXECUTE'),false) as service_allowed,
 coalesce(not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE'),false) as public_denied,
 pg_get_functiondef(p.oid) as definition
from expected e left join pg_proc p on p.oid=to_regprocedure(e.signature)
order by e.signature;
