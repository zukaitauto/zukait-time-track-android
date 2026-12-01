# Step 6.5 — authenticated HTTP retry acceptance

Status: **PASS — complete within synthetic-only QA scope**, 2026-12-01 (Asia/Muscat).

Repository: zukaitauto/zukait-time-track-android. Branch: optimisation/staff-timer-row-level-20261201. Starting head: 6c33716ce5df13831b7b21ebad4cf699272c3059. Prerequisites: Step 6.4 at 54717d00c7a80a9c7d7d0c00c89d3d3d014c73f2 and its acceptance record; synthetic fixture writer at 90f18b61d8d7c0f766fb50c2c5f8d85bfd57c633.

Only **omqgkqknbdcnotabffek** was accessed. Production was not accessed or changed. No billing, compute, subscription, scheduler, or history-migration settings changed. No paid service or new project was created. Real-employee persistent writes and mixed read/write activation remain disabled. Step 6.6 was not started.

## Authenticated HTTP verification

**26/26 actual HTTP checks passed**: 20 enabled checks, two failure-retry checks, live session revocation, disabled before, disabled after, and removed-session rejection. The enabled count includes one successful response whose body was deliberately discarded to simulate a lost acknowledgement; the other 25 checks have parsed response bodies. Raw timestamped responses are in the six step_6_5 HTTP/disabled JSON files.

Two HTTP submissions were initiated concurrently without awaiting either, with identical request, employee, assignment and session identities but different device IDs and client timestamps. Both returned HTTP 200 and identical receipts. A separate later request returned that same committed receipt. Device A won in this run: clientAt 1111, deviceId device-A, serverAt **1796132584781**. Both original autoStoppedSessionIds and autoStoppedAssignmentIds were retained.

The lost-response case committed a different synthetic request, then discarded its successful HTTP response body without parsing it. A later request from recovery-device with clientAt 4444 recovered the stored original receipt: clientAt 1111, deviceId device-A, serverAt **1796132586346**. This is an acknowledgement-loss simulation, not a claim of an induced network outage.

Conflicting session reuse returned 409 request_conflict. Cross-employee request reuse returned 409 employee_time_action_id_conflict through the existing action validator. A distinct request while the employee was active reached the writer and returned 409 employee_time_already_active, without a new period or receipt.

A future waiting start caused 409 waiting_start_in_future. Committed readback confirmed no request receipt or productive session and unchanged waiting revision 1. After correcting only that synthetic waiting timestamp, the same request succeeded with clientAt 5555 and retry-device; a later replay retained that receipt unchanged (serverAt **1796132613881**).

Manager access, missing/invalid/revoked sessions, inactive and must-change accounts, invalid API key, outside-reserved employee identity, real assignment identity, unsupported Pause and the ordinary persistent route were rejected. An initially valid session was revoked and immediately rejected with 401; after cleanup its old token also returned 401.

## Persisted database evidence

These HTTP receipts were actually committed across separate transactions; none was pre-seeded. Database readback after all replays and shutdown proved exactly **three receipts and three productive sessions**, one per successful synthetic employee/request. The concurrent employee had two ID001 sessions; loss and failure employees had one each.

All **four** ID001 sessions ended exactly at their corresponding productive start and audit serverAt. Each waiting session and assignment revision was exactly 2 (one increment from seeded revision 1). Productive sessions and receipts stayed at revision 1. Original waiting start, reason and nested metadata survived. No replay closed ID001 again.

step_6_5_evidence.json includes the actual before-repair rows, final persisted rows, permission matrix, cleanup result, baseline results, regression results and deployed function metadata. step_6_5_acceptance_check.mjs verifies receipt equality between HTTP and database evidence, timestamps, closure revisions, shutdown, cleanup, baseline equality and source compatibility.

## Isolation, authentication and shutdown

The separate workshop-api-retry-qa function uses the existing staff-session token hashing, relational account/revocation checks, exact employeeTimeTransition implementation, and database transport. It has the exact QA URL guard. verify_jwt=false is intentional because this application authenticates its custom x-zukait-session header and exact project publishable API key, rather than Supabase Auth JWTs. No service credential is exposed.

The route accepts only reserved qa65 synthetic identities and START actions. A private database gate defaults to false, expires automatically, and is checked by both the route and transactional writer. The gate is an alternative to modifying project-wide secrets; existing function metadata and source were untouched.

The public RPC is SECURITY INVOKER and temporarily executable only by service_role. Its private SECURITY DEFINER bridge is narrowly scoped: it locks the gate, checks active nonrevoked Employee credentials against the supplied token hash, and invokes only the existing synthetic fixture writer. This avoids granting the service role direct execution of the private fixture writer or update authority over the gate. The original fixture writer's guard rejects any employee owning nonsynthetic assignment/session rows. All functions fix search_path to pg_catalog.

