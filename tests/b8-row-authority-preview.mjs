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
for (const action of ['load', 'save', 'employee_time_action', 'manager_job_full_edit', 'qc_delivery']) {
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

const timerUser = { id:'qa-b1-emp-b8-fixture', role:'Employee' };
const timerCommand = { action:'employee_time_action', event_type:'START', job:'qa-b1-job-fixture',
  assignment_id:'qa-b1-assignment-fixture', action_id:'request-1', new_session_id:'period-1' };
const timer = await handle({ user:timerUser, action:timerCommand.action, command:timerCommand,
  rpc:async (name,args)=>{
    assert.equal(name,'zukait_qa_b8_employee_time');
    assert.deepEqual(args,{p_token_hash:'fixture-hash',p_command:timerCommand});
    return { data:{ok:true,audit:{confirmed:true,id:'request-1'},status:'Working'} };
  }});
assert.equal(timer.status,200);
assert.equal(timer.body.audit.id,'request-1');
assert.equal((await handle({user:timerUser,action:'save'})).status,403);
assert.equal((await handle({user:timerUser,action:timerCommand.action,rpc:async()=>({error:{message:'stale_records'}})})).status,409);
assert.equal((await handle({user:timerUser,action:timerCommand.action,rpc:async()=>({error:{message:'any secret database error'}})})).body.code,'b8_preview_unavailable');
console.log('B8 fixture employee timer only uses the direct QA RPC and fails closed.');

const saveCard = {action:'b8_job_card_save',operation:'CREATE',requestId:'fixture',plan:{ignored:true}};
const newCard = await handle({action:saveCard.action,command:saveCard,rpc:async(name,args)=>{
  assert.equal(name,'zukait_qa_b8_staff');
  assert.equal(args.p_method,'job_save_create');
  assert.equal(args.p_token_hash,'fixture-hash');
  assert.deepEqual(args.p_args,[{operation:'CREATE',requestId:'fixture',plan:{ignored:true}}]);
  return {data:{ok:true,jobId:'qa-b1-job-fixture'}};
}});
assert.equal(newCard.body.jobId,'qa-b1-job-fixture');
assert.equal((await handle({action:'b8_qc_save',user:timerUser})).status,403);
assert.equal((await handle({action:'b8_job_card_save',user:{id:'MGR001',role:'Manager'}})).status,403);
assert.equal((await handle({action:'time_management',rpc:async()=>({error:{message:'time_permission_denied'}})})).status,403);
console.log('B8 staff methods are allowlisted, use the verified adapter, and deny other identities.');
