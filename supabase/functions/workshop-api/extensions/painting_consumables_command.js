import C from './invoice_price_core.js';
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export function paintingConsumablesTransition(current,actor,command){
 const fail=code=>({ok:false,code});
 if(!['Manager','Supervisor'].includes(actor?.role)||!actor.id)return fail('CONSUMABLES_FORBIDDEN');
 const {operation,requestId,input}=command||{};
 if(!['ISSUE','ADDITIONAL','ACTUAL','CORRECT_ISSUE','CORRECT_ACTUAL','REOPEN','VOID'].includes(operation)||typeof requestId!=='string'||!/^pc-[a-zA-Z0-9_-]{10,100}$/.test(requestId)||!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>100000)return fail('INVALID_COMMAND');
 if(['CORRECT_ACTUAL','REOPEN','VOID'].includes(operation)&&actor.role!=='Manager')return fail('MANAGER_ONLY');
 const data=JSON.parse(JSON.stringify(current)),c=C.ensureState(data);
 const prior=c.audit.find(a=>a.type==='PAINTING_COMMAND'&&a.requestId===requestId);
 if(prior)return prior.by===actor.id&&same(prior.fingerprint,{operation,input})?{ok:true,data:current,receipt:prior.receipt,duplicate:true}:fail('REQUEST_ID_CONFLICT');
 const creation=['ISSUE','ADDITIONAL','ACTUAL'].includes(operation);
 const target=creation?null:(operation==='CORRECT_ISSUE'||operation==='VOID'&&input.kind==='issue'?c.issues:c.actuals).find(x=>x.id===input.id&&!x.voided);
 if(!creation&&(!target||target.department!==C.DEPT))return fail('RECORD_NOT_FOUND');
 const jc=String(creation?input.jobCard:target.jobCard).trim().toUpperCase();
 if(creation&&(!jc||jc==='ID001'||(data.jobs||[]).filter(j=>String(j.no).trim().toUpperCase()===jc&&!j.deleted&&!j.archived&&!j.cancelled).length!==1))return fail('JOB_CARD_NOT_FOUND');
 if(operation==='VOID'&&!['issue','actual'].includes(input.kind))return fail('INVALID_COMMAND');
 try{
 let row;
 switch(operation){
 case 'ISSUE':case 'ADDITIONAL':row=C.issue(data,{...input,jobCard:jc,clientRequestId:requestId},actor,operation==='ISSUE'?C.TYPES.ISSUED:C.TYPES.ADDITIONAL);break;
 case 'ACTUAL':row=C.finishActual(data,{...input,jobCard:jc,clientRequestId:requestId},actor);break;
 case 'CORRECT_ISSUE':row=C.managerCorrectIssue(data,input.id,input.patch,actor,input.reason);break;
 case 'CORRECT_ACTUAL':row=C.managerCorrectActual(data,input.id,input.lines,actor,input.reason);break;
 case 'REOPEN':row=C.managerReopenActual(data,input.id,actor,input.reason);break;
 case 'VOID':row=C.managerVoid(data,input.kind,input.id,actor,input.reason);break;
 }
 const receipt={id:row.id,jobCard:row.jobCard,totalCost:row.totalCost??null};
 c.audit.push({id:requestId,type:'PAINTING_COMMAND',requestId,by:actor.id,at:Date.now(),fingerprint:{operation,input},receipt});
 return {ok:true,data,receipt};
 }catch(e){return fail(String(e?.message||'CONSUMABLES_COMMAND_FAILED'));}
}
