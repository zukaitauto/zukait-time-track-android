select
 coalesce((select jsonb_agg(jsonb_build_object('name',name,'digest',md5(array_to_string(statements,E'\n')),'chunks',cardinality(statements)) order by name)
  from supabase_migrations.schema_migrations
  where name in (
   'fix_manager_painting_issue_preservation_assignment',
   'manager_painting_issue_preservation_keep_new_rows',
   'preserve_painting_actual_receipts_on_manager_edit',
   'preserve_painting_issue_and_actual_receipts_manager_edit',
   'route_manager_full_edit_around_stale_painting_receipts'
  )),'[]') migrations,
 coalesce((select jsonb_agg(jsonb_build_object('name',proname,'definition_md5',md5(pg_get_functiondef(oid))) order by proname)
  from pg_proc where oid in (
   to_regprocedure('private.preserve_manager_painting_actual_receipts(jsonb,jsonb)'),
   to_regprocedure('public.zukait_manager_full_job_edit(bigint,jsonb,text,text,text,jsonb)'),
   to_regprocedure('public.zukait_manager_full_job_edit_once(bigint,jsonb,text,text,text,jsonb,text)')
  )),'[]') functions,
 (select position('PAINTING_ACTUAL_ATOMIC_MUTATION_REQUIRED' in pg_get_functiondef(oid))>0
  from pg_proc where oid=to_regprocedure('public.zukait_guard_painting_actual_state()')) painting_atomic_guard_active,
 to_regprocedure('public.zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)') is not null section_commit_available;
