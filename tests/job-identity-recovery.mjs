import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const protocol=fs.readFileSync('app/src/main/assets/job_identity_protocol.js','utf8').replaceAll('\r\n','\n').trim();
const cloud=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
function boot(storage=new Map()){
 const localStorage={get length(){return storage.size},key:i=>[...storage.keys()][i],getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))};
 const box={window:{},paintConfirmedRevision:0,paintConfirmedReceipts:new Map(),localStorage,Event:class{constructor(type){this.type=type}},document:{body:null,getElementById:()=>null},console};vm.createContext(box);vm.runInContext(protocol,box);return {box,api:box.window.zukaitJobIdentity,storage};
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

// Execute the actual identity-aware pull with the actual protocol and snapshot normalizer.
for(const scenario of ['known-stale','conditional-epoch-change','dirty-during-load','unchanged']){
 const {box,api}=boot();const calls=[];
 Object.assign(box,{state:{jobIdentityEpoch:1,jobs:[{no:'OLD'}]},sessionEpoch:0,stale:()=>false,cloudRevision:42,cloudDirty:false,dirtyGeneration:0,pullInFlight:false,initialDone:true,cloudApplying:false,me:{id:'P',role:'Purchaser'},navigator:{onLine:true},sessionToken:()=>true,status(){},clone:v=>JSON.parse(JSON.stringify(v)),ensureShape(){},persistLocal(){},REV_KEY:'revision',scheduleDashboardRender(){},setServerConnection(){}});
 box.lastSyncedState=box.clone(box.state);api.setSnapshotEpoch(()=>box.state.jobIdentityEpoch);api.accept(meta(1));
 if(scenario==='known-stale'||scenario==='dirty-during-load')api.accept(meta(2));
 box.api=async body=>{calls.push(body);if(scenario==='dirty-during-load'){box.cloudDirty=true;box.dirtyGeneration++;box.state.pendingNote='preserve';}const epoch=scenario==='unchanged'?1:2;api.accept(meta(epoch));return body.known_revision===42?{ok:true,revision:42,not_modified:true,job_identity:meta(epoch)}:{ok:true,revision:42,data:{jobs:[{no:'CURRENT'}]},job_identity:meta(epoch)}};
 vm.runInContext(cloud.slice(cloud.indexOf('  function normalizeRemote('),cloud.indexOf('  function same('))+cloud.slice(cloud.indexOf('  function identitySnapshotNeedsRefresh(){'),cloud.indexOf('  async function probeRevision(){'))+';globalThis.pull=pull',box);
 const result=await box.pull(true);
 if(scenario==='dirty-during-load'){assert.equal(result,false);assert.equal(box.state.pendingNote,'preserve');assert.equal(box.state.jobIdentityEpoch,1);assert.equal(box.cloudDirty,true);}
 else if(scenario==='unchanged'){assert.equal(calls.length,1);assert.equal(calls[0].known_revision,42);assert.equal(box.state.jobIdentityEpoch,1);}
 else {assert.equal(result,true);assert.equal(box.state.jobIdentityEpoch,2);assert.equal(box.state.jobs[0].no,'CURRENT');assert.equal(api.stale,false);assert.equal(calls.length,scenario==='known-stale'?1:2);assert.equal(calls.at(-1).known_revision,undefined);}
}
console.log('PASS actual pull: clean identity recovery, conditional epoch race, pending change preservation and unchanged cache');

 // Execute shared queue guards for each role; later edits and manual sync must not release an identity-rejected queue.
for(const role of ['Employee','Supervisor','Manager','Receptionist','Purchaser','Accountant','Mechanical Supervisor']){
 const {box,api,storage}=boot();
 const pending={jobIdentityEpoch:1,jobs:[{no:'12219',note:'pending'}]};
 const preserved=JSON.stringify(pending),denied={user:'U',data:pending,error:'job_identity_stale'};
 Object.assign(box,{me:{id:'U',role},state:JSON.parse(preserved),deniedSnapshot:denied,cloudDirty:true,cloudPushing:false,managerEditInFlight:false,sessionEpoch:0,navigator:{onLine:true},sessionToken:()=>true,status(){},payloadState:()=>box.state,api:()=>{throw Error('unexpected request')},push:()=>{throw Error('unexpected save')},confirm:()=>{throw Error('unsafe confirmation')},alert:()=>{},DENIED_KEY:'denied',PENDING_KEY:'pending'});
 storage.set('pending',preserved);storage.set('denied',JSON.stringify(denied));
 api.setSnapshotEpoch(()=>box.state.jobIdentityEpoch);api.accept(meta(1));api.accept(meta(2));
 const pushStart=cloud.indexOf('  async function push(');
 const pushEnd=cloud.indexOf('    if(api.retryAfter',pushStart);
 assert.ok(pushStart>=0&&pushEnd>pushStart);
 const guard=cloud.slice(cloud.indexOf('  function isMechanicalConflict('),cloud.indexOf('  let sessionEpoch='));
 const pushPrefix=cloud.slice(pushStart,pushEnd)+' return false;}';
 const manual=cloud.slice(cloud.indexOf('  async function syncNow(){'),cloud.indexOf('  async function backupNow(){'));
 vm.runInContext(guard+pushPrefix+manual+';globalThis.blocked=permissionBlocked;globalThis.sync=syncNow;globalThis.testPush=push',box);
 box.state.jobs[0].note='newer edit';
 assert.equal(box.blocked(box.state),true,role+' identity fence survives subsequent edits');
 assert.equal(await box.sync(),false,role+' manual sync cannot clear identity fence');
 assert.equal(await box.testPush(),false,role+' old snapshot cannot be sent');
 assert.equal(storage.get('pending'),preserved);assert.equal(storage.get('denied'),JSON.stringify(denied));
}
console.log('PASS shared identity queue fences across seven roles; pending records preserved, no network write or manual bypass');

 // Read-only reports must recover an identity change without releasing dirty state.
{
 const {box,api,storage}=boot();const calls=[];
 Object.assign(box,{state:{jobIdentityEpoch:1,jobs:[{no:'OLD',note:'pending'}]},cloudDirty:true,sessionEpoch:0,stale:()=>false,navigator:{onLine:true},clone:v=>JSON.parse(JSON.stringify(v))});
 api.setSnapshotEpoch(()=>box.state.jobIdentityEpoch);api.accept(meta(1));storage.set('pending','original');
 box.api=async body=>{calls.push(body);const epoch=calls.length===1?1:2;api.accept(meta(epoch));return body.known_revision===42?{ok:true,revision:42,not_modified:true,job_identity:meta(epoch)}:{ok:true,revision:42,data:{jobs:[{no:epoch===1?'OLD':'NEW'}]},job_identity:meta(epoch)};};
 vm.runInContext(cloud.slice(cloud.indexOf('  let readLatestInFlight='),cloud.indexOf('  let monthlyReadInFlight='))+';globalThis.readLatest=readLatest',box);
 assert.equal((await box.readLatest()).data.jobs[0].no,'OLD');
 assert.equal((await box.readLatest()).data.jobs[0].no,'NEW');
 assert.equal(calls.length,3);assert.equal(calls[1].known_revision,42);assert.equal(calls[2].known_revision,undefined);
 assert.equal(box.state.jobs[0].note,'pending');assert.equal(box.state.jobIdentityEpoch,1);assert.equal(box.cloudDirty,true);assert.equal(storage.get('pending'),'original');assert.equal(api.stale,true);
}
console.log('PASS read-only identity refresh with pending local changes');

