# NS2 database installation order

1. Keep the existing Workshop state, staff authentication, compact stock, Mechanical stock and purchase-invoice schema installed. The NS2 migration checks these prerequisites and uses their current tables. The purchase invoice table must support the posted status and invoice fingerprints used by the existing Accountant purchase gate.
2. Apply `20261211115900_ns2_signed_stock_and_painting.sql`. It checks the existing Workshop revision commit, installs the QA-verified section wrapper if missing, transitions stock constraints, and adds the signed commands and the Painting RPCs and guard in the same migration transaction. It leaves existing assignment dates, balances, lots and history intact.
3. Apply `20261211120000_consumables_stock_counted_read.sql`. It grants the counted read to the service role and retains an existing implementation where present.

The section commit definition was read using `pg_get_functiondef` in isolated QA project `omqgkqknbdcnotabffek`. It locks the main Workshop row, checks its revision and delegates to the existing Workshop commit. A differing installed wrapper requires review. The three security-definer Painting issue commands and their private commit helper require the same owner. The helper has no service-role execute grant.

## Deferred invoice authority

Task 3.2 must reconcile `purchase_invoice_correction_candidate.sql` with `CONSUMABLES_PURCHASE_INVOICE_CORRECTION.sql`, `ACCOUNTANT_STOCK_ENTRY_AUTHORITY.sql` and `ACCOUNTANT_STOCK_ADJUST_CANCEL_AUTHORITY.sql` in `supabase/staged/`. Those files overlap on the invoice revision and status, audit table, and correction and cancellation RPCs. The signed stock migration preserves the existing Accountant stock action gate, including its exact in-progress invoice check for Accountant purchases. It applies no invoice DDL or RPC replacements. Task 3.2 still needs to account for deficit coverage in corrections and cancellation while retaining the current price-reconciliation and audit contract.
