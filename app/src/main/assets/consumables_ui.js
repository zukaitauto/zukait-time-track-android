// Read-only material status projection. Pass a confirmed server state, never an optimistic draft.
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.ZukaitPendingMaterials=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const key=v=>String(v??'').trim().toUpperCase();
 const list=v=>Array.isArray(v)?v:[];
 const active=x=>x&&!x.voided;
 const same=(x,no)=>key(x.jobCard)===key(no);
 const painting=x=>!x.department||x.department==='Painting';
 // Explicit NIL receipts are independent of financial records. Only consume
 // server-confirmed receipts, never optimistic client commands.
 function nilStatus(snapshot,no,kind){
  if(!['consumables','paint'].includes(kind))return false;
  const records=list(snapshot?.pendingMaterialNil);
  return records.some(x=>x&&same(x,no)&&x.kind===kind&&x.active===true&&typeof x.confirmedBy==='string'&&x.confirmedBy.trim()&&Number.isFinite(x.confirmedAt)&&x.confirmedAt>0);
 }
 function canMarkNil(snapshot,no,kind){
  if(!['consumables','paint'].includes(kind)||nilStatus(snapshot,no,kind))return false;
  const c=snapshot?.consumables||{};
  return kind==='paint'?!list(snapshot?.paintPurchasing?.orders).some(x=>active(x)&&same(x,no)):
   ![...list(c.issues),...list(c.actuals)].some(x=>active(x)&&painting(x)&&same(x,no));
 }
 function materialStatus(snapshot,no){
  const c=snapshot?.consumables||{};
  if(list(c.actuals).some(x=>active(x)&&painting(x)&&same(x,no)&&x.locked===true))return 'FINALISED';
  if(list(c.issues).some(x=>active(x)&&painting(x)&&same(x,no)&&x.type==='issued'&&x.locked===true))return 'SUGGESTED';
  if(nilStatus(snapshot,no,'consumables'))return 'NIL PURCHASE';
  return 'PENDING';
 }
 function paintStatus(snapshot,no){
  const orders=list(snapshot?.paintPurchasing?.orders).filter(x=>active(x)&&same(x,no));
  const purchased=orders.filter(x=>!x.nilPaintPurchase&&list(x.lines).length);
  if(purchased.length)return purchased.every(x=>!!x.receivedAt)?'RECEIVED':'ASSIGNED';
  if(orders.some(x=>x.nilPaintPurchase===true)||nilStatus(snapshot,no,'paint'))return 'NIL PURCHASE';
  return 'PENDING';
 }
 function project(snapshot,eligibleJobs){
  if(!snapshot||!Array.isArray(eligibleJobs))throw new Error('CONFIRMED_STATE_AND_ELIGIBLE_JOBS_REQUIRED');
  const unique=new Map();
  for(const j of eligibleJobs){
   const no=key(j?.no);
   if(!no||no==='ID001'||j.deleted||j.archived||j.delivered||j.cancelled||['CANCELLED','DELIVERED','ARCHIVED','DELETED'].includes(key(j.status)))continue;
   if(!unique.has(no))unique.set(no,j);
  }
  const rows=[...unique.values()].sort((a,b)=>key(b.no).localeCompare(key(a.no),'en',{numeric:true}));
  const consumables=rows.filter(j=>materialStatus(snapshot,j.no)==='PENDING');
  const paint=rows.filter(j=>paintStatus(snapshot,j.no)==='PENDING');
  return {rows,consumables,paint,counts:{consumables:consumables.length,paint:paint.length}};
 }
 const colours=Object.freeze({
  SUGGESTED:Object.freeze({background:'#FFF3DA',border:'#E9A32B',text:'#986000'}),
  FINALISED:Object.freeze({background:'#E8F6EC',border:'#29965B',text:'#18733C'}),
  'NIL PURCHASE':Object.freeze({background:'#E8F1FF',border:'#3979D5',text:'#1957AD'})
 });
 return Object.freeze({materialStatus,paintStatus,nilStatus,canMarkNil,project,colours});
});

