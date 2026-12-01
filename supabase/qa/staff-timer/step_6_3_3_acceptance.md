# Step 6.3.3 — QA atomic Start/Resume rollback probe

Status: PASS. Verified on 2026-12-01 against QA project omqgkqknbdcnotabffek only.

## Deployment and source

The separate workshop-api-atomic-start-qa Edge Function, source deployment version 1 (final metadata version 3), exposes only qa_employee_time_start_probe. It reuses the existing API key allowlist, active-account/session-revocation/password-change checks, employee identity, job-number translation and employeeTimeTransition validation from branch head d8a2f735d995ab1244db3b321ff5b084eb54cb45. Its only timer writer is qa_timer_start_validated_probe, which calls the validated atomic writer and rolls back after readback. It never reports saved:true. The existing workshop-api source deployment checksum and updated_at remain unchanged. The two project-secret updates advanced its metadata version from 56 to 58 and the probe from 1 to 3; no existing Workshop API source was replaced.

All 62 local source files in the candidate dependency closure were retrieved. candidate-source-manifest.json records SHA-256 and Git blob SHA for each. The QA package is deliberately stored under supabase/qa, outside the normal deploy-all functions directory. Its npm Supabase dependency remains pinned at 2.57.4.

verify_jwt=false is required for the existing custom opaque staff-session contract; the function itself enforces the exact project publishable-key allowlist and validates the staff session against the database on every request. No credentials or opaque tokens are committed.

## Feature flag

ZUKAIT_QA_ATOMIC_START_PROBE_ENABLED was initially absent. An authenticated HTTP request returned 404 qa_timer_probe_disabled. It was temporarily set to true in QA for tests, then set to false. A final authenticated request again returned 404 qa_timer_probe_disabled. The final secret digest equals SHA-256(false). The hardcoded QA project guard is also retained.

## HTTP acceptance tests

20 requests passed their expectations: Start and Resume return 200 with probe_only:true, saved:false, rolled_back:true; invalid and other-employee assignments return 409; non-Employee role returns 403; missing/invalid/revoked/inactive/password-change-required sessions and invalid API key return 401. Unsupported PAUSE returns 409. A persistent employee_time_action request returns 400 unknown_action. Duplicate replays return 200 duplicate:true with the original audit metadata; conflicting payloads and another employee reusing the request ID return 409. Default-off and final-disabled requests return 404.

Resume uses the existing START contract against an assignment with a paused previous session. Duplicate acceptance uses a seeded prior audit fixture because a rolled-back successful probe intentionally persists no request receipt. Replaying a rolled-back Start runs another rollback probe; it does not pretend that the previous request was saved. See step_6_3_3_http_evidence.json for every actual response.

## Rollback and preservation

Direct database readback found zero persisted Start/Resume test sessions and zero new test audit records. The paused prior session remained paused. Six temporary staff identities/sessions, two assignment fixtures, one paused-session fixture and one duplicate audit fixture were removed; synthetic sessions were revoked first. Existing records were not deleted or rewritten.

Final baseline: 18 assignments, 22 sessions, 23 audit entries, shared revision 867, 862 shared-history entries. Before/after hashes match for the shared state and complete private assignment/session/audit rows (including record revisions and ordering). The compatible reader state hash remains 39f45cdb513713af491491c1b6afa277. No fixture accounts or sessions remain.

## Scope

Step 6.3.3 rollback-probe acceptance is complete. This does not enable persistent timer writes or a mixed read/write workflow. Production pjknotnjkufadqavcmii was never targeted by a tool call. No billing, compute, paid add-on or subscription settings changed. The existing migration and history were preserved.
