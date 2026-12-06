# Timer authority cutover contract

Baseline: 5c046e5829f37cb8e854e058da3601d5cc2411ab. Prior QA branch: optimisation/staff-timer-row-level-20261201. This is a design gate, not an enabled runtime route.

## Authority and migration
Inventory every writer and reader of assignments, sessions, employeeTimeActionAudit, lastActions, job completion and live status. Include employee actions, Manager corrections, Supervisor reassignment, ID001 transfers, imports and recovery. Do not enable independent writes while legacy snapshot writers can overwrite them. Use a single authoritative store per migrated record family; legacy reads must project authoritative rows. Do not treat a stale JSON snapshot as a rollback source.

## Transaction contract
Authenticate employee on server, validate ownership and event type, serialize per employee and request, and serialize shared job completion where necessary using consistent lock ordering. Persist affected session, assignment, audit, request receipt, job completion and live status atomically. Replays return the original receipt; conflicting reuse is rejected. Preserve server timestamps and original metadata. Resume must match existing transition semantics. ID001 closure and productive start are one transaction.

## Acceptance gates
- Compare existing transition results against row-level candidates for Start, Resume, Pause, Finish, STOP_ID001 and invalid actions.
- Test Manager corrections, reassignment, ID001 transfer, duty hours, overlap, repeat work, efficiency and incentives.
- Test simultaneous employees, same employee on two devices, same job completion, lost acknowledgement, stale revisions and rollback.
- Verify authenticated role boundaries and deny direct unauthorized database access.
- Reconcile all affected records and reports before and after isolated restore and QA cutover.
- Measure database and end-to-end latency, memory, CPU, IO and network against baseline.
- Keep production unchanged until compatible readers and all writers are verified; rollback must preserve every acknowledged transaction.

Prior QA candidates are synthetic-only. Do not remove fixture guards to deploy them. No additional Supabase cost or permanent history deletion. Existing UI remains unchanged.