(function(){
'use strict';
const C=()=>window.ZukaitConsumables;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const role=()=>typeof me==='undefined'?'':(me&&me.role)||'';
function consSyncInfo(){
 const online=typeof navigator==='undefined'||navigator.onLine!==false,c=window.zukaitCloud;
 if(!online)return {text:'OFFLINE',cls:'off'};
 if(c&&c.dirty)return {text:'SYNCING…',cls:'sync'};
 if(c&&c.ready&&!c.dirty)return {text:'SERVER SYNCED',cls:'ok'};
 return {text:'SYNCING…',cls:'sync'};
}
function consUpdateSync(){
 const el=document.getElementById('consSyncPill');if(!el)return;const x=consSyncInfo();el.textContent=x.text;el.className='cons-sync-pill '+x.cls;
}
const modal=(title,body,back)=>{
  if(typeof window.openModal!=='function')return;
  const backAction=back||((title==='Consumables')?'':(title==='🎨 Painting Consumables'?'openConsumablesModule()':'openPaintingConsumables()'));
  const listType=title==='Suggested / Issued Materials'?'issued':title==='Actual Materials'?'actual':'';
  const listButton=listType?'<button type="button" onclick="openConsumablesSavedList(\''+listType+'\')" style="margin-left:auto;height:26px;min-height:26px;width:auto;flex:0 0 auto;border:1px solid #93c5fd;border-radius:8px;background:#dbeafe;color:#1d4ed8;font-size:9px;font-weight:900;padding:4px 10px">LIST</button>':'';
  const actualPage=title==='Actual Materials'||title==='Confirm Actual Materials';
   const x=consSyncInfo(),nav='<div class="cons-top-nav" style="display:flex;gap:5px;align-items:center;margin:0 0 6px">'+(backAction?'<button type="button" onclick="'+backAction+'" style="height:26px;min-height:26px;width:auto;flex:0 0 auto;border:1px solid #93c5fd;border-radius:8px;background:#dbeafe;color:#1d4ed8;font-size:9px;line-height:1;font-weight:900;padding:4px 8px">← BACK</button>':'')+'<button type="button" onclick="closeModal()" style="height:26px;min-height:26px;width:auto;flex:0 0 auto;border:1px solid #fca5a5;border-radius:8px;background:#fee2e2;color:#b91c1c;font-size:9px;line-height:1;font-weight:900;padding:4px 8px">✕ CLOSE</button>'+listButton+'</div>',clean=String(body||'').replace(/<button[^>]*>\s*←?\s*BACK(?:\s*\/\s*CLOSE)?[^<]*<\/button>/gi,'').replace(/<button[^>]*>\s*✕?\s*CLOSE[^<]*<\/button>/gi,''),r=openModal('<div class="cons-page'+(actualPage?' cons-actual-page':'')+'">'+nav+'<div class="section-title"><h2>'+title+'</h2>'+(actualPage?'<span class="cons-actual-role">'+esc(role())+'</span>':'')+'<span id="consSyncPill" class="cons-sync-pill '+x.cls+'">'+x.text+'</span></div>'+clean+'</div>');
  setTimeout(consUpdateSync,0);return r;
};
if(window.addEventListener){window.addEventListener('zukait-live-status',consUpdateSync);window.addEventListener('online',consUpdateSync);window.addEventListener('offline',consUpdateSync)}
function consCompactListRow(no,primary,details,tail,onclick){return '<button type="button" class="zukait-compact-list-row" onclick="'+onclick+'"><span class="zukait-compact-list-no">'+no+'</span><span class="zukait-compact-list-main"><b>'+primary+'</b><small>'+details+'</small></span>'+(tail?'<span class="zukait-compact-list-tail">'+tail+'</span>':'')+'<strong class="zukait-compact-list-arrow">›</strong></button>'}
function deptCard(title,icon,enabled,fn){
 const key=({'Painting Consumables':'painting','PAINT':'paint','Denting Consumables':'denting','Mechanical Consumables':'mechanical','Stock':'stock'})[title];
 return '<button class="cons-dept '+(enabled?'':'disabled')+'" '+(enabled?'onclick="'+fn+'"':'disabled')+'>'+consMenuIcon(key)+'<b>'+title+'</b>'+(!enabled?'<small>Coming soon</small>':'')+(enabled?consMenuArrow:'')+'</button>';
}

let pendingMaterialsView='consumables';
const pendingNilStorageKey=(owner,kind,no,operation)=>'zukait.pendingMaterialNil.v1:'+JSON.stringify([owner,kind,String(no).trim().toUpperCase(),operation]);
let pendingNilBusy=false;
async function refreshPendingMaterialsConfirmed(){
 try{await window.zukaitCloud.readLatest();pendingMaterialsRefresh()}catch(e){console.warn('Pending materials read unavailable',e)}
}
window.pendingMaterialsNil=async function(no,kind,operation){
 if(!['Manager','Supervisor'].includes(role())||pendingNilBusy||!['paint','consumables'].includes(kind)||!['MARK','REVERSE'].includes(operation))return;
 const owner=consPurchaseStaffId();if(!owner)return alert('Staff identity unavailable. Reopen the app.');
 const k=pendingNilStorageKey(owner,kind,no,operation);
 let command;
 try{command=JSON.parse(localStorage.getItem(k)||'null');if(command&&(command.kind!==kind||command.operation!==operation||String(command.jobCard)!==String(no)||typeof command.requestId!=='string'))throw Error('INVALID_PENDING_REQUEST');}catch(e){return alert('Cannot recover pending NIL request. Do not retry until storage is available.');}
 if(!command){
  if(!confirm((operation==='MARK'?'Mark NIL purchase':'Reverse NIL purchase')+' for JC '+no+'?'))return;
  if(!globalThis.crypto?.randomUUID)return alert('Secure request ID unavailable. Reopen the app.');
  command={jobCard:no,kind,operation,requestId:crypto.randomUUID()};
  try{localStorage.setItem(k,JSON.stringify(command));}catch(e){return alert('Cannot safely store request. No NIL change sent.');}
 }
 pendingNilBusy=true;
 try{
  const result=await window.zukaitCloud.materialNilCommand(command);
  if(!result?.ok){
   if(result?._status>=400&&result._status<500&&result._status!==429&&result.code!=='material_nil_retry_required')localStorage.removeItem(k);
   throw Error(result?.code||'material_nil_unconfirmed');
  }
  const latest=await window.zukaitCloud.readLatest();
  const receipt=latest?.data?.pendingMaterialNilAudit?.find(x=>x.requestId===command.requestId&&x.by===owner&&x.kind===kind&&x.operation===operation&&String(x.jobCard).trim().toUpperCase()===String(no).trim().toUpperCase());
  if(!receipt)throw Error('material_nil_refresh_unconfirmed');
  localStorage.removeItem(k);
  pendingMaterialsRefresh();
 }catch(e){alert('NIL request not confirmed: '+(e?.message||'Connection unavailable')+'. Refresh before retrying.')}
 finally{pendingNilBusy=false;renderPendingMaterials()}
};

function pendingMaterialsProjection(){
 const snapshot=window.zukaitCloud?.confirmedState;
 if(!snapshot||!Array.isArray(snapshot.jobs)||!window.ZukaitPendingMaterials)return null;
 return window.ZukaitPendingMaterials.project(snapshot,snapshot.jobs);
}
let pendingMaterialsFilter='ALL';
const pendingMaterialsStyle='<style>'+
'.cons-department-menu #pendingMaterialsCard{background:linear-gradient(135deg,#eff6ff,#dbeafe)!important;border-top-color:#2563eb!important;color:#1e40af!important}.cons-department-menu #pendingMaterialsCard b,.cons-department-menu #pendingMaterialsCard small{color:#1e40af!important}.cons-department-menu #pendingMaterialsCard .cons-menu-icon{display:inline-grid;place-items:center;background:#dbeafe;color:#2563eb;border-radius:9px;width:32px;height:32px;font-size:19px}.cons-department-menu #pendingMaterialsCard .cons-menu-arrow{color:#2563eb}.pm-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:8px 0}.pm-tabs button{display:flex!important;align-items:center;gap:8px;text-align:left;padding:10px!important;border:2px solid transparent!important;border-radius:12px;color:#1e40af;background:#e8f2ff!important;min-width:0;width:100%}.pm-tabs button.pm-paint{background:#fff0df!important;color:#9a3412}.pm-tabs button[aria-pressed=true]{border-color:currentColor!important}.pm-tabs b{font-size:12px}.pm-tabs strong{margin-left:auto;font-size:20px}.pm-filter{display:flex;align-items:center;gap:8px;margin:8px 0}.pm-filter select{width:auto;max-width:100%;min-width:120px}.pm-table{display:grid;gap:4px;min-width:0}.pm-row{display:grid;grid-template-columns:65px minmax(0,1fr) 115px 125px 160px;gap:8px;align-items:center;padding:5px 8px;border-left:4px solid var(--pm-border,#94a3b8);border-radius:5px;background:var(--pm-bg,#f1f5f9);color:#172033;min-height:36px;box-sizing:border-box;font-size:12px}.pm-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pm-row .pm-status{font-weight:800;color:var(--pm-text,#475569)}.pm-row .pm-actions{display:flex;align-items:center;gap:4px;white-space:nowrap}.pm-actions button{width:auto!important;min-width:0!important;min-height:30px!important;height:30px!important;padding:3px 7px!important;margin:0!important;font-size:10px!important;white-space:nowrap}.pm-head{font-weight:800;background:#f1f5f9}.pm-mobile-reg{display:none}.pm-short{display:none}.pm-pending{--pm-bg:#fff3df;--pm-border:#f59e0b;--pm-text:#92400e}.pm-assigned{--pm-bg:#f3e8ff;--pm-border:#9333ea;--pm-text:#6b21a8}.pm-done{--pm-bg:#e8f6ec;--pm-border:#16a34a;--pm-text:#166534}.pm-nil{--pm-bg:#e8f1ff;--pm-border:#2563eb;--pm-text:#1e40af}@media(max-width:600px){.pm-row{grid-template-columns:40px minmax(0,1fr) 67px 70px;gap:4px;padding:4px;font-size:10px;min-height:44px}.pm-row .pm-reg{display:none}.pm-mobile-reg{display:block;font-size:9px;color:#475569}.pm-row .pm-vehicle{white-space:normal;line-height:1.2}.pm-row .pm-vehicle b{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.pm-row .pm-status{white-space:normal;line-height:1.15}.pm-actions button{padding:3px 5px!important;min-height:32px!important;height:32px!important}.pm-long{display:none}.pm-short{display:inline}.pm-tabs b{font-size:10px}.pm-tabs button{padding:8px!important}.pm-tabs strong{font-size:17px}}'+
'</style>';
function pendingMaterialsCard(){
 const p=pendingMaterialsProjection();
 return '<button id="pendingMaterialsCard" type="button" class="cons-dept" onclick="openPendingMaterials()">'+consMenuIcon('pending')+'<b>Pending Consumables</b><small>Consumables: '+(p?p.counts.consumables:'—')+' · Paint: '+(p?p.counts.paint:'—')+'</small>'+consMenuArrow+'</button>';
}
window.openPendingMaterials=function(view){
 if(!['Manager','Supervisor'].includes(role()))return;
 pendingMaterialsView=view==='paint'?'paint':'consumables';pendingMaterialsFilter='ALL';
 modal('Pending Consumables',pendingMaterialsStyle+'<div id="pendingMaterialsRows"></div>','openConsumablesModule()');
 renderPendingMaterials();
 void refreshPendingMaterialsConfirmed();
};
window.pendingMaterialsSwitch=function(kind){
 if(!['consumables','paint'].includes(kind))return;
 pendingMaterialsView=kind;pendingMaterialsFilter='ALL';renderPendingMaterials();
};
window.pendingMaterialsSetFilter=function(value){
 if(!['ALL','PENDING','ASSIGNED','DONE','NIL'].includes(value))return;
 pendingMaterialsFilter=value;renderPendingMaterials();
};
function renderPendingMaterials(){
 const out=document.getElementById('pendingMaterialsRows');if(!out)return;
 const p=pendingMaterialsProjection();
 if(!p){out.innerHTML='<div class="notice">Confirmed server records unavailable. Counts cannot be verified.</div>';return}
 const snapshot=window.zukaitCloud.confirmedState,api=window.ZukaitPendingMaterials,paint=pendingMaterialsView==='paint';
 const labels={ALL:'All statuses',PENDING:'Pending',ASSIGNED:paint?'PO Issued':'Assigned',DONE:paint?'Paint Received':'Finalised',NIL:'NIL'};
 const classify=j=>{const raw=paint?api.paintStatus(snapshot,j.no):api.materialStatus(snapshot,j.no);return raw==='NIL PURCHASE'?'NIL':raw==='FINALISED'||raw==='RECEIVED'?'DONE':raw==='SUGGESTED'||raw==='ASSIGNED'?'ASSIGNED':'PENDING'};
 const rows=p.rows.map(j=>({j,status:classify(j)})).filter(x=>pendingMaterialsFilter==='ALL'||x.status===pendingMaterialsFilter);
 const tabs='<div class="pm-tabs"><button type="button" aria-pressed="'+(!paint)+'" onclick="pendingMaterialsSwitch(\'consumables\')"><span aria-hidden="true">📦</span><b>CONSUMABLES</b><strong>'+p.counts.consumables+'</strong></button><button type="button" class="pm-paint" aria-pressed="'+paint+'" onclick="pendingMaterialsSwitch(\'paint\')"><span aria-hidden="true">🎨</span><b>PAINT</b><strong>'+p.counts.paint+'</strong></button></div>';
 const filter='<label class="pm-filter">Status <select aria-label="Material status filter" onchange="pendingMaterialsSetFilter(this.value)">'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'"'+(pendingMaterialsFilter===k?' selected':'')+'>'+v+'</option>').join('')+'</select></label>';
 const header='<div class="pm-row pm-head"><span>JC No.</span><span>Vehicle<span class="pm-mobile-reg"> / Reg.</span></span><span class="pm-reg">Reg. No.</span><span>Status</span><span>Action</span></div>';
 const btn=(j,label,short,handler,extra='')=>'<button type="button" data-jc="'+esc(j.no)+'" '+extra+' onclick="'+handler+'" aria-label="'+label+'"><span class="pm-long">'+label+'</span><span class="pm-short">'+short+'</span></button>';
 out.innerHTML=tabs+filter+'<div class="pm-table">'+header+(rows.length?rows.map(({j,status})=>{
 const vehicle=j.vehicle||[j.make,j.model,j.year].filter(Boolean).join(' ')||'Vehicle',reg=j.reg||j.registration||j.registrationNo||'—';
 let actions='';
 if(status==='PENDING'){
  actions=btn(j,paint?'ISSUE PO':'ASSIGN','+', 'pendingMaterialsAssign(this.dataset.jc)');
  if(api.canMarkNil(snapshot,j.no,pendingMaterialsView))actions+=btn(j,'MARK NIL','NIL',"pendingMaterialsNil(this.dataset.jc,this.dataset.kind,'MARK')",'data-kind="'+pendingMaterialsView+'"');
 }else if(status==='ASSIGNED'||status==='DONE'||(status==='NIL'&&paint&&!api.nilStatus(snapshot,j.no,pendingMaterialsView))){
  actions=btn(j,'VIEW','↗','pendingMaterialsOpenRecord(this.dataset.jc)');
 }
 if(status==='NIL'&&api.nilStatus(snapshot,j.no,pendingMaterialsView)){
  actions+=btn(j,'REVERSE NIL','↶',"pendingMaterialsNil(this.dataset.jc,this.dataset.kind,'REVERSE')",'data-kind="'+pendingMaterialsView+'"');
 }
 return '<div class="pm-row pm-'+status.toLowerCase()+'"><span><b>'+esc(j.no)+'</b></span><span class="pm-vehicle"><b title="'+esc(vehicle)+'">'+esc(vehicle)+'</b><small class="pm-mobile-reg">'+esc(reg)+'</small></span><span class="pm-reg">'+esc(reg)+'</span><span class="pm-status">'+labels[status].toUpperCase()+'</span><span class="pm-actions">'+actions+'</span></div>';
 }).join(''):'<div class="notice">No matching entries.</div>')+'</div>';
}
window.pendingMaterialsOpenRecord=function(no){
 if(!['Manager','Supervisor'].includes(role()))return;
 const snapshot=window.zukaitCloud?.confirmedState,api=window.ZukaitPendingMaterials,p=pendingMaterialsProjection();
 if(!p||!p.rows.some(j=>String(j.no)===String(no)))return;
 if(pendingMaterialsView==='paint'){
  const orders=(snapshot.paintPurchasing?.orders||[]).filter(o=>o&&!o.voided&&String(o.jobCard).trim().toUpperCase()===String(no).trim().toUpperCase());
  if(!orders.length)return;
  window.openPaintSearch();const q=document.getElementById('psQ');if(q){q.value=no;window.paintRunSearch()}
 }else{
  const status=api.materialStatus(snapshot,no);
  if(status==='FINALISED'||status==='SUGGESTED')window.openConsumablesSavedList(status==='FINALISED'?'actual':'issued',no);
 }
};
window.pendingMaterialsAssign=function(no){
 if(!['Manager','Supervisor'].includes(role()))return;
 const p=pendingMaterialsProjection();if(!p||!p[pendingMaterialsView].some(j=>String(j.no)===String(no)))return alert('Refresh confirmed records and select a pending Job Card.');
 if(pendingMaterialsView==='paint'){window.openPaintPO();const e=document.getElementById('ppJc');if(e){e.value=no;window.paintLoadPOJob()}}
 else{window.openConsumablesEntry('issued');window.consSelectJC(no)}
};
function pendingMaterialsRefresh(){
 if(!['Manager','Supervisor'].includes(role()))return;
 const card=document.getElementById('pendingMaterialsCard');if(card)card.outerHTML=pendingMaterialsCard();
 renderPendingMaterials();
 if(document.getElementById('consSavedRows'))window.consRenderSavedList();
}
if(window.addEventListener)window.addEventListener('zukait-live-status',pendingMaterialsRefresh);

window.openConsumablesModule=function(){
 const r=role();if(r!=='Supervisor'&&r!=='Manager')return;
 modal('Consumables',consDepartmentMenuStyle+pendingMaterialsStyle+'<div class="cons-depts cons-department-menu">'+deptCard('Painting Consumables','🎨',true,'openPaintingConsumables()')+deptCard('PAINT','🖌️',true,"typeof openPaintModule==='function'?openPaintModule():(typeof openPaintPurchaseOrder==='function'?openPaintPurchaseOrder():openPaintingConsumables())")+deptCard('Denting Consumables','🛠️',false,"openConsumablesPlaceholder('Denting')")+deptCard('Mechanical Consumables','⚙️',true,'openMechanicalConsumables()')+deptCard('Stock','📦',true,'openStockManagement()')+pendingMaterialsCard()+'</div>');
};

/* Staged Purchase Entry: local draft only. Do not enable stock or price writes
   until a single authenticated invoice transaction and read endpoint exist. */
let consPurchaseDraft=null,consPurchaseBusy=false,consPurchasePending=null,consPurchaseHistorySeq=0;
let consPurchaseHistoryRows=[],consPurchaseEditing=null;const consPurchaseCorrectionPending=new Map();
let consPurchaseOwner='',consPurchaseRecoveryBlocked=false;
// Purchase entry can be used by two roles. Never restore a previous role's draft.
const consPurchaseStaffId=()=>String(typeof me!=='undefined'?me?.id||'':'');
const consPurchaseActor=()=>{const id=consPurchaseStaffId(),r=role();return id&&['Manager','Supervisor'].includes(r)?JSON.stringify([id,r]):''};
// Correction/price/reconciliation journals have always been Manager-only.
const consPurchaseOwnerId=()=>role()==='Manager'?consPurchaseStaffId():'';
const consPurchaseStorageKey=id=>'zukait-purchase-pending-v1:'+id;
function consPurchaseOtherReceipt(owner){
 const id=consPurchaseStaffId();if(!id||owner!==consPurchaseActor())throw Error('Staff session changed');
 // An old ID-only receipt did not record its originating role: do not silently
 // claim it for either role or discard it. Block new writes until reviewed.
 if(window.localStorage.getItem(consPurchaseStorageKey(id))!==null)return true;
 const other=JSON.stringify([id,role()==='Manager'?'Supervisor':'Manager']);
 return window.localStorage.getItem(consPurchaseStorageKey(other))!==null;
}
function consPurchaseRestore(forWrite=true){
 const owner=consPurchaseActor();if(!owner)return false;
 if(owner!==consPurchaseOwner){
  consPurchaseRecoveryBlocked=false;
  consPurchaseOwner=owner;consPurchaseDraft=null;consPurchasePending=null;consPurchaseEditing=null;consPurchaseHistoryRows=[];consPurchaseCorrectionPending.clear();consPurchaseHistorySeq++;
  try{const saved=JSON.parse(window.localStorage?.getItem(consPurchaseStorageKey(owner))||'null');
   if(saved){if(saved.owner!==owner||!saved.pending?.id||!saved.pending?.fingerprint||!saved.draft)throw Error('Invalid saved invoice receipt');consPurchaseDraft=saved.draft;consPurchasePending=saved.pending;}
  }catch(_){consPurchaseRecoveryBlocked=true;}
 }
 if(forWrite){
  if(consPurchaseRecoveryBlocked){alert('Saved invoice receipt requires review. New purchase invoices are blocked on this device until recovery is possible.');return false;}
  try{if(consPurchaseOtherReceipt(owner)){alert('An unconfirmed invoice belongs to another role or an older app version. Restore the original role or ask Manager to reconcile the saved receipt. New purchase invoices are blocked; history is still available.');return false;}}
  catch(_){alert('Invoice receipt storage is unavailable. New purchase invoices are blocked.');return false;}
 }
 return true;
}
function consPurchasePersist(){
 if(!consPurchaseOwner||consPurchaseOwner!==consPurchaseActor())throw Error('Staff session changed.');
 if(!consPurchasePending||!consPurchaseDraft)return;
 // Fail closed if storage is unavailable; do not send a transaction whose retry ID would be lost.
 if(consPurchaseOtherReceipt(consPurchaseOwner))throw Error('Another role has an unconfirmed invoice');
 window.localStorage.setItem(consPurchaseStorageKey(consPurchaseOwner),JSON.stringify({owner:consPurchaseOwner,pending:consPurchasePending,draft:consPurchaseDraft}));
}
function consPurchaseLockForm(locked){
 for(const id of ['cpInvoice','cpSupplier','cpDate','cpSearch','cpQty','cpMethod','cpUnit','cpAmount']){
  const input=document.getElementById(id);if(input)input.disabled=locked;
 }
 const root=document.getElementById('cpLines');
 if(root?.querySelectorAll)for(const button of root.querySelectorAll('button'))button.disabled=locked;
}
function consPurchaseClearPending(owner){
 try{window.localStorage?.removeItem(consPurchaseStorageKey(owner));}catch(_){}
 if(consPurchaseOwner===owner)consPurchasePending=null;
}
const consPurchaseApi=body=>window.zukaitCloud?.stockRequest?.(body)||Promise.reject(Error('Stock server unavailable'));
const consPurchaseAllowed=()=>['Manager','Supervisor'].includes(role());
function consPurchasePairs(){
 const c=C().ensureState(state),seen=new Set(),rows=[];
 for(const p of c.prices||[]){
  if(!p||p.voided)continue;
  const m=c.materials.find(x=>x.id===p.materialId&&x.active!==false),b=c.brands.find(x=>x.id===p.brandId&&x.active!==false);
  if(!m||!b)continue;
  const key=JSON.stringify([m.id,b.id]);if(seen.has(key))continue;seen.add(key);
  rows.push({materialId:m.id,brandId:b.id,material:m.name,brand:b.name,unit:m.unit,department:m.department||'Painting'});
 }
 return rows.sort((a,b)=>a.material.localeCompare(b.material)||a.brand.localeCompare(b.brand));
}
const consPurchaseToday=()=>new Date(Date.now()+4*3600000).toISOString().slice(0,10);
const consPurchaseStyle=window.ZukaitStockCore.purchaseStyle;
window.consOpenPurchaseEntry=function(reset=false){
 if(!consPurchaseAllowed()||!consPurchaseRestore())return;
 if(consPurchaseBusy)return;
 if(!consPurchaseDraft||reset&&!consPurchasePending)consPurchaseDraft={invoiceNumber:'',supplier:'',invoiceDate:consPurchaseToday(),lines:[],selected:null,method:'unit'};
 const d=consPurchaseDraft;
 modal('Purchase Entry',consPurchaseStyle+window.ZukaitStockCore.purchaseEntryMarkup(d,consPurchaseToday()),'openStockManagement()');
 consPurchaseRenderLines();consPurchaseLockForm(Boolean(consPurchasePending));
 const button=document.getElementById('cpFinish'),status=document.getElementById('cpSaveStatus');
 consPurchaseApi({operation:'INVOICE_STATUS'}).then(r=>{
   if(document.getElementById('cpFinish')!==button)return;
   button.disabled=!(r?.ok&&r.ready===true);status.textContent=button.disabled?'Purchase invoice posting is not enabled.':consPurchasePending?'Previous save is unconfirmed. Retry this exact invoice; no new stock will be added if it was already saved.':'Save posts all invoice lines and stock movements together. Historical costing prices are not changed.';
 }).catch(()=>{if(document.getElementById('cpFinish')===button)status.textContent='Server unavailable. Draft retained.'});
};
window.consPurchaseHeader=function(){
 if(!consPurchaseDraft||consPurchasePending||consPurchaseBusy)return;for(const [field,id] of [['invoiceNumber','cpInvoice'],['supplier','cpSupplier'],['invoiceDate','cpDate']]){const e=document.getElementById(id);if(e)consPurchaseDraft[field]=e.value}
};
window.consPurchaseSearch=function(){
 if(!consPurchaseAllowed()||!consPurchaseDraft)return;
 if(consPurchaseBusy||consPurchasePending)return;
 consPurchaseDraft.selected=null;
 const editor=document.getElementById('cpLineEditor'),selected=document.getElementById('cpSelected');
 if(editor)editor.hidden=true;if(selected)selected.innerHTML='';
 const q=String(document.getElementById('cpSearch')?.value||'').trim().toLowerCase().split(/\s+/).filter(Boolean),out=document.getElementById('cpResults');
 if(!out)return;
 const pairs=q.length?consPurchasePairs().filter(x=>q.every(t=>(x.material+' '+x.brand+' '+x.unit).toLowerCase().includes(t))).slice(0,30):[];
 out.innerHTML=pairs.map(x=>'<button type="button" data-mid="'+esc(x.materialId)+'" data-bid="'+esc(x.brandId)+'" onclick="consPurchaseSelect(this.dataset.mid,this.dataset.bid)"><b>'+esc(x.material)+' · '+esc(x.brand)+'</b><small>'+esc(x.unit)+'</small></button>').join('')||(q.length?'<div class="cp-info">No matching material and brand.</div>':'');
};
window.consPurchaseSelect=function(mid,bid){
 if(!consPurchaseAllowed()||!consPurchaseDraft||consPurchaseBusy||consPurchasePending)return;
 const row=consPurchasePairs().find(x=>x.materialId===mid&&x.brandId===bid);if(!row)return;
 consPurchaseDraft.selected=row;consPurchaseDraft.method='unit';
 document.getElementById('cpResults').innerHTML='';document.getElementById('cpSearch').value=row.material+' · '+row.brand;
 document.getElementById('cpSelected').innerHTML='<b>'+esc(row.material)+' · '+esc(row.brand)+'</b><div class="cp-info">Unit: '+esc(row.unit)+'</div>';
 document.getElementById('cpLineEditor').hidden=false;document.getElementById('cpQty').value='';document.getElementById('cpQty').step=row.unit==='Piece'?'1':'0.0001';document.getElementById('cpUnit').value='';document.getElementById('cpAmount').value='';document.getElementById('cpMethod').value='unit';document.getElementById('cpUnit').readOnly=false;document.getElementById('cpAmount').readOnly=true;document.getElementById('cpError').textContent='';
};
function consPurchaseReadLine(){
 const d=consPurchaseDraft;if(!d?.selected)throw Error('Select material and brand.');
 const method=document.getElementById('cpMethod').value;
 return window.ZukaitStockCore.purchaseLine({...d.selected,quantity:document.getElementById('cpQty').value,priceMethod:method,price:document.getElementById(method==='unit'?'cpUnit':'cpAmount').value});
}
window.consPurchaseCalculate=function(){
 const unit=document.getElementById('cpUnit'),total=document.getElementById('cpAmount'),method=document.getElementById('cpMethod')?.value;
 try{const l=consPurchaseReadLine();if(method==='unit')total.value=l.totalAmount.toFixed(3);else unit.value=l.unitPrice.toFixed(3)}
 catch(_){if(method==='unit'&&total)total.value='';else if(unit)unit.value=''}
};
window.consPurchaseChangeMethod=function(){
 const unit=document.getElementById('cpUnit'),total=document.getElementById('cpAmount'),select=document.getElementById('cpMethod'),method=select.value;
 const old=consPurchaseDraft?.method||'unit';
 // Never silently round an already-entered amount merely by switching input modes.
 if(old!==method&&consPurchaseDraft?.selected&&unit.value&&total.value){
  try{
   const row=consPurchaseDraft.selected,quantity=document.getElementById('cpQty').value;
   const before=window.ZukaitStockCore.purchaseLine({...row,quantity,priceMethod:old,price:old==='unit'?unit.value:total.value});
   const after=window.ZukaitStockCore.purchaseLine({...row,quantity,priceMethod:method,price:method==='unit'?unit.value:total.value});
   if(before.totalMills!==after.totalMills&&!confirm('Changing price method changes the total from OMR '+before.totalAmount.toFixed(3)+' to '+after.totalAmount.toFixed(3)+'. Continue?')){select.value=old;return;}
  }catch(_){}
 }
 if(consPurchaseDraft)consPurchaseDraft.method=method;
 unit.readOnly=method!=='unit';total.readOnly=method!=='total';consPurchaseCalculate();
};
window.consPurchaseAddLine=function(){
 if(!consPurchaseAllowed()||!consPurchaseDraft||consPurchaseBusy||consPurchasePending)return;
 try{
  const d=consPurchaseDraft,l=consPurchaseReadLine();
  if(d.lines.length>=50)throw Error('Maximum 50 items per invoice.');
  if(d.lines.some(x=>x.materialId===l.materialId&&x.brandId===l.brandId))throw Error('Material and brand already added. Remove the previous line before changing quantity.');
  d.lines.push({...l,material:d.selected.material,brand:d.selected.brand});d.selected=null;
  document.getElementById('cpSearch').value='';document.getElementById('cpSelected').innerHTML='';document.getElementById('cpLineEditor').hidden=true;consPurchaseRenderLines();
 }catch(e){const out=document.getElementById('cpError');if(out)out.textContent=String(e.message||e)}
};
window.consPurchaseRemoveLine=function(i){if(!consPurchaseAllowed()||!consPurchaseDraft||consPurchaseBusy||consPurchasePending||!Number.isInteger(i)||i<0||i>=consPurchaseDraft.lines.length)return;consPurchaseDraft.lines.splice(i,1);consPurchaseRenderLines()};
function consPurchaseRenderLines(){
 const out=document.getElementById('cpLines'),total=document.getElementById('cpTotal'),lines=consPurchaseDraft?.lines||[];
 if(!out||!total)return;
 out.innerHTML=lines.length?'<div class="cp-line"><b>Material / Brand</b><b>Qty</b><b>Rate</b><b>OMR</b><span></span></div>'+lines.map((l,i)=>'<div class="cp-line"><b>'+esc(l.material)+' · '+esc(l.brand)+'</b><span>'+esc(l.quantity)+'</span><span>'+l.unitPrice.toFixed(3)+'</span><b>'+l.totalAmount.toFixed(3)+'</b><button type="button" class="cp-action" onclick="consPurchaseRemoveLine('+i+')" aria-label="Remove item">×</button></div>').join(''):'<p class="cp-info">No items added.</p>';
 total.textContent='Total Invoice Amount: OMR '+(lines.reduce((n,l)=>n+l.totalMills,0)/1000).toFixed(3);
}
window.consPurchaseSave=async function(){
 if(!consPurchaseAllowed()||!consPurchaseDraft||consPurchaseBusy)return;
 const button=document.getElementById('cpFinish'),status=document.getElementById('cpSaveStatus');
 if(!button||button.disabled)return;
 if(!consPurchaseRestore())return;
 const owner=consPurchaseOwner;
 if(!consPurchaseDraft||owner!==consPurchaseActor())return;
 if(!consPurchasePending)consPurchaseHeader();
 try{
  if(consPurchaseDraft.selected)throw Error('Add or remove the selected item before saving.');
  const draft=window.ZukaitStockCore.purchaseInvoiceDraft(consPurchaseDraft,{id:me.id,role:role()},consPurchaseToday());
  const data={supplier:draft.supplier,invoiceNumber:draft.invoiceNumber,invoiceDate:draft.invoiceDate,
   lines:draft.lines.map(({materialId,brandId,unit,quantity,priceMethod,price})=>({materialId,brandId,unit,quantity,priceMethod,price}))};
  const fingerprint=JSON.stringify(data);
  if(consPurchasePending&&consPurchasePending.fingerprint!==fingerprint)throw Error('A previous save is not confirmed. Restore the original draft and retry before changing it.');
  const wasPending=Boolean(consPurchasePending);
  if(!consPurchasePending){
   if(!confirm('Save invoice '+draft.invoiceNumber+' for OMR '+draft.totalAmount.toFixed(3)+' and add all '+draft.lines.length+' stock items?'))return;
   consPurchasePending={fingerprint,id:window.crypto?.randomUUID?.()||('invoice-'+Date.now()+'-'+Math.random().toString(36).slice(2))};
  }
  try{consPurchasePersist()}catch(e){if(!wasPending)consPurchasePending=null;throw Error('Cannot preserve retry receipt on this device. Invoice was not submitted.');}
  consPurchaseBusy=true;consPurchaseLockForm(true);button.disabled=true;status.textContent='Saving invoice…';
  const r=await consPurchaseApi({operation:'INVOICE_SAVE',requestId:consPurchasePending.id,data});
  if(!r?.ok||!r.invoice?.id){
   // An explicit validation rejection is safe to correct; uncertain network/server failures retain the same receipt ID.
   const code=String(r?.code||'invoice_save_unconfirmed');
   if(!wasPending&&['invalid_invoice','invoice_reference_required','invalid_invoice_date','invalid_invoice_lines','invalid_invoice_line','duplicate_material_brand','invalid_stock_identity','stock_pair_not_linked','stock_unit_conflict','piece_whole_required','invalid_line_total','invalid_invoice_total','duplicate_invoice','stock_forbidden','stock_write_not_enabled','stock_invoice_not_enabled'].includes(code))consPurchaseClearPending(owner);
   throw Error(code);
  }
  consPurchaseClearPending(owner);
  if(owner!==consPurchaseActor())return;
  consPurchaseDraft=null;consPurchaseBusy=false;
  alert(r.invoice.status==='cancelled'?'Invoice was already saved and subsequently cancelled. No stock was added again.':'Invoice saved. Stock updated. Total OMR '+Number(r.invoice.total_amount).toFixed(3));
  window.consOpenPurchaseInvoices();
 }catch(error){
  if(document.getElementById('cpFinish')===button){status.textContent=String(error?.message||error)+'. Draft retained.';button.disabled=false;consPurchaseLockForm(Boolean(consPurchasePending));}
 }finally{consPurchaseBusy=false}
};
window.consOpenPurchaseInvoices=function(){
 if(!consPurchaseAllowed()||!consPurchaseRestore(false)||consPurchaseBusy)return;consPurchaseHeader();
 modal('Purchase Invoice List',consPurchaseStyle+window.ZukaitStockCore.purchaseHistoryMarkup(),'consOpenPurchaseEntry()');
 window.consPurchaseLoadHistory(0);
};
window.consPurchaseLoadHistory=async function(page=0){
 if(!consPurchaseAllowed()||!Number.isInteger(page)||page<0||page>100)return;
 const out=document.getElementById('cpHistory');if(!out)return;
 const seq=++consPurchaseHistorySeq;
 const val=id=>String(document.getElementById(id)?.value||'');
 const data={query:val('cpHistoryQuery'),from:val('cpHistoryFrom'),to:val('cpHistoryTo')};
 out.textContent='Loading server invoice history…';
 try{
  const r=await consPurchaseApi({operation:'INVOICE_LIST',page,data});
  if(seq!==consPurchaseHistorySeq||document.getElementById('cpHistory')!==out)return;
  if(!r?.ok||!Array.isArray(r.invoices))throw Error(r?.code||'Invoice history unavailable');
  consPurchaseHistoryRows=r.invoices;
  out.innerHTML=r.invoices.length?r.invoices.map((i,index)=>'<details class="cp-panel"><summary><b>'+esc(i.invoice_number)+' · '+esc(i.supplier)+'</b><div>'+esc(i.invoice_date)+' · '+(i.status==='cancelled'?'CANCELLED · Original OMR ':'OMR ')+Number(i.total_amount).toFixed(3)+'</div></summary><div class="cp-lines">'+(i.lines||[]).map(l=>'<div class="cp-line"><b>'+esc(l.materialName)+' · '+esc(l.brandName)+'</b><span>'+esc(l.quantity)+' '+esc(l.unit)+'</span><span>'+Number(l.unitPrice).toFixed(3)+'</span><b>'+Number(l.totalAmount).toFixed(3)+'</b></div>').join('')+'</div>'+ (role()==='Manager'?'<div class="cp-two">'+(i.status!=='cancelled'?'<button type="button" class="cp-action" onclick="consPurchaseEdit('+index+',\'header\')">Edit Invoice Details</button><button type="button" class="cp-action" onclick="consPurchaseEdit('+index+',\'lines\')">Correct Quantity / Price</button><button type="button" class="cp-action" onclick="consPurchaseEdit('+index+',\'cancel\')">Cancel Invoice</button>':'')+(consPriceHasPending(i.id)?'<button type="button" class="cp-action" onclick="consPurchasePriceReview('+index+')">Retry Original Price Application</button>':i.status!=='cancelled'?'<button type="button" class="cp-action" onclick="consPurchasePriceReview('+index+')">Review Brands &amp; Price</button>':'')+(consCorrectionHasPending(i.id)?'<button type="button" class="cp-action" onclick="consPurchaseRetryCorrection('+index+')">Retry Original Invoice Correction</button>':'')+(consReconcileHasPending(i.id)?'<button type="button" class="cp-action" onclick="consPurchaseRetryReconciliation('+index+')">Retry Price Reconciliation</button>':'')+'<button type="button" class="cp-action" onclick="consPurchaseAudit('+index+')">Audit History</button></div>':'')+'</details>').join(''):'No invoices found.';
  out.innerHTML+='<div class="cp-head">'+(page>0?'<button class="cp-action" onclick="consPurchaseLoadHistory('+(page-1)+')">Previous</button>':'')+(r.hasMore?'<button class="cp-action" onclick="consPurchaseLoadHistory('+(page+1)+')">Next</button>':'')+'</div>';
 }catch(e){if(seq===consPurchaseHistorySeq&&document.getElementById('cpHistory')===out)out.textContent=String(e?.message||e);}
};
window.consPurchaseEdit=function(index,mode){
 if(role()!=='Manager'||consPurchaseBusy||!['header','lines','cancel'].includes(mode))return;
 const invoice=consPurchaseHistoryRows[index];if(!invoice?.id||!Number.isInteger(invoice.revision))return alert('Reload invoice history first.');
 consPurchaseEditing={invoice,mode,owner:consPurchaseOwnerId()};
 if(consCorrectionHasPending(invoice.id))return window.consPurchaseRetryCorrection(index);
 if(consReconcileHasPending(invoice.id))return window.consPurchaseRetryReconciliation(index);
 if(invoice.status==='cancelled')return alert('Invoice already cancelled.');
 const fields=mode==='cancel'?'<div class="cp-info">Cancellation reverses all invoice quantities and values only if no affected stock has subsequently been used or changed. The original invoice and audit trail remain visible.</div>':mode==='header'?
  '<label class="cp-field">Invoice Number<input id="cpEditNumber" maxlength="100" value="'+esc(invoice.invoice_number)+'"></label><label class="cp-field">Supplier<input id="cpEditSupplier" maxlength="160" value="'+esc(invoice.supplier)+'"></label><label class="cp-field">Invoice Date<input id="cpEditDate" type="date" max="'+consPurchaseToday()+'" value="'+esc(invoice.invoice_date)+'"></label>':
  '<div class="cp-info">Only existing lines can be corrected. The server rejects any changed item with a later stock movement. Applied invoice prices require a separate costing review before saving.</div>'+invoice.lines.map((l,i)=>'<div class="cp-panel"><b>'+esc(l.materialName)+' · '+esc(l.brandName)+'</b><label class="cp-field">Quantity ('+esc(l.unit)+')<input id="cpEditQty'+i+'" type="number" min="0" step="'+(l.unit==='Piece'?'1':'0.0001')+'" value="'+esc(l.quantity)+'"></label><label class="cp-field">Price Method<select id="cpEditMethod'+i+'"><option value="unit"'+(l.priceMethod==='unit'?' selected':'')+'>Price per Unit</option><option value="total"'+(l.priceMethod==='total'?' selected':'')+'>Total Amount</option></select></label><label class="cp-field">Amount (OMR)<input id="cpEditPrice'+i+'" type="number" min="0" step="0.001" value="'+esc(l.price)+'"></label></div>').join('');
 modal('Manager Invoice Correction',consPurchaseStyle+'<div class="cp-entry"><b>'+esc(invoice.invoice_number)+' · Revision '+invoice.revision+'</b>'+fields+'<label class="cp-field">Reason (required)<input id="cpEditReason" maxlength="500"></label><button type="button" id="cpEditSave" class="cp-finish" onclick="consPurchaseSaveCorrection()">SAVE CORRECTION</button><div id="cpEditStatus" class="cp-info" role="status"></div></div>','consOpenPurchaseInvoices()');
};
let consPurchaseReconcileSelection=null;
const consCorrectionKey=(owner,id)=>'zukait-invoice-correction-pending-v1:'+owner+':'+id;
function consCorrectionRead(owner,id){
 const p=JSON.parse(window.localStorage.getItem(consCorrectionKey(owner,id))||'null');
 if(p&&(p.owner!==owner||p.data?.invoiceId!==id||!p.id||!['header','lines','cancel'].includes(p.mode)||p.fingerprint!==JSON.stringify(p.data)))throw Error('Saved correction receipt requires review');
 return p;
}
function consCorrectionHasPending(id){try{return !!consCorrectionRead(consPurchaseOwnerId(),id)}catch{return true}}
const consReconcileKey=(owner,id)=>'zukait-invoice-reconcile-pending-v1:'+owner+':'+id;
function consReconcileRead(owner,id){
 return JSON.parse(window.localStorage.getItem(consReconcileKey(owner,id))||'null');
}
function consReconcileHasPending(id){try{return !!consReconcileRead(consPurchaseOwnerId(),id)}catch(_){return false}}
function consReconcileRender(owner,invoice,payload,pending=false){
 if(owner!==consPurchaseOwnerId()||role()!=='Manager')return;
 consPurchaseReconcileSelection={owner,invoice,payload};
 const rows=payload.review.changes.map(c=>'<div class="cp-panel"><b>'+esc((C().ensureState(state).materials.find(m=>m.id===c.materialId)?.name||c.materialId))+' · '+esc((C().ensureState(state).brands.find(b=>b.id===c.brandId)?.name||c.brandId))+'</b><div>OMR '+Number(c.oldRate).toFixed(3)+' → '+(c.restoredRate==null?'No previous price':'OMR '+Number(c.restoredRate).toFixed(3))+'</div><div>'+esc(c.action==='retain'?'Detach invoice source; retain independently corrected price and existing job costs':c.action==='void'?'Reverse invoice-created period':'Restore previous rate')+'</div>'+c.actuals.map(a=>'<div>'+esc(a.jobCard)+': '+(a.quantity===undefined?'':esc(a.quantity)+' units · ')+'OMR '+Number(a.oldCost).toFixed(3)+' → '+Number(a.newCost).toFixed(3)+'</div>').join('')+'</div>').join('');
 modal('Review Invoice Price Reconciliation',consPurchaseStyle+'<div class="cp-entry"><b>'+esc(invoice.invoice_number)+' · '+esc(payload.mode)+'</b><div class="cp-info">The invoice change and price reversal are one transaction. If stock has already been used, the server rejects the entire change. For a corrected invoice, review its new price separately after saving.</div>'+rows+(pending?'<div class="cp-info">Previous save unconfirmed. Retry the identical request.</div>':'')+'<button id="cpReconcileSave" type="button" class="cp-finish" onclick="consPurchaseConfirmReconciliation()">'+(pending?'RETRY RECONCILIATION':'CONFIRM INVOICE &amp; PRICE REVERSAL')+'</button><div id="cpReconcileStatus" class="cp-info" role="status"></div></div>','consOpenPurchaseInvoices()');
}
window.consPurchaseRetryReconciliation=function(index){
 if(role()!=='Manager'||consPurchaseBusy)return;
 const invoice=consPurchaseHistoryRows[index],owner=consPurchaseOwnerId();
 if(!invoice)return;
 try{const pending=consReconcileRead(owner,invoice.id);if(pending)consReconcileRender(owner,invoice,pending,true)}catch(e){alert(String(e?.message||e))}
};
window.consPurchaseConfirmReconciliation=async function(){
 if(role()!=='Manager'||consPurchaseBusy||!consPurchaseReconcileSelection)return;
 const {owner,invoice,payload}=consPurchaseReconcileSelection,button=document.getElementById('cpReconcileSave'),out=document.getElementById('cpReconcileStatus');
 if(owner!==consPurchaseOwnerId()||!button||!out||button.disabled)return;
 const key=consReconcileKey(owner,invoice.id);
 try{
  let pending=consReconcileRead(owner,invoice.id);const wasPending=Boolean(pending);
  if(!pending){if(!confirm('Confirm the invoice change and the displayed costing actions? Independently corrected prices marked Retain will remain unchanged.'))return;pending=payload;window.localStorage.setItem(key,JSON.stringify(pending));}
  if(pending.correction.invoiceId!==invoice.id||JSON.stringify(pending)!==JSON.stringify(payload))throw Error('Unconfirmed reconciliation must be retried unchanged.');
  consPurchaseBusy=true;button.disabled=true;out.textContent='Saving invoice and reconciled prices…';
  const result=await window.zukaitCloud.invoicePriceReconcile('APPLY',pending);
  if(owner!==consPurchaseOwnerId())return;
  if(!result?.ok){
   const code=String(result?.code||'invoice_price_reconciliation_unconfirmed');
   const definitive=['manager_only','invalid_price_reconciliation','invalid_invoice_correction','invoice_not_found','invoice_cancelled','invoice_revision_conflict','invoice_price_application_not_found','invoice_price_changed_since_application','invoice_price_actual_changed_since_application','invoice_price_reconciliation_no_fallback','invoice_reference_only_use_header_correction','invoice_price_already_reconciled','invalid_invoice_date','invalid_invoice_line','invalid_line_total','invalid_invoice_total','invoice_pair_set_change_requires_review','duplicate_material_brand','piece_whole_required','stale_price_reconciliation_review','invoice_price_reconciliation_not_enabled','invoice_stock_used_or_changed','invoice_stock_correction_unsafe','stock_unit_conflict','duplicate_invoice','no_invoice_change','stale_workshop_revision','request_id_conflict'];
   if(!wasPending&&definitive.includes(code)){window.localStorage.removeItem(key);consPurchaseCorrectionPending.delete(invoice.id+'|'+pending.mode);consPurchaseReconcileSelection=null;out.textContent='Rejected: '+code+'. Reopen invoice correction to review again.';return;}
   throw Error(code);
  }
  if(result.invoice?.id!==invoice.id||result.reconciliation?.requestId!==pending.requestId||result.invoice.revision!==pending.correction.expectedRevision+1)throw Error('Reconciliation confirmation mismatch.');
  window.localStorage.removeItem(key);consPurchaseCorrectionPending.delete(invoice.id+'|'+pending.mode);
  consPurchaseEditing=null;consPurchaseReconcileSelection=null;consPurchaseBusy=false;
  alert('Invoice and historical costing reconciled. '+(pending.mode==='cancel'?'Invoice cancelled.':'Review the corrected invoice price separately if needed.'));
  window.consOpenPurchaseInvoices();
 }catch(e){if(document.getElementById('cpReconcileStatus')===out){out.textContent=String(e?.message||e);button.disabled=false}}
 finally{consPurchaseBusy=false}
};
window.consPurchaseRetryCorrection=function(index){
 if(role()!=='Manager'||consPurchaseBusy)return;
 const invoice=consPurchaseHistoryRows[index],owner=consPurchaseOwnerId();if(!invoice||!owner)return;
 try{
  const pending=consCorrectionRead(owner,invoice.id);if(!pending)return;
  consPurchaseEditing={invoice,mode:pending.mode,retry:pending,owner};
  modal('Retry Invoice Correction',consPurchaseStyle+'<div class="cp-entry"><b>'+esc(invoice.invoice_number)+'</b><p>Previous correction is unconfirmed. Retry the exact saved request without editing.</p><button type="button" id="cpEditSave" class="cp-finish" onclick="consPurchaseSaveCorrection()">RETRY ORIGINAL CORRECTION</button><div id="cpEditStatus" class="cp-info" role="status"></div></div>','consOpenPurchaseInvoices()');
 }catch(e){alert(String(e?.message||e))}
};
window.consPurchaseSaveCorrection=async function(){
 if(role()!=='Manager'||consPurchaseBusy||!consPurchaseEditing)return;
 const {invoice,mode,retry,owner:editingOwner}=consPurchaseEditing,owner=consPurchaseOwnerId(),button=document.getElementById('cpEditSave'),out=document.getElementById('cpEditStatus');if(!button||button.disabled)return;
 const val=id=>String(document.getElementById(id)?.value||'').trim(),reason=val('cpEditReason');
 try{
  if(!owner||editingOwner!==owner)throw Error('Staff session changed. Reopen invoice history.');
  const storageKey=consCorrectionKey(owner,invoice.id);let saved=consCorrectionRead(owner,invoice.id);const wasPending=Boolean(saved);
  let data;
  if(retry){if(!saved||saved.id!==retry.id)throw Error('Saved correction changed; reopen invoice history');data=saved.data;}
  else{
  if(saved)throw Error('Retry original correction from invoice history first');
  if(reason.length<5||reason.length>500)throw Error('Enter a correction reason (5–500 characters).');
  data={invoiceId:invoice.id,expectedRevision:invoice.revision,reason};
  if(mode==='header'){
   Object.assign(data,{invoiceNumber:val('cpEditNumber'),supplier:val('cpEditSupplier'),invoiceDate:val('cpEditDate')});
   if(!data.invoiceNumber||!data.supplier||!data.invoiceDate)throw Error('Complete all invoice fields.');
  }else if(mode==='cancel'){
   if(!confirm('Cancel this invoice and reverse its stock entries?'))return;
  }else{
   const lines=invoice.lines.map((l,i)=>window.ZukaitStockCore.purchaseLine({materialId:l.materialId,brandId:l.brandId,unit:l.unit,quantity:val('cpEditQty'+i),priceMethod:val('cpEditMethod'+i),price:val('cpEditPrice'+i)}));
   const total=lines.reduce((n,l)=>n+l.totalMills,0)/1000;
   if(!confirm('Correct invoice to OMR '+total.toFixed(3)+'? The server will verify all affected stock movements.'))return;
   data.lines=lines.map(({materialId,brandId,unit,quantity,priceMethod,price})=>({materialId,brandId,unit,quantity,priceMethod,price}));
  }
    saved={owner,mode,data,fingerprint:JSON.stringify(data),id:window.crypto?.randomUUID?.()||('correction-'+Date.now()+'-'+Math.random().toString(36).slice(2))};
  window.localStorage.setItem(storageKey,JSON.stringify(saved));
  if(consCorrectionRead(owner,invoice.id)?.id!==saved.id)throw Error('Cannot preserve correction receipt');
  }
  const pending=saved,key=invoice.id+'|'+mode;
  consPurchaseBusy=true;button.disabled=true;out.textContent='Saving correction…';
  const r=await consPurchaseApi({operation:mode==='cancel'?'INVOICE_CANCEL':mode==='header'?'INVOICE_CORRECT_HEADER':'INVOICE_CORRECT_LINES',requestId:pending.id,data});
  if(owner!==consPurchaseOwnerId())return;
  if(!r?.ok||!r.invoice?.id){
   const code=String(r?.code||'invoice_correction_unconfirmed');
   if(!wasPending&&code==='invoice_price_reconciliation_required'){
    window.localStorage.removeItem(storageKey);
    // Server explicitly rejected the ordinary correction; there is no unknown write to retry.
    consPurchaseCorrectionPending.delete(key);
    const owner=consPurchaseOwnerId();
    const reviewed=await window.zukaitCloud.invoicePriceReconcile('PREVIEW',{mode,correction:data});
    if(owner!==consPurchaseOwnerId())return;
    if(!reviewed?.ok||!reviewed.required)throw Error(reviewed?.code==='invoice_price_reconciliation_no_fallback'?'A replacement costing price is required. Create an independent earlier effective price in Brands & Price, then retry the invoice correction. No records were changed.':reviewed?.code||'Invoice price review unavailable; reload invoice.');
    const payload={mode,correction:data,requestId:pending.id,applicationRequestId:reviewed.applicationRequestId,review:reviewed.review};
    consReconcileRender(owner,invoice,payload);
    return;
   }
   if(!wasPending&&['manager_only','invalid_invoice_correction','invalid_invoice_date','invoice_not_found','invoice_cancelled','invoice_revision_conflict','no_invoice_change','invoice_line_correction_requires_review','invoice_pair_set_change_requires_review','duplicate_material_brand','invalid_invoice_line','piece_whole_required','invalid_line_total','invalid_invoice_total','stock_unit_conflict','invoice_stock_used_or_changed','invoice_stock_correction_unsafe','invoice_price_reconciliation_required','duplicate_invoice'].includes(code)){window.localStorage.removeItem(storageKey);consPurchaseCorrectionPending.delete(key);}
   throw Error(code);
  }
  if(r.invoice.id!==data.invoiceId||r.invoice.revision!==data.expectedRevision+1)throw Error('Correction confirmation mismatch');
  if(consCorrectionRead(owner,invoice.id)?.id===pending.id)window.localStorage.removeItem(storageKey);
  if(owner!==consPurchaseOwnerId())return;
  consPurchaseCorrectionPending.delete(key);consPurchaseEditing=null;consPurchaseBusy=false;
  alert(mode==='cancel'?'Invoice cancelled with audit record.':'Invoice correction saved with audit record.');window.consOpenPurchaseInvoices();
 }catch(e){if(document.getElementById('cpEditSave')===button){button.disabled=false;out.textContent=String(e?.message||e);try{const saved=consCorrectionRead(owner,invoice.id);if(saved){consPurchaseEditing={invoice,mode:saved.mode,retry:saved,owner};button.textContent='RETRY ORIGINAL CORRECTION';}}catch(_){button.disabled=true;}}}
 finally{consPurchaseBusy=false}
};
let consPurchasePriceSelection=null;
const consPricePendingKey=(owner,invoiceId)=>'zukait-invoice-price-pending-v1:'+owner+':'+invoiceId;
function consPriceHasPending(id){const owner=consPurchaseOwnerId();if(!owner)return false;try{return window.localStorage.getItem(consPricePendingKey(owner,id))!==null}catch{return true}}
window.consPurchasePriceReview=function(index){
 if(role()!=='Manager'||!consPurchaseRestore(false)||consPurchaseBusy)return;
 const invoice=consPurchaseHistoryRows[index];if(!invoice)return;
 try{
  const owner=consPurchaseOwnerId(),key=consPricePendingKey(owner,invoice.id);
  const pending=JSON.parse(window.localStorage.getItem(key)||'null');
  if(pending&&(pending.invoiceId!==invoice.id||!pending.requestId||!Array.isArray(pending.review)))throw Error('Invalid pending price application. Contact Manager support.');
  if(!pending&&invoice.status==='cancelled')throw Error('Cancelled invoice: no new price application is allowed.');
  const rows=pending?pending.review:C().invoicePriceReview(state,invoice,me);
  consPurchasePriceSelection={owner,invoice,rows,key,pending};
  const changes=rows.filter(p=>p.action==='create'||p.action==='correct');
  const canApply=changes.length>0&&!rows.some(p=>p.action==='blocked');
  const rate=n=>n===null||n===undefined?'Not configured':'OMR '+Number(n).toFixed(3);
  const body='<div class="cp-info">Purchase prices are compared with Brands &amp; Price on the invoice date (Oman). This is a preview only. Stock valuation and historical costs are not changed by opening this screen.</div>'+
   rows.map(r=>'<div class="cp-panel"><b>'+esc(r.materialName)+' · '+esc(r.brandName)+'</b><div>Existing rate: '+esc(rate(r.oldRate))+' / '+esc(r.unit)+'</div><div>Invoice rate: '+esc(rate(r.rate))+' / '+esc(r.unit)+'</div><div>Effective date: '+esc(r.date)+'</div><div>'+esc(r.action==='create'?'New price period':r.action==='correct'?'Same-day price correction':r.action==='unchanged'?'No change needed':r.reason)+'</div>'+
    (r.affected===undefined?'':'<div>Affected Actual Materials records: '+r.affected+'</div>')+
    (r.impacts?.length?'<div class="cp-info">'+r.impacts.map(j=>'<div><b>'+esc(j.jobCard)+'</b> · '+esc(j.quantity)+' '+esc(r.unit)+' · OMR '+Number(j.oldCost).toFixed(3)+' → '+Number(j.newCost).toFixed(3)+'</div>').join('')+'<div><b>Material cost total: OMR '+Number(r.oldCost).toFixed(3)+' → '+Number(r.newCost).toFixed(3)+'</b></div></div>':r.jobCards?.length?'<div class="cp-info">'+esc(r.jobCards.join(', '))+'</div>':'')+
    '</div>').join('')+
   '<div class="cp-panel"><b>Total affected material costs: OMR '+rows.reduce((n,r)=>n+Number(r.oldCost||0),0).toFixed(3)+' → '+rows.reduce((n,r)=>n+Number(r.newCost||0),0).toFixed(3)+'</b><div>Difference: OMR '+rows.reduce((n,r)=>n+Number(r.newCost||0)-Number(r.oldCost||0),0).toFixed(3)+'</div></div>'+
   '<p class="cp-info">Stock valuation is not changed. Applying reviewed prices recalculates affected job costs with an audit record. Invoice corrections and cancellations after applying prices require explicit reconciliation.</p>'+
   (pending?'<div class="cp-info">A previous save was not confirmed. Retry the exact original request; it will not apply twice.</div>':'')+
   (canApply||pending?'<label class="cp-field">Reason (required)<input id="cpPriceReason" maxlength="500" value="'+esc(pending?.reason||'')+'"'+(pending?' disabled':'')+'></label><button type="button" id="cpPriceApply" class="cp-finish" onclick="consPurchaseApplyPrices()">'+(pending?'RETRY PRICE APPLICATION':'APPLY REVIEWED PRICES')+'</button><div id="cpPriceStatus" class="cp-info" role="status"></div>':'<div class="cp-info">No eligible price changes to apply.</div>');
  modal('Invoice Costing Price Review',consPurchaseStyle+'<div class="cp-entry">'+body+'</div>','consOpenPurchaseInvoices()');
 }catch(e){alert(String(e?.message||e))}
};
window.consPurchaseApplyPrices=async function(){
 if(role()!=='Manager'||consPurchaseBusy||!consPurchasePriceSelection)return;
 const selection=consPurchasePriceSelection,{owner,invoice,rows,key}=selection;
 if(owner!==consPurchaseOwnerId())return;
 const button=document.getElementById('cpPriceApply'),out=document.getElementById('cpPriceStatus');
 if(!button||!out||button.disabled)return;
 const definitive=['manager_only','invalid_price_application','invoice_price_apply_not_enabled','invoice_not_found','invoice_cancelled','invoice_revision_conflict','stale_price_review','price_review_blocked','no_price_changes','invoice_price_reconciliation_required','invoice_price_already_applied_reconciliation_required','invoice_price_source_conflict','request_id_conflict','stale_workshop_revision'];
 try{
  let pending=JSON.parse(window.localStorage.getItem(key)||'null');const wasPending=Boolean(pending);
  if(!pending){
   if(selection.pending||invoice.status==='cancelled')throw Error('Original saved request is unavailable. Reopen invoice history; no new price application sent.');
   if(rows.some(p=>p.action==='blocked')||!rows.some(p=>p.action==='create'||p.action==='correct'))throw Error('No eligible price changes.');
   const reason=String(document.getElementById('cpPriceReason')?.value||'').trim();
   if(reason.length<5||reason.length>500)throw Error('Enter a reason (5–500 characters).');
   const jobs=new Set(rows.flatMap(p=>p.jobCards||[]));
   if(!confirm('Apply reviewed invoice prices? '+jobs.size+' job card(s) may be recalculated. Historical changes are audited.'))return;
   pending={invoiceId:invoice.id,invoiceRevision:invoice.revision,requestId:window.crypto?.randomUUID?.()||('price-'+Date.now()+'-'+Math.random().toString(36).slice(2)),reason,review:rows};
   // Fail closed before network access if the retry cannot be persisted.
   window.localStorage.setItem(key,JSON.stringify(pending));
  }
  consPurchaseBusy=true;button.disabled=true;
  const field=document.getElementById('cpPriceReason');if(field)field.disabled=true;
  out.textContent='Applying reviewed prices…';
  if(typeof window.zukaitCloud?.invoicePriceApply!=='function')throw Error('Price server unavailable.');
  const result=await window.zukaitCloud.invoicePriceApply(pending);
  if(owner!==consPurchaseOwnerId())return;
  if(!result?.ok){
   const code=String(result?.code||'invoice_price_commit_unconfirmed');
   if(!wasPending&&definitive.includes(code)){
    window.localStorage.removeItem(key);
    if(document.getElementById('cpPriceStatus')===out)out.textContent='Price application rejected: '+code+'. Reopen invoice review before retrying.';
    return;
   }
   throw Error(code);
  }
  if(result.invoiceId!==pending.invoiceId||result.requestId!==pending.requestId||result.invoiceRevision!==pending.invoiceRevision)throw Error('Price save confirmation mismatch.');
  window.localStorage.removeItem(key);
  if(document.getElementById('cpPriceStatus')===out)out.textContent='Prices saved with audit record. Workshop totals refresh from the server.';
 }catch(e){
  if(document.getElementById('cpPriceStatus')===out){out.textContent=String(e?.message||e);button.disabled=false;}
 }finally{consPurchaseBusy=false;}
};
window.consPurchaseAudit=async function(index,page=0){
 if(role()!=='Manager'||!consPurchaseRestore(false)||!Number.isInteger(page)||page<0||page>100)return;
 const invoice=consPurchaseHistoryRows[index];if(!invoice?.id)return;
 const owner=consPurchaseOwnerId();
 modal('Invoice Audit History',consPurchaseStyle+'<div class="cp-entry"><b>'+esc(invoice.invoice_number)+' · '+esc(invoice.supplier)+'</b><div id="cpAudit" class="cp-panel">Loading history…</div></div>','consOpenPurchaseInvoices()');
 const out=document.getElementById('cpAudit');
 try{
  const r=await consPurchaseApi({operation:'INVOICE_AUDIT',page,data:{invoiceId:invoice.id}});
  if(owner!==consPurchaseOwnerId()||role()!=='Manager'||document.getElementById('cpAudit')!==out)return;
  if(!r?.ok||!Array.isArray(r.audit))throw Error(r?.code||'Audit history unavailable');
  out.innerHTML=(r.audit.length?r.audit.map(x=>'<details class="cp-panel"><summary><b>'+esc(String(x.event_type||'INVOICE_CORRECTED').replace(/_/g,' '))+' · '+esc(x.reason)+'</b><div>'+esc(x.created_at)+' · Staff '+esc(x.actor_id)+'</div></summary><p>Before</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(x.before_header,null,2))+'</pre><p>After</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(x.after_header,null,2))+'</pre></details>').join(''):'No invoice events recorded.')+
   '<div class="cp-head">'+(page>0?'<button class="cp-action" onclick="consPurchaseAudit('+index+','+(page-1)+')">Previous</button>':'')+(r.hasMore?'<button class="cp-action" onclick="consPurchaseAudit('+index+','+(page+1)+')">Next</button>':'')+'</div>';
 }catch(e){if(document.getElementById('cpAudit')===out)out.textContent=String(e?.message||e);}
};
window.openConsumablesPlaceholder=function(name){modal(esc(name)+' Consumables','<div class="notice">This department module is openable and isolated. Detailed workflow will be added after Painting Consumables is completed.</div>')};
const consDepartmentMenuStyle="<style>.cons-department-menu{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:4px 0}.cons-department-menu button.cons-action,.cons-department-menu button.mc-cons-tile,.cons-department-menu button.cons-dept{box-sizing:border-box;position:relative;display:flex!important;flex-direction:column;align-items:flex-start;justify-content:center;gap:8px;min-width:0;min-height:100px!important;padding:13px 16px!important;margin:0!important;border:1px solid #e5dfe6!important;border-top:4px solid #db2777!important;border-radius:18px!important;background:linear-gradient(145deg,#fff,#fdf5f9)!important;color:#172033!important;text-align:left;box-shadow:0 4px 12px #17365312;white-space:normal!important}.cons-department-menu button b{font-size:16px!important;font-weight:800;line-height:1.28;color:#172033!important;overflow-wrap:break-word;min-width:0}.cons-department-menu .cons-menu-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#fce7f3;color:#be185d;margin:0!important;flex:0 0 auto}.cons-menu-icon svg{display:block;width:21px;height:21px}.cons-department-menu .cons-menu-arrow{position:absolute;top:18px;right:16px;width:15px;height:15px;color:#b76c90;font-size:18px;line-height:15px;margin:0!important}.cons-department-menu button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}.cons-department-menu button:disabled{opacity:.65;cursor:not-allowed}.cons-department-menu button small{margin:0!important;color:#64748b!important;font-size:12px;line-height:1.35}@media(max-width:600px){.cons-department-menu{grid-template-columns:1fr!important;gap:9px}.cons-department-menu button.cons-action,.cons-department-menu button.mc-cons-tile,.cons-department-menu button.cons-dept{min-height:76px!important;padding:10px 36px 10px 12px!important;display:grid!important;grid-template-columns:36px minmax(0,1fr);align-content:center;column-gap:11px;row-gap:4px}.cons-department-menu .cons-menu-icon{grid-row:1/3;align-self:center}.cons-department-menu button b,.cons-department-menu button small{grid-column:2}.cons-department-menu .cons-menu-arrow{top:50%;transform:translateY(-50%);right:12px}}</style>";
const consMenuGlyphs={"pending":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>","issued":"<path d=\"m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10\"/>","actual":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/>","additional":"<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3\"/><path d=\"M12 8v8M8 12h8\"/>","search":"<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"m16 16 4 4\"/>","total":"<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"/><path d=\"M8 8h8M8 12h8M8 16h8\"/>","reports":"<path d=\"M4 4v16h16M8 16v-5M12 16V7M16 16v-8\"/>","history":"<path d=\"M3 12a9 9 0 1 1 2.7 6.4M3 5v7h7M12 7v5l3 2\"/>","returns":"<path d=\"M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5\"/>","painting":"<path d=\"M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H13a1.5 1.5 0 0 1 0-3h4a4 4 0 0 0 4-4c0-4-4-7-9-7z\"/><circle cx=\"7\" cy=\"10\" r=\".8\"/><circle cx=\"10\" cy=\"6.5\" r=\".8\"/><circle cx=\"15\" cy=\"7\" r=\".8\"/>","paint":"<path d=\"M15 3 21 9 11 19l-6-6zM5 13l-2 8 8-2\"/>","denting":"<path d=\"M14 4l6 6-3 3-3-3-8 10-3-3 9-9-2-2z\"/>","mechanical":"<path d=\"M14 6a5 5 0 0 0-6 6l-5 5 4 4 5-5a5 5 0 0 0 6-6l-3 3-4-4z\"/>","stock":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 9h18M3 15h18M12 9v11\"/>"};
function consMenuIcon(key){return '<span class="cons-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+(consMenuGlyphs[key]||consMenuGlyphs.search)+'</svg></span>'}
const consMenuArrow='<span class="cons-menu-arrow" aria-hidden="true">›</span>';
function action(label,sub,fn,cls=''){const key=label.includes('Pending')?'pending':label.includes('Total')?'total':label.includes('History')?'history':label==='Reports'?'reports':cls==='issued'?'issued':cls==='actual'?'actual':cls==='additional'?'additional':'search';return '<button type="button" class="cons-action '+cls+'" onclick="'+fn+'">'+consMenuIcon(key)+'<b>'+label+'</b>'+consMenuArrow+'</button>'}
function consFinalMaterialPendingRows(){
 const c=C().ensureState(state),done=no=>{const a=(state.assign||[]).filter(x=>x&&!x.cancelled&&String(x.job)===String(no));return a.length>0&&a.every(x=>x.completed)};
 const actual=new Set(c.actuals.filter(x=>x&&!x.voided&&x.locked).map(x=>String(x.jobCard||'').toUpperCase()));
 const reopened=new Set(c.actuals.filter(x=>x&&!x.voided&&!x.locked&&x.managerReopen).map(x=>String(x.jobCard||'').toUpperCase()));
 const unlocked=new Set(c.actuals.filter(x=>x&&!x.voided&&!x.locked).map(x=>String(x.jobCard||'').toUpperCase())),by=new Map();
 c.issues.filter(x=>x&&!x.voided&&x.type===C().TYPES.ISSUED&&x.jobCard).forEach(x=>{const no=String(x.jobCard).toUpperCase();if(done(no)&&!actual.has(no))by.set(no,x)});
 return [...by.entries()].map(([jobCard,row])=>({jobCard,row,status:reopened.has(jobCard)?'reopened':unlocked.has(jobCard)?'review':'missing'}));
}
window.consFinalMaterialPendingCount=function(){return consFinalMaterialPendingRows().length};
window.openFinalMaterialPending=function(){
 if(!['Supervisor','Manager'].includes(role()))return;
 const rows=consFinalMaterialPendingRows();
 const body=rows.length?'<div class="cons-final-pending-list"><div class="cons-final-pending-head" aria-hidden="true"><span>No.</span><span>JC No.</span><span>Vehicle</span><span>Reg No.</span><span>Status</span><span></span></div>'+rows.map((x,i)=>{
  const d=jcData(x.jobCard),j=d?.job||{},status=x.status==='reopened'?'REOPENED ACTUAL — Manager to finalize':x.status==='review'?'UNLOCKED ACTUAL — Manager review required':'ACTUAL NOT ENTERED — Complete final materials';
  return '<button type="button" class="cons-final-pending-row" onclick="openConsumablesActual().then(()=>{const e=document.getElementById(\'consActualJc\');if(e){e.value=decodeURIComponent(\''+encodeURIComponent(x.jobCard)+'\');consLoadActual()}})"><b class="cons-row-no">'+(i+1)+'</b><b class="cons-row-jc">JC '+esc(x.jobCard)+'</b><span class="cons-row-vehicle">'+esc(d?.vehicle||j.vehicle||'Vehicle')+'</span><span class="cons-row-reg">Reg: '+esc(j.reg||j.registration||'—')+'</span><span class="cons-row-status '+x.status+'" title="'+esc(status)+'" aria-label="'+esc(status)+'">'+(x.status==='reopened'?'Reopened Actual':x.status==='review'?'Manager Review':'Actual Pending')+'</span><i aria-hidden="true">›</i></button>';
 }).join('')+'</div>':'<div class="notice">No Final Paint Material entries are pending.</div>';
 modal('⚠ Final Material Pending · '+rows.length,body,'openPaintingConsumables()');
};
window.openPaintingConsumables=function(){
 if(!['Supervisor','Manager'].includes(role()))return;
 let base=action('⚠ Final Material Pending · '+consFinalMaterialPendingRows().length,'Ready JCs missing final Actual Materials','openFinalMaterialPending()','additional')+action('Suggested / Issued Materials','Original material issue','openConsumablesEntry(\'issued\')','issued')+
 action('Actual Materials','Final quantity used for costing','openConsumablesEntry(\'actual\')','actual')+
 action('Additional Materials','Extra controlled material issue','openConsumablesEntry(\'additional\')','additional')+
 action('Search Material List','JC issued vs actual material','openConsumablesSearch()','search')+
 action('Total Consumables','Search JC and view final consumables total','openTotalConsumables()','search');
 let mgr=role()==='Manager'?action('Search Material','Find and correct material pricing','openConsumablesManager(\'material\')','manager')+
 action('Reports','Actual material cost and consumption reports','openConsumablesManager(\'reports\')','manager')+
 action('Edit History','Manager audit trail','openConsumablesManager(\'history\')','manager'):'';
 modal('🎨 Painting Consumables',consDepartmentMenuStyle+'<div class="cons-actions cons-department-menu">'+base+mgr+'</div>');
};
window.openTotalConsumables=function(){
 if(!['Supervisor','Manager'].includes(role()))return;modal('Total Consumables','<div class="cons-entry-shell"><div class="cons-jc-access"><label>Job Card Search<div class="cons-searchbar"><input id="consTotalJc" placeholder="Enter Job Card / Registration" autocomplete="off" oninput="consFindTotalJC()"><button class="blue" type="button" onclick="consFindTotalJC(true)">SEARCH</button></div></label><div id="consTotalJcResults" class="cons-jc-results hidden"></div></div><div id="consTotalDetails" class="notice">Search and select a Job Card to view total consumables.</div><div class="cons-entry-actions"><button class="secondary" onclick="openPaintingConsumables()">← BACK</button></div></div>');
};
window.consFindTotalJC=function(showAll){const input=document.getElementById('consTotalJc'),box=document.getElementById('consTotalJcResults');if(!input||!box)return;const q=input.value||'';if(!q&&!showAll){box.innerHTML='';box.classList.add('hidden');return}box.innerHTML=consJobResults(q,'consSelectTotalJC');box.classList.remove('hidden')};
window.consSelectTotalJC=function(no){const input=document.getElementById('consTotalJc'),box=document.getElementById('consTotalJcResults');if(input)input.value=no;if(box){box.innerHTML='';box.classList.add('hidden')}consShowTotalConsumables(no)};
window.consShowTotalConsumables=function(no){const d=jcData(no),out=document.getElementById('consTotalDetails');if(!out)return;if(!d){out.innerHTML='<div class="notice">Job Card not found.</div>';return}const c=C().ensureState(state),actual=c.actuals.filter(x=>x&&!x.voided&&x.locked&&String(x.jobCard||'').toUpperCase()===String(d.job.no).toUpperCase()).sort((a,b)=>(Number(b.actualAt)||0)-(Number(a.actualAt)||0))[0];if(!actual){out.innerHTML=consVehicleDetails(d,'')+'<div class="notice">Actual Materials are not finalized yet. Total Consumables costing will appear after Actual Materials are finished.</div>';return}const rows=(actual.lines||[]).map((l,i)=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{},unit=esc(l.unit||m.unit||''),issued=Number(l.issuedQuantity||0),used=Number(l.actualQuantity||0),cost=Number(l.lineCost||0);return '<div class="cons-total-row"><div class="cons-total-no">'+(i+1)+'</div><div class="cons-total-material"><b>'+esc(m.name||'—')+'</b><span>'+esc(b.name||'—')+'</span></div><div class="cons-total-cell"><small>ISSUED</small><b>'+esc(issued)+' '+unit+'</b></div><div class="cons-total-cell"><small>ACTUAL</small><b>'+esc(used)+' '+unit+'</b></div><div class="cons-total-cell cons-total-cost"><small>COST</small><b>OMR '+cost.toFixed(3)+'</b></div></div>'}).join('');out.innerHTML=consVehicleDetails(d,'')+'<div class="cons-total-head"><span>#</span><span>MATERIAL / BRAND</span><span>ISSUED</span><span>ACTUAL</span><span>COST</span></div><div class="cons-total-list">'+rows+'</div><div class="cons-confirm-total cons-total-grand"><span>TOTAL CONSUMABLES</span><b>OMR '+Number(actual.totalCost||0).toFixed(3)+'</b></div>'+(role()==='Manager'?'<div class="cons-export-actions"><button class="amber" onclick="consManagerEditFinalActual(\''+actual.id+'\')">EDIT FINAL MATERIALS</button></div>':'')+(actual.correctedAt?'<div class="notice"><b>Manager corrected</b> · '+esc(new Date(actual.correctedAt).toLocaleString())+(actual.correctionReason?' · '+esc(actual.correctionReason):'')+'</div>':'')};

