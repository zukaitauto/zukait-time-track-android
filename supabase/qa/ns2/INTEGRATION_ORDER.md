# NS2 database installation order

1. Keep the existing Workshop state, staff authentication, compact stock and purchase-invoice schema installed. The NS2 migration checks these prerequisites and uses their current tables. The purchase invoice table must support the posted status and invoice fingerprints used by the existing Accountant purchase gate.
2. Apply `20261211115800_ns2_mechanical_prerequisite.sql` to install the three missing Mechanical stock tables with restricted permissions.
3. Apply `20261211115900_ns2_signed_stock_and_painting.sql`. It checks the existing Workshop revision commit, installs the QA-verified section wrapper if missing, transitions stock constraints, and adds the signed commands and the Painting RPCs and guard in the same migration transaction. It leaves existing assignment dates, balances, lots and history intact.
4. Apply `20261211120000_consumables_stock_counted_read.sql`. It grants the counted read to the service role and retains an existing implementation where present.

The section commit definition was read using `pg_get_functiondef` in isolated QA project `omqgkqknbdcnotabffek`. It locks the main Workshop row, checks its revision and delegates to the existing Workshop commit. A differing installed wrapper requires review. The three security-definer Painting issue commands and their private commit helper require the same owner. The helper has no service-role execute grant.

## Remaining ordered migrations

5. Apply `20261211120100_ns2_invoice_authority.sql` (unique version; supersedes the unregistered duplicate filename).
6. Apply `20261211130000_ns2_painting_historical_compatibility.sql`.
7. Apply `20261211135000_ns2_invoice_signed_correction.sql`.
8. Apply `20261211140000_ns2_stock_write_freeze.sql`.

The six migration files passed disposable PostgreSQL 17 installation in run 48829321597. Consolidated client regression passed 12/12 in run 48829684555. These results do not establish production migration-history compatibility.

Before production approval, verify existing migration versions and prerequisite function definitions, historical stock provenance and reconciliation, native Android acceptance, and the approved freeze/unfreeze procedure. Do not automatically enroll historical rows or create balancing movements without verified provenance. No production deployment is authorized by this document.

## Final regression evidence

- Seven ordered migrations, Mechanical permissions and reapplication, and December baseline correction with historical and December movement preservation: PASS, run 48833445675.
- Production read-only checks: no conflicting NS2 versions; four November carry-forward records totaling 11.4 L and OMR 38.300; ledger quantities and valuation reconcile. The rollback-default maintenance script is separate from migrations and requires explicit approval and fresh preflight.
- Branch comparison: architecture-v2 has three commits not in integration, affecting latest-version.json and release-manifest.json only. Preserve current release metadata; no merge authorized.
- Open: QA synthetic fixture provenance, native Android acceptance, final production prerequisite checks and explicit maintenance/deployment approval.

## Invoice production authority compatibility

Verified disposable PostgreSQL run 48835826240: Manager and Accountant role gates, 14 authorization cases, actual Accountant correction/cancellation, replay, stock valuation and audit, pending price reconciliation rejection with unchanged data, and retry after simulated reconciliation. Full price reconciliation RPC and authenticated Edge route acceptance are not established by this test. Production unchanged.
