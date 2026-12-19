// Manager-only cancellation for Job Cards on which no employee work has started.
// Keep the original job, allocations and audit history; never delete records.
const copy=value=>JSON.parse(JSON.stringify(value));
const uuid=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function jobCancellationTransition(data,user,request,now){
 const fail=code=>({ok:false,code});
 if(user?.role!=="Manager")return fail("job_cancel_manager_required");
 if(!request||Object.keys(request).some(k=>!["jobCard","reason","requestId"].includes(k))||
    typeof request.jobCard!=="string"||!request.jobCard.trim()||request.jobCard.length>64||
    !uuid(request.requestId)||typeof request.reason!=="string")return fail("job_cancel_invalid_request");
 const reason=request.reason.trim();
 if(reason.length<3||reason.length>1000)return fail("job_cancel_reason_required");
 const audit=Array.isArray(data.jobCancellationAudit)?data.jobCancellationAudit:[];
 const prior=audit.find(row=>row.requestId===request.requestId);
 if(prior)return prior.actorId===String(user.id)&&prior.jobCard===request.jobCard.trim().toUpperCase()&&prior.reason===reason
   ?{ok:true,replay:true,receipt:copy(prior),data:copy(data),job:(data.jobs||[]).find(j=>j.no===prior.jobCard)}
   :fail("job_cancel_request_conflict");
 const job=(data.jobs||[]).find(row=>String(row?.no).trim().toUpperCase()===request.jobCard.trim().toUpperCase());
 if(!job||job.no==="ID001"||job.deleted||job.archived)return fail("job_cancel_not_available");
 if(job.cancelled||String(job.status||"").toUpperCase()==="CANCELLED")return fail("job_cancel_already_cancelled");
 const deliveredAt=job.deliveredAt==null||job.deliveredAt===""||String(job.deliveredAt)==="0"?0:(typeof job.deliveredAt==="number"?job.deliveredAt:Date.parse(String(job.deliveredAt)));
 if(job.delivered||String(job.status||"").toUpperCase()==="DELIVERED"||job.deliveryDate||(Number.isFinite(deliveredAt)&&deliveredAt>0))return fail("job_cancel_closed");
 const assignments=(data.assign||[]).filter(row=>row&&String(row.job)===String(job.no)&&!row.cancelled);
 const assignmentIds=new Set(assignments.map(row=>String(row.id)));
 const sessions=(data.sessions||[]).filter(row=>row&&(
   String(row.job)===String(job.no)||assignmentIds.has(String(row.assignmentId))
 ));
 const stage=String(job.status||"").trim().toUpperCase(),qc=job.qcWorkflow||{};
 const started=job.completed===true||!!job.completedAt||job.qcPassed===true||qc.painting?.result==="PASS"||qc.final?.result==="PASS"||["COMPLETED","WORKING","IN_PROGRESS","IN PROGRESS","WIP","WORK_STARTED","READY","READY_TO_DELIVER","PAINTING_QC","FINAL_QC"].includes(stage)||
   assignments.some(row=>row.completed||row.started===true||Number(row.startedAt||row.startAt||row.workStartedAt||0)>0||Number(row.actual||0)>0||Number(row.worked||0)>0||Number(row.actualMinutes||row.workedMinutes||0)>0)||
   sessions.length>0;
 if(started)return fail("job_cancel_work_started_use_foc");
 const next=copy(data),at=Number(now);
 const nextJob=next.jobs.find(row=>String(row.no)===String(job.no));
 nextJob.cancelled=true;nextJob.status="CANCELLED";nextJob.cancelledAt=at;
 nextJob.cancelledBy=String(user.id);nextJob.cancelledByName=String(user.name||user.id);
 nextJob.cancellationReason=reason;nextJob.editRevision=Number(nextJob.editRevision||0)+1;
 for(const row of next.assign||[])if(row&&String(row.job)===String(job.no)&&!row.cancelled){
   row.cancelled=true;row.cancelledAt=at;row.cancelledBy=String(user.id);row.cancellationReason=reason;
 }
 const receipt={requestId:request.requestId,jobCard:String(job.no),actorId:String(user.id),
   actorName:String(user.name||user.id),at,reason,assignmentCount:assignments.length};
 next.jobCancellationAudit=[...audit,receipt];
 return {ok:true,replay:false,data:next,job:nextJob,receipt};
}
