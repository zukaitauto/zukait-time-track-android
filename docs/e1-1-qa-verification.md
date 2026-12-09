# E1.1 QA verification — 2026-12-09

Candidate commit: 95c59f08433efa548aaf667ac23ae12ff567501a.

Executed: rollback installation; anon/authenticated execute denied; five input/authorization rejection tests; isolated allocation, replay, payload conflict, duplicate assignment and audit checks; parallel same-request submissions (one assignment, one audit; overlap not independently instrumented); isolated schema cleanup.

QA snapshot revision 897: rebuilt 23 assignments, 27 sessions and 27 audit records with exact JSON equality. In temporary cloned tables, fixture allocation and replay produced 24 assignments, 27 sessions and 28 audits. Original 77 records matched exactly. Rolled back.

Remaining gates: different-request concurrency, immutable job identity and department authorization, actual backend authority and writer coordination, assignment position allocation without table-wide contention, authenticated integration and active-session regression. Existing private projection has 63 stale records and was not changed. Candidate is fixture-only, not production-ready. Do not merge or publish.
