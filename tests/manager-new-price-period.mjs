import {randomUUID} from 'node:crypto';import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),C=require('../app/src/main/assets/consumables.js'),at=Date.parse('2026-11-04T21:30:00Z');
class OmanTestDate extends Date{constructor(...args){super(...(args.length?args:[at]))}static now(){return at}}
const elements=new Map(),alerts=[],confirmations=[];let allow=true,saves=0,atomicSaves=0,revision=1;
const el=id=>{if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}}});return elements.get(id)};
const state={consumables:{materials:[{id:'M',name:'Clear + Hardener',unit:'Liter',category:'Consumable',active:true}],brands:[{id:'B',name:'AUTO PAINT',active:true}],prices:[{id:'old',materialId:'M',brandId:'B',pricePerUnit:6.8,effectiveFrom:Date.parse('2026-11-01T00:00+04:00')},{id:'future',materialId:'M',brandId:'B',pricePerUnit:6.2,effectiveFrom:Date.parse('2026-11-07T00:00+04:00')}],actuals:['2026-11-04','2026-11-05','2026-11-08'].map((d,i)=>({id:'a'+i,locked:true,jobCard:'JC'+i,actualAt:Date.parse(d+'T10:00+04:00'),totalCost:i===2?6.2:6.8,lines:[{materialId:'M',brandId:'B',actualQuantity:1,priceId:i===2?'future':'old',unitPriceSnapshot:i===2?6.2:6.8,lineCost:i===2?6.2:6.8}]})),audit:[]}};
const ctx={state,me:{id:'MGR',role:'Manager'},users:[],ZukaitConsumables:C,Date:OmanTestDate,navigator:{onLine:false},document:{head:{appendChild(){}},createElement(){return{}},getElementById:el,querySelectorAll(){return[]}},alert:m=>alerts.push(m),confirm:m=>{confirmations.push(m);return allow},setTimeout(){},setInterval(){},save(){saves++},openModal(html){ctx.modal=html},console};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_stock_core.js','utf8'),ctx);vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8'),ctx);
const pending=new Map();
ctx.crypto={randomUUID};ctx.sessionStorage={getItem:k=>pending.get(k)||null,setItem:(k,v)=>pending.set(k,v),removeItem:k=>pending.delete(k)};
ctx.zukaitCloud={ready:true,get revision(){return revision},readMaterialRevision:async()=>revision,materialMasterCommand:async command=>{
 assert.equal(command.operation,'PRICE_CREATE');assert.equal(command.expectedRevision,revision);assert.equal(ctx.me.role,'Manager');
 const draft=structuredClone(state),before=JSON.stringify(draft.consumables.actuals),auditStart=draft.consumables.audit.length;
 const receipt=C.setPrice(draft,command,ctx.me);atomicSaves++;revision++;
 return {ok:true,receipt,server_revision:revision,changedActuals:draft.consumables.actuals.filter((x,i)=>JSON.stringify(x)!==JSON.stringify(JSON.parse(before)[i])),audit:draft.consumables.audit.slice(auditStart)};
}};
ctx.consRenderMaster();assert.match(el('cmList').innerHTML,/data-mid="M" data-bid="B" onclick="consOpenPriceChange\(this\.dataset\.mid,this\.dataset\.bid\)">CHANGE PRICE/);
ctx.consOpenPriceChange('M','B');assert.match(ctx.modal,/value="2026-11-05"/,'default date uses Oman even when UTC date is yesterday');assert.match(ctx.modal,/Current price: OMR 6.800/,'future period is not the current rate');assert.match(ctx.modal,/consSaveNewPrice\('M','B'\)/);
const fill=(price='6.5',date='2026-11-05',reason='Supplier reduced price')=>{el('cmnPrice').value=price;el('cmnDate').value=date;el('cmnReason').value=reason};
const original=JSON.stringify(state);for(const args of [['','2026-11-05','Reason'],['-1','2026-11-05','Reason'],['6.5','2026-02-30','Reason'],['6.5','2026-11-05','']]){fill(...args);await ctx.consSaveNewPrice('M','B');assert.equal(JSON.stringify(state),original);}
fill();allow=false;await ctx.consSaveNewPrice('M','B');assert.equal(JSON.stringify(state),original);assert.equal(saves,0);
ctx.me={id:'SUP',role:'Supervisor'};await ctx.consSaveNewPrice('M','B');assert.equal(JSON.stringify(state),original);ctx.me={id:'MGR',role:'Manager'};allow=true;
await ctx.consSaveNewPrice('M','B');assert.equal(atomicSaves,1);assert.equal(saves,0);assert.match(confirmations.at(-1),/1 Actual Materials/);assert.equal(state.consumables.prices.length,3);assert.equal(state.consumables.prices[0].pricePerUnit,6.8);assert.equal(state.consumables.actuals[0].totalCost,6.8);assert.equal(state.consumables.actuals[1].totalCost,6.5);assert.equal(state.consumables.actuals[2].totalCost,6.2);
assert.equal(C.priceAt(state,'M','B',Date.parse('2026-11-04T23:59+04:00')).pricePerUnit,6.8);assert.equal(C.priceAt(state,'M','B',Date.parse('2026-11-05T00:00+04:00')).pricePerUnit,6.5);assert.equal(state.consumables.audit.filter(a=>a.type==='PRICE_CHANGED').length,1);
fill();await ctx.consSaveNewPrice('M','B');assert.match(alerts.at(-1),/already exists/);assert.equal(atomicSaves,1);assert.equal(saves,0);assert.equal(state.consumables.prices.length,3);
console.log('Manager new-price form: Oman date, permission, validation, cancel, duplicate, confirmed save, old/future periods, costing and audit passed.');

