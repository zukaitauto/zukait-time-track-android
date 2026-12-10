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


(function(){
  'use strict';
  // A document is never trusted merely because it has a saved token or DOM.
  let generation=0,locked=true,verifiedActor=null,requestSequence=0,lastFailureSequence=0,recovering=false;
  const controllers=new Set(),root=document.documentElement;
  const style=document.createElement('style');
  style.textContent='html[data-session-locked] body>*{display:none!important}html[data-session-locked] body>#sessionPrivacyScreen{display:block!important}#sessionPrivacyScreen{display:none;padding:32px;font:18px system-ui;background:white;color:#172b3a;position:fixed;inset:0;z-index:2147483647}';
  document.head.appendChild(style);
  function screen(message){
    let panel=document.getElementById('sessionPrivacyScreen');
    if(!panel&&document.body){
      panel=document.createElement('div');panel.id='sessionPrivacyScreen';panel.setAttribute('role','status');
      const text=document.createElement('p');text.id='sessionPrivacyMessage';panel.appendChild(text);
      const retry=document.createElement('button');retry.textContent='Reconnect';retry.onclick=()=>{void reconnect(true);};panel.appendChild(retry);
      const logout=document.createElement('button');logout.textContent='Sign out';logout.onclick=()=>signOut();panel.appendChild(logout);
      document.body.appendChild(panel);
    }
    const text=document.getElementById('sessionPrivacyMessage');if(text)text.textContent=message;
  }
  // A verified document can recheck its exact identity without destroying
  // in-memory work. Cold documents still require full authenticated startup.
  let retryTimer=null;
  function cancelRetry(){if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;}}
  function retryVerification(){
    if(retryTimer!==null||!navigator.onLine)return;
    let attempt=0;
    try{attempt=Math.max(0,Math.min(5,Number(sessionStorage.getItem('zukait_session_retry_attempt')||0)||0));}catch(_){}
    const delay=Math.min(30000,3000*Math.pow(2,attempt));
    retryTimer=setTimeout(async()=>{
      retryTimer=null;
      if(!locked||!navigator.onLine)return;
      try{sessionStorage.setItem('zukait_session_retry_attempt',String(Math.min(5,attempt+1)));}catch(_){}
      await reconnect();
    },delay);
  }
  function recoveryMessage(message){
    screen(message);
  }
  // The recovery request bypasses the global transport wrapper to avoid a
  // second recursive privacy lock. It is read-only and verifies the exact
  // server-authenticated user before exposing any saved workshop UI.
  async function reconnect(manual=false){
    if(recovering)return false;
    if(!locked)return interrupted?probeConnection():true;
    if(!navigator.onLine){
      recoveryMessage('Device reports no internet connection. Check Wi-Fi or mobile data, then press Reconnect.');
      return false;
    }
    cancelRetry();recovering=true;
    if(manual)recoveryMessage('Checking the workshop server and your saved session…');
    try{
      if(verifiedActor&&verifiedActor===identity()){
        const saved=JSON.parse(localStorage.getItem('zukait_secure_session_v42')||'null');
        const token=saved?.token||window.AndroidBridge?.getSecureSessionToken?.()||'';
        if(!token){
          recoveryMessage('Saved session is unavailable. Use Sign out and sign in again.');
          return false;
        }
        const ticket=generation,actor=identity();
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
        let response,body;
        try{
          response=await originalFetch('https://pjknotnjkufadqavcmii.supabase.co/functions/v1/workshop-api',{
            method:'POST',
            headers:{'Content-Type':'application/json',apikey:'sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A','x-zukait-session':token},
            body:JSON.stringify({action:'revision'}),signal:controller.signal,cache:'no-store'
          });
          body=await response.json();
        }finally{clearTimeout(timer)}
        if(ticket!==generation||actor!==identity()||!locked)return !locked;
        if(response.status===401||body?.code==='invalid_session'){
          invalidate();recoveryMessage('Session expired. Sign out and sign in again.');return false;
        }
        if(response.status!==200||body?.ok!==true){
          recoveryMessage('Workshop server has not recovered yet (HTTP '+response.status+'). Your saved work is retained. Rechecking automatically…');
          return false;
        }
        if(body.user?.id!==saved?.user?.id||body.user?.role!==saved?.user?.role){
          invalidate();recoveryMessage('Session identity changed. Sign in again to protect private workshop data.');return false;
        }
        // A validated user who is already rendered can return without reload.
        // If role pages have not finished initializing, re-run authenticated
        // startup instead of exposing stale or another user's dashboard.
        if(window.me?.id===body.user.id&&window.me?.role===body.user.role){
          unlock();return true;
        }
        if(window.zukaitAuth?.restoreSession){
          recoveryMessage('Session verified. Reloading your workshop dashboard…');
          return !!(await window.zukaitAuth.restoreSession());
        }
        recoveryMessage('Session verified. Reloading the workshop app…');
        location.reload();return false;
      }
      if(window.zukaitAuth?.restoreSession){
        recoveryMessage('Verifying account and loading current workshop data…');
        const result=!!(await window.zukaitAuth.restoreSession());
        if(!result&&locked)recoveryMessage('Workshop session verification is still unavailable. Retrying automatically…');
        return result;
      }
      recoveryMessage('Restarting verified workshop login…');
      location.reload();return false;
    }catch(e){
      recoveryMessage(e?.name==='AbortError'
        ?'Workshop server did not respond within 15 seconds. Your work is preserved; retrying automatically…'
        :'Cannot verify the workshop session right now. Your work is preserved; retrying automatically…');
      return false;
    }finally{
      recovering=false;
      if(locked)retryVerification();
    }
  }
  function lock(message='Connection unavailable. Reconnect to verify your session.'){
    locked=true;root.setAttribute('data-session-locked','');screen(message);
    // Cold-start verification can fail before any fetch listener starts.
    // Every recoverable lock must arm a retry, not only transport failures.
    if(navigator.onLine&&!/session expired|identity changed|sign in again/i.test(message))retryVerification();
  }
  function unlock(){if(!navigator.onLine||interrupted)return;cancelRetry();try{sessionStorage.removeItem('zukait_session_retry_attempt');}catch(_){}verifiedActor=identity();locked=false;root.removeAttribute('data-session-locked');}
  function invalidate(){cancelProbe();interrupted=false;probeAttempt=0;clearTimeout(noticeTimer);const banner=document.getElementById('zukaitConnectionNotice');if(banner)banner.style.display='none';cancelRetry();verifiedActor=null;generation++;for(const c of controllers)c.abort();controllers.clear();lock();}
  const identity=()=>{try{const s=JSON.parse(localStorage.getItem('zukait_secure_session_v42')||'null');return JSON.stringify([s?.user?.id,s?.user?.role,s?.token||window.AndroidBridge?.getSecureSessionToken?.()||'']);}catch(_){return '';}};
  // Connectivity is separate from identity. Only an already verified document
  // may remain visible during an outage; cold starts and account changes stay locked.
  let interrupted=false,probeTimer=null,probeAttempt=0,probeBusy=false,noticeTimer=null;
  function notice(message,restored=false){
    if(!document.body)return;
    let banner=document.getElementById('zukaitConnectionNotice');
    if(!banner){banner=document.createElement('div');banner.id='zukaitConnectionNotice';banner.setAttribute('role','status');document.body.appendChild(banner);}
    banner.textContent=message;banner.style.cssText='position:fixed;top:0;left:0;right:0;z-index:2147483646;padding:10px 16px;font:700 14px system-ui;color:white;background:'+(restored?'#166534':'#a42626')+';text-align:center;pointer-events:none';
    clearTimeout(noticeTimer);if(restored)noticeTimer=setTimeout(()=>{banner.style.display='none';},3500);
  }
  function cancelProbe(){if(probeTimer!==null)clearTimeout(probeTimer);probeTimer=null;}
  function scheduleProbe(){
    if(probeTimer!==null||probeBusy||!interrupted||locked||!navigator.onLine)return;
    const delay=Math.min(60000,2000*2**Math.min(probeAttempt,5))*(0.75+Math.random()*0.5);
    probeTimer=setTimeout(()=>{probeTimer=null;void probeConnection();},delay);
  }
  function connectionLost(){
    if(locked||!verifiedActor||verifiedActor!==identity())return false;
    const saved=JSON.parse(verifiedActor);if(!saved[0]||!saved[1]||!saved[2])return false;
    interrupted=true;notice('Connection lost. You can keep working. Changes haven’t been saved to the server.');
    scheduleProbe();return true;
  }
  async function probeConnection(){
    if(!interrupted||locked||probeBusy||!navigator.onLine)return false;
    const actor=identity(),ticket=generation;probeBusy=true;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const saved=JSON.parse(localStorage.getItem('zukait_secure_session_v42')||'null');
      const token=saved?.token||window.AndroidBridge?.getSecureSessionToken?.()||'';
      if(!token){invalidate();return false;}
      const response=await originalFetch('https://pjknotnjkufadqavcmii.supabase.co/functions/v1/workshop-api',{method:'POST',headers:{'Content-Type':'application/json',apikey:'sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A','x-zukait-session':token},body:JSON.stringify({action:'revision'}),signal:controller.signal,cache:'no-store'});
      const body=await response.json();
      if(ticket!==generation||actor!==identity()||locked||!navigator.onLine)return false;
      if(response.status===401||body?.code==='invalid_session'){invalidate();lock('Session expired. Sign in again to verify your account.');return false;}
      if(response.status!==200||body?.ok!==true)throw Error('CONNECTION_UNAVAILABLE');
      if(body.user?.id!==saved?.user?.id||body.user?.role!==saved?.user?.role){invalidate();lock('Session identity changed. Sign in again.');return false;}
      interrupted=false;probeAttempt=0;notice('Connection restored',true);window.dispatchEvent?.(new Event('zukait-connection-restored'));return true;
    }catch(_){probeAttempt++;return false;}
    finally{clearTimeout(timer);probeBusy=false;scheduleProbe();}
  }
  const originalFetch=window.fetch.bind(window);
  window.fetch=async function(input,options={}){
    const url=String(input?.url||input);
    if(!url.startsWith('https://pjknotnjkufadqavcmii.supabase.co/functions/v1/'))return originalFetch(input,options);
    if(!navigator.onLine){connectionLost();throw Error('CONNECTION_UNAVAILABLE');}
    if(!locked&&verifiedActor!==identity()){invalidate();throw Error('STALE_SESSION');}
    if(interrupted&&!locked){scheduleProbe();throw Error('CONNECTION_UNAVAILABLE');}
    if(locked&&url.endsWith('/workshop-api')){
      const payload=JSON.parse(options.body||'{}'),action=payload.action;
      const receptionRead=action==='reception'&&['MASTER','STAFF','CAPABILITIES','LIST','GET'].includes(payload.command?.operation);
      if(!receptionRead&&!['load','revision','live_status','accountant_dashboard','accountant_report','receptionist_delivery_list','receptionist_live_status','reception_list','reception_get','reception_dashboard'].includes(action))throw Error('SESSION_NOT_READY');
    }
    const ticket=generation,actor=identity(),sequence=++requestSequence,controller=new AbortController();controllers.add(controller);
    let apiAction='';
    if(url.endsWith('/workshop-api')){
      try{apiAction=String(JSON.parse(options.body||'{}').action||'load');}catch(_){}
    }
    const lost=()=>{
      if(ticket!==generation||actor!==identity())return;
      lastFailureSequence=Math.max(lastFailureSequence,sequence);
      if(!connectionLost())lock('Workshop connection interrupted. Rechecking automatically…');
    };
    const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();
    const check=()=>{if(ticket!==generation||actor!==identity())throw Error('STALE_SESSION');if(!navigator.onLine){lost();throw Error('CONNECTION_UNAVAILABLE');}};
    try{
      const response=await originalFetch(input,{...options,signal:controller.signal,cache:'no-store'});check();
      const json=response.json.bind(response);
      response.json=async()=>{try{
        const body=await json();check();
        if(response.status>=500||response.status===429||['server_error','database_busy','conflict_busy'].includes(body?.code))lost();
        if(url.endsWith('/workshop-api')){
          if(body?.code==='invalid_session'||response.status===401){invalidate();lock('Session expired. Sign in again to verify your account.');}
          else if(response.status>=500||response.status===429){ /* already reported above */ }
          else if(locked&&verifiedActor===actor&&sequence>lastFailureSequence&&response.status===200&&body?.ok===true){
            const action=JSON.parse(options.body||'{}').action;
            const saved=JSON.parse(localStorage.getItem('zukait_secure_session_v42')||'null');
            if(['revision','load'].includes(action)&&body.user?.id===saved?.user?.id&&body.user?.role===saved?.user?.role&&body.user?.id===window.me?.id&&body.user?.role===window.me?.role)unlock();
          }
        }
        return body;
      }catch(error){if(ticket===generation&&url.endsWith('/workshop-api')&&error?.message!=='STALE_SESSION')lost(response.status>=500||response.status===429);throw error;}finally{controllers.delete(controller);options.signal?.removeEventListener('abort',abort);}};
      return response;
    }catch(error){controllers.delete(controller);options.signal?.removeEventListener('abort',abort);if(ticket===generation&&error?.message!=='STALE_SESSION')lost();throw error;}
  };
  // These are device settings or account-scoped idempotency journals, not a
  // renderable workshop cache. Retain journals to reconcile uncertain commits.
  // Notification IDs/read-through contain no message or vehicle data. Auth restore
  // clears business caches, but must preserve these account-scoped acknowledgements.
  function retained(key){return /^zukait-notification-read-.+-(items|paint|through)$/.test(key)||['zukait_device_id','zukaitDeviceId','zukait_device_id_v42','zukait_v2_pilot_device','zukait_mechanical_device_v1','zukait_employee_time_device_v1'].includes(key)||/^(zukait_manager_time_pending_v1:|zukait_employee_time_pending_v1:|zukait_mechanical_pending_v1:|zukait_mechanical_time_pending_v1:|zukait_mechanical_section_pending_v1:|zukait_mechanical_estimate_pending_v1:|zukait_mechanical_estimate_recovery_v1:|zukait_mechanical_tracking_pending_v1:|zukait_mechanical_delivery_pending_v1:|zukait_accountant_pending_v1:|zukait_stock_write_pending_v1:|zukait-account-stock-intent-v1:|zukait-purchase-pending-v1:|zukait-invoice-reconcile-pending-v1:|zukait-invoice-price-pending-v1:|zukait-invoice-correction-pending-v1:|zukait_mechanical_stock_pending_v1:|zukait_receptionist_delivery_v1:|zukait_reception_unconfirmed_v1:|zukait_reception_estimate_pending:|zukait_quick_checklist_v1:|zukait_reception_promise_pending:)/.test(key);}
  function clearCachedStorage(){
    for(const key of Object.keys(localStorage))if(/^zukait/i.test(key)&&!retained(key)&&key!=='zukait_secure_session_v42')localStorage.removeItem(key);
    sessionStorage.clear();
  }
  async function clearPersistentCaches(){
    clearCachedStorage();
    if(navigator.serviceWorker?.getRegistrations)for(const registration of await navigator.serviceWorker.getRegistrations())await registration.unregister();
    if(window.caches)for(const key of await caches.keys())await caches.delete(key);
    if(window.indexedDB&&!indexedDB.databases)throw Error('Device storage cleanup requires a newer Android System WebView. Update WebView and retry sign-out.');
    if(window.indexedDB?.databases)for(const db of await indexedDB.databases())if(db.name)await new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase(db.name);request.onsuccess=resolve;request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('Close other app windows and retry sign-out.'));
    });
    if(window.AndroidBridge?.clearPrivateWebData)await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Device cleanup did not finish. Restart the app before signing in.')),10000);
      window.zukaitPrivateDataCleared=success=>{clearTimeout(timer);if(success===false)reject(Error('Private device files could not be cleared. Restart the app and retry sign-out.'));else resolve();};window.AndroidBridge.clearPrivateWebData();
    });
  }
  async function signOut(){
    invalidate();window.zukaitCloud?.stop?.();
    let token='';try{const s=JSON.parse(localStorage.getItem('zukait_secure_session_v42')||'null');token=s?.token||window.AndroidBridge?.getSecureSessionToken?.()||'';}catch(_){}
    localStorage.removeItem('zukait_secure_session_v42');try{window.AndroidBridge?.clearSecureSessionToken?.();}catch(_){}
    // Revoke independently: local privacy must not wait for a slow network.
    if(token&&navigator.onLine)originalFetch('https://pjknotnjkufadqavcmii.supabase.co/functions/v1/staff-auth',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:'sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A'},body:JSON.stringify({action:'logout',session_token:token})}).catch(()=>{});
    try{
      await clearPersistentCaches();
      // Destroy every module closure, timer, detached DOM and in-flight caller.
      location.replace(location.hostname==='appassets.androidplatform.net'||location.protocol==='file:'?'offline_test.html':'index.html');
    }catch(e){lock(e.message);}
  }
  window.zukaitSessionPrivacy={lock,unlock,invalidate,signOut,reconnect,clearCachedStorage,get generation(){return generation},get locked(){return locked},get interrupted(){return interrupted},connectionLost,probeConnection};
  lock('Verifying session and server connection…');
  document.addEventListener('DOMContentLoaded',()=>{if(locked)screen(navigator.onLine?'Verifying session and server connection…':'Connection unavailable. Reconnect to verify your session.');});
  window.addEventListener('offline',()=>{if(!connectionLost()){invalidate();window.zukaitCloud?.stop?.();}});
  // A fresh document verifies identity and reloads the snapshot on reconnect.
  window.addEventListener('online',()=>{if(locked)retryVerification();else if(interrupted)scheduleProbe();});
  window.addEventListener('pageshow',event=>{if(event.persisted){invalidate();location.reload();}});
  // Another tab can refresh savedAt for the same verified token. Treating
  // that harmless write as sign-out causes two open tabs to reload each
  // other indefinitely. Never ignore token changes, role changes, logout
  // or a native session whose token cannot be compared from the event.
  function sameBrowserSession(oldValue,newValue){
    try{
      const a=JSON.parse(oldValue||'null'),b=JSON.parse(newValue||'null');
      return !!(a?.token&&typeof a.token==='string'&&a.token===b?.token&&
        a.user?.id&&a.user?.id===b.user?.id&&a.user?.role&&a.user?.role===b.user?.role);
    }catch(_){return false;}
  }
  window.addEventListener('storage',event=>{
    if(event.key!==null&&event.key!=='zukait_secure_session_v42')return;
    if(event.key!==null&&sameBrowserSession(event.oldValue,event.newValue))return;
    invalidate();location.reload();
  });
})();

