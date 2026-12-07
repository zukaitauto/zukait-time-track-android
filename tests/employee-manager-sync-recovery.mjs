import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const cloud=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
const start=cloud.indexOf('  async function inspectObsoleteEmployeeStart('),end=cloud.indexOf('  async function timeManagement(',start);assert.ok(start>=0&&end>start);
const command={event_type:'START',assignment_id:'a1',action_id:'event1',job:'12205'};
const row={id:'a1',emp:'E1',completed:true,cancelled:false};
let response={ok:true,revision:9,job_identity:{protocol:1,epoch:3},data:{assign:[row],sessions:[]}};
const ctx={me:{id:'E1',role:'Employee'},sessionEpoch:1,sessionToken:()=> 'session',stale:e=>e!==ctx.sessionEpoch,cloudRevision:8,window:{zukaitJobIdentity:{required:true,epoch:3}},api:async (p,d)=>{assert.equal(p.action,'load');assert.equal(d,15000);return response}};vm.createContext(ctx);vm.runInContext(cloud.slice(start,end),ctx);
assert.equal((await ctx.inspectObsoleteEmployeeStart(command)).kind,'completed_assignment');
for(const a of [{...row,emp:'E2'},{...row,completed:false},{...row,cancelled:true}]){response.data.assign=[a];assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null)}
response.data.assign=[row,row];assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null);response.data.assign=[row];response.data.sessions=[{emp:'E1',assignmentId:'a1',end:null}];assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null);response.data.sessions=[];response.revision=7;assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null);response.revision=9;response.job_identity.epoch=2;assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null);response.job_identity.epoch=3;ctx.api=async()=>{ctx.sessionEpoch++;return response};assert.equal(await ctx.inspectObsoleteEmployeeStart(command),null);
console.log('PASS terminal START recovery rejects foreign/open/cancelled/duplicate/stale/running assignments and changed sessions');
