# Task 3.3 — QA evidence

Integration migration: `20261211130000_ns2_painting_historical_compatibility.sql`.

Executed rollback-only Supabase QA tests (not HTTP):
- Consolidated migration installation: PASS (eccbca34).
- Historical Actual 5 issued / 7 actual: physical and ledger deduction 2: PASS.
- Historical Actual exceeding available stock: negative physical and ledger: PASS.
- Mixed historical 5 / new reservation 3 / Actual 10: deduction 5 and reservation clearance: PASS.
- Immutable baseline after correction: PASS (d69e2b9).
- Full correction 5 to 9 then Actual 10: deduction 5 and ledger: PASS.
- Historical cancellation then Actual 7: deduction 2 and ledger: PASS (f9692cb).
- Legacy guard: receipt-free creation, modification and deletion rejected; unrelated save allowed (candidate tests).

Tests were executed across successive candidate revisions, not a single final consolidated regression run. No production deployment. QA fixtures rolled back.

Open gates: authenticated HTTP acceptance, final consolidated regression, verification of production historical provenance before allowlist enrollment. QA inventory had zero receipt-free Painting issues; no automatic enrollment. HTTP dispatch unavailable through current GitHub connector; previously referenced workflow path returned 404. Do not mark release ready.

## Final consolidated verification
Final migration at f9692cb: installation and reapplication PASS; combined mixed, negative, correction and cancellation transaction regression PASS, including physical balance, ledger and reservation assertions. All fixtures rolled back. This closes the consolidated functional regression gate above; authenticated HTTP acceptance and production historical provenance remain open.
