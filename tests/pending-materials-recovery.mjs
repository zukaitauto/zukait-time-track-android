import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
const snippet=source.slice(source.indexOf('const pendingNilStorageKey='),source.indexOf('function pendingMaterialsProjection()'));
const store=new Map(), sent=[], alerts=[];let mode='lost',owner='QA_MANAGER',roleName='Manager',count=0,receipt=null;
function boot(){
 const cloud={materialNilCommand:async c=>{sent.push({...c});if(mode==='lost')throw Error('offline');if(mode==='denied')return {ok:false,_status:403,code:'material_nil_forbidden'};receipt={...c,by:owner};return {ok:true}},readLatest:async()=>{if(mode==='refresh-fail')throw Error('offline');return {data:{pendingMaterialNilAudit:mode==='missing'?[]:[receipt]}}}};
 const ctx={window:{zukaitCloud:cloud},role:()=>roleName,consPurchaseStaffId:()=>owner,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},confirm:()=>true,crypto:{randomUUID:()=> 'request-'+String(++count).padStart(20,'0')},alert:s=>alerts.push(s),pendingMaterialsRefresh(){},renderPendingMaterials(){},console};
 vm.runInNewContext(snippet,ctx);return ctx.window.pendingMaterialsNil;
}
await boot()('123','paint','MARK');assert.equal(store.size,1);
mode='refresh-fail';await boot()('123','paint','MARK');assert.equal(store.size,1);assert.equal(sent[0].requestId,sent[1].requestId);
mode='missing';await boot()('123','paint','MARK');assert.equal(store.size,1);
mode='ok';await boot()('123','paint','MARK');assert.equal(store.size,0);assert.equal(new Set(sent.map(x=>x.requestId)).size,1);
mode='denied';await boot()('123','paint','REVERSE');assert.equal(store.size,0);
roleName='Employee';const n=sent.length;await boot()('123','paint','MARK');assert.equal(sent.length,n);
console.log('PASS persistent NIL recovery across reload, failed refresh, missing receipt, definitive rejection and role guard');
