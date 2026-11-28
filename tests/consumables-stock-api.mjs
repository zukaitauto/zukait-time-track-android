import assert from 'node:assert/strict';
import { consumablesStockApi } from '../supabase/functions/workshop-api/extensions/consumables_stock_api.js';

let requests=[];
const admin={
 from(table){
   requests.push({type:'read',table});
   const q={
     select(cols){q.columns=cols;return q},order(){return q},eq(){return q},lt(){return q},
     range(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:{material_id:'oil5w30',brand_id:'brandA',unit:'Liter',physical:10,reserved:2},error:null})},
     then(resolve,reject){return Promise.resolve({data:table==='zukait_stock_balances'?
       (q.columns?.includes('material:zukait_stock_material_keys')?[
         {material_id:'oil',brand_id:'a',unit:'Liter',physical:20,reserved:1,
           material:{display_name:'Engine Oil 5W-30',department:'Mechanical',active:true},
           brand:{display_name:'Brand A',active:true}},
         {material_id:'primer',brand_id:'b',unit:'Liter',physical:3,reserved:0,
           material:{display_name:'Primer',department:'Painting',active:true},
           brand:{display_name:'Brand B',active:true}},
         {material_id:'inactive',brand_id:'c',unit:'Piece',physical:3,reserved:0,
           material:{display_name:'WD-40',department:'Mechanical',active:false},
           brand:{display_name:'Brand C',active:true}}
       ]:Array.from({length:101},(_,i)=>({material_id:'m'+i,brand_id:'b'}))):
       table==='zukait_stock_movements'?Array.from({length:51},(_,i)=>({id:300-i})):
       [],error:null}).then(resolve,reject)}
   };return q;
 },
 async rpc(fn,args){requests.push({type:'write',fn,args});return {data:{ok:true},error:null}}
};
const M={role:'Manager',id:'m'},S={role:'Supervisor',id:'s'},E={role:'Employee',id:'e'};
let r=await consumablesStockApi(admin,E,{operation:'LIST'},{enabled:true});
assert.equal(r.status,403);assert.equal(requests.length,0);
r=await consumablesStockApi(admin,M,{operation:'LIST'},{enabled:false});
assert.equal(r.status,503);assert.equal(requests.length,0);
r=await consumablesStockApi(admin,S,{operation:'LIST'},{enabled:true});
assert.equal(r.body.items.length,100);assert.equal(r.body.hasMore,true);
r=await consumablesStockApi(admin,S,{operation:'HISTORY'},{enabled:true});
assert.equal(r.body.history.length,50);assert.equal(r.body.hasMore,true);
r=await consumablesStockApi(admin,S,{operation:'WRITE',command:'PURCHASE',
 requestId:'one',data:{materialId:'m',brandId:'b',quantity:1,price:2,priceMethod:'unit'}},{enabled:true});
assert.equal(r.status,423);
r=await consumablesStockApi(admin,S,{operation:'WRITE',command:'ADJUST',requestId:'two',data:{}},
 {enabled:true,writesEnabled:true,sessionHash:'hash'});
assert.equal(r.status,403);
r=await consumablesStockApi(admin,M,{operation:'WRITE',command:'PURCHASE',
 requestId:'idem-1',data:{materialId:'m',brandId:'b',quantity:1,price:2,priceMethod:'total'}},
 {enabled:true,writesEnabled:true,sessionHash:'test-session-hash'});
assert.equal(r.status,200);
const write=requests.filter(x=>x.type==='write').at(-1);
assert.equal(write.fn,'zukait_stock_command');
assert.equal(write.args.p_session_hash,'test-session-hash');
assert.equal(write.args.p_request_id,'idem-1');
r=await consumablesStockApi(admin,M,{operation:'LIST',actorRole:'Manager'},{enabled:true});
assert.equal(r.status,400,'client cannot provide arbitrary actor role');
r=await consumablesStockApi(admin,M,{operation:'HISTORY',cursor:'not-valid'},{enabled:true});
assert.equal(r.status,400);
const MS={role:'Mechanical Supervisor',id:'ms'};
r=await consumablesStockApi(admin,MS,{operation:'CATALOG',page:0},{enabled:true});
assert.equal(r.status,200);
assert.equal(r.body.items.length,1,'Mechanical catalog excludes Painting and inactive materials');
assert.equal(r.body.items[0].name,'Engine Oil 5W-30');
assert.equal(r.body.items[0].brand,'Brand A');
assert.equal(r.body.items[0].physical-r.body.items[0].reserved,19);
assert.equal(requests.filter(x=>x.type==='read'&&x.table==='workshop_state').length,0,
 'Mechanical catalog must not fetch workshop-state snapshots');

