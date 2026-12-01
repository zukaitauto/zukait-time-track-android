# Step 6.6 — partial QA database acceptance, 2026-12-01

Scope: QA omqgkqknbdcnotabffek only. No production access or changes. No real employee persistence enabled. Starting evidence commit 7faa1f1808f2714a0db9c3cb3c47a1c8cfe495b6.

Re-executed Step 6.3.3 probe regression, all 17 Step 6.4 database scenarios, and Step 6.5 retry regression; all passed. Fixture writer remains inaccessible to anon/authenticated/service_role. No grants or flags changed.

Using the private synthetic-only fixture writer through the administrative SQL connector, created four isolated employees (qa65-emp-66-20261201-1 through -4), each with a productive and waiting assignment and waiting session. The fourth waiting session had a deliberately future start. Submitted five independent connector SQL calls in Promise.allSettled (one per employee plus duplicate employee 1). Three new sessions and receipts persisted, duplicate returned exact original receipt, and future waiting start failed P0001 waiting_start_in_future. Readback: 3 productive sessions, 3 receipts, 3 waiting closures and 3 waiting completions each at revision 2, 1 failed waiting session still open at revision 1. Corrected only synthetic future timestamp and retried same request: 4 productive sessions, 4 receipts, 4 closures/completions at revision 2. Exact fixture identities cleaned in finally. No permanent history removed.

Measured server-side elapsed ms (including function invocation and lock acquisition): 8.545, 7.835, 8.153, rejected 6.130, duplicate 4.182, recovery 7.881. Initial five connector submissions elapsed 11383 ms wall time; successful server timestamps 1796133415876, 1796133418077, 1796133420711 show staggered execution. Parallel submission does not prove simultaneous PostgreSQL execution or contention. No deadlock or timeout observed in this sample; do not claim a concurrency stress pass. No CPU/memory/IO load measurements or authenticated HTTP runs in this step yet.

Before and after baseline identical:

```json
{
  "audits": 23,
  "history": 862,
  "revision": 867,
  "sessions": 22,
  "audit_hash": "ab53d146cdebb5966683ba0f2f2362fc",
  "state_hash": "fcd618df8f58ca86c7b2cd76d66f9d9b",
  "assignments": 18,
  "reader_hash": "39f45cdb513713af491491c1b6afa277",
  "history_hash": "9d08092c2a48b842b7df2c1b9429873b",
  "session_hash": "bec861585095651a3d72da065c20f0c7",
  "assignment_hash": "76c434152fe9f3e3fa999f5b62d74372"
}
```

Status: partial PASS. Remaining: genuinely overlapping transactions and lock/deadlock/rollback tests under concurrent activity, resource measurements, and combined authenticated HTTP/local regressions. Keep persistent/mixed routes disabled. Do not mark Step 6.6 complete.
