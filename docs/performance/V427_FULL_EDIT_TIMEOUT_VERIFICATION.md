# V427 Full Edit database performance correction — 2026-11-29

The owner reported JC 12176 Manager Full Edit save returning a database timeout. Production logs independently confirm a statement timeout at 07:15:01 UTC in `zukait_manager_full_job_edit_once`, nested compact path while reading the job from the shared workshop snapshot, and a second timeout at 07:15:07. The helper inefficiency is a contributing risk, not proof that the entire timeout is caused by audit comparison. Production authenticator statement/lock timeout remains 8 seconds.

## Verified correction
- Replace repeated audit-array element extraction with an exact whole-prefix comparison.
- Avoid redundant full-state JSONB copies in undo when audit arrays are unchanged.
- Retain all historic entries, exact undo/delta equality, role checks, locks, transactional writes and receipt format.
- Both functions remain non-public, service-role-only.
- Manager/Supervisor/Receptionist shared compact SQL helpers receive the fix without an APK change.

## QA evidence
QA project omqgkqknbdcnotabffek; matching production SQL save functions installed on QA, then tested with a rollback-only linked vehicle-location move fixture and 9,864 additional synthetic audit entries. QA workshop snapshot revision 865 was unchanged after rollback. Results:
| Role | SQL elapsed ms | Movement and MOVE audit exactly once | Prior history and unrelated state unchanged |
| --- | ---: | --- | --- |
| Manager | 5434.10 | yes | yes |
| Supervisor | 5823.88 | yes | yes |
| Receptionist | 5666.62 | yes | yes |

Manager exact request replay returned the identical receipt with no revision change. Eleven separate helper regression cases passed (append/reconstruct, unchanged state, prior audit alteration, deletion, wrong-job append, unrelated job and employee session alteration, absent/empty history transitions). Single synthetic helper measurement: delta comparison 490.71 ms before, 325.71 ms after. QA has a smaller job/session snapshot and the tests were sequential; concurrent production-size load is not independently established.

## Production deployment
Applied the guarded staged SQL to production pjknotnjkufadqavcmii. Post-deployment readback at 2026-11-29 07:31:30.995886 UTC:
- delta body MD5 ca2c42ce1e4a87769f0e8d7896561e4e
- undo body MD5 b56cc1a57f8b6646c9c2271b3e2172b6
- both identical to QA, anon/authenticated EXECUTE denied and service role allowed.
- workshop revision 18262 before and after, no current lock or IO waits; JC 12176 remains VWC. No production business records were edited.
- No plan/compute change, history deletion or stock reservation activation.
- SQL rollback script included; not executed.

Production retest of the actual JC 12176 save remains necessary. This is not full acceptance, and neither the fresh backup/restore nor real device workflow gate is marked passed.