// Metadata-only edits must preserve the stored instant, regardless of phone timezone.
const oldPrice=state.consumables.prices.find(p=>p.id==='old');
const oldInstant=oldPrice.effectiveFrom, beforeActuals=JSON.stringify(state.consumables.actuals),beforePrices=JSON.stringify(state.consumables.prices);
ctx.consEditMasterRow('M','B','old');assert.match(ctx.modal,/id="cmeDate" type="date" value="2026-11-01"/,'edit shows the Oman calendar date, not the UTC date');
for(const [id,value] of Object.entries({cmeName:'Clear + Hardener corrected',cmeBrand:'AUTO PAINT',cmeCategory:'Consumable',cmeUnit:'Liter',cmePrice:'6.800',cmeDate:'2026-11-01',cmeReason:'Correct spelling'}))el(id).value=value;
await ctx.consSaveMasterRow('M','B','old');assert.equal(saves,1);assert.equal(state.consumables.materials[0].name,'Clear + Hardener corrected');assert.equal(oldPrice.effectiveFrom,oldInstant);assert.equal(JSON.stringify(state.consumables.prices),beforePrices);assert.equal(JSON.stringify(state.consumables.actuals),beforeActuals);
el('cmeDate').value='2026-11-02';await ctx.consSaveMasterRow('M','B','old');assert.match(alerts.at(-1),/reviewed costing migration/);assert.equal(saves,1);assert.equal(oldPrice.effectiveFrom,oldInstant);
// A legacy non-midnight timestamp is not normalized by an unchanged date.
oldPrice.effectiveFrom=Date.parse('2026-11-01T09:15:00+04:00');const legacyInstant=oldPrice.effectiveFrom;el('cmeDate').value='2026-11-01';el('cmeName').value='Clear + Hardener revised';await ctx.consSaveMasterRow('M','B','old');assert.equal(saves,2);assert.equal(oldPrice.effectiveFrom,legacyInstant);assert.equal(JSON.stringify(state.consumables.actuals),beforeActuals);
console.log('Master edit: Oman date, unchanged exact instant, metadata-only save, genuine date-change guard and historical costs PASS');