// A submitted Master name/price must NEVER be trusted by Stock.
const previewReq={operation:'LEGACY_PREVIEW',page:0};
r=await consumablesStockApi(admin,S,previewReq,{enabled:true,masterLinkEnabled:true,sessionHash:'staff'});
assert.equal(r.status,403,'only Manager can preview older master pairs');
r=await consumablesStockApi(admin,M,previewReq,{enabled:true,sessionHash:'manager'});
assert.equal(r.status,423,'legacy preview remains disabled until stock master link is enabled');
r=await consumablesStockApi(admin,M,{...previewReq,page:50},
 {enabled:true,masterLinkEnabled:true,sessionHash:'manager'});
assert.equal(r.status,400,'only bounded legacy preview pages allowed');
r=await consumablesStockApi(admin,M,previewReq,
 {enabled:true,masterLinkEnabled:true,sessionHash:'manager'});
assert.equal(r.status,200);
const previewCall=requests.filter(x=>x.type==='write').at(-1);
assert.equal(previewCall.fn,'zukait_stock_legacy_preview');
assert.deepEqual(previewCall.args,{p_session_hash:'manager',p_page:0});
const linkReq={operation:'MASTER_LINK',materialId:'oil5w30',brandId:'brandA',origin:'Mechanical'};
const beforeLinks=requests.filter(x=>x.type==='write').length;
r=await consumablesStockApi(admin,S,linkReq,{enabled:true,masterLinkEnabled:true,sessionHash:'supervisor'});
assert.equal(r.status,403,'only Manager may link the authoritative Master');
r=await consumablesStockApi(admin,M,linkReq,{enabled:true,sessionHash:'manager'});
assert.equal(r.status,423,'new stock Master integration stays disabled by default');
r=await consumablesStockApi(admin,M,{...linkReq,unit:'Piece'},
  {enabled:true,masterLinkEnabled:true,sessionHash:'manager'});
assert.equal(r.status,400,'client cannot inject unit or purchase cost');
r=await consumablesStockApi(admin,M,linkReq,
 {enabled:true,masterLinkEnabled:true,sessionHash:'manager'});
assert.equal(r.status,200);
const linkWrite=requests.filter(x=>x.type==='write').at(-1);
assert.equal(linkWrite.fn,'zukait_stock_link_master');
assert.deepEqual(linkWrite.args,{
 p_session_hash:'manager',p_material_id:'oil5w30',p_brand_id:'brandA',p_origin:'Mechanical'
});
assert.equal(requests.filter(x=>x.type==='write').length,beforeLinks+1,
 'denied/disabled master requests cannot make a DB write');

const mechanical={operation:'WRITE',command:'MECHANICAL_ISSUE',requestId:'issue-1',
 data:{jobCard:'JC12500',lines:[{materialId:'oil5w30',brandId:'brandA',quantity:4.5}]}};
r=await consumablesStockApi(admin,MS,{operation:'LIST'},{enabled:true});
assert.equal(r.status,403,'Mechanical Supervisor cannot list Painting stock');
r=await consumablesStockApi(admin,MS,{operation:'HISTORY'},{enabled:true});
assert.equal(r.status,403,'Mechanical Supervisor cannot read general movement history');
r=await consumablesStockApi(admin,MS,{operation:'BALANCE',materialId:'oil5w30',brandId:'brandA'},{enabled:true});
assert.equal(r.status,403,'Mechanical Supervisor uses department-scoped catalog, not unrestricted balance lookup');
r=await consumablesStockApi(admin,M,{operation:'BALANCE',materialId:'oil5w30',brandId:'brandA'},{enabled:true});
assert.equal(r.status,200);
assert.equal(r.body.item.material_id,'oil5w30');
assert.equal(r.body.item.physical-r.body.item.reserved,8);
r=await consumablesStockApi(admin,M,{operation:'BALANCE',materialId:'not valid',brandId:'brandA'},{enabled:true});
assert.equal(r.status,400);
const countWrites=()=>requests.filter(x=>x.type==='write').length;
const earlier=countWrites();
r=await consumablesStockApi(admin,MS,mechanical,
 {enabled:true,writesEnabled:true,sessionHash:'mechanical-session'});