window.consManagerEditFinalActual=function(id){
 if(role()!=='Manager')return;const c=C().ensureState(state),a=c.actuals.find(x=>x.id===id&&!x.voided&&x.locked);if(!a)return;
 const rows=(a.lines||[]).map((l,i)=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{};return '<div class="cons-review-card cons-manager-correct-row"><div><b>'+esc(m.name||'—')+'</b><span>'+esc(b.name||'—')+'</span></div><div><small>ISSUED</small><b>'+Number(l.issuedQuantity||0)+' '+esc(l.unit||m.unit||'')+'</b></div><label><small>CORRECT ACTUAL QTY</small><input class="cons-correct-actual-qty" data-material="'+esc(l.materialId)+'" data-brand="'+esc(l.brandId)+'" type="number" min="0" step="0.001" value="'+esc(Number(l.actualQuantity||0))+'"></label><div><small>CURRENT COST</small><b>OMR '+Number(l.lineCost||0).toFixed(3)+'</b></div></div>'}).join('');
 modal('Manager Correction — Final Materials',consVehicleDetails(jcData(a.jobCard),'')+'<div class="notice"><b>Final confirmed material correction</b><br>Change only the incorrect quantities. The system will recalculate cost and reports automatically.</div><div class="cons-review-cards">'+rows+'</div><label>Correction Reason (required)<input id="consActualCorrectionReason" placeholder="Why is this correction required?"></label><div class="cons-export-actions"><button class="green" onclick="consManagerSaveFinalActual(\''+a.id+'\')">SAVE CORRECTION</button></div>','openTotalConsumables()');
};
window.consManagerSaveFinalActual=function(id){
 if(role()!=='Manager')return;const c=C().ensureState(state),a=c.actuals.find(x=>x.id===id&&!x.voided&&x.locked);if(!a)return;const reason=(document.getElementById('consActualCorrectionReason')?.value||'').trim();if(!reason)return alert('Correction Reason is required.');
 const inputs=[...document.querySelectorAll('.cons-correct-actual-qty')],lines=inputs.map(x=>({materialId:x.dataset.material,brandId:x.dataset.brand,quantity:Number(x.value)}));
 if(lines.some(x=>!Number.isFinite(x.quantity)||x.quantity<0))return alert('Check corrected quantities.');
 if(!confirm('Save Manager correction to final confirmed materials? Old values will remain in audit history.'))return;
 try{C().managerCorrectActual(state,id,lines,me,reason);const row=c.actuals.find(x=>x.id===id);if(row)row.correctionReason=reason;save();alert('Final materials corrected. Consumables total and reports recalculated.');openTotalConsumables();setTimeout(()=>{const e=document.getElementById('consTotalJc');if(e){e.value=a.jobCard;consShowTotalConsumables(a.jobCard)}},0)}catch(e){alert(e.message)}
};
let draft={type:null,jc:null,lines:[]};
function jcData(no){
 const n=String(no||'').trim().toUpperCase(),j=(state.jobs||[]).find(x=>String(x.no||'').toUpperCase()===n);
 if(!j||n==='ID001')return null;
 const aa=(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===j.no);
 const painters=aa.map(a=>(users||[]).find(u=>u.id===a.emp)).filter(u=>u&&/^paint(?:er|ing)?$/i.test(String(u.department||'').trim()));
 const painterAssignments=aa.filter(a=>(users||[]).some(u=>u.id===a.emp&&/^paint(?:er|ing)?$/i.test(String(u.department||'').trim()))).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0));
 const supervisorId=painterAssignments.find(a=>a.assignedBy)?.assignedBy||aa.slice().sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0)).find(a=>a.assignedBy)?.assignedBy||'';
 const live=window.zukaitJobCardMaster?.display?.(j.no,j)||j,vehicle=live.vehicle||[live.make,live.model].filter(Boolean).join(' ')||j.vehicle||[j.make,j.model].filter(Boolean).join(' ')||'';
 return {job:j,vehicle,supervisorId,painters:[...new Map(painters.map(x=>[x.id,x])).values()]};
}
function consLineFingerprint(lines){
 return (lines||[]).map(l=>[String(l.materialId||''),String(l.brandId||''),Number(l.quantity||0).toFixed(6)].join('|')).sort().join('||');
}
function consRecentDuplicate(type,jc,lines){
 const c=C().ensureState(state),cut=Date.now()-15*60*1000,key=consLineFingerprint(lines);
 return c.issues.find(x=>x&&!x.voided&&x.type===type&&x.jobCard===jc&&(Number(x.createdAt)||0)>=cut&&consLineFingerprint(x.lines)===key)||null;
}
function consJobMatches(q){
 const x=String(q||'').trim().toLowerCase();
 return (state.jobs||[]).filter(j=>j&&String(j.no||'').toUpperCase()!=='ID001').filter(j=>{
   if(!x)return true;
   const live=window.zukaitJobCardMaster?.display?.(j.no,j)||j;return [live.no||j.no,live.reg,live.registration,live.vehicle,live.make,live.model,live.year,live.vin].filter(Boolean).join(' ').toLowerCase().includes(x);
 }).sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)).slice(0,10);
}
function consVehicleDetails(d,colour){
 if(!d)return '';
 const j=d.job||{},live=window.zukaitJobCardMaster?.display?.(j.no,j)||j,vehicle=live.vehicle||d.vehicle||j.vehicle||[j.make,j.model].filter(Boolean).join(' ')||'—';
 const reg=live.reg||live.registration||'—',year=live.year||live.modelYear||'—',vin=live.vin||live.VIN||live.chassis||live.chassisNo||'',status=live.status||j.status||'Open';
 const clr=live.colorCode||live.colourCode||colour||j.colorCode||j.colourCode||'—';
 return '<div class="cons-vehicle-card"><div><small>JOB CARD</small><b>'+esc(j.no||'—')+'</b></div><div><small>VEHICLE</small><b>'+esc(vehicle)+'</b></div><div><small>REGISTRATION</small><b>'+esc(reg)+'</b></div><div><small>YEAR</small><b>'+esc(year)+'</b></div><div><small>COLOUR CODE</small><b>'+esc(clr)+'</b></div><div><small>STATUS</small><b>'+esc(status)+'</b></div>'+(vin?'<div class="wide"><small>VIN / CHASSIS</small><b>'+esc(vin)+'</b></div>':'')+'</div>';
}
function consMaterialListData(jobCard,row){
 const no=String(jobCard||'').trim().toUpperCase(),j=(state.jobs||[]).find(x=>String(x.no||'').toUpperCase()===no)||{};
 const live=window.zukaitJobCardMaster?.display?.(no,j)||j,vehicle=live.vehicle||[live.make,live.model].filter(Boolean).join(' ')||j.vehicle||row?.vehicle||'';
 return {job:{...j,...live,no,vehicle},vehicle,supervisorId:row?.allottedSupervisorId||'',painters:[]};
}
function consRecentMaterialLists(){
 const c=C().ensureState(state),by=new Map();
 [...c.issues,...c.actuals].filter(x=>x&&!x.voided&&x.jobCard).forEach(x=>{const k=String(x.jobCard).toUpperCase(),at=Number(x.createdAt||x.actualAt)||0,old=by.get(k);if(!old||at>(old.at||0))by.set(k,{row:x,at})});
 return [...by.values()].sort((a,b)=>b.at-a.at).slice(0,20).map(({row},i)=>{
  const d=consMaterialListData(row.jobCard,row),j=d.job,reg=j.reg||j.registration||'—',vehicle=d.vehicle||'—',no=String(j.no||row.jobCard||'');
  return '<button type="button" class="cons-recent-row cons-compact-list-row" onclick="consOpenRecentMaterial(decodeURIComponent(\''+encodeURIComponent(no)+'\'))"><b class="cons-row-no">'+(i+1)+'</b><b>'+esc(no)+'</b><span>'+esc(vehicle)+'</span><span class="cons-row-reg">'+esc(reg)+'</span><i>›</i></button>';
 }).join('');
}
window.consOpenRecentMaterial=function(no){no=String(no||'').trim();if(!no)return;consSearchListStyle();const live=window.zukaitJobCardMaster?.display?.(no,(state.jobs||[]).find(j=>String(j.no)===no)||{})||{},vehicle=live.vehicle||'Vehicle',reg=live.reg||live.registration||'—';modal('Material List — JC '+esc(no),'<div class="cons-material-detail-head"><button class="secondary" type="button" onclick="openConsumablesSearch()">← BACK TO MATERIAL LIST</button><div><b>'+esc(vehicle)+'</b><small>JC '+esc(no)+' · '+esc(reg)+'</small></div></div><input id="consSearchJc" type="hidden" value="'+esc(no)+'"><div class="cons-search-tabs"><button type="button" data-search-view="issued" class="'+(consSearchView==='issued'?'active':'')+'" onclick="consSetSearchView(\'issued\')">SUGGESTED / ISSUED</button><button type="button" data-search-view="actual" class="'+(consSearchView==='actual'?'active':'')+'" onclick="consSetSearchView(\'actual\')">ACTUAL MATERIALS</button></div><div id="consSearchResult" class="notice">Loading material list…</div>','openConsumablesSearch()');document.querySelector?.('.modal-content')?.classList?.add('cons-material-detail-window');consShowSearch(no)};
function consBaseIssued(jobCard){const c=C().ensureState(state);return c.issues.find(x=>x&&!x.voided&&x.type===C().TYPES.ISSUED&&String(x.jobCard||'').toUpperCase()===String(jobCard||'').toUpperCase())||null}
function consJobResults(q,selectFn,type){
 let rows=consJobMatches(q);
 if(type==='additional')rows=rows.filter(j=>!!consBaseIssued(j.no));
 return rows.length?rows.map(j=>{const live=window.zukaitJobCardMaster?.display?.(j.no,j)||j,vehicle=live.vehicle||[live.make,live.model].filter(Boolean).join(' ')||j.vehicle||'Vehicle',reg=live.reg||live.registration||j.reg||j.registration||'No Reg';return '<button type="button" class="cons-jc-result" onclick="'+selectFn+'(decodeURIComponent(\''+encodeURIComponent(String(j.no||''))+'\'))"><b>'+esc(j.no||'')+'</b><span>'+esc(reg)+'</span><small>'+esc(vehicle)+'</small></button>'}).join(''):'<div class="cons-jc-empty">'+(type==='additional'?'No Job Card with completed Suggested / Issued materials found.':'No matching Job Card.')+'</div>';
}
function entryHeader(type){
 return '<div class="cons-jc-access"><label>Job Card Search<div class="cons-searchbar"><input id="consJc" placeholder="JC / Registration / Vehicle" autocomplete="off" oninput="consFindJC(\''+type+'\')"><button class="blue" type="button" onclick="consFindJC(\''+type+'\',true)">SEARCH</button></div></label><div id="consJcResults" class="cons-jc-results hidden"></div><div id="consVehicleDetails" class="cons-vehicle-sticky"></div></div><div class="cons-entry-grid cons-entry-grid-compact"><label>Vehicle Details<input id="consVehicle" readonly></label><label>Colour Code<input id="consColour" placeholder="Paint colour code"></label><label>Painter Name<select id="consPainter" onchange="consRefreshIssueFinishState()"><option value="">Select painter</option></select></label><label>Allotted Supervisor<input id="consSupervisor" readonly></label></div><div id="consJcNote" class="muted small"></div>';
}
function consMaterialBrandPairs(q,allowedPairs){
 const c=C().ensureState(state),x=String(q||'').trim().toLowerCase(),seen=new Set(),rows=[];
 const add=(mid,bid)=>{if(allowedPairs&&!allowedPairs.has(JSON.stringify([mid,bid])))return;const m=c.materials.find(v=>v.id===mid&&v.active!==false),b=c.brands.find(v=>v.id===bid&&v.active!==false);if(!m||!b||m.department==='Mechanical')return;const key=m.id+'|'+b.id;if(seen.has(key))return;seen.add(key);const hay=(m.name+' '+b.name+' '+(m.unit||'')).toLowerCase();if(!x||hay.includes(x))rows.push({m,b})};
 c.prices.filter(p=>p&&!p.voided).sort((a,b)=>(Number(b.effectiveFrom)||0)-(Number(a.effectiveFrom)||0)).forEach(p=>add(p.materialId,p.brandId));
 [...c.issues].filter(r=>r&&!r.voided).sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)).forEach(r=>(r.lines||[]).forEach(l=>add(l.materialId,l.brandId)));
 [...c.actuals].filter(r=>r&&!r.voided).sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)).forEach(r=>(r.lines||[]).forEach(l=>add(l.materialId,l.brandId)));
 return rows.sort((a,b)=>String(a.m.name||'').localeCompare(String(b.m.name||''))||String(a.b.name||'').localeCompare(String(b.b.name||''))).slice(0,50);
}
function lineEditor(){
 return '<div class="cons-material-picker"><label>Material Search<input id="consMaterialSearch" autocomplete="off" placeholder="Type material or brand" oninput="consSearchMaterialBrand()" onfocus="consSearchMaterialBrand(true)"></label><input id="consMaterial" type="hidden"><input id="consBrand" type="hidden"><div id="consMaterialResults" class="cons-material-results hidden"></div><div id="consMaterialSelected" class="cons-material-selected hidden"></div></div><div class="cons-line-editor"><input id="consQty" type="number" min="0" step="any" placeholder="Quantity"><button class="blue" onclick="consAddLine()">ADD</button></div><div id="consDraftRows"></div>';
}
window.consSearchMaterialBrand=async function(showAll){const input=document.getElementById('consMaterialSearch'),box=document.getElementById('consMaterialResults');if(!input||!box)return;const q=input.value||'';if(!q&&!showAll){box.innerHTML='';box.classList.add('hidden');return}let allowedPairs;try{if(window.zukaitStockPickerEnabled?.())allowedPairs=await window.zukaitStockPickerPairs('Painting')}catch{if(box===document.getElementById('consMaterialResults')&&input.value===q){box.innerHTML='<div class="cons-jc-empty">Paint materials could not be loaded. Try again.</div>';box.classList.remove('hidden')}return}if(box!==document.getElementById('consMaterialResults')||input.value!==q)return;const rows=consMaterialBrandPairs(q,allowedPairs);box.innerHTML=rows.length?rows.map(x=>'<button type="button" class="cons-material-result" data-mid="'+esc(x.m.id)+'" data-bid="'+esc(x.b.id)+'" onclick="consSelectMaterialBrand(this.dataset.mid,this.dataset.bid)"><b>'+esc(x.m.name)+'</b><span>'+esc(x.b.name)+'</span><small>'+esc(x.m.unit||'')+'</small></button>').join(''):'<div class="cons-jc-empty">No matching material / brand.</div>';box.classList.remove('hidden')};
window.consSelectMaterialBrand=function(mid,bid){const c=C().ensureState(state),sid=String(mid||''),sbid=String(bid||''),m=c.materials.find(x=>String(x.id)===sid&&x.active!==false),b=c.brands.find(x=>String(x.id)===sbid&&x.active!==false);if(!m||!b||m.department==='Mechanical')return;const input=document.getElementById('consMaterialSearch'),mi=document.getElementById('consMaterial'),bi=document.getElementById('consBrand'),box=document.getElementById('consMaterialResults'),selected=document.getElementById('consMaterialSelected'),q=document.getElementById('consQty');if(input)input.value=m.name+' · '+b.name;if(mi)mi.value=m.id;if(bi)bi.value=b.id;if(box){box.innerHTML='';box.classList.add('hidden')}if(selected){selected.innerHTML='<b>'+esc(m.name)+'</b><span>'+esc(b.name)+'</span><small>'+esc(m.unit||'')+'</small>';selected.classList.remove('hidden')}if(q)q.placeholder=m.unit?'Quantity ('+m.unit+')':'Quantity'};

function consCompactEntryStyle(){
 if(document.getElementById('consCompactEntryStyle'))return;
 const s=document.createElement('style');s.id='consCompactEntryStyle';
 s.textContent='.cons-entry-shell{padding-bottom:58px!important}.cons-entry-grid-compact{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;gap:6px 8px!important;align-items:end!important}.cons-entry-grid-compact label{font-size:10px!important}.cons-entry-grid-compact input,.cons-entry-grid-compact select{min-height:38px!important;height:38px!important;padding:6px 9px!important}.cons-jc-access{margin-bottom:6px!important}.cons-vehicle-sticky{margin-bottom:6px!important}.cons-entry-shell .muted.small{margin:4px 0!important;font-size:9px!important;line-height:1.15!important}.cons-entry-grid-compact label{min-width:0!important;margin:0!important}.cons-entry-grid-compact input,.cons-entry-grid-compact select{width:100%!important;box-sizing:border-box!important}.cons-material-picker{position:relative;margin-bottom:10px}.cons-material-picker input{width:100%;box-sizing:border-box}.cons-material-results{display:grid;gap:6px;margin-top:6px;max-height:260px;overflow:auto}.cons-material-results{counter-reset:consmaster}.cons-material-result{counter-increment:consmaster;position:relative;display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:1px 6px!important;align-items:center;text-align:left!important;min-height:33px!important;padding:5px 7px 5px 34px!important;border-radius:9px!important;box-shadow:0 1px 4px #17304d0d!important}.cons-material-result:before{content:counter(consmaster);position:absolute;left:7px;top:6px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-material-result b{font-size:10px}.cons-material-result span{font-size:9px;font-weight:800}.cons-material-result small{grid-column:1/-1;font-size:8px;opacity:.7}.cons-material-selected{display:flex;gap:8px;align-items:center;margin-top:6px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:10px}.cons-material-selected span{font-weight:800}.cons-line-editor{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;gap:10px 12px!important;align-items:stretch!important}.cons-line-editor>*{min-width:0!important;width:100%!important;box-sizing:border-box!important;margin:0!important}.cons-line-editor button{min-height:48px!important}.cons-additional-context{display:grid;gap:3px;padding:10px 12px;margin:2px 0 10px;border:1px solid #f2d28f;border-radius:11px;background:#fffaf0}.cons-additional-context b,.cons-additional-context small{display:block}.cons-additional-context b{font-size:13px;color:#7a4c00}.cons-additional-context small{font-size:10px;color:#475569}.cons-cost-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0}.cons-cost-kpis>div{padding:10px 12px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc}.cons-cost-kpis span,.cons-cost-kpis b,.cons-cost-kpis small{display:block}.cons-cost-kpis span{font-size:10px;font-weight:800;color:#475569}.cons-cost-kpis b{font-size:18px;margin:2px 0}.cons-cost-kpis small{font-size:8px;color:#64748b}.cons-print-price-box{margin:12px 0 8px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:12px;background:#fff}.cons-print-price-box>b,.cons-print-price-box>small{display:block}.cons-print-price-box>b{font-size:11px}.cons-print-price-box>small{margin-top:5px;font-size:8px;color:#64748b}.cons-price-choice{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:7px}.cons-price-choice button{min-height:40px;border-radius:9px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:9px;line-height:1;font-weight:900}.cons-price-choice button.active{background:#1d4ed8;color:#fff;border-color:#1d4ed8}.cons-material-picker{position:relative;margin:5px 0 6px!important}.cons-material-picker label{font-size:10px!important}.cons-material-picker input{min-height:40px!important;height:40px!important;padding:7px 9px!important}.cons-line-editor{gap:6px 8px!important}.cons-line-editor input,.cons-line-editor button{min-height:40px!important;height:40px!important}.cons-entry-line-cards{display:grid!important;gap:5px!important;margin-top:6px!important}.cons-entry-line-card{display:grid!important;grid-template-columns:minmax(0,1.55fr) minmax(70px,.7fr) auto!important;gap:5px!important;align-items:center!important;min-height:42px!important;padding:5px 6px!important;border-radius:9px!important}.cons-entry-line-card>div small{font-size:7px!important;line-height:1!important}.cons-entry-line-card>div b{font-size:10px!important;line-height:1.1!important}.cons-entry-line-card>div span{font-size:8px!important;line-height:1.05!important}.cons-entry-line-card button{min-height:30px!important;height:30px!important;padding:4px 7px!important;font-size:8px!important}.cons-entry-actions{position:sticky!important;bottom:0!important;z-index:6!important;padding:6px 0 2px!important;margin-top:6px!important;background:linear-gradient(to bottom,rgba(255,255,255,.9),#fff 35%)!important}.cons-entry-actions button{min-height:36px!important;height:36px!important;padding:5px 10px!important;font-size:9px!important}.cons-review-cards{display:grid;gap:8px}.cons-review-list{counter-reset:consreview}.cons-review-card{counter-increment:consreview;position:relative;display:grid;grid-template-columns:minmax(0,1.4fr) repeat(3,minmax(70px,1fr));gap:4px;align-items:center;padding:6px 7px 6px 34px;border:1px solid #dbe5f0;border-radius:9px;background:#fff;box-shadow:0 1px 4px #17304d0d}.cons-review-card:before{content:counter(consreview);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-review-card small,.cons-review-card b,.cons-review-card span{display:block}.cons-review-card small{font-size:7px;font-weight:900;color:#64748b}.cons-review-card b{font-size:10px;color:#172b45;margin-top:1px}.cons-review-card span{font-size:9px;color:#64748b;margin-top:1px}.cons-entry-line-cards,.cons-actual-line-cards{display:grid;gap:4px;counter-reset:consmat}.cons-entry-line-card,.cons-actual-line-card{counter-increment:consmat;position:relative;display:grid;grid-template-columns:minmax(0,1.4fr) minmax(110px,.8fr) auto;gap:6px;align-items:center;padding:7px 8px 7px 35px;border:1px solid #dbe5f0;border-radius:10px;background:#fff;box-shadow:0 1px 4px #17304d0d}.cons-entry-line-card:before,.cons-actual-line-card:before{content:counter(consmat);position:absolute;left:7px;top:8px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-entry-line-card small,.cons-entry-line-card b,.cons-entry-line-card span,.cons-actual-line-card small,.cons-actual-line-card b,.cons-actual-line-card span{display:block}.cons-entry-line-card small,.cons-actual-line-card small{font-size:8px;font-weight:900;color:#64748b}.cons-entry-line-card b,.cons-actual-line-card b{font-size:11px;color:#172b45;margin-top:1px}.cons-entry-line-card span,.cons-actual-line-card span{font-size:9px;color:#64748b;margin-top:1px}.cons-actual-line-card label{font-size:9px;font-weight:900;color:#52657c}.cons-suggested-qty{background:#e8f2ff;border:1px solid #bfdbfe;border-radius:9px;padding:6px 8px}.cons-suggested-qty small{color:#2563eb!important}.cons-suggested-qty b{color:#174f91!important;font-size:12px!important}.cons-actual-entry{background:#f8fafc;border:1px solid #dbe5f0;border-radius:9px;padding:5px 7px}.cons-actual-line-card input{width:100%;min-height:42px;margin-top:4px}.hidden{display:none!important}@media(max-width:520px){.cons-review-card{grid-template-columns:1fr 1fr}.cons-draft-table{display:none!important}.cons-draft-cards{display:grid!important;gap:7px}.cons-entry-line-card{width:100%!important;box-sizing:border-box!important;grid-template-columns:minmax(0,1.45fr) minmax(64px,.65fr) auto!important;gap:5px!important;padding:6px 6px 6px 34px!important;overflow:hidden}.cons-entry-line-card>div{min-width:0}.cons-entry-line-card>div:first-of-type b{font-size:11px!important;white-space:normal!important;overflow-wrap:anywhere}.cons-entry-line-card>div:first-of-type span{white-space:normal!important;overflow-wrap:anywhere}.cons-entry-line-card button{grid-column:auto;width:auto!important;min-width:52px!important;min-height:30px!important;height:30px!important;padding:4px 6px!important;font-size:8px!important}.cons-actual-line-card{grid-template-columns:minmax(0,1.25fr) minmax(82px,.7fr) minmax(92px,.8fr);gap:5px;padding:6px 7px 6px 34px}.cons-actual-line-name{grid-column:auto}.cons-suggested-qty{padding:5px 6px}.cons-actual-entry{padding:4px 5px}.cons-actual-line-card input{font-size:15px;min-height:34px;margin-top:2px}}@media(max-width:340px){.cons-entry-grid-compact,.cons-line-editor{gap:8px!important}}';
 s.textContent+='.cons-actual-line-cards .cons-actual-line-card{box-sizing:border-box!important;width:100%!important;min-width:0!important;grid-template-columns:minmax(0,1.4fr) minmax(0,.85fr) minmax(0,.85fr)!important;gap:10px!important;padding:12px 12px 12px 40px!important;align-items:stretch!important}.cons-actual-line-cards .cons-actual-line-card>*{box-sizing:border-box!important;min-width:0!important;max-width:100%!important;margin:0!important;white-space:normal!important;overflow-wrap:anywhere!important}.cons-actual-line-cards .cons-actual-line-name b{font-size:16px!important;line-height:1.4!important;color:#172b45!important}.cons-actual-line-cards .cons-actual-line-name span{font-size:13px!important;line-height:1.4!important;color:#475569!important;margin-top:3px!important}.cons-actual-line-cards .cons-suggested-qty,.cons-actual-line-cards .cons-actual-entry{padding:10px!important}.cons-actual-line-cards .cons-suggested-qty small,.cons-actual-line-cards .cons-actual-entry{font-size:12px!important;line-height:1.4!important}.cons-actual-line-cards .cons-suggested-qty b{font-size:16px!important;line-height:1.4!important;margin-top:6px!important}.cons-actual-line-cards .cons-actual-entry input{box-sizing:border-box!important;display:block!important;width:100%!important;min-width:0!important;max-width:100%!important;min-height:44px!important;height:auto!important;margin:6px 0 4px!important;padding:8px!important;font-size:16px!important;line-height:1.4!important;color:#172b45!important;background:#fff!important}.cons-actual-line-cards .cons-actual-entry small{font-size:13px!important;line-height:1.4!important}.cons-actual-line-cards .cons-actual-line-card:before{font-size:12px!important;top:13px!important}@media(max-width:600px){.cons-actual-line-cards .cons-actual-line-card{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;gap:10px!important}.cons-actual-line-cards .cons-actual-line-name{grid-column:1/-1!important}.cons-actual-line-cards .cons-actual-line-name b{font-size:16px!important}}';
 // Keep serial numbers in their own grid column. The compact row's important
 // padding used to remove the gutter beneath the absolutely positioned badge.
 s.textContent+='.cons-entry-line-cards .cons-entry-line-card{box-sizing:border-box!important;width:100%!important;min-width:0!important;grid-template-columns:max-content minmax(0,1fr) minmax(64px,.45fr) auto!important;gap:8px!important;padding:8px!important;align-items:center!important;overflow:visible!important}.cons-entry-line-cards .cons-entry-line-card:before{position:static!important;grid-column:1!important;grid-row:1!important;align-self:start!important;width:auto!important;min-width:28px!important;height:24px!important;padding:0 4px!important;box-sizing:border-box!important;line-height:1.3!important}.cons-entry-line-cards .cons-entry-line-card>*{min-width:0!important;box-sizing:border-box!important}.cons-entry-line-cards .cons-entry-line-card>div:first-of-type{grid-column:2!important;grid-row:1!important}.cons-entry-line-cards .cons-entry-line-card>div:nth-of-type(2){grid-column:3!important;grid-row:1!important}.cons-entry-line-cards .cons-entry-line-card>button{grid-column:4!important;grid-row:1!important}.cons-entry-line-cards .cons-entry-line-card>div b,.cons-entry-line-cards .cons-entry-line-card>div span{white-space:normal!important;overflow-wrap:anywhere!important;line-height:1.35!important}';
 // Approved teal material-picker palette: color/contrast only, no workflow changes.
 s.textContent += `
 .cons-entry-shell .cons-material-result{
   background:linear-gradient(115deg,#125f6a 0%,#14736d 72%,#11776a 100%)!important;
   border:1px solid #146f71!important;
   color:#ffffff!important;
   box-shadow:0 2px 6px rgba(12,74,80,.17)!important;
 }
 .cons-entry-shell .cons-material-result b,
 .cons-entry-shell .cons-material-result span,
 .cons-entry-shell .cons-material-result small{
   color:#ffffff!important;
   opacity:1!important;
 }
 .cons-entry-shell .cons-material-result:before{
   background:#def7e9!important;
   color:#13543a!important;
 }
 .cons-entry-shell .cons-material-result:hover,
 .cons-entry-shell .cons-material-result:focus-visible{
   background:linear-gradient(115deg,#0b5360 0%,#105f5e 100%)!important;
   border-color:#0d6e68!important;
 }
 .cons-entry-shell .cons-material-result:focus-visible{
   outline:3px solid #80d5b7!important;
   outline-offset:2px;
 }
 .cons-entry-shell .cons-material-selected{
   background:#e5f5ef!important;
   border-color:#97d3bf!important;
   color:#124e47!important;
 }
 .cons-entry-shell .cons-material-selected b,
 .cons-entry-shell .cons-material-selected span,
 .cons-entry-shell .cons-material-selected small{
   color:#124e47!important;
   opacity:1!important;
 }
 `;

 s.textContent+="\n/* Responsive approved Actual Materials and confirmation layout; no data mutation. */\n.cons-actual-page{box-sizing:border-box;max-width:1040px;width:100%;min-width:0;color:#16304f}\n.cons-actual-page .section-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:13px}\n.cons-actual-page .section-title h2{flex:1 1 185px;font-size:21px!important;line-height:1.25!important;color:#163358!important}\n.cons-actual-page .cons-actual-role{display:inline-flex;padding:7px 11px;border-radius:999px;background:#e8f3ff;border:1px solid #bdd6f6;color:#174c8c;font-size:12px;font-weight:800}\n.cons-actual-page .cons-sync-pill{margin-left:0!important;font-size:11px!important}\n.cons-actual-page .cons-top-nav{flex-wrap:wrap;gap:8px!important}\n.cons-actual-page .cons-top-nav button{min-height:36px!important;height:auto!important;padding:8px 11px!important;font-size:12px!important;border-radius:9px!important}\n.cons-actual-page .cons-jc-access label{font-size:12px!important}\n.cons-actual-page .cons-jc-access input{min-height:44px!important;font-size:16px!important}\n.cons-actual-page .cons-vehicle-sticky{position:static!important;z-index:auto!important}\n.cons-actual-page .cons-vehicle-card{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;padding:11px!important;border-radius:14px!important;border-color:#c3d8f3!important;background:#f0f6ff!important}\n.cons-actual-page .cons-vehicle-card>div{min-width:0;padding:10px!important;border-radius:10px!important;background:white!important;border-color:#d7e3f3!important;overflow-wrap:anywhere}\n.cons-actual-page .cons-vehicle-card small{font-size:10px!important;line-height:1.3!important;color:#526781!important}\n.cons-actual-page .cons-vehicle-card b{font-size:15px!important;line-height:1.35!important;color:#132e4f!important}\n.cons-actual-page .cons-actual-assignment{min-width:0;padding:12px;border:1px solid #cfdff0;border-radius:14px;background:#fff;box-shadow:0 3px 10px #12385d0d}\n.cons-actual-page .cons-actual-assignment h3{margin:0 0 11px!important;font-size:17px!important;color:#162f56!important}\n.cons-actual-page .cons-actual-assignment-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:9px!important;align-items:stretch!important}\n.cons-actual-page .cons-actual-assignment-grid label{box-sizing:border-box;min-width:0!important;display:flex!important;flex-direction:column;justify-content:center;padding:11px!important;min-height:76px!important;margin:0!important;border:1px solid #dbe5f1;border-radius:10px;background:#f4f8fd;color:#526985;font-size:12px!important}\n.cons-actual-page .cons-actual-assignment-grid input{box-sizing:border-box;width:100%!important;max-width:100%!important;min-width:0!important;height:auto!important;min-height:26px!important;margin:4px 0 0!important;padding:0!important;background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important;color:#142d4b!important;font-size:16px!important;font-weight:800!important;line-height:1.35!important;text-overflow:ellipsis}\n.cons-actual-page #consActualNote{font-size:12px!important;line-height:1.5!important}\n.cons-actual-page #consActualAdd button{width:100%!important;min-height:46px!important;padding:10px!important;font-size:14px!important;font-weight:850!important;border-radius:11px!important;background:#145bcc!important;color:#fff!important}\n.cons-actual-page .cons-actual-line-cards{display:grid;gap:9px!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-line-card{display:grid!important;box-sizing:border-box!important;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr)!important;grid-template-rows:auto auto!important;gap:5px 12px!important;align-items:stretch!important;min-width:0!important;width:100%!important;padding:12px 12px 12px 38px!important;background:#fff!important;border:1px solid #cbdcf0!important;border-radius:12px!important;box-shadow:0 2px 9px #12385d0b!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-line-card:before{position:absolute!important;left:8px!important;top:13px!important;width:22px!important;height:22px!important;background:#e8f3ff!important;color:#1654ac!important;font-size:11px!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-line-name{grid-column:1!important;grid-row:1!important;min-width:0!important;overflow-wrap:anywhere}\n.cons-actual-page .cons-actual-line-cards .cons-actual-line-name b{font-size:16px!important;color:#152d4c!important;line-height:1.35!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-line-name span{font-size:12px!important;line-height:1.35!important}\n.cons-actual-page .cons-actual-line-cards .cons-suggested-qty{grid-column:1!important;grid-row:2!important;align-self:start!important;min-width:0!important;padding:4px 0!important;border:0!important;background:transparent!important}\n.cons-actual-page .cons-actual-line-cards .cons-suggested-qty small{font-size:10px!important;color:#506783!important}\n.cons-actual-page .cons-actual-line-cards .cons-suggested-qty b{font-size:14px!important;color:#155ab8!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-entry{grid-column:2!important;grid-row:1/3!important;display:flex!important;flex-direction:column;justify-content:center;box-sizing:border-box;min-width:0!important;margin:0!important;padding:8px!important;border:1px solid #d7e4f4!important;border-radius:10px;background:#f4f8ff!important;font-size:11px!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-entry input{box-sizing:border-box!important;width:100%!important;min-width:0!important;min-height:44px!important;height:44px!important;margin:5px 0!important;padding:6px!important;border:1px solid #a4b6d2!important;border-radius:8px!important;background:white!important;color:#17304f!important;font-size:16px!important;font-weight:850!important}\n.cons-actual-page .cons-actual-line-cards .cons-actual-entry small{font-size:12px!important}\n.cons-actual-page .cons-entry-actions button{min-height:44px!important;height:auto!important;padding:10px 12px!important;font-size:13px!important;border-radius:10px!important}\n.cons-actual-page .cons-confirm-redesign{display:grid;gap:14px;min-width:0}\n.cons-actual-page .cons-confirm-intro{padding:13px;border:1px solid #c9ddf5;border-radius:14px;background:#eff6ff}\n.cons-actual-page .cons-confirm-intro h3{margin:0 0 11px!important;font-size:17px!important;line-height:1.35!important;color:#153960!important}\n.cons-actual-page .cons-confirm-jc-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}\n.cons-actual-page .cons-confirm-jc-summary>div{min-width:0;padding:11px;border:1px solid #d9e5f3;border-radius:10px;background:#fff}\n.cons-actual-page .cons-confirm-jc-summary small{display:block;color:#536985;font-size:10px;font-weight:800}\n.cons-actual-page .cons-confirm-jc-summary b{display:block;margin-top:3px;color:#15304f;font-size:16px;line-height:1.35;overflow-wrap:anywhere}\n.cons-actual-page .cons-confirm-intro p{margin:10px 1px 0;color:#425d7d;font-size:13px}\n.cons-actual-page .cons-confirm-material-title{margin:0!important;color:#14355d;font-size:18px!important}\n.cons-actual-page .cons-actual-review-cards{counter-reset:consreview;display:grid;gap:9px}\n.cons-actual-page .cons-actual-review-card{box-sizing:border-box!important;display:grid!important;grid-template-columns:minmax(0,1.6fr) repeat(3,minmax(0,1fr))!important;gap:9px!important;align-items:center!important;min-width:0!important;width:100%!important;padding:13px 12px 13px 40px!important;border:1px solid #cbdcee!important;border-radius:12px!important;background:#fff!important;overflow-wrap:anywhere}\n.cons-actual-page .cons-actual-review-card:before{left:9px!important;top:13px!important;width:22px!important;height:22px!important;font-size:11px!important}\n.cons-actual-page .cons-actual-review-card>div{min-width:0!important;overflow-wrap:anywhere}\n.cons-actual-page .cons-actual-review-card small{font-size:10px!important;line-height:1.3!important}\n.cons-actual-page .cons-actual-review-card b{font-size:13px!important;line-height:1.35!important;color:#1b3450!important}\n.cons-actual-page .cons-actual-review-material b{font-size:16px!important}\n.cons-actual-page .cons-actual-review-material span{font-size:12px!important;line-height:1.4!important}\n.cons-actual-page .cons-confirm-redesign .cons-confirm-total{display:flex!important;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:13px!important;background:#eaf4ff!important;border:1px solid #c4d9f5!important;color:#173d71!important;border-radius:13px!important}\n.cons-actual-page .cons-confirm-redesign .cons-confirm-total span{font-weight:850;font-size:13px}\n.cons-actual-page .cons-confirm-redesign .cons-confirm-total b{padding:10px 13px;border-radius:10px;background:#145ccf;color:#fff!important;font-size:20px!important}\n.cons-actual-page .cons-lock-advisory{margin:0;padding:12px;background:#f0f6ff;border-left:3px solid #4389ed;border-radius:9px;color:#2c4e71;font-size:13px;line-height:1.5}\n.cons-actual-page .cons-confirm-redesign .cons-entry-actions button.green{width:100%!important;min-height:48px!important;background:#155cce!important;color:#fff!important;font-size:15px!important}\n@media(max-width:640px){.cons-actual-page .cons-actual-review-card{grid-template-columns:repeat(2,minmax(0,1fr))!important}.cons-actual-page .cons-actual-review-material{grid-column:1/-1!important;padding-bottom:6px;border-bottom:1px solid #dfeaf6}.cons-actual-page .cons-actual-review-card>div:last-child{grid-column:1/-1!important;padding:7px!important;border-radius:8px;background:#edf5ff}}\n@media(max-width:360px){.cons-actual-page .cons-actual-line-cards .cons-actual-line-card{gap:4px 8px!important;padding-right:8px!important}.cons-actual-page .cons-actual-review-card{gap:7px!important;padding-right:8px!important}}\n";
 document.head.appendChild(s);
}
window.openConsumablesAdditional=function(){
 if(!['Supervisor','Manager'].includes(role()))return;
 consCompactEntryStyle();draft={type:'additional',jc:null,lines:[],additionalBase:null};
 modal('Additional Materials','<div class="cons-entry-shell"><div class="cons-jc-access"><label>Job Card Search<div class="cons-searchbar"><input id="consJc" placeholder="JC / Registration / Vehicle" autocomplete="off" oninput="consFindJC(\'additional\')"><button class="blue" type="button" onclick="consFindJC(\'additional\',true)">SEARCH</button></div></label><div id="consJcResults" class="cons-jc-results hidden"></div></div><div id="consAdditionalWorkspace" class="hidden"><div id="consVehicleDetails" class="cons-vehicle-sticky"></div><div id="consAdditionalContext" class="cons-additional-context"></div>'+lineEditor()+'<div class="cons-entry-actions"><button class="secondary" onclick="openPaintingConsumables()">← BACK</button><button id="consFinishBtn" class="green" onclick="consFinishIssue()" disabled>FINISH ADDITIONAL</button></div></div><div id="consJcNote" class="muted small">Select a Job Card that already has Suggested / Issued materials.</div></div>');
};
// Isolated QA pilot only. Production keeps the existing material workflow
// until publish/issue/actual usage are integrated with one authoritative commit.
const consDraftPilot=()=>window.ZUKAIT_STOCK_SUGGESTION_DRAFT_QA===true;
const consDraftLifecycle=()=>consDraftPilot()&&window.ZUKAIT_STOCK_SUGGESTION_LIFECYCLE_QA===true;
const consDraftIssueEnabled=()=>consDraftLifecycle()&&window.ZUKAIT_STOCK_SUGGESTION_ISSUE_QA===true;
const consDraftActualEnabled=()=>consDraftIssueEnabled()&&window.ZUKAIT_STOCK_SUGGESTION_ACTUAL_QA===true;
const consDraftOwner=()=>JSON.stringify([String(me?.id||''),role()]);
const consDraftToken=()=>String(window.zukaitAuth?.getToken?.()||'');
const consDraftKey=(owner,job)=>'zukait-suggestion-receipt-v1:'+JSON.stringify([owner,job]);
const consDraftCurrent=d=>draft===d&&d.owner===consDraftOwner()&&d.token===consDraftToken()&&
  document.getElementById('consDraftSaveStatus')===d.statusNode;
