import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
const block=source.slice(source.indexOf('  async function checkIndependentQc('),source.indexOf('  async function v2PilotStatus('));
function harness(){
 const base={jobs:[{no:'JC1',qcWorkflow:{revision:2}}],assign:[],sessions:[],users:[],consumables:[]};
 const h={local:structuredClone(base),remote:structuredClone(base),dirty:true,pending:'queued',role:'Supervisor',epoch:1,reads:0,pulls:0,live:0,blocked:false,baseline:base};
 const factory=new Function('h',`let me={id:'SUP1',role:h.role},sessionEpoch=h.epoch,cloudDirty=h.dirty,cloudPushing=false,lastSyncedState=h.baseline;
 const PENDING_KEY='pending',localStorage={getItem:()=>h.pending},sessionToken=()=> 'token',payloadState=()=>h.local,permissionBlocked=()=>h.blocked,same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),stale=e=>e!==h.epoch;
 const readLatest=async()=>{h.reads++;if(h.onRead)h.onRead();return {data:h.remote}},pull=async()=>{h.pulls++},pullLiveStatus=async()=>{h.live++};
 ${block}
 return {checkIndependentQc,refreshIndependentQc};`);
 return {h,api:factory(h)};
}
let {h,api}=harness();h.local.consumables.push({id:'C1'});assert.equal(await api.checkIndependentQc('JC1',2),true);await api.refreshIndependentQc();assert.equal(h.pending,'queued');assert.equal(h.pulls,0);assert.equal(h.live,1);assert.deepEqual(h.local.consumables,[{id:'C1'}]);
for(const key of ['jobs','assign','sessions','users']){({h,api}=harness());h.local[key].push({id:'changed'});await assert.rejects(api.checkIndependentQc('JC1',2),/TIME_SYNC_PENDING/);assert.equal(h.reads,0);}
({h,api}=harness());h.onRead=()=>h.local.sessions.push({id:'race'});await assert.rejects(api.checkIndependentQc('JC1',2),/TIME_SYNC_PENDING/);
({h,api}=harness());h.onRead=()=>h.epoch++;await assert.rejects(api.checkIndependentQc('JC1',2),/STALE_SESSION/);
({h,api}=harness());h.remote.jobs[0].qcWorkflow.revision=3;await assert.rejects(api.checkIndependentQc('JC1',2),/QC records changed/);
({h,api}=harness());h.blocked=true;await assert.rejects(api.checkIndependentQc('JC1',2),/TIME_SYNC_PENDING/);
console.log('PASS independent QC queue preservation, protected changes, concurrent changes and session safety');
