import rules from './invoice_price_core.js';
// Use the existing costing and locking rules, not a second stock ledger.
export async function materialEntryApi(admin,user,body,computeLiveStatus){
 const reply=(code,status=409)=>({status,body:{ok:false,code}});
 if(!['Manager','Supervisor'].includes(user?.role)||!user?.id)return reply('CONSUMABLES_FORBIDDEN',403);
 const op=body.operation,input=body.input||{},rid=String(input.clientRequestId||''),jc=String(input.jobCard||'').trim().toUpperCase();
 if(!['ISSUED','ADDITIONAL','ACTUAL'].includes(op)||!/^ui-[a-zA-Z0-9-]{8,100}$/.test(rid)||!jc||jc==='ID001'||!Array.isArray(input.lines)||!input.lines.length||input.lines.length>500)return reply('INVALID_MATERIAL_ENTRY',400);
 if(input.lines.some(l=>!l||typeof l.materialId!=='string'||typeof l.brandId!=='string'||typeof l.quantity!=='number'||!Number.isFinite(l.quantity)||l.quantity<0||(op!=='ACTUAL'&&l.quantity===0)))return reply('INVALID_QUANTITY',400);
 const lines=input.lines.map(l=>({materialId:l.materialId,brandId:l.brandId,quantity:l.quantity}));
 if(op==='ACTUAL'&&(!Number.isFinite(input.actualAt)||input.actualAt<=0||input.actualAt>Date.now()+60000||!Number.isFinite(input.expectedTotal)))return reply('INVALID_ACTUAL_REVIEW',400);
 const clean={clientRequestId:rid,jobCard:jc,lines,...(op==='ACTUAL'?{actualAt:input.actualAt,expectedTotal:input.expectedTotal}:{colourCode:String(input.colourCode||''),mainPainterId:String(input.mainPainterId||''),allottedSupervisorId:String(input.allottedSupervisorId||user.id)})};
 const fingerprint=JSON.stringify([op,user.id,clean]);
 for(let attempt=0;attempt<8;attempt++){
  const {data:current,error}=await admin.from('workshop_state').select('revision,data').eq('id','main').single();
  if(error)throw error;
  const candidate=JSON.parse(JSON.stringify(current.data)),c=rules.ensureState(candidate);
  const previous=c.audit.find(a=>a.type==='MATERIAL_ENTRY_CONFIRMED'&&a.requestId===rid);
  if(previous){
   if(previous.fingerprint!==fingerprint)return reply('REQUEST_ID_CONFLICT');
   return {status:200,body:{ok:true,row:previous.receipt,server_revision:current.revision,duplicate:true}};
  }
  if([...c.issues,...c.actuals].some(x=>x.clientRequestId===rid))return reply('REQUEST_ID_CONFLICT');
  const job=(candidate.jobs||[]).find(j=>String(j.no).trim().toUpperCase()===jc);
  if(!job||job.deleted||job.archived||job.cancelled||String(job.status||'').toUpperCase()==='CANCELLED'||job.mechanicalJob||job.mechanicalChecklistId||String(job.department||'').toUpperCase()==='MECHANICAL')return reply('JOB_NOT_AVAILABLE');
  if(op==='ADDITIONAL'&&!c.issues.some(x=>x.jobCard===jc&&x.type==='issued'&&x.department==='Painting'&&x.locked&&!x.voided))return reply('NO_ISSUED_MATERIALS');
  let row;
  try{
   if(op==='ACTUAL'){
    const reopened=c.actuals.find(x=>x.jobCard===jc&&x.department==='Painting'&&!x.voided&&!x.locked&&x.managerReopen);
    if(reopened&&Number(reopened.actualAt)!==clean.actualAt)return reply('ACTUAL_DATE_CHANGED');
    row=rules.finishActual(candidate,clean,user);
    if(Math.round(row.totalCost*1000)!==Math.round(clean.expectedTotal*1000))return reply('MATERIAL_PRICE_CHANGED');
   }else row=rules.issue(candidate,{...clean,vehicle:String(job.vehicle||'')},user,op==='ISSUED'?'issued':'additional');
  }catch(e){return reply(String(e.message||'MATERIAL_ENTRY_FAILED'))}
  c.audit.push({id:'material-entry-'+rid,type:'MATERIAL_ENTRY_CONFIRMED',requestId:rid,fingerprint,entityId:row.id,jobCard:jc,by:user.id,at:Date.now(),receipt:row});
  const next=Number(current.revision)+1;
  const {data:committed,error:commitError}=await admin.rpc('zukait_commit_workshop_state_v2',{p_expected_revision:Number(current.revision),p_changed_by:user.id,p_data:candidate,p_live:computeLiveStatus(candidate,next,user.id)});
  if(commitError)throw commitError;
  if(committed?.ok)return {status:200,body:{ok:true,row,server_revision:committed.revision||next}};
 }
 return reply('MATERIAL_ENTRY_CONFLICT');
}
