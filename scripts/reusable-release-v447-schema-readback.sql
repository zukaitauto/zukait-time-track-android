WITH writer AS (
  SELECT p.*
  FROM pg_catalog.pg_proc p
  WHERE oid=to_regprocedure('public.zukait_commit_workshop_time_rows(bigint,text,text,jsonb)')
), stock_functions(signature) AS (
  VALUES ('zukait_stock_counted_page(integer,text,text,text)'),
         ('zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)'),
         ('zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint)'),
         ('zukait_purchase_invoice_correct_lines(text,text,jsonb)'),
         ('zukait_purchase_invoice_cancel(text,text,jsonb)')
)
SELECT
  coalesce((SELECT jsonb_agg(jsonb_build_object('version', version, 'digest',
      md5(array_to_string(statements,E'\n'))) ORDER BY version)
    FROM supabase_migrations.schema_migrations
    WHERE name IN ('workshop_time_row_commands','20261213190000_workshop_time_row_commands')), '[]') AS migrations,
  (SELECT md5(prosrc) FROM writer) AS time_body,
  coalesce((SELECT NOT prosecdef AND proconfig=ARRAY['search_path=""']
     AND has_function_privilege('service_role',oid,'EXECUTE')
     AND NOT has_function_privilege('anon',oid,'EXECUTE')
     AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
     AND NOT EXISTS (SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a
        WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN (proowner,'service_role'::regrole))
     FROM writer),false) AS time_permissions,
  has_table_privilege('service_role','public.staff_credentials','SELECT')
    AND has_table_privilege('service_role','public.workshop_state','SELECT')
    AND has_table_privilege('service_role','public.workshop_state','UPDATE')
    AND has_table_privilege('service_role','public.workshop_state_history','SELECT')
    AND has_table_privilege('service_role','public.workshop_state_history','INSERT')
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass
      AND tgfoid=to_regprocedure('public.zukait_workshop_state_live_status_trigger()') AND tgenabled='O')
    AS time_dependencies,
  (SELECT count(*) FROM pg_trigger WHERE tgname='ns2_freeze_guard' AND tgenabled='O'
    AND tgfoid=to_regprocedure('public.zukait_ns2_freeze_guard()'))=13
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass
       AND tgname='zz_painting_issue_state_guard' AND tgenabled='O')
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.zukait_purchase_invoices'::regclass
       AND tgfoid=to_regprocedure('public.zukait_invoice_price_reconciliation_guard()') AND tgenabled='O')
    AND NOT EXISTS (SELECT FROM stock_functions f
       LEFT JOIN pg_proc p ON p.oid=to_regprocedure('public.'||f.signature)
       WHERE p.oid IS NULL OR NOT has_function_privilege('service_role',p.oid,'EXECUTE')
         OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
    AS stock_authority,
  (SELECT frozen FROM public.zukait_ns2_write_control WHERE id) AS stock_frozen;
