# Shared Parts List status-save correction

Applies to every list through `sparePartsMain.transitionItem`, including Parts Waiting,
Purchaser actions, receipt batches, Supervisor verification and return transitions.
PL070 has no special handling. No records, server validation or database schema are changed.

The reported production failure has not been reproduced against the live database.
Code inspection confirmed that server refresh failures fell back to cached data and
that transitions previously published local revisions before receiving a database receipt.

## Behavior

- Refresh complete server history before validating a transition and deriving the next
  revision. Offline, failed, fallback and incomplete refreshes block the save.
- If status or receipt quantities changed since the user's view, refresh and require review.
- Retain server optimistic concurrency checks. A competing writer may still win after
  preflight; expose its rejection and refresh rather than bypassing validation.
- Require a matching event ID, server revision and timestamp before publishing success.
  Status changes are no longer acknowledged as successful offline queue submissions.
- Prevent duplicate submissions for the same part. Preserve a confirmed revision across
  delayed or lagging report refreshes, including after app restart. Accept newer revisions
  and explicit deletions. Preserve unrelated commercial changes while awaiting a receipt.
- Surface refresh/commit errors, including failure to refresh after a rejected save.

## Validation

`node tests/parts-status-confirmation.mjs`: ten runtime tests covering Manager,
Supervisor and Purchaser workflows, stale cache revisions, offline/failed refresh,
server rejection, timeout, duplicate clicks, delayed refreshes, lagging reports,
malformed receipts, incomplete pagination and concurrent commercial updates.

`node tests/v215-spare-parts-entry-regression.mjs`: 55 passing entry, invoice,
return, receipt, correction and conflict regressions. Existing Purchaser and Supervisor
UI fixtures now supply production-shaped database receipts and assert that offline
status attempts remain unconfirmed.

The full Node command manifest in `scripts/ci-full-regression.sh` has 248 checks.
247 pass after targeted reruns. `tests/native-dialog-lifecycle.mjs` cannot run because
`javac` is unavailable. Two initial SQL test failures were resolved by restoring exact
Git line endings in the local checkout, with no SQL changes. JavaScript syntax and
patch whitespace checks pass.

## Release hold

V427 remains unpublished. Do not merge this draft as release acceptance. No live
backend deployment, production record updates, APK publication or release dispatch
was performed. Authenticated live persistence checks, a two-device race test and
physical Manager/Supervisor/Purchaser acceptance remain required. The native-dialog
check and Android build must run in an environment with a JDK.