Shutdown set enabled=false and expiry to negative infinity, then revoked service_role/PUBLIC/anon/authenticated execution on both write bridges and the fixture writer. All **nine permission checks are false**. A still-valid synthetic session then received 404 qa65_disabled. Disabling takes the gate row lock, so it waits for any already-running writer before completing.

Nine disposable staff credentials and sessions were revoked/removed. Cleanup deleted only this generated run's synthetic private rows using exact employee identities and reserved row prefixes. Final counts: **0 credentials, 0 staff sessions, 0 assignments, 0 timer sessions, 0 receipts**. No original record or permanent history was deleted. Only the disabled gate and inaccessible test function definitions remain; the read-only gate-status RPC remains service-only.

QA security advisor returned only INFO rls_enabled_no_policy notices for existing server-only tables, with no finding on the new gate or bridges. The advisor output is retained in the evidence. [Advisor explanation](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy).

## Preservation checks

Before fixtures and after cleanup/regressions, full hashes matched exactly:

| Record set | Before / after | Full-row MD5 |
| --- | --- | --- |
| Assignments | 18 / 18 | 76c434152fe9f3e3fa999f5b62d74372 |
| Sessions | 22 / 22 | bec861585095651a3d72da065c20f0c7 |
| Audits | 23 / 23 | ab53d146cdebb5966683ba0f2f2362fc |
| Shared state | revision 867 / 867 | fcd618df8f58ca86c7b2cd76d66f9d9b |
| Shared history | 862 / 862 | 9d08092c2a48b842b7df2c1b9429873b |
| Compatible reader | unchanged | 39f45cdb513713af491491c1b6afa277 |

Existing QA Workshop API checksum remains **877335c2a8e31c2bc266c1be517818fe81beab87769889f0a857a344097a5e41**, version 60, source updated_at 1796054103328. Existing Step 6.4 probe remains version 6/checksum 595eecd57c50637fb7fc0059cb9b78a2fbacc0e05efa969c9ac5643ab8fa94be. New retry function is version 1/checksum **461a192adc0dc189f785d9e4fb0f651e8c1f705388a8ccb57bdc3aff967f537c**.

## Regression checks

Passed after synthetic cleanup: step_6_5_retry_regression.sql (stale failure/retry, exact replay, session conflict, cross-employee conflict, active distinct request, fixture guard and denied execution); all 17 step_6_4_regression.sql scenarios including partial-failure rollback; and step_6_3_3_probe_regression.sql.

Local checks passed: tests/staff-timer-step-6-4.mjs, id001-server-stop.mjs, id001-assignment-uniqueness.mjs, employee-running-session-authority.mjs, employee-finish-server-authority.mjs, exact retry-route transition-source comparison, consolidated evidence checker and git diff --check.

## Reproduction on an authorized clean QA baseline

All files remain outside deploy-all paths. Explicitly target omqgkqknbdcnotabffek for every remote operation.

1. Capture step_6_4_baseline.sql. Apply step_6_5_http_bridge.sql once on QA if absent. Deploy only workshop-api-retry-qa (index.ts, database_fetch.js, deno.json) with custom staff authentication.
2. Run node step_6_5_fixtures.cjs SCRATCH. Keep SCRATCH/config.json private and uncommitted; it contains disposable tokens. Apply fixtures.sql from that directory.
3. Set QA_PUBLISHABLE_KEY to QA's publishable key. Run node step_6_5_http.mjs SCRATCH/config.json EVIDENCE disabled-before.
4. Apply step_6_5_http_activate.sql and run phase enabled. Inspect step_6_5_failure_readback.sql before repair. Apply SCRATCH/repair.sql and run phase retry. Apply SCRATCH/revoke.sql and run phase revoked.
5. Always apply step_6_5_http_shutdown.sql in cleanup/finally handling, including after a failure. Run disabled-after with the still-valid loss identity. Before deleting fixtures, run step_6_5_persisted_readback.sql and retain the actual rows.
6. Apply SCRATCH/cleanup.sql (revocation precedes removal), run phase removed, rerun the three database regressions, baseline query and security advisor. Compare complete hashes and verify zero synthetic rows and denied grants. Delete the disposable token config.
7. Run node step_6_5_acceptance_check.mjs against the consolidated saved evidence.

The existing prior database concurrency results supplied for this continuation remain prerequisites; this record adds actual authenticated HTTP acceptance and independently reruns the committed regressions. Completion applies to Step 6.5 synthetic QA acceptance only, with all persistence paths shut down afterward.
