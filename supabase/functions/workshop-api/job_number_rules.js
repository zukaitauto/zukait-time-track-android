// Public numbers can change; stored work, events and append-only accounting keys cannot.
const key=v=>String(v??'').trim().toUpperCase();
const references=new Set(['job','jobCard','job_card','job_no','jobNo','jobCardNo','job_card_no','jobNumber','job_number','preliminaryLinkedJob','preliminarySourceJob','sourceJob','source_job','previousJob','nextJob','previous_job','next_job']);
const dictionaries=new Set(['paintCosting','managerReviews']);
export function jobNumberCodec(rows=[],options={}){
 const input=new Map(),output=new Map();
 for(const r of rows){input.set(key(r.number),r.stable_job);output.set(key(r.stable_job),r.current_number);}
 const stableKeys=new Set(rows.map(r=>key(r.stable_job)));
 const ref=(v,map)=>{
  if(typeof v!=='string'&&typeof v!=='number')return v;
  if(options.currentOnly&&map===input&&!map.has(key(v))&&stableKeys.has(key(v)))throw Error('job_number_retired');
  return map.get(key(v))??v;
 };
 function walk(v,map,parent=''){
  if(Array.isArray(v))return v.map(x=>walk(x,map,parent));
  if(!v||typeof v!=='object')return v;
  const jobObject=['jobs','job','expectedJob','linked_job'].includes(parent)||('no' in v&&['jobType','make','reg','receptionNo'].some(k=>k in v));
  return Object.fromEntries(Object.entries(v).map(([k,value])=>[
   dictionaries.has(parent)?String(ref(k,map)):k,
   k==='jobCards'&&Array.isArray(value)&&'invoiceId' in v&&'materialId' in v?value.map(number=>ref(number,map)):
   references.has(k)||k==='no'&&jobObject||k==='number'&&parent==='manualJobCard'||['entityId','entity_id'].includes(k)&&/^JOB_/.test(String(v.eventType||v.event_type||''))?walk(ref(value,map),map,k):walk(value,map,k)
  ]));
 }
 return {
  toInternal:value=>walk(value,input),toPublic:value=>walk(value,output),
  // Search/cursor identifiers are not free text fields in stored records.
  internalNumber:value=>ref(value,input),publicNumber:value=>ref(value,output)
 };
}
export function jobNumberChange(request){
 if(request.newJobNumber===undefined)return null;
 const number=String(request.newJobNumber).trim();
 if(!/^[1-9]\d{0,9}$/.test(number))return {ok:false,code:'job_number_invalid'};
 if(request.numberChangeConfirmed!==true||typeof request.expectedJobNumber!=='string')return {ok:false,code:'job_number_confirmation_required'};
 return {ok:true,number,expected:request.expectedJobNumber};
}
// A new number is a claim, never a reference to an existing job. Keep it
// literal so the database can reject a duplicate without changing the request
// fingerprint or accidentally selecting the corrected job's stable identity.
// Tokens are serialized client after-images; translate only their Job Card
// references through the authenticated directory before comparing every field.
export function translateTimeManagementTokens(codec,request){
 if(request?.action!=='time_management')return request;
 const result={...request};
 for(const [field,index,length] of [['expectedSource',1,9],['expectedTarget',1,9],['expectedSession',2,10]]){
  if(typeof request[field]!=='string')continue;
  try{const token=JSON.parse(request[field]);
   if(!Array.isArray(token)||token.length!==length||typeof token[index]!=='string')continue;
   token[index]=codec.internalNumber(token[index]);result[field]=JSON.stringify(token);
  }catch(error){if(error?.message==='job_number_retired')throw error;}
 }
 if(typeof request.expectedSessions==='string'){
  try{const sessions=JSON.parse(request.expectedSessions);
   if(Array.isArray(sessions)&&sessions.every(s=>s&&typeof s==='object'&&!Array.isArray(s)))result.expectedSessions=JSON.stringify(codec.toInternal(sessions));
  }catch(error){if(error?.message==='job_number_retired')throw error;}
 }
 return result;
}