function consDraftStatus(d,message){if(consDraftCurrent(d))d.statusNode.textContent=message}
function consDraftRefresh(){
 if(!consDraftPilot()||draft.type!=='issued')return false;
 const d=draft,btn=document.getElementById('consDraftSaveBtn'),reload=document.getElementById('consDraftReloadBtn');
 if(btn){btn.disabled=!d.jc||!d.loaded||d.busy||d.blocked||d.published||(!d.pending&&!d.changed);
  btn.textContent=d.pending?'RETRY EXACT SAVE':'SAVE DRAFT & RESERVE';}
 if(reload)reload.disabled=!d.jc||d.busy||!!d.pending;
 if(consDraftLifecycle()){
  const publish=document.getElementById('consDraftPublishBtn'),returns=document.getElementById('consDraftReturnActions');
  const lifecyclePending=d.pending&&d.pending.operation&&d.pending.operation!=='SUGGESTION_SAVE';
  if(btn&&lifecyclePending)btn.disabled=true;
  if(publish){publish.disabled=!d.jc||!d.loaded||d.busy||d.blocked||
    (lifecyclePending?d.pending.operation!=='SUGGESTION_PUBLISH':!!d.pending||d.changed||d.published||!d.revision||!d.lines.length);
    publish.textContent=lifecyclePending&&d.pending.operation==='SUGGESTION_PUBLISH'?'RETRY PUBLICATION':'PUBLISH MATERIALS';}
  if(consDraftIssueEnabled()){
   const issue=document.getElementById('consDraftIssueBtn');
   if(issue){issue.disabled=!d.jc||!d.loaded||d.busy||d.blocked||
      (lifecyclePending?d.pending.operation!=='SUGGESTION_ISSUE':!!d.pending||!d.published||d.issued||!d.revision||!d.lines.length);
    issue.textContent=lifecyclePending&&d.pending.operation==='SUGGESTION_ISSUE'?'RETRY ISSUING':'ISSUE MATERIALS';}
  }
  if(returns){
   returns.innerHTML=lifecyclePending&&d.pending.operation==='SUGGESTION_CANCEL'?'<button class="secondary" onclick="consCancelSuggestionDraft()" '+(d.busy?'disabled':'')+'>RETRY CANCELLATION</button>':!d.pending&&d.loaded&&!d.blocked&&!d.issued&&d.revision&&d.lines.length?'<button class="secondary" onclick="consCancelSuggestionDraft()" '+(d.busy||d.changed?'disabled':'')+'>CANCEL RESERVATION</button>':lifecyclePending&&d.pending.operation==='SUGGESTION_RETURN'?
    '<button class="green" onclick="consRetrySuggestionLifecycle()" '+(d.busy?'disabled':'')+'>RETRY RETURN</button>':
    d.issued&&!d.pending&&d.loaded&&!d.blocked?d.lines.map((l,i)=>l.reservationId&&l.remainingIssuedQuantity>0?
      '<div class="notice"><b>'+esc(C().ensureState(state).materials.find(m=>m.id===l.materialId)?.name||l.materialId)+'</b> · '+esc(C().ensureState(state).brands.find(b=>b.id===l.brandId)?.name||l.brandId)+'<small> Issued: '+esc(l.quantity)+' · Returned: '+esc(l.returnedQuantity)+' · Remaining: '+esc(l.remainingIssuedQuantity)+'</small><button class="secondary" onclick="consReturnSuggestionLine('+i+')" '+(d.busy?'disabled':'')+'>RETURN MATERIAL</button></div>':'').join(''):'';
  }
 }
 return true;
}
function consDraftCanEdit(){return !consDraftPilot()||draft.type!=='issued'||
  (consDraftCurrent(draft)&&draft.loaded&&!draft.busy&&!draft.blocked&&!draft.pending&&!draft.published);}