assert.equal(r.status,423,'Mechanical issue has an independent default-off flag');
assert.equal(countWrites(),earlier);
r=await consumablesStockApi(admin,S,mechanical,
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'bodyshop-session'});
assert.equal(r.status,403,'Bodyshop Supervisor cannot issue Mechanical materials');
assert.equal(countWrites(),earlier);
r=await consumablesStockApi(admin,MS,{...mechanical,command:'PURCHASE'},
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'mechanical-session'});
assert.equal(r.status,403,'Mechanical Supervisor cannot change general stock purchases');
r=await consumablesStockApi(admin,MS,mechanical,
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'mechanical-session'});
assert.equal(r.status,200);
const finalWrite=requests.filter(x=>x.type==='write').at(-1);
assert.equal(finalWrite.fn,'zukait_stock_mechanical_issue');
assert.equal(finalWrite.args.p_session_hash,'mechanical-session');
assert.deepEqual(finalWrite.args.p_data,mechanical.data);
assert.equal(Object.hasOwn(finalWrite.args,'p_action'),false);
r=await consumablesStockApi(admin,M,mechanical,
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'manager-session'});
assert.equal(r.status,200);

// Returning Mechanical materials must never route to Painting's reservation RETURN.
const returnable={operation:'MECHANICAL_RETURNABLE',jobCard:'JC12500',page:0};
const ret={operation:'WRITE',command:'MECHANICAL_RETURN',requestId:'return-1',
 data:{lineId:71,quantity:1.5,reason:'Unused oil'}};
const writesBeforeReturn=countWrites();
r=await consumablesStockApi(admin,S,returnable,{enabled:true,mechanicalWritesEnabled:true,sessionHash:'s'});
assert.equal(r.status,403,'Bodyshop Supervisor cannot inspect Mechanical issues');
r=await consumablesStockApi(admin,MS,returnable,{enabled:true,sessionHash:'ms'});
assert.equal(r.status,423,'Mechanical returns are independently disabled by default');
r=await consumablesStockApi(admin,MS,{...returnable,jobCard:'INVALID/JC'},
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'ms'});
assert.equal(r.status,400,'untrusted JC values rejected');
r=await consumablesStockApi(admin,MS,returnable,
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'ms'});
assert.equal(r.status,200);
const readReturn=requests.filter(x=>x.type==='write').at(-1);
assert.equal(readReturn.fn,'zukait_stock_mechanical_returnable');
assert.deepEqual(readReturn.args,{p_session_hash:'ms',p_job_card:'JC12500',p_page:0});
r=await consumablesStockApi(admin,MS,ret,
 {enabled:true,writesEnabled:true,sessionHash:'ms'});
assert.equal(r.status,423,'return write not enabled by general stock flag alone');
r=await consumablesStockApi(admin,S,ret,
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'s'});
assert.equal(r.status,403,'Painting Supervisor cannot return Mechanical issues');
r=await consumablesStockApi(admin,MS,ret,
 {enabled:true,writesEnabled:true,mechanicalWritesEnabled:true,sessionHash:'ms'});
