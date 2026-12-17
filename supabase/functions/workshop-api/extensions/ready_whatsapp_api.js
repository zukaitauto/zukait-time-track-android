import {qcStatus} from "../qc_delivery_rules.js";
const str=v=>String(v??"").trim();
const norm=v=>str(v).toUpperCase();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const whatsappRoles=["Manager","Supervisor","Receptionist"];
const baseFields=["action","job_card","job_id","qc_revision","registration","vehicle"];
export function validWhatsappRequest(body){
 const write=body?.action==="reception_ready_whatsapp_confirm";
 return (write||body?.action==="reception_ready_whatsapp_read")&&Object.keys(body).every(k=>[...baseFields,...(write?["request_id","recipient","message","confirmed"]:[])].includes(k))&&
 typeof body.job_card==="string"&&str(body.job_card).length>0&&body.job_card.length<=200&&
 typeof body.job_id==="string"&&str(body.job_id).length>0&&body.job_id.length<=200&&
 Number.isSafeInteger(body.qc_revision)&&body.qc_revision>=0&&
 typeof body.registration==="string"&&str(body.registration).length>0&&body.registration.length<=200&&
 typeof body.vehicle==="string"&&str(body.vehicle).length>0&&body.vehicle.length<=240&&
 (!write||(body.confirmed===true&&uuid.test(body.request_id||"")&&typeof body.recipient==="string"&&/^[1-9][0-9]{7,14}$/.test(body.recipient)&&typeof body.message==="string"&&body.message.trim()&&body.message.length<=4000));
}
const createdTime=value=>{if(value==null||value==="")return 0;const n=typeof value==="number"?value:/^\d+$/.test(String(value))?Number(value):Date.parse(value);return Number.isFinite(n)?n:0;};
export async function whatsappJobKey(number,id,created){const bytes=new TextEncoder().encode(JSON.stringify([norm(number),str(id),createdTime(created)]));return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(v=>v.toString(16).padStart(2,"0")).join("");}
export async function readyWhatsappTarget(state,body){
 const matches=(state?.jobs||[]).filter(j=>norm(j?.no)===norm(body.job_card));
 if(matches.length!==1)return null;
 const j=matches[0];if(await whatsappJobKey(j.no,j.id,j.createdAt)!==body.job_id)return null;
 const vehicle=[j.make||j.brand,j.model,j.year||j.vehicleYear].filter(Boolean).join(" ").trim()||str(j.vehicle);
 const registration=str(j.reg||j.registration);
 if(!j.no||norm(j.no)==="ID001"||j.deleted||j.archived||j.cancelled||j.delivered||norm(j.status)==="DELIVERED"||!qcStatus(state,j).deliveryReady||
 Number(j.qcWorkflow?.revision||0)!==body.qc_revision||vehicle!==body.vehicle||registration!==body.registration)return null;
 return {vehicle,registration,mobile:str(j.mobile??j.customerMobile)};
}
const result=(body,status=200)=>({body,status});
const err=(code,status)=>result({ok:false,code},status);
const publicReceipt=r=>({request_id:r.request_id,confirmed_at:r.confirmed_at,actor_name:r.actor_name,qc_revision:r.qc_revision});
export async function attachWhatsappStatus(admin,user,projected){
 if(!projected.ok||projected.section!=="ready"||!whatsappRoles.includes(user.role))return projected;
 const rows=await Promise.all((projected.rows||[]).map(async r=>({...r,whatsapp_job_key:await whatsappJobKey(r.job_card,r.job_id,r.created_at)}))),ids=[...new Set(rows.map(r=>r.whatsapp_job_key))];
 if(!ids.length)return projected;
 const {data,error}=await admin.from("workshop_ready_whatsapp_latest").select("job_id,qc_revision,request_id,confirmed_at,actor_name").in("job_id",ids);
 // Rolling migration / transient read failure must not break the Ready list.
 if(error)return {...projected,rows:rows.map(r=>({...r,whatsapp_available:false}))};
 const byId=new Map((data||[]).map(r=>[r.job_id,r]));
 return {...projected,rows:rows.map(r=>{const last=byId.get(r.whatsapp_job_key);return {...r,whatsapp_available:!!r.whatsapp_job_key&&!!r.vehicle&&!!r.registration,whatsapp_receipt:last&&Number(last.qc_revision)===r.qc_revision?publicReceipt(last):null};})};
}
export async function readyWhatsappApi(admin,user,body){
 if(!whatsappRoles.includes(user.role))return err("whatsapp_forbidden",403);
 if(!validWhatsappRequest(body))return err("whatsapp_invalid_request",400);
 const write=body.action==="reception_ready_whatsapp_confirm";
 if(write){
  const {data:prior,error}=await admin.from("workshop_ready_whatsapp_receipts").select("*").eq("request_id",body.request_id).maybeSingle();
  if(error)throw error;
  if(prior){
   if(prior.actor_id!==String(user.id)||prior.job_id!==body.job_id||prior.job_card!==body.job_card||Number(prior.qc_revision)!==body.qc_revision||prior.registration!==body.registration||prior.vehicle!==body.vehicle||prior.recipient!==body.recipient||prior.message!==body.message)return err("whatsapp_request_conflict",409);
   return result({ok:true,duplicate:true,receipt:publicReceipt(prior)});
  }
 }
 for(let attempt=0;attempt<4;attempt++){
  const {data:current,error}=await admin.from("workshop_state").select("revision,jobs:data->jobs,assign:data->assign,sessions:data->sessions").eq("id","main").single();
  if(error)throw error;
  const target=await readyWhatsappTarget(current,body);
  if(!target)return err("whatsapp_job_changed",409);
  if(!write){
   const {data:last,error:readError}=await admin.from("workshop_ready_whatsapp_latest").select("job_id,qc_revision,request_id,confirmed_at,actor_name").eq("job_id",body.job_id).maybeSingle();
   if(readError)throw readError;
   return result({ok:true,mobile:target.mobile,receipt:last&&Number(last.qc_revision)===body.qc_revision?publicReceipt(last):null});
  }
  const {data:saved,error:saveError}=await admin.rpc("zukait_confirm_ready_whatsapp",{
   p_expected_revision:current.revision,p_request_id:body.request_id,p_job_id:body.job_id,p_job_card:body.job_card,p_qc_revision:body.qc_revision,
   p_registration:body.registration,p_vehicle:body.vehicle,p_recipient:body.recipient,p_message:body.message,p_actor_id:String(user.id),p_actor_name:String(user.name||user.id)
  });
  if(saveError)throw saveError;
  if(saved?.ok)return result(saved);
  if(saved?.code!=="whatsapp_revision_conflict")return err(saved?.code||"whatsapp_save_failed",409);
 }
 return err("whatsapp_revision_conflict",409);
}
