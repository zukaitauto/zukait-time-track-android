import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const {QA_MANAGER_TOKEN,QA_SUPERVISOR_TOKEN,QA_JOB,QA_MATERIAL,QA_BRAND,QA_EPOCH,ZUKAIT_B8_TEST_KEY}=process.env;
for(const v of [QA_MANAGER_TOKEN,QA_SUPERVISOR_TOKEN,QA_JOB,QA_MATERIAL,QA_BRAND,QA_EPOCH,ZUKAIT_B8_TEST_KEY])assert.ok(v,'Missing QA fixture');
const url='https://omqgkqknbdcnotabffek.supabase.co/functions/v1/workshop-api-job-save-archive-qa';
async function call(token,body,expected=200){
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',apikey:ZUKAIT_B8_TEST_KEY,'x-zukait-session':token},body:JSON.stringify({...body,jobIdentityEpoch:Number(QA_EPOCH)}),signal:AbortSignal.timeout(45000)});
 const data=await res.json();assert.equal(res.status,expected,body.action+': '+String(data.code));return data;
}
const get=token=>call(token,{action:'job_card_edit',operation:'GET',jobCard:QA_JOB});
const edit=async(token,manager)=>{
 const before=await get(token),notes='Package D '+randomUUID();
 const result=await call(token,{action:manager?'manager_job_full_edit':'job_card_edit',operation:manager?'FULL_EDIT':'EDIT',jobCard:QA_JOB,expectedEditRevision:Number(before.job.editRevision||0),fieldEdit:true,expectedJob:before.edit_baseline||before.job,patch:{notes},reason:'QA acceptance',...(manager?{expectedAssignments:[],allocations:[]}:{})});
 assert.equal(result.ok,true);assert.equal((await get(token)).job.notes,notes);console.log('PASS '+(manager?'Manager':'Supervisor')+' job edit');
};
await edit(QA_MANAGER_TOKEN,true);
await edit(QA_SUPERVISOR_TOKEN,false);
const lines=q=>[{materialId:QA_MATERIAL,brandId:QA_BRAND,quantity:q}];
const issue={operation:'ADDITIONAL',jobCard:QA_JOB,clientRequestId:randomUUID(),lines:lines(1)};
const issued=await call(QA_MANAGER_TOKEN,{action:'consumables_issue_command',command:issue});assert.equal(issued.ok,true);
const baseline={createdAt:issued.receipt.createdAt??null,correctedAt:issued.receipt.correctedAt??null,lines:lines(1)};
const correction={operation:'CORRECT',issueId:issued.receipt.id,clientRequestId:randomUUID(),expectedRevision:issued.server_revision,reason:'QA correction',lines:lines(3),baseline};
const mutate=(command,status=200)=>call(QA_MANAGER_TOKEN,{action:'consumables_issue_mutation_command',command},status);
const corrected=await mutate(correction);assert.equal(corrected.receipt.lines[0].quantity,3);
assert.equal((await mutate(correction)).replayed,true);
const stale=await mutate({...correction,clientRequestId:randomUUID(),expectedRevision:corrected.server_revision,lines:lines(2)},409);assert.equal(stale.code,'ISSUE_BASELINE_CONFLICT');
const cancelled=await mutate({operation:'CANCEL',issueId:issued.receipt.id,clientRequestId:randomUUID(),expectedRevision:corrected.server_revision,reason:'QA cleanup'});assert.equal(cancelled.receipt.voided,true);
assert.equal((await get(QA_MANAGER_TOKEN)).ok,true);
console.log('PASS assignment, correction, replay, stale rejection, cancellation and combined read');