assert.equal(r.status,200);
const retWrite=requests.filter(x=>x.type==='write').at(-1);
assert.equal(retWrite.fn,'zukait_stock_mechanical_return');
assert.equal(retWrite.args.p_request_id,'return-1');
assert.equal(retWrite.args.p_session_hash,'ms');
assert.deepEqual(retWrite.args.p_data,ret.data);
assert.equal(Object.hasOwn(retWrite.args,'p_action'),false);
assert.equal(countWrites(),writesBeforeReturn+2,'only authorized read+return can reach RPC');
// Only Mechanical Supervisor or Manager may view JC-specific net cost totals.
const totals={operation:'MECHANICAL_TOTALS',jobCard:'JC12500',page:0};
const beforeTotals=requests.filter(x=>x.type==='write').length;
r=await consumablesStockApi(admin,S,totals,
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'bodyshop'});
assert.equal(r.status,403,'Bodyshop cannot view Mechanical JC costs');
r=await consumablesStockApi(admin,MS,totals,{enabled:true,sessionHash:'mechanical'});
assert.equal(r.status,423,'Mechanical totals stay gated off until stock release');
r=await consumablesStockApi(admin,MS,{...totals,page:50},
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'mechanical'});
assert.equal(r.status,400,'only bounded pages for JC totals');
r=await consumablesStockApi(admin,MS,{...totals,jobCard:'JC*'},
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'mechanical'});
assert.equal(r.status,400,'no arbitrary SQL/JC filter');
r=await consumablesStockApi(admin,MS,totals,
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'mechanical'});
assert.equal(r.status,200);
const totalRead=requests.filter(x=>x.type==='write').at(-1);
assert.equal(totalRead.fn,'zukait_stock_mechanical_job_totals');
assert.deepEqual(totalRead.args,{p_session_hash:'mechanical',p_job_card:'JC12500',p_page:0});
r=await consumablesStockApi(admin,M,totals,
 {enabled:true,mechanicalWritesEnabled:true,sessionHash:'manager'});
assert.equal(r.status,200);
assert.equal(requests.filter(x=>x.type==='write').length,beforeTotals+2,'only authorized totals RPCs can reach database');
assert.equal(requests.filter(x=>x.type==='read'&&x.table==='workshop_state').length,0,
 'Totals must never pull workshop state');

console.log('Stock API: roles, disabled-by-default, separate Mechanical issue/return RPC, bounded returnable read, and JC net totals PASS');

const reportsAdmin={rpc:async(name)=>{
  assert.equal(name,'zukait_stock_balance_report');
  return {data:{valuation:88,items:101,low:2,out:1},error:null};
}};
const reportsBody={operation:'REPORTS'};
assert.equal((await consumablesStockApi(reportsAdmin,{role:'Employee'},reportsBody,{enabled:true})).status,403);
assert.equal((await consumablesStockApi(reportsAdmin,{role:'Supervisor'},reportsBody)).status,503);
const report=await consumablesStockApi(reportsAdmin,{role:'Supervisor'},reportsBody,{enabled:true});
assert.deepEqual(report.body,{ok:true,report:{valuation:88,items:101,low:2,out:1}});

// Invoice routes are independently disabled by default. Never trust the client role.
const invoiceCalls=[];
const invoiceAdmin={rpc:async(fn,args)=>{invoiceCalls.push({fn,args});return {data:fn==='zukait_purchase_invoice_list'?Array.from({length:51},(_,i)=>({id:String(i)})):{id:'qa-invoice',revision:2,total_amount:9.52},error:null}}};
const invoiceOpts={enabled:true,writesEnabled:true,invoiceEnabled:true,sessionHash:'qa-session'};
const invoiceSave={operation:'INVOICE_SAVE',requestId:'qa-invoice-save',data:{supplier:'QA',invoiceNumber:'123',invoiceDate:'2026-11-24',lines:[]}};
const correction={operation:'INVOICE_CORRECT_LINES',requestId:'qa-invoice-correct',data:{invoiceId:'qa-invoice',expectedRevision:1,reason:'QA correction',lines:[]}};
assert.equal((await consumablesStockApi(invoiceAdmin,M,invoiceSave,{...invoiceOpts,invoiceEnabled:false})).status,423);
assert.equal((await consumablesStockApi(invoiceAdmin,M,invoiceSave,{...invoiceOpts,writesEnabled:false})).status,423);
assert.equal((await consumablesStockApi(invoiceAdmin,E,{operation:'INVOICE_LIST'},invoiceOpts)).status,403);
assert.equal((await consumablesStockApi(invoiceAdmin,S,correction,invoiceOpts)).status,403);
assert.equal(invoiceCalls.length,0);
assert.equal((await consumablesStockApi(invoiceAdmin,M,invoiceSave,invoiceOpts)).status,200);
assert.equal(invoiceCalls[0].fn,'zukait_purchase_invoice_save');
assert.equal((await consumablesStockApi(invoiceAdmin,M,{operation:'INVOICE_LIST',page:0,data:{from:'2026-02-30'}},invoiceOpts)).status,400);
const invoicePage=await consumablesStockApi(invoiceAdmin,M,{operation:'INVOICE_LIST',page:0,data:{query:'123'}},invoiceOpts);
assert.equal(invoicePage.body.invoices.length,50);
assert.equal(invoicePage.body.hasMore,true);
assert.equal((await consumablesStockApi(invoiceAdmin,M,correction,invoiceOpts)).status,200);
assert.equal(invoiceCalls.at(-1).fn,'zukait_purchase_invoice_correct_lines');
const rejected=await consumablesStockApi({rpc:async()=>({data:null,error:{message:'INVOICE_STOCK_USED_OR_CHANGED'}})},M,correction,invoiceOpts);
assert.equal(rejected.status,409);
assert.equal(rejected.body.code,'invoice_stock_used_or_changed');
console.log('Invoice API: independent activation, role guards, save/list/correction routes, invalid filter and stock-movement conflict PASS');

