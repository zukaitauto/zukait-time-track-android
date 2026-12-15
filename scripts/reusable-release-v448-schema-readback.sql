-- V448 read-only protected publisher evidence. No DDL or DML.
WITH new_functions(signature) AS (VALUES
  ('zukait_actual_stock_projection(jsonb)'),
  ('zukait_guard_painting_actual_state()'),
  ('zukait_commit_painting_actual_section(bigint,text,jsonb,boolean)'),
  ('zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text)'),
  ('zukait_stock_painting_actual_void_atomic(text,text,text,bigint,text)'),
  ('zukait_stock_painting_actual_reopen_atomic(text,text,text,bigint,text)'),
  ('zukait_material_master_atomic(text,text,bigint,jsonb)')
), prior_functions(signature) AS (VALUES
  ('zukait_commit_painting_issue_section(bigint,text,jsonb)'),
  ('zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)'),
  ('zukait_invoice_price_apply_commit(text,uuid,integer,text,jsonb,bigint,jsonb,jsonb,jsonb)'),
  ('zukait_invoice_price_reconcile_commit(text,uuid,integer,text,text,text,jsonb,jsonb,bigint,jsonb,jsonb,jsonb)'),
  ('zukait_invoice_price_reconciliation_guard()'),
  ('zukait_stock_command(text,text,text,jsonb)'),
  ('zukait_stock_cutoff_eligible(timestamp with time zone)'),
  ('zukait_stock_painting_actual_only(text,text,text,text,text,numeric)')
)
SELECT
 coalesce((SELECT jsonb_agg(jsonb_build_object('version',version,'name',name,'digest',md5(array_to_string(statements,E'\n')),'chunks',cardinality(statements)) ORDER BY version) FROM supabase_migrations.schema_migrations WHERE name='package_2_actual_material_master' OR version='20261215140500'),'[]') AS migrations,
 (SELECT jsonb_object_agg(f.signature,jsonb_build_object('body',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'safe_path',p.proconfig=ARRAY['search_path=""'],'security_definer',p.prosecdef,'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE'),'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),'private_acl',NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE' AND (a.grantee NOT IN (p.proowner,'service_role'::regrole) OR (a.grantee<>p.proowner AND a.is_grantable))))) FROM new_functions f JOIN pg_proc p ON p.oid=to_regprocedure('public.'||f.signature)) AS new_functions,
 (SELECT jsonb_object_agg(f.signature,md5(p.prosrc)) FROM prior_functions f JOIN pg_proc p ON p.oid=to_regprocedure('public.'||f.signature)) AS prior_functions,
 (SELECT jsonb_object_agg(t.tgname,jsonb_build_object('enabled',t.tgenabled,'definition',md5(pg_get_triggerdef(t.oid)),'body',md5(p.prosrc)) ORDER BY t.tgname) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.workshop_state'::regclass AND NOT t.tgisinternal AND t.tgname<>'zz_painting_actual_state_guard') AS preserved_triggers,
 EXISTS(SELECT FROM pg_trigger t WHERE t.tgrelid='public.workshop_state'::regclass AND t.tgname='zz_painting_actual_state_guard' AND NOT t.tgisinternal AND t.tgenabled='O' AND t.tgfoid=to_regprocedure('public.zukait_guard_painting_actual_state()') AND t.tgtype=31 AND t.tgattr::text=(SELECT attnum::text FROM pg_attribute WHERE attrelid=t.tgrelid AND attname='data') AND t.tgqual IS NULL AND t.tgnargs=0) AS actual_guard,
 EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.zukait_purchase_invoices'::regclass AND tgfoid=to_regprocedure('public.zukait_invoice_price_reconciliation_guard()') AND tgenabled='O') AS invoice_guard,
 (SELECT count(*)::integer FROM pg_trigger WHERE tgname='ns2_freeze_guard' AND tgenabled='O' AND tgfoid=to_regprocedure('public.zukait_ns2_freeze_guard()')) AS freeze_guards,
 (SELECT frozen FROM public.zukait_ns2_write_control WHERE id) AS stock_frozen;
