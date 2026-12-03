-- Read-only V438 publication evidence. No data changes and no staff details returned.
-- Migration versions may differ when the reviewed SQL was applied via the connector.
-- Verify the recorded statements against the pinned SQL at preflight, not merely names.
select
 (select coalesce(jsonb_agg(jsonb_build_object('name',name,'version',version,
   'statement',case when cardinality(statements)=1 then statements[1] else null end) order by name,version),'[]'::jsonb)
  from supabase_migrations.schema_migrations where name in ('job_identity_reusable_numbers','job_identity_relationship')) migration_records,
 exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid join pg_class t on t.oid=i.indrelid
   join pg_namespace n on n.oid=t.relnamespace
   where n.nspname='public' and t.relname='workshop_job_numbers' and c.relname='workshop_job_current_number_normalized'
   and i.indisunique and i.indisvalid and i.indisready and i.indpred is null
   and pg_get_indexdef(i.indexrelid) like '%zukait_job_number_key(current_number)%') unique_current_number,
 to_regprocedure('public.zukait_job_identity_rpc(text,jsonb,bigint,boolean)') is not null identity_rpc,
 to_regprocedure('public.workshop_session_job_identity(public.staff_sessions)') is not null session_relationship,
 to_regprocedure('public.zukait_job_number_available(text)') is not null availability_rpc,
 to_regprocedure('public.zukait_job_number_guard()') is not null number_guard,
 exists(select 1 from pg_trigger where tgrelid='public.workshop_state'::regclass and tgname='job_number_namespace_state'
  and tgenabled in ('O','A') and tgfoid=to_regprocedure('public.zukait_job_number_guard()')) state_guard_trigger,
 exists(select 1 from pg_trigger where tgrelid='public.workshop_v2_jobcards'::regclass and tgname='job_number_namespace_projection'
  and tgenabled in ('O','A') and tgfoid=to_regprocedure('public.zukait_job_number_guard()')) projection_guard_trigger,
 exists(select 1 from public.workshop_job_numbers where stable_job='12219' and current_number='12209')
  and exists(select 1 from public.workshop_job_number_audit where stable_job='12219' and from_number='12219' and to_number='12209')
  and exists(select 1 from public.workshop_job_number_aliases where stable_job='12219' and number='12219') correction_preserved,
 not exists(select 1 from public.workshop_job_numbers where public.zukait_job_number_key(current_number)=public.zukait_job_number_key('12219')) old_number_unclaimed,
 count(*)=1 identity_control_present,
 bool_and(enabled) enabled,
 min(epoch)::bigint epoch
from private.workshop_job_identity_control where singleton;
