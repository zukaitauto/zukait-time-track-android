DO $ns2$
DECLARE
  f regprocedure;
  name text;
  body text;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'zukait_stock_command(text,text,text,jsonb)',
    'zukait_stock_counted_page(integer,text,text,text)',
    'zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)',
    'zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint)',
    'zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint)',
    'zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint)',
    'zukait_purchase_invoice_correct_lines(text,text,jsonb)',
    'zukait_purchase_invoice_cancel(text,text,jsonb)'
  ] LOOP
    f := to_regprocedure('public.'||name);
    IF f IS NULL OR has_function_privilege('anon',f,'EXECUTE')
       OR has_function_privilege('authenticated',f,'EXECUTE')
       OR NOT has_function_privilege('service_role',f,'EXECUTE') THEN
      RAISE EXCEPTION 'Missing NS2 authority or unexpected grants for %',name;
    END IF;
    IF name LIKE 'zukait_purchase_invoice_%' THEN
      SELECT prosrc INTO body FROM pg_proc WHERE oid=f;
      IF strpos(body,'v_role is null')=0 OR strpos(body,'''Manager'',''Accountant''')=0
         OR strpos(body,'INVOICE_PRICE_RECONCILIATION_REQUIRED')=0 THEN
        RAISE EXCEPTION 'Accountant or reconciliation guard missing for %',name;
      END IF;
    END IF;
  END LOOP;

  IF has_function_privilege('service_role','public.zukait_commit_painting_issue_section(bigint,text,jsonb)','EXECUTE')
     OR has_table_privilege('service_role','public.zukait_painting_historical_issues','UPDATE')
     OR has_table_privilege('service_role','public.zukait_ns2_write_control','UPDATE') THEN
    RAISE EXCEPTION 'Internal compatibility or freeze controls are exposed';
  END IF;

  IF (SELECT count(*) FROM pg_trigger
      WHERE tgfoid='public.zukait_ns2_freeze_guard()'::regprocedure
        AND tgname='ns2_freeze_guard' AND tgenabled='O') <> 13 THEN
    RAISE EXCEPTION 'Incomplete NS2 freeze trigger installation';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass
      AND tgname='zz_painting_issue_state_guard' AND tgenabled='O'
  ) OR NOT EXISTS (
    SELECT FROM pg_trigger WHERE tgrelid='public.zukait_purchase_invoices'::regclass
      AND tgfoid='public.zukait_invoice_price_reconciliation_guard()'::regprocedure AND tgenabled='O'
  ) THEN
    RAISE EXCEPTION 'Painting legacy-write or invoice price reconciliation trigger missing';
  END IF;

  IF public.zukait_stock_cutoff_eligible('2026-11-30 19:59:59.999999+00')
     OR NOT public.zukait_stock_cutoff_eligible('2026-11-30 20:00:00+00')
     OR public.zukait_stock_cutoff_eligible(NULL) THEN
    RAISE EXCEPTION 'Historical stock eligibility cutoff changed';
  END IF;
END
$ns2$;