function consDraftLines(lines){
 const pairs=new Map();
 for(const row of lines){
  const materialId=String(row.materialId),brandId=String(row.brandId),quantity=Number(row.quantity);
  const ticks=Math.round(quantity*10000);
  if(!Number.isFinite(quantity)||quantity<=0||!Number.isSafeInteger(ticks)||ticks<=0||Math.abs(quantity*10000-ticks)>0.000001)
   throw Error('Enter a positive material quantity with at most four decimal places');
  const key=JSON.stringify([materialId,brandId]),sum=Math.round((pairs.get(key)?.quantity||0)*10000)+ticks;
  if(!Number.isSafeInteger(sum))throw Error('Material quantity too large');
  pairs.set(key,{materialId,brandId,quantity:sum/10000});
 }
 return [...pairs.values()];
}
function consDraftReadPending(d){
 const raw=window.localStorage.getItem(consDraftKey(d.owner,d.jobNo));
 if(raw===null)return null;
 const p=JSON.parse(raw);
 const op=p.operation||'SUGGESTION_SAVE';
 const valid=op==='SUGGESTION_SAVE'?Number.isSafeInteger(p.data?.expectedRevision)&&Array.isArray(p.data?.lines):
  consDraftLifecycle()&&(op==='SUGGESTION_PUBLISH'?Number.isSafeInteger(p.data?.expectedRevision):
    op==='SUGGESTION_CANCEL'?Number.isSafeInteger(p.data?.expectedRevision)&&typeof p.data?.reason==='string':
    op==='SUGGESTION_ISSUE'?consDraftIssueEnabled()&&Number.isSafeInteger(p.data?.expectedRevision)&&typeof p.data?.colourCode==='string'&&typeof p.data?.mainPainterId==='string':
    op==='SUGGESTION_RETURN'&&typeof p.data?.reservationId==='string'&&Number.isFinite(p.data?.quantity)&&typeof p.data?.reason==='string');
 if(p.owner!==d.owner||p.jobCard!==d.jobNo||typeof p.requestId!=='string'||!p.requestId||!valid)throw Error('Saved reservation receipt requires review');
 return p;
}
function consDraftApply(d,remote){
 if(!remote||remote.jobCard!==d.jobNo||!Number.isSafeInteger(remote.revision)||!Array.isArray(remote.lines))
  throw Error('Server draft not confirmed');
 d.revision=remote.revision;d.published=!!(remote.publishedAt||remote.issuedAt);d.issued=!!remote.issuedAt;
 d.lines=remote.lines.map(l=>({materialId:l.materialId,brandId:l.brandId,quantity:Number(l.quantity),
   reservationId:l.reservationId,returnedQuantity:Number(l.returnedQuantity||0),
   remainingIssuedQuantity:Number(l.remainingIssuedQuantity||0)}));
 d.changed=false;d.loaded=true;
}
async function consDraftLoad(){
 const d=draft;if(!consDraftPilot()||d.type!=='issued'||!d.jc||d.busy)return;
 d.jobNo=String(d.jc.job.no).trim().toUpperCase();d.owner=consDraftOwner();d.token=consDraftToken();
 d.statusNode=document.getElementById('consDraftSaveStatus');if(!d.statusNode)return;
 d.loaded=false;d.blocked=false;d.published=false;d.issued=false;d.busy=true;d.lines=[];d.pending=null;d.changed=false;
 consRenderRows();consDraftStatus(d,'Loading saved reservation…');consDraftRefresh();
 try{
  if(!d.token||!String(me?.id||''))throw Error('Sign in to load reservation');
  d.pending=consDraftReadPending(d);
  if(d.pending){
   // A prior timeout may have committed. Recover the exact saved request, not
   // a second draft with a new request ID or a newer server revision.
   if(!d.pending.operation||d.pending.operation==='SUGGESTION_SAVE')d.lines=d.pending.data.lines.map(l=>({...l}));
   d.loaded=true;
   consDraftStatus(d,'Previous request unconfirmed. Retry the exact request to reconcile stock.');
  }else{
   const result=await consPurchaseApi({operation:'SUGGESTION_GET',jobCard:d.jobNo});
   if(!consDraftCurrent(d))return;
   if(!result?.ok)throw Error(result?.code||'Draft unavailable');
   consDraftApply(d,result.draft);
   consDraftStatus(d,d.issued?'Materials physically issued.':d.published?'Published. Stock reserved until physical issue.':d.revision?'Saved reservation loaded.':'No saved reservation. Add materials and save draft.');
  }
 }catch(e){if(consDraftCurrent(d)){d.blocked=true;consDraftStatus(d,String(e.message||e));}}
 finally{d.busy=false;if(consDraftCurrent(d)){consRenderRows();consDraftRefresh();}}
}
window.consReloadSuggestionDraft=function(){
 if(!consDraftPilot()||draft.pending||draft.busy)return;
 if(draft.changed&&!confirm('Discard unsaved edits and reload the server reservation?'))return;
 return consDraftLoad();
};
window.consSaveSuggestionDraft=async function(){
 const d=draft;if(!consDraftPilot()||!consDraftCurrent(d)||!d.jc||!d.loaded||d.busy||d.blocked||d.published||(!d.pending&&!d.changed))return;
 if(d.pending?.operation&&d.pending.operation!=='SUGGESTION_SAVE')return;
 if(navigator.onLine===false){consDraftStatus(d,'Offline. No new reservation submitted.');return;}
 if(!d.pending&&!confirm(d.lines.length?'Save draft and reserve available stock now?':'Remove all saved draft reservations?'))return;
 let pending=d.pending,wasPending=!!pending;
 try{
  if(!pending){
   pending={owner:d.owner,jobCard:d.jobNo,requestId:'suggestion-'+Date.now()+'-'+Math.random().toString(36).slice(2),data:{expectedRevision:d.revision,lines:consDraftLines(d.lines)}};
   window.localStorage.setItem(consDraftKey(d.owner,d.jobNo),JSON.stringify(pending));
   if(consDraftReadPending(d)?.requestId!==pending.requestId)throw Error('Cannot preserve retry receipt');
   d.pending=pending;
  }
 }catch(e){consDraftStatus(d,String(e.message||e)+'. Nothing submitted.');return;}
 d.busy=true;consDraftRefresh();consDraftStatus(d,'Confirming reservation with server…');
 try{
  const response=await consPurchaseApi({operation:'SUGGESTION_SAVE',jobCard:pending.jobCard,requestId:pending.requestId,data:pending.data});
  if(!consDraftCurrent(d))return;
  if(!response?.ok){
   const code=response?.code||'stock_suggestion_unconfirmed';
   const rejected=['stock_invalid_suggestion','invalid_suggestion_draft','invalid_suggestion_line','invalid_suggestion_stock_pair','insufficient_stock','opening_stock_required','suggestion_revision_conflict','suggestion_job_unavailable','suggestion_legacy_review_required','suggestion_draft_published','stock_forbidden','stock_suggestion_not_enabled','stock_write_not_enabled'];
   if(!wasPending&&rejected.includes(code)){
    window.localStorage.removeItem(consDraftKey(d.owner,d.jobNo));d.pending=null;
    if(['suggestion_revision_conflict','suggestion_job_unavailable','suggestion_legacy_review_required','suggestion_draft_published'].includes(code)){d.loaded=false;d.blocked=true;}
    consDraftStatus(d,'Not saved: '+code+'. Review quantities or reload the saved draft.');return;
   }
   throw Error(code);
  }
  consDraftApply(d,response.draft);
  window.localStorage.removeItem(consDraftKey(d.owner,d.jobNo));d.pending=null;
  // A replay may confirm an older revision. Reload current server truth before
  // letting a user edit it again.
  d.busy=false;await consDraftLoad();
  if(consDraftCurrent(d)&&d.loaded&&!d.blocked)consDraftStatus(d,d.published?'Saved request confirmed. Current draft is published or issued.':'Draft saved. Available stock reserved; not published or issued.');
 }catch(e){if(consDraftCurrent(d))consDraftStatus(d,'Unconfirmed save: '+String(e.message||e)+'. Retry exact save.');}
 finally{d.busy=false;if(consDraftCurrent(d)){consRenderRows();consDraftRefresh();}}
};
// Lifecycle requests share the same durable per-job journal as draft saves.
// An uncertain publish or return cannot be replaced by another request.
async function consDraftLifecycleSend(operation,data){
 const d=draft;if(!consDraftLifecycle()||!consDraftCurrent(d)||!d.loaded||d.busy||d.blocked)return;
 if(navigator.onLine===false){consDraftStatus(d,'Offline. No new transaction submitted.');return;}
 let p=d.pending,wasPending=!!p;
 if(p&&p.operation!==operation)return;
 if(operation==='SUGGESTION_ISSUE'&&!consDraftIssueEnabled())return;
 try{
  if(!p){
   p={owner:d.owner,jobCard:d.jobNo,operation,requestId:'suggestion-'+Date.now()+'-'+Math.random().toString(36).slice(2),data};
   window.localStorage.setItem(consDraftKey(d.owner,d.jobNo),JSON.stringify(p));
   if(consDraftReadPending(d)?.requestId!==p.requestId)throw Error('Cannot preserve retry receipt');
   d.pending=p;
  }
 }catch(e){consDraftStatus(d,String(e.message||e)+'. Nothing submitted.');return;}
 d.busy=true;consDraftRefresh();consDraftStatus(d,'Confirming '+operation+' with server…');
 try{
  const response=await consPurchaseApi({operation:p.operation,jobCard:p.jobCard,requestId:p.requestId,data:p.data});
  if(!consDraftCurrent(d))return;
  if(!response?.ok){
   const code=response?.code||'stock_suggestion_unconfirmed';
   const rejected=['stock_invalid_suggestion','stock_invalid_suggestion_return','invalid_suggestion_return','return_exceeds_actual','piece_whole_required','suggestion_actual_review_required','suggestion_revision_conflict','suggestion_draft_published','suggestion_job_unavailable','suggestion_legacy_review_required','suggestion_reservation_conflict','stock_forbidden','stock_suggestion_not_enabled','stock_write_not_enabled','invalid_suggestion_cancel','invalid_suggestion_issue','invalid_main_painter','suggestion_workshop_revision_conflict','suggestion_issue_lines_mismatch','suggestion_workshop_commit_failed','suggestion_draft_not_published','suggestion_draft_issued'];
   if(!wasPending&&rejected.includes(code)){
    window.localStorage.removeItem(consDraftKey(d.owner,d.jobNo));d.pending=null;
    d.loaded=false;d.blocked=true;consDraftStatus(d,'Not saved: '+code+'. Reload saved materials.');return;
   }
   throw Error(code);
  }
  if(operation==='SUGGESTION_PUBLISH'){
   if(!response.draft?.publishedAt)throw Error('Publication not confirmed');
  }else if(operation==='SUGGESTION_CANCEL'){
   if(!response.draft?.cancelledAt||response.draft.jobCard!==d.jobNo||response.draft.lines?.length!==0)throw Error('Cancellation not confirmed');
  }else if(operation==='SUGGESTION_ISSUE'){
   if(response.receipt?.issue?.jobCard!==d.jobNo||
      response.receipt.issue.clientRequestId!=='suggestion-bridge:'+p.requestId||
      !response.receipt?.stock?.issuedAt||!Number.isSafeInteger(response.receipt.serverRevision))throw Error('Issue not confirmed');
   // Do not replay legacy save() after the server transaction.
   // Reload the authoritative snapshot if the app is clean, without uploading stale state.
   if(window.zukaitCloud?.ready&&!window.zukaitCloud.dirty&&typeof window.zukaitCloud.pull==='function'){
    try{await window.zukaitCloud.pull(true);}catch(e){console.warn('Issue saved; workshop refresh pending',e);}
   }
   if(!consDraftCurrent(d))return;
  }else if(!response.receipt||response.receipt.jobCard!==d.jobNo||response.receipt.reservationId!==p.data.reservationId)
   throw Error('Return not confirmed');
  window.localStorage.removeItem(consDraftKey(d.owner,d.jobNo));d.pending=null;
  d.busy=false;await consDraftLoad();
  if(consDraftCurrent(d)&&d.loaded&&!d.blocked)consDraftStatus(d,operation==='SUGGESTION_PUBLISH'?'Publication confirmed. Stock remains reserved until issue.':operation==='SUGGESTION_CANCEL'?'Reservation cancelled. Available stock restored.':operation==='SUGGESTION_ISSUE'?'Issue confirmed. Physical stock and Job Card material record saved.':'Return confirmed. Stock balance updated.');
 }catch(e){if(consDraftCurrent(d))consDraftStatus(d,'Unconfirmed transaction: '+String(e.message||e)+'. Retry exact request.');}
 finally{d.busy=false;if(consDraftCurrent(d)){consRenderRows();consDraftRefresh();}}
}
window.consCancelSuggestionDraft=function(){
 const d=draft;
 if(!consDraftLifecycle()||!consDraftCurrent(d)||!d.loaded||d.blocked||d.busy)return;
 if(d.pending?.operation==='SUGGESTION_CANCEL')return consDraftLifecycleSend('SUGGESTION_CANCEL');
 if(d.pending||d.changed||d.issued||!d.revision||!d.lines.length)return;
 const reason=prompt('Reason for cancelling this saved reservation');if(reason===null)return;
 if(reason.trim().length<5||reason.trim().length>240)return alert('Enter a cancellation reason (5–240 characters).');
 if(confirm('Cancel the saved material list and restore available stock?'))return consDraftLifecycleSend('SUGGESTION_CANCEL',{expectedRevision:d.revision,reason:reason.trim()});
};
window.consPublishSuggestionDraft=function(){
 const d=draft;
 if(d.pending?.operation==='SUGGESTION_PUBLISH')return consDraftLifecycleSend('SUGGESTION_PUBLISH');
 if(!consDraftLifecycle()||d.pending||d.changed||d.published||!d.revision||!d.lines.length)return;
 if(confirm('Publish this saved material list? Available stock will not be deducted again.'))return consDraftLifecycleSend('SUGGESTION_PUBLISH',{expectedRevision:d.revision});
};
window.consIssueSuggestionDraft=function(){
 const d=draft;
 if(!consDraftIssueEnabled()||!consDraftCurrent(d)||!d.loaded||d.blocked||d.busy)return;
 if(d.pending?.operation==='SUGGESTION_ISSUE')return consDraftLifecycleSend('SUGGESTION_ISSUE');
 if(d.pending||!d.published||d.issued||!d.revision||!d.lines.length)return;
 const mainPainterId=String(document.getElementById('consPainter')?.value||d.jc?.painters?.[0]?.id||'');
 const colourCode=String(document.getElementById('consColour')?.value||'');
 if(!mainPainterId&&!confirm('No Main Painter selected. Issue materials with Main Painter unassigned?'))return;
 if(confirm('Confirm these materials are physically issued? Physical stock will reduce and the Job Card material list will be saved.'))
  return consDraftLifecycleSend('SUGGESTION_ISSUE',{expectedRevision:d.revision,colourCode,mainPainterId});
};
window.consReturnSuggestionLine=function(i){
 const d=draft,l=d.lines[i];
 if(!consDraftLifecycle()||!consDraftCurrent(d)||d.pending||!d.loaded||d.blocked||d.busy||!d.issued||!l?.reservationId||!(l.remainingIssuedQuantity>0))return;
 const raw=prompt('Quantity physically returned (maximum '+l.remainingIssuedQuantity+')');if(raw===null)return;
 const quantity=Number(raw),ticks=Math.round(quantity*10000);
 if(!Number.isSafeInteger(ticks)||ticks<=0||Math.abs(quantity*10000-ticks)>0.000001||quantity>l.remainingIssuedQuantity)return alert('Invalid return quantity');
 const reason=prompt('Reason for returning unused material');if(reason===null)return;
 if(reason.trim().length<5||reason.trim().length>240)return alert('Enter a return reason (5–240 characters).');
 if(confirm('Confirm these materials physically returned to stock?'))return consDraftLifecycleSend('SUGGESTION_RETURN',{reservationId:l.reservationId,quantity,reason:reason.trim()});
};
window.consRetrySuggestionLifecycle=function(){
 if(draft.pending?.operation==='SUGGESTION_RETURN')return consDraftLifecycleSend('SUGGESTION_RETURN');
};
window.openConsumablesEntry=function(type){
 if(!['Supervisor','Manager'].includes(role()))return;
 consCompactEntryStyle();
 const names={issued:'Suggested / Issued Materials',additional:'Additional Materials',actual:'Actual Materials'};
 if(type==='actual')return openConsumablesActual();
 if(type==='additional')return openConsumablesAdditional();
 draft={type,jc:null,lines:[]};
 const pilot=type==='issued'&&consDraftPilot();
 const actions=pilot?'<div id="consDraftSaveStatus" class="notice" role="status">QA only — select an open Job Card.</div><div class="cons-entry-actions"><button id="consDraftReloadBtn" class="secondary" onclick="consReloadSuggestionDraft()" disabled>RELOAD SAVED</button><button id="consDraftSaveBtn" class="green" onclick="consSaveSuggestionDraft()" disabled>SAVE DRAFT & RESERVE</button></div>'+(consDraftLifecycle()?'<div class="cons-entry-actions"><button id="consDraftPublishBtn" class="blue" onclick="consPublishSuggestionDraft()" disabled>PUBLISH MATERIALS</button></div>'+(consDraftIssueEnabled()?'<div class="cons-entry-actions"><button id="consDraftIssueBtn" class="green" onclick="consIssueSuggestionDraft()" disabled>ISSUE MATERIALS</button></div>':'')+'<div id="consDraftReturnActions"></div>':''):'<div class="cons-entry-actions"><button class="secondary" onclick="openPaintingConsumables()">← BACK</button><button id="consFinishBtn" class="green" onclick="consFinishIssue()" disabled>FINISH</button></div>';
 modal(names[type]||'Painting Consumables','<div class="cons-entry-shell">'+entryHeader(type)+lineEditor()+actions+'</div>');
};
window.consFindJC=function(type,showAll){
 const input=document.getElementById('consJc'),box=document.getElementById('consJcResults');if(!input||!box)return;
 const q=input.value||'';if(!q&&!showAll){box.innerHTML='';box.classList?.add?.('hidden');return}
 box.innerHTML=consJobResults(q,'consSelectJC',type||'');box.dataset.type=type||'';box.classList?.remove?.('hidden');
};
window.consSelectJC=function(no){
 const input=document.getElementById('consJc'),box=document.getElementById('consJcResults');if(input)input.value=no;
 const type=box?.dataset?.type||draft.type||'issued';if(box){box.innerHTML='';box.classList?.add?.('hidden')}
 consLoadJC(type);
};
window.consLoadJC=function(type){
 const el=document.getElementById('consJc'),d=jcData(el?.value),v=document.getElementById('consVehicle'),colour=document.getElementById('consColour'),p=document.getElementById('consPainter'),sup=document.getElementById('consSupervisor'),note=document.getElementById('consJcNote'),details=document.getElementById('consVehicleDetails');
 if(type==='issued'&&consDraftPilot()){
  if(draft.busy){if(el)el.value=draft.jc?.job?.no||'';return;}
  if(draft.changed&&!draft.pending&&!confirm('Discard unsaved material edits?')){if(el)el.value=draft.jc?.job?.no||'';return;}
  draft={type:'issued',jc:d,lines:[]};
 }
 draft.jc=d;
 if(type==='additional'){
  const workspace=document.getElementById('consAdditionalWorkspace'),context=document.getElementById('consAdditionalContext');
  const base=d?consBaseIssued(d.job.no):null;draft.additionalBase=base;
  if(!d||!base){if(workspace)workspace.classList?.add?.('hidden');if(details)details.innerHTML='';if(context)context.innerHTML='';if(note)note.textContent=d?'Create Suggested / Issued materials first for this Job Card.':(el?.value?'Select a Job Card from the search results.':'');consRefreshIssueFinishState();return}
  if(details)details.innerHTML=consVehicleDetails(d,base.colourCode||'');
  const pname=(users||[]).find(x=>x.id===base.mainPainterId)?.name||base.mainPainterId||'—',sname=(users||[]).find(x=>x.id===base.allottedSupervisorId)?.name||base.allottedSupervisorId||'—';
  if(context)context.innerHTML='<b>ADDING EXTRA MATERIALS TO JC '+esc(d.job.no)+'</b><small>'+esc(d.vehicle||d.job.vehicle||'Vehicle')+' · Colour '+esc(base.colourCode||'—')+'</small><small>Painter '+esc(pname)+' · Supervisor '+esc(sname)+'</small>';
  if(workspace)workspace.classList?.remove?.('hidden');const lockedActual=C().ensureState(state).actuals.some(x=>!x.voided&&x.locked&&String(x.jobCard).toUpperCase()===String(d.job.no).toUpperCase());if(note)note.innerHTML=lockedActual?'Final Actual Materials are locked. '+(role()==='Manager'?'<button type="button" class="blue" onclick="consHistoryOpenForJob('+esc(JSON.stringify(d.job.no))+')">FIND & REOPEN FINAL ACTUAL</button>':'Ask a Manager to reopen Actual Materials.'):'Add only the extra materials required for this Job Card.';consRefreshIssueFinishState();return
 }
 if(!d){if(v)v.value='';if(p)p.innerHTML='<option value="">Select painter</option>';if(sup)sup.value=me?.name||me?.id||'';if(details)details.innerHTML='';if(note)note.textContent=el?.value?'Select a Job Card from the search results.':'';consRefreshIssueFinishState();return}
 if(details)details.innerHTML=consVehicleDetails(d,document.getElementById('consColour')?.value||'');
 if(v)v.value=d.vehicle||'';
 if(sup){const su=(users||[]).find(x=>x.id===d.supervisorId);sup.value=su?.name||d.supervisorId||me?.name||me?.id||'';}
 if(p){p.innerHTML=(d.painters.length>1?'<option value="">Choose Main Painter</option>':'')+d.painters.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');if(d.painters.length===1)p.value=d.painters[0].id}
 if(note)note.textContent=d.painters.length?'Job Card loaded.':'No Painter is assigned to this Job Card. You can save materials now and assign the Main Painter later.';
 if(type==='issued'&&consDraftPilot())return consDraftLoad();
 consRefreshIssueFinishState();
};
window.consFilterBrands=function(){
 const c=C().ensureState(state),mid=document.getElementById('consMaterial')?.value,sel=document.getElementById('consBrand');if(!sel)return;
 const ids=new Set(c.prices.filter(p=>!p.voided&&p.materialId===mid).map(p=>p.brandId));
 const brands=c.brands.filter(b=>b.active!==false&&ids.has(b.id));
 sel.innerHTML='<option value="">Brand</option>'+brands.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.name)+'</option>').join('');if(brands.length===1)sel.value=brands[0].id;
 const m=c.materials.find(x=>x.id===mid),q=document.getElementById('consQty');if(q)q.placeholder=m?.unit?'Quantity ('+m.unit+')':'Quantity';
};
window.consRefreshIssueFinishState=function(){if(consDraftRefresh())return false;const btn=document.getElementById('consFinishBtn');if(!btn)return false;const locked=draft.type==='additional'&&draft.jc&&C().ensureState(state).actuals.some(x=>!x.voided&&x.locked&&String(x.jobCard).toUpperCase()===String(draft.jc.job.no).toUpperCase());const ready=!!(draft.jc&&draft.lines.length&&!locked);btn.disabled=!ready;if(btn.style){btn.style.backgroundColor=ready?'#166534':'';btn.style.color=ready?'#ffffff':'';btn.style.fontWeight='900';}btn.title=locked?'Manager must reopen finalized Actual Materials before Additional can be saved':(ready?'Finish and save materials':'Select a Job Card and add at least one material');return ready};
window.consAddLine=function(){
 if(!consDraftCanEdit())return;
 if(!draft.jc)return alert('Load a valid Job Card first.');
 const mid=document.getElementById('consMaterial')?.value,bid=document.getElementById('consBrand')?.value,q=Number(document.getElementById('consQty')?.value);
 if(!mid||!bid||!Number.isFinite(q)||!(q>0))return alert('Select Material, Brand and enter Quantity.');
 const cc=C().ensureState(state),m=cc.materials.find(x=>String(x.id)===String(mid)&&x.active!==false),b=cc.brands.find(x=>String(x.id)===String(bid)&&x.active!==false);
 if(!m||!b)return alert('Selected Material / Brand is no longer available. Select it again.');
 if(m.department==='Mechanical')return alert('This item belongs to Mechanical. Select a Paint or Shared item.');
 draft.lines.push({materialId:m.id,brandId:b.id,quantity:q});if(consDraftPilot()&&draft.type==='issued')draft.changed=true;consRenderRows();consRefreshIssueFinishState();
 document.getElementById('consQty').value='';const ms=document.getElementById('consMaterialSearch'),mi=document.getElementById('consMaterial'),bi=document.getElementById('consBrand'),sel=document.getElementById('consMaterialSelected');if(ms)ms.value='';if(mi)mi.value='';if(bi)bi.value='';if(sel)sel.classList.add('hidden');
};
window.consRemoveLine=function(i){if(!consDraftCanEdit())return;draft.lines.splice(i,1);if(consDraftPilot()&&draft.type==='issued')draft.changed=true;consRenderRows();consRefreshIssueFinishState()};
window.consEditLine=function(i){if(!consDraftCanEdit())return;const l=draft.lines[i];if(!l)return;const c=C().ensureState(state),m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{},v=prompt((m.name||'Material')+' / '+(b.name||'Brand')+' quantity ('+(m.unit||'unit')+')',String(l.quantity));if(v===null)return;const q=Number(v);if(!Number.isFinite(q)||q<=0)return alert('Enter a valid quantity.');l.quantity=q;if(consDraftPilot()&&draft.type==='issued')draft.changed=true;consRenderRows()};
window.consRenderRows=function(){
 const out=document.getElementById('consDraftRows');if(!out)return;const c=C().ensureState(state),at=Date.now();let totalMills=0,missing=0;
 const rows=draft.lines.map((l,i)=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{},price=C().priceAt(state,l.materialId,l.brandId,at),rate=Number(price?.pricePerUnit),known=!!price&&price.pricePerUnit!==null&&price.pricePerUnit!==''&&typeof price.pricePerUnit!=='boolean'&&Number.isFinite(rate)&&rate>=0,mills=known?Math.round(Number(l.quantity)*rate*1000):null;
  if(mills===null)missing++;else totalMills+=mills;
  return '<div class="cons-entry-line-card"><div><b>'+esc(m.name||'')+'</b><span>'+esc(b.name||'')+'</span></div><div><small>QUANTITY</small><b>'+esc(l.quantity)+' '+esc(m.unit||'')+'</b><small>Unit price: '+(known?'OMR '+rate.toFixed(3):'Price pending')+'</small><b>Amount: '+(known?'OMR '+(mills/1000).toFixed(3):'Pending')+'</b></div><button class="secondary" onclick="consRemoveLine('+i+')">REMOVE</button></div>';
 }).join('');
 out.innerHTML=draft.lines.length?'<div class="cons-entry-line-cards">'+rows+'</div><div class="notice cons-issue-cost" role="status" aria-live="polite"><b>'+ (missing?'Priced subtotal':'Estimated issue total')+': OMR '+(totalMills/1000).toFixed(3)+'</b>'+(missing?'<p>'+missing+' material line(s) have no applicable price. Total cost is pending.</p>':'')+'<small>Cost preview at current material prices. Final consumption expense follows recorded actual usage. Adding or removing a line updates this estimate.</small></div>':'<div class="notice">No materials added yet.</div>';
 consRefreshIssueFinishState();
};
window.consFinishIssue=function(){
 if(consDraftPilot()&&draft.type==='issued')return alert('Use SAVE DRAFT & RESERVE. Publishing is not enabled in this QA pilot.');
 if(!draft.jc||!draft.lines.length)return alert('Load Job Card and add at least one material.');
 const base=draft.type==='additional'?(draft.additionalBase||consBaseIssued(draft.jc?.job?.no)):null;
 const painter=base?.mainPainterId||document.getElementById('consPainter')?.value||draft.jc?.painters?.[0]?.id;if(!painter&&draft.type==='additional')return alert('Suggested / Issued material record is required before adding Additional Materials.');
 if(!painter&&draft.type!=='additional'&&!confirm('No Main Painter is assigned to this Job Card. Save materials with Main Painter unassigned?'))return;
 const issueType=draft.type==='additional'?C().TYPES.ADDITIONAL:C().TYPES.ISSUED,dup=consRecentDuplicate(issueType,draft.jc.job.no,draft.lines);
 if(dup&&!confirm('Possible duplicate entry: the same materials and quantities were saved for this Job Card within the last 15 minutes. Continue anyway?'))return;
 if(!confirm('Finish and lock this material issue?'))return;
 try{
  draft.clientRequestId=draft.clientRequestId||('ui-'+Date.now()+'-'+Math.random().toString(36).slice(2,10));
  const x=C().issue(state,{clientRequestId:draft.clientRequestId,jobCard:draft.jc.job.no,vehicle:draft.jc.vehicle||'',colourCode:base?.colourCode||document.getElementById('consColour')?.value||'',mainPainterId:painter,allottedSupervisorId:base?.allottedSupervisorId||draft.jc.supervisorId||me?.id||'',lines:draft.lines},{id:me?.id||'',name:me?.name||me?.id||'',role:role()},issueType);
  if(typeof save==='function')save(); alert((draft.type==='additional'?'Additional':'Suggested / Issued')+' Materials saved and locked.'); openPaintingConsumables();
 }catch(e){alert(String(e?.message||e))}
};
// Stock-linked Actual Materials use server net-issued quantity and existing
// effective-date costing. Never call the legacy snapshot save for these jobs.
const consStockLinked=base=>typeof base?.id==='string'&&base.id.startsWith('stock-issued:');
const consStockActualCurrent=d=>draft===d&&d.owner===consDraftOwner()&&d.token===consDraftToken();
const consStockActualJournal=d=>consDraftKey(d.owner,d.jobNo);
function consStockActualPending(d){
 const raw=window.localStorage.getItem(consStockActualJournal(d));if(raw===null)return null;
 const p=JSON.parse(raw);
 if(p.owner!==d.owner||p.jobCard!==d.jobNo||p.operation!=='SUGGESTION_ACTUAL'||typeof p.requestId!=='string'||
    !Number.isSafeInteger(p.data?.actualAt)||!Array.isArray(p.data?.lines))throw Error('A prior stock transaction needs reconciliation first.');
 return p;
}
async function consLoadStockActual(d,base,existing){
 const out=document.getElementById('consActualRows'),note=document.getElementById('consActualNote'),fb=document.getElementById('consFinishActualBtn'),add=document.getElementById('consActualAdd');
 if(fb)fb.disabled=true;if(add)add.classList.add('hidden');
 d.stockLinked=true;d.jobNo=String(d.jc.job.no).trim().toUpperCase();d.owner=consDraftOwner();d.token=consDraftToken();
 if(!consDraftActualEnabled()){if(out)out.textContent='Stock-linked actual reconciliation is not enabled. Contact Manager.';return;}
 try{
  if(!d.token)throw Error('Sign in to load stock reconciliation.');
  d.stockPending=consStockActualPending(d);
  if(d.stockPending){
   if(out)out.textContent='Prior Actual Materials transaction unconfirmed. Retry the original request.';
   if(fb){fb.disabled=false;fb.textContent='RETRY ACTUAL';}
   return;
  }
  if(existing){if(out)out.textContent='Actual Materials already recorded. Quantity corrections require stock reconciliation by Manager.';return;}
  if(out)out.textContent='Loading physically issued and returned materials…';
  const r=await consPurchaseApi({operation:'SUGGESTION_GET',jobCard:d.jobNo});
  if(!consStockActualCurrent(d)||document.getElementById('consActualRows')!==out)return;
  if(!r?.ok||!r.draft?.issuedAt||r.draft.jobCard!==d.jobNo||!Array.isArray(r.draft.lines)||!r.draft.lines.length)throw Error(r?.code||'Issued stock not confirmed');
  d.lines=r.draft.lines.map(l=>({materialId:l.materialId,brandId:l.brandId,quantity:Number(l.remainingIssuedQuantity)}));
  if(d.lines.some(l=>!Number.isFinite(l.quantity)||l.quantity<0))throw Error('Invalid stock quantities');
  d.stockExpected=d.lines.map(l=>({...l}));
  if(note)note.textContent='Actual quantity must match physically issued minus returned. Record unused returns or additional physical issues before locking. Existing effective-date prices apply.';
  consRenderActualRows();if(fb)fb.disabled=false;
 }catch(e){if(consStockActualCurrent(d)&&document.getElementById('consActualRows')===out&&out)out.textContent=String(e.message||e);}
}
async function consSendStockActual(){
 const d=draft;if(!consDraftActualEnabled()||!d.stockLinked||!consStockActualCurrent(d)||d.stockBusy)return;
 if(navigator.onLine===false)return alert('Offline. No transaction submitted.');
 let p=d.stockPending,wasPending=!!p;
 try{
  if(!p){
   const actual=d.pendingActual;
   if(!actual||!Array.isArray(actual.lines)||!actual.lines.length)return alert('Review Actual Materials first.');
   p={operation:'SUGGESTION_ACTUAL',owner:d.owner,jobCard:d.jobNo,requestId:'suggestion-actual-'+Date.now()+'-'+Math.random().toString(36).slice(2),
      data:{actualAt:actual.actualAt,lines:actual.lines.map(l=>({materialId:l.materialId,brandId:l.brandId,quantity:l.quantity}))}};
   window.localStorage.setItem(consStockActualJournal(d),JSON.stringify(p));
   if(consStockActualPending(d)?.requestId!==p.requestId)throw Error('Cannot preserve retry receipt.');
   d.stockPending=p;
  }
 }catch(e){return alert(String(e.message||e)+'. Nothing submitted.');}
 d.stockBusy=true;
 try{
  const r=await consPurchaseApi({operation:p.operation,jobCard:p.jobCard,requestId:p.requestId,data:p.data});
  if(!consStockActualCurrent(d))return;
  if(!r?.ok){
   const code=r?.code||'stock_suggestion_unconfirmed';
   const rejected=['stock_invalid_suggestion_actual','invalid_suggestion_actual','suggestion_actual_quantity_mismatch','suggestion_actual_review_required',
     'suggestion_reservation_conflict','suggestion_workshop_revision_conflict','suggestion_workshop_commit_failed','suggestion_legacy_review_required',
     'price_not_found','actual_record_exists','no_issued_materials','stock_forbidden','stock_suggestion_not_enabled','stock_write_not_enabled'];
   if(!wasPending&&rejected.includes(code)){window.localStorage.removeItem(consStockActualJournal(d));d.stockPending=null;}
   throw Error(code);
  }
  if(r.receipt?.actual?.jobCard!==d.jobNo||r.receipt.actual.clientRequestId!=='suggestion-actual:'+p.requestId||
     !Number.isSafeInteger(r.receipt.serverRevision))throw Error('Actual transaction unconfirmed');
  window.localStorage.removeItem(consStockActualJournal(d));d.stockPending=null;
  const total=Number(r.receipt.actual.totalCost||0).toFixed(3);
  if(window.zukaitCloud?.ready&&!window.zukaitCloud.dirty&&typeof window.zukaitCloud.pull==='function'){
    try{await window.zukaitCloud.pull(true);}catch(e){console.warn('Actual saved; refresh pending',e);}
  }
  if(consStockActualCurrent(d)){alert('Actual Materials finished and locked. Total material cost: OMR '+total);openPaintingConsumables();}
 }catch(e){if(consStockActualCurrent(d))alert((d.stockPending?'Unconfirmed transaction. Retry exact request: ':'Not saved. Review and reload: ')+String(e.message||e));}
 finally{d.stockBusy=false;}
}
window.openConsumablesActual=async function(){
 if(!['Supervisor','Manager'].includes(role()))return;
 consCompactEntryStyle();
 if(navigator.onLine&&window.zukaitCloud?.syncNow){
  try{await window.zukaitCloud.syncNow()}catch(e){console.warn('Actual Materials refresh failed; using local cache',e)}
 }
 draft={type:'actual',jc:null,lines:[]};
 modal('Actual Materials','<div class="cons-entry-shell cons-actual-workspace"><div class="cons-jc-access"><label>Job Card Search<div class="cons-searchbar"><input id="consActualJc" placeholder="JC / Registration / Vehicle" autocomplete="off" oninput="consFindActualJC()"><button class="blue" type="button" onclick="consFindActualJC(true)">SEARCH</button></div></label><div id="consActualJcResults" class="cons-jc-results hidden"></div><div id="consActualVehicleDetails" class="cons-vehicle-sticky"></div></div><section class="cons-actual-assignment" aria-label="Assignment Details"><h3>Assignment Details</h3><div class="cons-entry-grid cons-entry-grid-compact cons-actual-assignment-grid"><label>Vehicle Details<input id="consActualVehicle" readonly></label><label>Colour Code<input id="consActualColour" readonly></label><label>Main Painter<input id="consActualPainter" readonly></label><label>Allotted Supervisor<input id="consActualSupervisor" readonly></label></div></section><div id="consActualNote" class="muted small"></div><div id="consActualAdd" class="hidden"></div><div id="consActualRows" class="notice">Search and select a Job Card to load Suggested + Additional materials.</div><div class="cons-entry-actions"><button class="secondary" onclick="openPaintingConsumables()">← BACK</button><button id="consFinishActualBtn" class="green" onclick="consFinishActual()" disabled>FINISH ACTUAL</button></div></div>','openPaintingConsumables()');
};
window.consFindActualJC=function(showAll){
 const input=document.getElementById('consActualJc'),box=document.getElementById('consActualJcResults');if(!input||!box)return;
 const q=input.value||'';if(!q&&!showAll){box.innerHTML='';box.classList?.add?.('hidden');return}
 box.innerHTML=consJobResults(q,'consSelectActualJC');box.classList?.remove?.('hidden');
};
window.consSelectActualJC=function(no){
 const input=document.getElementById('consActualJc'),box=document.getElementById('consActualJcResults');if(input)input.value=no;if(box){box.innerHTML='';box.classList?.add?.('hidden')}consLoadActual();
};
window.consLoadActual=function(){
 const no=document.getElementById('consActualJc')?.value||'',d=jcData(no),out=document.getElementById('consActualRows'),note=document.getElementById('consActualNote');
 draft={type:'actual',jc:d,lines:[]};
 const details=document.getElementById('consActualVehicleDetails');
 if(!d){const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=true;['consActualVehicle','consActualColour','consActualPainter','consActualSupervisor'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=''});if(details)details.innerHTML='';if(note)note.textContent='';if(out)out.innerHTML='<div class="notice">Search and select a Job Card to load Suggested + Additional materials.</div>';return}
 const c=C().ensureState(state),issued=c.issues.filter(x=>x.jobCard===d.job.no&&!x.voided),base=issued.find(x=>x.type===C().TYPES.ISSUED);
 if(details)details.innerHTML=consVehicleDetails(d,base?.colourCode||'');
 document.getElementById('consActualVehicle').value=d.vehicle||'';
 document.getElementById('consActualColour').value=base?.colourCode||'';
 const pu=(users||[]).find(x=>x.id===base?.mainPainterId),su=(users||[]).find(x=>x.id===base?.allottedSupervisorId);
 document.getElementById('consActualPainter').value=pu?.name||base?.mainPainterId||'';
 document.getElementById('consActualSupervisor').value=su?.name||base?.allottedSupervisorId||'';
 if(!base){const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=true;out.innerHTML='<div class="notice">No completed Suggested / Issued Materials found for this Job Card.</div>';return}
 const existing=c.actuals.find(x=>x.jobCard===d.job.no&&!x.voided),reopened=existing&&!existing.locked&&existing.managerReopen?existing:null;
 if(consStockLinked(base))return consLoadStockActual(draft,base,existing);
 if(existing&&!reopened){const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=true;out.innerHTML=existing.locked?'<div class="notice">Actual Materials are finalized and locked for this Job Card. '+(role()==='Manager'?'<button type="button" class="blue" onclick="consHistoryOpenForJob('+esc(JSON.stringify(d.job.no))+')">FIND & REOPEN ACTUAL</button>':'Ask a Manager to reopen if a correction is needed.')+'</div>':'<div class="notice">Actual Materials are unlocked but have no authorized reopen record. A Manager must review this record before finalization.</div>';return}
 if(reopened&&role()!=='Manager'){const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=true;out.innerHTML='<div class="notice">The Manager must review and re-finalize this reopened Actual record.</div>';return}
 const a=C().allowance(state,d.job.no),previous=new Map((reopened?.lines||[]).map(x=>[x.materialId+'|'+x.brandId,x]));
 // Preserve original actual quantities; new additional issue rows require explicit actual confirmation.
 draft.lines=a.map(({materialId,brandId,quantity})=>({materialId,brandId,quantity:previous.get(materialId+'|'+brandId)?.actualQuantity??(reopened?0:quantity)}));
 for(const old of reopened?.lines||[]){if(!a.some(x=>x.materialId===old.materialId&&x.brandId===old.brandId))draft.lines.push({materialId:old.materialId,brandId:old.brandId,quantity:Number(old.actualQuantity||0),actualOnly:true})}
 if(reopened)draft.actualAt=Number(reopened.actualAt)||Date.now();
 const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=!draft.lines.length;
 if(note){const additions=reopened?a.filter(x=>!previous.has(x.materialId+'|'+x.brandId)).map(x=>{const m=c.materials.find(m=>m.id===x.materialId)||{};return (m.name||'Material')+' ('+x.quantity+' '+(m.unit||'units')+' issued)' }):[];note.textContent=reopened?'Manager correction: original actual quantities and accounting date are preserved. '+(additions.length?'Newly issued: '+additions.join(', ')+'. Set actual used quantities before confirming and locking.':'Review quantities, then confirm and lock.'):'Suggested / issued quantity is shown for reference. Enter the quantity actually used; add a material below if it was used but not originally issued.';}
 const add=document.getElementById('consActualAdd');if(add){add.classList.remove('hidden');add.innerHTML='<button type="button" class="blue" onclick="consAddActualMaterial()">＋ ADD MATERIAL</button>'}
 consRenderActualRows();
};
window.consRenderActualRows=function(){
 const out=document.getElementById('consActualRows');if(!out)return;const c=C().ensureState(state);
 out.innerHTML=draft.lines.length?'<div class="cons-actual-line-cards" aria-label="Actual materials quantity entries">'+draft.lines.map((l,i)=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{},allow=C().allowance(state,draft.jc.job.no).find(a=>a.materialId===l.materialId&&a.brandId===l.brandId)?.quantity||0;return '<div class="cons-actual-line-card"><div class="cons-actual-line-name"><b>'+esc(m.name||'')+'</b><span>'+esc(b.name||'')+'</span></div><div class="cons-suggested-qty"><small>SUGGESTED QTY</small><b>'+esc(allow)+' '+esc(m.unit||'')+'</b></div><label class="cons-actual-entry">ACTUAL QTY<input class="cons-actual-qty" data-i="'+i+'" type="number" min="0" step="any" inputmode="decimal" value="'+esc(l.quantity)+'"><small>'+esc(m.unit||'')+'</small></label></div>'}).join('')+'</div>':'<div class="notice">No issued material lines found.</div>';
};
window.consAddActualMaterial=async function(){
 if(draft.stockLinked)return alert('Record additional physical materials before finalizing.');
 if(!draft.jc)return alert('Load a Job Card first.');const activeJob=draft.jc;let allowedPairs;try{if(window.zukaitStockPickerEnabled?.())allowedPairs=await window.zukaitStockPickerPairs('Painting')}catch{return alert('Paint materials could not be loaded. Try again.')}if(activeJob!==draft.jc)return;const c=C().ensureState(state),active=c.materials.filter(x=>x.active!==false&&x.department!=='Mechanical'&&(!allowedPairs||c.brands.some(b=>allowedPairs.has(JSON.stringify([x.id,b.id])))));const name=prompt('Material name to add (used but not in Suggested list):');if(name===null)return;const m=active.find(x=>String(x.name||'').trim().toLowerCase()===String(name).trim().toLowerCase());if(!m)return alert('Select an existing material name from Materials & Brands.');const bids=[...new Set(c.prices.filter(p=>!p.voided&&p.materialId===m.id).map(p=>p.brandId))],brands=c.brands.filter(b=>b.active!==false&&bids.includes(b.id)&&(!allowedPairs||allowedPairs.has(JSON.stringify([m.id,b.id]))));const bn=prompt('Brand: '+brands.map(b=>b.name).join(', '));if(bn===null)return;const b=brands.find(x=>String(x.name||'').trim().toLowerCase()===String(bn).trim().toLowerCase());if(!b)return alert('Enter a valid configured brand.');const q=Number(prompt('Actual quantity ('+(m.unit||'unit')+')','0'));if(!Number.isFinite(q)||q<=0)return alert('Enter a valid actual quantity.');const existing=draft.lines.find(x=>x.materialId===m.id&&x.brandId===b.id);if(existing)existing.quantity=Number(existing.quantity||0)+q;else draft.lines.push({materialId:m.id,brandId:b.id,quantity:q,actualOnly:true});consRenderActualRows();const fb=document.getElementById('consFinishActualBtn');if(fb)fb.disabled=!draft.lines.length;
};
window.consFinishActual=function(){
 if(draft.stockLinked&&draft.stockPending)return consSendStockActual();
 if(draft.stockLinked&&!consDraftActualEnabled())return alert('Stock reconciliation is not enabled.');
 if(!draft.jc||!draft.lines.length)return alert('Load a Job Card with issued materials first.');
 const inputs=[...document.querySelectorAll('.cons-actual-qty')],lines=draft.lines.map((l,i)=>({...l,quantity:Number(inputs[i]?.value)}));
 if(lines.some(x=>!Number.isFinite(x.quantity)||x.quantity<0))return alert('Actual quantity must be zero or more.');
 if(draft.stockLinked&&(lines.length!==draft.stockExpected?.length||lines.some((l,i)=>l.quantity!==draft.stockExpected[i]?.quantity)))
  return alert('Actual quantities must match net issued stock. Record physical returns or additional materials first.');
 const at=Number(draft.actualAt)||Date.now(),c=C().ensureState(state);let total=0;
 const rows=lines.map((l,i)=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{},p=C().priceAt(state,l.materialId,l.brandId,at);if(!p)throw new Error('Price not found for '+(m.name||'material'));const cost=Math.round((l.quantity*p.pricePerUnit+Number.EPSILON)*1000)/1000;total+=cost;return '<div class="cons-review-card cons-actual-review-card"><div class="cons-actual-review-material"><b>'+esc(m.name||'')+'</b><span>Brand: '+esc(b.name||'')+'</span></div><div><small>ACTUAL QTY</small><b>'+esc(l.quantity)+' '+esc(m.unit||'')+'</b></div><div><small>PRICE / UNIT</small><b>OMR '+Number(p.pricePerUnit).toFixed(3)+'</b></div><div><small>COST</small><b>OMR '+cost.toFixed(3)+'</b></div></div>'}).join('');
 draft.pendingActual={jobCard:draft.jc.job.no,vehicle:draft.jc.vehicle||'',lines,actualAt:at,total};
 modal('Confirm Actual Materials','<div class="cons-confirm cons-confirm-redesign"><div class="cons-confirm-intro"><h3>FINAL CHECK BEFORE LOCKING</h3><div class="cons-confirm-jc-summary"><div><small>JOB CARD</small><b>'+esc(draft.jc.job.no)+'</b></div><div><small>VEHICLE</small><b>'+esc(formatVehicleName(draft.jc.vehicle)||'—')+'</b></div></div><p>Entered by: <b>'+esc(me?.name||me?.id||'—')+'</b></p></div><h3 class="cons-confirm-material-title">Actual Materials</h3><div class="cons-review-cards cons-actual-review-cards">'+rows+'</div><div class="cons-confirm-total"><span>Total Actual Material Cost</span><b>OMR '+total.toFixed(3)+'</b></div><p class="cons-lock-advisory">Review all quantities and costs before final confirmation and locking. Corrections after locking require Manager authorization.</p><div class="cons-entry-actions"><button class="secondary" onclick="consBackActualReview()">← BACK</button><button class="green" onclick="consConfirmFinishActual()">CONFIRM & LOCK</button></div></div>','consBackActualReview()');
};
window.consBackActualReview=function(){
 const p=draft.pendingActual;if(!p)return openConsumablesActual();
 if(draft.stockLinked){return openConsumablesActual().then(()=>{const el=document.getElementById('consActualJc');if(el)el.value=p.jobCard;return consLoadActual();});}
 openConsumablesActual();const el=document.getElementById('consActualJc');if(el)el.value=p.jobCard;consLoadActual();draft.lines=p.lines.map(x=>({...x}));draft.actualAt=p.actualAt;consRenderActualRows();
};
window.consConfirmFinishActual=function(){
 if(draft.stockLinked)return consSendStockActual();
 const p=draft.pendingActual;if(!p||!p.lines?.length)return alert('Actual Materials review expired. Reopen the Job Card and try again.');
 try{
  draft.clientRequestId=draft.clientRequestId||('ui-'+Date.now()+'-'+Math.random().toString(36).slice(2,10));
  const x=C().finishActual(state,{clientRequestId:draft.clientRequestId,jobCard:p.jobCard,lines:p.lines,actualAt:p.actualAt},{id:me?.id||'',name:me?.name||me?.id||'',role:role()});
  if(typeof save==='function')save();alert('Actual Materials finished and locked. Total material cost: OMR '+Number(x.totalCost||0).toFixed(3));openPaintingConsumables();
 }catch(e){alert(String(e?.message||e))}
};
let consPrintPriceMode='with',consSearchView='issued';
function consSearchListStyle(){
 if(document.getElementById('consSearchListStyle'))return;
 const s=document.createElement('style');s.id='consSearchListStyle';
 s.textContent='.cons-material-detail-window{width:min(1180px,96vw)!important;max-width:1180px!important;height:min(90vh,900px)!important;max-height:90vh!important}.cons-material-detail-window .qc-page,.cons-material-detail-window .cons-entry-shell{max-width:none!important}.cons-material-detail-head{display:flex;align-items:center;gap:14px;margin-bottom:10px}.cons-material-detail-head>div{display:grid;gap:2px}.cons-material-detail-head b{font-size:16px;color:#17304d}.cons-material-detail-head small{font-size:11px;color:#64748b}@media(max-width:600px){.cons-material-detail-window{width:96vw!important;height:92vh!important;max-height:92vh!important}.cons-material-detail-head{align-items:flex-start;flex-direction:column}}.cons-search-tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}.cons-search-tabs button{min-height:42px;border-radius:11px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:9px;line-height:1;font-weight:900}.cons-search-tabs button.active{background:#0f4c81;color:#fff;border-color:#0f4c81}.cons-search-view-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0 7px}.cons-search-view-title b{font-size:13px}.cons-search-view-title span{font-size:9px;font-weight:900;color:#64748b}.cons-search-table{overflow-x:auto}.cons-search-table table{min-width:620px}.cons-list-total{margin-top:10px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;text-align:right}.cons-list-total span,.cons-list-total b,.cons-list-total small{display:block}.cons-list-total span{font-size:9px;line-height:1;font-weight:900;color:#475569}.cons-list-total b{font-size:20px;margin-top:2px}.cons-list-total small{font-size:8px;color:#64748b;margin-top:2px}.cons-recent-head{display:flex;justify-content:space-between;align-items:center;margin:10px 0 5px;font-size:11px}.cons-recent-head small{color:#64748b}.cons-recent-list{display:grid;gap:4px;margin-bottom:10px}.cons-recent-row{display:grid!important;grid-template-columns:24% 44% 27% 5%;align-items:center;width:100%;min-height:34px!important;padding:5px 8px!important;border:1px solid #dbe4ee!important;border-radius:8px!important;background:#fff!important;color:#17304d!important;text-align:left!important;font-size:11px!important}.cons-recent-row b,.cons-recent-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cons-recent-row i{text-align:right;font-style:normal;font-size:16px}.cons-compact-list-row{grid-template-columns:24px minmax(0,.7fr) minmax(0,1.5fr) minmax(0,.8fr) auto!important;min-height:36px!important;padding:5px 7px!important;margin:2px 0!important;border-radius:9px!important;background:linear-gradient(145deg,#fff,#f7fafd)!important;box-shadow:0 1px 4px #17304d0d,inset 0 1px #fff!important;font-size:10px!important}.cons-row-no{display:grid!important;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-weight:900}@media(max-width:520px){.cons-compact-list-row{grid-template-columns:22px minmax(0,.72fr) minmax(0,1.5fr) auto!important}.cons-compact-list-row .cons-row-reg{display:none}}.cons-search-empty{padding:14px;border:1px dashed #cbd5e1;border-radius:12px;color:#64748b;text-align:center}.cons-add-badge{display:inline-block;margin-left:5px;padding:2px 5px;border-radius:999px;background:#fff3cd;color:#8a5a00;border:1px solid #f2d28f;font-size:8px;line-height:1;font-weight:1000;vertical-align:middle}.cons-price-choice button{background:#f8fafc!important;color:#334155!important;border:1px solid #cbd5e1!important}.cons-price-choice button.active{background:#1d4ed8!important;color:#fff!important;border-color:#1d4ed8!important;box-shadow:0 2px 6px #1d4ed833}.cons-price-choice button.active:before{content:\"✓ \";font-weight:1000}.cons-export-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}@media(max-width:520px){.cons-search-tabs{gap:6px}.cons-search-tabs button{min-height:40px;font-size:9px}.cons-search-table table{min-width:560px}.cons-list-total{padding:9px 10px}.cons-list-total b{font-size:18px}.cons-export-actions{gap:6px}.cons-export-actions button{font-size:9px;min-height:40px;padding:8px}}';
 document.head.appendChild(s);
}
window.consSetPrintPriceMode=function(mode){
 consPrintPriceMode=mode==='without'?'without':'with';
 document.querySelectorAll?.('.cons-price-choice button').forEach?.(btn=>btn.classList?.toggle?.('active',btn.dataset.priceMode===consPrintPriceMode));
 return consPrintPriceMode;
};
window.consSetSearchView=function(mode){
 consSearchView=mode==='actual'?'actual':'issued';
 document.querySelectorAll?.('.cons-search-tabs button').forEach?.(btn=>btn.classList?.toggle?.('active',btn.dataset.searchView===consSearchView));
 if(document.getElementById('consSearchJc')?.value)consShowSearch();
 return consSearchView;
};
// Saved lists use creation time: a backdated costing date does not hide a newly saved record.
function consSavedTime(row){for(const value of [row.createdAt,row.actualAt]){const n=Number(value)||(typeof value==='string'&&value.trim()?Date.parse(value):0);if(Number.isFinite(n)&&n>0)return n}return 0}
let consSavedListType='issued';
window.consOpenNotificationMaterial=function(id){
 if(role()!=='Manager')return false;
 const c=C().ensureState(state),row=c.issues.find(x=>x.id===id&&!x.voided&&x.type===C().TYPES.ISSUED);
 if(!row){alert('This material list is no longer available.');return false}
 const job=(state.jobs||[]).find(x=>x.no===row.jobCard)||{};
 const body='<div class="cons-summary"><b>JC '+esc(row.jobCard)+'</b><span>'+esc(row.vehicle||job.vehicle||job.make||'')+'</span><span>Registration: '+esc(job.reg||job.registration||'—')+'</span><span>Colour: '+esc(row.colourCode||'—')+'</span><span>Supervisor: '+esc(row.createdByName||row.createdBy||'—')+'</span><span>'+esc(new Date(row.createdAt).toLocaleString())+'</span></div><div class="cons-table"><table><tr><th>No.</th><th>Material</th><th>Brand</th><th>Quantity</th><th>Unit</th></tr>'+(row.lines||[]).map((l,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(c.materials.find(m=>m.id===l.materialId)?.name||l.materialId)+'</td><td>'+esc(c.brands.find(b=>b.id===l.brandId)?.name||l.brandId)+'</td><td>'+esc(l.quantity)+'</td><td>'+esc(l.unit)+'</td></tr>').join('')+'</table></div>';
 modal('Paint Material List — Details',body,'zukaitNotificationCenter.open()');return true;
};
window.openConsumablesSavedList=async function(type,jobNo=''){
 if(!['Supervisor','Manager'].includes(role()))return;
 consSavedListType=type==='actual'?'actual':'issued';
 if(navigator.onLine&&window.zukaitCloud?.syncNow){try{await window.zukaitCloud.syncNow()}catch(e){console.warn('Saved material list refresh failed; using local cache',e)}}
 consSearchListStyle();
 const typeName=consSavedListType==='actual'?'Actual Materials':'Suggested / Issued Materials';
 if(jobNo)return window.consOpenSavedMaterial(jobNo);
 modal(typeName+' — List','<div class="cons-searchbar"><input id="consSavedQuery" placeholder="Job Card / Vehicle / Registration / Date" oninput="consRenderSavedList()"></div><p class="muted small">Newest saved records first</p><div id="consSavedRows"></div>',"openConsumablesEntry('"+consSavedListType+"')");
 consRenderSavedList();
};
window.consRenderSavedList=function(){
 const out=document.getElementById('consSavedRows');if(!out)return;
 const c=C().ensureState(state),type=consSavedListType,q=(document.getElementById('consSavedQuery')?.value||'').trim().toLowerCase();
 const rows=(type==='actual'?c.actuals:c.issues).filter(x=>x&&!x.voided&&x.jobCard&&(!x.department||x.department===C().DEPT)&&(type==='actual'||x.type===C().TYPES.ISSUED)).slice().sort((a,b)=>consSavedTime(b)-consSavedTime(a)||String(b.id||'').localeCompare(String(a.id||'')));
 const items=rows.map(row=>{const d=consMaterialListData(row.jobCard,row),at=consSavedTime(row),date=at?new Date(at).toLocaleString():'Date unavailable',vehicle=d.vehicle||'Vehicle',reg=d.job.reg||d.job.registration||'';return {row,date,vehicle,reg}}).filter(x=>!q||[x.row.jobCard,x.vehicle,x.reg,x.date].join(' ').toLowerCase().includes(q));
 const confirmed=window.zukaitCloud?.confirmedState;
 const palette=window.ZukaitPendingMaterials.colours;
 const legend=type==='issued'?'<div aria-label="Material status legend" style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">'+Object.entries(palette).map(([label,c])=>'<span style="padding:4px 8px;border-radius:6px;background:'+c.background+';border:1px solid '+c.border+';color:'+c.text+'">'+label+'</span>').join('')+'</div>':'';
 out.innerHTML=legend+(items.length?items.map((x,i)=>{
  const label=type==='issued'?(confirmed?window.ZukaitPendingMaterials.materialStatus(confirmed,x.row.jobCard):'UNCONFIRMED'):'';
  const style=palette[label];
  const row=consCompactListRow(i+1,'JC '+esc(x.row.jobCard),esc([x.vehicle,x.reg,x.date].filter(Boolean).join(' · ')),type==='actual'?'OMR '+Number(x.row.totalCost||0).toFixed(3):esc(label==="PENDING"?"UNCONFIRMED":label),"consOpenSavedMaterial(decodeURIComponent('"+esc(encodeURIComponent(x.row.jobCard).replace(/'/g,'%27'))+"'))");
  return style?row.replace('<button type="button"','<button style="background:'+style.background+';border:1px solid '+style.border+';color:'+style.text+'" type="button"').replace('<span class="zukait-compact-list-tail">','<span style="color:'+style.text+'" class="zukait-compact-list-tail">'):row;
 }).join(''):'<div class="notice">No '+(q?'matching':'saved')+' material lists.</div>');
};
window.consOpenSavedMaterial=function(no){
 if(!['Supervisor','Manager'].includes(role()))return;
 consSearchView=consSavedListType;consSearchListStyle();
 modal((consSavedListType==='actual'?'Actual Materials':'Suggested / Issued Materials')+' — Details','<input id="consSearchJc" type="hidden" value="'+esc(no)+'"><div id="consSearchResult"></div>',"openConsumablesSavedList('"+consSavedListType+"')");
 const el=document.getElementById('consSearchJc');if(el)el.value=no;consShowSearch(no);
};
window.openConsumablesSearch=async function(){
 if(!['Supervisor','Manager'].includes(role()))return;
 if(navigator.onLine&&window.zukaitCloud?.syncNow){
  try{await window.zukaitCloud.syncNow()}catch(e){console.warn('Consumables search refresh failed; using local cache',e)}
 }
 consSearchListStyle();
 modal('Search Material List','<div class="cons-subnav"><button class="secondary" type="button" onclick="openPaintingConsumables()">← BACK TO CONSUMABLES</button><button class="blue" type="button" onclick="consOpenPaintReport()">PAINT REPORT</button></div><div class="cons-entry-shell"><div class="cons-searchbar"><input id="consSearchJc" placeholder="Search Job Card No." oninput="consShowSearch()"><button class="blue" onclick="consShowSearch()">SEARCH</button></div><div class="cons-search-tabs"><button type="button" data-search-view="issued" class="'+(consSearchView==='issued'?'active':'')+'" onclick="consSetSearchView(\'issued\')">SUGGESTED / ISSUED</button><button type="button" data-search-view="actual" class="'+(consSearchView==='actual'?'active':'')+'" onclick="consSetSearchView(\'actual\')">ACTUAL MATERIALS</button></div><div class="cons-recent-head"><b>RECENT MATERIAL LISTS</b><small>JC | Vehicle | Registration</small></div><div class="cons-recent-list">'+consRecentMaterialLists()+'</div><div id="consSearchResult" class="notice">Enter a Job Card number to view the selected material list.</div></div>');
};
window.consShowSearch=function(exactJobCard){
 const raw=document.getElementById('consSearchJc')?.value||'',out=document.getElementById('consSearchResult');if(!out)return;
 const c=C().ensureState(state),q=String(raw).trim().toLowerCase();
 let d=jcData(raw);
 if(exactJobCard){const hit=[...c.issues,...c.actuals].find(x=>x&&!x.voided&&String(x.jobCard||'').toUpperCase()===String(exactJobCard).toUpperCase());if(!hit){out.innerHTML='<div class="notice">Material list not found.</div>';return}d=consMaterialListData(exactJobCard,hit)}
 if(!d&&q){
  const recent=[...c.issues,...c.actuals].filter(x=>x&&!x.voided).sort((a,b)=>(Number(b.createdAt||b.actualAt)||0)-(Number(a.createdAt||a.actualAt)||0));
  const hit=recent.find(x=>{const j=(state.jobs||[]).find(v=>String(v.no||'').toUpperCase()===String(x.jobCard||'').toUpperCase())||{};return [x.jobCard,x.vehicle,j.reg,j.registration,j.vehicle,j.make,j.model,j.year,j.modelYear].filter(Boolean).join(' ').toLowerCase().includes(q)});
  if(hit)d=consMaterialListData(hit.jobCard,hit);
 }
 if(!d){out.innerHTML='<div class="notice">Material list not found.</div>';return}
 const jc=String(d.job.no||'').toUpperCase(),issues=c.issues.filter(x=>String(x.jobCard||'').toUpperCase()===jc&&!x.voided),base=issues.find(x=>x.type===C().TYPES.ISSUED),adds=issues.filter(x=>x.type===C().TYPES.ADDITIONAL),actual=c.actuals.find(x=>String(x.jobCard||'').toUpperCase()===jc&&!x.voided),allow=C().allowance(state,jc);
 const u=id=>(users||[]).find(x=>x.id===id)?.name||id||'—',mat=id=>c.materials.find(x=>x.id===id)||{},brand=id=>c.brands.find(x=>x.id===id)||{},priceAt=(mid,bid,at)=>C().priceAt(state,mid,bid,Number(at)||Date.now());
 const common='<div class="cons-summary"><b>JC '+esc(d.job.no)+'</b><span>'+esc(formatVehicleName(d.job.vehicle)||'—')+'</span><span>Colour: '+esc(base?.colourCode||'—')+'</span><span>Main Painter: '+esc(u(base?.mainPainterId))+'</span><span>Allotted Supervisor: '+esc(u(base?.allottedSupervisorId))+'</span>'+(consSearchView==='issued'?'<span>Issued Entered By: '+esc(base?.createdByName||u(base?.createdBy))+(base?.createdAt?' · '+esc(new Date(base.createdAt).toLocaleString()):'')+'</span>':'<span>Actual Entered By: '+esc(actual?.createdByName||u(actual?.createdBy))+(actual?.createdAt?' · '+esc(new Date(actual.createdAt).toLocaleString()):'')+'</span>')+'</div>';
 let content='',total=0;
 if(consSearchView==='issued'){
  const combined=[];
  if(base)(base.lines||[]).forEach(l=>combined.push({line:l,additional:false,at:Number(base.createdAt)||Date.now()}));
  adds.forEach(x=>(x.lines||[]).forEach(l=>combined.push({line:l,additional:true,at:Number(x.createdAt)||Date.now()})));
  const rows=combined.map((entry,i)=>{
   const l=entry.line,m=mat(l.materialId),b=brand(l.brandId),p=priceAt(l.materialId,l.brandId,entry.at),qty=Number(l.quantity)||0,unitPrice=Number(p?.pricePerUnit)||0,cost=p?Math.round(qty*unitPrice*1000)/1000:null;
   total+=Number(cost)||0;
   return '<tr><td>'+(i+1)+'</td><td>'+esc(m.name||'')+(entry.additional?'<span class="cons-add-badge">ADD</span>':'')+'</td><td>'+esc(b.name||'')+'</td><td>'+esc(qty)+' '+esc(m.unit||'')+'</td><td class="cons-price-col">'+(p?unitPrice.toFixed(3):'—')+'</td><td class="cons-price-col">'+(cost===null?'—':cost.toFixed(3))+'</td></tr>';
  }).join('');
  content='<div class="cons-search-view-title"><b>SUGGESTED / ISSUED</b><span class="cons-cost-label">MATERIAL COST</span></div>'+(rows?'<div class="cons-table cons-search-table"><table><tr><th>No.</th><th>Material</th><th>Brand</th><th>Quantity</th><th class="cons-price-col">Price (OMR)</th><th class="cons-price-col">Material Cost (OMR)</th></tr>'+rows+'</table></div>':'<div class="cons-search-empty">No Suggested / Issued materials recorded.</div>')+(rows?'<div class="cons-list-total"><span>Total Material Cost (OMR)</span><b>'+total.toFixed(3)+'</b></div>':'');
 }else{
  const actualLines=actual?.lines||[];
  const rows=actualLines.map((l,i)=>{
   const m=mat(l.materialId),b=brand(l.brandId),qty=Number(l.actualQuantity??l.quantity)||0,unitPrice=Number(l.unitPriceSnapshot)||0,cost=Number.isFinite(Number(l.lineCost))?Number(l.lineCost):Math.round(qty*unitPrice*1000)/1000;
   total+=Number(cost)||0;
   return '<tr><td>'+(i+1)+'</td><td>'+esc(m.name||'')+'</td><td>'+esc(b.name||'')+'</td><td>'+esc(qty)+' '+esc(m.unit||'')+'</td><td class="cons-price-col">'+unitPrice.toFixed(3)+'</td><td class="cons-price-col">'+Number(cost).toFixed(3)+'</td></tr>';
  }).join('');
  if(actual&&Number.isFinite(Number(actual.totalCost)))total=Number(actual.totalCost);
  content='<div class="cons-search-view-title"><b>ACTUAL MATERIALS</b><span class="cons-cost-label">FINALIZED COST</span></div>'+(rows?'<div class="cons-table cons-search-table"><table><tr><th>No.</th><th>Material</th><th>Brand</th><th>Actual Quantity</th><th class="cons-price-col">Price (OMR)</th><th class="cons-price-col">Actual Cost (OMR)</th></tr>'+rows+'</table></div>':'<div class="cons-search-empty">No finalized Actual Materials recorded.</div>')+(rows?'<div class="cons-list-total"><span>Total Material Cost (OMR)</span><b>'+total.toFixed(3)+'</b></div>':'');
 }
 out.innerHTML=common+content+((role()==='Manager'||role()==='Supervisor')&&consSearchView==='issued'&&base?'<div class="cons-export-actions"><button class="amber" onclick="consManagerEditSuggested(\''+base.id+'\')">EDIT SUGGESTED MATERIALS</button></div>':'')+(role()==='Manager'&&consSearchView==='actual'&&actual?.locked?'<div class="cons-export-actions"><button class="amber" onclick="consManagerEditFinalActual(\''+actual.id+'\')">EDIT FINAL MATERIALS</button></div>':'')+(base?.correctedAt&&consSearchView==='issued'?'<div class="notice"><b>'+esc(base.correctedByRole||'Manager')+' corrected</b> · '+esc(new Date(base.correctedAt).toLocaleString())+(base.correctionReason?' · '+esc(base.correctionReason):'')+'</div>':'')+(actual?.correctedAt&&consSearchView==='actual'?'<div class="notice"><b>Manager corrected</b> · '+esc(new Date(actual.correctedAt).toLocaleString())+(actual.correctionReason?' · '+esc(actual.correctionReason):'')+'</div>':'')+'<div class="cons-print-price-box"><b>Price on Print / PDF</b><div class="cons-price-choice"><button type="button" data-price-mode="with" class="'+(consPrintPriceMode==='with'?'active':'')+'" onclick="consSetPrintPriceMode(\'with\')">WITH PRICE</button><button type="button" data-price-mode="without" class="'+(consPrintPriceMode==='without'?'active':'')+'" onclick="consSetPrintPriceMode(\'without\')">WITHOUT PRICE</button></div><small>Choose price visibility before printing this list.</small></div><div class="cons-export-actions"><button class="secondary" onclick="consPrintSearch()">PRINT / PDF</button><button class="green" onclick="consWhatsAppPdfSearch()">PDF → WHATSAPP</button><button class="blue" onclick="consShareSearch()">SHARE TEXT</button></div>';
};

window.consManagerEditSuggested=async function(id){
 if(role()!=='Manager'&&role()!=='Supervisor')return;const c=C().ensureState(state),row=c.issues.find(x=>x.id===id&&!x.voided&&x.type===C().TYPES.ISSUED);if(!row)return;
 let allowedPairs;
 if(window.zukaitStockPickerEnabled?.()){
   try{allowedPairs=await window.zukaitStockPickerPairs('Painting')}
   catch{return alert('Paint materials could not be loaded. Try again.')}
 }
 const pairs=allowedPairs?[...allowedPairs].map(pair=>JSON.parse(pair)):null;
 const materialIds=pairs?new Set(pairs.map(([mid])=>mid)):null;
 const brandIds=pairs?new Set(pairs.map(([,bid])=>bid)):null;
 const materialOptions=line=>c.materials.filter(x=>x.id===line.materialId||x.active!==false&&x.department!=='Mechanical'&&(!materialIds||materialIds.has(x.id)));
 const brandOptions=line=>c.brands.filter(x=>x.id===line.brandId||x.active!==false&&(!brandIds||brandIds.has(x.id)));
 const lineHtml=(row.lines||[]).map((l,i)=>'<div class="cons-review-card cons-manager-correct-row"><label><select class="cons-sug-mat" data-i="'+i+'">'+materialOptions(l).map(m=>'<option value="'+esc(m.id)+'" '+(m.id===l.materialId?'selected':'')+'>'+esc(m.name)+'</option>').join('')+'</select></label><label><small>BRAND</small><select class="cons-sug-brand" data-i="'+i+'">'+brandOptions(l).map(b=>'<option value="'+esc(b.id)+'" '+(b.id===l.brandId?'selected':'')+'>'+esc(b.name)+'</option>').join('')+'</select></label><label><small>QUANTITY</small><input class="cons-sug-qty" data-i="'+i+'" type="number" min="0.001" step="0.001" value="'+esc(Number(l.quantity||0))+'"></label><div><small>UNIT</small><b>'+esc(l.unit||'')+'</b></div></div>').join('');
 modal((role()==='Manager'?'Manager':'Supervisor')+' Correction — Suggested Materials',consVehicleDetails(jcData(row.jobCard),row.colourCode)+'<div class="notice"><b>Suggested / Issued material correction</b><br>Correct material, brand or quantity. Existing Actual Materials will not be silently changed.</div><label>Colour Code<input id="consSugColour" value="'+esc(row.colourCode||'')+'"></label><div class="cons-review-cards">'+lineHtml+'</div><label>Correction Reason (required)<input id="consSuggestedCorrectionReason" placeholder="Why is this correction required?"></label><div class="cons-export-actions"><button class="green" onclick="consManagerSaveSuggested(\''+row.id+'\')">SAVE CORRECTION</button></div>','openConsumablesSearch()');
};
window.consManagerSaveSuggested=async function(id){
 if(role()!=='Manager'&&role()!=='Supervisor')return;const c=C().ensureState(state),row=c.issues.find(x=>x.id===id&&!x.voided&&x.type===C().TYPES.ISSUED);if(!row)return;
 const reason=(document.getElementById('consSuggestedCorrectionReason')?.value||'').trim();if(!reason)return alert('Correction Reason is required.');
 const mats=[...document.querySelectorAll('.cons-sug-mat')],brands=[...document.querySelectorAll('.cons-sug-brand')],qty=[...document.querySelectorAll('.cons-sug-qty')];
 const lines=mats.map((m,i)=>({materialId:m.value,brandId:brands[i]?.value||'',quantity:Number(qty[i]?.value)}));
 if(lines.some(x=>!x.materialId||!x.brandId||!Number.isFinite(x.quantity)||x.quantity<=0))return alert('Check material, brand and quantity.');
 if(window.zukaitStockPickerEnabled?.()){
   let allowedPairs;
   try{allowedPairs=await window.zukaitStockPickerPairs('Painting')}
   catch{return alert('Paint materials could not be loaded. Try again.')}
   const invalid=lines.some((line,i)=>(line.materialId!==row.lines[i]?.materialId||line.brandId!==row.lines[i]?.brandId)
     &&!allowedPairs.has(JSON.stringify([line.materialId,line.brandId])));
   if(invalid)return alert('Choose a Paint or Shared material and brand.');
 }
 if(!confirm('Save '+role()+' correction to Suggested / Issued Materials? Old values will remain in audit history.'))return;
 try{
   C().managerCorrectIssue(state,id,{colourCode:(document.getElementById('consSugColour')?.value||'').trim(),lines},me,reason);
   save();alert('Suggested / Issued Materials corrected and audit history updated.');
   openConsumablesSavedList('issued',row.jobCard);
 }catch(e){alert(e.message)}
};
function consPrintableWindow(title,body){
 const w=window.zukaitOpenPrintPreview(title);if(!w)return null;
 w.document.write('<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>*{box-sizing:border-box}body{font-family:Arial,sans-serif;margin:0;padding:18px;color:#172033;background:#fff;line-height:1.35}h2{font-size:22px;line-height:1.2;margin:12px 0 16px}.cons-preview-nav{position:sticky;top:0;z-index:5;display:flex;gap:5px;align-items:center;background:#fff;padding:0 0 7px;margin-bottom:10px;border-bottom:1px solid #d7dde5}.cons-preview-nav button{width:auto;min-height:26px;font-size:9px;font-weight:800;padding:4px 8px;border-radius:7px;cursor:pointer;flex:0 0 auto}.cons-preview-back{border:1px solid #bfdbfe;background:#dbeafe;color:#1d4ed8}.cons-preview-close{border:1px solid #fecaca;background:#fee2e2;color:#b91c1c}.cons-preview-print{border:1px solid #bfdbfe;background:#dbeafe;color:#1d4ed8}.cons-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px;padding:12px;margin-bottom:14px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc}.cons-summary>*{min-width:0;overflow-wrap:anywhere}.cons-summary b{grid-column:1/-1;font-size:18px}.cons-summary span{display:block;font-size:12px}.cons-search-view-title{display:flex;justify-content:space-between;gap:10px;margin:10px 0 7px}.cons-search-view-title b{font-size:14px}.cons-search-view-title span{font-size:10px;font-weight:800;color:#64748b}.cons-table{width:100%;overflow-x:auto}.cons-table table,table{width:100%;border-collapse:collapse;table-layout:auto}th,td{border:1px solid #b9c2ce;padding:7px 8px;text-align:left;vertical-align:top;font-size:12px;overflow-wrap:anywhere}th{background:#f1f5f9;font-weight:800}.cons-list-total{margin-top:10px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;text-align:right}.cons-list-total span,.cons-list-total b,.cons-list-total small{display:block}.cons-list-total span{font-size:10px;font-weight:800}.cons-list-total b{font-size:20px}.cons-list-total small{font-size:9px;color:#64748b}.cons-add-history{display:grid;gap:8px;margin-top:12px}.cons-add-history>div{padding:10px;border:1px solid #d7dde5;border-radius:10px}.cons-export-actions,.cons-print-price-box{display:none!important}details{margin-top:12px}summary{font-weight:800}@media(max-width:520px){body{padding:14px}h2{font-size:20px}.cons-summary{grid-template-columns:1fr}.cons-summary b{grid-column:auto}.cons-table{overflow-x:auto}table{min-width:520px}th,td{font-size:11px;padding:6px}.cons-preview-nav button{width:auto}}@media print{@page{size:A4;margin:0}.cons-preview-nav{display:none!important}body{padding:10mm}.cons-summary{break-inside:avoid}.cons-table{overflow:visible}table{min-width:0!important;font-size:10px}th,td{font-size:10px;padding:5px}.cons-export-actions,.cons-print-price-box,button{display:none!important}}</style></head><body><div class="cons-preview-nav"><button class="cons-preview-back" type="button" onclick="try{if(window.opener&&!window.opener.closed){window.opener.focus();window.close();return}if(history.length>1){history.back();return}}catch(e){}location.href=\'about:blank\'">← BACK</button><button class="cons-preview-close" type="button" onclick="try{window.close()}catch(e){};setTimeout(function(){try{if(window.opener&&!window.opener.closed)window.opener.focus();else if(history.length>1)history.back();else location.href=\'about:blank\'}catch(e){location.href=\'about:blank\'}},80)">✕ CLOSE</button><button class="cons-preview-print" type="button" onclick="window.print()">PRINT / PDF</button></div>'+body+'</body></html>');
 w.document.close();return w;
}
function consStripSearchActions(copy){
 copy.querySelectorAll('.cons-export-actions,.cons-print-price-box,button').forEach(x=>x.remove());
 if(consPrintPriceMode==='without')copy.querySelectorAll('.cons-price-col,.cons-list-total,.cons-price-note,.cons-cost-label').forEach(x=>x.remove());
 copy.querySelectorAll('details').forEach(x=>x.open=true);
 return copy;
}
window.consPrintSearch=function(){
 const result=document.getElementById('consSearchResult');if(!result)return;
 const copy=consStripSearchActions(result.cloneNode(true)),label=consSearchView==='actual'?'Actual Materials':'Suggested / Issued';
 const w=consPrintableWindow('Painting Consumables — '+label,'<h2>Painting Consumables — '+esc(label)+'</h2>'+copy.innerHTML);if(!w)return alert('Allow pop-ups to open Print / PDF preview.');w.focus();
};
window.consWhatsAppPdfSearch=function(){
 const result=document.getElementById('consSearchResult');if(!result)return;
 const copy=consStripSearchActions(result.cloneNode(true)),label=consSearchView==='actual'?'Actual Materials':'Suggested / Issued',jc=String(document.getElementById('consSearchJc')?.value||'Material_List').trim().replace(/[^A-Za-z0-9_-]/g,'_');
 const html='<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Arial,sans-serif;color:#172033;padding:20px}h2{font-size:22px}.cons-summary{display:grid;gap:6px;padding:12px;border:1px solid #cbd5e1;border-radius:12px;margin-bottom:14px}.cons-summary b{font-size:18px}.cons-summary span{display:block}.cons-table{overflow:visible}table{width:100%;border-collapse:collapse}th,td{border:1px solid #b9c2ce;padding:6px;font-size:10px;text-align:left}.cons-list-total{margin-top:10px;text-align:right}.cons-list-total b{display:block;font-size:20px}.cons-add-history>div{padding:8px;border:1px solid #d7dde5;margin-top:6px}</style></head><body><h2>Painting Consumables — '+esc(label)+'</h2>'+copy.innerHTML+'</body></html>';
 if(window.AndroidBridge?.shareHtmlAsPdfWhatsApp){window.AndroidBridge.shareHtmlAsPdfWhatsApp(html,'Consumables_'+jc+'_'+(consSearchView==='actual'?'Actual':'Suggested_Issued')+'.pdf');return}
 alert('PDF to WhatsApp is available in the Android app. Use Print / PDF on web.');
};
window.consShareSearch=async function(){
 const result=document.getElementById('consSearchResult');if(!result)return;
 const copy=consStripSearchActions(result.cloneNode(true)),label=consSearchView==='actual'?'Actual Materials':'Suggested / Issued',text='ZUKAIT AUTO — Painting Consumables — '+label+'\n'+copy.innerText;
 if(navigator.share){try{await navigator.share({title:'Painting Consumables — '+label,text})}catch(e){}}
 else{try{await navigator.clipboard.writeText(text);alert('Material list copied. You can paste it into WhatsApp or another app.')}catch(e){alert('Share is not available on this device.')}}
};
window.openConsumablesManager=function(type){if(role()!=='Manager')return;if(type==='master')return consOpenMaster();if(type==='material')return consOpenMaterialSearch();if(type==='reports')return consOpenReports();if(type==='history')return consOpenHistory();modal('Manager Consumables','<div class="notice">Manager-only Consumables foundation is connected.</div>')};
window.consOpenMaster=function(preset='',section=''){
 if(role()!=='Manager')return;
 window.consNewItemDefaultDepartment=['Painting','Mechanical','Both'].includes(preset)?preset:'';
 const units=['Liter','kg','Piece'],cats=['Consumable','Paint'];
 const focused=section==='create'||section==='price';
 const pageTitle=section==='create'?'Create Material':section==='price'?'Brand & Price':'Materials & Brands';
 const intro=window.ZukaitStockCore.masterIntro(section);
 modal(pageTitle,
 '<div class="cons-subnav"><button class="secondary" type="button" onclick="openStockManagement()">← Stock Management</button></div>'+
 '<div id="consMasterWorkspace" class="cons-entry-shell'+(focused?' cons-master-focused cons-master-'+section:'')+'">'+
 (focused?'<div class="cons-master-intro">'+intro+'</div>':'')+
 window.ZukaitStockCore.masterCreateMarkup(units,cats)+
 '<section class="cons-master-form" aria-labelledby="cmPriceHeading"><h3 id="cmPriceHeading">Brand &amp; Price</h3>'+
 '<p class="notice">Previous effective-dated prices remain in history.</p>'+
 '<label class="cons-master-field">Search Material + Brand<input id="cmPairSearch" type="search" autocomplete="off" placeholder="Search material or brand" oninput="consMasterPairSearch()" onfocus="consMasterPairSearch()"></label><div id="cmPairResults" class="cons-material-results hidden"></div>'+
 (section==='price'?'<button class="cm-new-brand" type="button" onclick="consMasterNewPair()">＋ Add Brand &amp; Price</button><dialog id="cmPairEditor" aria-labelledby="cmPairEditorTitle"><div class="cm-editor-top"><h3 id="cmPairEditorTitle">Brand &amp; Price</h3><button type="button" onclick="consMasterCloseEditor()" aria-label="Close price editor">✕</button></div>':'')+
 '<label class="cons-master-field">Material<input id="cmMaterial" list="cmMaterialChoices" placeholder="Search material" autocomplete="off" oninput="consMasterSuggest();consMasterPairChanged()"></label><datalist id="cmMaterialChoices"></datalist>'+
 window.ZukaitStockCore.masterPriceFields(consOmanPriceDate())+
 (section==='price'?'<button class="cm-editor-cancel" type="button" onclick="consMasterCloseEditor()">Cancel</button></dialog>':'')+'</section>'+
 '<p id="cmSaveMessage" class="notice" role="status">Shared materials use one physical stock balance. Opening stock is entered only after a physical count.</p>'+
 '<h3 id="cmListHeading">Material &amp; Price List</h3><div class="cons-searchbar"><input id="cmListSearch" type="search" autocomplete="off" aria-label="Search material or brand" placeholder="Search material or brand..." oninput="consRenderMaster()"></div>'+
 '<div id="cmList"></div><button class="secondary" type="button" onclick="consPrintMaster()">PRINT / PDF PRICE LIST</button></div>',
 'openStockManagement()');
 const d=document.getElementById('cmNewDepartment');
 if(d)d.value=window.consNewItemDefaultDepartment;
 consRenderMaster();consMasterSuggest();
 // The Stock chooser offers separate Create Material and Brand & Price shortcuts.
 // Reuse the audited Manager Master, bringing the requested form into view.
 if(section==='create'||section==='price'){
  const heading=document.getElementById(section==='create'?'cmCreateHeading':'cmPriceHeading');
  if(window.matchMedia?.('(min-width:701px)')?.matches===true||section==='price')heading?.scrollIntoView?.({block:'nearest'});
  const input=document.getElementById(section==='create'?'cmNewMaterial':'cmPairSearch');
  if(window.matchMedia?.('(min-width:701px)')?.matches===true)input?.focus?.({preventScroll:true});
 }
};
window.consCreateMaterial=function(){
 if(role()!=='Manager')return;
 const name=String(document.getElementById('cmNewMaterial')?.value||'').trim(),
  unit=document.getElementById('cmNewUnit')?.value,
  category=document.getElementById('cmNewCategory')?.value||'Consumable',
  department=document.getElementById('cmNewDepartment')?.value||'';
 if(!name||!unit||!['Painting','Mechanical','Both'].includes(department))
  return alert('Enter a material name, unit and department.');
 if(category==='Paint'&&department!=='Painting')
  return alert('Paint category can only be assigned to Paint.');
 try{
  const c=C().ensureState(state),exists=c.materials.some(x=>x.active!==false&&String(x.name||'').trim().toLowerCase()===name.toLowerCase());
  if(exists)return alert('This material already exists. Add or update its price under Brand & Price.');
  C().addMaterial(state,{name,unit,category,department},{id:me?.id||'',role:'Manager'});
  if(typeof save==='function')save();
  const input=document.getElementById('cmNewMaterial');if(input)input.value='';
  const status=document.getElementById('cmSaveMessage');if(status)status.textContent='Material created without a price. Add a brand and price separately when ready.';
  consMasterSuggest();
 }catch(e){alert(String(e?.message||e))}
};
window.consMasterSuggest=function(){
 const c=C().ensureState(state),mi=document.getElementById('cmMaterial'),
  ml=document.getElementById('cmMaterialChoices'),bl=document.getElementById('cmBrandChoices');
 if(ml)ml.innerHTML=c.materials.filter(x=>x.active!==false)
  .sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{sensitivity:'base'}))
  .map(x=>'<option value="'+esc(x.name)+'"></option>').join('');
 const q=String(mi?.value||'').trim().toLowerCase(),
  m=c.materials.find(x=>x.active!==false&&String(x.name||'').trim().toLowerCase()===q);
 const brands=m?c.brands.filter(b=>b.active!==false&&c.prices.some(p=>!p.voided&&p.materialId===m.id&&p.brandId===b.id)):c.brands.filter(b=>b.active!==false);
 if(bl)bl.innerHTML=brands.map(b=>'<option value="'+esc(b.name)+'"></option>').join('');
};
function consMasterExactPair(){
 const c=C().ensureState(state),norm=v=>String(v||'').trim().toLowerCase();
 const mn=norm(document.getElementById('cmMaterial')?.value),bn=norm(document.getElementById('cmBrand')?.value);
 const materials=c.materials.filter(x=>x.active!==false&&norm(x.name)===mn),brands=c.brands.filter(x=>x.active!==false&&norm(x.name)===bn);
 const search=document.getElementById('cmPairSearch');
 const m=materials.find(x=>x.id===search?.dataset.mid)||(materials.length===1?materials[0]:null);
 const b=brands.find(x=>x.id===search?.dataset.bid)||(brands.length===1?brands[0]:null);
 return {c,m,b,ambiguous:materials.length>1&&!m||brands.length>1&&!b};
}
window.consMasterPairSearch=function(){
 const input=document.getElementById('cmPairSearch'),out=document.getElementById('cmPairResults');
 if(!input||!out)return;
 const c=C().ensureState(state),q=String(input.value||'').toLowerCase().trim().split(/\s+/).filter(Boolean);
 // Full list is already displayed below. Never show a duplicate list on empty search.
 if(!q.length){out.innerHTML='';out.classList.add('hidden');return}
 const materials=c.materials.filter(m=>m.active!==false),brands=c.brands.filter(b=>b.active!==false),rows=[],seen=new Set();
 for(const p of c.prices){
   if(!p||p.voided)continue;
   const m=materials.find(x=>x.id===p.materialId),b=brands.find(x=>x.id===p.brandId);
   if(!m||!b)continue;
   const key=JSON.stringify([m.id,b.id]);
   if(seen.has(key))continue;seen.add(key);
   if(!q.every(t=>(m.name+' '+b.name+' '+m.unit).toLowerCase().includes(t)))continue;
   rows.push({m,b,p:C().priceAt(state,m.id,b.id,Date.now())});
 }
 rows.sort((a,b)=>a.m.name.localeCompare(b.m.name)||a.b.name.localeCompare(b.b.name));
 out.innerHTML=(rows.length?'<div class="cm-pair-head" aria-hidden="true"><span>Material</span><span>Brand / Unit</span><span>OMR / Unit</span></div>':'')+ (rows.slice(0,50).map(({m,b,p})=>'<button type="button" class="cons-material-result cm-pair-row" data-mid="'+esc(m.id)+'" data-bid="'+esc(b.id)+'" onclick="consMasterSelectPair(this.dataset.mid,this.dataset.bid)"><b>'+esc(m.name)+'</b><span>'+esc(b.name)+' · '+esc(m.unit)+'</span><small>'+(p?'OMR '+Number(p.pricePerUnit).toFixed(3):'No effective price yet')+'</small></button>').join('')||'<div class="cons-jc-empty">No matching priced pair. Use Add Brand &amp; Price to enter a new brand.</div>')+(rows.length>50?'<div class="cm-pair-more">Showing 50 of '+rows.length+' results. Refine your search.</div>':'');
 out.classList.remove('hidden');
};
function consMasterOpenEditor(){
 const editor=document.getElementById('cmPairEditor');
 if(editor?.showModal&&!editor.open)editor.showModal();
}
window.consMasterCloseEditor=function(){
 const editor=document.getElementById('cmPairEditor');
 if(editor?.open)editor.close();
};
window.consMasterNewPair=function(){
 if(role()!=='Manager')return;
 const search=document.getElementById('cmPairSearch');
 if(search){search.value='';delete search.dataset.mid;delete search.dataset.bid}
 for(const id of ['cmMaterial','cmBrand','cmPrice']){const e=document.getElementById(id);if(e)e.value=''}
 const date=document.getElementById('cmDate');if(date)date.value=consOmanPriceDate();
 document.getElementById('cmPairResults')?.classList.add('hidden');
 consMasterSuggest();consMasterPairChanged();consMasterOpenEditor();
};
window.consMasterSelectPair=function(mid,bid){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false),b=c.brands.find(x=>x.id===bid&&x.active!==false);
 if(!m||!b)return;
 const input=document.getElementById('cmPairSearch');
 if(input){input.value=m.name+' · '+b.name;input.dataset.mid=m.id;input.dataset.bid=b.id}
 document.getElementById('cmMaterial').value=m.name;
 document.getElementById('cmBrand').value=b.name;
 document.getElementById('cmPairResults')?.classList.add('hidden');
 const date=document.getElementById('cmDate');if(date)date.value=consOmanPriceDate();
 consMasterSuggest();consMasterPairChanged();consMasterOpenEditor();
 if(!document.getElementById('cmPairEditor'))document.getElementById('cmPrice')?.scrollIntoView?.({block:'nearest'});
};
window.consMasterPairChanged=function(){
 const {m,b,ambiguous}=consMasterExactPair(),last=document.getElementById('cmLastPrice'),price=document.getElementById('cmPrice');
 const p=m&&b?C().priceAt(state,m.id,b.id,Date.now()):null;
 if(price)price.value=p?Number(p.pricePerUnit).toFixed(3):'';
 if(last)last.textContent=ambiguous?'Select the exact material and brand from search results.':p?'Last effective price: OMR '+Number(p.pricePerUnit).toFixed(3)+' / '+m.unit+' · From '+consOmanPriceDate(p.effectiveFrom):'New material / brand price. Enter the price per unit.';
};
window.consSaveMaster=function(){
 if(role()!=='Manager')return;
 const mn=String(document.getElementById('cmMaterial')?.value||'').trim(),
  bn=String(document.getElementById('cmBrand')?.value||'').trim(),
  rawPrice=String(document.getElementById('cmPrice')?.value||'').trim(),
  price=Number(rawPrice),date=document.getElementById('cmDate')?.value;
 if(!mn||!bn||!rawPrice||!Number.isFinite(price)||price<0||!date)
  return alert('Enter Material, Brand, Price and Effective From date.');
 const {c,m,b:existingBrand,ambiguous}=consMasterExactPair();
 if(ambiguous)return alert('Select the exact material and brand from search results.');
 if(!m)return alert('Create the material first, then add its Brand & Price here.');
 const reason=prompt('Reason for this price entry/change:');
 if(reason===null)return;
 if(!reason.trim())return alert('Reason is required for every price entry/change.');
 try{
  let b=existingBrand;
  const effective=new Date(date+'T00:00:00+04:00').getTime();
  if(!Number.isFinite(effective))return alert('Choose a valid effective date.');
  if(b&&c.prices.some(p=>!p.voided&&p.materialId===m.id&&p.brandId===b.id&&consOmanPriceDate(p.effectiveFrom)===date))return alert('A price period already exists on this Oman date. Review its price history before making a correction.');
  if(!b)b=C().addBrand(state,{name:bn},{id:me?.id||'',role:'Manager'});
  const hasLater=c.prices.some(p=>!p.voided&&p.materialId===m.id&&p.brandId===b.id&&p.effectiveFrom>effective);
  if(hasLater&&!confirm('This is a backdated price before a newer price period. Affected Actual costs will update from this date up to the next price period. Continue?'))return;
  C().setPrice(state,{materialId:m.id,brandId:b.id,pricePerUnit:price,effectiveFrom:effective,reason:reason.trim()},{id:me?.id||'',role:'Manager'});
  if(typeof save==='function')save();
  consMasterPairChanged();consMasterSuggest();consRenderMaster();
  const status=document.getElementById('cmSaveMessage');if(status)status.textContent='Brand price saved. Previous periods remain in price history.';
  window.consMasterCloseEditor?.();
 }catch(e){alert(String(e?.message||e))}
};
window.consRenderMaster=function(){
 const out=document.getElementById('cmList');if(!out)return;const c=C().ensureState(state),rows=[];
 c.materials.filter(x=>x.active!==false).forEach(m=>c.brands.filter(x=>x.active!==false).forEach(b=>{
  const ps=c.prices.filter(p=>p.materialId===m.id&&p.brandId===b.id&&!p.voided).sort((a,z)=>Number(z.effectiveFrom)-Number(a.effectiveFrom));if(ps.length)rows.push({m,b,p:C().priceAt(state,m.id,b.id,Date.now()),count:ps.length});
 }));
 rows.sort((a,b)=>a.m.name.localeCompare(b.m.name,undefined,{numeric:true,sensitivity:'base'})||a.b.name.localeCompare(b.b.name,undefined,{numeric:true,sensitivity:'base'}));
 const query=String(document.getElementById('cmListSearch')?.value||'').trim().toLocaleLowerCase();
 const filtered=query?rows.filter(r=>query.split(/\s+/).every(t=>(r.m.name+' '+r.b.name).toLocaleLowerCase().includes(t))):rows;
 out.innerHTML=filtered.length?'<div class="cons-table"><table><tr><th>No.</th><th>Material</th><th>Brand</th><th>Category</th><th>Used In</th><th>Unit</th><th>Price / Unit</th><th>Effective From</th><th>History</th><th>Action</th></tr>'+
 filtered.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.m.name)+'</td><td>'+esc(r.b.name)+'</td><td>'+esc(r.m.category||'Consumable')+'</td><td>'+esc(r.m.department==='Both'?'Shared':r.m.department==='Mechanical'?'Mechanical':'Paint')+'</td><td>'+esc(r.m.unit)+'</td><td>'+(r.p?'OMR '+Number(r.p.pricePerUnit).toFixed(3):'Not yet effective')+'</td><td>'+(r.p?esc(consOmanPriceDate(r.p.effectiveFrom)):'—')+'</td><td>'+r.count+'</td><td><button class="blue" type="button" data-mid="'+esc(r.m.id)+'" data-bid="'+esc(r.b.id)+'" onclick="consMasterSelectPair(this.dataset.mid,this.dataset.bid)">OPEN</button>'+(r.p?'<button class="secondary" type="button" data-mid="'+esc(r.m.id)+'" data-bid="'+esc(r.b.id)+'" data-pid="'+esc(r.p.id)+'" onclick="consEditMasterRow(this.dataset.mid,this.dataset.bid,this.dataset.pid)">EDIT</button>':'')+'<button class="green" type="button" data-mid="'+esc(r.m.id)+'" data-bid="'+esc(r.b.id)+'" onclick="consOpenPriceChange(this.dataset.mid,this.dataset.bid)">CHANGE PRICE</button></td></tr>').join('')+'</table></div>':'<div class="notice">'+(query?'No matching materials or brands.':'No material prices configured yet.')+'</div>';
};

