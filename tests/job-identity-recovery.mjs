import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const protocol=fs.readFileSync('app/src/main/assets/job_identity_protocol.js','utf8').replaceAll('\r\n','\n').trim();
const cloud=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
function boot(storage=new Map()){
 const localStorage={get length(){return storage.size},key:i=>[...storage.keys()][i],getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))};
 const box={window:{},localStorage,Event:class{constructor(type){this.type=type}},document:{body:null,getElementById:()=>null},console};vm.createContext(box);vm.runInContext(protocol,box);return {box,api:box.window.zukaitJobIdentity,storage};
}
const meta=epoch=>({protocol:1,epoch});
// 1. A pre-existing unbound journal is retained and never assigned today's directory.
{
 const storage=new Map([['zukait_pending',JSON.stringify({requestId:'legacy',job:'12219'})]]),before=storage.get('zukait_pending'),{api}=boot(storage);api.accept(meta(1));assert.equal(api.prepare({requestId:'legacy'}).jobIdentityEpoch,0);assert.equal(storage.get('zukait_pending'),before);
}
// 2. Original request IDs remain frozen across epoch changes and a real fresh runtime.
{
 const {api,storage}=boot();api.accept(meta(1));assert.equal(api.prepare({requestId:'original'}).jobIdentityEpoch,1);api.accept(meta(2));assert.equal(api.prepare({requestId:'original'}).jobIdentityEpoch,1);const reloaded=boot(storage).api;reloaded.accept(meta(2));assert.equal(reloaded.prepare({requestId:'original'}).jobIdentityEpoch,1);
}
// 3. Execute the actual cloud normalizer: only a fresh applied snapshot unlocks new work.
{
 const {api,storage}=boot();api.accept(meta(1));assert.equal(api.prepare({action:'employee_action',action_id:'timer-original'}).jobIdentityEpoch,1);api.accept(meta(2));const reloaded=boot(storage).api;reloaded.accept(meta(2));assert.equal(reloaded.prepare({action:'employee_action',action_id:'timer-original'}).jobIdentityEpoch,1);
}
{
 const {api,box,storage}=boot();box.state={jobIdentityEpoch:1,jobs:[{no:'12219',id:'PERMANENT-A'}]};api.setSnapshotEpoch(()=>box.state.jobIdentityEpoch);api.accept(meta(1));api.prepare({requestId:'old-click'});
 storage.set('workshop_pending_draft',JSON.stringify({job:'12219',notes:'unsaved'}));const draft=storage.get('workshop_pending_draft');
 api.accept(meta(2));assert.equal(api.epoch,2);assert.equal(api.stale,true);assert.equal(api.prepare({requestId:'unsafe-before-refresh'}).jobIdentityEpoch,0);assert.equal(api.stamp({eventId:'old-context'}).jobIdentityEpoch,0);
 box.ensureShape=()=>{};box.persistLocal=()=>{};vm.runInContext(cloud.slice(cloud.indexOf('  function normalizeRemote('),cloud.indexOf('  function same(',cloud.indexOf('  function normalizeRemote(')))+';globalThis.apply=normalizeRemote',box);
 box.apply({jobs:[{no:'12209',id:'PERMANENT-A'}]},meta(2));assert.equal(api.stale,false);assert.equal(box.state.jobIdentityEpoch,2);assert.equal(api.prepare({requestId:'new-reviewed-click'}).jobIdentityEpoch,2);assert.equal(api.prepare({requestId:'old-click'}).jobIdentityEpoch,1);assert.equal(storage.get('workshop_pending_draft'),draft);
}
// 4. Rejected writes can signal a change but cannot authorize that epoch.
{
 const {api}=boot();let snapshot=1;api.setSnapshotEpoch(()=>snapshot);api.accept(meta(1));api.accept(meta(3),false);assert.equal(api.epoch,1);assert.equal(api.stale,true);assert.equal(api.prepare({requestId:'untrusted'}).jobIdentityEpoch,0);api.accept(meta(3));snapshot=api.stampSnapshot({},meta(3)).jobIdentityEpoch;assert.equal(api.prepare({requestId:'trusted'}).jobIdentityEpoch,3);
}
// 5. Out-of-order reads and missing metadata cannot relabel an old snapshot.
{
 const {api}=boot();let snapshot=2;api.setSnapshotEpoch(()=>snapshot);api.accept(meta(2));api.accept(meta(1));assert.equal(api.epoch,2);snapshot=api.stampSnapshot({jobs:[{no:'old'}]},meta(1)).jobIdentityEpoch;assert.equal(snapshot,1);assert.equal(api.prepare({requestId:'stale-response'}).jobIdentityEpoch,0);assert.equal(api.stampSnapshot({jobs:[]},null).jobIdentityEpoch,0);
 for(const epoch of [-1,null,'3',1.5])api.accept({protocol:1,epoch});assert.equal(api.epoch,2);
}
// 6. Queued offline events retain their original directory after a successful refresh.
{
 const {api,box}=boot();let snapshot=1;api.setSnapshotEpoch(()=>snapshot);api.accept(meta(1));box.navigator={onLine:true};vm.runInContext(fs.readFileSync('app/src/main/assets/v2/core/offline_queue.js','utf8'),box);box.window.zukaitV2.queue.enqueue({eventId:'queue-original',type:'SPARE_PART_LIST_CREATED',payload:{jobCard:'12219'}});api.accept(meta(2));snapshot=api.stampSnapshot({},meta(2)).jobIdentityEpoch;const event=box.window.zukaitV2.queue.read()[0];assert.equal(event.jobIdentityEpoch,1);assert.equal(api.prepare({action:'v2_commit_event',event}).jobIdentityEpoch,1);assert.equal(api.stamp({eventId:'fresh-event'}).jobIdentityEpoch,2);
}
// 7. Check the shipped entrypoint and every server-snapshot application site.
assert.ok(fs.readFileSync('app/src/main/assets/session_privacy.js','utf8').replaceAll('\r\n','\n').startsWith(protocol));
assert.match(cloud,/function normalizeRemote\(remoteData,identityMeta\)/);assert.doesNotMatch(cloud,/normalizeRemote\(r\.data\)/);
console.log('PASS 7 identity recovery cases: original journals, real-runtime retries, authenticated snapshot application, untrusted metadata, out-of-order reads, offline queue retention and packaged entrypoint parity.');

// A new directory must force a full snapshot instead of blessing a cached revision.
assert.match(cloud,/!identityRefresh&&pullBaseline&&confirmedRevision/);
assert.match(cloud,/pullBaseline&&!identityRefresh\?\{action:'load',known_revision:pullRevision\}/);
assert.match(cloud,/r\.not_modified===true&&identitySnapshotNeedsRefresh\(\)\)r=await api\(\{action:'load'\}\)/);
const spare=fs.readFileSync('app/src/main/assets/v2/features/spare-parts/main_module.js','utf8');
assert.match(spare,/cloud\?\.dirty\|\|cloud\?\.syncHealth\?\.pendingConflict/);
assert.match(spare,/Job Card number changed\. Review the refreshed Parts List and retry/);