const beforeInvoiceGuard=invoiceCalls.length;
const singlePurchase={operation:'WRITE',command:'PURCHASE',requestId:'qa-old-purchase',data:{}};
assert.equal((await consumablesStockApi(invoiceAdmin,M,singlePurchase,invoiceOpts)).body.code,'purchase_invoice_required');
assert.equal(invoiceCalls.length,beforeInvoiceGuard);
assert.equal((await consumablesStockApi(invoiceAdmin,M,singlePurchase,{...invoiceOpts,invoiceEnabled:false})).status,200);
const cancelInvoice={operation:'INVOICE_CANCEL',requestId:'qa-cancel',data:{invoiceId:'qa',expectedRevision:1,reason:'Incorrect invoice'}};
assert.equal((await consumablesStockApi(invoiceAdmin,S,cancelInvoice,invoiceOpts)).status,403);
assert.equal((await consumablesStockApi(invoiceAdmin,M,cancelInvoice,invoiceOpts)).status,200);
assert.equal(invoiceCalls.at(-1).fn,'zukait_purchase_invoice_cancel');
const auditRequest={operation:'INVOICE_AUDIT',page:0,data:{invoiceId:'00000000-0000-4000-8000-000000000001'}};
assert.equal((await consumablesStockApi(invoiceAdmin,S,auditRequest,invoiceOpts)).status,403);
const auditAdmin={rpc:async(fn,args)=>({data:[{request_id:'qa-edit',reason:'QA correction'}],error:null})};
assert.equal((await consumablesStockApi(auditAdmin,M,auditRequest,invoiceOpts)).body.audit.length,1);
console.log('Purchase cutover guard, cancellation route and Manager-only audit PASS');

