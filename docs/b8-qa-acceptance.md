# B8 QA acceptance checkpoint

The write cutover is blocked. The regular Workshop API still serves the legacy authority. The separate `workshop-api-b8-preview` deployment on the QA project serves B5/B6 live status for dedicated synthetic Manager and Supervisor identities. Its allowlist contains one read action. It rejects writes and has no legacy fallback. The preview checks the staff session again in its service-role-only RPC.

## Passed

- The Delivered Pending Parts regression now exercises the actual bucket. Received, verified, fitted, settled and returned parts no longer satisfy the test's pending condition. A delivered list with an outstanding ordered item still matches. The Ready-layer assertion is scoped to that layer.
- Chromium and WebKit passed the existing Manager Job Card number-edit regression at phone and tablet widths. The missing WebKit libraries were supplied from an isolated local dependency directory. Android native-update pre-install sync and the session bridge passed their existing regressions.
- The existing outage and Pause journal regressions cover failed transport, lost acknowledgements, exact-ID retry, account isolation and preservation of unsaved timer actions on the legacy path.
- A PostgreSQL 17 custom-format backup and restore reproduced synthetic live status, the legacy snapshot, a Job Card receipt, a timer audit and the preview execute-grant boundary. The rehearsal used a disposable local cluster.
- The local snapshot fence rejected protected section changes, snapshot replacement, deletion and truncation. An unrelated parts update succeeded. The fence is a rehearsal component. Attaching it to hosted QA now would block existing workflows that still save through the protected sections.

## Hosted QA reconciliation

Read-only preflight at legacy revision 867.

| Section | Legacy identifiers | Candidate rows | Missing from candidate |
|---|---:|---:|---:|
| Job Cards | 25 | 0 | 25 |
| Assignments | 18 | 0 | 18 |
| Work sessions | 22 | 0 | 22 |
| Timer audits | 23 | 0 | 23 |

The preflight found no duplicate or missing legacy identifiers in these sections. All 88 identifiers failed the corresponding synthetic candidate namespace check. A catalogue scan identified 17 functions whose stored source includes direct writes to `workshop_state`. This count describes textual matches, so indirect, dynamic, trigger and external writes still require coverage.

## Release gate

The open work is a backfill that preserves existing identities and references, verified write routing for B1–B7 under one authority, compatibility for the remaining legacy modules, and rollback from the latest acknowledged row state. An old snapshot cannot safely restore a writer after the candidate has accepted transactions.

Full Android device acceptance, the all-role cutover regression, matched before/after authenticated API and database/memory measurements, and a hosted-data restore rehearsal are still open. The local restore does not establish coverage of existing hosted backup scripts for a future row-authority schema. There is no verified release candidate for owner approval at this checkpoint.

## Authenticated API smoke

The hosted QA preview returned one Working fixture row for both a Manager and a Supervisor. It denied the Employee fixture (403) and blocked snapshot save and QC write requests (409), including a nested preview URL.

Five preview Manager reads had a median wall time of 8.07 seconds and a 531-byte JSON response. Three reads on the existing QA endpoint had a median of 6.03 seconds and a 1,888-byte response. These samples came from different row populations, one versus four. They establish the endpoint contract and observed transport timing only. They establish neither a speedup nor a comparable network, database or memory reduction.

Chromium and WebKit then ran the shared `cloud_sync.js` live-status read against the hosted preview with a synthetic Manager session. Both applied the confirmed Working row and blocked a fresh pull while offline. The QA browser harness routes only that request to the preview. The deployed Android and Web endpoints were untouched. Cleanup readback returned zero fixture accounts, logins, jobs, assignments and sessions.

## Identity-preserving backfill checkpoint

Hosted QA staged revision 867 in the private `qa_b8` schema. Readback independently confirmed that reconstruction equals the current legacy JSONB document, including all 25 Job Cards, 18 assignments, 22 sessions and 23 timer audit records. Each staged row retains its original identifier, position and complete record. Reconstruction also retains the untouched workshop sections. Application database roles have no access to the staging schema.

The focused regression covers exact replay, stale source revision, duplicate identity rejection with no partial checkpoint, preservation of relationships, and reconstruction from a later revision while retaining earlier history. The PostgreSQL 17 custom-format rehearsal restored both staged revisions and reproduced the latest committed synthetic snapshot exactly. This is a checkpoint restore rehearsal. A rollback after authoritative row-level writes requires an integrated reverse projection and remains open.

The staged records are separate from the fixture-only B1–B7 write functions. The catalogue scan still finds 17 direct snapshot-write references, including duty-end processing, Reception commands, Mechanical commits and Accountant posting. The write fence remains detached while these paths depend on legacy writes. Full write routing, all-role device acceptance and comparable before/after workload and memory measurements remain release gates.
