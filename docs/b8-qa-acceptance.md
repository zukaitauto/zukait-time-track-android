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

## Row-write and recovery rehearsal

The owner-only rehearsal uses original identifiers from the reconciled checkpoint. It records changed rows and their prior values, rejects stale revisions and request-ID reuse with changed input, and keeps timer audit rows append-only. It does not implement the domain permissions or business transitions of the actual Workshop API.

On hosted QA, a Job Card row change advanced the rehearsal from revision 867 to 868 and appeared in the recovery projection. The original checkpoint was unchanged. The entire rehearsal transaction was rolled back, and readback confirmed no rehearsal table, 88 retained staging records and exact legacy snapshot parity.

In a disposable PostgreSQL 17 cluster, a real row transaction updated a timer session and appended its audit. A simultaneous identical request on a second connection returned the same revision with one recorded receipt. A legacy snapshot write affecting sessions was rejected while a separate parts change succeeded. The custom-format backup restored the latest timer and parts changes. A local, exclusive-lock reverse cutover materialized that exact recovery image for legacy use. These checks cover the rehearsal scope. They do not prove rollback for the unconverted application writers.

### Hosted snapshot writer inventory

The fingerprints pin the hosted definitions reviewed for direct writes. They are review evidence and do not establish complete coverage of indirect or dynamically dispatched writers. All entries below still require integration or proof that their transaction has no authority over protected sections.

| Workflow | Database writer | Definition fingerprint |
|---|---|---|
| Timer and generic state | `private.commit_workshop_time_changes` | `c268d577d532525d51ceebb48015ab0e` |
| Timer and generic state | `public.zukait_pause_at_duty_end` | `976792007faedadcbe40951e998c2863` |
| Timer and generic state | `public.zukait_commit_workshop_manager_state` | `f9274c439eb105fe8d3f0bb4e704d315` |
| Timer and generic state | `public.zukait_commit_workshop_staff_edit` | `f06acd8d5734d1b9ff7a7a27f27e7ae5` |
| Timer and generic state | `public.zukait_commit_workshop_state_v2` | `b886b86345ec024805464f9f15ec9bf3` |
| Mechanical | `public.zukait_mechanical_commit` | `6eed521a32effbd1fb4e6065ed7fb78c` |
| Mechanical | `public.zukait_mechanical_deliver` | `25e5c9d7e222a2dd33af2c79d4ef2a86` |
| Mechanical | `public.zukait_mechanical_section` | `d5b23eeee4c853e5da71ad0693a8e059` |
| Reception and estimates | `public.zukait_reception_cash_base_command` | `1b7cf06698f690bf5e97d697a178f298` |
| Reception and estimates | `public.zukait_reception_estimate_command` | `e6219d01ff4ebc6a72f8b1c027d0a6e7` |
| Reception and estimates | `public.zukait_reception_identity_base_command` | `43bc7455bdaaaca7e8c4aba396c864f6` |
| Reception and estimates | `public.zukait_reception_management_base_command` | `b24c25b9f086f3dbeabaa4baefe13572` |
| Reception and estimates | `public.zukait_reception_role_base_command` | `b7b98bf6e24478220bd2146b55874f6c` |
| Reception and estimates | `public.zukait_reception_vehicle_changed` | `9e3f0b07ed8563eb8c2b483efa1785b1` |
| Reception and estimates | `public.zukait_reception_vehicle_command` | `96a6eb84174c9a73813ad7210fccaa71` |
| Reception and estimates | `public.zukait_save_workshop_estimate` | `08de67fa2dd5c3318d8c8e172600fbe6` |
| Accountant | `public.zukait_accountant_post` | `fa79ef0598b65d411a00ff0c00e9bd32` |

The estimate paths need separate treatment from Job Card and timer writes. The Reception vehicle-change trigger needs its caller and linked records included in cutover testing. Accountant and Mechanical paths update shared Job Card or assignment data and require their existing side effects to remain in the same transaction. A live fence or change of authority remains premature while those contracts are unverified.

## Shared compatibility layer

A single transaction-bound database trigger accepts snapshot updates through the existing workflow procedures and applies changes to the matching Job Card, assignment, session and timer audit rows. It checks the prior row state, preserves array order, retains prior row versions in append-only compatibility events, and rejects malformed IDs, changes without advancing the revision, snapshot replacement and truncation. The owner-only direct rehearsal writer rejects calls while the compatibility trigger is attached. Existing permission, workflow and revision checks remain in the original procedures. Disabling the trigger requires exact reconciliation with the latest compatible snapshot.

