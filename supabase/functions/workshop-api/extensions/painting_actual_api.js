import { materialWorkshopFields, readMaterialWorkshop } from './material_workshop_read.js';
import costing from './invoice_price_core.js';

export async function paintingActualApi(admin,user,command,sessionHash,fingerprint){
 const fail=(code,status)=>({status,body:{ok:false,code}});
 if(!['Manager','Supervisor'].includes(user.role))return fail('CONSUMABLES_FORBIDDEN',403);
 const {clientRequestId,actualAt,lines,nil}=command||{};
 const no=String(command?.jobCard||'').trim().toUpperCase();
 if(!no||no==='ID001'||!/^[a-zA-Z0-9-]{16,92}$/.test(clientRequestId||'')||typeof nil!=='boolean'||
   !Number.isSafeInteger(actualAt)||actualAt<=0||!Array.isArray(lines)||lines.length>100||(!nil&&!lines.length)||
   lines.some(l=>typeof l?.materialId!=='string'||!l.materialId||typeof l.brandId!=='string'||!l.brandId||
     !Number.isFinite(l.quantity)||l.quantity<0||(nil&&l.quantity!==0))||
   new Set(lines.map(l=>JSON.stringify([l.materialId,l.brandId]))).size!==lines.length)return fail('INVALID_ACTUAL',400);
 const submitted=lines.map(({materialId,brandId,quantity})=>({materialId,brandId,quantity}));
 const requestFingerprint=await fingerprint(JSON.stringify({no,actualAt,lines:submitted,nil}));
 for(let attempt=0;attempt<3;attempt++){
  const {data:current,error}=await readMaterialWorkshop(admin,materialWorkshopFields.actual);
  if(error)throw error;
  const state=current.data, actuals=state.consumables?.actuals||[];
  const prior=actuals.find(x=>x.clientRequestId===clientRequestId);
  if(prior){
   if(prior.createdBy!==user.id||prior.requestFingerprint!==requestFingerprint)return fail('REQUEST_ID_CONFLICT',409);
   return {status:200,body:{ok:true,receipt:prior,server_revision:current.revision,replayed:true}};
  }
  const job=(state.jobs||[]).find(j=>String(j.no).toUpperCase()===no);
  if(!job||job.deleted||job.archived||job.cancelled||['CANCELLED','ARCHIVED','DELETED'].includes(String(job.status||'').trim().toUpperCase()))return fail('JOB_CARD_INELIGIBLE',409);
  if(actuals.some(x=>!x.voided&&x.department==='Painting'&&x.jobCard===no))return fail('ACTUAL_RECORD_EXISTS',409);
  let row;
  try{row=costing.finishActual(state,{clientRequestId,jobCard:no,lines:submitted,actualAt,stockActual:true},user);}
  catch(e){return fail(e.message,409);}
  const stockLines=row.lines.map(({materialId,brandId,actualQuantity})=>({materialId,brandId,actualQuantity}));
  const result=await admin.rpc('zukait_stock_painting_actual_atomic',{
   p_session_hash:sessionHash,p_request_id:clientRequestId,p_job_card:job.no,p_lines:stockLines,p_nil:nil,
   p_row:{...row,requestFingerprint},p_expected_revision:Number(current.revision)
  });
  if(result.error?.code==='40001')continue;
  if(result.error?.code==='42501')return fail('CONSUMABLES_FORBIDDEN',403);
  if(result.error?.code==='23505'||['JOB_CARD_INELIGIBLE','ACTUAL_RECORD_EXISTS','MATERIAL_NIL_ALREADY_MARKED'].includes(result.error?.message))
   return fail(result.error.message,409);
  if(result.error)throw result.error;
  if(result.data?.ok&&result.data.receipt)return {status:200,body:{ok:true,receipt:result.data.receipt,server_revision:result.data.revision,replayed:result.data.replayed===true}};
  return fail('ACTUAL_COMMIT_UNCONFIRMED',503);
 }
 return fail('ACTUAL_RETRY_REQUIRED',409);
}
