import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const elements=new Map(),alerts=[];
const el=id=>{if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',textContent:'',className:'',classList:{add(){},remove(){}}});return elements.get(id)};
let priceEls=[],costEls=[];
const state={
 jobs:[{no:'JC1',vehicle:'Toyota Camry 2020',make:'Toyota',model:'Camry',vehicleYear:2020,reg:'REG1',colorCode:'040'}],
 assign:[{id:'A1',job:'JC1',emp:'P1',assignedBy:'S1',assignedAt:Date.now()}],
 paintPurchasing:{orders:[],audit:[]},
 paintCosting:{}
};
const ctx={
 state,
 users:[{id:'P1',name:'Painter',department:'Painter',role:'Employee'},{id:'S1',name:'Supervisor One',role:'Supervisor'}],
 me:{id:'S1',name:'Supervisor One',role:'Supervisor'},
 console,
 navigator:{onLine:true},
 setTimeout:fn=>fn(),
 confirm:()=>true,
 alert:x=>alerts.push(String(x)),
 save(){ctx.saved=true},
 closeModal(){},
 openModal(html){ctx.modal=html},
 document:{
  head:{appendChild(){}},
  createElement(){return {textContent:'',style:{}}},
  getElementById:id=>el(id),
  querySelector(){return null},
  querySelectorAll(sel){if(sel==='.paint-price')return priceEls;if(sel==='.paint-cost')return costEls;return []}
 },
 open(){return null}
};
let serverOverride=null;
ctx.zukaitCloud={async readLatest(){return {revision:1,data:structuredClone(serverOverride||state)}},async pull(){throw Error('Global pull must not be used')},async paintPoCommand(c){const orders=(serverOverride||state).paintPurchasing.orders;const parent=ctx.zukaitPaintOrderRules.primaryOrder(orders,c.jobCard);if(c.orderType==='MAIN'&&parent)throw Error('paint_po_parent_conflict');const o={id:'paint-po-'+c.requestId,poNumber:'PO-Zi'+String(orders.length+1).padStart(3,'0'),jobCard:c.jobCard,orderType:c.orderType,parentOrderId:c.parentOrderId,additionalReason:c.remarks,lines:c.lines.map((l,i)=>({...l,id:'line-'+i,unit:'Liter'})),returns:[],status:'PENDING',locked:true,createdBy:'S1',createdByName:'Supervisor One',createdByRole:'Supervisor',vendor:c.vendor,colorCode:c.colorCode};return {ok:true,receipt:{id:'audit-'+c.requestId,requestId:c.requestId,by:'S1',after:o}}}};
ctx.window=ctx;vm.createContext(ctx);
vm.runInContext('let me=window.me; delete window.me;',ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/paint_order_rules.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/paint_module.js','utf8'),ctx);
ctx.paintPrintOrder=()=>{};

Object.assign(el('ppJc'),{value:'JC1'});ctx.paintLoadPOJob();assert.equal(el('ppYear').value,'2020','Model Year must auto-fill from the selected Job Card');assert.equal(el('ppColor').value,'040','Colour Code should load from the selected Job Card');
Object.assign(el('ppPo'),{value:'PO-Zi001'});Object.assign(el('ppVendor'),{value:'Paint Vendor'});Object.assign(el('ppType'),{value:'2K Paint'});Object.assign(el('ppQty'),{value:'0.600'});
ctx.paintAddPOLine();await ctx.paintFinishPO();
assert.equal(state.paintPurchasing.orders.length,1);
const o=state.paintPurchasing.orders[0];
assert.equal(o.createdBy,'S1');
assert.equal(o.createdByName,'Supervisor One');
assert.equal(o.createdByRole,'Supervisor');

Object.assign(el('prJc'),{value:'JC1'});priceEls=[{value:'8.000',dataset:{}}];costEls=[{value:'',dataset:{}}];
ctx.paintRecalcReceived(0,'price');assert.equal(costEls[0].value,'4.800','0.600 L × 8.000 OMR/L must calculate 4.800 OMR actual cost');
priceEls[0].value='';costEls[0].value='4.800';ctx.paintRecalcReceived(0,'cost');assert.equal(priceEls[0].value,'8.000','4.800 OMR ÷ 0.600 L must calculate 8.000 OMR/L');
ctx.paintReviewReceived(o.id);
assert.equal(o.receivedAt,undefined);
assert.match(ctx.modal,/FINAL CHECK BEFORE COSTING/);
assert.match(ctx.modal,/OMR 4\.800/);
ctx.paintConfirmReceived(o.id);
assert.ok(o.receivedAt);
assert.equal(o.receivedByName,'Supervisor One');
assert.equal(o.receivedByRole,'Supervisor');
assert.equal(o.lines[0].pricePerLitre,8);
assert.equal(o.lines[0].lineTotal,4.8);
assert.equal(state.paintCosting.JC1.netPaintCost,4.8);

// Exact-cost return regression: 0.150 L is 25% of the finalized 0.600 L / OMR 4.800 line.
Object.assign(el('pretLine'),{value:'0'});Object.assign(el('pretQty'),{value:'0.150'});Object.assign(el('pretReason'),{value:'Excess/Not Required'});Object.assign(el('pretRemarks'),{value:''});
ctx.paintSaveReturn(o.id);
assert.equal(o.returns.length,1);
assert.equal(o.returns[0].value,1.2,'0.150 L return must deduct exactly 25% of the authoritative OMR 4.800 line cost');
assert.equal(state.paintCosting.JC1.grossPaintCost,4.8);
assert.equal(state.paintCosting.JC1.returnedPaintValue,1.2);
assert.equal(state.paintCosting.JC1.netPaintCost,3.6,'Net Paint Cost must be OMR 3.600 after the partial return');
assert.equal(state.jobs[0].paintCost,3.6,'Job Card paintCost must receive the same exact net cost');

const alertCount=alerts.length;
ctx.paintReviewReceived(o.id);
assert.equal(alerts.length,alertCount+1);
assert.match(alerts.at(-1),/already finalized/i);

const src=fs.readFileSync('app/src/main/assets/paint_module.js','utf8');
assert.match(src,/paintPoCommand/,'Second main PO must be blocked, not confirmed away');
assert.match(src,/Possible duplicate return/);
assert.match(src,/SERVER SYNCED/);
assert.match(src,/paint-color-code/,'Paint PO Color Code must have emphasized styling');
assert.match(src,/modelYearOf\(j\)/,'Paint PO must normalize Model Year from Job Card data');
assert.match(src,/class="paint-cost"/,'Received Paint must expose editable Actual Cost');
assert.match(src,/function paintLineCost\(l\)/,'Finalized lineTotal must be the authoritative received paint cost');
assert.match(src,/paintLineCost\(l\)\*\(q\/\(Number\(l\.quantity\)\|\|1\)\)/,'Paint returns must value the returned fraction from authoritative line cost');
assert.match(src,/costForJob\(root\(\).orders,o.jobCard\)/,'Paint costing aggregates all valid received orders');
assert.match(src,/paintRecalcReceived/,'Received Paint must support two-way price/cost calculation');
assert.match(src,/paint-po-line-cards/,'Paint PO entry must use responsive line cards instead of a wide entry table');
assert.match(src,/paint-received-cards/,'Received Paint costing must use responsive cards');
assert.match(src,/paint-received-card/,'Received Paint must keep each paint line together on mobile');
assert.match(src,/paint-review-cards/,'Received Paint final costing review must use responsive cards');
assert.match(src,/ACTUAL COST/,'Received Paint review must keep actual cost visible before confirmation');
assert.match(src,/paint-edit-cards/,'Manager Paint correction must use responsive edit cards');
assert.match(src,/paint-search-line-cards/,'Paint Search results must use responsive line cards');
assert.match(src,/paint-return-cards/,'Paint Return history must use responsive cards');
assert.match(src,/if\(r\(\)!=='Manager'\)return/,'Paint correction must remain Manager-only');
assert.match(src,/Edit Reason is required/,'Manager Paint correction must require a reason');
assert.match(src,/Confirm Manager correction\?/,'Manager Paint correction must retain accidental-click confirmation');
assert.match(src,/MANAGER_PAINT_CORRECTION/,'Manager Paint correction must remain audited');
assert.match(src,/syncCost\(o\)/,'Manager Paint correction must recalculate Job Card paint cost');
console.log('Paint safety tests passed: auto Model Year, bold colour authority, two-way litre price/actual cost, actor audit and finalized costing');

vm.runInContext('me={id:"S1",name:"Supervisor One",role:"Supervisor"}',ctx);
ctx.openPaintPO();await new Promise(resolve=>setImmediate(resolve));el('ppJc').value='JC1';ctx.paintLoadPOJob();el('ppPo').value='PO-Zi002';el('ppVendor').value='Paint Vendor';el('ppType').value='Base Coat';el('ppQty').value='0.200';ctx.paintAddPOLine();const previous=state.paintPurchasing.orders.length;await ctx.paintFinishPO();assert.equal(state.paintPurchasing.orders.length,previous);assert.ok(alerts.at(-1).includes('paint_po_parent_conflict'));
ctx.openPaintAdditionalPO();await new Promise(resolve=>setImmediate(resolve));el('ppJc').value='JC1';ctx.paintLoadPOJob();assert.equal(el('ppParentPO').value,state.paintPurchasing.orders[0].poNumber);el('ppPo').value='PO-Zi002';el('ppVendor').value='Paint Vendor';el('ppType').value='Base Coat';el('ppQty').value='0.200';el('ppRemarks').value='';ctx.paintAddPOLine();await ctx.paintFinishPO();assert.equal(state.paintPurchasing.orders.length,previous);el('ppRemarks').value='Extra matching paint';await ctx.paintFinishPO();assert.equal(state.paintPurchasing.orders.length,previous+1);assert.equal(state.paintPurchasing.orders.at(-1).parentOrderId,state.paintPurchasing.orders[0].id);assert.equal(state.paintPurchasing.orders.at(-1).additionalReason,'Extra matching paint');
console.log('Paint UI: second main blocked, additional order requires reason and preserves original PO reference');

// Server-only main order must block a stale local draft.
serverOverride=structuredClone(state);
const localOrders=state.paintPurchasing.orders;
state.paintPurchasing.orders=[];
ctx.openPaintPO();await new Promise(resolve=>setImmediate(resolve));
el('ppJc').value='JC1';ctx.paintLoadPOJob();el('ppVendor').value='Paint Vendor';el('ppType').value='Base Coat';el('ppQty').value='0.200';ctx.paintAddPOLine();
await ctx.paintFinishPO();assert.equal(state.paintPurchasing.orders.length,0);assert.match(alerts.at(-1),/paint_po_parent_conflict/);
state.paintPurchasing.orders=localOrders;
console.log('Server-only duplicate blocked without global pull');
