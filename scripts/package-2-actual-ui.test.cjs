// Run with node --test scripts/package-2-actual-ui.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const source=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
const start=source.indexOf('async function consAtomicActualMutation(');
const end=source.indexOf('const consIssueMutationPending=',start);
assert(start>=0&&end>start);
function fixture(op='REOPEN'){
 const row={id:'A1',department:'Painting',locked:true,lines:[{materialId:'M1',brandId:'B1',actualQuantity:6}]};
 const receipt={...row,locked:op==='CORRECT',voided:op!=='CORRECT',...(op==='REOPEN'?{managerReopen:true,restoredReservations:[{issueId:'I1',newReservationId:'R2'}]}:{})};
 const state={consumables:{actuals:[row,{id:'unrelated'}],issues:[{id:'I1',stockReceipts:[{reservationId:'R1'}]},{id:'I2'}],audit:[]}};
 const published={actuals:[receipt],issues:[{id:'I1',stockReceipts:[{reservationId:'R2'}]}],audit:[{id:'audit1',entityId:'A1'},{id:'audit2',entityId:'I1'}]};
 const map=new Map(),calls=[];
 const cloud={ready:true,revision:10,readMaterialRevision:async()=>10,paintingActualMutationCommand:async c=>{calls.push(c);return {ok:true,receipt,server_revision:11}},readLatest:async()=>({revision:11,data:{consumables:published}})};
 const ctx=vm.createContext({window:{zukaitCloud:cloud},me:{id:'manager'},state,C:()=>({ensureState:s=>s.consumables}),consActualBusy:new Set(),consActualFormRevision:new Map(),crypto,sessionStorage:{getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}});
 vm.runInContext(source.slice(start,end),ctx);
 return {row,state,published,receipt,map,calls,cloud,run:()=>ctx.consAtomicActualMutation(row,op,'QA reason',op==='CORRECT'?[{materialId:'M1',brandId:'B1',quantity:4}]:undefined)};
}
test('reopen publishes linked issue and audit without unrelated changes',async()=>{const f=fixture();await f.run();assert.equal(f.state.consumables.actuals[0].voided,true);assert.equal(f.state.consumables.issues[0].stockReceipts[0].reservationId,'R2');assert.equal(f.state.consumables.actuals[1].id,'unrelated');assert.equal(f.state.consumables.issues[1].id,'I2');assert.equal(f.state.consumables.audit.length,2);assert.equal(f.map.size,0);assert.equal(f.calls.length,1)});
test('confirmed correction and void publish local receipt',async()=>{for(const op of ['CORRECT','VOID']){const f=fixture(op);await f.run();assert.equal(f.state.consumables.actuals[0].voided,op==='VOID');assert.equal(f.map.size,0)}});
test('unconfirmed refresh retries same immutable request',async()=>{const f=fixture();const original=f.cloud.readLatest;f.cloud.readLatest=async()=>{throw Error('OFFLINE')};await assert.rejects(f.run(),/OFFLINE/);assert.equal(f.map.size,1);assert.equal(f.state.consumables.actuals[0].locked,true);f.cloud.readLatest=original;await f.run();assert.equal(f.calls[0].clientRequestId,f.calls[1].clientRequestId);assert.equal(f.map.size,0)});
test('stale revision rejects before mutation',async()=>{const f=fixture();f.cloud.readMaterialRevision=async()=>12;await assert.rejects(f.run(),/ACTUAL_REVISION_CONFLICT/);assert.equal(f.calls.length,0)});

test('new atomic response avoids wide download for every operation',async()=>{
 for(const op of ['CORRECT','VOID','REOPEN']){
  const f=fixture(op);
  f.cloud.paintingActualMutationCommand=async()=>({ok:true,receipt:f.receipt,server_revision:11,changedIssues:op==='REOPEN'?f.published.issues:[],audit:f.published.audit.filter(x=>op==='REOPEN'||x.entityId==='A1')});
  f.cloud.readLatest=async()=>{throw Error('unexpected full workshop read')};
  await f.run();
  assert.equal(f.state.consumables.actuals[0].voided,op!=='CORRECT');
  assert.equal(f.state.consumables.issues[0].stockReceipts[0].reservationId,op==='REOPEN'?'R2':'R1');
  assert.equal(f.map.size,0);
 }
});
test('targeted receipt with missing reservation link fails closed',async()=>{
 const f=fixture();
 f.cloud.paintingActualMutationCommand=async()=>({ok:true,receipt:f.receipt,server_revision:11,changedIssues:[],audit:f.published.audit});
 await assert.rejects(f.run(),/ACTUAL_REFRESH_UNCONFIRMED/);
 assert.equal(f.state.consumables.actuals[0].locked,true);
 assert.equal(f.map.size,1);
});
test('targeted receipt older than local state fails closed',async()=>{
 const f=fixture();
 f.cloud.paintingActualMutationCommand=async()=>{f.cloud.revision=12;return {ok:true,receipt:f.receipt,server_revision:11,changedIssues:f.published.issues,audit:f.published.audit}};
 await assert.rejects(f.run(),/ACTUAL_REFRESH_UNCONFIRMED/);
 assert.equal(f.state.consumables.actuals[0].locked,true);
});