const countedCalls=[];
const countedAdmin={from(){throw Error('counted production reads must not fall back to raw balances')},async rpc(name,args){countedCalls.push({name,args});return {data:[{material_id:'disc',brand_id:'brand',physical:0,initialised:false}],error:null}}};
const countedOpts={enabled:true,countedReads:true};
let counted=await consumablesStockApi(countedAdmin,M,{operation:'LIST',department:'Painting',page:2},countedOpts);
assert.equal(counted.status,200);assert.equal(counted.body.items[0].initialised,false);
assert.deepEqual(countedCalls[0],{name:'zukait_stock_counted_page',args:{p_page:2,p_department:'Painting',p_material_id:null,p_brand_id:null}});
counted=await consumablesStockApi(countedAdmin,M,{operation:'BALANCE',materialId:'disc',brandId:'brand'},countedOpts);
assert.equal(counted.body.item.initialised,false);
assert.deepEqual(countedCalls[1].args,{p_page:0,p_department:null,p_material_id:'disc',p_brand_id:'brand'});
for(const data of [null,[{physical:0}]]){
 const broken={from(){throw Error('unsafe fallback')},async rpc(){return {data,error:null}}};
 assert.equal((await consumablesStockApi(broken,M,{operation:'LIST'},countedOpts)).status,503);
}
console.log('Production counted stock protection PASS: opening state, bounded RPC, no unsafe fallback');

 // Draft reservation route is disabled by default, only uses server-derived
 // draft identity, and never allows caller-controlled publication/issue.
 {
  const calls=[];
  let response={data:{draftId:'primary:abc',jobCard:'JC200',revision:1,lines:[]},error:null};
  const db={async rpc(fn,args){calls.push({fn,args});return response}};
  const opt={enabled:true,writesEnabled:true,suggestionDraftsEnabled:true,sessionHash:'staff-session'};
  const get={operation:'SUGGESTION_GET',jobCard:'jc200'};
  const save={operation:'SUGGESTION_SAVE',jobCard:'JC200',requestId:'save-1',data:{expectedRevision:0,lines:[{materialId:'clear',brandId:'brand',quantity:5}]}};
  assert.equal((await consumablesStockApi(db,S,get,{...opt,suggestionDraftsEnabled:false})).status,423);
  assert.equal((await consumablesStockApi(db,S,save,{...opt,writesEnabled:false})).status,423);
  assert.equal((await consumablesStockApi(db,S,get,{...opt,sessionHash:''})).status,401);
  for(const actor of [E,MS,{role:'Accountant'}])assert.equal((await consumablesStockApi(db,actor,get,opt)).status,403);
  assert.equal((await consumablesStockApi(db,S,{...get,jobCard:'ID001'},opt)).status,400);
  assert.equal((await consumablesStockApi(db,S,{...get,jobCard:'JC/200'},opt)).status,400);
  assert.equal((await consumablesStockApi(db,S,{...get,data:{}},opt)).status,400);
  for(const data of [{...save.data,actorId:'m'},{...save.data,draftId:'fake'},{...save.data,expectedRevision:-1},{...save.data,expectedRevision:0.5},{...save.data,lines:[...save.data.lines,...save.data.lines]},{...save.data,lines:[{...save.data.lines[0],quantity:-1}]},{...save.data,lines:[{...save.data.lines[0],quantity:'5'}]}])
    assert.equal((await consumablesStockApi(db,S,{...save,data},opt)).status,400);
  assert.equal((await consumablesStockApi(db,S,{operation:'SUGGESTION_PUBLISH',jobCard:'JC200'},opt)).status,423);
  assert.equal((await consumablesStockApi(db,S,{operation:'SUGGESTION_ISSUE',jobCard:'JC200'},opt)).status,423);
  assert.equal(calls.length,0);
  assert.equal((await consumablesStockApi(db,S,get,opt)).status,200);
  assert.deepEqual(calls.at(-1),{fn:'zukait_stock_primary_suggestion',args:{p_session_hash:'staff-session',p_operation:'GET',p_job_card:'JC200',p_request_id:null,p_expected_revision:null,p_lines:null}});
  assert.equal((await consumablesStockApi(db,S,save,opt)).status,200);
  assert.deepEqual(calls.at(-1),{fn:'zukait_stock_primary_suggestion',args:{p_session_hash:'staff-session',p_operation:'SAVE',p_job_card:'JC200',p_request_id:'save-1',p_expected_revision:0,p_lines:save.data.lines}});
  assert.equal((await consumablesStockApi(db,M,{...save,data:{expectedRevision:1,lines:[]}},opt)).status,200);
  for(const [message,status,code] of [['STOCK_FORBIDDEN',403,'stock_forbidden'],['SUGGESTION_JOB_UNAVAILABLE',404,'suggestion_job_unavailable'],['INSUFFICIENT_STOCK',409,'insufficient_stock'],['SUGGESTION_REVISION_CONFLICT',409,'suggestion_revision_conflict'],['unexpected',503,'stock_suggestion_unavailable']]){
    response={error:{message}};
    const result=await consumablesStockApi(db,S,save,opt);
    assert.equal(result.status,status);assert.equal(result.body.code,code);
  }
  response={data:{ok:true}};
  assert.equal((await consumablesStockApi(db,S,save,opt)).status,503);
  console.log('Primary suggestion draft API: default-off, scoped, validated and fail-closed PASS');
 }

 // Generic stock calls must not bypass draft ownership when the pilot is on.
 {
  let calls=0;
  const db={async rpc(){calls++;return {data:{ok:true}}}};
  const opts={enabled:true,writesEnabled:true,suggestionDraftsEnabled:true,sessionHash:'staff-session'};
  for(const command of ['RESERVE','CHANGE','CANCEL','FINALISE','RETURN']){
   const reply=await consumablesStockApi(db,S,{operation:'WRITE',command,requestId:'direct-'+command,data:{}},opts);
   assert.equal(reply.status,409);
   assert.equal(reply.body.code,'stock_suggestion_workflow_required');
  }
  assert.equal(calls,0);
  assert.equal((await consumablesStockApi(db,S,{operation:'WRITE',command:'RESERVE',requestId:'legacy',data:{}},{...opts,suggestionDraftsEnabled:false})).status,200);
  assert.equal(calls,1);
 }

 // Independently gated publication and return routes.
 {
  const calls=[];
  const id='00000000-0000-4000-8000-000000000001';
  const pub={operation:'SUGGESTION_PUBLISH',jobCard:'jc200',requestId:'publish-1',data:{expectedRevision:2}};
  const ret={operation:'SUGGESTION_RETURN',jobCard:'JC200',requestId:'return-1',data:{reservationId:id,quantity:2,reason:' Unused material '}};
  const opts={enabled:true,writesEnabled:true,suggestionDraftsEnabled:true,suggestionLifecycleEnabled:true,sessionHash:'staff-session'};
  let response={data:{jobCard:'JC200',draftId:'primary:test',revision:3,publishedAt:'2026-11-28T12:00:00Z',lines:[]}};
  const db={async rpc(fn,args){calls.push({fn,args});return response}};
  for(const body of [pub,ret]){
   assert.equal((await consumablesStockApi(db,S,body,{...opts,suggestionLifecycleEnabled:false})).status,423);
   assert.equal((await consumablesStockApi(db,S,body,{...opts,suggestionDraftsEnabled:false})).status,423);
   assert.equal((await consumablesStockApi(db,S,body,{...opts,writesEnabled:false})).status,423);
   assert.equal((await consumablesStockApi(db,S,body,{...opts,sessionHash:''})).status,401);
   for(const actor of [E,MS,{role:'Accountant'}])assert.equal((await consumablesStockApi(db,actor,body,opts)).status,403);
  }
  assert.equal((await consumablesStockApi(db,S,{...pub,data:{expectedRevision:0}},opts)).status,400);
  assert.equal((await consumablesStockApi(db,S,{...pub,data:{expectedRevision:2,draftId:'fake'}},opts)).status,400);
  for(const data of [{...ret.data,quantity:-1},{...ret.data,reservationId:'fake'},{...ret.data,reason:'x'},{...ret.data,actor:'m'}])
   assert.equal((await consumablesStockApi(db,S,{...ret,data},opts)).status,400);
  assert.equal(calls.length,0);
  const published=await consumablesStockApi(db,S,pub,opts);
  assert.equal(published.status,200);
  assert.equal(published.body.draft.revision,3);
  assert.deepEqual(calls[0],{fn:'zukait_stock_primary_suggestion',args:{p_session_hash:'staff-session',p_operation:'PUBLISH',p_job_card:'JC200',p_request_id:'publish-1',p_expected_revision:2,p_lines:null}});
  response={data:{jobCard:'JC200',reservationId:id,remainingIssuedQuantity:3}};
  const returned=await consumablesStockApi(db,M,ret,opts);
  assert.equal(returned.status,200);
  assert.deepEqual(calls[1],{fn:'zukait_stock_return_primary_issue',args:{p_session_hash:'staff-session',p_request_id:'return-1',p_job_card:'JC200',p_reservation_id:id,p_quantity:2,p_reason:'Unused material'}});
  response={error:{message:'RETURN_EXCEEDS_ACTUAL'}};
  assert.equal((await consumablesStockApi(db,M,ret,opts)).body.code,'return_exceeds_actual');
  response={error:{message:'SUGGESTION_ACTUAL_REVIEW_REQUIRED'}};
  assert.equal((await consumablesStockApi(db,M,ret,opts)).body.code,'suggestion_actual_review_required');
  response={data:{jobCard:'JC999',reservationId:id,remainingIssuedQuantity:3}};
  assert.equal((await consumablesStockApi(db,M,ret,opts)).status,503);
  console.log('Suggestion lifecycle: independent gates, scoped publication, validated return and receipts PASS');
 }

 // Issue is assembled on the server and only the atomic bridge may post it.
 {
  const calls=[];
  const jobCard='JC200',requestId='issue-1',draftId='primary:0123456789abcdef0123456789abcdef';
  const state={jobs:[{no:jobCard,vehicle:'Camry'}],assign:[{job:jobCard,emp:'p',assignedBy:'s'}],users:[{id:'p',department:'Painter'}],
    consumables:{schemaVersion:1,materials:[{id:'clear',unit:'Liter',category:'Consumable',department:'Painting'}],brands:[{id:'brand'}],prices:[],issues:[],actuals:[],audit:[]}};
  const remote={draftId,jobCard,revision:2,publishedAt:'2026-11-28T12:00:00Z',lines:[{materialId:'clear',brandId:'brand',quantity:5}]};
  let receipt=null,loseResponse=true;
  const db={
   async rpc(fn,args){
    calls.push({fn,args});
    if(fn==='zukait_stock_primary_issue_receipt')return {data:receipt};
    if(fn==='zukait_stock_primary_suggestion')return {data:remote};
    if(fn==='zukait_stock_commit_primary_issue'){
      assert.equal(args.p_issue.id,'stock-issued:0123456789abcdef0123456789abcdef');
      assert.equal(args.p_issue.createdBy,'s');assert.equal(args.p_issue.mainPainterId,'p');
      assert.equal(args.p_issue.clientRequestId,'suggestion-bridge:issue-1');
      assert.equal(args.p_issue.lines[0].quantity,5);assert.equal(args.p_expected_workshop_revision,10);
      assert.deepEqual(args.p_live,[{revision:11}]);
      receipt={issue:args.p_issue,stock:{jobCard,issuedAt:'2026-11-28T12:05:00Z',revision:3},serverRevision:11};
      if(loseResponse){loseResponse=false;throw Error('Lost response after commit');}
      return {data:receipt};
    }
    throw Error('unexpected RPC');
   },
   from(table){assert.equal(table,'workshop_state');return {select(){return this},eq(){return this},async single(){return {data:{revision:10,data:state}}}}}
  };
  const opt={enabled:true,writesEnabled:true,suggestionDraftsEnabled:true,suggestionLifecycleEnabled:true,suggestionIssueEnabled:true,
    sessionHash:'staff-session',computeLiveStatus:(candidate,revision)=>{assert.equal(candidate.consumables.issues.length,1);assert.deepEqual(candidate.consumables.actuals,[]);return [{revision}]}};
  const issue={operation:'SUGGESTION_ISSUE',jobCard,requestId,data:{expectedRevision:2,colourCode:'040',mainPainterId:'p'}};
  assert.equal((await consumablesStockApi(db,S,issue,{...opt,suggestionIssueEnabled:false})).status,423);
  assert.equal((await consumablesStockApi(db,E,issue,opt)).status,403);
  assert.equal((await consumablesStockApi(db,S,{...issue,data:{...issue.data,quantity:100}},opt)).status,400);
  assert.equal(calls.length,0);
  assert.equal((await consumablesStockApi(db,S,{...issue,data:{...issue.data,mainPainterId:'fake'}},opt)).status,409);
  const result=await consumablesStockApi(db,S,issue,opt);
  assert.equal(result.status,200);
  assert.equal(result.body.receipt.serverRevision,11);
  assert.deepEqual(await consumablesStockApi(db,S,issue,opt),result);
  assert.equal(calls.filter(x=>x.fn==='zukait_stock_commit_primary_issue').length,1);
  assert.deepEqual(state.consumables.issues,[]);
  console.log('Physical issue API: authenticated server-owned issue, atomic posting, exact receipt recovery PASS');
 }
