// Pure transaction policy. Persistence must be performed by a scoped, atomic server transaction.
const key=v=>String(v??'').trim().toUpperCase();
const rows=v=>Array.isArray(v)?v:[];
const active=r=>r&&!r.voided;
export function planMaterialNil(snapshot,command,actor,now){
 if(!actor?.id||!['Manager','Supervisor'].includes(actor.role))throw Error('material_nil_forbidden');
 const {kind,operation,requestId}=command||{},no=key(command?.jobCard);
 if(!['consumables','paint'].includes(kind)||!['MARK','REVERSE'].includes(operation)||!no||no==='ID001'||typeof requestId!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(requestId)||!Number.isSafeInteger(now)||now<=0)throw Error('material_nil_invalid');
 const audit=rows(snapshot?.pendingMaterialNilAudit), records=rows(snapshot?.pendingMaterialNil);
 const old=audit.find(r=>r.requestId===requestId);
 if(old){
  if(old.by!==actor.id||old.jobCard!==no||old.kind!==kind||old.operation!==operation)throw Error('material_nil_request_conflict');
  return {replay:true,receipt:old};
 }
 const job=rows(snapshot?.jobs).find(j=>key(j?.no)===no);
 if(!job)throw Error('material_nil_job_not_found');
 if(operation==='MARK'&&(job.deleted||job.archived||job.delivered||job.cancelled||['CANCELLED','DELIVERED','ARCHIVED','DELETED'].includes(key(job.status))))throw Error('material_nil_job_ineligible');
 const same=r=>active(r)&&key(r.jobCard)===no;
 const painting=r=>!r.department||r.department==='Painting';
 const assigned=kind==='paint'?rows(snapshot.paintPurchasing?.orders).some(same):
 [...rows(snapshot.consumables?.issues),...rows(snapshot.consumables?.actuals)].some(r=>same(r)&&painting(r));
 const matching=records.filter(r=>key(r.jobCard)===no&&r.kind===kind);
 if(matching.length>1)throw Error('material_nil_duplicate_state');
 const prior=matching[0];
 if(operation==='MARK'&&(assigned||prior?.active))throw Error('material_nil_conflict');
 if(operation==='REVERSE'&&!prior?.active)throw Error('material_nil_not_active');
 const next=operation==='MARK'?{jobCard:no,kind,active:true,confirmedBy:actor.id,confirmedAt:now}:{...prior,active:false,reversedBy:actor.id,reversedAt:now};
 const receipt={requestId,jobCard:no,kind,operation,by:actor.id,role:actor.role,at:now,before:prior||null,after:next};
 return {replay:false,receipt,sections:{pendingMaterialNil:[...records.filter(r=>r!==prior),next],pendingMaterialNilAudit:[...audit,receipt]}};
}