function consOmanPriceDate(at=Date.now()){return new Date(Number(at)+4*3600000).toISOString().slice(0,10)}
window.consOpenPriceChange=function(mid,bid){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false),b=c.brands.find(x=>x.id===bid&&x.active!==false);
 if(!m||!b)return alert('Material or Brand record not found.');
 const current=C().priceAt(state,mid,bid,Date.now());
 modal('Change Material Price','<div class="cons-entry-shell"><div class="cons-summary"><b>'+esc(m.name)+' · '+esc(b.name)+'</b><span>Current price: '+(current?'OMR '+Number(current.pricePerUnit).toFixed(3):'Not configured')+' / '+esc(m.unit)+'</span></div><p class="notice">Set a new price from the selected date. Previous price periods are retained. Actual material costs from that date up to the next price period will be recalculated with an audit record.</p><label>New Price / '+esc(m.unit)+' (OMR)<input id="cmnPrice" type="number" min="0" step="0.001" inputmode="decimal" required></label><label>Effective From (Oman date)<input id="cmnDate" type="date" value="'+consOmanPriceDate()+'" required></label><label>Reason (required)<input id="cmnReason" maxlength="500" placeholder="Explain the new price"></label><div class="cons-entry-actions"><button class="green" type="button" onclick="consSaveNewPrice(\''+esc(mid)+'\',\''+esc(bid)+'\')">SAVE NEW PRICE</button><button class="secondary" type="button" onclick="consOpenMaster()">CANCEL</button></div></div>','consOpenMaster()');
};
window.consSaveNewPrice=function(mid,bid){
 if(role()!=='Manager')return;
 const val=id=>String(document.getElementById(id)?.value||'').trim(),raw=val('cmnPrice'),price=Number(raw),date=val('cmnDate'),reason=val('cmnReason'),effective=Date.parse(date+'T00:00:00+04:00');
 if(!raw||!Number.isFinite(price)||price<0||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(effective)||consOmanPriceDate(effective)!==date)return alert('Enter a valid new price and Effective From date.');
 if(!reason||reason.length>500)return alert('A reason is required (maximum 500 characters).');
 const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false),b=c.brands.find(x=>x.id===bid&&x.active!==false);
 if(!m||!b)return alert('Material or Brand record not found. Reopen the price change.');
 if(c.prices.some(x=>!x.voided&&x.materialId===mid&&x.brandId===bid&&consOmanPriceDate(x.effectiveFrom)===date))return alert('A price period already exists on this Oman date. Review its price history before making a correction.');
 const affected=c.actuals.filter(x=>!x.voided&&x.locked&&Number(x.actualAt)>=effective&&(x.lines||[]).some(l=>l.materialId===mid&&l.brandId===bid)&&!c.prices.some(p=>!p.voided&&p.materialId===mid&&p.brandId===bid&&Number(p.effectiveFrom)>effective&&Number(p.effectiveFrom)<=Number(x.actualAt))).length;
 if(!confirm('Set '+m.name+' / '+b.name+' to OMR '+price.toFixed(3)+' per '+m.unit+' from '+date+' (Oman)? '+affected+' Actual Materials record(s) will be recalculated. Earlier price periods remain unchanged.'))return;
 try{C().setPrice(state,{materialId:mid,brandId:bid,pricePerUnit:price,effectiveFrom:effective,reason},me);if(typeof save==='function')save();consOpenMaster()}catch(e){alert(String(e?.message||e))}
};

