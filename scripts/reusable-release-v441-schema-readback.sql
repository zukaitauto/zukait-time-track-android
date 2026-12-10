select
 p.oid is not null as guard_installed,
 not p.prosecdef as invoker_only,
 coalesce(p.proconfig = array['search_path=public'],false) as search_path_ok,
 exists(select 1 from pg_trigger t where t.tgfoid=p.oid and t.tgrelid='public.workshop_state'::regclass and not t.tgisinternal and t.tgenabled in ('O','A') and (t.tgtype::integer & 16)=16 and (t.tgtype::integer & 1)=1) as trigger_enabled,
 p.prosrc as body
from (select to_regprocedure('public.zukait_workshop_state_live_status_trigger()') as oid) target
left join pg_proc p on p.oid=target.oid;
