select
 p.oid is not null as guard_installed,
 not p.prosecdef as invoker_only,
 coalesce(p.proconfig = array['search_path=public'],false) as search_path_ok,
 exists(select 1 from pg_trigger t where t.tgfoid=p.oid and t.tgrelid='public.workshop_state'::regclass and not t.tgisinternal and t.tgenabled in ('O','A') and t.tgname='trg_zukait_workshop_live_status' and t.tgtype=21 and t.tgqual is null and t.tgconstraint=0 and t.tgnargs=0 and t.tgattr::text=(select string_agg(a.attnum::text,' ' order by case a.attname when 'data' then 1 else 2 end) from pg_attribute a where a.attrelid=t.tgrelid and a.attname in ('data','revision') and not a.attisdropped)) as trigger_enabled,
 p.prosrc as body
from (select to_regprocedure('public.zukait_workshop_state_live_status_trigger()') as oid) target
left join pg_proc p on p.oid=target.oid;
