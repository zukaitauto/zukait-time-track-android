begin;
-- PostgREST computed relationships require a named table/view row type.
create view public.workshop_job_identity_directory with(security_invoker=true) as
 select c.epoch,c.enabled,(select coalesce(jsonb_agg(d order by d.stable_job),'[]') from public.workshop_job_number_directory d) directory
 from private.workshop_job_identity_control c where singleton;
revoke all on public.workshop_job_identity_directory from public,anon,authenticated;
grant select on public.workshop_job_identity_directory to service_role;
drop function public.workshop_session_job_identity(public.staff_sessions);
create function public.workshop_session_job_identity(public.staff_sessions)
returns setof public.workshop_job_identity_directory
language sql stable security invoker set search_path=public,pg_temp rows 1 as $$
 select * from public.workshop_job_identity_directory;
$$;
revoke all on function public.workshop_session_job_identity(public.staff_sessions) from public,anon,authenticated;
grant execute on function public.workshop_session_job_identity(public.staff_sessions) to service_role;
notify pgrst,'reload schema';
commit;
