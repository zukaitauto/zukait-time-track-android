(function(){'use strict';
const POLL_MS=15000;
let serverPartsEvents=null,serverPartsActor='';
let refreshInFlight=false;
let receiptsInFlight=false,receiptResyncPending=false,receiptsActor='',receiptsLastFetch=0,remoteIds=new Set(),remoteThrough=0;
const RECEIPT_REFRESH_MS=30000;
function getReadThroughLocal(){try{return Number(localStorage.getItem(readKey()+'-through'))||0}catch(_){return 0}}
function effectiveRemoteIds(){return receiptsActor===readKey()?remoteIds:new Set()}
function effectiveRemoteThrough(){return receiptsActor===readKey()?remoteThrough:0}
async function syncReceipts(force=false){
  const u=meNow();
  if(!u?.id||!navigator.onLine||window.zukaitSessionPrivacy?.locked||!window.zukaitReception?.action||receiptsInFlight)return;
  const actor=readKey(),now=Date.now();
  if(!force&&receiptsActor===actor&&now-receiptsLastFetch<RECEIPT_REFRESH_MS)return;
  receiptsInFlight=true;
  try{
    const response=await window.zukaitReception.action({action:'notification_receipts',operation:'GET'});
    if(readKey()!==actor)return;
    if(!Array.isArray(response.ids))throw Error('Notification server read is incomplete');
    remoteIds=new Set([...(receiptsActor===actor?remoteIds:[]),...response.ids]);remoteThrough=Math.max(receiptsActor===actor?remoteThrough:0,Number(response.through)||0);
    receiptsActor=actor;receiptsLastFetch=Date.now();
    const missing=[...new Set([...readIds(),...paintReadIds()])].filter(id=>!remoteIds.has(id));
    const localThrough=getReadThroughLocal();
    if(missing.length||localThrough>remoteThrough){
      // Migrate old local acknowledgements, and replay interrupted/offline reads.
      // The server resolves this actor from authentication, not request fields.
      for(let i=0;i<missing.length;i+=500){
        await window.zukaitReception.action({action:'notification_receipts',operation:'ACK',ids:missing.slice(i,i+500),
          ...(i===0&&localThrough>remoteThrough?{through:localThrough}:{})});
        if(readKey()!==actor)return;
        for(const id of missing.slice(i,i+500))remoteIds.add(id);
      }
      if(!missing.length&&localThrough>remoteThrough){
        const ack=await window.zukaitReception.action({action:'notification_receipts',operation:'ACK',ids:[],through:localThrough});
        if(readKey()!==actor)return;
        remoteThrough=Math.max(remoteThrough,Number(ack.through)||0);
      }else if(localThrough>remoteThrough)remoteThrough=localThrough;
    }
    updateBadges();
  }catch(err){
    // Keep local receipts until a confirmed sync. Never erase acknowledgements
    // or report sync success after a failed server call.
    console.warn('Notification read acknowledgement sync failed',err);
    receiptsLastFetch=0;
  }finally{receiptsInFlight=false;if(receiptResyncPending){receiptResyncPending=false;void syncReceipts(true)}}
}
function queueReceiptSync(){receiptsLastFetch=0;if(receiptsInFlight)receiptResyncPending=true;else void syncReceipts(true)}

function meNow(){try{return (typeof me!=='undefined'&&me)||window.me||null}catch(_){return window.me||null}}
function role(){return String(meNow()?.role||'')}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function readKey(){return 'zukait-notification-read-'+String(meNow()?.id||role()||'guest')}
function readIds(){try{return new Set(JSON.parse(localStorage.getItem(readKey()+'-items')||'[]'))}catch(_){return new Set()}}
function markRead(id){const ids=readIds();ids.add(id);localStorage.setItem(readKey()+'-items',JSON.stringify([...ids]));updateBadges();queueReceiptSync()}
function paintReadIds(){try{return new Set(JSON.parse(localStorage.getItem(readKey()+'-paint')||'[]'))}catch(_){return new Set()}}
function stateNow(){try{return (typeof state!=='undefined'&&state)||window.state||{}}catch(_){return window.state||{}}}
function paintNotifications(){
 if(role()!=='Manager')return [];
 const s=stateNow(),out=[],staff=(()=>{try{return typeof users!=='undefined'?users:window.users||[]}catch(_){return []}})();
 const supervisor=x=>x.createdByRole?x.createdByRole==='Supervisor':staff.some(u=>u.id===x.createdBy&&u.role==='Supervisor');
 for(const [kind,rows] of [['material',s.consumables?.issues||[]],['paint-order',s.paintPurchasing?.orders||[]]])for(const x of rows){
  if(!x?.id||x.voided||!supervisor(x)||!x.locked)continue;
  if(kind==='material'&&(x.type!=='issued'||(x.department&&x.department!=='Painting')))continue;
  const at=eventTime(x.createdAt);if(!at)continue;
  out.push({id:kind+'-'+x.id,type:kind==='material'?'PAINT_MATERIAL_LIST_CREATED':'PAINT_PURCHASE_ORDER_CREATED',kind,recordId:String(x.id),at,title:kind==='material'?'Paint Material List Created':'Paint Purchase Order Created',message:[x.poNumber,x.jobCard?'JC '+x.jobCard:'',x.vehicle||x.make,x.createdByName||x.supervisorName||x.createdBy].filter(Boolean).join(' · ')});
 }
 return out;
}
function markPaintRead(id){const ids=paintReadIds();ids.add(id);localStorage.setItem(readKey()+'-paint',JSON.stringify([...ids]));updateBadges();queueReceiptSync()}
async function openPaintRecord(id){
 if(role()!=='Manager')return;
 const n=paintNotifications().find(x=>x.id===id);if(!n)return alert('This record is no longer available.');
 const fn=n.kind==='material'?window.consOpenNotificationMaterial:window.paintOpenNotificationOrder;
 if(typeof fn!=='function')return alert('Please update the app to open this record.');
 const owner=readKey();
 try{if(typeof closeModal==='function')closeModal();const result=await fn(n.recordId);if(result!==false&&owner===readKey())markPaintRead(n.id)}catch(e){console.warn('Notification record could not be opened',e);alert('Unable to open this record. Please try again.')}
}
function eventTime(v){if(typeof v==='number'&&Number.isFinite(v))return v;const n=Date.parse(String(v||''));return Number.isFinite(n)?n:0}
function partsRows(){try{return window.zukaitV2?.sparePartsMain?.reportRows?.()||[]}catch(_){return[]}}
function payloadOf(x){return x&&typeof x.payload==='object'&&x.payload?x.payload:{}}
function normalizeServerEvent(x={}){
 const p=payloadOf(x);
 return {eventId:String(x.event_id??x.eventId??''),eventType:String(x.event_type??x.eventType??''),at:eventTime(x.sort_time??x.server_time??x.serverTime??x.created_at??x.createdAt),partId:String(x.entity_id??x.entityId??p.partId??p.part_id??''),listNo:String(p.listNo??p.list_no??x.listNo??x.list_no??''),jobCard:String(p.jobCard??p.job_card??x.jobCard??x.job_card??''),name:String(p.name??p.partName??p.part_name??p.part??x.name??''),from:String(p.from??x.from??'').toUpperCase(),reason:String(p.reason||''),to:String(p.to??x.to??'').toUpperCase(),targetRole:String(p.targetRole??p.target_role??'')};
}
async function loadServerPartEvents(hydrateLists=false){
 if(!navigator.onLine||!window.zukaitV2?.reports?.page)return null;
 const actor=readKey();let cursor=null,rows=[],pages=0;
 do{
  const r=await window.zukaitV2.reports.page('SPARE_PARTS',{cursor,limit:500,filters:{}});
  if(!Array.isArray(r?.rows)||r.source==='server-required')throw Error('SPARE_PARTS_REPORT_UNAVAILABLE');
  rows.push(...r.rows);cursor=r.nextCursor??null;pages++;
 }while(cursor&&pages<20);
 if(cursor)throw Error('SPARE_PART_SERVER_HISTORY_INCOMPLETE');
 if(readKey()!==actor)return null;
 if(hydrateLists)window.zukaitV2?.sparePartsMain?.hydrateFromServerRows?.(rows);
 serverPartsActor=actor;
 serverPartsEvents=rows.map(normalizeServerEvent).filter(x=>x.eventId&&x.at);
 return serverPartsEvents;
}
function eventPartsNotifications(events){
 const r=role(),out=[],listed=new Set();
 for(const x of [...(events||[])].sort((a,b)=>a.at-b.at)){
  if(r==='Purchaser'&&x.eventType==='SPARE_PART_LISTED'){const key=x.partId?x.listNo+'\u001f'+x.partId:x.eventId;if(listed.has(key))continue;listed.add(key);out.push({id:'parts-event-'+x.eventId,type:'SPARE_PART_LISTED',at:x.at,title:'New Parts Entry',message:'JC '+(x.jobCard||'')+' · '+(x.name||'Part')+' is ready for Purchaser action.',listNo:x.listNo,partId:x.partId});}
  if(r==='Purchaser'&&x.eventType==='SPARE_PART_STATUS_CHANGED'&&x.from==='RECEIVED'&&x.to==='ORDERED'&&x.targetRole==='Purchaser')out.push({id:'parts-event-'+x.eventId,type:'SPARE_PART_ARRIVAL_REJECTED',at:x.at,title:'Arrival Rejected',message:'JC '+(x.jobCard||'')+' · '+(x.name||'Part')+' returned to Parts Pending. Reason: '+(x.reason||'Arrival not confirmed'),listNo:x.listNo});
  if(r==='Supervisor'&&x.eventType==='SPARE_PART_STATUS_CHANGED'&&x.to==='RECEIVED')out.push({id:'parts-event-'+x.eventId,type:'SPARE_PART_RECEIVED',at:x.at,title:'Parts Arrived',message:'JC '+(x.jobCard||'')+' · '+(x.name||'Part')+' was marked arrived by Purchaser.',listNo:x.listNo});
 }
 return out;
}
function statePartsNotifications(){
 const r=role(),rows=partsRows(),out=[];
 for(const x of rows){
  const status=String(x.status||'LISTED'),created=eventTime(x.createdAt),activity=eventTime(x.activityAt);
  if(r==='Purchaser'&&['LISTED','ENQUIRY'].includes(status))out.push({id:'parts-state-new-'+x.listNo+'-'+x.name,type:'SPARE_PART_LISTED',at:created||activity,title:'New Parts Entry',message:'JC '+(x.jobCard||'')+' · '+(x.name||'Part')+' is ready for Purchaser action.',listNo:x.listNo});
  if(r==='Supervisor'&&status==='RECEIVED')out.push({id:'parts-state-arrived-'+x.listNo+'-'+x.name,type:'SPARE_PART_RECEIVED',at:activity||created,title:'Parts Arrived',message:'JC '+(x.jobCard||'')+' · '+(x.name||'Part')+' was marked arrived by Purchaser.',listNo:x.listNo});
 }
 return out;
}
function partsNotifications(){return serverPartsEvents===null||serverPartsActor!==readKey()?[]:eventPartsNotifications(serverPartsEvents)}
function systemNotifications(){
 const u=meNow(),rows=Array.isArray(stateNow().systemNotifications)?stateNow().systemNotifications:[];
 return rows.filter(n=>n&&!n.read&&(n.target===u?.id||n.target===role())).map(n=>({id:'system-'+n.id,type:'SYSTEM',at:Number(n.createdAt)||0,title:'System Notification',message:String(n.message||''),systemId:n.id}));
}
function all(){const m=new Map();for(const n of [...partsNotifications(),...systemNotifications(),...paintNotifications()])m.set(n.id,n);return [...m.values()].sort((a,b)=>b.at-a.at)}
function readThrough(){
 if(!['Manager','Supervisor','Purchaser'].includes(role()))return 0;
 try{return Number(localStorage.getItem(readKey()+'-through'))||0}catch(_){return 0}
}
function unreadRows(){
 const ids=readIds(),paint=paintReadIds(),remote=effectiveRemoteIds(),through=Math.max(readThrough(),effectiveRemoteThrough());
 return all().filter(n=>!ids.has(n.id)&&!paint.has(n.id)&&!remote.has(n.id)&&!(n.at>0&&n.at<=through));
}
function unread(){return unreadRows().length}
function ensureStyle(){if(document.getElementById('zukaitNotificationCenterStyle'))return;const s=document.createElement('style');s.id='zukaitNotificationCenterStyle';s.textContent='.zukait-notify-btn{position:relative!important;width:34px!important;height:34px!important;min-height:34px!important;padding:0!important;margin:0 4px!important;border-radius:10px!important;background:#f8fafc!important;color:#17304d!important;border:1px solid #d7e1eb!important;box-shadow:0 3px 10px #17304d12!important;font-size:17px!important}.zukait-notify-badge{position:absolute;right:-4px;top:-5px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#dc2626;color:#fff;font:800 9px/16px system-ui;text-align:center}.zukait-notify-list{display:grid;gap:4px;counter-reset:zuknotify}.zukait-notify-row{counter-increment:zuknotify;position:relative;padding:6px 7px 6px 34px;border:1px solid #dce6ef;border-radius:9px;background:#fff;color:#17304d;box-shadow:0 1px 4px #17304d0d}.zukait-notify-row:before{content:counter(zuknotify);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.zukait-notify-row b{display:block}.zukait-notify-row b{font-size:11px}.zukait-notify-row small{display:block;color:#64748b;margin-top:2px;font-size:9px}.zukait-notify-row button{margin-top:8px!important}';document.head.appendChild(s)}
function candidates(){const rows=[...document.querySelectorAll('#supervisorView .v143-header,#managerView .v135-manager-header,#managerView .v111-manager-header,#employeeView .v91-role-identity,#managerView .v91-role-identity')];if(role()==='Purchaser'){const h=document.querySelector('#managerView .section-title');if(h&&!rows.includes(h))rows.push(h)}return rows}
function inject(){
 ensureStyle();if(!meNow())return;
 for(const h of candidates()){if(h.querySelector('.zukait-notify-btn'))continue;const b=document.createElement('button');b.type='button';b.className='zukait-notify-btn';b.setAttribute('aria-label','Notifications');b.title='Notifications';b.onclick=e=>{e.stopPropagation();openCenter()};const menu=[...h.querySelectorAll('button')].find(x=>x!==b&&/☰|menu/i.test((x.textContent||'')+(x.title||'')));if(menu)h.insertBefore(b,menu);else h.appendChild(b)}
 updateBadges();
}
function updateBadges(){const n=unread(),html='🔔'+(n?'<span class="zukait-notify-badge">'+n+'</span>':'');document.querySelectorAll('.zukait-notify-btn').forEach(b=>{if(b.innerHTML!==html)b.innerHTML=html})}
function openPart(n){const no=String(n?.listNo||n||'').trim();if(!no)return;try{if(typeof closeModal==='function')closeModal()}catch(_){}const open=()=>{try{const sp=window.zukaitV2?.sparePartsMain;if(sp?.openList){sp.openList(no);return true}if(sp?.open){sp.open();setTimeout(()=>sp.openList?.(no),80);return true}}catch(_){}return false};if(!open())setTimeout(open,120)}
function markAllRead(){
 const clearedAt=Date.now();
 const ids=readIds();
 for(const n of all())ids.add(n.id);
 localStorage.setItem(readKey()+'-items',JSON.stringify([...ids]));
 // New events arriving after this acknowledgement are not suppressed.
 if(['Manager','Supervisor','Purchaser'].includes(role()))localStorage.setItem(readKey()+'-through',String(Math.max(readThrough(),clearedAt)));
 updateBadges();
 queueReceiptSync();
 const status=document.getElementById('zukaitNotifyReadStatus');
 if(status)status.textContent=navigator.onLine
   ?'All current notifications marked as read. Synchronizing across your devices.'
   :'All current notifications marked as read on this device. Server synchronization will resume when connected.';
 // Do not leave previously unread rows visible in an already-open popup.
 const list=document.querySelector('.zukait-notify-list');
 if(list)list.innerHTML='<p class="muted">No unread notifications.</p>';
}
function openCenter(){
 const rows=unreadRows();updateBadges();
 const body='<div class="zukait-notify-list">'+(rows.length?rows.slice(0,30).map(n=>'<div class="zukait-notify-row"><b>'+esc(n.title)+'</b><span>'+esc(n.message)+'</span><small>'+esc(n.at?new Date(n.at).toLocaleString():'')+'</small>'+(n.recordId?'<button class="blue" onclick="zukaitNotificationCenter.openPaintRecord(decodeURIComponent(\''+esc(encodeURIComponent(n.id).replace(/'/g,'%27'))+'\'))">'+(n.kind==='material'?'Open Material List':'Open Purchase Order')+'</button>':'')+(n.listNo?'<button class="blue" onclick="zukaitNotificationCenter.openItem(\''+esc(n.id)+'\')">Open Spare Parts</button>':'')+(!n.recordId&&!n.listNo?'<button class="blue" onclick="zukaitNotificationCenter.openItem(\''+esc(n.id)+'\')">Open notification</button>':'')+'</div>').join(''):'<p class="muted">No unread notifications.</p>')+'</div>';
 if(typeof openModal==='function')openModal('<div class="row"><h3 style="margin:0;flex:1">🔔 Notifications</h3><button class="danger" onclick="closeModal()">✕ Close</button></div><button type="button" onclick="zukaitNotificationCenter.markAllRead()">Mark all as read</button><p id="zukaitNotifyReadStatus" role="status" aria-live="polite"></p>'+body);
}
function openItem(id){
 const n=all().find(x=>x.id===id);if(!n)return;
 const owner=readKey();
 if(n.listNo){const sp=window.zukaitV2?.sparePartsMain;if(typeof sp?.openList!=='function')return;
  try{const result=sp.openList(n.listNo,role()==='Purchaser'&&n.type==='SPARE_PART_LISTED'?n.partId:undefined);Promise.resolve(result).then(ok=>{if(ok!==false&&readKey()===owner)markRead(id)}).catch(e=>console.warn('Notification could not open',e));}catch(e){console.warn('Notification could not open',e)}return;}
 if(typeof openModal!=='function')return;
 openModal('<h3>'+esc(n.title)+'</h3><p>'+esc(n.message)+'</p><button onclick="closeModal()">Close</button>');markRead(id);
}
async function refresh(){
 // Never compete with authentication on the login screen. Server notification
 // hydration starts only after secure_auth has established the logged-in user.
 const u=meNow();if(!u||!u.id){serverPartsEvents=null;serverPartsActor='';return}
 if(window.zukaitSessionPrivacy?.locked){serverPartsEvents=null;serverPartsActor='';return}
 const actor=readKey();
 if(refreshInFlight)return;
 // Hidden screens do not consume complete report history. Resume refreshes immediately.
 if(document.visibilityState==='hidden')return;
 refreshInFlight=true;
 try{
  if(navigator.onLine){
   const sp=window.zukaitV2?.sparePartsMain;
   const purchaser=role()==='Purchaser';
   const beforeParts=purchaser&&sp?.reportRows?JSON.stringify(sp.reportRows()):'';
   // Both consumers use the same complete SPARE_PARTS event history.
   // Keep the older module fallback for mixed-version QA clients.
   if(sp?.hydrateFromServerRows)await loadServerPartEvents(true);
   else {if(sp?.hydrateAuthoritativeLists)await sp.hydrateAuthoritativeLists();await loadServerPartEvents();}
   const afterParts=purchaser&&sp?.reportRows?JSON.stringify(sp.reportRows()):'';
   if(role()==='Manager')await window.refreshManagerSparePartsSummary?.(true);
   if(purchaser&&beforeParts!==afterParts){
    const host=document.getElementById('managerView');
    if(host&&!host.classList.contains('hidden')&&host.dataset.zukaitPurchaserShell==='1')await sp?.renderPurchaserDashboard?.(true);
   }
  }
 }catch(_){}finally{refreshInFlight=false}
 if(readKey()!==actor||window.zukaitSessionPrivacy?.locked)return;
 await syncReceipts();
 if(readKey()===actor&&!window.zukaitSessionPrivacy?.locked){inject();updateBadges();}
}
window.zukaitNotificationCenter={isSystemRead:id=>{const key='system-'+id;return readIds().has(key)||effectiveRemoteIds().has(key)},ackSystem:id=>markRead('system-'+id),open:openCenter,markAllRead,openPart,openItem,openPaintRecord,paintNotifications,refresh,all,unread,inject,eventPartsNotifications,normalizeServerEvent,loadServerPartEvents};
document.addEventListener('DOMContentLoaded',()=>{inject();refresh()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){receiptsLastFetch=0;refresh()}});window.addEventListener('online',refresh);window.addEventListener('focus',()=>{receiptsLastFetch=0;refresh()});setTimeout(()=>{inject();refresh()},700);setInterval(refresh,POLL_MS);
new MutationObserver(()=>inject()).observe(document.documentElement,{childList:true,subtree:true});
window.addEventListener('zukait-live-status',updateBadges);
})();
