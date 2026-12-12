import {qcTransition} from '../qc_delivery_rules.js';

export async function saveTargetedQc(admin,user,body,now,fingerprint){
 const fail=(code,status=409)=>({body:{ok:false,code},status});
 const operation=body.operation;
 const job=String(body.jobCard||'').trim().toUpperCase();
 if(!job||!Number.isSafeInteger(Number(body.expectedQcRevision))||body.expectedQcRevision==null||Number(body.expectedQcRevision)<0)
  return fail('invalid_qc_input',400);
 // Bind retries to the authenticated actor, stable Job Card and original intent.
 const payload={operation,result:body.result??null,reason:String(body.reason||'').trim(),expectedQcRevision:Number(body.expectedQcRevision)};
 let requestId=body.requestId;
 if(requestId==null){
  const digest=await fingerprint(JSON.stringify([user.id,job,payload]));
  requestId='qc-'+[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');
 }
 if(typeof requestId!=='string'||!/^qc-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId))
  return fail('invalid_qc_request',400);
 const args={p_job_no:job,p_changed_by:user.id,p_request_id:requestId,p_request_payload:payload};
 const {data:current,error:readError}=await admin.rpc('zukait_read_workshop_qc_target',args);
 if(readError)throw readError;
 const refused=code=>fail(code==='conflict'?'qc_conflict':code||'qc_unavailable',code==='qc_permission_denied'?403:409);
 const success=(job,revision,duplicate)=>({status:200,body:{ok:true,job,server_revision:revision,duplicate:!!duplicate}});
 if(!current?.ok)return refused(current?.code);
 if(current.duplicate)return success(current.job,current.revision,true);
 const transition=qcTransition(current.data,user,{...payload,jobCard:job},now);
 if(!transition.ok)return refused(transition.code);
 const {data:saved,error:writeError}=await admin.rpc('zukait_commit_workshop_state_qc_target',{
  ...args,p_expected_revision:current.revision,p_qc_workflow:transition.job.qcWorkflow,p_qc_passed:transition.job.qcPassed
 });
 if(writeError)throw writeError;
 if(!saved?.ok)return refused(saved?.code);
 return success(saved.job||transition.job,saved.revision,saved.duplicate);
}
