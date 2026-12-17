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
 // Sort by recorded delivery, not Job Card creation or promise date.
 function deliveryTimestamp(job){
  function parse(value){
   if(typeof value==='number')return Number.isFinite(value)&&value>0&&value<=8640000000000000?value:0;
   if(typeof value!=='string')return 0;
   const v=value.trim();
   if(!v)return 0;
   if(/^\d{13}$/.test(v))return parse(Number(v));
   const local=v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
   if(local){
    const [,day,month,year]=local.map(Number),t=Date.UTC(year,month-1,day),d=new Date(t);
    return d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day&&t>0?t:0;
   }
   if(!/^\d{4}-\d{2}-\d{2}(?:$|T| )/.test(v))return 0;
   const t=Date.parse(v);
   return Number.isFinite(t)&&t>0?t:0;
  }
  return parse(job?.deliveredAt)||parse(job?.deliveryDate);
 }
 // Delivered backlog is derived from confirmed records only; no new persisted state.
 function deliveredPending(snapshot,jobs){
  if(!snapshot||!Array.isArray(jobs))throw new Error('CONFIRMED_STATE_AND_ELIGIBLE_JOBS_REQUIRED');
  const unique=new Map();
  for(const j of jobs){
   const no=key(j?.no),status=key(j?.status);
   if(!no||no==='ID001'||j.deleted||j.archived||j.cancelled||['CANCELLED','ARCHIVED','DELETED'].includes(status))continue;
   if(j.delivered!==true&&status!=='DELIVERED')continue;
   if(!unique.has(no))unique.set(no,j);
  }
  return [...unique.values()].sort((a,b)=>deliveryTimestamp(b)-deliveryTimestamp(a)||key(b.no).localeCompare(key(a.no),'en',{numeric:true})).map(job=>{
   const consumables=materialStatus(snapshot,job.no),paint=paintStatus(snapshot,job.no);
   return {job,consumables,paint,consumablesPending:!['FINALISED','NIL PURCHASE'].includes(consumables),paintPending:!['RECEIVED','NIL PURCHASE'].includes(paint)};
  }).filter(x=>x.consumablesPending||x.paintPending);
 }
 const colours=Object.freeze({
  SUGGESTED:Object.freeze({background:'#FFF3DA',border:'#E9A32B',text:'#986000'}),
  FINALISED:Object.freeze({background:'#E8F6EC',border:'#29965B',text:'#18733C'}),
  'NIL PURCHASE':Object.freeze({background:'#E8F1FF',border:'#3979D5',text:'#1957AD'})
 });
 return Object.freeze({materialStatus,paintStatus,nilStatus,canMarkNil,project,deliveredPending,deliveryTimestamp,colours});
});
