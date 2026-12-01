# Step 6.4 — ID001 automatic closing compatibility

Status: **PASS — verified rollback-only QA acceptance**, 2026-12-01.

Repository: zukaitauto/zukait-time-track-android. Working branch: optimisation/staff-timer-row-level-20261201. Verified starting commit: 08e7e62ae613471402372fbc002ec513f2c1191b.

Only project **omqgkqknbdcnotabffek** was targeted. Production was not queried, deployed to, or changed. No billing, compute, subscription, history-migration or scheduling settings changed. Persistent independent timers and mixed read/write workflows remain disabled.

## Implementation

The existing QA atomic writer, compatible reader, validated bridge, rollback wrapper and deployed isolated function were inspected first. The existing `employeeTimeTransition` in `supabase/functions/workshop-api/index.ts` already defines the required closing fields. Those rules remain unchanged, and the isolated probe contains the identical function; the executable regression checks that equality.

The QA probe now passes the original target assignment, all employee open sessions and employee ID001 assignments into `private.qa_timer_start_id001_validated`. After locking the employee and request, the writer checks the shared revision, source revisions, target ownership/open state and exact expected records. Changed, added or removed waiting records fail closed. Productive conflicts and session ID collisions are rejected before waiting records are modified.

In one database transaction, productive Start/Resume closes every open, noncancelled ID001 session for that employee, completes each matching noncancelled ID001 assignment owned by the same employee, inserts the productive session and inserts its audit. One database clock sample supplies closing, completion, start and audit times. JSON merges preserve original waiting starts, reasons and other metadata. Audit preserves request/employee/session/assignment identities, clientAt, deviceId, autoStoppedSessionIds and autoStoppedAssignmentIds. No shared state or shared history is rewritten. ID001 Start retains idealCard, idealSafeVersion and ID001 status.

The public HTTP route invokes only `qa_timer_start_id001_validated_probe`, which reads the result through the compatible reader and then rolls the write transaction back. Successful responses state `probe_only:true`, `saved:false`, `rolled_back:true`. New functions are invoker functions with fixed search paths; PUBLIC, anon and authenticated cannot execute them. Only service_role can invoke the rollback wrapper and its private writer. Existing Step 6.3.3 writer/bridge/probe remain intact and pass their regression.

## Database acceptance

All **17 scenarios passed** in `step_6_4_regression.sql`: normal Start, Resume, ID001 Start, multiple ID001 auto-close, exact duplicate receipt and conflicting retry, stale target, stale waiting session, stale waiting assignment, missing/completed/wrong-owner target, productive conflict, session identity collision, stale snapshot, future waiting start, injected partial failure, and unauthorized database access.

The injected audit CHECK failure occurs after waiting rows have been updated and the new session inserted. Full before/after private-row comparisons prove that failure rolls everything back. Successful probe cases also compare all assignment/session/audit rows after rollback. Multiple waiting sessions end exactly when the productive session starts, preventing overlap; original waiting duration and metadata remain readable. Each scenario's fixtures are contained in a rolled-back subtransaction.

The original Step 6.3.3 probe regression also passed after fixture cleanup. Its first invocation while HTTP fixtures were present failed its precondition that compatible state equals the shared state; the rerun on its intended clean baseline passed. No implementation change was needed.

## HTTP acceptance

All **23 enabled checks passed**, plus authenticated flag-disabled checks before and after testing: **25/25 total**. Actual responses are in `step_6_4_http_evidence.json` and the two disabled evidence files.

Coverage includes normal Start, ID001 auto-close Start, retry after rollback, Resume with ID001 closure, ID001 Start, invalid assignment/job, other employee ownership, conflicting productive work, session ID collision, duplicate closure metadata, conflicting request reuse, Manager role rejection, missing/invalid/revoked/inactive/password-change sessions, invalid API key, unsupported Pause, and rejection of the persistent timer route.

Duplicate acceptance uses a seeded synthetic receipt, because a successful rollback probe intentionally persists no receipt. Its original audit and closing IDs are returned unchanged. Repeating a rolled-back request executes another rollback probe and never claims it was saved. Resume uses the existing START contract with a paused prior period.

Before cleanup, direct database readback verified zero new HTTP sessions, zero HTTP audit inserts, all three open waiting fixtures still open and their assignments unmodified. The one seeded closed waiting fixture and one seeded duplicate audit remained as seeded. Ten temporary staff identities/sessions and all synthetic private records were then removed; sessions were revoked first. Final fixture counts are all zero.

## Preservation and shutdown

Baseline was rechecked before tests and again after cleanup. `step_6_4_evidence.json` contains both results; all hashes match:

| Records | Before / after | MD5 of complete rows |
| --- | --- | --- |
| Assignments | 18 / 18 | 76c434152fe9f3e3fa999f5b62d74372 |
| Sessions | 22 / 22 | bec861585095651a3d72da065c20f0c7 |
| Audit | 23 / 23 | ab53d146cdebb5966683ba0f2f2362fc |
| Shared state | revision 867 / 867 | fcd618df8f58ca86c7b2cd76d66f9d9b |
| Shared history | 862 / 862 | 9d08092c2a48b842b7df2c1b9429873b |
| Compatible reader | unchanged | 39f45cdb513713af491491c1b6afa277 |

Hashes include private row revisions/positions and full shared state/history rows, not just record counts. No original records or permanent history were deleted.

The isolated function's source deployment is version 4; final metadata version is 6 after enabling/disabling the flag. Its checksum is 595eecd57c50637fb7fc0059cb9b78a2fbacc0e05efa969c9ac5643ab8fa94be. Existing Workshop API source checksum remains 877335c2a8e31c2bc266c1be517818fe81beab87769889f0a857a344097a5e41 and source updated_at remains 1796054103328. Its metadata advanced 58→60 solely with project secret updates; its source was not deployed.

Final `ZUKAIT_QA_ATOMIC_START_PROBE_ENABLED=false` digest: fcbcf165908dd18a9e49f7ff27810176db8e9f63b4352213741664245224f8aa. Authenticated shutdown returned 404 qa_timer_probe_disabled. QA security advisor returned only INFO notices for existing RLS tables with no policies; no new-function security finding. Private timer tables intentionally remain server-only.

## Local regressions and reproducibility

Passed: `tests/staff-timer-step-6-4.mjs`, `id001-server-stop.mjs`, `id001-assignment-uniqueness.mjs`, `employee-running-session-authority.mjs`, `employee-finish-server-authority.mjs`, and `git diff --check`.

For an explicitly authorized QA-only rerun, capture `step_6_4_baseline.sql`, apply `step_6_4_id001_atomic.sql` to QA, run `step_6_4_regression.sql`, and deploy only the isolated probe package. The fixture generator `step_6_4_fixtures.cjs <scratch-directory>` writes synthetic fixture SQL, disposable token config and cleanup SQL to that directory. Apply fixture SQL to QA, supply QA_PUBLISHABLE_KEY to `step_6_4_http.mjs <config> <evidence> [disabled|enabled]`, temporarily enable only the rollback flag, and always disable it in a finally block. Revoke/remove fixtures with the generated cleanup SQL, rerun the legacy regression and baseline query, and compare all hashes. Never commit the disposable token config.

This completes Step 6.4 compatibility acceptance in the isolated rollback scope. It does not authorize activation of persistent row-level timer writes or the mixed workflow; remaining rollout steps are unchanged.