The compatibility regression passed ordering, history retention, service-role isolation, stale saves, divergence, atomic failure and rollback from the latest compatible save. In a hosted QA transaction, the deployed generic save procedure and compact employee timer save procedure each wrote through the shared trigger. Two protected rows changed, rollback of the compatibility mode reconciled at revision 869, and the outer test rollback restored revision 867. The staged snapshot still matched exactly and the temporary compatibility objects were absent afterward. These were database procedure calls with test changes, not authenticated client workflow tests.

### Matched hosted SQL benchmark

Six measured runs per path, using the same deployed generic save procedure, QA snapshot, Job Card change and projection input. Each run was rolled back so the same initial revision and data applied.

| Path | Median SQL time | Median shared blocks accessed | Workshop data payload |
|---|---:|---:|---:|
| Existing save | 49.553 ms | 671.5 | 59,221 bytes |
| Shared compatibility trigger | 76.960 ms | 1,049 | 59,221 bytes |

The compatibility trigger adds row work to snapshot saves. It does not eliminate full snapshot loads or writes, so the measured regression blocks adoption as the permanent hot path by itself. Direct application commands on authoritative rows, compatibility coverage for the remaining workflows, authenticated API and Android/Web write acceptance, and network and memory comparisons still lack release evidence.

## Direct Employee timer on the hosted preview

Preview Edge release 2 routes the normal `employee_time_action` request from the isolated Employee fixture cohort directly to the existing B1–B3 transactions. It returns the app's confirmed receipt and after-images. Scoped load, revision and live-status calls use the same row data. Authentication and ownership are checked in the database. The preview has no timer fallback to the legacy writer. The normal Workshop API routes are unchanged. The snapshot compatibility trigger remains disabled.

The shared Android/Web `cloud_sync.js` client ran in JSDOM against authenticated HTTPS on the deployed preview. Start, Pause, Resume and Finish succeeded. The test dropped the first Start reply after the server committed it. The same request returned the original receipt and the completed run had four receipts and two periods. Another Employee's Pause was denied. The Job Card completion confirmed and scoped readback returned Available. An injected audit constraint failure rolled back Start completely. Direct RPC access for the authenticated client role was denied. QA cleanup confirmed zero fixture accounts, Job Cards and periods, exact legacy snapshot parity, and 88 retained staged records.

The four first-attempt actions on the authenticated hosted preview ranged from 7.41 to 8.76 seconds in this test environment, with request JSON bodies of 254–307 bytes and response bodies of 1,255–1,310 bytes. These samples include network time. There is no matched before/after HTTP or memory benchmark.

### Matched hosted database START benchmark

Six samples per path on the same QA snapshot and synthetic Employee START after-image, with every test write rolled back. The legacy database procedure received the prepared session and audit arrays and live row. The direct procedure received the command and generated its own receipt and after-images. This measures database work and argument payload, excluding the legacy Edge planner, HTTP, client rendering and memory.

| Database path | Median SQL time | Median shared blocks accessed | JSON arguments |
|---|---:|---:|---:|
| Legacy compact timer commit | 47.219 ms | 653.5 | 15,669 bytes |
| Direct Employee timer command | 2.261 ms | 85 | 181 bytes |

The verified Employee path currently accepts fixture IDs only. It does not write the 88 staged legacy records. QC and Job Card writers, migration of remaining overlapping writers, activation and rollback of one authority for real workshop identities, and device acceptance remain open. This checkpoint is not a release candidate.

## Connected B4–B7 staff workflow on the hosted QA preview

Edge release 3 reuses the original B4–B7 JavaScript adapters through the QA preview. The standalone QA tests import the same modules. A fixed dispatcher is executable only by the Edge service role, rechecks the fixture session and delegates authorization and row mutations to the existing database functions. The browser cannot supply an RPC method, SQL text or a row write plan. The regular API writer is unchanged.

Hosted authenticated HTTP passed a connected flow with a Manager, Supervisor, Employee and designated Painting QC approver. It created a Cash Job Card and replayed the request, allocated the employee, started and finished the timer, rejected the Manager's Painting QC request, then accepted and replayed the designated approver's pass. The job and employee reports returned the resulting work. The existing B6/B7 tests passed after the adapter move, including edit, Mechanical and audit rollback behaviour. QA readback showed zero fixture accounts, Job Cards and periods, exact legacy parity and no compatibility bridge.

The preview accepts the existing `time_management` command plus fixture-only Job Card, QC and report commands. The hosted smoke covers allocation and the connected flow above. Manager time correction, ID001 transfers, Job Card edit and Mechanical/Final QC have prior isolated evidence and still need authenticated application acceptance. The 88 staged original records remain outside this write route. Nothing in this checkpoint changes Reception, Mechanical or Accountant snapshot ownership. Full device QA and matched HTTP, CPU and memory benchmarks remain release gates. The previously measured 95.2% SQL improvement applies to the matched timer benchmark only.