export function jobNumberRequest(codec,request){
 request=translateTimeManagementTokens(codec,request);
 const source=JSON.parse(JSON.stringify(request));
 const creates=new Set(['CREATE_JOB','CREATE_EXTERNAL_JOB','CREATE_DIRECT_JOB','CREATE_CHECKLIST_JOB']);
 if(source?.action==='reception'&&creates.has(source.command?.operation))delete source.command.job_card;
 if(source?.action==='mechanical_section'&&source.command?.operation==='CREATE_JOB'&&source.command.command)delete source.command.command.job_card;
 const jobCreate=source?.action==='v2_commit_event'&&source.event?.type==='JOB_CREATED';
 if(jobCreate){delete source.event.entityId;if(source.event.payload)delete source.event.payload.jobCard;}
 const translated=codec.toInternal(source);
 if(jobCreate){translated.event.entityId=request.event.entityId;if(request.event.payload&&Object.hasOwn(request.event.payload,'jobCard'))translated.event.payload.jobCard=request.event.payload.jobCard;}
 if(request?.action==='reception'&&creates.has(request.command?.operation)&&Object.hasOwn(request.command,'job_card')){
  translated.command.job_card=request.command.job_card;
 }
 if(request?.action==='mechanical_section'&&request.command?.operation==='CREATE_JOB'&&
    request.command.command&&Object.hasOwn(request.command.command,'job_card')){
  translated.command.command.job_card=request.command.command.job_card;
 }
 return translated;
}

// Fail closed by default. Only explicit reads may omit a client numbering epoch.
// These writes target immutable request/checklist IDs, never a displayed Job Card number.
export function jobIdentityIndependent(request){
 const references=new Set(['job','jobCard','job_card','job_no','jobNo','jobCardNo','job_card_no','jobNumber','job_number','sourceJob','source_job','previousJob','nextJob','expectedSource','expectedTarget','expectedSessions','expectedSession']);
 function hasReference(value){return !!value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>references.has(k)||hasReference(v));}
 if(hasReference(request))return false;
 if(['vehicle_master_customer_role','vehicle_master_direct_job_role'].includes(request?.action))return true;
 return request?.action==='reception'&&['CREATE','EDIT','MOVE','ACCESS','SAVE_PARTS','LINK_ESTIMATE','RECORD_APPROVAL','REVOKE_APPROVAL','SAVE_ADDITIONAL_REQUEST','LINK_ADDITIONAL_ESTIMATE','APPROVE_ADDITIONAL','CLOSE','SET_CTL','SET_NOT_REPAIRED','RELEASE_CTL','SET_APPROVED'].includes(request.command?.operation);
}

export function jobIdentityRead(request){
 const action=String(request?.action||'load');
 if(['load','revision','live_status','monthly_followup','reception_dashboard','insurance_dashboard','receptionist_delivery_list','vehicle_lookup','vehicle_master_candidates','vehicle_master_search','vehicle_model_index','vehicle_master_profile','vehicle_master_history','customer_master_search','customer_profile_search','vehicle_index_read','backup_list','mechanical_delivery_probe','mechanical_delivery_preview','mechanical_qc_overview','mechanical_report','job_number_available','accountant_dashboard','accountant_jc_search','accountant_jc_detail','accountant_report','accountant_bill_suppliers','accountant_bill_preview','accountant_bill_list','v2_event_page','v2_jobcard_page','v2_report_page'].includes(action))return true;
 if(action==='job_card_edit')return request.operation==='GET';
 if(['reception','reception_estimate','mechanical_section','notification_receipts','consumables_stock','consumables_stock_master','consumables_invoice_price_apply','consumables_invoice_price_reconcile'].includes(action))return ['GET','READ','LIST','MASTER','CAPABILITIES','VEHICLE_LOOKUP'].includes(request.operation||request.command?.operation);
 return /(_read|_page|_status|_preview|_probe)$/.test(action)&&!request.command;
}
