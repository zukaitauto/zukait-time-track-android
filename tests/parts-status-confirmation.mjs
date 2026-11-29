import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const root='app/src/main/assets/v2/features/spare-parts/';
const key='zukait_v2_spare_parts_lists_v1';
function fixture(role='Purchaser'){
 const store=new Map(),events=[],queue=[],alerts=[];
 let revision=8,status='LISTED',failure=null,reportFailure=null,hold=null;
 const base={partId:'P1',listNo:'PL070',jobCard:'11698',name:'Glass',qty:2};
 const report=()=>[{event_type:'SPARE_PART_LISTED',revision:1,server_time:'2026-11-29T05:00:00Z',payload:base},...events];
 events.push({event_type:'SPARE_PART_STATUS_CHANGED',revision,server_time:'2026-11-29T05:01:00Z',payload:{...base,from:'LISTED',to:status}});
 const window={me:{id:'U1',role},zukaitV2:{queue:{enqueue:e=>queue.push(e),read:()=>queue},reports:{page:async()=>{if(reportFailure)throw Error(reportFailure);return {rows:report(),source:'server',nextCursor:null}}}},zukaitCloud:{v2CommitEvent:async e=>{
   if(hold)await hold;
   if(failure)throw Object.assign(Error(failure),{code:failure});
   assert.equal(e.payload.from,status);assert.equal(e.serverRevision,revision+1);
   revision++;status=e.payload.to;const at=new Date(Date.now()+revision*1000).toISOString();
   events.push({event_id:e.eventId,event_type:e.type,revision,server_time:at,payload:e.payload});
   return {ok:true,event_id:e.eventId,server_revision:revision,server_time:at};
 }}};
 const ctx={window,navigator:{onLine:true},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},Date,console:{warn(){}},alert:m=>alerts.push(m)};
 vm.createContext(ctx);for(const file of ['workflow.js','main_module.js'])vm.runInContext(fs.readFileSync(root+file,'utf8'),ctx);
 const mod=window.zukaitV2.sparePartsMain;mod.hydrateFromServerRows(report());
 return {mod,window,ctx,store,events,queue,alerts,report,part:()=>JSON.parse(store.get(key))[0].items[0],fail:v=>failure=v,refreshFail:v=>reportFailure=v,hold:p=>hold=p};
}
for(const role of ['Manager','Supervisor','Purchaser'])test(role+' saves the complete purchasing and receipt workflow with database receipts',async()=>{
 const f=fixture(role);
 // A stale device must use server revision 8, rather than its cached revision 1.
 const stale=JSON.parse(f.store.get(key));stale[0].items[0].revision=1;f.store.set(key,JSON.stringify(stale));
 for(const to of ['ENQUIRY','ORDERED','RECEIVED']){
  const r=await f.mod.transitionItem('PL070','P1',to,'',{receivedQty:2});assert.equal(r.ok,true,JSON.stringify(r));assert.equal(f.part().status,to);assert.equal(f.part().revision,r.sync.result.server_revision);
 }
 if(role!=='Purchaser')for(const to of ['SUPERVISOR_VERIFIED','SUPERVISOR_CONFIRMED','FITTED'])assert.equal((await f.mod.transitionItem('PL070','P1',to)).ok,true);
 else assert.equal((await f.mod.transitionItem('PL070','P1','SUPERVISOR_VERIFIED')).ok,false);
 assert.equal(f.queue.length,0);
});
test('refresh failure and offline state block writes and retain the original error',async()=>{
 const f=fixture();f.refreshFail('report_database_unavailable');let r=await f.mod.transitionItem('PL070','P1','ENQUIRY');assert.equal(r.ok,false);assert.equal(r.detail,'report_database_unavailable');assert.equal(f.part().status,'LISTED');
 f.refreshFail(null);f.ctx.navigator.onLine=false;r=await f.mod.transitionItem('PL070','P1','ENQUIRY');assert.equal(r.ok,false);assert.equal(f.queue.length,0);
});
test('rejection and timeout do not save or enqueue an unconfirmed status',async()=>{
 for(const error of ['stale_spare_part_status','spare_transition_forbidden','TIMEOUT']){const f=fixture();f.fail(error);const r=await f.mod.transitionItem('PL070','P1','ENQUIRY');assert.equal(r.ok,false);assert.equal(r.detail,error);assert.equal(f.part().status,'LISTED');assert.equal(f.queue.length,0)}
});
test('no optimistic success and duplicate clicks are blocked',async()=>{
 const f=fixture();let release;f.hold(new Promise(r=>release=r));const saving=f.mod.transitionItem('PL070','P1','ENQUIRY');await new Promise(r=>setImmediate(r));assert.equal(f.part().status,'LISTED');assert.equal((await f.mod.transitionItem('PL070','P1','ENQUIRY')).reason,'STATUS_SAVE_IN_PROGRESS');release();assert.equal((await saving).ok,true);
});
test('late and lagging refreshes cannot undo a confirmed save',async()=>{
 const f=fixture(),old=f.report();let release;
 const normal=f.window.zukaitV2.reports.page;
 f.window.zukaitV2.reports.page=()=>new Promise(r=>release=()=>r({rows:old,source:'server'}));
 const refresh=f.mod.hydrateAuthoritativeLists();f.window.zukaitV2.reports.page=normal;
 assert.equal((await f.mod.transitionItem('PL070','P1','ENQUIRY')).ok,true);release();await refresh;assert.equal(f.part().status,'ENQUIRY');
 f.mod.hydrateFromServerRows(old);assert.equal(f.part().status,'ENQUIRY');
 f.window.zukaitV2.reports.page=async()=>({rows:old,source:'server'});
 const r=await f.mod.transitionItem('PL070','P1','ORDERED');assert.equal(r.ok,false);assert.match(r.detail,/BEHIND_CONFIRMED/);
});
test('malformed or negative database receipts cannot claim success',async()=>{
 for(const receipt of [{ok:false,code:'database_error'},{ok:true},{ok:true,event_id:'wrong',server_revision:9,server_time:'2026-11-29T05:01:00Z'}]){
  const f=fixture();f.window.zukaitCloud.v2CommitEvent=async()=>receipt;
  assert.equal((await f.mod.transitionItem('PL070','P1','ENQUIRY')).ok,false);assert.equal(f.part().status,'LISTED');
 }
});
test('failed later pages and truncated history never authorize a save',async()=>{
 for(const mode of ['failure','truncated','fallback']){
  const f=fixture();let calls=0;
  f.window.zukaitV2.reports.page=async()=>{
   calls++;if(mode==='failure'&&calls>1)throw Error('second_page_failed');
   return {rows:f.report(),nextCursor:mode==='fallback'?null:'more',source:mode==='fallback'?'local-fallback':'server'};
  };
  assert.equal((await f.mod.transitionItem('PL070','P1','ENQUIRY')).ok,false);
  assert.equal(f.part().status,'LISTED');assert.equal(f.events.length,1);assert.ok(calls<=20);
 }
});
test('a concurrent unrelated commercial update survives the status receipt',async()=>{
 const f=fixture();let release;f.hold(new Promise(r=>release=r));
 const saving=f.mod.transitionItem('PL070','P1','ENQUIRY');await new Promise(r=>setImmediate(r));
 const current=JSON.parse(f.store.get(key));current[0].items[0].supplier='New vendor';f.store.set(key,JSON.stringify(current));
 release();assert.equal((await saving).ok,true);assert.equal(f.part().supplier,'New vendor');assert.equal(f.part().status,'ENQUIRY');
});
