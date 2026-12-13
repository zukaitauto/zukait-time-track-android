// Session roles and the current server job, never submitted role/status, own edits.
const copy=v=>JSON.parse(JSON.stringify(v));
const fields=['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount'];
const fullFields=['receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','intakeOdometer','intakeOdometerUnit','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','deliveredAt','deliveryDate'];
const calendarDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export const closedDelivery=j=>Boolean(j?.delivered)||String(j?.status||'').trim().toUpperCase()==='DELIVERED'||Boolean(j?.deliveryDate)||(Number(j?.deliveredAt)||0)>0||(typeof j?.deliveredAt==='string'&&Number.isFinite(Date.parse(j.deliveredAt))&&Date.parse(j.deliveredAt)>0&&j.deliveredAt!=='0');
export const staffFullEditAllowed=(job,user)=>['Supervisor','Receptionist'].includes(user?.role)&&!closedDelivery(job);
const identity=['make','model','year','reg','vin','customer','mobile','jobType','insuranceCompany','claimNo'];
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
// Versioned field audit: sparse before/after retain existing reader shape.
// Presence lists distinguish absent properties from explicit JSON null.
// Compare nested objects canonically; arrays remain ordered values.
export function changedFieldAudit(before,after){
 const old=before||{},next=after||{};
 const keys=[...new Set([...Object.keys(old),...Object.keys(next)])].sort();
 const changed=keys.filter(k=>!same(old[k],next[k])||Object.hasOwn(old,k)!==Object.hasOwn(next,k));
 return {auditVersion:2,changedFields:changed,
  before:Object.fromEntries(changed.filter(k=>Object.hasOwn(old,k)).map(k=>[k,copy(old[k])])),
  after:Object.fromEntries(changed.filter(k=>Object.hasOwn(next,k)).map(k=>[k,copy(next[k])]))};
}
function canonical(v){return Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}
// Each editable field owns its legacy aliases and dependent authoritative data.
// A fresh server snapshot is still committed using the existing revision CAS.
const fieldGroups={
 make:['make','model','vehicle','brand','vehicleMake','vehicleModel'],
 model:['make','model','vehicle','brand','vehicleMake','vehicleModel'],
 reg:['reg','registration','registrationNo'],
 vin:['vin','VIN','vinNumber','chassis','chassisNo'],
 year:['year','modelYear','vehicleYear'],
 customer:['customer','customerName'],
 mobile:['mobile','customerMobile','customerContact','contact','phone','tel'],
 color:['color','colour'],colorCode:['colorCode','colourCode'],
 notes:['notes','jobNotes','remarks'],
 customerAddress:['customerAddress','address'],
 workDescription:['workDescription','work_description','workDescriptions','description','descriptions','workDetails','requestedWork'],
 jobIntakeOdometer:['jobIntakeOdometer','intakeOdometer','odometer','jobIntakeOdometerUnit','jobIntakeUnit','intakeOdometerUnit','odometerUnit'],
 jobIntakeOdometerUnit:['jobIntakeOdometer','intakeOdometer','odometer','jobIntakeOdometerUnit','jobIntakeUnit','intakeOdometerUnit','odometerUnit'],
 jobType:['jobType','insuranceCompany','insurance','claimNo','claimNumber','claim','creditAccount','amount','finalInvoiceAmount','invoiceAmount'],
 insuranceCompany:['jobType','insuranceCompany','insurance','claimNo','claimNumber','claim'],
 claimNo:['jobType','insuranceCompany','insurance','claimNo','claimNumber','claim'],
 creditAccount:['jobType','creditAccount'],
 amount:['jobType','amount','finalInvoiceAmount','invoiceAmount'],
 invoiceDate:['invoiceDate','finalInvoiceAmount','invoiceAmount'],
 createdAt:['createdAt','receptionLocationDate'],
 receptionLocation:['receptionLocation','receptionLocationDate','createdAt','delivered','deliveredAt','deliveryDate','vehicleMovements'],
 receptionLocationDate:['receptionLocation','receptionLocationDate','createdAt','delivered','deliveredAt','deliveryDate','vehicleMovements'],
 deliveredAt:['delivered','deliveredAt','deliveryDate'],
 deliveryDate:['delivered','deliveredAt','deliveryDate'],
};
const editIdentity=['no','id','receptionNo','directReceptionJob','cancelled','archived','deleted'];
export function jobFieldEditBaseline(job){
 const keys=new Set([...editIdentity,'editRevision','status','delivered','deliveredAt','deliveryDate',...fields,...fullFields,...Object.values(fieldGroups).flat()]);
 return Object.fromEntries([...keys].filter(k=>Object.prototype.hasOwnProperty.call(job,k)).map(k=>[k,copy(job[k])]));
}
function fieldEditConflicts(old,baseline,patch){
 if(!baseline||typeof baseline!=='object'||Array.isArray(baseline)||String(baseline.no)!==String(old.no))return true;
 if(editIdentity.some(k=>!same(old[k],baseline[k]))||closedDelivery(old)!==closedDelivery(baseline))return true;
 return Object.keys(patch).some(k=>(fieldGroups[k]||[k]).some(key=>!same(old[key],baseline[key])));
}
export function optionalJobAmount(value){
 if(value==null||value==='')return {ok:true,value:null};
 if(!['string','number'].includes(typeof value)||!/^\d+(?:\.\d{1,3})?$/.test(String(value).trim()))return {ok:false};
 const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=1000000?{ok:true,value:n}:{ok:false};
}
export function jobEditProjection(job){
 return Object.fromEntries(['no','vehicle','createdAt','delivered','receptionNo','directReceptionJob','editRevision',...fields].filter(k=>k in job).map(k=>[k,copy(job[k])]));
}
// Read-only Job Card fields, separate from editable fields and cost/time records.
export function jobViewProjection(job){
 const viewFields=['receptionLocation','receptionLocationDate','id','status','completed','cancelled','deliveredAt','deliveryDate','promiseDate','finalInvoiceAmount','invoiceAmount','invoiceDate',
 'vehicleMake','vehicleModel','brand','modelYear','vehicleYear','registration','registrationNo','VIN','vinNumber','chassis','chassisNo',
 'customerName','customerMobile','customerContact','contact','phone','tel','email','customerAddress','address',
 'colour','colourCode','insurance','claimNumber','claim','jobNotes','workDescription','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','remarks',
 'creditAccount','intakeOdometer','intakeOdometerUnit','jobIntakeOdometer','jobIntakeOdometerUnit','jobIntakeUnit','odometer','odometerUnit'];
 return {...jobEditProjection(job),...Object.fromEntries(viewFields.filter(k=>k in job).map(k=>[k,copy(job[k])]))};
}
// Legacy Reception intake stored the work description only in the creation audit.
// Read it for display without changing the job or resurrecting an explicitly cleared field.
export async function jobViewWithIntakeDescription(admin,job){
 const view=jobViewProjection(job);
 if(typeof job.workDescription==='string')return view;
 const existing=['work_description','workDescriptions','description','descriptions','workDetails','requestedWork'];
 if(existing.some(k=>job[k]!=null&&String(job[k]).trim()))return view;
 if(!job.directReceptionJob&&!String(job.v2EventId||'').startsWith('rc-direct-'))return view;
 let creation=null;
 const direct=await admin.from('workshop_direct_job_audit').select('reason,after_data').eq('job_card',String(job.no)).is('before_data',null).order('id',{ascending:true}).limit(1).maybeSingle();
 if(direct.error)throw direct.error;
 if(String(direct.data?.after_data?.no||'')===String(job.no))creation=direct.data;
 if(!creation&&job.receptionNo){
  const legacy=await admin.from('workshop_reception_audit').select('reason,after_data').eq('rc_no',job.receptionNo).eq('operation','CREATE_DIRECT_JOB').order('id',{ascending:true}).limit(1).maybeSingle();
  if(legacy.error)throw legacy.error;
  if(String(legacy.data?.after_data?.job_card||'')===String(job.no))creation=legacy.data;
 }
 const text=String(creation?.reason||'').trim();
 if(text&&!['Linked Job Card intake','Direct Job intake'].includes(text)&&!text.startsWith('Supervisor Quick Entry:'))view.workDescription=text;
 return view;
}
export function jobEditTransition(data,user,request,now){
 const error=code=>({ok:false,code});
 if(!['Manager','Supervisor','Receptionist'].includes(user?.role))return error('job_edit_forbidden');
 const old=(data.jobs||[]).find(j=>String(j?.no)===String(request.jobCard));
 if(!old||old.no==='ID001'||old.deleted||old.archived||old.cancelled||String(old.status).toUpperCase()==='CANCELLED')return error('job_not_available');
 if(closedDelivery(old)&&user.role!=='Manager')return error('job_edit_manager_required');
 const fieldEdit=request.fieldEdit===true&&!request.newJobNumber;
 if(!Number.isSafeInteger(Number(request.expectedEditRevision))||Number(request.expectedEditRevision)<0||Number(request.expectedEditRevision)>Number(old.editRevision||0)||(!fieldEdit&&Number(request.expectedEditRevision)!==Number(old.editRevision||0)))return error('job_edit_conflict');
 const patch=request.patch;
 const managerFull=request.operation==='FULL_EDIT'&&user.role==='Manager';
 const staffFull=request.operation==='PRE_DELIVERY_FULL_EDIT'&&staffFullEditAllowed(old,user);
 if(request.operation==='PRE_DELIVERY_FULL_EDIT'&&!staffFull)return error('job_edit_forbidden');
 const full=managerFull||staffFull;
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!fields.includes(k)&&!(full&&fullFields.includes(k))))return error('job_edit_invalid_fields');
 if(staffFull&&(Object.keys(patch).some(k=>['deliveredAt','deliveryDate','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','intakeOdometer','intakeOdometerUnit'].includes(k))||('invoiceDate' in patch&&old.finalInvoiceAmount!=null&&old.finalInvoiceAmount!=='')||('jobType' in patch&&String(patch.jobType).toUpperCase()==='INSURANCE'&&String(old.jobType||'').toUpperCase()!=='INSURANCE')))return error('job_edit_protected_fields');
 if(fieldEdit&&fieldEditConflicts(old,request.expectedJob,patch))return error('job_edit_conflict');
 if(managerFull&&!fieldEdit&&!same(old,request.expectedJob))return error('job_edit_conflict');
 const reason=String(request.reason||'').trim();if(!reason||reason.length>2000)return error('job_edit_reason_required');
 const next={...old};
 for(const [k,v] of Object.entries(patch)){
  if(k==='receptionLocation'){
   if(!full||!['VIW','VWC'].includes(v))return error('job_edit_invalid_location');
   if((old.delivered||old.cancelled||old.archived||['DELIVERED','CANCELLED','ARCHIVED','DELETED'].includes(String(old.status||'').toUpperCase()))&&v!==old.receptionLocation)return error('job_edit_location_closed');
   next.receptionLocation=v;
  }else if(k==='receptionLocationDate'){
   if(!full||!calendarDate(v))return error('job_edit_invalid_location_date');
   next.receptionLocationDate=v;
  }else if(k==='amount'){
   const parsed=optionalJobAmount(v);if(!parsed.ok)return error('job_edit_invalid_amount');
   if(old.finalInvoiceAmount!=null&&old.finalInvoiceAmount!==''&&parsed.value!==Number(old.finalInvoiceAmount)){
    if(!managerFull||parsed.value===null)return error('job_edit_invoice_authoritative');
    next.finalInvoiceAmount=parsed.value;next.invoiceAmount=parsed.value;
    const audit={operation:'FINAL_INVOICE_CORRECTION',by:user.id,name:user.name||user.id,at:now,from:Number(old.finalInvoiceAmount),to:parsed.value,reason};
    next.financialAudit=[...(old.financialAudit||[]),audit];next.qcWorkflow={...(old.qcWorkflow||{}),revision:Number(old.qcWorkflow?.revision||0)+1,history:[...(old.qcWorkflow?.history||[]),audit]};
   }
   next.amount=parsed.value;
  }else if(k==='jobIntakeOdometer'&&full){
   if(v!==null&&(!Number.isFinite(v)||v<0||v>100000000))return error('job_edit_invalid_fields');next[k]=v;
  }else if(k==='deliveredAt'&&full){
   if(!old.delivered||!Number.isFinite(v)||v<=0||!Number.isFinite(new Date(v).getTime()))return error('job_edit_invalid_fields');next[k]=v;
  }else if(k==='createdAt'&&full){
   if(!Number.isFinite(v)||v<=0||!Number.isFinite(new Date(v).getTime()))return error('job_edit_invalid_fields');next.createdAt=v;
  }else{
   if(typeof v!=='string'||v.length>(k==='workDescription'?10000:['notes','customerAddress'].includes(k)?2000:200))return error('job_edit_invalid_fields');
   next[k]=v.trim();
   if(full&&['promiseDate','invoiceDate','deliveryDate'].includes(k)&&next[k]&&!calendarDate(next[k]))return error('job_edit_invalid_fields');
   if(k==='deliveryDate'&&!old.delivered)return error('job_edit_invalid_fields');
   if(k==='email'&&next[k]&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next[k]))return error('job_edit_invalid_fields');
   if(k==='jobIntakeOdometerUnit'&&!['KM','MILES'].includes(next[k].toUpperCase()))return error('job_edit_invalid_fields');
  }
  if(!full&&old.receptionNo&&identity.includes(k)&&String(next[k]||'')!==String(old[k]||''))return error('job_edit_linked_identity');
 }
 if(full){const prior=old.receptionLocation||'VIW',desired=next.receptionLocation||prior,changed=desired!==prior; if('receptionLocationDate' in patch&&!changed)return error('job_edit_invalid_location_date'); if(changed){const today=new Date(now+14400000).toISOString().slice(0,10),date=patch.receptionLocationDate||today;const created=old.createdAt==null?null:new Date(Number(old.createdAt)+14400000),opened=created&&Number.isFinite(created.getTime())?created.toISOString().slice(0,10):null,last=old.vehicleMovements?.at(-1)?.date||old.receptionLocationDate;if(!calendarDate(date)||date>today||(opened&&date<opened)||(last&&date<last))return error('job_edit_invalid_location_date');next.receptionLocationDate=date;next.vehicleMovements=[...(old.vehicleMovements||[]),{from:prior,expected:prior,to:desired,date,reason,by:user.id,at:now}];}}
 if(full&&'jobIntakeOdometerUnit' in patch)next.jobIntakeOdometerUnit=next.jobIntakeOdometerUnit.toUpperCase();
 if(full&&'jobIntakeOdometer' in patch&&'odometer' in old)next.odometer=next.jobIntakeOdometer;
 if(full&&'jobIntakeOdometerUnit' in patch)for(const k of ['odometerUnit','jobIntakeUnit'])if(k in old)next[k]=next.jobIntakeOdometerUnit;
 if(full&&'notes' in patch)for(const k of ['jobNotes','remarks'])if(k in old)next[k]=next.notes;
 if(full&&'deliveredAt' in patch)next.deliveryDate=new Date(next.deliveredAt+14400000).toISOString().slice(0,10);
 if(full&&'customerAddress' in patch&&'address' in old)next.address=next.customerAddress;
 if(full&&'workDescription' in patch)for(const key of ['work_description','workDescriptions','description','descriptions','workDetails','requestedWork'])if(key in old)next[key]=next.workDescription;
 if('reg' in patch)next.reg=next.reg.toUpperCase();
 if('vin' in patch){next.vin=next.vin.toUpperCase().replace(/[^A-Z0-9]/g,'');if(next.vin.length>32)return error('job_edit_invalid_fields');}
 if('year' in patch&&next.year&&(!/^\d{4}$/.test(next.year)||Number(next.year)<1900||Number(next.year)>2100))return error('job_edit_invalid_fields');
 if(('make' in patch&&!next.make)||('model' in patch&&!next.model)||('reg' in patch&&!next.reg))return error('job_edit_invalid_fields');
 if('jobType' in patch&&!['CASH','CREDIT','INSURANCE'].includes(next.jobType.toUpperCase()))return error('job_edit_invalid_fields');
 if(('jobType' in patch||'insuranceCompany' in patch)&&String(next.jobType).toUpperCase()==='INSURANCE'&&!next.insuranceCompany)return error('job_edit_invalid_fields');
 if('make' in patch||'model' in patch){next.vehicle=[next.make,next.model].filter(Boolean).join(' ');next.brand=next.make;}
 if('customer' in patch)next.customerName=next.customer;
 if('mobile' in patch)next.customerMobile=next.mobile;
 if('insuranceCompany' in patch)next.insurance=next.insuranceCompany;
 if('vin' in patch){next.vinNumber=next.vin;next.chassis=next.vin;}
 if('claimNo' in patch)next.claimNumber=next.claimNo;
 next.editRevision=Number(old.editRevision||0)+1;
 const candidate=copy(data),index=candidate.jobs.findIndex(j=>String(j.no)===String(old.no));candidate.jobs[index]=next;
 if(managerFull){
  const assignments=(data.assign||[]).filter(a=>a.job===old.no&&!a.cancelled);
  const expected=request.expectedAssignments;
  if(!Array.isArray(expected)||(!fieldEdit&&!same(assignments.map(a=>({id:a.id,suggested:a.suggested})),expected)))return error('job_edit_conflict');
  if(!Array.isArray(request.allocations)||(!fieldEdit&&request.allocations.length!==assignments.length)||new Set(request.allocations.map(a=>a.id)).size!==request.allocations.length)return error('job_edit_invalid_fields');
  if(fieldEdit&&request.allocations.some(update=>{const prior=assignments.find(a=>a.id===update.id),baseline=expected.find(a=>a.id===update.id);return !prior||!baseline||!same(prior.suggested,baseline.suggested);}))return error('job_edit_conflict');
  for(const update of request.allocations){
   const prior=assignments.find(a=>a.id===update.id);
   if(!prior||!Number.isSafeInteger(update.minutes)||update.minutes<=0||update.minutes>1000000)return error('job_edit_invalid_fields');
   const a=candidate.assign.find(a=>a.id===update.id);a.suggested=update.minutes;
   if(prior.suggested!==update.minutes)(candidate.suggestedEdits??=[]).push({job:old.no,assignmentId:a.id,emp:a.emp,oldMinutes:prior.suggested,newMinutes:update.minutes,reason,by:user.id,at:now});
  }
 }
 (candidate.jobEdits??=[]).push({job:old.no,operation:'JOB_CARD_EDIT',before:full?copy(old):jobEditProjection(old),after:full?copy(next):jobEditProjection(next),reason,by:user.id,byName:user.name||user.id,at:now});
 return {ok:true,data:candidate,job:next};
}
export function preserveJobEditAuthority(candidate,current,user){
 const byNo=new Map((current.jobs||[]).map(j=>[String(j.no),j]));
 const protectedFields=[...fields,...fullFields,'odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','createdAt','vehicle','brand','customerName','customerMobile','vinNumber','chassis','claimNumber','insurance','editRevision','directReceptionJob'];
 for(const j of candidate.jobs||[]){const old=byNo.get(String(j.no));if(!old)continue;
  if('vehicleMovements' in old)j.vehicleMovements=copy(old.vehicleMovements);else delete j.vehicleMovements;
  // Vehicle location changes use the audited dedicated edit, never snapshot saves.
  if('receptionLocation' in old)j.receptionLocation=copy(old.receptionLocation);else delete j.receptionLocation;
  if('receptionLocationDate' in old)j.receptionLocationDate=copy(old.receptionLocationDate);else delete j.receptionLocationDate;
  // Dedicated edits survive stale snapshot saves; all delivered details are Manager-only.
  if(Number(j.editRevision||0)!==Number(old.editRevision||0)||!['Manager','Supervisor'].includes(user?.role)||(closedDelivery(old)&&user.role!=='Manager')){
   for(const k of protectedFields){if(k in old)j[k]=copy(old[k]);else delete j[k];}
  }
  const parsed=optionalJobAmount(j.amount);if(!parsed.ok)j.amount=old.amount;
  if(closedDelivery(old)&&user?.role!=='Manager')for(const k of ['delivered','deliveredAt','deliveredBy','deliveredByName','deliveryDate','status','createdAt']){if(k in old)j[k]=copy(old[k]);else delete j[k];}
  if(old.finalInvoiceAmount!=null&&old.finalInvoiceAmount!=='')j.amount=Number(old.finalInvoiceAmount);
  // Display-only casing/outer whitespace must not create a business edit.
  // Keep the stored representation and its aliases stable across snapshot saves.
  // Explicit job edits remain separately audited. Do not guess model aliases.
  const equivalentLabel=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.trim().toUpperCase()===b.trim().toUpperCase();
  // Scoped catalogue spelling variants only; no generic punctuation stripping.
  const modelKey=(make,model)=>{
   if(typeof make!=='string'||typeof model!=='string')return null;
   const m=make.trim().toUpperCase(),v=model.trim().toUpperCase();
   if(m==='TOYOTA'&&(v==='RAV 4'||v==='RAV4'))return 'toyota:RAV4';
   if(m==='MAZDA'&&(v==='CX9'||v==='CX-9'))return 'mazda:CX-9';
   return null;
  };
  const oldKey=modelKey(old.make,old.model);
  const modelEquivalent=same(j.model,old.model)||equivalentLabel(j.model,old.model)||(oldKey!==null&&oldKey===modelKey(j.make,j.model));
  if((same(j.make,old.make)||equivalentLabel(j.make,old.make))&&modelEquivalent){
   for(const k of ['make','model','vehicle','brand','vehicleMake','vehicleModel']){
    if(k in old)j[k]=copy(old[k]);else delete j[k];
   }
  }
  const changed=fields.some(k=>!same(j[k],old[k]));
  if(changed){j.editRevision=Number(old.editRevision||0)+1;(candidate.jobEdits??=[]).push({job:old.no,operation:'JOB_CARD_SNAPSHOT_EDIT',...changedFieldAudit(jobEditProjection(old),jobEditProjection(j)),by:user.id,at:Date.now()});}
 }
 return candidate;
}
