import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const cloud=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
const start=cloud.indexOf('  async function timeManagement(command){'),end=cloud.indexOf('  // QC must not flush unrelated local edits.',start);
assert.ok(start>=0&&end>start);
const baseline={assign:[{id:'a1',suggested:60}],sessions:[],jobs:[{no:'j1'}],users:[],requests:[]};
const req={operation:'ADD',requestId:'tm-test-independent-allocation',assignmentId:'a1'};
function fixture(){
 const local=structuredClone(baseline);local.requests.push({id:'parts1'});
 const calls=[],storage=new Map([['pending','original pending payload']]);
 const ctx={me:{id:'S1',role:'Supervisor'},navigator:{onLine:true},sessionEpoch:1,stale:e=>e!==ctx.sessionEpoch,
 cloudDirty:true,cloudPushing:false,pullInFlight:false,initialDone:true,lastSyncedState:structuredClone(baseline),cloudRevision:12,
 localStorage:{getItem:k=>storage.get(k)||null},PENDING_KEY:'pending',payloadState:()=>structuredClone(local),
 permissionBlocked:()=>false,same:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
 api:async p=>{calls.push(p);return {ok:true,audit:{id:req.requestId,by:'S1'},server_revision:13}},
 syncNow:async()=>{throw Error('global synchronization must not run')},pull:async()=>{throw Error('dirty pull')},pullLiveStatus:async()=>{}};
 vm.createContext(ctx);vm.runInContext(cloud.slice(start,end),ctx);return {ctx,calls,local,storage};
}
let f=fixture();
const result=await f.ctx.timeManagement(req);
assert.equal(result.ok,true);assert.equal(f.calls.length,1);assert.equal(f.ctx.cloudRevision,12);
assert.equal(f.ctx.cloudDirty,true);assert.equal(f.storage.get('pending'),'original pending payload');
assert.equal(f.local.requests.length,1);assert.equal(f.ctx.lastSyncedState.assign[0].suggested,60);
for(const key of ['assign','sessions','jobs','users','workshopHolidays','additionalActions']){
 f=fixture();f.local[key]=[{id:'local-change'}];await assert.rejects(f.ctx.timeManagement(req),/TIME_SYNC_PENDING/);assert.equal(f.calls.length,0);
}
f=fixture();f.ctx.lastSyncedState=null;await assert.rejects(f.ctx.timeManagement(req),/TIME_SYNC_PENDING/);
f=fixture();f.ctx.permissionBlocked=()=>true;await assert.rejects(f.ctx.timeManagement(req),/TIME_SYNC_PENDING/);
f=fixture();f.ctx.api=async()=>({ok:true,audit:{id:req.requestId,by:'another'}});await assert.rejects(f.ctx.timeManagement(req),/TIME_CHANGE_UNCONFIRMED/);
f=fixture();f.ctx.api=async()=>{f.ctx.sessionEpoch++;return {ok:true,audit:{id:req.requestId,by:'S1'}}};await assert.rejects(f.ctx.timeManagement(req),/STALE_SESSION/);
f=fixture();f.ctx.api=async()=>({ok:false,code:'time_allocation_changed'});await assert.rejects(f.ctx.timeManagement(req),/time_allocation_changed/);
f=fixture();f.ctx.me.role='Purchaser';await assert.rejects(f.ctx.timeManagement(req),/time_permission_denied/);
f=fixture();f.ctx.navigator.onLine=false;await assert.rejects(f.ctx.timeManagement(req),/NETWORK/);
console.log('PASS independent allocation confirmation, preserved queue/baseline, related conflicts, actor and receipt checks');

for(const operation of ['CORRECT_SESSION','ADD_SESSION','CANCEL_SESSION','SET_ALLOCATION','REOPEN','REASSIGN']){
 const command={...req,operation,workStatus:'FINISHED'};
 f=fixture();f.ctx.me.role='Manager';
 const saved=await f.ctx.timeManagement(command);
 assert.equal(saved.ok,true);assert.equal(f.calls.length,1);
 assert.equal(f.storage.get('pending'),'original pending payload');
 f=fixture();f.ctx.me.role='Manager';f.local.sessions.push({id:'conflict'});
 await assert.rejects(f.ctx.timeManagement(command),/TIME_SYNC_PENDING/);assert.equal(f.calls.length,0);
 f=fixture();await assert.rejects(f.ctx.timeManagement(command),/global synchronization must not run/);assert.equal(f.calls.length,0);
}
console.log('PASS Manager independent corrections and protected conflicts');
