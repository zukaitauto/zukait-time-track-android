import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
const start=source.indexOf('const actualPendingKey=');
const end=source.indexOf('let consPrintPriceMode',start);
assert.ok(start>=0&&end>start);
const pending=new Map(),alerts=[],requests=[],warnings=[];
const refreshStart=source.indexOf('async function refreshPendingMaterialsConfirmed(){');
const refreshEnd=source.indexOf('window.pendingMaterialsNil=',refreshStart);
assert.ok(refreshStart>=0&&refreshEnd>refreshStart);
let refreshReads=0,refreshRenders=0,refreshFails=false;
const context={
 draft:{pendingActual:{jobCard:'QA-JC',actualAt:123,lines:[{materialId:'primer',brandId:'brand',quantity:0}]}},
 window:{zukaitCloud:{dirty:true,paintingActualCommand:async command=>{
  requests.push(command);
  if(requests.length===1)throw Error('Response lost');
  return {ok:true,receipt:{totalCost:0}};
 }}},
 localStorage:{getItem:key=>pending.get(key),setItem:(key,value)=>pending.set(key,value),removeItem:key=>pending.delete(key)},
 consPurchaseActor:()=> '["qa","Supervisor"]',C:()=>({ensureState:()=>({actuals:[]})}),state:{},
 crypto:{randomUUID:()=> 'a84b8a50-1ed6-4d62-a480-c7e1df954899'},
 readPendingMaterialsConfirmed:async()=>{refreshReads++;if(refreshFails)throw Error('Refresh offline');},
 pendingMaterialsRefresh:()=>{refreshRenders++;},console:{warn:(...args)=>warnings.push(args)},
 alert:message=>alerts.push(message),openPaintingConsumables:()=>{},save:()=>assert.fail('New Actual must use the atomic command')
};
vm.runInNewContext(source.slice(refreshStart,refreshEnd)+'\n'+source.slice(start,end),context);
await context.window.consConfirmFinishActual();
assert.equal(pending.size,1);
assert.match(alerts.at(-1),/Response lost/);
assert.equal(refreshReads,0,'Unconfirmed Actual must not refresh');
context.draft.pendingActual={jobCard:'QA-JC'};
await context.window.consConfirmFinishActual();
assert.equal(requests.length,2);
assert.equal(JSON.stringify(requests[0]),JSON.stringify(requests[1]));
assert.equal(requests[1].nil,true);
assert.equal(pending.size,0);
assert.match(alerts.at(-1),/finished and locked/);
assert.equal(refreshReads,1,'Confirmed Actual triggers one scoped refresh');
// The production handler deliberately does not await the secondary refresh.
// Drain the cross-realm promise continuations before checking its outcome.
await new Promise(resolve=>setImmediate(resolve));
assert.equal(refreshRenders,1);
refreshFails=true;
context.draft.pendingActual={jobCard:'QA-JC-2',actualAt:124,lines:[{materialId:'primer',brandId:'brand',quantity:0}]};
await context.window.consConfirmFinishActual();
assert.equal(pending.size,0,'Confirmed command remains cleared if refresh fails');
assert.equal(requests.length,3);
assert.equal(refreshReads,2);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(refreshRenders,1);
assert.equal(warnings.length,1);
assert.match(alerts.at(-1),/finished and locked/);
console.log('PASS Actual/NIL replay, confirmed scoped refresh and nonfatal refresh failure');
