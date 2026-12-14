import test from "node:test";
import assert from "node:assert/strict";
import { jobEditAuditPage, withServerJobEditAudit } from "../supabase/functions/workshop-api/extensions/job_edit_archive.js";

const archived = { job:"JC100", reason:"historical" };
const tail = { job:"JC100", reason:"current" };
const marker = { snapshotRevision:10, prefixCount:2 };
const current = { jobEditArchive:marker, jobEdits:[tail], jobs:[{ no:"JC100" }] };

test("V446 full snapshots and archived snapshots keep only the authoritative audit", () => {
  const submitted = [
    { jobEdits:[archived, archived, tail] },
    { jobEdits:[] },
    { jobEditArchive:marker, jobEdits:[{ ...tail, reason:"changed" }, archived] },
    { jobEditArchive:marker },
  ];
  for (const snapshot of submitted) {
    snapshot.jobs = [{ no:"JC100", remarks:"updated" }];
    const normalized = withServerJobEditAudit(snapshot, current);
    assert.deepEqual(normalized, { ...current, jobs:snapshot.jobs });
    assert.notStrictEqual(normalized, snapshot);
  }
});

test("unarchived snapshots retain legacy behavior", () => {
  const full = { jobEdits:[archived, archived, tail], consumables:[] };
  assert.strictEqual(withServerJobEditAudit(full, { jobEdits:[] }), full);
});

test("paged reads select the correct RPC and revision-bound cursor", async () => {
  const calls = [];
  const data = { ok:true, revision:11, rows:[{ audit_position:3, payload:tail }], next_position:3 };
  const admin = { rpc:async (...args) => { calls.push(args); return { data }; } };
  const first = await jobEditAuditPage(admin, { limit:1 });
  const second = await jobEditAuditPage(admin, { job_card:" jc100 ", before_position:3, expected_revision:11 });
  assert.deepEqual(first, { status:200, body:data });
  assert.equal(second.status, 200);
  assert.deepEqual(calls, [
    ["zukait_job_edit_all_page", { p_before_position:null, p_expected_revision:null, p_limit:1 }],
    ["zukait_job_edit_current_page", { p_before_position:3, p_expected_revision:11, p_limit:50, p_job_no:"JC100" }],
  ]);
});

test("invalid cursors are rejected before reading, and stale pages return conflict", async () => {
  const invalid = [
    { before_position:2 }, { before_position:-1, expected_revision:3 },
    { expected_revision:"3" }, { limit:101 }, { job_card:" " }, { job_card:["JC100"] },
  ];
  for (const request of invalid) {
    const response = await jobEditAuditPage({ rpc:() => assert.fail("unexpected database read") }, request);
    assert.equal(response.status, 400);
  }
  const admin = { rpc:async () => ({ data:{ ok:false, code:"audit_revision_changed", revision:12 } }) };
  assert.equal((await jobEditAuditPage(admin, { before_position:3, expected_revision:11 })).status, 409);
});