// Conservative recovery planner: exact append-only leave evidence is not a write receipt.
{
 const {box}=boot();
 vm.runInContext(cloud.slice(cloud.indexOf('  function classifyPendingIdentityRecovery('),cloud.indexOf('  function same('))+';globalThis.plan=classifyPendingIdentityRecovery',box);
 const base={jobIdentityEpoch:1,jobs:[{no:'12219'}],leaves:[],leaveAudit:[]};
 const row={id:'leave-1',emp:'E',date:'2026-12-06',period:'FULL'};
 const pending={...base,leaves:[row]};
 const remote={...base,jobIdentityEpoch:2,jobs:[{no:'12209'}],leaves:[row]};
 const before=JSON.stringify([base,pending,remote]);
 assert.equal(box.plan(base,pending,remote).kind,'already_present');
 assert.equal(box.plan(base,pending,{...remote,leaves:[]}).kind,'review');
 assert.equal(box.plan(base,pending,{...remote,leaves:[{...row,period:'AM'}]}).kind,'review');
 assert.equal(box.plan(base,{...pending,jobs:[{no:'12219',note:'changed'}]},remote).kind,'review');
 assert.equal(box.plan(base,{...pending,leaves:[row,row]},remote).kind,'review');
 assert.equal(box.plan(base,pending,{...remote,jobIdentityEpoch:0}).kind,'review');
 assert.equal(box.plan(null,pending,remote).kind,'review');
 assert.equal(box.plan({...base,leaves:[row]},{...base,leaves:[]},remote).kind,'review');
 assert.equal(JSON.stringify([base,pending,remote]),before);
}
console.log('PASS conservative pending recovery classification; no automatic write or queue clearing');

// Execute the real pending review against an authenticated read; never clear or replay.
{
 const {box,api,storage}=boot();const base={jobIdentityEpoch:1,jobs:[{no:'12219'}],leaves:[]};const row={id:'L',emp:'E'};const local={...base,leaves:[row]};const raw=JSON.stringify({user:'E',data:local});storage.set('pending',raw);let reads=0;
 Object.assign(box,{sessionEpoch:0,stale:e=>e!==box.sessionEpoch,me:{id:'E',role:'Employee'},sessionToken:()=> 'QA',navigator:{onLine:true},cloudDirty:true,cloudPushing:false,pullInFlight:false,lastSyncedState:base,PENDING_KEY:'pending',payloadState:()=>local,dirtyGeneration:1,cloudRevision:2});api.accept(meta(2));
 box.api=async body=>{assert.equal(body.action,'load');reads++;return {ok:true,user:{id:'E',role:'Employee'},revision:3,job_identity:meta(2),data:{...base,leaves:[row]}}};
 vm.runInContext(cloud.slice(cloud.indexOf('  function classifyPendingIdentityRecovery('),cloud.indexOf('  function threeWayMerge('))+cloud.slice(cloud.indexOf('  async function inspectPendingIdentityRecovery(){'),cloud.indexOf('  async function syncNow(){'))+';globalThis.inspect=inspectPendingIdentityRecovery',box);
 assert.equal((await box.inspect()).kind,'already_present');assert.equal(storage.get('pending'),raw);assert.equal(box.cloudDirty,true);assert.equal(reads,1);
 box.me.id='OTHER';assert.equal((await box.inspect()).kind,'review');assert.equal(reads,1);box.me.id='E';
 box.api=async()=>{box.dirtyGeneration++;return {ok:true,user:{id:'E',role:'Employee'},revision:3,job_identity:meta(2),data:{...base,leaves:[row]}}};assert.equal((await box.inspect()).kind,'review');assert.equal(storage.get('pending'),raw);
}
console.log('PASS authenticated pending identity review is read-only and rejects owner and generation changes');
