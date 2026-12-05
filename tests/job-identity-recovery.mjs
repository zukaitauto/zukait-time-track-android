import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as vm from 'node:vm';

const protocol = fs.readFileSync('app/src/main/assets/job_identity_protocol.js', 'utf8').replaceAll('\r\n', '\n').trim();
const storage = new Map();
function client() {
 const localStorage = { get length() { return storage.size }, key: i => [...storage.keys()][i], getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
 const box = { window: {}, localStorage, Event: class { constructor(type) { this.type = type; } }, document: { body: null }, console };
 vm.createContext(box);
 vm.runInContext(protocol, box);
 return { box, api: box.window.zukaitJobIdentity };
}

// Test 1: Legacy journal must never auto-rebind to new Job Card identity
{
  console.log('Test 1: Legacy journal auto-rebind protection');
  const { box, api } = client();
  // Set up a legacy journal entry
  storage.set('zukait_job_identity_requests_v1', JSON.stringify({
    'old-request': { request_id: 'old-request', jobIdentityEpoch: 0 }
  }));
  // The legacy journal should NOT provide an epoch that auto-rebinds
  const prepared = api.prepare({ action: 'reception', command: { request_id: 'old-request' } });
  // Should not get a fresh epoch - legacy must stay frozen
  assert.equal(prepared.jobIdentityEpoch, undefined, 'Legacy request must NOT acquire fresh epoch interpretation');
  console.log('  PASS: Legacy journal not auto-rebound');
}

// Test 2: Exact retry stays frozen after a correction
{
  console.log('Test 2: Exact retry stays frozen after correction');
  const { box, api } = client();
  api.accept({ protocol: 1, epoch: 1 });
  // First prepare with new request gets epoch 1
  const first = api.prepare({ action: 'reception', command: { request_id: 'new-request' } });
  assert.equal(first.jobIdentityEpoch, 1, 'First new request should get epoch 1');
  // Accept the correction
  api.accept({ protocol: 1, epoch: 2 });
  // Exact retry of the same request_id should stay frozen
  const retry = api.prepare({ action: 'reception', command: { request_id: 'new-request' } });
  assert.equal(retry.jobIdentityEpoch, 1, 'Exact retry must stay frozen at epoch 1 after correction');
  console.log('  PASS: Exact retry stays frozen after correction');
}

// Test 3: Reload does not rebind saved retries
{
  console.log('Test 3: Reload does not rebind saved retries');
  const { box, api } = client();
  // Store a pending request
  storage.set('zukait_reception_pending', JSON.stringify({ action: 'reception', command: { operation: 'CREATE_DIRECT_JOB', request_id: 'old-request', job_card: '12219' } }));
  api.accept({ protocol: 1, epoch: 2 });
  // Reload should not rebind the saved retry
  const reloaded = api.prepare({ action: 'reception', command: { request_id: 'new-request' } });
  assert.equal(reloaded.jobIdentityEpoch, 1, 'Reload must not rebind saved retry to new epoch');
  console.log('  PASS: Reload does not rebind saved retries');
}

// Test 4: Offline event captures epoch at enqueue time
{
  console.log('Test 4: Offline event captures epoch at enqueue time');
  const { box, api } = client();
  api.accept({ protocol: 1, epoch: 1 });
  const offlineJs = fs.readFileSync('app/src/main/assets/v2/core/offline_queue.js', 'utf8');
  vm.runInContext(offlineJs, Object.assign(box, { navigator: { onLine: true } }));
  box.window.zukaitV2.queue.enqueue({ eventId: 'queued', type: 'SPARE_PART_LIST_CREATED', payload: { jobCard: '12219' } });
  assert.equal(box.window.zukaitV2.queue.read()[0].jobIdentityEpoch, 1, 'Offline event must capture epoch at enqueue time');
  console.log('  PASS: Offline event captures epoch at enqueue time');
}

// Test 5: Reload safety - retry retains original epoch
{
  console.log('Test 5: Reload retains original epoch after correction');
  const { box, api } = client();
  api.accept({ protocol: 1, epoch: 2 });
  const event = JSON.parse(storage.get('zukait_v2_event_queue_v1'))[0];
  assert.equal(api.prepare({ action: 'v2_commit_event', event }).jobIdentityEpoch, 1, 'Offline retry retains original epoch after reload');
  assert.equal(api.stamp(event).jobIdentityEpoch, 1, 'api.stamp retains original epoch');
  console.log('  PASS: Reload retains original epoch after correction');
}

// Test 6: Fresh after reload gets new epoch
{
  console.log('Test 6: Fresh request after reload gets new epoch');
  const { box, api } = client();
  api.accept({ protocol: 1, epoch: 2 });
  assert.equal(api.prepare({ action: 'reception', command: { request_id: 'fresh-after-reload' } }).jobIdentityEpoch, 2, 'Fresh request after reload gets new epoch');
  console.log('  PASS: Fresh request after reload gets new epoch');
}

// Test 7: Fresh metadata cannot bless older dirty workshop snapshot
{
  console.log('Test 7: Fresh metadata cannot bless older dirty workshop snapshot');
  const { box, api } = client();
  api.accept({ protocol: 1, epoch: 2 });
  api.setSnapshotEpoch(() => 1);
  assert.equal(api.prepare({ action: 'time_management' }).jobIdentityEpoch, 0, 'Fresh metadata cannot bless older dirty snapshot');
  api.setSnapshotEpoch(() => 2);
  assert.equal(api.prepare({ action: 'time_management' }).jobIdentityEpoch, 2);
  console.log('  PASS: Fresh metadata cannot bless older dirty snapshot');
}

console.log('\nAll Package A identity recovery tests passed!');