function masterFixture(){
 const state={consumables:{materials:[],brands:[],prices:[],actuals:[{id:'A1',totalCost:2},{id:'A2',totalCost:9}],audit:[]}};
 const map=new Map(),calls=[];
 const cloud={ready:true,revision:10,readMaterialRevision:async()=>10,materialMasterCommand:async command=>{calls.push(command);return {ok:true,server_revision:11,receipt:{id:'P1',pricePerUnit:3},changedActuals:[{id:'A1',totalCost:3}],audit:[{id:'E1',entityId:'A1'}]}}};
 const ctx=vm.createContext({window:{zukaitCloud:cloud},state,me:{id:'manager'},role:()=> 'Manager',C:()=>({ensureState:s=>s.consumables}),crypto,sessionStorage:{getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}});
 const a=source.indexOf('const consMasterBusy='),b=source.indexOf('window.consCreateMaterial=',a);assert(a>=0&&b>a);vm.runInContext(source.slice(a,b),ctx);
 return {state,map,calls,cloud,run:p=>ctx.consAtomicMaterialMaster(p)};
}
test('price receipt updates only affected price, Actual and audit',async()=>{const f=masterFixture();await f.run({operation:'PRICE_CORRECT',priceId:'P1',pricePerUnit:3,reason:'QA'});assert.equal(f.state.consumables.prices[0].pricePerUnit,3);assert.equal(f.state.consumables.actuals[0].totalCost,3);assert.equal(f.state.consumables.actuals[1].totalCost,9);assert.equal(f.state.consumables.audit.length,1);assert.equal(f.map.size,0)});
test('brand receipt goes to brands not materials',async()=>{const f=masterFixture();f.cloud.materialMasterCommand=async()=>({ok:true,server_revision:11,receipt:{id:'B1',name:'QA'},changedActuals:[],audit:[]});await f.run({operation:'BRAND',name:'QA'});assert.equal(f.state.consumables.brands[0].id,'B1');assert.equal(f.state.consumables.materials.length,0)});
test('master stale revision rejects before sending',async()=>{const f=masterFixture();f.cloud.readMaterialRevision=async()=>12;await assert.rejects(f.run({operation:'BRAND',name:'QA'}),/MATERIAL_REVISION_CONFLICT/);assert.equal(f.calls.length,0)});
test('master retry retains original request ID after ambiguous transport failure',async()=>{const f=masterFixture(),original=f.cloud.materialMasterCommand;let first;f.cloud.materialMasterCommand=async c=>{first=c.clientRequestId;throw Error('OFFLINE')};const p={operation:'PRICE_CORRECT',priceId:'P1',pricePerUnit:3,reason:'QA'};await assert.rejects(f.run(p),/OFFLINE/);assert.equal(f.map.size,1);f.cloud.materialMasterCommand=original;await f.run(p);assert.equal(f.calls[0].clientRequestId,first);assert.equal(f.map.size,0)});
test('Pending Materials selective cache rejects stale revision and other staff',async()=>{
 const a=source.indexOf('let pendingMaterialsReadCache='),b=source.indexOf('window.pendingMaterialsNil=',a);assert(a>=0&&b>a);
 let owner='manager';const data={jobs:[],pendingMaterialNilAudit:[]};const cloud={revision:10,liveRevision:10,confirmedState:null,readPendingMaterials:async()=>({revision:11,data}),readLatest:async()=>{throw Error('unexpected wide read')}};
 const ctx=vm.createContext({window:{zukaitCloud:cloud,zukaitJobIdentity:{epoch:1}},consPurchaseStaffId:()=>owner,role:()=> 'Manager'});vm.runInContext(source.slice(a,b),ctx);
 await ctx.readPendingMaterialsConfirmed();assert.equal(ctx.pendingMaterialsConfirmedState(),data);owner='other';assert.equal(ctx.pendingMaterialsConfirmedState(),null);owner='manager';cloud.liveRevision=12;assert.equal(ctx.pendingMaterialsConfirmedState(),null);await assert.rejects(ctx.readPendingMaterialsConfirmed(),/PENDING_MATERIALS_READ_UNCONFIRMED/);
});