window.consEditMasterRow=function(mid,bid,pid){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false),b=c.brands.find(x=>x.id===bid&&x.active!==false),p=c.prices.find(x=>x.id===pid&&!x.voided&&x.materialId===mid&&x.brandId===bid);
 if(!m||!b||!p)return alert('Material, Brand or Price record not found.');
 const options=(items,current)=>items.map(x=>'<option value="'+esc(x)+'"'+(x===current?' selected':'')+'>'+esc(x)+'</option>').join('');
 const date=consOmanPriceDate(p.effectiveFrom);
 modal('Edit Material Row','<div class="cons-entry-shell"><div class="notice">Changes to a material name, unit or category apply to all brands using that material. Changes to a brand name apply wherever that brand is used. Historical transactions must stay intact. To start a new price period, cancel and choose CHANGE PRICE in Brands &amp; Price.</div><label>Material<input id="cmeName" value="'+esc(m.name)+'"></label><label>Brand<input id="cmeBrand" value="'+esc(b.name)+'"></label><label>Category<select id="cmeCategory">'+options(['Paint','Consumable'],m.category||'Consumable')+'</select></label><label>Unit<select id="cmeUnit">'+options(['Liter','kg','Piece'],m.unit)+'</select></label><label>Price / Unit (OMR)<input id="cmePrice" type="number" step="0.001" min="0" value="'+esc(Number(p.pricePerUnit).toFixed(3))+'"></label><label>Effective From<input id="cmeDate" type="date" value="'+date+'"></label><label>Reason (required)<input id="cmeReason" placeholder="Explain the correction"></label><div class="cons-entry-actions"><button class="green" onclick="consSaveMasterRow(\''+esc(mid)+'\',\''+esc(bid)+'\',\''+esc(pid)+'\')">SAVE CHANGES</button><button class="secondary" onclick="consOpenMaster()">CANCEL</button></div></div>','consOpenMaster()');
};
window.consSaveMasterRow=function(mid,bid,pid){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false),b=c.brands.find(x=>x.id===bid&&x.active!==false),p=c.prices.find(x=>x.id===pid&&!x.voided&&x.materialId===mid&&x.brandId===bid);
 if(!m||!b||!p)return alert('Row was changed or removed. Reopen the Material Master.');
 const val=id=>String(document.getElementById(id)?.value||'').trim();
 const name=val('cmeName'),brand=val('cmeBrand'),category=val('cmeCategory'),unit=val('cmeUnit'),rawPrice=val('cmePrice'),price=Number(rawPrice),rawDate=val('cmeDate'),originalDate=consOmanPriceDate(p.effectiveFrom),effective=rawDate===originalDate?Number(p.effectiveFrom):Date.parse(rawDate+'T00:00:00+04:00'),reason=val('cmeReason');
 if(!reason)return alert('Reason is required.');
 if(!name||!brand||!['Paint','Consumable'].includes(category)||!['Liter','kg','Piece'].includes(unit)||!rawPrice||!Number.isFinite(price)||price<0||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDate)||!Number.isFinite(effective)||consOmanPriceDate(effective)!==rawDate)return alert('Check all material fields.');
 if(c.materials.some(x=>x!==m&&x.active!==false&&x.name.trim().toLowerCase()===name.toLowerCase()))return alert('Duplicate material name.');
 if(c.brands.some(x=>x!==b&&x.active!==false&&x.name.trim().toLowerCase()===brand.toLowerCase()))return alert('Duplicate brand name.');
 const unitChanged=unit!==m.unit,dateChanged=rawDate!==originalDate,priceChanged=Math.round(price*1000)!==Math.round(Number(p.pricePerUnit)*1000);
 if(((dateChanged||priceChanged)&&C().activeInvoicePriceOwner(c,pid))||(unitChanged&&c.prices.some(x=>x.materialId===mid&&C().activeInvoicePriceOwner(c,x.id))))return alert('This price period is linked to an approved purchase invoice. Use Invoice History to reconcile it, or create a new effective price period.');
 if(unitChanged){
  const used=(c.issues||[]).some(x=>!x.voided&&(x.lines||[]).some(l=>l.materialId===mid))||(c.actuals||[]).some(x=>!x.voided&&(x.lines||[]).some(l=>l.materialId===mid));
  if(used)return alert('Unit change blocked: this material has recorded quantities. Historical conversions require a reviewed migration.');
 }
 if(dateChanged&&(c.actuals||[]).some(x=>!x.voided&&(x.lines||[]).some(l=>l.materialId===mid&&l.brandId===bid)))return alert('Effective date change requires a reviewed costing migration because Actual Materials exist.');
 if(dateChanged&&c.prices.some(x=>x!==p&&!x.voided&&x.materialId===mid&&x.brandId===bid&&consOmanPriceDate(x.effectiveFrom)===rawDate))return alert('Another price already exists on this effective date.');
 const changed=name!==m.name||brand!==b.name||category!==(m.category||'Consumable')||unitChanged||dateChanged||priceChanged;
 if(!changed)return alert('No changes detected.');
 if(!confirm('Save all corrections to this master row?'))return;
 const before={name:m.name,brand:b.name,category:m.category,unit:m.unit,pricePerUnit:p.pricePerUnit,effectiveFrom:p.effectiveFrom};
 // Validate everything before mutation. Keep stable material/brand/price IDs and price history.
 m.name=name;b.name=brand;m.category=category;m.unit=unit;
 if(unitChanged)c.prices.filter(x=>x.materialId===mid).forEach(x=>{x.unit=unit});
 p.effectiveFrom=effective;
 if(priceChanged)C().managerCorrectPrice(state,pid,price,me,reason);
 else if(dateChanged)C().managerRecalculateActualPrices(state,pid,me,reason);
 c.audit.push({id:'audit_'+Date.now()+'_'+Math.random().toString(36).slice(2,9),type:'MATERIAL_MASTER_ROW_EDITED',entityId:mid,brandId:bid,priceId:pid,by:me.id,at:Date.now(),reason,before,after:{name,brand,category,unit,pricePerUnit:p.pricePerUnit,effectiveFrom:effective}});
 if(typeof save==='function')save();consOpenMaster();
};
window.consEditMasterNames=function(mid,bid){if(role()!=='Manager')return;const c=C().ensureState(state),m=c.materials.find(x=>String(x.id)===String(mid)&&x.active!==false),b=c.brands.find(x=>String(x.id)===String(bid)&&x.active!==false);if(!m||!b)return alert('Material / Brand record not found.');const mn=prompt('Correct Material Name / spelling',m.name||'');if(mn===null)return;const bn=prompt('Correct Brand Name / spelling',b.name||'');if(bn===null)return;const newM=mn.trim(),newB=bn.trim();if(!newM||!newB)return alert('Material and Brand names cannot be blank.');if(newM===m.name&&newB===b.name)return alert('No name change detected.');const duplicateM=c.materials.find(x=>x!==m&&x.active!==false&&String(x.name||'').trim().toLowerCase()===newM.toLowerCase());if(duplicateM)return alert('Another Material already uses this name. Use that existing Material instead of creating a duplicate.');const duplicateB=c.brands.find(x=>x!==b&&x.active!==false&&String(x.name||'').trim().toLowerCase()===newB.toLowerCase());if(duplicateB)return alert('Another Brand already uses this name. Use that existing Brand instead of creating a duplicate.');const reason=prompt('Reason for Material / Brand correction (required)');if(reason===null)return;if(!reason.trim())return alert('Reason is required.');const before={materialName:m.name,brandName:b.name};m.name=newM;b.name=newB;m.nameCorrectedAt=Date.now();m.nameCorrectedBy=me?.id||'';b.nameCorrectedAt=Date.now();b.nameCorrectedBy=me?.id||'';if(Array.isArray(c.audit))c.audit.push({id:'audit_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),type:'MATERIAL_BRAND_NAME_CORRECTED',entityId:m.id,brandId:b.id,by:me?.id||'',at:Date.now(),reason:reason.trim(),before,after:{materialName:newM,brandName:newB}});if(typeof save==='function')save();consRenderMaster();alert('Material / Brand name corrected. Existing IDs, prices and finalized costing remain unchanged.');};
window.consEditMasterPrice=function(priceId){if(role()!=='Manager')return;const c=C().ensureState(state),p=c.prices.find(x=>x.id===priceId&&!x.voided);if(!p)return alert('Price record not found.');if(C().activeInvoicePriceOwner(c,priceId))return alert('Invoice-owned price. Reconcile through Purchase Invoice History or create a new price period.');const m=c.materials.find(x=>x.id===p.materialId)||{},b=c.brands.find(x=>x.id===p.brandId)||{};const raw=prompt('Edit current price for '+(m.name||'Material')+' / '+(b.name||'Brand')+' ('+(m.unit||'unit')+')',Number(p.pricePerUnit).toFixed(3));if(raw===null)return;const price=Number(raw);if(!Number.isFinite(price)||price<0)return alert('Enter a valid Price / Unit.');if(price===Number(p.pricePerUnit))return alert('No price change detected.');const reason=prompt('Reason for correcting this price (required)');if(reason===null)return;if(!reason.trim())return alert('Reason is required.');try{C().managerCorrectPrice(state,p.id,price,me,reason.trim());if(typeof save==='function')save();consRenderMaster();alert('Price updated. Affected Actual costs recalculated from its effective date.')}catch(e){alert(String(e?.message||e))}};
window.consChangeMaterialCategory=function(mid){if(role()!=='Manager')return;const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid&&x.active!==false);if(!m)return;const next=String(m.category||'Consumable')==='Paint'?'Consumable':'Paint';if(!confirm('Change '+m.name+' category from '+(m.category||'Consumable')+' to '+next+'? This changes Paint Report classification but does not change historical quantities or prices.'))return;m.category=next;m.categoryChangedAt=Date.now();m.categoryChangedBy=me?.id||'';if(Array.isArray(c.audit))c.audit.push({id:'audit_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),type:'MATERIAL_CATEGORY_CHANGED',entityId:m.id,by:me?.id||'',at:Date.now(),after:{category:next}});if(typeof save==='function')save();consRenderMaster()};
window.consPrintMaster=function(){const x=document.getElementById('cmList'),q=document.getElementById('cmListSearch');if(!x)return;const previous=q?.value||'';let copy;try{if(q)q.value='';consRenderMaster();copy=x.cloneNode(true);copy.querySelectorAll('tr').forEach(row=>row.lastElementChild?.remove());}finally{if(q)q.value=previous;consRenderMaster()}const w=consPrintableWindow('Material Price List','<h2>ZUKAIT — Material &amp; Price List</h2><p>Current effective prices as of '+esc(consOmanPriceDate())+'</p>'+copy.innerHTML);if(!w)return alert('Allow pop-ups to print or save PDF.');w.focus();w.print()};
window.consOpenMaterialSearch=function(){
 if(role()!=='Manager')return;const c=C().ensureState(state);
 modal('Search Material','<div class="cons-subnav"><button class="secondary" type="button" onclick="openPaintingConsumables()">← BACK TO CONSUMABLES</button></div><div class="cons-entry-shell"><div class="cons-searchbar"><select id="csmMaterial" onchange="consMaterialHistory()"><option value="">Select Material</option>'+c.materials.filter(x=>x.active!==false).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · '+esc(x.unit)+'</option>').join('')+'</select><button class="blue" onclick="consMaterialHistory()">VIEW HISTORY</button></div><div id="csmResult" class="notice">Select a material to view brands and complete effective-date price history.</div></div>');
};
window.consMaterialHistory=function(){
 const mid=document.getElementById('csmMaterial')?.value,out=document.getElementById('csmResult');if(!out)return;const c=C().ensureState(state),m=c.materials.find(x=>x.id===mid);
 if(!m){out.innerHTML='<div class="notice">Select a material.</div>';return}
 const brands=c.brands.filter(b=>c.prices.some(p=>p.materialId===mid&&p.brandId===b.id&&!p.voided));
 out.innerHTML='<div class="cons-summary"><b>'+esc(m.name)+'</b><span>Configured Unit: '+esc(m.unit)+'</span></div>'+brands.map(b=>{const ps=c.prices.filter(p=>p.materialId===mid&&p.brandId===b.id&&!p.voided).sort((a,z)=>Number(z.effectiveFrom)-Number(a.effectiveFrom));return '<div class="cons-price-history"><h3>'+esc(b.name)+'</h3><table><tr><th>Effective From</th><th>Price / Unit</th><th>Changed By</th><th>Changed On</th></tr>'+ps.map(p=>'<tr><td>'+esc(new Date(p.effectiveFrom).toLocaleDateString())+'</td><td>OMR '+Number(p.pricePerUnit).toFixed(3)+' / '+esc(m.unit)+'</td><td>'+esc((users||[]).find(u=>u.id===p.createdBy)?.name||p.createdBy||'Manager')+'</td><td>'+esc(p.createdAt?new Date(p.createdAt).toLocaleString():'—')+'</td></tr>').join('')+'</table><div class="cons-price-change"><input id="np_'+esc(b.id)+'" type="number" min="0" step="0.001" placeholder="New Price / Unit"><input id="nd_'+esc(b.id)+'" type="date" value="'+new Date().toISOString().slice(0,10)+'"><button class="blue" onclick="consChangePrice(\''+esc(mid)+'\',\''+esc(b.id)+'\')">SET NEW PRICE</button></div></div>'}).join('');
};
window.consChangePrice=function(mid,bid){
 if(role()!=='Manager')return;const price=Number(document.getElementById('np_'+bid)?.value),date=document.getElementById('nd_'+bid)?.value;if(!Number.isFinite(price)||price<0||!date)return alert('Enter new Price / Unit and Effective From date.');
 try{const c=C().ensureState(state),latest=c.prices.filter(p=>p.materialId===mid&&p.brandId===bid&&!p.voided).sort((a,z)=>Number(z.effectiveFrom)-Number(a.effectiveFrom))[0];if(latest&&new Date(date+'T00:00:00').getTime()<Number(latest.effectiveFrom)&&!confirm('This is a backdated price. Affected Actual costs will update from this date up to the next price period. Continue?'))return;const reason=prompt('Reason for price change (required)');if(reason===null)return;if(!reason.trim())return alert('Reason is required.');const effective=new Date(date+'T00:00:00').getTime();C().setPrice(state,{materialId:mid,brandId:bid,pricePerUnit:price,effectiveFrom:effective,reason:reason.trim()},me);if(typeof save==='function')save();consMaterialHistory()}catch(e){alert(String(e?.message||e))}
};

let consHistoryTab='actual',consHistoryQuery='',consHistoryLimit=20;
function consHistorySetupStyle(){
 if(document.getElementById('consHistoryStyle'))return;
 const x=document.createElement('style');x.id='consHistoryStyle';x.textContent=".cons-history-shell{display:grid;gap:10px;min-width:0}.cons-history-search{width:100%!important;min-height:45px!important;border:1px solid #a8c4db!important;border-radius:11px!important;background:#fff!important;color:#1b415e!important;font-size:16px!important;padding:10px!important;box-sizing:border-box!important}.cons-history-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.cons-history-tabs button{min-height:43px!important;padding:7px 3px!important;font-size:10px!important;line-height:1.1!important;border-radius:9px!important;background:#f3f7fb!important;color:#1f5371!important;border:1px solid #c9dceb!important;font-weight:800!important;white-space:normal!important}.cons-history-tabs button.active{background:#155e75!important;color:#fff!important;border-color:#155e75!important}.cons-history-count{color:#62798a;font-size:11px;font-weight:800}.cons-history-results{display:grid;gap:8px;max-height:min(54vh,610px);overflow-y:auto;overscroll-behavior:contain;padding:2px 2px 9px}.cons-history-card{border:1px solid #d8e5ee;border-radius:13px;background:#fff;padding:12px;display:grid;gap:8px;box-shadow:0 2px 6px #17496d0c}.cons-history-top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.cons-history-top strong{color:#163f5b;font-size:16px}.cons-history-top small{display:block;font-size:11px;color:#61798a;margin-top:2px}.cons-history-pill{border-radius:99px;background:#e3f5eb;color:#236645;padding:4px 8px;font-size:10px;font-weight:900}.cons-history-pill.reopened{background:#fff1d7;color:#8a5e00}.cons-history-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;color:#35576e;font-size:11px}.cons-history-meta span{display:block;font-size:10px;color:#708596;font-weight:800}.cons-history-actions{display:flex;gap:6px;flex-wrap:wrap}.cons-history-actions button{flex:1 1 115px;min-height:40px!important;padding:7px!important;border-radius:9px!important;font-size:11px!important;font-weight:900!important;white-space:normal!important}.cons-history-primary{background:#127352!important;color:white!important;border:1px solid #127352!important}.cons-history-secondary{background:#e8f2fc!important;color:#1f5684!important;border:1px solid #b4d5ec!important}.cons-history-more{font-size:11px;color:#607a8c}.cons-history-more summary{cursor:pointer;font-weight:800}.cons-history-more pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:200px;overflow:auto;font-size:10px;background:#f3f6fa;padding:8px;border-radius:8px}.cons-history-danger{background:#fff1f2!important;color:#b42338!important;border:1px solid #fecdd3!important}.cons-history-empty{border:1px dashed #b8cedd;border-radius:12px;padding:18px;color:#5a7184;text-align:center;font-size:12px}.cons-history-more-button{min-height:40px!important;background:#e8f2fc!important;border:1px solid #b4d5ec!important;border-radius:9px!important;color:#1f5684!important}";document.head.appendChild(x);
}
function consHistorySource(){const c=C().ensureState(state);return consHistoryTab==='actual'?c.actuals.filter(x=>!x.voided):consHistoryTab==='issued'?c.issues.filter(x=>!x.voided):c.audit.slice()}
function consHistoryMatch(a,q){
 if(!q)return true;
 const no=String(a.jobCard||a.job||a.before?.jobCard||a.after?.jobCard||'');
 const j=(state.jobs||[]).find(x=>String(x.no||'').toUpperCase()===no.toUpperCase())||{};
 return [no,j.reg,j.registration,j.vehicle,j.make,j.model,a.type,a.reason,a.entityId].filter(Boolean).join(' ').toUpperCase().includes(q);
}
function consHistoryCard(a){
 const no=String(a.jobCard||a.job||a.before?.jobCard||a.after?.jobCard||''),j=(state.jobs||[]).find(x=>String(x.no||'').toUpperCase()===no.toUpperCase())||{};
 const location=[j.vehicle||[j.make,j.model].filter(Boolean).join(' '),j.reg||j.registration].filter(Boolean).join(' · ')||'Material record';
 const arg=esc(JSON.stringify(String(a.id))),noarg=esc(JSON.stringify(no)),kind=consHistoryTab;
 const owner=(users||[]).find(u=>String(u.id)===String(a.createdBy||a.by))?.name||a.createdBy||a.by||'—';
 const when=a.createdAt||a.at,stamp=when?new Date(when).toLocaleString():'—';
 const head='<div class="cons-history-top"><div><strong>'+(no?'JC '+esc(no):esc(String(a.entityId||'Material History')))+'</strong><small>'+esc(location)+'</small></div>'+(kind==='actual'?'<span class="cons-history-pill'+(a.locked?'':' reopened')+'">'+(a.locked?'FINALIZED':'REOPENED')+'</span>':'')+'</div>';
 const meta='<div class="cons-history-meta"><div><span>ENTERED BY</span>'+esc(owner)+'</div><div><span>DATE</span>'+esc(stamp)+'</div></div>';
 let summary='',actions='';
 if(kind==='actual'){
   summary='<div class="cons-history-meta"><div><span>ACTUAL COST</span>OMR '+Number(a.totalCost||0).toFixed(3)+'</div><div><span>LINES</span>'+esc((a.lines||[]).length)+' material(s)</div></div>';
   actions=a.locked?'<button class="cons-history-primary" type="button" onclick="consHistoryReopen('+arg+')">REOPEN ACTUAL</button><button class="cons-history-secondary" type="button" onclick="consHistoryCorrectActual('+arg+')">CORRECT QUANTITY</button>':'<button class="cons-history-primary" type="button" onclick="consHistoryContinue('+noarg+',\'additional\')">ADD MATERIALS</button><button class="cons-history-secondary" type="button" onclick="consHistoryContinue('+noarg+',\'actual\')">FINALIZE ACTUAL</button>';
   actions+='<details class="cons-history-more"><summary>More actions</summary><button type="button" class="cons-history-danger" onclick="consHistoryVoid(\'actual\','+arg+')">VOID</button></details>';
 }else if(kind==='issued'){
   summary='<div class="cons-history-meta"><div><span>TYPE</span>'+esc(a.type||'Issued')+'</div><div><span>LINES</span>'+esc((a.lines||[]).length)+' material(s)</div></div>';
   actions='<button class="cons-history-secondary" type="button" onclick="consHistoryCorrectIssue('+arg+')">CORRECT ISSUE</button><details class="cons-history-more"><summary>More actions</summary><button class="cons-history-danger" type="button" onclick="consHistoryVoid(\'issue\','+arg+')">VOID</button></details>';
 }else{
   summary='<div class="cons-history-meta"><div><span>ACTION</span>'+esc(a.type||'—')+'</div><div><span>REASON</span>'+esc(a.reason||'—')+'</div></div>';
   actions='<details class="cons-history-more"><summary>VIEW ORIGINAL AND CORRECTED VALUES</summary><pre>'+esc(JSON.stringify({before:a.before??null,after:a.after??null},null,2))+'</pre></details>';
 }
 return '<article class="cons-history-card">'+head+meta+summary+'<div class="cons-history-actions">'+actions+'</div></article>';
}
window.consHistoryRender=function(){
 if(role()!=='Manager')return;
 const out=document.getElementById('consHistoryResults'),count=document.getElementById('consHistoryCount');if(!out)return;
 const q=consHistoryQuery.trim().toUpperCase(),list=consHistorySource().filter(a=>consHistoryMatch(a,q));
 list.sort((a,b)=>((consHistoryTab==='actual'?Number(!b.locked)-Number(!a.locked):0)||Number(b.reopenedAt||b.correctedAt||b.createdAt||b.at||0)-Number(a.reopenedAt||a.correctedAt||a.createdAt||a.at||0)));
 const visible=list.slice(0,consHistoryLimit);
 out.innerHTML=visible.length?visible.map(consHistoryCard).join(''):'<div class="cons-history-empty">No matching records. Try a Job Card number or registration.</div>';
 if(list.length>visible.length)out.innerHTML+='<button type="button" class="cons-history-more-button" onclick="consHistoryMore()">SHOW MORE · '+(list.length-visible.length)+' remaining</button>';
 if(count)count.textContent=list.length+' matching record(s)';
 for(const tab of ['actual','issued','audit']){const btn=document.getElementById('consHistoryTab_'+tab);if(btn){btn.className=tab===consHistoryTab?'active':'';btn.setAttribute?.('aria-pressed',String(tab===consHistoryTab))}}
};
window.consHistorySetTab=function(tab){if(!['actual','issued','audit'].includes(tab))return;consHistoryTab=tab;consHistoryLimit=20;consHistoryRender()};
window.consHistorySearch=function(){consHistoryQuery=String(document.getElementById('consHistorySearch')?.value||'');consHistoryLimit=20;consHistoryRender()};
window.consHistoryMore=function(){consHistoryLimit+=20;consHistoryRender()};
window.consHistoryOpenForJob=function(no){if(role()!=='Manager')return;consHistoryTab='actual';consHistoryQuery=String(no||'').trim();consHistoryLimit=20;consOpenHistory({reset:false})};
window.consHistoryContinue=function(no,kind){
 if(role()!=='Manager')return;
 if(kind==='additional'){openConsumablesAdditional();const e=document.getElementById('consJc');if(e){e.value=no;consLoadJC('additional')}}
 if(kind==='actual')openConsumablesActual().then(()=>{const e=document.getElementById('consActualJc');if(e){e.value=no;consLoadActual()}});
};
window.consOpenHistory=function(options){
 if(role()!=='Manager')return;
 if(!options||options.reset!==false){consHistoryTab='actual';consHistoryQuery='';consHistoryLimit=20}
 consHistorySetupStyle();
 modal('Consumables Edit History','<div class="cons-history-shell"><label for="consHistorySearch"><b>Search Job Card / Registration / Vehicle</b></label>'+
 '<input id="consHistorySearch" class="cons-history-search" type="search" autocomplete="off" placeholder="Example: 12021 or 159-AR" value="'+esc(consHistoryQuery)+'" oninput="consHistorySearch()">'+
 '<div class="cons-history-tabs" role="group" aria-label="History section"><button type="button" id="consHistoryTab_actual" onclick="consHistorySetTab(\'actual\')">ACTUAL MATERIALS</button><button type="button" id="consHistoryTab_issued" onclick="consHistorySetTab(\'issued\')">ISSUED / EXTRA</button><button type="button" id="consHistoryTab_audit" onclick="consHistorySetTab(\'audit\')">AUDIT HISTORY</button></div>'+
 '<div id="consHistoryCount" class="cons-history-count" aria-live="polite"></div><div id="consHistoryResults" class="cons-history-results"></div>'+
 '<div class="notice">Manager only · Reopen a finalized Actual before adding forgotten materials. All changes retain an audit trail.</div></div>');
 consHistoryRender();
};
window.consHistoryCorrectIssue=function(id){if(role()!=='Manager')return;const c=C().ensureState(state),a=c.issues.find(x=>x.id===id&&!x.voided);if(!a)return;try{const lines=(a.lines||[]).map(l=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{};const q=prompt((m.name||'Material')+' / '+(b.name||'Brand')+' issued quantity',String(l.quantity));if(q===null)throw new Error('CANCEL');const n=Number(q);if(!Number.isFinite(n)||n<0)throw new Error('INVALID_QUANTITY');return {materialId:l.materialId,brandId:l.brandId,quantity:n}});const colourCode=prompt('Colour Code',String(a.colourCode||''));if(colourCode===null)return;const reason=prompt('Reason for correction (required)');if(reason===null)return;C().managerCorrectIssue(state,id,{colourCode,lines},me,reason);save();consOpenHistory({reset:false});alert('Issued / Additional record corrected and audit history updated.')}catch(e){if(e.message!=='CANCEL')alert(e.message)}};
window.consHistoryCorrectActual=function(id){if(role()!=='Manager')return;const c=C().ensureState(state),a=c.actuals.find(x=>x.id===id&&!x.voided);if(!a)return;try{const lines=a.lines.map(l=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{};const q=prompt((m.name||'Material')+' / '+(b.name||'Brand')+' actual quantity',String(l.actualQuantity));if(q===null)throw new Error('CANCEL');return {materialId:l.materialId,brandId:l.brandId,quantity:Number(q)}});const reason=prompt('Reason for correction (required)');if(reason===null)return;C().managerCorrectActual(state,id,lines,me,reason);save();consOpenHistory({reset:false});alert('Actual Materials corrected and audit history updated.')}catch(e){if(e.message!=='CANCEL')alert(e.message)}};
window.consHistoryReopen=function(id){if(role()!=='Manager')return;const reason=prompt('Reason for reopening this Actual record (required)');if(reason===null)return;try{C().managerReopenActual(state,id,me,reason);save();consOpenHistory({reset:false});alert('Actual record reopened and audited.')}catch(e){alert(e.message)}};
window.consHistoryVoid=function(kind,id){if(role()!=='Manager')return;const reason=prompt('Reason for voiding this record (required)');if(reason===null)return;if(!confirm('Void this record? The original remains in Edit History.'))return;try{C().managerVoid(state,kind,id,me,reason);save();consOpenHistory({reset:false});alert('Record voided. Original history retained.')}catch(e){alert(e.message)}};
function consOmanReportDay(value){const n=Number(value)||(typeof value==='string'?Date.parse(value):0);return Number.isFinite(n)&&n>0?new Date(n+4*3600000).toISOString().slice(0,10):''}
window.consOpenReports=function(){
 if(role()!=='Manager')return;const c=C().ensureState(state),opts=(arr,label)=>'<option value="">All '+label+'</option>'+arr.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');
 modal('Painting Consumables Reports','<div class="cons-subnav"><button class="secondary" type="button" onclick="openPaintingConsumables()">← BACK TO CONSUMABLES</button></div><div class="cons-entry-shell"><section class="cons-report-panel"><div class="cons-report-panel-head"><span>REPORT BUILDER</span><h3>Painting consumables</h3><p>Choose a report and date range, then narrow the results if needed.</p></div><div class="cons-report-filters cons-report-builder"><label class="cons-report-type">Report type<select id="crMode"><option value="custom">Custom Range</option><option value="jc">Job Card Cost</option><option value="monthly">Monthly Expense</option><option value="itemtotals">Material Summary</option><option value="brand">Brand-wise</option><option value="painter">Painter-wise</option><option value="supervisor">Supervisor-wise</option></select></label><label>From<input id="crFrom" type="date"></label><label>To<input id="crTo" type="date"></label><label>Job card<input id="crJc" placeholder="All job cards"></label><label>Material<select id="crMat">'+opts(c.materials,'Materials')+'</select></label><label>Brand<select id="crBrand">'+opts(c.brands,'Brands')+'</select></label><label>Painter<select id="crPainter">'+opts((users||[]).filter(x=>x.department==='Painter'),'Painters')+'</select></label><label>Supervisor<select id="crSupervisor">'+opts((users||[]).filter(x=>x.role==='Supervisor'),'Supervisors')+'</select></label><div class="cons-report-submit"><span>Finalized actual materials only · Both dates included</span><button type="button" class="blue" onclick="consRefreshAndRunReports()">View Report →</button></div></div></section><div id="crResult" class="notice">Reports use finalized Actual Materials only.</div></div>');
};
let consReportRefreshPending=false;
window.consRefreshAndRunReports=async function(){
 if(role()!=='Manager'||consReportRefreshPending)return;
 const out=document.getElementById('crResult');
 if(!out)return;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  out.innerHTML='<div class="notice">Report not generated: offline. Connect to the server and try again to avoid displaying incomplete totals.</div>';
  return;
 }
 if(!window.zukaitCloud||typeof window.zukaitCloud.syncNow!=='function'){
  out.innerHTML='<div class="notice">Report not generated: server refresh is unavailable. Please reconnect and retry.</div>';
  return;
 }
 consReportRefreshPending=true;
 const button=document.querySelector('.cons-report-submit button');
 if(button)button.disabled=true;
 out.innerHTML='<div class="notice">Refreshing finalized materials from server…</div>';
 try{
  const syncResult=await window.zukaitCloud.syncNow();
  if(syncResult!==true)throw new Error('Server synchronization did not complete');
  if(!document.getElementById('crResult'))return;
  consRunReports();
 }catch(error){
  console.warn('Consumables report synchronization failed',error);
  if(document.getElementById('crResult'))document.getElementById('crResult').innerHTML='<div class="notice">Report not generated: server refresh failed. Reconnect and try again; existing material records have not been changed.</div>';
 }finally{
  consReportRefreshPending=false;
  if(button)button.disabled=false;
 }
};
function consReportBaseIssue(c,jobCard){return c.issues.filter(x=>!x.voided&&x.jobCard===jobCard&&(x.type===C().TYPES.ISSUED||x.type===C().TYPES.ADDITIONAL)).sort((a,b)=>(a.type===C().TYPES.ISSUED?0:1)-(b.type===C().TYPES.ISSUED?0:1)||Number(a.createdAt||0)-Number(b.createdAt||0))[0]||null}
window.consRunReports=function(){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),from=document.getElementById('crFrom')?.value,to=document.getElementById('crTo')?.value,jc=(document.getElementById('crJc')?.value||'').trim().toUpperCase(),mid=document.getElementById('crMat')?.value,bid=document.getElementById('crBrand')?.value,pid=document.getElementById('crPainter')?.value,sid=document.getElementById('crSupervisor')?.value,out=document.getElementById('crResult');if(!out)return;
 if(from&&to&&from>to)return alert('From date must be before or equal to To date.');
 const day=consOmanReportDay;let actuals=c.actuals.filter(x=>!x.voided&&x.locked&&(!from||day(x.actualAt)>=from)&&(!to||day(x.actualAt)<=to)&&(!jc||String(x.jobCard).toUpperCase().includes(jc)));
 actuals=actuals.filter(a=>{const base=consReportBaseIssue(c,a.jobCard);return (!pid||base?.mainPainterId===pid)&&(!sid||base?.allottedSupervisorId===sid)});
 const rows=[];actuals.forEach(a=>{const base=consReportBaseIssue(c,a.jobCard);(a.lines||[]).forEach(l=>{if((mid&&l.materialId!==mid)||(bid&&l.brandId!==bid))return;const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{};rows.push({date:day(a.actualAt),jc:a.jobCard,materialId:l.materialId,brandId:l.brandId,material:m.name||'[Deleted material]',brand:b.name||'[Deleted brand]',unit:l.unit||m.unit||'',qty:Number(l.actualQuantity??l.quantity)||0,unitPrice:Number(l.unitPriceSnapshot)||0,cost:Number(l.lineCost)||0,painterId:base?.mainPainterId||'',supervisorId:base?.allottedSupervisorId||'',painter:(users||[]).find(x=>x.id===base?.mainPainterId)?.name||base?.mainPainterId||'Unassigned Painter',supervisor:(users||[]).find(x=>x.id===base?.allottedSupervisorId)?.name||base?.allottedSupervisorId||'Unassigned Supervisor'})})});
 const mode=document.getElementById('crMode')?.value||'custom';if(mode==='jc'&&!jc)return alert('Enter a Job Card for Job Card Cost report.');const total=Math.round(rows.reduce((n,r)=>n+r.cost,0)*1000)/1000,jcs=new Set(rows.map(r=>r.jc)).size,groups={};rows.forEach(r=>{const k=JSON.stringify([r.materialId,r.brandId,r.unit]);groups[k]||(groups[k]={name:r.material,brand:r.brand,unit:r.unit,qty:0,cost:0});groups[k].qty+=r.qty;groups[k].cost+=r.cost});
 if(mode==='itemtotals'){
  if(!from||!to)return alert('Select From and To dates for Material Summary.');
  const items=new Map();
  rows.forEach(r=>{const key=JSON.stringify([r.materialId,r.unit]),g=items.get(key)||{name:r.material||'Unknown material',unit:r.unit,qty:0,cost:0};g.qty+=r.qty;g.cost+=r.cost;items.set(key,g)});
  const totals=[...items.values()].sort((a,b)=>a.name.localeCompare(b.name));
  out.innerHTML='<h3>Material Summary</h3><p><b>'+esc(from)+' to '+esc(to)+'</b> · Both dates included</p><p>Total finalized actual consumption per item, across brands. Current report filters apply.</p><div class="cons-table cons-period-items">'+(totals.length?'<table><thead><tr><th>Material</th><th>Quantity</th><th>Unit</th><th>Amount (OMR)</th></tr></thead><tbody>'+totals.map(g=>'<tr><td>'+esc(g.name)+'</td><td style="text-align:right;white-space:nowrap">'+esc(Math.round(g.qty*1000)/1000)+'</td><td>'+esc(g.unit||'Unit not recorded')+'</td><td style="text-align:right;white-space:nowrap">'+g.cost.toFixed(3)+'</td></tr>').join('')+'</tbody></table>':'<p>No finalized consumption for this period and filters.</p>')+'</div><p><b>Total cost: OMR '+total.toFixed(3)+'</b> · '+jcs+' Job Cards</p><div class="cons-export-actions"><button class="secondary" onclick="consPrintReport()">PRINT / PDF</button><button class="blue" onclick="consShareReport()">SHARE</button></div>';
  return;
 }
 let comparison='';if(mode==='monthly'){const monthTotals={};c.actuals.filter(x=>!x.voided&&x.locked).forEach(a=>{const d=day(a.actualAt),mk=d.slice(0,7);if(!mk)return;monthTotals[mk]=(monthTotals[mk]||0)+a.lines.reduce((n,l)=>n+(Number(l.lineCost)||0),0)});const months=Object.keys(monthTotals).sort().slice(-2);if(months.length===2){const prev=monthTotals[months[0]],cur=monthTotals[months[1]],diff=Math.round((cur-prev)*1000)/1000,pct=prev?Math.round((diff/prev)*1000)/10:null;comparison='<div class="notice"><b>Workshop Month-to-Month Total:</b> '+esc(months[0])+' OMR '+prev.toFixed(3)+' → '+esc(months[1])+' OMR '+cur.toFixed(3)+' · '+(diff>=0?'+':'')+diff.toFixed(3)+' OMR'+(pct===null?'':' ('+(pct>=0?'+':'')+pct.toFixed(1)+'%)')+'<br><small>Overall finalized Painting Actual expense; report filters above do not change this comparison.</small></div>'}}
 if(['custom','monthly','jc'].includes(mode)){
  const jobs=new Map();rows.forEach(r=>{const list=jobs.get(r.jc)||[];list.push(r);jobs.set(r.jc,list)});
  out.innerHTML='<h3>'+esc({custom:'Custom Range',monthly:'Monthly Expense',jc:'Job Card Cost'}[mode])+' · Job Card Totals</h3><p>'+esc(from||'All dates')+' to '+esc(to||'Latest')+' · Both dates included. Current report filters apply.</p><p><b>Total Actual Expense: OMR '+total.toFixed(3)+'</b> · '+jcs+' Job Cards · '+rows.length+' Actual Material Lines</p><p>Job cards are sorted by number. Open a job card to view its materials.</p><div class="cons-job-report-list">'+([...jobs.entries()].sort(([a],[b])=>String(a).localeCompare(String(b),'en',{numeric:true,sensitivity:'base'})).map(([no,lines])=>{
   const cost=lines.reduce((sum,r)=>sum+r.cost,0),job=(state.jobs||[]).find(j=>String(j.no)===String(no))||{};
   return '<details class="cons-job-report"><summary><b>JC '+esc(no)+'</b><span>'+esc(job.vehicle||[job.make,job.model].filter(Boolean).join(' '))+' · '+esc(job.reg||job.registration||'')+' · '+lines.length+' material lines</span><strong>OMR '+cost.toFixed(3)+'</strong></summary><div class="cons-table"><table><thead><tr><th>Date</th><th>Material</th><th>Brand</th><th>Actual Qty</th><th>Price / Unit</th><th>Cost (OMR)</th><th>Painter</th><th>Supervisor</th></tr></thead><tbody>'+lines.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.material)+'</td><td>'+esc(r.brand)+'</td><td>'+esc(r.qty)+' '+esc(r.unit)+'</td><td>'+r.unitPrice.toFixed(3)+'</td><td>'+r.cost.toFixed(3)+'</td><td>'+esc(r.painter)+'</td><td>'+esc(r.supervisor)+'</td></tr>').join('')+'</tbody></table></div><p><b>JC '+esc(no)+' total: OMR '+cost.toFixed(3)+'</b></p></details>';
  }).join('')||'<p>No finalized consumption for this period and filters.</p>')+'</div>'+comparison+'<div class="cons-export-actions"><button class="secondary" onclick="consPrintReport()">PRINT / PDF</button><button class="blue" onclick="consShareReport()">SHARE</button></div>';
  return;
 }

 if(mode==='painter'){
  const painters=new Map();
  rows.forEach(r=>{const key=r.painterId||r.painter,g=painters.get(key)||{name:r.painter,lines:[],jobs:new Set(),cost:0};g.lines.push(r);g.jobs.add(String(r.jc));g.cost+=r.cost;painters.set(key,g)});
  out.innerHTML='<h3>Painter-wise · Consumables Totals</h3><p>'+esc(from||'All dates')+' to '+esc(to||'Latest')+' · Current report filters apply.</p><p><b>Total Actual Expense: OMR '+total.toFixed(3)+'</b> · '+jcs+' Job Cards · '+rows.length+' Actual Material Lines</p><p>Open a painter to view their full material list. Print shows the painter totals and any lists you open.</p><div class="cons-job-report-list">'+([...painters.values()].sort((a,b)=>b.cost-a.cost||a.name.localeCompare(b.name)).map(g=>{
   const lines=g.lines.slice().sort((a,b)=>String(a.jc).localeCompare(String(b.jc),'en',{numeric:true,sensitivity:'base'})||a.date.localeCompare(b.date));
   return '<details class="cons-job-report cons-painter-report"><summary><b>'+esc(g.name)+'</b><span>'+g.jobs.size+' Job Cards · '+lines.length+' material lines</span><strong>OMR '+g.cost.toFixed(3)+'</strong></summary><div class="cons-table"><table><thead><tr><th>Date</th><th>JC</th><th>Material</th><th>Brand</th><th>Actual Qty</th><th>Price / Unit</th><th>Cost (OMR)</th><th>Supervisor</th></tr></thead><tbody>'+lines.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.jc)+'</td><td>'+esc(r.material)+'</td><td>'+esc(r.brand)+'</td><td>'+esc(r.qty)+' '+esc(r.unit)+'</td><td>'+r.unitPrice.toFixed(3)+'</td><td>'+r.cost.toFixed(3)+'</td><td>'+esc(r.supervisor)+'</td></tr>').join('')+'</tbody></table></div><p><b>'+esc(g.name)+' total: OMR '+g.cost.toFixed(3)+'</b></p></details>';
  }).join('')||'<p>No finalized consumption for this period and filters.</p>')+'</div><div class="cons-export-actions"><button class="secondary" onclick="consPrintReport()">PRINT / PDF</button><button class="blue" onclick="consShareReport()">SHARE</button></div>';
  return;
 }
 const modeName={custom:'Custom Range',jc:'Job Card Cost',monthly:'Monthly Expense',brand:'Brand-wise',painter:'Painter-wise',supervisor:'Supervisor-wise'}[mode]||'Custom Range';let grouped='';if(['brand','painter','supervisor'].includes(mode)){const gm=new Map(),keyFor=r=>mode==='brand'?[r.brandId||r.brand]:mode==='painter'?[r.painterId||r.painter]:[r.supervisorId||r.supervisor];rows.forEach(r=>{const parts=[mode==='brand'?r.brand:mode==='painter'?r.painter:r.supervisor],k=JSON.stringify(keyFor(r)),g=gm.get(k)||{parts,qty:0,cost:0,jcs:new Set(),lines:0,units:new Set()};g.qty+=r.qty;g.cost+=r.cost;g.jcs.add(r.jc);g.lines++;if(r.unit)g.units.add(r.unit);gm.set(k,g)});const first=mode==='brand'?'Brand':mode==='painter'?'Painter':'Supervisor';grouped='<h3>'+esc(modeName)+' Summary</h3><div class="cons-table"><table><tr><th>'+first+'</th><th>Job Cards</th><th>Actual Lines</th><th>Total Quantity</th><th>Total Cost</th></tr>'+[...gm.values()].sort((a,b)=>b.cost-a.cost).map(g=>{const qty=g.units.size===1?(Math.round(g.qty*1000)/1000)+' '+[...g.units][0]:g.units.size===0?'Unit not recorded':'Mixed units';return '<tr><td>'+esc(g.parts.filter(Boolean).join(' / '))+'</td><td>'+g.jcs.size+'</td><td>'+g.lines+'</td><td>'+esc(qty)+'</td><td>OMR '+(Math.round(g.cost*1000)/1000).toFixed(3)+'</td></tr>'}).join('')+'</table></div>'}out.innerHTML='<h3>'+esc(modeName)+'</h3><div class="cons-report-kpis"><div><b>OMR '+total.toFixed(3)+'</b><span>Total Actual Expense</span></div><div><b>'+jcs+'</b><span>Job Cards</span></div><div><b>'+rows.length+'</b><span>Actual Material Lines</span></div></div><div class="cons-table"><table><tr><th>Date</th><th>JC</th><th>Material</th><th>Brand</th><th>Actual Qty</th><th>Price / Unit</th><th>Cost</th><th>Painter</th><th>Supervisor</th></tr>'+rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.jc)+'</td><td>'+esc(r.material)+'</td><td>'+esc(r.brand)+'</td><td>'+esc(r.qty)+' '+esc(r.unit)+'</td><td>OMR '+r.unitPrice.toFixed(3)+'</td><td>OMR '+r.cost.toFixed(3)+'</td><td>'+esc(r.painter)+'</td><td>'+esc(r.supervisor)+'</td></tr>').join('')+'</table></div>'+grouped+comparison+'<div class="cons-export-actions"><button class="secondary" onclick="consPrintReport()">PRINT / PDF</button><button class="blue" onclick="consShareReport()">SHARE</button></div>';
};
window.consOpenPaintReport=function(){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),opts=(arr,label)=>'<option value="">All '+label+'</option>'+arr.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');
 modal('Painting Consumables — Paint Report','<div class="cons-subnav"><button class="secondary" type="button" onclick="consOpenReports()">← BACK TO REPORTS</button></div><div class="cons-entry-shell"><div class="cons-report-filters"><label>From<input id="prFrom" type="date"></label><label>To<input id="prTo" type="date"></label><input id="prJc" placeholder="Job Card"><input id="prColour" placeholder="Colour Code"><select id="prBrand">'+opts(c.brands,'Brands')+'</select><select id="prPainter">'+opts((users||[]).filter(x=>x.department==='Painter'),'Painters')+'</select><select id="prSupervisor">'+opts((users||[]).filter(x=>x.role==='Supervisor'),'Supervisors')+'</select><button class="blue" onclick="consRefreshAndRunPaintReport()">VIEW PAINT REPORT</button></div><div id="prResult" class="notice">Paint Report uses finalized Actual Materials classified as Paint.</div></div>');
};
window.consRefreshAndRunPaintReport=async function(){
 if(role()!=='Manager'||consReportRefreshPending)return;
 const out=document.getElementById('prResult');if(!out)return;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){out.textContent='Paint Report not generated: offline. Reconnect and retry.';return}
 if(!window.zukaitCloud||typeof window.zukaitCloud.syncNow!=='function'){out.textContent='Paint Report not generated: server refresh unavailable.';return}
 consReportRefreshPending=true;
 const button=document.querySelector('.cons-report-filters button');
 if(button)button.disabled=true;
 out.textContent='Refreshing finalized paint materials from server…';
 try{
  if(await window.zukaitCloud.syncNow()!==true)throw Error('Server refresh incomplete');
  if(document.getElementById('prResult'))consRunPaintReport();
 }catch(e){
  console.warn('Paint report refresh failed',e);
  if(document.getElementById('prResult'))document.getElementById('prResult').textContent='Paint Report not generated: server refresh failed. Reconnect and retry.';
 }finally{consReportRefreshPending=false;if(button)button.disabled=false}
};
window.consRunPaintReport=function(){
 if(role()!=='Manager')return;
 const c=C().ensureState(state),from=document.getElementById('prFrom')?.value,to=document.getElementById('prTo')?.value,jc=(document.getElementById('prJc')?.value||'').trim().toUpperCase(),colour=(document.getElementById('prColour')?.value||'').trim().toLowerCase(),bid=document.getElementById('prBrand')?.value,pid=document.getElementById('prPainter')?.value,sid=document.getElementById('prSupervisor')?.value,out=document.getElementById('prResult');if(!out)return;
 const day=consOmanReportDay;if(from&&to&&from>to){out.textContent='From date must not be after To date.';return}
 const rows=[];
 c.actuals.filter(x=>!x.voided&&x.locked&&(!from||day(x.actualAt)>=from)&&(!to||day(x.actualAt)<=to)&&(!jc||String(x.jobCard).toUpperCase().includes(jc))).forEach(a=>{
  const base=consReportBaseIssue(c,a.jobCard)||{};
  if((colour&&!String(base.colourCode||'').toLowerCase().includes(colour))||(pid&&base.mainPainterId!==pid)||(sid&&base.allottedSupervisorId!==sid))return;
  const allIssues=c.issues.filter(x=>x.jobCard===a.jobCard&&!x.voided&&(x.type===C().TYPES.ISSUED||x.type===C().TYPES.ADDITIONAL));
  (a.lines||[]).forEach(l=>{const m=c.materials.find(x=>x.id===l.materialId)||{},b=c.brands.find(x=>x.id===l.brandId)||{};if(String(m.category||'').toLowerCase()!=='paint'||(bid&&l.brandId!==bid))return;
   let issued=0,additional=0;allIssues.forEach(ix=>(ix.lines||[]).forEach(z=>{if(z.materialId===l.materialId&&z.brandId===l.brandId){if(ix.type===C().TYPES.ADDITIONAL)additional+=Number(z.quantity)||0;else issued+=Number(z.quantity)||0}}));
   const actual=Number(l.actualQuantity??l.quantity)||0,variance=issued+additional-actual,cost=Number(l.lineCost)||0,j=typeof jcData==='function'?jcData(a.jobCard):null;
   rows.push({date:day(a.actualAt),jc:a.jobCard,vehicle:j?.vehicle||base.vehicle||'',colour:base.colourCode||'',material:m.name||'',brand:b.name||'',issued,additional,actual,variance,cost,unit:l.unit||m.unit||'',painter:(users||[]).find(x=>x.id===base.mainPainterId)?.name||base.mainPainterId||'—',supervisor:(users||[]).find(x=>x.id===base.allottedSupervisorId)?.name||base.allottedSupervisorId||'—'});
  });
 });
 const sum=k=>Math.round(rows.reduce((n,r)=>n+(Number(r[k])||0),0)*1000)/1000,totalIssued=()=>Math.round((sum('issued')+sum('additional'))*1000)/1000,totalCost=Math.round(rows.reduce((n,r)=>n+r.cost,0)*1000)/1000;
 const units=new Set(rows.map(r=>r.unit));const quantityUnit=units.size===1?[...units][0]:'Mixed units';
 const qtyText=value=>units.size===1?value.toFixed(3)+' '+quantityUnit:'Mixed units';
 out.innerHTML='<div class="cons-report-kpis paint"><div><b>'+qtyText(totalIssued())+'</b><span>Total Paint Issued</span></div><div><b>'+qtyText(sum('actual'))+'</b><span>Actual Paint Used</span></div><div><b>'+qtyText(sum('variance'))+'</b><span>Variance</span></div><div><b>OMR '+totalCost.toFixed(3)+'</b><span>Total Paint Cost</span></div></div><div class="cons-paint-report-list">'+rows.map(r=>'<div class="cons-paint-card"><div class="head"><b>'+esc(r.jc)+'</b><span>'+esc(r.date)+'</span></div><strong>'+esc(formatVehicleName(r.vehicle)||'Vehicle not recorded')+'</strong><small>Colour '+esc(r.colour||'—')+' · '+esc(r.painter)+' · '+esc(r.supervisor)+'</small><div class="metrics"><span>Issued<b>'+r.issued.toFixed(3)+' '+esc(r.unit)+'</b></span><span>Additional<b>'+r.additional.toFixed(3)+' '+esc(r.unit)+'</b></span><span>Actual<b>'+r.actual.toFixed(3)+' '+esc(r.unit)+'</b></span><span>Variance<b>'+r.variance.toFixed(3)+' '+esc(r.unit)+'</b></span></div><small>'+esc(r.material)+' · '+esc(r.brand)+' · OMR '+r.cost.toFixed(3)+'</small></div>').join('')+'</div><div class="cons-table cons-paint-wide"><table><tr><th>Date</th><th>JC</th><th>Vehicle</th><th>Colour</th><th>Painter</th><th>Supervisor</th><th>Material</th><th>Brand</th><th>Issued Qty</th><th>Additional Qty</th><th>Actual Qty</th><th>Variance Qty</th><th>Cost</th></tr>'+rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.jc)+'</td><td>'+esc(formatVehicleName(r.vehicle))+'</td><td>'+esc(r.colour)+'</td><td>'+esc(r.painter)+'</td><td>'+esc(r.supervisor)+'</td><td>'+esc(r.material)+'</td><td>'+esc(r.brand)+'</td><td>'+r.issued.toFixed(3)+' '+esc(r.unit)+'</td><td>'+r.additional.toFixed(3)+' '+esc(r.unit)+'</td><td>'+r.actual.toFixed(3)+' '+esc(r.unit)+'</td><td>'+r.variance.toFixed(3)+' '+esc(r.unit)+'</td><td>OMR '+r.cost.toFixed(3)+'</td></tr>').join('')+'</table></div><div class="cons-export-actions"><button class="secondary" onclick="consPrintPaintReport()">PRINT / PDF</button><button class="blue" onclick="consSharePaintReport()">SHARE</button></div>';
};
window.consPrintPaintReport=function(){const x=document.getElementById('prResult');if(!x)return;const copy=x.cloneNode(true);copy.querySelectorAll('.cons-export-actions,button').forEach(n=>n.remove());const w=consPrintableWindow('Painting Consumables Paint Report','<h2>Painting Consumables — Paint Report</h2>'+copy.innerHTML);if(!w)return alert('Allow pop-ups to print.');w.focus();w.print()};
window.consSharePaintReport=async function(){const x=document.getElementById('prResult');if(!x)return;const copy=x.cloneNode(true);copy.querySelectorAll('.cons-export-actions,button').forEach(n=>n.remove());const t='ZUKAIT AUTO — Painting Consumables Paint Report\n'+copy.innerText;if(navigator.share){try{await navigator.share({title:'Paint Report',text:t})}catch(e){}}else{try{await navigator.clipboard.writeText(t);alert('Paint Report copied.')}catch(e){alert('Share is not available on this device.')}}};
window.consPrintReport=function(){const x=document.getElementById('crResult');if(!x)return;const copy=x.cloneNode(true);copy.querySelectorAll('.cons-export-actions,button').forEach(n=>n.remove());copy.querySelectorAll('details').forEach(n=>n.open=true);const w=consPrintableWindow('Painting Consumables Report','<h2>Painting Consumables — Actual Materials Report</h2>'+copy.innerHTML);if(!w)return alert('Allow pop-ups to print.');w.focus();w.print()};
window.consShareReport=async function(){const x=document.getElementById('crResult');if(!x)return;const copy=x.cloneNode(true);copy.querySelectorAll('.cons-export-actions,button').forEach(n=>n.remove());const text='ZUKAIT AUTO — Painting Consumables Actual Materials Report\n'+copy.innerText;if(navigator.share){try{await navigator.share({title:'Painting Consumables Report',text})}catch(e){}}else{try{await navigator.clipboard.writeText(text);alert('Report copied. You can paste it into WhatsApp or another app.')}catch(e){alert('Share is not available on this device.')}}};

