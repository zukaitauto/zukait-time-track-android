// JOB_IDENTITY_PROTOCOL_START
(function(){
 'use strict';
 if(window.zukaitJobIdentity)return;
 let epoch=null,observedEpoch=null,required=false,stale=false,snapshotEpoch=null;
 const contextStale=()=>observedEpoch!==null&&observedEpoch!==epoch||stale&&(!snapshotEpoch||snapshotEpoch()!==epoch);
 const contextReady=()=>epoch!==null&&!contextStale()&&(!snapshotEpoch||snapshotEpoch()===epoch);
 const key='zukait_job_identity_requests_v1',legacy=new Set();
 let journal={};
 try{journal=JSON.parse(localStorage.getItem(key)||'{}');if(!journal||Array.isArray(journal))journal={};}catch(_){}
 const requestId=v=>v?.request_id||v?.requestId||v?.action_id||v?.eventId||v?.command?.request_id||v?.command?.requestId||v?.event?.eventId||v?.client_key||v?.clientKey||v?.submissionKey;
 // Existing unbound journals stay available for reconciliation. Never stamp an
 // old journal with today's number interpretation just because it was retried.
 function collect(v,depth=0){
  if(!v||typeof v!=='object'||depth>24)return;
  const id=requestId(v);if(id&&v.jobIdentityEpoch===undefined&&!Object.hasOwn(journal,String(id)))legacy.add(String(id));
  for(const x of Object.values(v))if(x&&typeof x==='object')collect(x,depth+1);
 }
 try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k!==key&&/(pending|queue|receipt|journal|denied|retry|draft|bill|command)/i.test(k||'')){try{collect(JSON.parse(localStorage.getItem(k)))}catch(_){}}}}catch(_){}
 const stamp=value=>{
  if(!required)return value;
  if(value&&Object.hasOwn(value,'jobIdentityEpoch'))return value;
  return {...value,jobIdentityEpoch:contextReady()?epoch:0};
 };
 function prepare(body){
  if(!required)return body;
  let bound=body.jobIdentityEpoch??body.event?.jobIdentityEpoch??body.data?.jobIdentityEpoch;
  const id=requestId(body);
  if(bound===undefined&&id&&Object.hasOwn(journal,String(id)))bound=journal[String(id)];
  if(bound===undefined&&id&&legacy.has(String(id)))bound=0;
  if(bound===undefined)bound=contextReady()?epoch:0;
  // Commit the epoch before the network call, so response loss and page reload
  // cannot reinterpret an otherwise identical idempotency key.
  if(id&&!Object.hasOwn(journal,String(id))){
   journal[String(id)]=bound;
   try{localStorage.setItem(key,JSON.stringify(journal));}catch(_){throw Error('Job Card request could not be retained. Keep the draft and retry.');}
  }
  return {...body,jobIdentityEpoch:bound};
 }
 function accept(meta,trustedRead=true){
  if(!meta||meta.protocol!==1||!Number.isSafeInteger(meta.epoch)||meta.epoch<0)return;
  required=true;
  const previous=epoch,next=meta.epoch;
  observedEpoch=Math.max(observedEpoch??next,next);
  // A rejected write can signal a newer directory, but cannot authorize new targets.
  if(trustedRead&&(epoch===null||next>=epoch))epoch=next;
  if(previous!==null&&observedEpoch!==previous){
   stale=true;
   window.dispatchEvent?.(new Event('zukait-job-identity-changed'));
  }
 }
 function stampSnapshot(value,meta){
  if(!required)return value;
  const valid=meta?.protocol===1&&Number.isSafeInteger(meta.epoch)&&meta.epoch>=0;
  const bound=valid?meta.epoch:value?.jobIdentityEpoch??0;
  // Only an actually applied, authenticated server snapshot releases the old page fence.
  if(valid&&bound===epoch&&observedEpoch===epoch){
   stale=false;
   document?.getElementById?.('jobIdentityNotice')?.remove?.();
  }
  return {...value,jobIdentityEpoch:bound};
 }
 const fetch=window.fetch?.bind(window);
 if(fetch)window.fetch=async function(input,options={}){
  const url=typeof input==='string'?input:String(input?.url||'');
  if(!/\/functions\/v1\/workshop-api(?:\?|$)/.test(url)||typeof options.body!=='string')return fetch(input,options);
  let body;try{body=JSON.parse(options.body)}catch(_){return fetch(input,options)}
  const response=await fetch(input,{...options,body:JSON.stringify(prepare(body))});
  try{const data=await response.clone().json();const action=String(body.action||'load'),operation=body.operation||body.command?.operation;const read=['load','revision','accountant_dashboard','job_number_available'].includes(action)||/(dashboard|report|lookup|search|_read|_page|_list|_detail)$/.test(action)||['GET','READ','LIST','MASTER','CAPABILITIES'].includes(operation);accept(data?.job_identity,data?.ok===true&&read);}catch(_){}
  return response;
 };
 window.zukaitJobIdentity={prepare,stamp,stampSnapshot,accept,setSnapshotEpoch:provider=>{snapshotEpoch=provider},get epoch(){return epoch},get required(){return required},get stale(){return contextStale()}};
 window.addEventListener?.('zukait-job-identity-changed',()=>{
  if(!document?.body)return;
  let banner=document.getElementById('jobIdentityNotice');
  if(!banner){banner=document.createElement('div');banner.id='jobIdentityNotice';banner.setAttribute('role','alert');document.body.appendChild(banner);}
  banner.textContent='Job Card numbers changed. Reload before saving. Your saved drafts are preserved for review.';
  banner.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:2147483647;background:#8b2500;color:white;padding:14px;font:700 15px system-ui';
 });
})();
// JOB_IDENTITY_PROTOCOL_END

