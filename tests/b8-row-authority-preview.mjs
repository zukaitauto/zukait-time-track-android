import assert from 'node:assert/strict';
import { rowAuthorityPreview, rowAuthorityPreviewPath } from '../supabase/functions/workshop-api/extensions/row_authority_preview.js';

const project = 'https://omqgkqknbdcnotabffek.supabase.co';
const user = { id: 'qa-b4-b8-manager-fixture', role: 'Manager', name: 'Fixture' };
const calls = [];
const rpc = async (...args) => {
  calls.push(args);
  return { data: { rows: [{ employee_id: 'qa-b1-emp-b8-fixture', status: 'Working' }], revision: 4 } };
};
const handle = overrides => rowAuthorityPreview({ project, user, action: 'live_status', sessionHash: 'fixture-hash', rpc, now: () => 100, ...overrides });

assert.equal(rowAuthorityPreviewPath('/functions/v1/workshop-api-b8-preview'), true);
assert.equal(rowAuthorityPreviewPath('/functions/v1/workshop-api-b8-preview/extra'), true);
assert.equal(rowAuthorityPreviewPath('/functions/v1/workshop-api'), false);
assert.equal(rowAuthorityPreviewPath('/functions/v1/workshop-api-b8-preview-v2'), false);
for (const action of ['load', 'save', 'employee_time_action', 'time_management', 'manager_job_full_edit', 'qc_delivery']) {
  assert.deepEqual(await handle({ action }), { status: 409, body: { ok: false, code: 'b8_preview_read_only' } });
}
for (const overrides of [
  { project: 'https://pjknotnjkufadqavcmii.supabase.co' },
  { user: { ...user, id: 'MGR001' } },
  { user: { ...user, role: 'Employee' } },
  { user: null },
]) assert.equal((await handle(overrides)).status, 403);
assert.equal(calls.length, 0);
const response = await handle({});
assert.deepEqual(calls[0], ['zukait_qa_b8_live_status', { p_token_hash: 'fixture-hash' }]);
assert.equal(response.status, 200);
assert.equal(response.body.rows[0].status, 'Working');
assert.equal(response.body.server_time, 100);
assert.equal((await handle({ rpc: async () => ({ error: { message: 'b8_preview_forbidden' } }) })).status, 403);
assert.equal((await handle({ rpc: async () => ({ data: null }) })).status, 503);
console.log('B8 preview path, QA role gating, no legacy write fallback and response contract passed.');
