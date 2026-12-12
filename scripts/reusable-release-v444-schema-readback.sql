-- Read-only V444 stock and QC evidence. Keep the database frozen during readback.
-- The Management API records the reviewed file as one SQL chunk under its
-- migration name and assigns the history version at registration.
WITH qc_migrations AS (
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'version',version,'name',name,'chunks',cardinality(statements),
  'digest',md5(array_to_string(statements,E'\n'))
 ) ORDER BY version),'[]'::jsonb) evidence
 FROM supabase_migrations.schema_migrations
 WHERE name='workshop_targeted_qc' OR version='20261212090000'
), qc_required_rpc(signature) AS (VALUES
 ('zukait_qc_target_authorized(text,text)'),
 ('zukait_read_workshop_qc_target(text,text,text,jsonb)'),
 ('zukait_commit_workshop_state_qc_target(bigint,text,jsonb,boolean,text,text,jsonb)'),
 ('zukait_workshop_state_live_status_trigger()')
), qc_functions AS (
 SELECT jsonb_object_agg(r.signature,jsonb_build_object(
  'present',p.oid IS NOT NULL,
  'service',has_function_privilege('service_role',p.oid,'EXECUTE'),
  'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'definer',p.prosecdef,'search_path',p.proconfig,
  'owner',pg_get_userbyid(p.proowner),'body',md5(p.prosrc),
  'definition',md5(pg_get_functiondef(p.oid)),
  'acl_private',NOT EXISTS (
   SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
   WHERE acl.grantee<>p.proowner
    AND (acl.grantee<>'service_role'::regrole OR acl.is_grantable)
  )
 )) evidence
 FROM qc_required_rpc r LEFT JOIN pg_proc p ON p.oid=to_regprocedure('public.'||r.signature)
), qc_table AS (
 SELECT jsonb_build_object(
  'present',c.relkind='r',
  'owner',pg_get_userbyid(c.relowner),
  'rls',c.relrowsecurity,
  'service',has_table_privilege('service_role',c.oid,'SELECT')
    AND has_table_privilege('service_role',c.oid,'INSERT'),
  'anon',has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'),
  'authenticated',has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'),
  'acl_private',NOT EXISTS (
   SELECT FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
   WHERE acl.grantee<>c.relowner
    AND (acl.grantee<>'service_role'::regrole OR acl.is_grantable)
  ) AND NOT EXISTS (
   SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
   WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    AND acl.grantee<>c.relowner
    AND (acl.grantee<>'service_role'::regrole OR acl.is_grantable)
  ),
  'policy',(
   SELECT count(*)=1 AND bool_and(pol.polname='qc_receipts_service' AND pol.polcmd='*'
    AND pol.polpermissive AND pol.polroles=ARRAY['service_role'::regrole::oid]
    AND pg_get_expr(pol.polqual,pol.polrelid)='true'
    AND pg_get_expr(pol.polwithcheck,pol.polrelid)='true')
   FROM pg_policy pol WHERE pol.polrelid=c.oid
  )
 ) evidence
 FROM pg_class c WHERE c.oid=to_regclass('public.zukait_qc_request_receipts')
), qc AS (
 SELECT (SELECT evidence FROM qc_migrations) migrations,
  (SELECT evidence FROM qc_functions) functions,
  (SELECT evidence FROM qc_table) receipt
), required_rpc(signature,service,definer) AS (VALUES
 ('zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)',true,false),
 ('zukait_stock_command(text,text,text,jsonb)',true,false),
 ('zukait_stock_counted_page(integer,text,text,text)',true,false),
 ('zukait_stock_cutoff_eligible(timestamptz)',true,false),
 ('zukait_stock_eligible_reserved(uuid)',true,false),
 ('zukait_stock_assignment_price(text,text,text)',true,false),
 ('zukait_stock_mechanical_issue(text,text,jsonb)',true,false),
 ('zukait_stock_mechanical_return(text,text,jsonb)',true,false),
 ('zukait_stock_painting_reserve_batch(text,text,text,jsonb)',true,false),
 ('zukait_stock_painting_actual_only(text,text,text,text,text,numeric)',true,false),
 ('zukait_stock_painting_actual_batch(text,text,text,jsonb,boolean)',true,false),
 ('zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint)',true,false),
 ('zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)',true,true),
 ('zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint)',true,true),
 ('zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint)',true,true),
 ('zukait_purchase_invoice_save(text,text,jsonb)',true,false),
 ('zukait_purchase_invoice_correct_header(text,text,jsonb)',true,false),
 ('zukait_purchase_invoice_correct_lines(text,text,jsonb)',true,false),
 ('zukait_purchase_invoice_cancel(text,text,jsonb)',true,false),
 ('zukait_purchase_invoice_audit_list(text,uuid,integer)',true,false),
 ('zukait_commit_painting_issue_section(bigint,text,jsonb)',false,false),
 ('zukait_guard_painting_issue_state()',false,false),
 ('zukait_preserve_historical_painting_baseline()',false,false),
 ('zukait_ns2_freeze_guard()',false,true)
), rpcs AS (
 SELECT jsonb_object_agg(r.signature,jsonb_build_object(
  'present',p.oid IS NOT NULL,
  'service',has_function_privilege('service_role',p.oid,'EXECUTE'),
  'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'definer',p.prosecdef,'search_path',p.proconfig,
  'owner',pg_get_userbyid(p.proowner),'body',md5(p.prosrc)
 )) evidence
 FROM required_rpc r LEFT JOIN pg_proc p ON p.oid=to_regprocedure('public.'||r.signature)
), combined AS (
 SELECT version,name,cardinality(statements) chunks,md5(array_to_string(statements,E'\n')) digest,
  ARRAY[position('-- Mechanical stock prerequisites for NS2; install before signed stock commands.' in replace(statements[1],E'\r\n',E'\n')),
  position('-- Install after the compact stock schema and the existing Workshop state commit RPC.' in replace(statements[1],E'\r\n',E'\n')),
  position('-- Keep the existing counted-stock implementation where this RPC is already installed.' in replace(statements[1],E'\r\n',E'\n')),
  position('-- Upgrade candidate: reuse existing invoice and audit authority.' in replace(statements[1],E'\r\n',E'\n')),
  position('-- NS2 Task 3.3: historical Painting compatibility and legacy guard.' in replace(statements[1],E'\r\n',E'\n')),
  position('-- NS2 invoice signed quantity/value reconciliation. Existing invoice schema and audit required.' in replace(statements[1],E'\r\n',E'\n')),
  position('CREATE TABLE IF NOT EXISTS public.zukait_ns2_write_control(id boolean PRIMARY KEY CHECK(id), frozen boolean NOT NULL DEFAULT false);' in replace(statements[1],E'\r\n',E'\n'))] components
 FROM supabase_migrations.schema_migrations
 WHERE version='20261211175819'
), freeze_guards AS (
 SELECT jsonb_object_agg(c.relname,jsonb_build_object(
  'enabled',t.tgenabled::text,'type',t.tgtype,'function',p.proname,
  'schema',pn.nspname,'columns',t.tgattr::text,'unconditional',t.tgqual IS NULL AND t.tgnargs=0
 )) evidence
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE c.relnamespace='public'::regnamespace AND t.tgname='ns2_freeze_guard' AND NOT t.tgisinternal
), ledger AS (
 SELECT material_id,brand_id,sum(physical_delta) physical,sum(reserved_delta) reserved,sum(cost_delta) value
 FROM public.zukait_stock_movements GROUP BY 1,2
), december AS (
 SELECT jsonb_object_agg(m.request_id,jsonb_build_object(
  'quantity',m.physical_delta,'reserved',m.reserved_delta,'value',m.cost_delta,'actor',m.actor_id,
  'action',m.action,'exact_id',m.request_id='ns2-dec-baseline:'||md5(m.material_id||':'||m.brand_id),
  'note',m.note,'after_cutoff',m.recorded_at>=timestamptz '2026-11-30 20:00+00',
  'ledger_matches',b.physical=l.physical AND b.reserved=l.reserved AND b.stock_value=l.value,
  'november_quantity',(SELECT sum(before.physical_delta) FROM public.zukait_stock_movements before
    WHERE before.material_id=m.material_id AND before.brand_id=m.brand_id AND before.recorded_at<timestamptz '2026-11-30 20:00+00'),
  'november_value',(SELECT sum(before.cost_delta) FROM public.zukait_stock_movements before
    WHERE before.material_id=m.material_id AND before.brand_id=m.brand_id AND before.recorded_at<timestamptz '2026-11-30 20:00+00')
 )) evidence
 FROM public.zukait_stock_movements m
 LEFT JOIN public.zukait_stock_balances b USING(material_id,brand_id)
 LEFT JOIN ledger l USING(material_id,brand_id)
 WHERE m.request_id LIKE 'ns2-dec-baseline:%'
), preserved AS (
 SELECT jsonb_object_agg(name,jsonb_build_object('rows',rows,'digest',digest)) evidence FROM (
  SELECT 'workshop_issues' name,jsonb_array_length(coalesce(data->'consumables'->'issues','[]')) rows,
   md5(coalesce(data->'consumables'->'issues','[]')::text) digest FROM public.workshop_state WHERE id='main'
  UNION ALL SELECT 'workshop_actuals',jsonb_array_length(coalesce(data->'consumables'->'actuals','[]')),
   md5(coalesce(data->'consumables'->'actuals','[]')::text) FROM public.workshop_state WHERE id='main'
  UNION ALL SELECT 'workshop_consumables_audit',jsonb_array_length(coalesce(data->'consumables'->'audit','[]')),
   md5(coalesce(data->'consumables'->'audit','[]')::text) FROM public.workshop_state WHERE id='main'
  UNION ALL SELECT 'historical_issues',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY issue_id),''))
   FROM public.zukait_painting_historical_issues t
  UNION ALL SELECT 'reservations',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),''))
   FROM public.zukait_stock_reservations t
  UNION ALL SELECT 'locked_painting_lots',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),''))
   FROM public.zukait_stock_reservation_lots t
  UNION ALL SELECT 'locked_mechanical_lines',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),''))
   FROM public.zukait_stock_mechanical_lines t
  UNION ALL SELECT 'invoice_audit',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY request_id),''))
   FROM public.zukait_purchase_invoice_audit t
  UNION ALL SELECT 'invoices',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),''))
   FROM public.zukait_purchase_invoices t
  UNION ALL SELECT 'stock_balances',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY material_id,brand_id),''))
   FROM public.zukait_stock_balances t
  UNION ALL SELECT 'stock_movements',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),''))
   FROM public.zukait_stock_movements t
  UNION ALL SELECT 'qc_receipts',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY request_id),''))
   FROM public.zukait_qc_request_receipts t
 ) hashes
)
SELECT (SELECT to_jsonb(combined) FROM combined) migration,
 (SELECT frozen FROM public.zukait_ns2_write_control WHERE id) frozen,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.zukait_ns2_write_control'::regclass) control_rls,
 (SELECT bool_and(NOT has_table_privilege(role,'public.zukait_ns2_write_control','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  FROM unnest(ARRAY['anon','authenticated','service_role']) role) control_private,
 (SELECT evidence FROM freeze_guards) guards,(SELECT evidence FROM rpcs) functions,
 (SELECT to_jsonb(qc) FROM qc) qc,
 (SELECT count(*) FROM public.zukait_stock_balances b FULL JOIN ledger l USING(material_id,brand_id)
   WHERE (coalesce(b.physical,0),coalesce(b.reserved,0),coalesce(b.stock_value,0)) IS DISTINCT FROM
   (coalesce(l.physical,0),coalesce(l.reserved,0),coalesce(l.value,0))) ledger_mismatches,
 (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON t.tgfoid=p.oid
  WHERE NOT t.tgisinternal AND t.tgenabled='O' AND t.tgqual IS NULL AND
   ((t.tgrelid='public.zukait_painting_historical_issues'::regclass AND t.tgname='preserve_historical_painting_baseline'
    AND p.oid='public.zukait_preserve_historical_painting_baseline()'::regprocedure AND t.tgtype=23)
    OR (t.tgrelid='public.workshop_state'::regclass AND t.tgname='zz_painting_issue_state_guard'
    AND p.oid='public.zukait_guard_painting_issue_state()'::regprocedure AND t.tgtype=31))) historical_guards,
 (SELECT evidence FROM december) december,(SELECT evidence FROM preserved) preserved;