function addLaunchCard(){
 if(!['Supervisor','Manager'].includes(role()))return;
 const host=document.getElementById(role()==='Manager'?'managerView':'supervisorView');
 if(!host)return;
 if(role()==='Supervisor'){
   // Supervisor authority: one compact Consumables tile only, beside the rendered
   // AVAILABLE WORKERS tile shown below Employee Efficiency. Never prepend a
   // separate full-width Consumables launcher.
   host.querySelectorAll('.cons-launch:not(.cons-supervisor-tile)').forEach(x=>x.remove());
   if(host.querySelector('.cons-supervisor-tile'))return;
   const available=[...host.querySelectorAll('button,.card,section,div')].filter(x=>/AVAILABLE\s*WORKERS/i.test((x.textContent||'').trim())).sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length)[0];
   if(!available)return;
   const anchor=available.closest('button,.card')||available;
   const parent=anchor.parentElement;if(!parent)return;
   const card=document.createElement('button');card.type='button';card.className='cons-supervisor-tile';card.onclick=openConsumablesModule;
   card.innerHTML='<span class="cons-supervisor-icon">▦</span><span><b>CONSUMABLES</b><small>Painting · Denting · Mechanical</small></span><strong>›</strong>';
   parent.classList.add('cons-supervisor-pair');
   anchor.insertAdjacentElement('afterend',card);
   return;
 }
 // Manager launcher is owned by the authoritative Workshop Control renderer.
 // Do not inject a second .cons-launch at the top of Manager Dashboard.
 // V141 in v74_updates.js repairs/binds the single Workshop Control button.
 return;
}
const css=document.createElement('style');css.id='consumablesUiCss';css.textContent=`
.cons-subnav{display:flex;justify-content:flex-start;margin:0 0 12px}.cons-subnav button{min-height:40px}.cons-launch{width:100%;display:flex;align-items:center;gap:12px;padding:14px 16px;margin:8px 0 12px;border:1px solid #d8e0e8;background:linear-gradient(135deg,#fff,#f7fafc);color:#0f1b2b;border-radius:16px;text-align:left;box-shadow:0 4px 14px rgba(15,27,43,.07)}
.cons-supervisor-pair{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important;align-items:stretch!important}
.cons-supervisor-tile{width:100%!important;min-width:0!important;min-height:100%!important;margin:0!important;padding:16px!important;border:1px solid #d8c7ee!important;border-radius:16px!important;background:linear-gradient(145deg,#faf5ff,#f3e8ff)!important;color:#5b217a!important;box-shadow:0 5px 14px rgba(91,33,122,.10)!important;display:grid!important;grid-template-columns:auto 1fr auto!important;gap:9px!important;align-items:center!important;text-align:left!important}
.cons-supervisor-tile .cons-supervisor-icon{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;background:#eadcff;font-size:20px}.cons-supervisor-tile b,.cons-supervisor-tile small{display:block}.cons-supervisor-tile b{font-size:13px;font-weight:950}.cons-supervisor-tile small{font-size:9px;margin-top:4px;line-height:1.25;opacity:.76}.cons-supervisor-tile strong{font-size:22px}
.cons-launch>span{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;background:#0f1b2b;color:#fff;font-size:22px}.cons-launch div{flex:1}.cons-launch b,.cons-launch small{display:block}.cons-launch b{font-size:17px}.cons-launch small{color:#64748b;margin-top:3px}.cons-launch i{font-size:28px;color:#94a3b8}
.zukait-compact-list-row{width:100%;min-height:42px!important;margin:5px 0;padding:6px 8px!important;display:grid!important;grid-template-columns:24px minmax(0,1fr) auto 14px;gap:7px;align-items:center;text-align:left;background:linear-gradient(145deg,#fff,#f7fafc)!important;color:#173651!important;border:1px solid #dce6ef!important;border-radius:10px!important;box-shadow:0 1px 4px #17304d0d,inset 0 1px #fff}.zukait-compact-list-no{width:22px;height:22px;border-radius:7px;background:#e8f1fb;color:#245b91;font-size:11px;font-weight:900;display:grid;place-items:center}.zukait-compact-list-main{min-width:0;line-height:1.15}.zukait-compact-list-main b{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.zukait-compact-list-main small{display:block;font-size:10px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#60748d}.zukait-compact-list-tail{font-size:10px;font-weight:800;white-space:nowrap}.zukait-compact-list-arrow{font-size:17px;color:#64809b}.cons-page{max-width:1100px}.cons-depts,.cons-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.cons-dept,.cons-action{min-height:96px;padding:12px;border:1px solid #dfe5ec;background:#fff;color:#0f1b2b;border-radius:18px;text-align:left;box-shadow:0 5px 18px rgba(15,27,43,.07)}
.cons-dept span{display:block;font-size:30px;margin-bottom:12px}.cons-dept b,.cons-dept small,.cons-action b,.cons-action small{display:block}.cons-dept b,.cons-action b{font-size:17px}.cons-dept small,.cons-action small{margin-top:7px;color:#64748b;line-height:1.35}.cons-dept.disabled{opacity:.72}
.cons-action{border-top:4px solid #64748b}.cons-action.issued{border-top-color:#2563eb}.cons-action.actual{border-top-color:#15803d}.cons-action.additional{border-top-color:#ca8a04}.cons-action.search{border-top-color:#7c3aed}.cons-action.manager{border-top-color:#d5a62e}
.cons-entry-shell{display:grid;gap:14px}.cons-sync-pill{margin-left:auto;padding:6px 9px;border-radius:999px;font-size:9px;font-weight:950;white-space:nowrap;border:1px solid #d5dde8}.cons-sync-pill.ok{background:#eaf9ef;color:#166534;border-color:#b8e3c4}.cons-sync-pill.sync{background:#fff7df;color:#7a4c00;border-color:#f2d28f}.cons-sync-pill.off{background:#fee2e2;color:#991b1b;border-color:#fecaca}.cons-vehicle-sticky{position:sticky;top:0;z-index:6}.cons-confirm-total{display:flex;justify-content:space-between;align-items:center;padding:13px 14px;border:2px solid #166534;border-radius:12px;background:#ecfdf5;color:#14532d}.cons-confirm-total b{font-size:18px}.cons-jc-access{display:grid;gap:7px}.cons-jc-access label{font-weight:900;color:#334155}.cons-jc-results{display:grid;gap:5px;max-height:230px;overflow:auto;padding:6px;border:1px solid #dbe3ee;border-radius:12px;background:#f8fafc}.cons-jc-results.hidden{display:none!important}.cons-jc-results{counter-reset:consjc}.cons-jc-result{counter-increment:consjc;position:relative;display:grid!important;grid-template-columns:minmax(0,.65fr) minmax(0,.7fr) minmax(0,1.4fr)!important;gap:5px;align-items:center;width:100%!important;min-height:34px!important;margin:3px 0!important;padding:5px 7px 5px 34px!important;border:1px solid #dbe5f0!important;border-radius:9px!important;background:linear-gradient(145deg,#fff,#f9fbfd)!important;color:#172033!important;text-align:left!important;box-shadow:0 1px 4px #17304d0d!important}.cons-jc-result:before{content:counter(consjc);position:absolute;left:7px;top:6px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-jc-result b{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cons-jc-result span{font-size:9px;color:#334155;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cons-jc-result small{grid-column:auto;font-size:9px;color:#64748b;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cons-jc-empty{padding:10px;text-align:center;color:#64748b}.cons-vehicle-card{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;padding:10px;border:1px solid #a7d7bd;border-radius:12px;background:#f0fdf4}.cons-vehicle-card>div{min-width:0;padding:7px 8px;border-radius:8px;background:#fff;border:1px solid #dcfce7}.cons-vehicle-card .wide{grid-column:1/-1}.cons-vehicle-card small,.cons-vehicle-card b{display:block}.cons-vehicle-card small{font-size:8px;color:#64748b;font-weight:900}.cons-vehicle-card b{font-size:11px;color:#174526;margin-top:2px;overflow-wrap:anywhere}.cons-entry-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.cons-entry-grid label{font-weight:800;color:#334155}.cons-entry-grid input,.cons-entry-grid select{width:100%;margin-top:5px}.cons-line-editor{display:grid;grid-template-columns:2fr 1.4fr 1fr auto;gap:8px;align-items:center}.cons-line-editor>*{width:100%}.cons-table{overflow:auto}.cons-table table{min-width:650px;width:100%}.cons-entry-actions{display:flex;justify-content:space-between;gap:10px}.cons-entry-actions button:disabled{opacity:.45;cursor:not-allowed}.cons-draft-cards{display:none}.cons-draft-cards{counter-reset:consdraft}.cons-draft-card{counter-increment:consdraft;position:relative;padding:7px 8px 7px 35px;border:1px solid #dbe5f0;border-radius:10px;background:#fff;box-shadow:0 1px 4px #17304d0d}.cons-draft-card:before{content:counter(consdraft);position:absolute;left:7px;top:8px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-draft-card b,.cons-draft-card small,.cons-draft-card strong{display:block}.cons-draft-card small{margin-top:1px;color:#64748b;font-size:9px}.cons-draft-card strong{margin-top:3px;font-size:11px}.cons-draft-card>div{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:5px}.cons-draft-card button{margin:0;min-height:34px;padding:6px 8px;font-size:10px}.cons-searchbar{display:grid;grid-template-columns:1fr auto;gap:8px}.cons-summary{display:grid;grid-template-columns:repeat(2,1fr);gap:7px;padding:12px;border:1px solid #dfe5ec;border-radius:12px;background:#f8fafc}.cons-summary b{grid-column:1/-1;font-size:18px}.cons-add-history{display:grid;gap:4px;padding:6px;counter-reset:consadd}.cons-add-history>div{counter-increment:consadd;position:relative;padding:6px 7px 6px 34px;border:1px solid #dbe5f0;border-radius:9px;background:#fff;box-shadow:0 1px 4px #17304d0d}.cons-add-history>div:before{content:counter(consadd);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-export-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.cons-master-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;align-items:end}.cons-master-form>*{min-width:0}.cons-master-form button{min-height:46px}.cons-master-form label{font-weight:800;font-size:12px}.cons-master-form label input{width:100%;margin-top:4px}.cons-table{width:100%;max-width:100%;overflow-x:auto;overflow-y:visible;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}.cons-table table{min-width:980px;width:max-content}.cons-table th,.cons-table td{white-space:nowrap}.cons-price-history{margin-top:12px;padding:12px;border:1px solid #dfe5ec;border-radius:12px;overflow:auto}.cons-price-history table{width:100%;border-collapse:collapse}.cons-price-history th,.cons-price-history td{padding:8px;border-bottom:1px solid #e5e7eb;text-align:left}.cons-price-change{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;margin-top:10px}.cons-price-change>*{min-width:0;width:100%;box-sizing:border-box}.cons-price-change button{min-height:46px}.cons-report-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}.cons-report-filters>*{min-width:0}.cons-report-filters label{font-size:12px;font-weight:800}.cons-report-filters label input{width:100%;margin-top:4px}.cons-report-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}.cons-report-kpis.paint{grid-template-columns:repeat(4,minmax(0,1fr))}.cons-paint-report-list{display:none}.cons-paint-report-list{counter-reset:conspaint}.cons-paint-card{counter-increment:conspaint;position:relative;padding:7px 8px 7px 35px;border:1px solid #dbe5f0;border-radius:10px;background:#fff;box-shadow:0 1px 4px #17304d0d}.cons-paint-card:before{content:counter(conspaint);position:absolute;left:7px;top:8px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.cons-paint-card .head{display:flex;justify-content:space-between;gap:6px;align-items:center}.cons-paint-card>strong,.cons-paint-card>small{display:block;margin-top:3px;font-size:10px}.cons-paint-card .metrics{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.cons-paint-card .metrics span{padding:3px 5px;border-radius:6px;background:#f8fafc;font-size:9px}.cons-paint-card .metrics b{display:inline;font-size:10px;margin-left:2px}.cons-report-kpis>div{padding:12px;border:1px solid #dfe5ec;border-radius:12px;background:#f8fafc}.cons-report-kpis b,.cons-report-kpis span{display:block}
@media(min-width:901px){
.modal-backdrop:has(#consMasterWorkspace) .modal-box{width:96vw!important;max-width:1500px!important;max-height:92vh!important;padding:24px!important}
.modal-backdrop:has(#consMasterWorkspace){padding:12px!important}
#consMasterWorkspace{width:100%;min-width:0}
#consMasterWorkspace .cons-master-form{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px 14px!important}
#consMasterWorkspace .cons-master-form input,#consMasterWorkspace .cons-master-form select,#consMasterWorkspace .cons-master-form button{min-height:48px!important;font-size:15px!important}
#consMasterWorkspace #cmList{max-height:65vh;overflow:auto}
}
@media(min-width:901px){
body.cons-master-open .modal{width:min(96vw,1500px)!important;max-width:1500px!important}
body.cons-master-open .modal-content,body.cons-master-open .modal-body{max-width:none!important}
body.cons-master-open .cons-page{width:100%}
body.cons-master-open .cons-master-form{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 14px}
body.cons-master-open .cons-master-form input,body.cons-master-open .cons-master-form select,body.cons-master-open .cons-master-form button{min-height:46px;font-size:15px}
body.cons-master-open #cmList{max-height:62vh;overflow:auto}
}
.cons-total-head,.cons-total-row{display:grid;grid-template-columns:46px minmax(260px,2.2fr) minmax(120px,.8fr) minmax(120px,.8fr) minmax(130px,.9fr);gap:0;align-items:stretch}.cons-total-head{margin-top:14px;border:1px solid #cbd5e1;border-bottom:0;border-radius:12px 12px 0 0;background:#eef4fb;color:#334155;font-size:11px;font-weight:900;letter-spacing:.02em}.cons-total-head>span{padding:10px 12px;border-right:1px solid #dbe5f0}.cons-total-head>span:last-child{border-right:0;text-align:right}.cons-total-list{border:1px solid #cbd5e1;border-radius:0 0 12px 12px;overflow:hidden;background:#fff}.cons-total-row{min-height:72px;border-top:1px solid #e5e7eb}.cons-total-row:first-child{border-top:0}.cons-total-row>div{min-width:0;padding:11px 12px;border-right:1px solid #eef2f7}.cons-total-row>div:last-child{border-right:0}.cons-total-no{display:grid;place-items:center;font-size:14px;font-weight:900;background:#f8fafc;color:#475569}.cons-total-material small,.cons-total-cell small{display:block;font-size:9px;font-weight:900;color:#64748b;margin-bottom:4px;letter-spacing:.04em}.cons-total-material b{display:block;font-size:15px;line-height:1.25;color:#172033;overflow-wrap:anywhere}.cons-total-material span{display:block;margin-top:3px;font-size:12px;font-weight:800;color:#52657c;overflow-wrap:anywhere}.cons-total-cell{display:flex;flex-direction:column;justify-content:center}.cons-total-cell b{font-size:14px;color:#172033;white-space:normal}.cons-total-cost{text-align:right}.cons-total-cost b{font-size:15px}.cons-total-grand{margin-top:12px;padding:14px 16px;border:1px solid #a7d7bd;border-radius:12px;background:#f0fdf4}.cons-total-grand span{font-size:12px;font-weight:900;color:#166534}.cons-total-grand b{font-size:24px;color:#14532d}
@media(max-width:760px){.cons-total-head{display:none}.cons-total-list{border:0;background:transparent;overflow:visible}.cons-total-row{grid-template-columns:42px minmax(0,1fr) minmax(110px,.72fr);grid-template-areas:"no material cost" "no issued actual";margin:9px 0;border:1px solid #dbe5f0!important;border-radius:12px;overflow:hidden;background:#fff;box-shadow:0 4px 14px #17304d0a}.cons-total-no{grid-area:no}.cons-total-material{grid-area:material}.cons-total-cost{grid-area:cost}.cons-total-row>div{border-right:0}.cons-total-row .cons-total-cell:nth-of-type(3){grid-area:issued;border-top:1px solid #eef2f7}.cons-total-row .cons-total-cell:nth-of-type(4){grid-area:actual;border-top:1px solid #eef2f7}.cons-total-material b{font-size:14px}.cons-total-cell b{font-size:13px}.cons-total-cost b{font-size:14px}.cons-total-grand b{font-size:21px}}@media(max-width:700px){.cons-depts,.cons-actions{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.cons-entry-grid{grid-template-columns:1fr}.cons-vehicle-card{grid-template-columns:repeat(2,minmax(0,1fr))}.cons-line-editor{grid-template-columns:1fr 1fr}.cons-line-editor input,.cons-line-editor button{min-height:48px}.cons-dept,.cons-action{min-height:105px}.cons-launch{margin-top:6px}}
#modal .cons-final-pending-list{display:flex;flex-direction:column;gap:6px;width:100%;min-width:0}#modal .cons-final-pending-head,#modal .cons-final-pending-row{box-sizing:border-box;display:grid!important;grid-template-columns:32px minmax(72px,.75fr) minmax(0,1.6fr) minmax(78px,.9fr) minmax(112px,1fr) 16px;align-items:center;gap:10px;width:100%!important;padding:10px 12px!important;text-align:left!important}#modal .cons-final-pending-head{background:#f1f5f9;color:#526579;font-size:11px;font-weight:700;border-radius:8px}#modal .cons-final-pending-row{margin:0!important;background:#fff!important;color:#172033!important;border:1px solid #dce5ef!important;border-radius:9px;min-height:54px!important;white-space:normal!important;line-height:1.35}#modal .cons-final-pending-row>*{min-width:0;overflow-wrap:break-word}#modal .cons-final-pending-row .cons-row-no{color:#64748b;font-size:12px}#modal .cons-final-pending-row .cons-row-jc{color:#24528c;font-size:13px}#modal .cons-final-pending-row .cons-row-vehicle{font-weight:700;font-size:13px}#modal .cons-final-pending-row .cons-row-reg{color:#475569;font-size:12px}#modal .cons-final-pending-row .cons-row-status{box-sizing:border-box;justify-self:start;border-radius:7px;background:#fff0d5;color:#92400e;padding:5px 7px;font-size:11px;font-weight:800;line-height:1.35;white-space:normal;overflow-wrap:normal;word-break:normal}#modal .cons-final-pending-row .cons-row-status.reopened{background:#e0edff;color:#24528c}#modal .cons-final-pending-row .cons-row-status.review{background:#f1e8fb;color:#63328d}#modal .cons-final-pending-row>i{color:#24528c;font-style:normal;font-size:20px;text-align:center}#modal .cons-final-pending-row:focus-visible{outline:3px solid #2563eb;outline-offset:2px}@media(max-width:700px){#modal .cons-final-pending-head{display:none!important}#modal .cons-final-pending-row{grid-template-columns:22px minmax(0,1fr) minmax(0,.85fr) 16px;grid-template-areas:"no jc reg arrow" "no vehicle vehicle arrow" "no status status arrow";gap:4px 8px;padding:9px 10px!important;min-height:76px!important}#modal .cons-final-pending-row .cons-row-no{grid-area:no}#modal .cons-final-pending-row .cons-row-jc{grid-area:jc}#modal .cons-final-pending-row .cons-row-vehicle{grid-area:vehicle}#modal .cons-final-pending-row .cons-row-reg{grid-area:reg;text-align:right}#modal .cons-final-pending-row .cons-row-status{grid-area:status}#modal .cons-final-pending-row>i{grid-area:arrow}}
.cons-job-report-list{display:grid;gap:10px}.cons-job-report{border:1px solid #cbd5e1;border-radius:10px;padding:12px;background:#fff}.cons-job-report>summary{cursor:pointer;display:list-item;padding:8px;color:#172033}.cons-job-report>summary>span{display:inline-block;margin:0 16px;color:#475569}.cons-job-report>summary>strong{display:inline-block;color:#166534}.cons-job-report[open]>summary{border-bottom:1px solid #cbd5e1;margin-bottom:10px}@media(max-width:600px){.cons-job-report>summary>span{display:block;margin:6px 0}}
#modal .cons-report-panel{border:1px solid #cbdde8;border-radius:16px;overflow:hidden;background:#f8fafc;margin-bottom:20px}#modal .cons-report-panel-head{padding:18px 22px;background:linear-gradient(120deg,#0c4a6e,#0f766e);color:white}#modal .cons-report-panel-head>span{font-size:10px;font-weight:800;letter-spacing:1.5px;color:#bae6fd}#modal .cons-report-panel-head h3{color:#fff!important;margin:5px 0;font-size:22px}#modal .cons-report-panel-head p{margin:0;color:#e0f2fe;font-size:13px}#modal .cons-report-builder{padding:20px;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}#modal .cons-report-builder label{display:flex;flex-direction:column;gap:7px;color:#334155;font-size:12px;font-weight:800}#modal .cons-report-builder label input,#modal .cons-report-builder label select{width:100%;margin:0;min-height:46px;border:1px solid #b8cbd9;border-radius:9px;background:#fff;color:#0f172a;font-size:14px;padding:10px}#modal .cons-report-builder input:focus,#modal .cons-report-builder select:focus{outline:2px solid #0284c7;outline-offset:1px}#modal .cons-report-type{grid-column:span 2}#modal .cons-report-submit{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid #dce5ec;padding-top:16px}#modal .cons-report-submit span{font-size:12px;color:#64748b}#modal .cons-report-submit button{width:auto!important;min-width:180px;background:#0369a1!important;color:white!important;border-radius:10px;min-height:46px;font-weight:800}#modal .cons-report-kpis>div{padding:16px;border:1px solid #dbe5ec;border-radius:12px;background:#eff6ff}#modal .cons-report-kpis b{display:block;font-size:22px;color:#075985}#modal .cons-report-kpis span{display:block;font-size:12px;color:#475569;margin-top:5px}@media(max-width:700px){#modal .cons-report-builder{grid-template-columns:repeat(2,minmax(0,1fr));padding:14px;gap:12px}#modal .cons-report-submit{flex-direction:column;align-items:stretch}#modal .cons-report-submit button{width:100%!important}#modal .cons-report-panel-head{padding:16px}}
.cons-period-items{display:grid;gap:8px}.cons-period-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:12px;border:1px solid #dce3eb;border-radius:9px;background:#fff;break-inside:avoid}.cons-period-item b{overflow-wrap:anywhere}.cons-period-item strong{white-space:nowrap}.cons-period-item small{grid-column:1/-1;color:#526579}
/* Keep wide report tables inside their own scroll area, rather than sizing the modal grid. */
.modal-box:has(.cons-page){box-sizing:border-box;min-width:0!important;max-width:calc(100vw - 24px)!important}
.cons-page{min-width:0;max-width:100%;box-sizing:border-box}
.cons-page .cons-entry-shell{grid-template-columns:minmax(0,1fr);min-width:0;max-width:100%}
.cons-page .cons-entry-shell>*{min-width:0;max-width:100%;box-sizing:border-box}
.cons-page .section-title{min-width:0;flex-wrap:wrap}
.cons-page .section-title h2{min-width:0;overflow-wrap:anywhere}
.cons-page .cons-report-filters input,.cons-page .cons-report-filters select,.cons-page .cons-report-filters button{min-width:0;max-width:100%;box-sizing:border-box}
.cons-page .cons-report-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
.cons-page .cons-report-kpis>div{min-width:0;overflow-wrap:anywhere}
.cons-page .cons-report-kpis.paint{grid-template-columns:repeat(4,minmax(0,1fr))}
.cons-page .cons-table{display:block;min-width:0;width:100%;max-width:100%;overflow-x:auto;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}
@media(max-width:550px){.cons-page .cons-report-kpis,.cons-page .cons-report-kpis.paint{grid-template-columns:repeat(2,minmax(0,1fr))}}
/* Manager Materials / Brand & Price: scoped mobile readability and clipping fix. */
#consMasterWorkspace{width:100%;min-width:0;max-width:100%;overflow-wrap:anywhere}
#consMasterWorkspace .cons-master-form{min-width:0;max-width:100%;padding:16px;margin:0;background:#f8fbff;border:1px solid #c9d9ea;border-radius:14px;box-sizing:border-box;align-items:stretch}
#consMasterWorkspace .cons-master-form>h3,#consMasterWorkspace .cons-master-form>.notice,#consMasterWorkspace .cons-master-form>button{grid-column:1/-1!important;min-width:0}
#consMasterWorkspace .cons-master-form>h3{margin:0;font-size:19px;line-height:1.3;color:#143b63!important;font-weight:850}
#consMasterWorkspace .cons-master-form>.notice{margin:0 0 6px;font-size:13px!important;line-height:1.5!important;color:#34536b!important;white-space:normal!important;overflow-wrap:anywhere}
#consMasterWorkspace .cons-master-field{display:flex;flex-direction:column;min-width:0;width:100%;gap:6px;font-weight:750!important;font-size:13px!important;line-height:1.4!important;color:#284762!important;white-space:normal!important}
#consMasterWorkspace .cons-master-field>input,#consMasterWorkspace .cons-master-field>select{display:block;width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;min-height:48px!important;margin:0!important;padding:10px 12px!important;background:#fff!important;color:#172f4b!important;border:1px solid #a5bdd2!important;border-radius:10px!important;font-size:16px!important;line-height:1.3!important;text-overflow:ellipsis;box-shadow:none!important}
/* Brand & Price selector: independent from issue form CSS and global dark button theme. */
#consMasterWorkspace #cmPairResults{grid-column:1/-1;display:block!important;max-height:224px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;min-width:0;width:100%;box-sizing:border-box;margin:0;border:1px solid #ccdcec;border-radius:10px;background:#fff!important;scrollbar-width:thin}
#consMasterWorkspace #cmPairResults.hidden{display:none!important}
#consMasterWorkspace .cm-new-brand{background:#e8f2ff!important;color:#205b9d!important;border:1px solid #b8cfe9!important;min-height:40px!important;font-size:13px!important;margin:0!important;padding:8px 12px!important}
#consMasterWorkspace #cmPairEditor{position:fixed!important;inset:0!important;width:min(440px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;max-height:calc(100dvh - 28px)!important;overflow:auto!important;margin:auto!important;box-sizing:border-box!important;background:#fff!important;color:#17324f!important;border:1px solid #cbdcec;border-radius:15px;padding:16px!important;box-shadow:0 16px 60px #142b4b38}
#consMasterWorkspace #cmPairEditor:not([open]){display:none!important}
#consMasterWorkspace #cmPairEditor[open]{display:grid!important;grid-template-columns:minmax(0,1fr);gap:12px}
#consMasterWorkspace #cmPairEditor::backdrop{background:#14243b70}
#consMasterWorkspace #cmPairEditor .cm-editor-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
#consMasterWorkspace #cmPairEditor .cm-editor-top h3{margin:0;font-size:18px;color:#17324f!important}
#consMasterWorkspace #cmPairEditor .cm-editor-top button,#consMasterWorkspace #cmPairEditor .cm-editor-cancel{background:#edf3f9!important;color:#284762!important;border:1px solid #d1dfed!important;border-radius:8px;padding:8px 12px!important}
#consMasterWorkspace #cmPairEditor>button.blue{background:#176ba8!important;color:#fff!important;border:0!important;border-radius:10px;padding:12px!important;min-height:44px!important}
#consMasterWorkspace #cmPairEditor #cmLastPrice{display:block!important;background:#eef7f4!important;color:#226650!important;border-radius:8px;padding:10px;margin:0;font-size:13px}
#consMasterWorkspace #cmPairResults .cm-pair-head,#consMasterWorkspace #cmPairResults button.cm-pair-row{display:grid!important;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(74px,.72fr)!important;align-items:center;gap:8px!important;width:100%!important;min-width:0!important;box-sizing:border-box;padding:8px 10px!important;margin:0!important;min-height:40px!important;border:0!important;border-radius:0!important;text-align:left!important;white-space:normal!important;box-shadow:none!important;line-height:1.25!important}
#consMasterWorkspace #cmPairResults .cm-pair-head{position:sticky;top:0;z-index:1;min-height:29px!important;background:#e7eff9;color:#365575;font-size:11px;font-weight:800}
#consMasterWorkspace #cmPairResults button.cm-pair-row{background:#fff!important;color:#17324f!important;border-top:1px solid #e1eaf3!important;cursor:pointer}
#consMasterWorkspace #cmPairResults button.cm-pair-row:nth-of-type(even){background:#f4f8fc!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row:hover,#consMasterWorkspace #cmPairResults button.cm-pair-row:focus-visible{background:#e3f0ff!important;outline:2px solid #2563eb!important;outline-offset:-2px!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row:before{content:none!important;display:none!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row b,#consMasterWorkspace #cmPairResults button.cm-pair-row span,#consMasterWorkspace #cmPairResults button.cm-pair-row small{display:block!important;min-width:0!important;grid-column:auto!important;overflow-wrap:anywhere!important;white-space:normal!important;line-height:1.25!important;font-size:13px!important;opacity:1!important;color:#17324f!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row b{font-weight:800!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row span{font-weight:500!important;color:#516b84!important}
#consMasterWorkspace #cmPairResults button.cm-pair-row small{font-weight:800!important;color:#176c58!important;text-align:right!important;font-variant-numeric:tabular-nums}
#consMasterWorkspace #cmPairResults .cm-pair-head span:last-child{text-align:right}
#consMasterWorkspace #cmPairResults .cm-pair-more{padding:8px 10px;font-size:11px;color:#516b84}
@media(max-width:430px){#consMasterWorkspace #cmPairResults .cm-pair-head,#consMasterWorkspace #cmPairResults button.cm-pair-row{padding:8px 6px!important;gap:5px!important;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(64px,.8fr)!important}#consMasterWorkspace #cmPairResults button.cm-pair-row b,#consMasterWorkspace #cmPairResults button.cm-pair-row span,#consMasterWorkspace #cmPairResults button.cm-pair-row small{font-size:11px!important}}
#consMasterWorkspace .cons-master-field>input::placeholder{color:#61758d!important;opacity:1}
#consMasterWorkspace .cons-master-field>input:focus-visible,#consMasterWorkspace .cons-master-field>select:focus-visible{outline:3px solid #2c6cbd!important;outline-offset:1px}
#consMasterWorkspace .cons-master-form>button{width:100%!important;max-width:100%!important;min-height:48px!important;white-space:normal!important;overflow-wrap:anywhere;font-size:14px!important;border-radius:10px!important}
#consMasterWorkspace #cmSaveMessage{margin:0;color:#2d556f!important;font-size:13px!important;line-height:1.45!important}
#consMasterWorkspace .cons-searchbar{min-width:0;grid-template-columns:minmax(0,1fr)}
#consMasterWorkspace #cmListSearch{min-width:0;max-width:100%;width:100%!important;box-sizing:border-box;font-size:16px!important;color:#19364f!important}
@media(max-width:700px){
 .modal-box:has(#consMasterWorkspace){box-sizing:border-box!important;width:calc(100vw - 16px)!important;max-width:calc(100vw - 16px)!important;min-width:0!important;max-height:calc(100dvh - 20px)!important;overflow-y:auto!important;overflow-x:hidden!important;overscroll-behavior:contain;padding:12px!important}
 .cons-page:has(#consMasterWorkspace){width:100%!important;min-width:0!important;max-width:100%!important}
 #consMasterWorkspace .cons-master-form{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:12px!important;padding:14px!important}
 #consMasterWorkspace .cons-master-form>*{grid-column:1/-1!important;width:100%;min-width:0;max-width:100%;box-sizing:border-box}
 #consMasterWorkspace .cons-master-form>.notice{padding:10px!important}
 #consMasterWorkspace #cmList{max-width:100%;min-width:0}
 #consMasterWorkspace .cons-table{max-width:100%;overflow-x:auto}
}


/* Approved pastel Materials forms. Separate Stock shortcuts share legacy save methods. */
#consMasterWorkspace.cons-master-focused{display:flex!important;flex-direction:column;gap:16px!important;max-width:680px!important;margin:0 auto!important;padding:4px 0 14px;min-width:0}
#consMasterWorkspace.cons-master-focused .cons-master-intro{display:flex;gap:15px;align-items:center;padding:10px 4px 0;min-width:0}
#consMasterWorkspace.cons-master-focused .cons-master-intro h2{font-size:23px;line-height:1.25;color:#102440;margin:0 0 5px;font-weight:850}
#consMasterWorkspace.cons-master-focused .cons-master-intro p{font-size:14px;line-height:1.45;color:#4b6078;margin:0}
#consMasterWorkspace.cons-master-focused .cons-master-intro-icon{display:grid;place-items:center;width:58px;height:58px;flex:0 0 58px;border-radius:50%;font-size:33px;font-weight:750}
#consMasterWorkspace.cons-master-focused .cons-master-intro-icon.create{background:#def3fd;color:#0c8ac2}
#consMasterWorkspace.cons-master-focused .cons-master-intro-icon.price{background:#fff0d6;color:#eea134}
#consMasterWorkspace.cons-master-focused .cons-master-form{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:13px!important;padding:18px!important;background:#f8f9ff!important;border:1px solid #e0e4f2!important;border-radius:18px!important;box-shadow:none!important}
#consMasterWorkspace.cons-master-focused .cons-master-form>h3,#consMasterWorkspace.cons-master-focused .cons-master-form>.notice{display:none!important}
#consMasterWorkspace.cons-master-create section[aria-labelledby="cmPriceHeading"]{display:none!important}
#consMasterWorkspace.cons-master-price section[aria-labelledby="cmCreateHeading"]{display:none!important}
#consMasterWorkspace.cons-master-create .cons-master-field:has(#cmNewCategory){display:none!important}
#consMasterWorkspace.cons-master-focused .cons-master-field{font-size:14px!important;font-weight:800!important;color:#172c4b!important;line-height:1.4!important;gap:7px!important}
#consMasterWorkspace.cons-master-focused .cons-master-field input,#consMasterWorkspace.cons-master-focused .cons-master-field select{width:100%!important;min-height:49px!important;background:#fff!important;border:1px solid #c5d0e2!important;color:#192e48!important;font-size:16px!important;border-radius:11px!important;padding:11px 12px!important}
#consMasterWorkspace.cons-master-focused .cons-master-form>button{border:0!important;border-radius:12px!important;color:#fff!important;background:#205bcd!important;min-height:52px!important;font-size:16px!important;font-weight:850!important;text-align:center!important;box-shadow:0 3px 11px #1d55aa1d!important;margin-top:7px}
#consMasterWorkspace.cons-master-focused.cons-master-price .cons-master-form>button{background:#086eaa!important}
#consMasterWorkspace.cons-master-focused .cons-master-form>button:focus-visible{outline:3px solid #6ca6ff!important;outline-offset:3px!important}
#consMasterWorkspace.cons-master-create>.cons-searchbar,#consMasterWorkspace.cons-master-create>#cmList,#consMasterWorkspace.cons-master-create>button.secondary,#consMasterWorkspace.cons-master-create>#cmListHeading{display:none!important}
#consMasterWorkspace.cons-master-focused>#cmSaveMessage{background:#f3f9ff!important;border:1px solid #d5e8f5!important;border-radius:10px!important;padding:12px!important;font-size:13px!important;line-height:1.4!important;color:#3a5b76!important}
@media(min-width:901px){
 .modal-backdrop:has(#consMasterWorkspace.cons-master-focused) .modal-box{width:min(740px,96vw)!important;max-width:740px!important}
 body.cons-master-open .modal:has(#consMasterWorkspace.cons-master-focused){width:min(740px,96vw)!important;max-width:740px!important}
}
@media(max-width:700px){
 #consMasterWorkspace.cons-master-focused{max-width:100%!important}
 #consMasterWorkspace.cons-master-focused .cons-master-intro{gap:11px!important}
 #consMasterWorkspace.cons-master-focused .cons-master-intro h2{font-size:22px}
 #consMasterWorkspace.cons-master-focused .cons-master-intro-icon{width:50px;height:50px;flex-basis:50px;font-size:28px}
 #consMasterWorkspace.cons-master-focused .cons-master-form{padding:15px!important;gap:12px!important}
}
`;document.head.appendChild(css);
const oldRender=window.render;
if(typeof oldRender==='function')window.render=function(){const r=oldRender.apply(this,arguments);setTimeout(addLaunchCard,0);return r};
setTimeout(addLaunchCard,100);
})();

