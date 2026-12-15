# Package 2 production preflight — 15 December 2026

The direct Supabase connector recovered. The same production catalog query from the temporary workflow was rerun directly against `pjknotnjkufadqavcmii` and returned all four prerequisite checks true; Actual guard and Material Master function were not installed. The live `workshop-api` v181 source did not contain either new command or its feature gate. This confirms those new API routes are not present in the live backend; secret flag values themselves were not read. QA `omqgkqknbdcnotabffek` contains all seven function bodies byte-for-byte identical to the committed production migration (blob `326148c967bb713a62b98b9119a09028c0c9b59f`). Authenticated QA acceptance run 49559426935 passed.

Temporary CI runs 49560531917 and 49561256499 failed at credential/environment access, not the SQL assertions. Retire the temporary production workflow now that the existing direct connector is working; do not change protected environment restrictions. No production writes, activation, merge or deployment performed. Production secret values, release-order end-to-end validation and final activation approval remain separate release gates.

## Reproducible read-only catalog query

```sql
SELECT
  (SELECT count(*)=8 FROM unnest(ARRAY['workshop_state','staff_sessions','staff_credentials','zukait_stock_request_receipts','zukait_stock_reservations','zukait_stock_reservation_lots','zukait_stock_balances','zukait_stock_movements']) n WHERE to_regclass('public.'||n) IS NOT NULL) AS tables_ok,
  (SELECT count(*)=5 FROM unnest(ARRAY['zukait_commit_painting_issue_section(bigint,text,jsonb)','zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)','zukait_stock_painting_actual_only(text,text,text,text,text,numeric)','zukait_invoice_price_apply_commit(text,uuid,integer,text,jsonb,bigint,jsonb,jsonb,jsonb)','zukait_invoice_price_reconcile_commit(text,uuid,integer,text,text,text,jsonb,jsonb,bigint,jsonb,jsonb,jsonb)']) n WHERE to_regprocedure('public.'||n) IS NOT NULL) AS signatures_ok,
  EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='zukait_stock_command') AS stock_command_exists,
  EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='zukait_stock_cutoff_eligible') AS cutoff_exists,
  EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.workshop_state'::regclass AND tgname='zz_painting_actual_state_guard' AND NOT tgisinternal) AS actual_guard_already_installed,
  EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='zukait_material_master_atomic') AS material_master_already_installed;
```
