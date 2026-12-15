(function(){
  const API_URL='https://pjknotnjkufadqavcmii.supabase.co/functions/v1/workshop-api';
  const CLOUD_KEY='sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A';
  const REV_KEY='zukait_cloud_revision_v42';
  const DIRTY_KEY='zukait_cloud_dirty_v42';
  const PENDING_KEY='zukait_cloud_pending_conflict_v42';
  const DENIED_KEY='zukait_cloud_denied_snapshot_v42';
  globalThis.window?.zukaitJobIdentity?.setSnapshotEpoch(()=>typeof state==='undefined'?0:state?.jobIdentityEpoch??0);
  let deniedSnapshot=null;
  try{deniedSnapshot=JSON.parse(localStorage.getItem(DENIED_KEY)||'null')}catch(_){}
  function isMechanicalConflict(code){return ['mechanical_authority_conflict','mechanical_live_authority_conflict','mechanical_delivery_authority_conflict','mechanical_job_identity_conflict','mechanical_mixed_job_not_allowed'].includes(code)}
  function permissionBlocked(snapshot){
    if(!deniedSnapshot)return false;
    // A different account must never silently submit another user's queue.
    return String(deniedSnapshot.user)!==String(me?.id||'') || deniedSnapshot.error==='job_identity_stale' || isMechanicalConflict(deniedSnapshot.error) || JSON.stringify(deniedSnapshot.data)===JSON.stringify(snapshot);
  }

  let sessionEpoch=0;
  const requestControllers=new Set();
  const stale=epoch=>epoch!==sessionEpoch;
  let paintConfirmedRevision=0;
  const paintConfirmedReceipts=new Map();
  function preserveConfirmedPaint(snapshot,revision){
    if(!snapshot||revision>=paintConfirmedRevision)return snapshot;
    const p=snapshot.paintPurchasing||(snapshot.paintPurchasing={});
    p.orders=Array.isArray(p.orders)?p.orders:[];p.audit=Array.isArray(p.audit)?p.audit:[];
    for(const {receipt,revision:confirmed} of paintConfirmedReceipts.values()){
      if(confirmed<=revision)continue;
      if(!p.orders.some(o=>o.id===receipt.after.id))p.orders.push(clone(receipt.after));
      if(!p.audit.some(a=>a.id===receipt.id))p.audit.push(clone(receipt));
      if(receipt.after.nilPaintPurchase){
        const no=receipt.after.jobCard;
        const job=(snapshot.jobs||[]).find(j=>String(j.no)===String(no));
        if(job)job.paintCost=0;
        const costing=snapshot.paintCosting||(snapshot.paintCosting={});
        costing[no]={...(costing[no]||{}),grossPaintCost:0,netPaintCost:0,updatedAt:receipt.at};
      }
    }
    return snapshot;
  }
  let cloudRevision=Number(localStorage.getItem(REV_KEY)||0)||0;
  let cloudDirty=localStorage.getItem(DIRTY_KEY)==='1';
  let cloudApplying=false;
  let cloudPushing=false;
  let managerEditInFlight=false;
  let pushTimer=null;
  let dashboardRenderTimer=null,dashboardRenderPending=false;
  let pollTimer=null;
  let livePollTimer=null;
  let pollGeneration=0,pollActive=false;
  let liveInFlight=false;
  let revisionProbeInFlight=false;
  let lastRevisionProbeAt=0;
  let lastProbedRevision=-1;
  // Monotonic local mutation generation. A save response may only clear dirty
  // state when no newer click happened while that request was in flight.
  let dirtyGeneration=cloudDirty?1:0;
  let liveStatusRows=[];
  let liveStatusRevision=0;
  let liveStatusLastFetchedAt=0;
  let liveStatusServerTime=0;
  let initialDone=false;
  let conflictAlerted=false;
  let lastSyncedState=null;
  let pullInFlight=false;
  let lastVisibleSyncAt=0;
  let lastSuccessfulSyncAt=0;
  let lastSyncError='';
  let consecutiveSyncErrors=0;
  let serverConnectionState='connecting';
  let serverConnectionEverConfirmed=false;
  let serverConnectionBannerTimer=null;
  const pollWarnings=new Map();
  function warnPoll(message,error){
    const code=String(error?.code||error?.message||'UNKNOWN');
    const previous=pollWarnings.get(message),now=Date.now();
    if(!previous||previous.code!==code||now-previous.at>=60000){
      pollWarnings.set(message,{code,at:now});console.warn(message,error);
    }
  }

  function ensureServerConnectionUi(){
    let pill=document.getElementById('serverConnectionStatus');
    const host=document.getElementById('legacyAppHeader');
    if(!pill&&host){
      pill=document.createElement('span');pill.id='serverConnectionStatus';pill.className='server-connection-status';
      const online=document.getElementById('headerOnlineStatus');
      if(online)host.insertBefore(pill,online);else host.appendChild(pill);
    }
    let banner=document.getElementById('serverConnectionBanner');
    if(!banner){banner=document.createElement('div');banner.id='serverConnectionBanner';banner.className='server-connection-banner hidden';document.body.appendChild(banner)}
    return {pill,banner};
  }
  function setServerConnection(state,message){
    if(window.zukaitSessionPrivacy?.interrupted)state='offline';
    const previous=serverConnectionState;serverConnectionState=state;
    const ui=ensureServerConnectionUi();
    const labels={connected:'● Server Connected',busy:'● Sync Delayed',connecting:'● Connecting…',offline:'● Server Offline'};
    if(ui.pill){ui.pill.textContent=labels[state]||labels.connecting;ui.pill.dataset.serverState=state;ui.pill.title=message||''}
    clearTimeout(serverConnectionBannerTimer);
    if(!ui.banner)return;
    if(window.zukaitSessionPrivacy?.interrupted){ui.banner.className='server-connection-banner hidden';return;}
    if(state==='offline'||state==='busy'){
      ui.banner.textContent=message||(state==='busy'?'Workshop sync is delayed. Pending changes stay on this device until confirmed.':'Server connection unavailable. Changes may not sync until connection is restored.');
      ui.banner.className='server-connection-banner '+(state==='busy'?'server-connection-banner-busy':'server-connection-banner-offline');
    }else if(state==='connected'&&previous!=='connected'&&serverConnectionEverConfirmed){
      ui.banner.textContent='Server connected — synchronization restored.';
      ui.banner.className='server-connection-banner server-connection-banner-restored';
      serverConnectionBannerTimer=setTimeout(()=>{ui.banner.className='server-connection-banner hidden'},3500);
    }else if(state==='connecting'){
      ui.banner.textContent=message||'Connecting to workshop server…';
      ui.banner.className='server-connection-banner server-connection-banner-connecting';
      serverConnectionBannerTimer=setTimeout(()=>{if(serverConnectionState==='connecting')ui.banner.className='server-connection-banner hidden'},4000);
    }else ui.banner.className='server-connection-banner hidden';
    if(state==='connected')serverConnectionEverConfirmed=true;
    try{window.dispatchEvent(new CustomEvent('zukait-server-connection',{detail:{state,message:message||'',at:Date.now()}}))}catch(_){}
  }
  window.zukaitServerConnection={get state(){return serverConnectionState},get connected(){return serverConnectionState==='connected'},refresh:()=>setServerConnection(serverConnectionState)};

  function sessionToken(){return window.zukaitAuth?.getToken?.()||''}

  // Remote sync can advance through several revisions in a short burst when
  // multiple workshop phones act together. Rebuild the visible dashboard once
  // after the burst instead of tearing down/recreating the whole view for every
  // acknowledgement. Local button actions still render immediately.
  function roleStructuralSnapshot(data,who){
    if(!data||!who)return null;
    const role=String(who.role||'');
    // Live worker counts/statuses are patched by live_status_authority.js and
    // must never force a structural dashboard rebuild.
    if(role==='Employee'){
      const id=String(who.id||'');
      const empAssign=(data.assign||[]).filter(a=>a&&String(a.emp)===id);
      const empSessions=(data.sessions||[]).filter(x=>x&&String(x.emp)===id);
      const jobNos=new Set([...empAssign.map(a=>a.job),...empSessions.map(x=>x.job)].filter(Boolean).map(String));
      return {
        jobs:(data.jobs||[]).filter(j=>j&&jobNos.has(String(j.no||''))),
        assign:empAssign,
        sessions:empSessions,
        requests:(data.requests||[]).filter(x=>x&&String(x.emp)===id),
        leaves:(data.leaves||[]).filter(x=>x&&String(x.emp)===id)
      };
    }
    if(role==='Purchaser')return {
      spareParts:data.spareParts||data.spare_parts||null,
      notifications:(data.notifications||[]).filter(x=>x&&(!x.target||String(x.target)===String(who.id)))
    };
    // Manager/Supervisor roots must remain mounted while the workshop is live.
    // Their live counters are patched by live_status_authority and operational
    // modules read the latest shared state when opened. Remote workshop churn
    // must not tear down/recreate the whole dashboard shell.
    if(role==='Manager'||role==='Supervisor')return {shell:role};
    return {role};
  }

  function scheduleDashboardRender(beforeState,afterState){
    if(!me)return;
    // Leave changes must patch the mounted Supervisor cards even when the
    // structural render gate intentionally preserves the dashboard shell.
    try{window.v78RefreshSupervisorLeave?.()}catch(_){}
    try{window.zukaitLeaveHistory?.refresh?.()}catch(_){}
    try{window.zukaitEstimate?.refreshLists?.()}catch(_){}
    try{window.zukaitInvoiceSyncRefresh?.()}catch(_){}
    try{window.v251CashPulse?.install?.()}catch(_){}
    try{window.zukaitWorkshopOverview?.refreshShared?.()}catch(_){}
    let structuralChanged=true;
    try{
      structuralChanged=JSON.stringify(roleStructuralSnapshot(beforeState,me))!==JSON.stringify(roleStructuralSnapshot(afterState,me));
    }catch(_){}
    if(!structuralChanged){
      try{window.zukaitLiveStatusAuthority?.apply?.()}catch(_){}
      return;
    }
    dashboardRenderPending=true;
    queueDashboardRender();
  }

  function queueDashboardRender(){
    if(!dashboardRenderPending||!me||document.visibilityState==='hidden')return;
    clearTimeout(dashboardRenderTimer);
    dashboardRenderTimer=setTimeout(()=>{
      dashboardRenderTimer=null;
      if(!me||document.visibilityState==='hidden')return;
      dashboardRenderPending=false;
      try{render()}catch(e){console.error('Render after sync failed',e)}
    },180);
  }

  function status(text,kind){
    let el=document.getElementById('cloudStatus');
    if(!el){
      el=document.createElement('span');
      el.id='cloudStatus';
      el.style.cssText='float:right;margin-right:12px;padding:3px 8px;border-radius:999px;font-size:12px;font-weight:800;background:#e5e7eb;color:#374151';
      const net=document.getElementById('net');
      if(net&&net.parentNode)net.parentNode.insertBefore(el,net);
    }
    if(el.textContent!==text)el.textContent=text;
    const map={
      ok:['#dcfce7','#166534'],
      warn:['#fef3c7','#92400e'],
      bad:['#fee2e2','#991b1b'],
      info:['#dbeafe','#1e40af'],
      local:['#e5e7eb','#374151']
    };
    const c=map[kind]||map.local;
    if(el.dataset.syncKind!==kind){el.style.background=c[0];el.style.color=c[1];el.dataset.syncKind=kind}
  }

  // One transport circuit for background sync. Every caller (poll, focus,
  // scheduled save and reconnect) must respect it; a timer alone is not a barrier.
  const syncRecovery=new Map();
  let syncRequestSequence=0;
  const syncRecoveryKey=action=>action==='save'?'save':['revision','load','live_status','monthly_followup'].includes(action)?'read':null;
  const retryDelay=key=>Math.max(0,(syncRecovery.get(key)?.until||0)-Date.now());
  async function api(payload,deadlineMs){
    const epoch=sessionEpoch;
    const token=sessionToken();
    const checkSession=()=>{if(stale(epoch)||token!==sessionToken())throw Error('STALE_SESSION');};
    if(!token)throw new Error('NO_SESSION');
    if(!navigator.onLine)throw new Error('NETWORK');
    const key=syncRecoveryKey(payload.action);
    if(key&&retryDelay(key)>0){
      const e=new Error('SYNC_BACKOFF');e.code='SYNC_BACKOFF';
      e.retryAfterMs=retryDelay(key);e.httpStatus=503;throw e;
    }
    const sequence=++syncRequestSequence;
    const controller=new AbortController();requestControllers.add(controller);
    // A save may authenticate, read/rebase and commit sequentially. Its deadline
    // must exceed the database transport's 10s per-operation guard.
    const timeoutMs=Math.min(payload.action==='revision'?15000:45000,Number.isFinite(deadlineMs)?Math.max(1,deadlineMs):45000);
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    let res;
    function failed(code,httpStatus,retryAfter=0){
      if(key){
        const prior=syncRecovery.get(key);
        const failures=Math.min(6,(prior?.failures||0)+1);
        const delay=Math.max(retryAfter,Math.min(30000,2000*2**(failures-1))*(1+Math.random()*0.25));
        if(!prior||sequence>=prior.sequence)syncRecovery.set(key,{until:Date.now()+delay,failures,sequence});
      }
      const e=new Error(code);e.code=code;e.httpStatus=httpStatus||0;
      e.retryAfterMs=key?retryDelay(key):0;return e;
    }
    try{
      res=await fetch(API_URL,{
        method:'POST',
        headers:{'Content-Type':'application/json','apikey':CLOUD_KEY,'x-zukait-session':token},
        body:JSON.stringify(payload),signal:controller.signal
      });
      let body;
      try{body=await res.json()}catch(e){
        if(e?.name==='AbortError')throw e;
        throw failed('INVALID_SERVER_RESPONSE',res.status>=400?res.status:502);
      }
      checkSession();
      if(!body||typeof body!=='object')throw failed('INVALID_SERVER_RESPONSE',502);
      body._status=res.status;
      if(res.status>=500||res.status===429||['server_error','database_busy','conflict_busy'].includes(body.code)){
        const retryHeader=res.headers?.get?.('Retry-After');
        const seconds=Number(retryHeader||0);
        const headerDelay=Number.isFinite(seconds)?seconds*1000:Date.parse(retryHeader)-Date.now();
        const bodyDelay=Number(body.retry_after_ms||0);
        const retryAfter=Math.max(0,Number.isFinite(headerDelay)?headerDelay:0,Number.isFinite(bodyDelay)?bodyDelay:0);
        // Keep the existing response contract for older action handlers.
        const error=failed(body.code||'SERVER_BUSY',res.status,Number.isFinite(retryAfter)?retryAfter:0);
        body._retryAfterMs=error.retryAfterMs;
      }else if(body.ok===true&&key){
        // A delayed success cannot erase a newer failure's retry barrier.
        const prior=syncRecovery.get(key);
        if(!prior||sequence>=prior.sequence)syncRecovery.delete(key);
      }
      return body;
    }catch(e){
      if(e?.retryAfterMs!==undefined)throw e;
      throw failed(e?.name==='AbortError'?'TIMEOUT':'NETWORK',0);
    }finally{clearTimeout(timer);requestControllers.delete(controller)}
  }
  api.retryAfter=action=>retryDelay(syncRecoveryKey(action));

  async function employeeTimeAction(command){
    const epoch=sessionEpoch;
    if(!me||me.role!=='Employee')throw new Error('employee_time_forbidden');
    const actorId=String(me.id),actionGeneration=dirtyGeneration;
    if(!navigator.onLine)throw new Error('NETWORK');
    const started=Date.now();
    const payload={...command,action:'employee_time_action'};
    let lastError=null;
    while(Date.now()-started<30000){
      if(stale(epoch))throw Error('STALE_SESSION');
      try{
        const r=await api(payload,30000-(Date.now()-started));
        if(!r.ok){
          const e=new Error(r.code||'EMPLOYEE_TIME_ACTION_FAILED');e.code=r.code||'EMPLOYEE_TIME_ACTION_FAILED';throw e;
        }
        // The mutation response is authoritative. A complete, current receipt
        // can release the employee controls without waiting for snapshot reads.
        if(!me||me.role!=='Employee'||String(me.id)!==actorId)throw new Error('EMPLOYEE_TIME_ACTOR_CHANGED');
        if(stale(epoch))throw Error('STALE_SESSION');
        const confirmed=r.audit;
        if(confirmed?.confirmed!==true||String(confirmed.emp)!==actorId||
           String(confirmed.id)!==String(payload.action_id)||
           String(confirmed.type)!==String(payload.event_type).toUpperCase()||
           (payload.assignment_id&&String(confirmed.assignmentId)!==String(payload.assignment_id))||
           (payload.session_id&&String(confirmed.sessionId)!==String(payload.session_id))||
           (payload.job&&String(confirmed.job)!==String(payload.job)))
          throw Error('EMPLOYEE_TIME_RECEIPT_UNCONFIRMED');
        const receiptRevision=Number(r.server_revision||0);
        if(!Number.isSafeInteger(receiptRevision)||receiptRevision<1)
          throw Error('EMPLOYEE_TIME_RECEIPT_UNCONFIRMED');
        // A mutation receipt is not a complete workshop snapshot. Never attach
        // the new revision to the old baseline and accept not_modified for it.
        if(receiptRevision>cloudRevision)lastSyncedState=null;
        cloudRevision=Math.max(cloudRevision,receiptRevision);
        const audit=r.audit;
        let receiptApplied=false;
        if(audit?.confirmed===true&&String(audit.type)===String(payload.event_type).toUpperCase()&&String(audit.emp)===String(me.id)&&String(audit.id)===String(payload.action_id)){
          const applyOwn=(key,rows)=>{
            state[key]=Array.isArray(state[key])?state[key]:[];
            for(const row of rows.filter(x=>x&&String(x.emp)===String(me.id))){
              const i=state[key].findIndex(x=>String(x?.id)===String(row.id));
              if(i<0)state[key].push(clone(row));else state[key][i]={...state[key][i],...clone(row)};
            }
          };
          // Apply only server-confirmed after-images. No optimistic timestamps.
          if(receiptRevision>=cloudRevision){
            applyOwn('sessions',[...(r.closed_sessions||[]),r.session]);
            applyOwn('assign',[...(r.closed_assignments||[]),r.assignment]);
            if(r.live_row&&String(r.live_row.employee_id)===String(me.id)&&receiptRevision>=liveStatusRevision){
              liveStatusRows=[clone(r.live_row)];liveStatusRevision=receiptRevision;
              liveStatusLastFetchedAt=Date.now();liveStatusServerTime=Number(r.server_time||audit.serverAt||0);
              publishLiveStatus(true);
              receiptApplied=Number.isSafeInteger(receiptRevision)&&receiptRevision>0;
            }
            persistLocal();
          }
        }
        localStorage.setItem(REV_KEY,String(cloudRevision));
        if(!cloudDirty&&dirtyGeneration===actionGeneration){
          localStorage.removeItem(DIRTY_KEY);localStorage.removeItem(PENDING_KEY);
        }
        if(stale(epoch))throw Error('STALE_SESSION');
        if(receiptApplied){
          // The validated after-images and live row are already persisted.
          // Reconcile reads independently; never extend a confirmed action's
          // pending UI with additional network timeouts or a reconnect read.
          setServerConnection('connected');
          Promise.resolve().then(async()=>{
            if(stale(epoch)||String(me?.id)!==actorId)return;
            try{await pull(true)}catch(_){}
            if(stale(epoch)||String(me?.id)!==actorId)return;
            try{await pullLiveStatus()}catch(_){}
          }).catch(()=>{});
          return r;
        }
        // Older or incomplete receipts retain the existing reconciliation path.
        try{await pull(true)}catch(_){}
        try{await pullLiveStatus()}catch(_){}
        if(stale(epoch))throw Error('STALE_SESSION');
        return r;
      }catch(e){
        lastError=e;
        const code=String(e?.code||e?.message||'EMPLOYEE_TIME_ACTION_FAILED');
        if(!['NETWORK','TIMEOUT','employee_time_conflict','conflict_busy'].includes(code))throw e;
        if(Date.now()-started>=29500)break;
        await new Promise(resolve=>setTimeout(resolve,700));
      }
    }
    const e=new Error(String(lastError?.code||lastError?.message||'EMPLOYEE_TIME_CONFIRM_TIMEOUT'));
    e.code=String(lastError?.code||lastError?.message||'EMPLOYEE_TIME_CONFIRM_TIMEOUT');
    throw e;
  }

  async function editSublet(command){
    if(!me||!['Manager','Supervisor'].includes(me.role))throw new Error('sublet_forbidden');
    const r=await api({...command,action:'sublet_edit'});
    if(!r.ok)throw new Error(r.code||'SUBLET_EDIT_FAILED');
    await syncNow();return r;
  }
  async function addSublet(command){
    if(!me||!['Manager','Purchaser','Supervisor'].includes(me.role))throw new Error('sublet_forbidden');
    const r=await api({...command,action:'sublet_add'});
    if(!r.ok)throw new Error(r.code||'SUBLET_SAVE_FAILED');
    await syncNow();
    return r;
  }

  // Read-only terminal START reconciliation; never replay a stale job number.
  async function inspectObsoleteEmployeeStart(command){
    const epoch=sessionEpoch,actor=String(me?.id||''),token=sessionToken();
    if(me?.role!=='Employee'||!actor||!token||command?.event_type!=='START'||!command.assignment_id||!command.action_id||command.job==='ID001')return null;
    const r=await api({action:'load'},15000);
    if(stale(epoch)||sessionToken()!==token||String(me?.id)!==actor||me?.role!=='Employee')return null;
    if(!r?.ok||r.not_modified||!Number.isSafeInteger(r.revision)||r.revision<cloudRevision||!Array.isArray(r.data?.assign)||!Array.isArray(r.data?.sessions))return null;
    const identity=window.zukaitJobIdentity;
    if(identity?.required&&(r.job_identity?.protocol!==1||r.job_identity.epoch!==identity.epoch))return null;
    const matches=r.data.assign.filter(a=>String(a?.id)===String(command.assignment_id));
    if(matches.length!==1||String(matches[0].emp)!==actor||matches[0].completed!==true||matches[0].cancelled)return null;
    if(r.data.sessions.some(s=>String(s?.emp)===actor&&String(s.assignmentId)===String(command.assignment_id)&&!s.end&&!s.cancelled))return null;
    return {kind:'completed_assignment',actor,assignmentId:String(command.assignment_id),actionId:String(command.action_id),revision:r.revision};
  }

  let supervisorRowAllocation=false;
  const pendingAllocations=new Map();
  async function allocateExistingJob(job,employee,minutes,assignment){
    const actor=String(me?.id||''),epoch=sessionEpoch;
    const key=JSON.stringify([actor,job,employee,minutes]);
    const existing=pendingAllocations.get(key);
    if(existing?.inFlight)return existing.inFlight;
    const {allocationToken}=await import('./time_management_rules.js?v=2026102701');
    if(stale(epoch)||String(me?.id||'')!==actor||!supervisorRowAllocation)throw Error('invalid_session');
    const pending=pendingAllocations.get(key)||{command:{operation:'ALLOCATE_NEW',job,targetEmployeeId:employee,
      minutes,expectedSource:allocationToken(assignment),requestId:'tm-'+crypto.randomUUID()}};
    if(pending.inFlight)return pending.inFlight;
    pendingAllocations.set(key,pending);
    pending.inFlight=timeManagement(pending.command).then(result=>{
      if(pendingAllocations.get(key)===pending)pendingAllocations.delete(key);
      return result;
    }).catch(error=>{
      // A rejection with a server code is definitive; transport errors retain the receipt ID.
      if(error.definitiveTimeRejection&&pendingAllocations.get(key)===pending)pendingAllocations.delete(key);
      throw error;
    }).finally(()=>{pending.inFlight=null});
    return pending.inFlight;
  }

  async function timeManagement(command){
    if(!me||!['Supervisor','Manager'].includes(me.role))throw new Error('time_permission_denied');
    if(!navigator.onLine)throw new Error('NETWORK');
    if(command.operation!=='ALLOCATE_NEW')await syncNow();
    if(cloudDirty||cloudPushing||pullInFlight||!initialDone||localStorage.getItem(PENDING_KEY))throw new Error('TIME_SYNC_PENDING');
    const r=await api({...command,action:'time_management'});
    if(!r.ok){const e=new Error(r.code||'TIME_CHANGE_FAILED');e.code=r.code||'TIME_CHANGE_FAILED';e.definitiveTimeRejection=true;throw e;}
    // An authenticated, matching audit is a confirmed save even if a later read fails.
    if(r.audit?.id===command.requestId&&String(r.audit?.by)===String(me?.id)){
      try{await syncNow()}catch(_){}
      return {...r,refreshPending:!!(cloudDirty||pullInFlight||cloudRevision<Number(r.server_revision||0))};
    }
    await syncNow();
    if(cloudDirty||pullInFlight||cloudRevision<Number(r.server_revision||0))throw new Error('TIME_SYNC_PENDING');
    return r;
  }

  async function v2PilotStatus(deviceId){
    const r=await api({action:'v2_pilot_status',device_id:String(deviceId||'').trim()});
    if(!r.ok){const e=new Error(r.code||'V2_PILOT_STATUS_FAILED');e.code=r.code||'V2_PILOT_STATUS_FAILED';throw e;}
    return r;
  }
  async function v2PilotClaim(deviceId){
    const r=await api({action:'v2_pilot_claim',device_id:String(deviceId||'').trim()});
    if(!r.ok){const e=new Error(r.code||'V2_PILOT_CLAIM_FAILED');e.code=r.code||'V2_PILOT_CLAIM_FAILED';throw e;}
    return r;
  }
  async function v2AllocateSparePartList(jobCard,clientKey,identityEpoch){
    const r=await api({action:'v2_allocate_spare_part_list',...(identityEpoch!==undefined?{jobIdentityEpoch:identityEpoch}:{}),job_card:String(jobCard||'').trim().toUpperCase(),client_key:String(clientKey||'').trim()});
    if(!r.ok){const e=new Error(r.code||'V2_SPARE_LIST_ALLOCATE_FAILED');e.code=r.code||'V2_SPARE_LIST_ALLOCATE_FAILED';throw e;}
    return r.list;
  }
  async function v2AllocateEstimateNo(clientKey){
    const r=await api({action:'v2_allocate_estimate_no',client_key:String(clientKey||'').trim()});
    if(!r.ok){const e=new Error(r.code||'V2_ESTIMATE_ALLOCATE_FAILED');e.code=r.code||'V2_ESTIMATE_ALLOCATE_FAILED';throw e;}
    return r.estimate;
  }
  async function v2CommitEvent(event){
    event=window.zukaitJobIdentity?.stamp(event)||event;
    const {jobIdentityEpoch,...command}=event;
    const r=await api({action:'v2_commit_event',event:command,...(window.zukaitJobIdentity?.required?{jobIdentityEpoch:jobIdentityEpoch??0}:{})});
    if(!r.ok){const e=new Error(r.code||'V2_EVENT_COMMIT_FAILED');e.code=r.code||'V2_EVENT_COMMIT_FAILED';throw e;}
    return r;
  }
  async function flushV2EventQueue(){
    const q=window.zukaitV2?.queue;if(!q||!sessionToken()||!navigator.onLine)return {synced:0,pending:q?.pending?.().length||0};
    let synced=0,spareConflict=false;
    for(const event of q.pending()){
      try{const replay=window.zukaitJobIdentity?.required?{...event,jobIdentityEpoch:event.jobIdentityEpoch??0}:event;const r=await v2CommitEvent(replay);q.markSynced(event.eventId,{serverTime:r.server_time,serverRevision:r.server_revision});synced++;}
      catch(e){
        const code=String(e?.code||e?.message||'V2_EVENT_COMMIT_FAILED');
        if(code==='NETWORK'||code==='TIMEOUT'||code==='NO_SESSION'){console.warn('V2 event sync deferred',event.eventId,e);break;}
        q.markConflict?.(event.eventId,code);if(String(event?.type||'').startsWith('SPARE_PART_'))spareConflict=true;console.warn('V2 event quarantined for reconciliation',event.eventId,code);
      }
    }
    if(spareConflict){try{await window.zukaitV2?.sparePartsMain?.hydrateAuthoritativeLists?.()}catch(e){console.warn('Spare Parts conflict refresh deferred',e)}}
    q.compact();return {synced,pending:q.pending().length};
  }
  window.zukaitV2Transport={commitEvent:v2CommitEvent,allocateSparePartList:v2AllocateSparePartList,allocateEstimateNo:v2AllocateEstimateNo,pilotStatus:v2PilotStatus,pilotClaim:v2PilotClaim,flush:flushV2EventQueue};

  async function v2EventPage({cursor=null,limit=100,filters={}}={}){
    const r=await api({action:'v2_event_history',before:cursor?.before||cursor||null,before_id:cursor?.before_id||null,limit:Math.max(1,Math.min(Number(limit)||100,500)),entity_id:filters.entityId||filters.entity_id||null,event_type:filters.eventType||filters.event_type||null});
    if(!r.ok)throw new Error(r.code||'V2_HISTORY_FAILED');
    const rows=Array.isArray(r.rows)?r.rows:[];
    return {rows,nextCursor:r.next_cursor||null,hasMore:!!r.next_cursor,source:'server'};
  }
  window.zukaitServerHistory={page:v2EventPage};
  window.zukaitServerRecent={page:opts=>v2EventPage({...opts,cursor:null})};

  async function v2ReportPage({report,cursor=null,limit=100,filters={}}={}){
    const r=await api({action:'v2_report_page',report:String(report||'').toUpperCase(),before:cursor?.before||cursor||null,before_id:cursor?.before_id||null,limit:Math.max(1,Math.min(Number(limit)||100,500)),filters:filters||{}});
    if(!r.ok)throw new Error(r.code||'V2_REPORT_FAILED');
    const rows=Array.isArray(r.rows)?r.rows:[];
    return {rows,nextCursor:r.next_cursor||null,hasMore:!!r.next_cursor,source:'server'};
  }
  async function v2SearchJobCards({query,cursor=null,limit=50}={}){
    const q=String(query||'').trim();
    if(!q)return {rows:[],nextCursor:null,hasMore:false,source:'empty-query'};
    const r=await api({action:'v2_search_jobcards',query:q,before:cursor?.before||cursor||null,before_id:cursor?.before_id||null,limit:Math.max(1,Math.min(Number(limit)||50,500))});
    if(!r.ok)throw new Error(r.code||'V2_JOB_SEARCH_FAILED');
    const rows=Array.isArray(r.rows)?r.rows:[];
    return {rows,nextCursor:r.next_cursor||null,hasMore:!!r.next_cursor,source:'server'};
  }
  window.zukaitServerReports={page:v2ReportPage,searchJobCards:v2SearchJobCards};

  function liveRole(){
    return !!me && (me.role==='Employee'||me.role==='Supervisor'||me.role==='Manager');
  }

  function publishLiveStatus(fresh){
    window.zukaitServerLive={
      rows:clone(liveStatusRows||[]),
      revision:liveStatusRevision,
      fetchedAt:liveStatusLastFetchedAt,
      serverTime:liveStatusServerTime,
      fresh:!!fresh
    };
    try{
      window.dispatchEvent(new CustomEvent('zukait-live-status',{detail:window.zukaitServerLive}));
    }catch(_){}
  }

  async function pullLiveStatus(scheduled=false){
    // Only scheduled reads may reuse a recently confirmed live projection.
    // Explicit action, revision and resume refreshes retain their existing behavior.
    if(scheduled&&liveStatusLastFetchedAt>0&&Date.now()-liveStatusLastFetchedAt<7000)return false;
    const epoch=sessionEpoch;
    if(liveInFlight||!sessionToken()||!navigator.onLine||!liveRole())return false;
    liveInFlight=true;
    try{
      const r=await api({action:'live_status'});
      if(!r.ok)throw new Error(r.code||'LIVE_STATUS_FAILED');
      // A live-status read started before a confirmed timer action may finish
      // afterwards. Never overwrite the receipt with an older live revision.
      if(stale(epoch)||Number(r.revision||0)<liveStatusRevision)return false;
      liveStatusRows=Array.isArray(r.rows)?r.rows:[];
      liveStatusRevision=Number(r.revision||0);
      liveStatusLastFetchedAt=Date.now();
      liveStatusServerTime=Number(r.server_time||0);
      pollWarnings.delete('Authoritative live-status refresh failed');
      publishLiveStatus(true);
      return true;
    }catch(e){
      if(stale(epoch))return false;
      warnPoll('Authoritative live-status refresh failed',e);
      publishLiveStatus(false);
      return false;
    }finally{
      if(!stale(epoch))liveInFlight=false;
    }
  }

  function payloadState(){
    const p=JSON.parse(JSON.stringify(state||{}));
    delete p.passwords;
    return p;
  }

  function ensureShape(){
    state.users=Array.isArray(state.users)?state.users:users;
    users=state.users;
    state.jobs=state.jobs||[];
    state.assign=state.assign||[];
    state.sessions=state.sessions||[];
    state.corrections=state.corrections||[];
    state.jobEdits=state.jobEdits||[];
    state.suggestedEdits=state.suggestedEdits||[];
    state.reworks=state.reworks||[];
    state.requests=state.requests||[];
    state.additionalActions=state.additionalActions||[];
    state.attentionDismissed=state.attentionDismissed||[];
    state.lastActions=state.lastActions||{};
    state.jobDeletes=state.jobDeletes||[];
    state.cancelledAssignments=state.cancelledAssignments||[];
    state.deletedJobAudit=state.deletedJobAudit||[];
    state.reworkLogs=state.reworkLogs||[];
    state.notifications=state.notifications||[];
    state.systemNotifications=state.systemNotifications||[];
    state.overtimeNotices=state.overtimeNotices||{};
    state.estimates=state.estimates||[];
    state.estimateAudit=state.estimateAudit||[];
    state.incentiveTargetMinutes=state.incentiveTargetMinutes||210*60;
    if(window.ZukaitConsumables&&typeof window.ZukaitConsumables.ensureState==='function')window.ZukaitConsumables.ensureState(state);
  }

  function persistLocal(){
    try{
      state.users=users;
      delete state.passwords;
      localStorage.setItem(KEY,JSON.stringify(state));
    }catch(e){console.warn('Unable to cache workshop state locally',e)}
  }

  function normalizeRemote(remoteData,identityMeta){
    state=remoteData&&typeof remoteData==='object'?remoteData:{};
    if(window.zukaitJobIdentity?.required)state=window.zukaitJobIdentity.stampSnapshot?window.zukaitJobIdentity.stampSnapshot(state,identityMeta):window.zukaitJobIdentity.stamp(state);
    ensureShape();
    persistLocal();
  }

  // Recovery planning only: an old full-state save must never be relabelled.
  // Only exact, already-present leave records can be recognized without a
  // Job Card directory. A plan is not a receipt and must not clear a queue.
  function classifyPendingIdentityRecovery(base,pending,remote){
    if(!base||!pending||!remote||![base,pending,remote].every(x=>typeof x==='object'&&!Array.isArray(x)))return {kind:'review'};
    if(!Number.isSafeInteger(base.jobIdentityEpoch)||base.jobIdentityEpoch<1||pending.jobIdentityEpoch!==base.jobIdentityEpoch||!Number.isSafeInteger(remote.jobIdentityEpoch)||remote.jobIdentityEpoch<base.jobIdentityEpoch)return {kind:'review'};
    const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const fields=new Set([...Object.keys(base),...Object.keys(pending)]);
    const changed=[...fields].filter(k=>!equal(base[k],pending[k]));
    if(!changed.length||changed.some(k=>!['leaves','leaveAudit'].includes(k)))return {kind:'review'};
    for(const k of changed){
      const b=base[k],p=pending[k],r=remote[k];
      if(![b,p,r].every(Array.isArray))return {kind:'review'};
      const index=rows=>{
        const m=new Map();
        for(const row of rows){if(!row||typeof row.id!=='string'||!row.id||m.has(row.id))return null;m.set(row.id,row);}
        return m;
      };
      const bm=index(b),pm=index(p),rm=index(r);
      if(!bm||!pm||!rm)return {kind:'review'};
      // No edits/deletions: only append-only rows with exact server matches.
      for(const [id,row] of bm)if(!pm.has(id)||!equal(row,pm.get(id)))return {kind:'review'};
      for(const [id,row] of pm)if(!bm.has(id)&&(!rm.has(id)||!equal(row,rm.get(id))))return {kind:'review'};
      if(pm.size<=bm.size)return {kind:'review'};
    }
    return {kind:'already_present',fields:changed};
  }

  function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
  function clone(x){return JSON.parse(JSON.stringify(x))}

  function threeWayMerge(base,remote,local,field=''){
    if (same(local,base)) return clone(remote);
    if (same(remote,base)) return clone(local);
    if (Array.isArray(base)||Array.isArray(remote)||Array.isArray(local)) {
      const b=Array.isArray(base)?base:[], r=Array.isArray(remote)?remote:[], l=Array.isArray(local)?local:[];
      const identity=field==='jobs'?'no':'id';
      const idBased=[...b,...r,...l].every(x=>x==null || (typeof x==='object'&&!Array.isArray(x)&&x[identity]!=null));
      if(!idBased) return clone(l);
      const bm=new Map(b.filter(x=>x&&x[identity]!=null).map(x=>[String(x[identity]),x]));
      const rm=new Map(r.filter(x=>x&&x[identity]!=null).map(x=>[String(x[identity]),x]));
      const lm=new Map(l.filter(x=>x&&x[identity]!=null).map(x=>[String(x[identity]),x]));
      const ids=[...new Set([...bm.keys(),...rm.keys(),...lm.keys()])];
      const out=[];
      for(const id of ids){
        const bv=bm.get(id),rv=rm.get(id),lv=lm.get(id);
        if(bv===undefined){
          if(rv!==undefined&&lv!==undefined)out.push(threeWayMerge({},rv,lv));
          else if(lv!==undefined)out.push(clone(lv));
          else if(rv!==undefined)out.push(clone(rv));
          continue;
        }
        if(lv===undefined&&rv===undefined)continue;
        if(lv===undefined){
          if(same(rv,bv))continue;
          out.push(clone(rv));continue;
        }
        if(rv===undefined){
          if(same(lv,bv))continue;
          out.push(clone(lv));continue;
        }
        out.push(threeWayMerge(bv,rv,lv));
      }
      return out;
    }
    const bObj=base&&typeof base==='object',rObj=remote&&typeof remote==='object',lObj=local&&typeof local==='object';
    if(bObj&&rObj&&lObj){
      const out={};
      const keys=new Set([...Object.keys(base||{}),...Object.keys(remote||{}),...Object.keys(local||{})]);
      for(const k of keys){
        const bv=base?.[k],rv=remote?.[k],lv=local?.[k];
        if(lv===undefined&&rv===undefined)continue;
        if(lv===undefined){
          if(same(rv,bv))continue;
          out[k]=clone(rv);continue;
        }
        if(rv===undefined){
          if(same(lv,bv))continue;
          out[k]=clone(lv);continue;
        }
        out[k]=threeWayMerge(bv,rv,lv,k);
      }
      return out;
    }
    return clone(local);
  }

  function reconcileConsumablesDuplicates(s){
    const c=s&&s.consumables;if(!c||typeof c!=='object')return s;
    function dedupe(list){
      if(!Array.isArray(list))return[];
      const seen=new Map(),out=[];
      list.forEach(row=>{
        if(!row||row.voided){out.push(row);return}
        const rid=String(row.clientRequestId||'').trim();
        const id=String(row.id||'').trim();
        // Only collapse records that carry the same idempotency key (or, for
        // legacy rows, the exact same record id). Never dedupe merely because
        // two legitimate Consumables records share type + Job Card.
        const key=rid?'request|'+rid:(id?'id|'+id:'json|'+JSON.stringify(row));
        if(!seen.has(key)){seen.set(key,row);out.push(row);return}
        const keep=seen.get(key);
        if(Number(row.createdAt||row.actualAt||0)<Number(keep.createdAt||keep.actualAt||0)){
          const i=out.indexOf(keep);if(i>=0)out[i]=row;seen.set(key,row)
        }
      });
      return out
    }
    c.issues=dedupe(c.issues);
    c.actuals=dedupe(c.actuals);
    return s
  }

  function nativeNotify(title,message){
    try{if(window.AndroidBridge&&typeof AndroidBridge.notify==='function')AndroidBridge.notify(String(title||'Zukait Time Track'),String(message||''));}catch(_){}
  }
  window.v42AfterCloudPull=function(before,after){
    if(!me)return;
    const oldAssign=new Set((before?.assign||[]).filter(a=>a&&a.emp===me.id&&!a.cancelled).map(a=>String(a.id)));
    const newAssign=(after?.assign||[]).filter(a=>a&&a.emp===me.id&&!a.cancelled&&!a.completed&&!oldAssign.has(String(a.id)));
    for(const a of newAssign){const j=(after?.jobs||[]).find(x=>x.no===a.job)||{};nativeNotify('New Job Assigned',a.job+(j.vehicle?' — '+j.vehicle:'')+(j.reg?' · '+j.reg:''));}
    if(me.role==='Supervisor'||me.role==='Manager'){
      const oldReq=new Set((before?.requests||[]).map(r=>String(r.id)));
      const newReq=(after?.requests||[]).filter(r=>r&&r.status==='New'&&!oldReq.has(String(r.id)));
      for(const r of newReq){const u=(after?.users||[]).find(x=>x.id===r.emp)||{};nativeNotify('New Employee Request',(u.name||r.emp)+' — '+r.job+(r.message?' — '+r.message:''));}
    }
  };

  function mergeById(remote,local,preferLocal){
    const out=(remote||[]).map(x=>clone(x));
    const pos=new Map(out.map((x,i)=>[String(x?.id??''),i]));
    for(const item of (local||[])){
      const id=String(item?.id??'');
      if(!id)continue;
      if(!pos.has(id)){out.push(clone(item));pos.set(id,out.length-1)}
      else if(preferLocal(item,out[pos.get(id)]))out[pos.get(id)]=clone(item);
    }
    return out;
  }

  function reconcileEmployeeOpenSessions(data,emp){
    data.sessions=Array.isArray(data.sessions)?data.sessions:[];
    const open=data.sessions.filter(s=>s&&s.emp===emp&&!s.end);
    if(open.length<=1)return data;
    // Never end a running normal job from a client-side merge. Device clocks,
    // delayed replay and stale snapshots can make the "newest" session wrong.
    // The server work-state authority owns one-active-session conflict resolution.
    data.multiDeviceAudit=Array.isArray(data.multiDeviceAudit)?data.multiDeviceAudit:[];
    data.multiDeviceAudit.push({id:'md-pending-'+Date.now()+'-'+emp,emp,openSessions:open.map(s=>s.id),at:Date.now(),resolution:'SERVER_AUTHORITY_REQUIRED'});
    return data;
  }

  function employeeActionTime(x){return Number(x?.finishDeviceTime||x?.pauseDeviceTime||x?.end||x?.startDeviceTime||x?.start||0)}
  function preferEmployeeSession(localItem,remoteItem,emp){
    if(localItem?.emp!==emp)return false;
    const lt=employeeActionTime(localItem),rt=employeeActionTime(remoteItem);
    if(localItem.end&&(!remoteItem?.end||lt>=rt))return true;
    if(remoteItem?.end&&!localItem.end)return false;
    return lt>=rt;
  }
  function reconcileOfflineActionLog(data,emp){
    data.offlineActionLog=Array.isArray(data.offlineActionLog)?data.offlineActionLog:[];
    const seen=new Map();
    for(const x of data.offlineActionLog){if(!x||x.emp!==emp)continue;const k=String(x.id||[x.type,x.assignmentId,x.sessionId,x.at].join('|'));if(!seen.has(k))seen.set(k,x)}
    const other=data.offlineActionLog.filter(x=>x&&x.emp!==emp);
    data.offlineActionLog=[...other,...seen.values()].sort((a,b)=>(+a.at||0)-(+b.at||0));
    return data;
  }
  function finalizeEmployeeOfflineMarkers(data,emp){
    const pending=(data.offlineActionLog||[]).filter(x=>x&&x.emp===emp);
    const byAssignment=new Map();for(const x of pending){const k=String(x.assignmentId||'');if(!k)continue;if(!byAssignment.has(k))byAssignment.set(k,new Set());byAssignment.get(k).add(String(x.type||'').toUpperCase())}
    for(const a of (data.assign||[])){if(!a||a.emp!==emp)continue;const types=byAssignment.get(String(a.id||''))||new Set();if(!types.has('START')){delete a.pendingOfflineStart;delete a.pendingOfflineStartAt}if(!types.has('PAUSE')){delete a.pendingOfflinePause;delete a.pendingOfflinePauseAt}if(!types.has('FINISH')){delete a.pendingOfflineFinish;delete a.pendingOfflineFinishAt}}
    return data;
  }
  function mergeEmployeeConflict(remote,local,emp){
    const merged=clone(remote||{});
    merged.sessions=mergeById(remote.sessions,local.sessions,(l,r)=>preferEmployeeSession(l,r,emp));
    merged.assign=mergeById(remote.assign,local.assign,(l,r)=>{
      if(l.emp!==emp)return false;
      // Manager/Supervisor reopen and time-management revisions are server authority.
      // A stale employee snapshot may still carry completedAt from the mistaken Finish;
      // never let that old completion overwrite a newer authoritative reopen.
      const localRev=Number(l.timeManagementRevision||0),remoteRev=Number(r.timeManagementRevision||0);
      if(remoteRev>localRev)return false;
      if(localRev>remoteRev)return true;
      const localAuthority=Number(l.lastReopenedAt||l.managerTimeUpdatedAt||l.managerTimeCancellationAt||0);
      const remoteAuthority=Number(r.lastReopenedAt||r.managerTimeUpdatedAt||r.managerTimeCancellationAt||0);
      if(remoteAuthority>localAuthority)return false;
      if(localAuthority>remoteAuthority)return true;
      return Number(l.completedAt||l.pendingOfflineFinishAt||l.pendingOfflinePauseAt||l.pendingOfflineStartAt||0)>=Number(r.completedAt||r.pendingOfflineFinishAt||r.pendingOfflinePauseAt||r.pendingOfflineStartAt||0);
    });
    const remoteReqIds=new Set((remote.requests||[]).map(x=>String(x.id)));
    merged.requests=[...(remote.requests||[]).map(clone),...(local.requests||[]).filter(x=>x.emp===emp&&!remoteReqIds.has(String(x.id))).map(clone)];
    merged.lastActions=Object.assign({},remote.lastActions||{});
    if(local.lastActions&&Object.prototype.hasOwnProperty.call(local.lastActions,emp))merged.lastActions[emp]=clone(local.lastActions[emp]);
    merged.systemNotifications=mergeById(remote.systemNotifications,local.systemNotifications,(l,r)=>l.target===emp&&l.read!==r.read);
    merged.notifications=mergeById(remote.notifications,local.notifications,(l)=>l.target===emp||l.emp===emp);
    merged.overtimeNotices=Object.assign({},remote.overtimeNotices||{},local.overtimeNotices||{});
    // Employees may append their own leave, never replay an old version over
    // a Manager edit/cancellation already confirmed on another device.
    const appendOwn=(server,client,allowed)=>{
      const rows=(server||[]).map(clone),ids=new Set(rows.map(x=>String(x.id)));
      for(const row of client||[])if(row&&allowed(row)&&!ids.has(String(row.id))){rows.push(clone(row));ids.add(String(row.id))}
      return rows;
    };
    merged.leaves=appendOwn(remote.leaves,local.leaves,l=>String(l.emp)===String(emp)&&String(l.by)===String(emp)&&!l.cancelled);
    merged.leaveAudit=appendOwn(remote.leaveAudit,local.leaveAudit,l=>String(l.by)===String(emp)&&l.action==='ADD');
    merged.offlineActionLog=mergeById(remote.offlineActionLog,local.offlineActionLog,(l)=>l.emp===emp);
    reconcileOfflineActionLog(merged,emp);
    return reconcileEmployeeOpenSessions(merged,emp);
  }

  function identitySnapshotNeedsRefresh(){
    const identity=window.zukaitJobIdentity;
    return !!(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch));
  }

  async function pull(force){
    const epoch=sessionEpoch;
    if(pullInFlight)return false;
    if(!sessionToken()){status('LOGIN REQUIRED','local');initialDone=true;return false}
    if(!navigator.onLine){initialDone=false;return false}
    if(cloudDirty&&!force){status('CHANGE WAITING TO SYNC','warn');return false}
    // Background revision checks keep the last successful indicator steady.
    if(!initialDone)status('SYNCING…','info');
    pullInFlight=true;
    const before=clone(state||{});
    const pullGeneration=dirtyGeneration;
    const pullRevision=cloudRevision;
    // Only an in-memory server-confirmed baseline can satisfy not_modified.
    // A persisted revision alone cannot prove that a cold-start cache is valid.
    const pullBaseline=lastSyncedState?clone(lastSyncedState):null;
    let r;
    try{
      const confirmedRevision=arguments[1];
      // The probe has just authenticated and confirmed this exact revision.
      // Reapply the immutable in-memory baseline for periodic cache repair;
      // no duplicate load request is needed. Cold/changed revisions still load.
      const identityRefresh=identitySnapshotNeedsRefresh();
      if(!identityRefresh&&pullBaseline&&confirmedRevision===pullRevision&&lastProbedRevision===pullRevision&&Date.now()-lastRevisionProbeAt<700){
        r={ok:true,revision:pullRevision,not_modified:true,user:me};
      }else{
        r=await api(pullBaseline&&!identityRefresh?{action:'load',known_revision:pullRevision}:{action:'load'});
        // A new directory may be observed by a conditional load even when the workshop revision is unchanged.
        // Never attach that new directory epoch to an older cached snapshot.
        if(r.ok&&r.not_modified===true&&identitySnapshotNeedsRefresh())r=await api({action:'load'});
      }
    }finally{if(!stale(epoch))pullInFlight=false}
    if(stale(epoch))return false;
    if(!r.ok){
      if(r.code==='invalid_session')status('LOGIN REQUIRED','bad');
      else status('SYNC ERROR','bad');
      throw new Error(r.code||'LOAD_FAILED');
    }
    if(window.zukaitSessionPrivacy&&(!r.user||r.user.id!==me?.id||r.user.role!==me?.role))throw Error('SESSION_IDENTITY_MISMATCH');
    if(Object.hasOwn(r,"supervisor_row_allocation"))supervisorRowAllocation=r.supervisor_row_allocation===true;
    const remoteRev=Number(r.revision||0);
    // A user can mark leave while this request is awaiting the server. Do not
    // replace that newer local save (or a newer push acknowledgement) with the
    // older response. The queued push/subsequent poll will reconcile it.
    if(cloudDirty||dirtyGeneration!==pullGeneration||cloudRevision!==pullRevision)return false;
    if(remoteRev<paintConfirmedRevision)return false;
    if(r.not_modified===true){
      if(!pullBaseline||remoteRev!==pullRevision)throw new Error('INVALID_NOT_MODIFIED');
      r.data=pullBaseline;
    }
    if(force||remoteRev!==cloudRevision||identitySnapshotNeedsRefresh()){
      // A forced refresh may return the same snapshot (for example on focus).
      // Render helpers may adjust the local cache without creating a new server
      // revision. Compare with the last server snapshot, not that mutable cache.
      const previousSnapshot=lastSyncedState||before;
      cloudApplying=true;
      try{
        normalizeRemote(r.data,r.job_identity);
        cloudRevision=remoteRev;
        localStorage.setItem(REV_KEY,String(cloudRevision));
      }finally{cloudApplying=false}
      const changed=JSON.stringify(previousSnapshot)!==JSON.stringify(state);
      lastSyncedState=clone(state||{});
      if(changed&&typeof window.v42AfterCloudPull==='function'){
        try{window.v42AfterCloudPull(before,clone(state),r)}catch(e){console.warn('Notification hook failed',e)}
      }
      if(changed) scheduleDashboardRender(previousSnapshot,state)
    } else if(!lastSyncedState) {
      lastSyncedState=clone(state||{});
    }
    status('SYNCED','ok');
    lastSuccessfulSyncAt=Date.now();lastSyncError='';consecutiveSyncErrors=0;setServerConnection('connected');
    initialDone=true;
    conflictAlerted=false;
    return true;
  }

  async function probeRevision(){
    const epoch=sessionEpoch;
    if(revisionProbeInFlight||pullInFlight||cloudPushing||!sessionToken()||!navigator.onLine)return false;
    if(api.retryAfter?.('revision')>0)return false;
    // Focus/visibility and the scheduled tick can arrive together. Reuse only
    // a successful check of the snapshot we actually hold, within one tick.
    if(!cloudDirty&&!cloudPushing&&lastProbedRevision===cloudRevision&&Date.now()-lastRevisionProbeAt<700)return false;
    revisionProbeInFlight=true;
    try{
      const r=await api({action:'revision'});
      if(!r.ok){
        if(r.code==='invalid_session'||r._status===401){status('LOGIN REQUIRED','bad');return false;}
        throw new Error(r.code||'REVISION_CHECK_FAILED');
      }
      lastRevisionProbeAt=Date.now();
      pollWarnings.delete('Revision probe failed');
      setServerConnection('connected');
      const remoteRevision=Number(r.revision||0);
      lastProbedRevision=remoteRevision;
      // Periodic repair reuses the authenticated in-memory baseline in pull(); no load request.
      if(!identitySnapshotNeedsRefresh()&&lastSyncedState&&remoteRevision===cloudRevision&&!cloudDirty&&Date.now()-lastSuccessfulSyncAt<30000)return false;

      // Never pull over a local click. Commit it first; the server will rebase
      // it transactionally if another device already advanced the revision.
      if(cloudDirty){
        if(!cloudPushing)await push(0);
        if(cloudDirty||cloudPushing)return false;
        if(liveRole())await pullLiveStatus();
        return true;
      }
      if(cloudPushing)return false;

      const unchangedCacheRepair=!!lastSyncedState&&remoteRevision===cloudRevision;
      await pull(true,remoteRevision);
      if(liveRole())await pullLiveStatus(unchangedCacheRepair);
      return true;
    }catch(e){
      if(stale(epoch))return false;
      lastSyncError=String(e?.code||e?.message||'REVISION_CHECK_FAILED');consecutiveSyncErrors++;
      setServerConnection(navigator.onLine?'busy':'offline',navigator.onLine?'Workshop sync is delayed. Retrying automatically; keep this page open.':'No internet connection. Check Wi-Fi/internet.');
      warnPoll('Revision probe failed',e);
      return false;
    }finally{
      if(!stale(epoch))revisionProbeInFlight=false;
    }
  }

  async function push(retry=0){
    const epoch=sessionEpoch;
    if(cloudPushing||managerEditInFlight||!cloudDirty)return false;
    if(globalThis.window?.zukaitJobIdentity?.required&&(window.zukaitJobIdentity.stale||state?.jobIdentityEpoch!==window.zukaitJobIdentity.epoch)){
      // Old number-based changes cannot be rebound automatically. Preserve the
      // original queue and stop this attempt without an unhandled rejection.
      status('JOB CARD CHANGED — PENDING CHANGE PRESERVED','warn');
      return false;
    }
    if(api.retryAfter?.('save')>0)return false;
    if(permissionBlocked(payloadState())){
      const mechanicalBlocked=isMechanicalConflict(deniedSnapshot?.error);
      // A later click must also survive a restart while this queue is blocked.
      if(mechanicalBlocked&&String(deniedSnapshot.user)===String(me?.id||'')){
        const pending=payloadState();deniedSnapshot={...deniedSnapshot,data:clone(pending)};
        try{localStorage.setItem(DENIED_KEY,JSON.stringify(deniedSnapshot));localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:pending,error:deniedSnapshot.error}))}catch(_){}
      }
      status(mechanicalBlocked?'WORK CHANGED — SYNC REVIEW REQUIRED':'PERMISSION DENIED — CHANGE PRESERVED','bad');return false;
    }
    if(!sessionToken()){status('LOGIN REQUIRED','bad');return false}
    if(!navigator.onLine){status('OFFLINE — CHANGE QUEUED','warn');return false}
    cloudPushing=true;
    status('SAVING…','info');
    const localSnapshot=payloadState();
    const pushGeneration=dirtyGeneration;
    let followupPush=false;
    try{
      const r=await api({action:'save',expected_revision:cloudRevision,data:localSnapshot});
      if(r.ok){
        lastSuccessfulSyncAt=Date.now();lastSyncError='';consecutiveSyncErrors=0;initialDone=true;
        setServerConnection('connected');
        deniedSnapshot=null;localStorage.removeItem(DENIED_KEY);
        // Acknowledge exactly the snapshot sent by this request. If another
        // Start/Pause/Stop/Assign click happened while it was in flight, keep
        // that newer mutation dirty and immediately send a second request.
        cloudRevision=Number(r.server_revision||r.revision||cloudRevision+1);
        localStorage.setItem(REV_KEY,String(cloudRevision));
        const newerPending=dirtyGeneration!==pushGeneration;
        const authoritativeSnapshot=r.data&&typeof r.data==='object'
          ? reconcileConsumablesDuplicates(clone(r.data))
          : clone(localSnapshot);
        lastSyncedState=clone(authoritativeSnapshot);

        if(newerPending){
          // Preserve server-side rebase/reconciliation while replaying only the
          // newer local delta on top. This prevents an in-flight acknowledgement
          // from erasing the user's second click or overwriting another device.
          const beforeAckRender=clone(state||{});
          const pendingSnapshot=payloadState();
          const mergedPending=me?.role==='Employee'
            ? mergeEmployeeConflict(authoritativeSnapshot,pendingSnapshot,me.id)
            : threeWayMerge(localSnapshot,authoritativeSnapshot,pendingSnapshot);
          cloudApplying=true;
          try{state=reconcileConsumablesDuplicates(mergedPending);preserveConfirmedPaint(state,cloudRevision);ensureShape();persistLocal()}finally{cloudApplying=false}
          cloudDirty=true;
          localStorage.setItem(DIRTY_KEY,'1');
          try{localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:payloadState()}))}catch(_){}
          status('SAVING LATEST CHANGE…','info');
          followupPush=true;
          scheduleDashboardRender(beforeAckRender,state);
        }else{
          localStorage.removeItem(DIRTY_KEY);
          localStorage.removeItem(PENDING_KEY);
          cloudDirty=false;
          if(r.data&&typeof r.data==='object'){
            const beforeAckRender=clone(state||{});
            cloudApplying=true;
            try{normalizeRemote(r.data,r.job_identity);preserveConfirmedPaint(state,cloudRevision);reconcileConsumablesDuplicates(state);persistLocal()}finally{cloudApplying=false}
            if(me?.role==='Employee')finalizeEmployeeOfflineMarkers(state,me.id);
            lastSyncedState=clone(state||{});
            scheduleDashboardRender(beforeAckRender,state);
          }
          status('SYNCED','ok');
          conflictAlerted=false;
          if(r.force_pull&&!r.data){
            setTimeout(()=>{if(!cloudDirty)pull(true).catch(e=>console.warn('Post-rebase refresh failed',e))},0);
          }
        }
        return true;
      }

      if(r.code==='job_identity_stale'){
        // A definitive identity rejection is not a transient network failure.
        // Never replay an old snapshot with a new identity epoch.
        const e=new Error('job_identity_stale');e.code='job_identity_stale';e.httpStatus=r._status||409;throw e;
      }
      if(r.code==='conflict'&&r.data){
        const remote=clone(r.data||{});
        const base=lastSyncedState?clone(lastSyncedState):clone(remote);
        const merged=me?.role==='Employee'
          ? mergeEmployeeConflict(remote,localSnapshot,me.id)
          : threeWayMerge(base,remote,localSnapshot);
        try{if(me?.role==='Employee')window.zukaitV2?.reconnectAudit?.record?.({assignmentId:'snapshot:'+me.id,employeeId:me.id,serverRevision:cloudRevision,syncState:'pending'},{assignmentId:'snapshot:'+me.id,employeeId:me.id,serverRevision:Number(r.revision||cloudRevision)},'LEGACY_CONFLICT_MERGE')}catch(e){console.warn('V2 reconnect shadow audit skipped',e)}
        const beforeConflictRender=clone(state||{});
        cloudApplying=true;
        try{state=merged;ensureShape();persistLocal()}finally{cloudApplying=false}
        cloudRevision=Number(r.revision||cloudRevision);
        localStorage.setItem(REV_KEY,String(cloudRevision));
        lastSyncedState=remote;
        cloudDirty=true;
        localStorage.setItem(DIRTY_KEY,'1');
        status('SYNCING LATEST CHANGES…','info');
        scheduleDashboardRender(beforeConflictRender,state);
        if(retry<3){
          cloudPushing=false;
          return await push(retry+1);
        }
        localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:merged}));
        status('SYNC BUSY — RETRYING','warn');
        setTimeout(()=>{if(cloudDirty&&!cloudPushing)push(0)},700);
        return false;
      }

      if(r.code==='id001_update_required'){
        // The server rejected a legacy ID001 state. Discard the unsafe local queue and reload the clean shared state.
        cloudDirty=false;
        localStorage.removeItem(DIRTY_KEY);
        localStorage.removeItem(PENDING_KEY);
        status('RELOADING SAFE ID001 STATE…','info');
        cloudPushing=false;
        try{await pull(true)}catch(_){status('SYNC ERROR','bad')}
        return false;
      }

      if(r.code==='forbidden_change'){
        // A full-state client can contain harmless stale fields from another device.
        // Rebase the intended local change onto the latest authoritative state once
        // for every role, then retry. This prevents one stale snapshot from putting
        // the whole workshop into a permission/reload loop.
        if(retry<2){
          try{
            const latest=await api({action:'load'});
            if(latest?.ok&&latest.data){
              const remote=clone(latest.data||{});
              const base=lastSyncedState?clone(lastSyncedState):clone(remote);
              const merged=me?.role==='Employee'
                ? mergeEmployeeConflict(remote,localSnapshot,me.id)
                : threeWayMerge(base,remote,localSnapshot);
              try{if(me?.role==='Employee')window.zukaitV2?.reconnectAudit?.record?.({assignmentId:'snapshot:'+me.id,employeeId:me.id,serverRevision:cloudRevision,syncState:'pending'},{assignmentId:'snapshot:'+me.id,employeeId:me.id,serverRevision:Number(latest.revision||cloudRevision)},'LEGACY_PERMISSION_REBASE')}catch(e){console.warn('V2 reconnect shadow audit skipped',e)}
              cloudApplying=true;
              try{state=merged;ensureShape();persistLocal()}finally{cloudApplying=false}
              cloudRevision=Number(latest.revision||cloudRevision);
              localStorage.setItem(REV_KEY,String(cloudRevision));
              lastSyncedState=remote;
              cloudDirty=true;
              localStorage.setItem(DIRTY_KEY,'1');
              status('SYNCING LATEST CHANGES…','info');
              cloudPushing=false;
              return await push(retry+1);
            }
          }catch(e){console.warn('Permission rebase failed',e)}
        }
        // Do not keep retrying an unauthorized full snapshot. Clear the dirty
        // snapshot before pulling so every device returns to one clean revision.
        cloudDirty=false;
        localStorage.removeItem(DIRTY_KEY);
        localStorage.removeItem(PENDING_KEY);
        status('REFRESHING WORKSHOP DATA…','info');
        cloudPushing=false;
        try{await pull(true)}catch(_){status('SYNC ERROR','bad')}
        return false;
      }
      if(r.code==='invalid_session'){
        status('LOGIN REQUIRED','bad');
        alert('Your login was revoked. Please use Login again.');
        return false;
      }
      if(r.code==='id001_already_assigned'){
        const e=new Error(r.message||'ID001 already assigned. Pending changes preserved for review.');e.code='id001_already_assigned';e.httpStatus=409;throw e;
      }
      if(r._status===403){
        // The server was reached but denied this request. Preserve the local
        // snapshot for review; do not misreport this as an internet outage.
        const e=new Error(r.code||'PERMISSION_DENIED');
        e.code=r.code||'PERMISSION_DENIED';
        e.httpStatus=403;
        throw e;
      }
      const saveError=new Error(r.code||'SAVE_FAILED');
      saveError.code=r.code||'SAVE_FAILED';saveError.httpStatus=r._status||0;
      throw saveError;
    }catch(e){
      if(stale(epoch)||e?.message==='STALE_SESSION')return false;
      console.error('Cloud save failed',e);
      cloudDirty=true;
      localStorage.setItem(DIRTY_KEY,'1');
      lastSyncError=String(e?.code||e?.message||'SAVE_FAILED');consecutiveSyncErrors++;
      const assignmentConflict=e?.code==='id001_already_assigned'&&e?.httpStatus===409;
      const mechanicalConflict=['mechanical_authority_conflict','mechanical_live_authority_conflict','mechanical_delivery_authority_conflict'].includes(e?.code);
      const identityBlocked=e?.code==='job_identity_stale';
      const permissionDenied=e?.httpStatus===403,blocked=permissionDenied||assignmentConflict||identityBlocked;
      if(identityBlocked){
        setServerConnection('connected','Job Card identity changed. Pending changes are preserved for review.');
      }else if(mechanicalConflict){
        setServerConnection('connected','Server reachable. A Mechanical handover changed this work. Pending changes are preserved; use Sync to review.');
      }else if(assignmentConflict){
        setServerConnection('connected','Server reachable. ID001 is already assigned; pending changes are preserved for review.');
      }else if(permissionDenied){
        setServerConnection('connected','Server reachable, but a change was rejected by permissions. Pending changes are preserved for review.');
      }else if(navigator.onLine){
        // User is online but sync failed — don't falsely report "No internet connection"
        setServerConnection('busy','Workshop sync is delayed. Pending changes are saved on this device and will retry automatically.');
      }else{
        setServerConnection('offline','No internet connection. Pending changes are saved on this device and will sync after reconnection.');
      }
      // Keep clicks made while the denied request was in flight, not just the
      // older submitted snapshot. Persist the retry barrier across app restarts.
      const pendingSnapshot=payloadState();
      if(blocked){
        deniedSnapshot={user:me?.id||'',data:clone(pendingSnapshot),error:lastSyncError};
        clearTimeout(pushTimer);
        try{localStorage.setItem(DENIED_KEY,JSON.stringify(deniedSnapshot))}catch(_){}
      }
      try{localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:pendingSnapshot,error:lastSyncError}))}catch(_){}
      status(identityBlocked?'JOB CARD CHANGED — PENDING CHANGE PRESERVED':mechanicalConflict?'WORK CHANGED — SYNC REVIEW REQUIRED':assignmentConflict?'ID001 ALREADY ASSIGNED — CHANGE PRESERVED':permissionDenied?'PERMISSION DENIED — CHANGE PRESERVED':navigator.onLine?'SYNC ERROR — RETRYING':'OFFLINE — CHANGE QUEUED',navigator.onLine?'bad':'warn');
      if(!blocked&&navigator.onLine&&sessionToken())setTimeout(()=>{if(cloudDirty&&!cloudPushing)push(0)},Math.max(api.retryAfter?.('save')||0,Math.min(15000,1000*Math.pow(2,Math.min(consecutiveSyncErrors,4)))));
      return false;
    }finally{
      if(!stale(epoch)){
      cloudPushing=false;
      if(followupPush&&cloudDirty&&navigator.onLine&&sessionToken()){
        clearTimeout(pushTimer);
        pushTimer=setTimeout(()=>push(0),0);
      }
      }
    }
  }

  // Manager corrections are online commands, never optimistic shared-state edits.
  async function managerJobEdit(command){
    const epoch=sessionEpoch,token=sessionToken();
    if(me?.role!=='Manager'||!token)throw Error('job_edit_manager_required');
    if(managerEditInFlight||cloudDirty||cloudPushing)throw Error('JOB_EDIT_SYNC_PENDING');
    managerEditInFlight=true;
    status('SAVING CORRECTION…','info');
    try{
      const r=await api({...command,action:'manager_job_full_edit'});
      if(stale(epoch)||token!==sessionToken())throw Error('STALE_SESSION');
      if(!r.ok){status('CORRECTION NOT CONFIRMED','warn');return r;}
      // A receipt is not a full snapshot: invalidate earlier pulls and baselines
      // without relabelling the cached data with the receipt's new revision.
      dirtyGeneration++;
      lastSyncedState=null;
      let refreshed=false;
      try{if(!cloudDirty)refreshed=await pull(true)}catch(e){warnPoll('Job Card saved; refresh deferred',e)}
      if(stale(epoch)||token!==sessionToken())throw Error('STALE_SESSION');
      if(!refreshed)status('SAVED — REFRESH PENDING','warn');
      return {...r,refresh_pending:!refreshed};
    }catch(e){
      if(!stale(epoch)&&token===sessionToken())status('CORRECTION NOT CONFIRMED','warn');
      throw e;
    }finally{
      if(!stale(epoch)&&token===sessionToken()){
        managerEditInFlight=false;
        if(cloudDirty){clearTimeout(pushTimer);pushTimer=setTimeout(()=>push(0),0)}
      }
    }
  }

  window.cloudScheduleSave=function(){
    if(cloudApplying||window.zukaitSessionPrivacy?.locked||!me||!navigator.onLine)return;
    dirtyGeneration++;
    cloudDirty=true;
    localStorage.setItem(DIRTY_KEY,'1');
    clearTimeout(pushTimer);
    // A user action should leave the phone for the server on the next task,
    // not after an arbitrary debounce window.
    pushTimer=setTimeout(()=>push(0),0);
  };

  // Reports read a server snapshot independently of queued edits and polling.
  let readLatestInFlight=null,confirmedReadState=null,confirmedReadRevision=-1,confirmedReadIdentityEpoch=null;
  async function readLatest(){
    if(!navigator.onLine)throw new Error('OFFLINE');
    if(readLatestInFlight)return readLatestInFlight;
    const epoch=sessionEpoch;
    const request=(async()=>{
      // Reuse only a server-confirmed read baseline from this session.
      const identity=globalThis.window?.zukaitJobIdentity;
      const baseline=confirmedReadState&&confirmedReadRevision>=0&&(!identity?.required||(!identity.stale&&confirmedReadIdentityEpoch===identity.epoch))?{revision:confirmedReadRevision,data:confirmedReadState,identityEpoch:confirmedReadIdentityEpoch}:null;
      let r=await api(baseline?{action:'load',known_revision:baseline.revision}:{action:'load'});
      if(stale(epoch))throw Error('STALE_SESSION');
      // A report read must not reuse an old number directory, even while a
      // local save is blocked. Fetch read-only data without touching the queue.
      if(r.ok&&r.not_modified===true&&identity?.required&&(!baseline||r.job_identity?.epoch!==baseline.identityEpoch||identity.epoch!==baseline.identityEpoch)){
        r=await api({action:'load'});
        if(stale(epoch))throw Error('STALE_SESSION');
        if(r.not_modified===true)throw Error('INVALID_NOT_MODIFIED');
      }
      if(!r.ok)throw new Error(r.code||'LOAD_FAILED');
      if(stale(epoch))throw Error('STALE_SESSION');
      if(r.not_modified===true){
        if(!baseline||Number(r.revision)!==baseline.revision)throw new Error('INVALID_NOT_MODIFIED');
        r.data=baseline.data;
      }
      if(!r.data||typeof r.data!=='object')throw new Error('INVALID_SERVER_RECORDS');
      const revision=Number(r.revision||0);
      if(identity?.required&&(r.job_identity?.protocol!==1||r.job_identity.epoch!==identity.epoch))throw Error('STALE_READ_IDENTITY');
      if(revision>=confirmedReadRevision){confirmedReadState=clone(r.data);confirmedReadRevision=revision;confirmedReadIdentityEpoch=r.job_identity?.epoch??null;}
      // Neither state nor the dirty flag/conflict merge baseline is changed.
      return {revision:confirmedReadRevision,data:clone(confirmedReadState)};
    })();
    readLatestInFlight=request;
    try{return await request}finally{if(readLatestInFlight===request)readLatestInFlight=null}
  }

  let monthlyReadInFlight=null;
  async function readMonthlyFollowup(){
    if(!navigator.onLine)throw new Error('OFFLINE');
    if(monthlyReadInFlight)return monthlyReadInFlight;
    monthlyReadInFlight=(async()=>{
      const r=await api({action:'monthly_followup'});
      // Compatibility only: do not fall back to a wide load on timeout/error.
      if(!r.ok&&r.code==='unknown_action')return readLatest();
      if(!r.ok)throw new Error(r.code||'MONTHLY_READ_FAILED');
      if(!r.data||!Array.isArray(r.data.jobs)||(!Number.isSafeInteger(Number(r.revision))||Number(r.revision)<0))throw new Error('INVALID_SERVER_RECORDS');
      return {revision:Number(r.revision),data:clone(r.data)};
    })();
    try{return await monthlyReadInFlight}finally{monthlyReadInFlight=null}
  }

  async function readMechanicalQcOverview(){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||!['Manager','Supervisor'].includes(me?.role)||!sessionToken())throw Error('extension_disabled');
    return api({action:'mechanical_qc_overview'});
  }

  async function openMechanicalTracking(checklistId){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||window.ZUKAIT_MECHANICAL_TRACKING_ENABLED!==true||!['Manager','Supervisor'].includes(me?.role)||!sessionToken())return false;
    const owner=String(me.id),token=sessionToken(),current=()=>String(me?.id||'')===owner&&sessionToken()===token;
    const module=await import('./mechanical_tracking.js');if(!current())return false;
    openModal('<div id="zukaitMechanicalTracking"></div>');const root=document.getElementById('zukaitMechanicalTracking');if(!root)return false;
    await module.mountMechanicalTracking(root,{enabled:true,checklistId,storage:localStorage,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,
      api:async body=>{if(!current()||window.ZUKAIT_MECHANICAL_ENABLED!==true||window.ZUKAIT_MECHANICAL_TRACKING_ENABLED!==true)throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(!['mechanical_tracking_view','mechanical_tracking_command'].includes(body.action))throw Error('mechanical_forbidden');return api(body)},
      onChanged:()=>window.dispatchEvent(new CustomEvent('zukait-mechanical-change')),onClose:()=>{if(root.isConnected)closeModal()}});return true;
  }

  async function openMechanicalDocument(input){
    const enabled=()=>window.ZUKAIT_MECHANICAL_ENABLED===true&&window.ZUKAIT_MECHANICAL_DOCUMENTS_ENABLED===true;
    if(!enabled()||!['Manager','Supervisor'].includes(me?.role)||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before export.');
    const owner=String(me.id),token=sessionToken(),role=me.role,current=()=>enabled()&&String(me?.id||'')===owner&&sessionToken()===token&&me?.role===role;
    const module=await import('./mechanical_document_export.js');if(!current())return false;
    openModal('<div id="zukaitMechanicalDocument"></div>');const root=document.getElementById('zukaitMechanicalDocument');if(!root)return false;
    const check=()=>{if(!current()||!root.isConnected)throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(cloudDirty||cloudPushing||pullInFlight)throw Error('WORKSHOP_SYNC_PENDING')};
    const signedCurrent=()=>current()&&me?.id==='SUP003'&&me?.role==='Supervisor'&&window.ZUKAIT_MECHANICAL_SIGNATURES_ENABLED===true;
    module.mountMechanicalDocumentExport(root,{enabled:true,isEnabled:enabled,signedEnabled:signedCurrent,...input,online:()=>navigator.onLine,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),
      api:async body=>{check();if(!['mechanical_document','mechanical_document_verify','mechanical_signed_document','mechanical_signed_document_verify'].includes(body.action))throw Error('mechanical_forbidden');const signed=body.action.startsWith('mechanical_signed_');if(signed&&!signedCurrent())throw Error('mechanical_forbidden');const r=await api(body);check();if(signed&&!signedCurrent())throw Error('mechanical_forbidden');return r},
      native:!!window.AndroidBridge,generate:(html,name)=>{check();return window.zukaitReportPdf.generate(html,name)},
      download:file=>{check();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)},
      canShare:file=>!!(navigator.share&&navigator.canShare?.({files:[file]})),share:async prepared=>{check();if(window.AndroidBridge)return window.zukaitReportPdf.share(prepared.html,prepared.name);return navigator.share({title:prepared.name,files:[prepared.file]})}
    });return true;
  }

  async function openMechanicalSignature(input){
    const enabled=()=>window.ZUKAIT_MECHANICAL_ENABLED===true&&window.ZUKAIT_MECHANICAL_DOCUMENTS_ENABLED===true&&window.ZUKAIT_MECHANICAL_SIGNATURES_ENABLED===true;
    if(!enabled()||me?.id!=='SUP003'||me?.role!=='Supervisor'||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before signing.');
    const owner=String(me.id),token=sessionToken(),current=()=>enabled()&&String(me?.id||'')===owner&&me?.role==='Supervisor'&&sessionToken()===token;
    const module=await import('./mechanical_signature_capture.js');if(!current())return false;
    let deviceId=localStorage.getItem('zukait_mechanical_device_v1');if(!deviceId){deviceId=crypto.randomUUID();localStorage.setItem('zukait_mechanical_device_v1',deviceId)}
    openModal('<div id="zukaitMechanicalSignature"></div>');const root=document.getElementById('zukaitMechanicalSignature');if(!root)return false;
    await module.mountMechanicalSignature(root,{enabled:true,isEnabled:enabled,...input,deviceId,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,
      api:async body=>{if(!current()||!root.isConnected)throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(cloudDirty||cloudPushing||pullInFlight)throw Error('WORKSHOP_SYNC_PENDING');if(!['mechanical_document','mechanical_signature_status','mechanical_signature_command','mechanical_signature_correction'].includes(body.action))throw Error('mechanical_forbidden');return api(body)}});return true;
  }

  async function openMechanicalReport(checklistId){
    const enabled=()=>window.ZUKAIT_MECHANICAL_ENABLED===true&&window.ZUKAIT_MECHANICAL_REPORTS_ENABLED===true;
    if(!enabled()||!['Manager','Supervisor'].includes(me?.role)||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before reporting.');
    const owner=String(me.id),token=sessionToken(),role=me.role,current=()=>enabled()&&String(me?.id||'')===owner&&me?.role===role&&sessionToken()===token;
    const module=await import('./mechanical_report_view.js');if(!current())return false;
    openModal('<div id="zukaitMechanicalReport"></div>');const root=document.getElementById('zukaitMechanicalReport');if(!root)return false;
    const check=()=>{if(!current()||!root.isConnected)throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(cloudDirty||cloudPushing||pullInFlight)throw Error('WORKSHOP_SYNC_PENDING')};
    module.mountMechanicalReport(root,{enabled:true,isEnabled:enabled,checklistId,online:()=>navigator.onLine,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),native:!!window.AndroidBridge,
      api:async body=>{check();if(!['mechanical_task_report','mechanical_task_report_verify'].includes(body.action))throw Error('mechanical_forbidden');const r=await api(body);check();return r},
      generate:(html,name)=>{check();return window.zukaitReportPdf.generate(html,name)},spreadsheet:async report=>{check();if(!window.zukaitAccountantExports)await import('./accountant_exports.js');check();return module.mechanicalReportSpreadsheet(report,window.zukaitAccountantExports.spreadsheet)},
      download:file=>{check();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)},canShare:file=>!!(navigator.share&&navigator.canShare?.({files:[file]})),share:prepared=>{check();return window.AndroidBridge?window.zukaitReportPdf.share(prepared.html,prepared.name):navigator.share({title:prepared.name,files:[prepared.file]})}});return true;
  }

  async function openMechanicalTimeManagement(){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||!(me?.role==='Manager'||me?.id==='SUP003'&&me?.role==='Supervisor')||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before editing time.');
    const owner=String(me.id),token=sessionToken(),current=()=>window.ZUKAIT_MECHANICAL_ENABLED===true&&String(me?.id||'')===owner&&me?.role==='Manager'&&sessionToken()===token;
    const module=await import('./mechanical_time_management.js');if(!current())return false;
    openModal('<div id="zukaitMechanicalTime"></div>');const root=document.getElementById('zukaitMechanicalTime');if(!root)return false;
    await module.mountMechanicalTimeManagement(root,{isEnabled:current,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,storage:localStorage,onBack:()=>openMechanicalWorkspace(),
      api:async body=>{if(!current()||!root.isConnected)throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(cloudDirty||cloudPushing||pullInFlight)throw Error('WORKSHOP_SYNC_PENDING');if(!['mechanical_time_management','mechanical_command'].includes(body.action))throw Error('mechanical_forbidden');const result=await api(body);if(!current())throw Error('invalid_session');if(result?.ok&&(body.operation==='CHANGE'||body.action==='mechanical_command'))window.dispatchEvent(new CustomEvent('zukait-mechanical-change'));return result;}});return true;
  }

  async function openMechanicalSection(section){
    if(section==='time-management')return openMechanicalTimeManagement();
    if(['create-checklist','checklists'].includes(section))return openMechanicalWorkspace(null,section);
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||me?.role!=='Manager'||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before opening this screen.');
    const owner=String(me.id),token=sessionToken();let targetRoot=null;
    const current=()=>window.ZUKAIT_MECHANICAL_ENABLED===true&&String(me?.id||'')===owner&&(me?.role==='Manager'||me?.id==='SUP003'&&me?.role==='Supervisor')&&sessionToken()===token&&(!targetRoot||targetRoot.isConnected);
    const module=await import('./mechanical_sections.js');if(!current())return false;
    openModal('<div id="zukaitMechanicalSection"></div>');targetRoot=document.getElementById('zukaitMechanicalSection');if(!targetRoot)return false;const sectionModal=targetRoot.closest('.modal-box');if(sectionModal){sectionModal.style.width='100vw';sectionModal.style.maxWidth='100vw';sectionModal.style.height='100dvh';sectionModal.style.maxHeight='100dvh';sectionModal.style.boxSizing='border-box';sectionModal.style.overflowY='auto';sectionModal.style.borderRadius='0';sectionModal.style.margin='0';sectionModal.style.padding='clamp(12px,2vw,24px)'}
    await module.mountMechanicalSection(targetRoot,{section,isEnabled:current,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,storage:localStorage,onBack:()=>openMechanicalWorkspace(),openChecklist:id=>openMechanicalWorkspace(id,'checklists'),createChecklist:job=>openMechanicalWorkspace(null,'create-checklist',job),
      api:async body=>{if(!current())throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(body.action!=='mechanical_section')throw Error('mechanical_forbidden');if(cloudDirty||cloudPushing||pullInFlight)throw Error('WORKSHOP_SYNC_PENDING');const result=await api(body);if(!current())throw Error('invalid_session');if(result?.ok&&body.command?.operation!=='READ')window.dispatchEvent(new CustomEvent('zukait-mechanical-change'));return result;}});return true;
  }

  async function openMechanicalWorkspace(checklistId=null,section=null,jobCard=''){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||!['Manager','Supervisor'].includes(me?.role)||!sessionToken())return false;
    const owner=String(me.id),token=sessionToken();
    const module=await import('./mechanical_workspace.js?v=20261029037612');
    const {createMechanicalShortcuts}=await import('./mechanical_shortcuts.js');
    if(String(me?.id||'')!==owner||sessionToken()!==token)return false;
    openModal('<div id="zukaitMechanicalWorkspace"></div>');
    const root=document.getElementById('zukaitMechanicalWorkspace');if(!root)return false;
    const modal=root.closest('.modal-box');if(modal){modal.style.width='100vw';modal.style.maxWidth='100vw';modal.style.height='100dvh';modal.style.maxHeight='100dvh';modal.style.boxSizing='border-box';modal.style.overflowY='auto';modal.style.borderRadius='0';modal.style.margin='0';modal.style.padding='clamp(12px,2vw,24px)'}
    await module.mountMechanicalWorkspace(root,{enabled:true,navigation:createMechanicalShortcuts({host:window,document,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()})}),storage:localStorage,checklistId,section,jobCard,openSection:(me.role==='Manager'||me.id==='SUP003'&&me.role==='Supervisor')?openMechanicalSection:null,openReport:window.ZUKAIT_MECHANICAL_REPORTS_ENABLED===true?openMechanicalReport:null,openSignature:window.ZUKAIT_MECHANICAL_SIGNATURES_ENABLED===true?openMechanicalSignature:null,openDocument:window.ZUKAIT_MECHANICAL_DOCUMENTS_ENABLED===true?openMechanicalDocument:null,openTracking:window.ZUKAIT_MECHANICAL_TRACKING_ENABLED===true?openMechanicalTracking:null,
      getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,
      onClose:()=>{if(root.isConnected){if(section)openMechanicalWorkspace();else closeModal();}},
      openDelivery:window.ZUKAIT_MECHANICAL_DELIVERY_ENABLED===true?openMechanicalDelivery:null,
      openTimeManagement:openMechanicalTimeManagement,
      api:async body=>{
        if(window.ZUKAIT_MECHANICAL_ENABLED!==true||String(me?.id||'')!==owner||sessionToken()!==token)throw Error('invalid_session');
        if(!navigator.onLine)throw Error('OFFLINE');
        if(!['mechanical_dashboard','mechanical_command','mechanical_qc_readiness'].includes(body?.action))throw Error('mechanical_forbidden');
        if(body.action==='mechanical_command'&&(cloudDirty||cloudPushing||pullInFlight))throw Error('WORKSHOP_SYNC_PENDING');
        const result=await api(body);if(body.action==='mechanical_command'&&result?.ok)window.dispatchEvent(new CustomEvent('zukait-mechanical-change'));return result;
      }
    });return true;
  }

  async function openMechanicalDelivery(jobCard){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true||window.ZUKAIT_MECHANICAL_DELIVERY_ENABLED!==true||!['Supervisor','Receptionist'].includes(me?.role)||!sessionToken())return false;
    if(cloudDirty||cloudPushing||pullInFlight)throw Error('Sync pending workshop changes before delivery.');
    const owner=String(me.id),token=sessionToken();
    const current=()=>String(me?.id||'')===owner&&sessionToken()===token&&window.ZUKAIT_MECHANICAL_ENABLED===true&&window.ZUKAIT_MECHANICAL_DELIVERY_ENABLED===true;
    const probe=await api({action:'mechanical_delivery_probe',jobCard:String(jobCard)});
    if(!current())throw Error('Your login changed. Reopen delivery.');
    if(!probe.ok)throw Error('Delivery review is unavailable. Refresh or ask the Manager.');
    if(!probe.registered)return false;
    const module=await import('./mechanical_delivery.js');if(!current())throw Error('Your login changed.');
    openModal('<div id="zukaitMechanicalDelivery"></div>');const root=document.getElementById('zukaitMechanicalDelivery');if(!root)return false;
    await module.mountMechanicalDelivery(root,{enabled:true,checklistId:probe.checklistId,storage:localStorage,getSession:()=>({id:me?.id,role:me?.role,key:sessionToken()}),online:()=>navigator.onLine,
      api:async body=>{if(!current())throw Error('invalid_session');if(!navigator.onLine)throw Error('OFFLINE');if(body.action==='mechanical_command'&&(cloudDirty||cloudPushing||pullInFlight))throw Error('WORKSHOP_SYNC_PENDING');const result=await api(body);if(body.action==='mechanical_command'&&result?.ok)window.dispatchEvent(new CustomEvent('zukait-mechanical-change'));return result},
      onClose:()=>{if(root.isConnected)closeModal()},onDone:async()=>{if(root.isConnected)closeModal();await syncNow()}});return true;
  }

  async function installMechanicalMenu(){
    if(window.ZUKAIT_MECHANICAL_ENABLED!==true)return;
    const module=await import('./mechanical_navigation.js');
    module.installMechanicalNavigation({host:window,document,
      getUser:()=>typeof me==='undefined'?null:me,
      enabled:()=>window.ZUKAIT_MECHANICAL_ENABLED===true,
      open:openMechanicalWorkspace});
  }

  // Rebase only unchanged stale authority. An actual local attempt to change
  // handed-over work or its periods requires review; never discard that queue.
  function mechanicalConflictRebase(base,remote,pending){
    const fail=reason=>({ok:false,reason});
    if(!base||!Array.isArray(base.assign)||!Array.isArray(remote?.assign)||!Array.isArray(pending?.assign))return fail('baseline_unavailable');
    const bm=new Map(base.assign.map(a=>[a?.id,a])),pm=new Map(pending.assign.map(a=>[a?.id,a]));
    const linked=remote.assign.filter(a=>a?.mechanicalTaskId&&a?.mechanicalChecklistId);
    if(!linked.length)return fail('authority_unavailable');
    const baseSessions=new Map((base.sessions||[]).map(s=>[s?.id,s]));
    const remoteSessions=new Map((remote.sessions||[]).map(s=>[s?.id,s]));
    const pendingSessions=new Map((pending.sessions||[]).map(s=>[s?.id,s]));
    const sourceJobs=new Set();
    for(const current of linked){
      const before=bm.get(current.id),local=pm.get(current.id);
      if(before&&!local)return fail('allocation_removed');
      const fields=['id','emp','job','mechanicalTaskId','mechanicalChecklistId','handoverFromAssignmentId','handedOverToAssignmentId'];
      if(current.handedOverToAssignmentId){fields.push('completed','completedAt','suggested','assignedBy','assignedAt');sourceJobs.add(current.job)}
      if(local)for(const k of fields){
        if(!same(local[k],before?.[k])&&!same(local[k],current[k]))return fail('allocation_edited');
      }
      if(current.handedOverToAssignmentId){
        for(const period of base.sessions||[])if(period&&(period.assignmentId===current.id||(!period.assignmentId&&period.emp===current.emp&&period.job===current.job))&&!pendingSessions.has(period.id)&&remoteSessions.has(period.id))return fail('source_time_removed');
        for(const period of pending.sessions||[]){
          if(period&&(period.assignmentId===current.id||(!period.assignmentId&&period.emp===current.emp&&period.job===current.job))&&!same(period,baseSessions.get(period.id))&&!same(period,remoteSessions.get(period.id)))return fail('source_time_edited');
        }
      }
    }
    const baseJobs=new Map((base.jobs||[]).map(j=>[j?.no,j])),remoteJobs=new Map((remote.jobs||[]).map(j=>[j?.no,j]));
    for(const job of pending.jobs||[])if(sourceJobs.has(job?.no))for(const k of ['status','completedAt']){
      if(!same(job[k],baseJobs.get(job.no)?.[k])&&!same(job[k],remoteJobs.get(job.no)?.[k]))return fail('source_finish_edited');
    }
    const merged=threeWayMerge(base,remote,pending),out=new Map((merged.assign||[]).map(a=>[a?.id,a]));
    for(const current of linked){
      let row=out.get(current.id);if(!row){row=clone(current);merged.assign.push(row);out.set(current.id,row)}
      const fields=['id','emp','job','mechanicalTaskId','mechanicalChecklistId','handoverFromAssignmentId','handedOverToAssignmentId'];
      if(current.handedOverToAssignmentId)fields.push('completed','completedAt','suggested','assignedBy','assignedAt');
      for(const k of fields){if(current[k]===undefined)delete row[k];else row[k]=clone(current[k])}
    }
    return {ok:true,data:merged};
  }
  let mechanicalRecoveryInFlight=false;
  async function recoverMechanicalQueue(){
    if(mechanicalRecoveryInFlight||cloudPushing||!navigator.onLine||!sessionToken())return false;
    if(!lastSyncedState){status('CHANGE PRESERVED — MANAGER REVIEW REQUIRED','bad');return false;}
    const author=String(me?.id||''),token=sessionToken(),base=clone(lastSyncedState);
    if(author!==String(deniedSnapshot?.user||''))return false;
    mechanicalRecoveryInFlight=true;
    try{
      const latest=await api({action:'load'});
      if(String(me?.id||'')!==author||sessionToken()!==token)return false;
      if(!latest?.ok||!latest.data||!Number.isSafeInteger(Number(latest.revision))||Number(latest.revision)<cloudRevision)return false;
      // Include every click made while the refresh was in flight.
      const before=clone(state||{}),result=mechanicalConflictRebase(base,latest.data,payloadState());
      if(!result.ok){status('CHANGE PRESERVED — MANAGER REVIEW REQUIRED','bad');return false;}
      const priorPending=localStorage.getItem(PENDING_KEY);
      try{
        localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:author,revision:Number(latest.revision),data:result.data}));
        cloudApplying=true;state=result.data;ensureShape();persistLocal();
      }catch(error){state=before;try{if(priorPending!==null)localStorage.setItem(PENDING_KEY,priorPending)}catch(_){}throw error}
      finally{cloudApplying=false}
      cloudRevision=Number(latest.revision);lastSyncedState=clone(latest.data);cloudDirty=true;
      localStorage.setItem(REV_KEY,String(cloudRevision));localStorage.setItem(DIRTY_KEY,'1');
      deniedSnapshot=null;localStorage.removeItem(DENIED_KEY);
      scheduleDashboardRender(before,state);status('HANDOVER REFRESHED — SAVING PENDING CHANGES','info');return true;
    }catch(error){console.warn('Mechanical refresh failed; pending changes preserved',error);return false}
    finally{mechanicalRecoveryInFlight=false}
  }

  async function readManagerProfit({month,offset=0}={}){
    if(!me||me.role!=='Manager')throw Error('manager_required');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month||'')))throw Error('invalid_filters');
    const r=await api({action:'accountant_report',report:'manager_profit',filters:{month},offset,limit:500});
    if(!r.ok)throw Error(r.code||'REPORT_UNAVAILABLE');
    return r;
  }

  // Explicit review reads never mutate a pending save or rebind its epoch.
  // Keep the result advisory until an actor-owned receipt can prove completion.
  async function inspectPendingIdentityRecovery(){
    const epoch=sessionEpoch,author=String(me?.id||''),role=me?.role,token=sessionToken();
    if(!cloudDirty||!author||!token||!navigator.onLine||cloudPushing||pullInFlight||!lastSyncedState)return {kind:'review'};
    let pending;
    try{pending=JSON.parse(localStorage.getItem(PENDING_KEY)||'null')}catch(_){return {kind:'review'}}
    if(!pending||String(pending.user)!==author||!pending.data)return {kind:'review'};
    const base=clone(lastSyncedState),local=payloadState(),generation=dirtyGeneration,revision=cloudRevision;
    if(!same(local,pending.data))return {kind:'review'};
    const latest=await api({action:'load'});
    if(stale(epoch)||sessionToken()!==token||String(me?.id||'')!==author||me?.role!==role||dirtyGeneration!==generation||cloudRevision!==revision||!cloudDirty||!same(local,payloadState()))return {kind:'review'};
    const identity=globalThis.window?.zukaitJobIdentity;
    if(!latest?.ok||latest.not_modified||latest.user?.id!==me.id||latest.user?.role!==role||!latest.data||latest.job_identity?.protocol!==1||!Number.isSafeInteger(latest.job_identity.epoch)||latest.job_identity.epoch!==identity?.epoch||!Number.isSafeInteger(latest.revision)||latest.revision<revision)return {kind:'review'};
    return classifyPendingIdentityRecovery(base,local,{...latest.data,jobIdentityEpoch:latest.job_identity.epoch});
  }

  async function syncNow(){
    if(cloudDirty&&permissionBlocked(payloadState())){
      if(String(deniedSnapshot.user)!==String(me?.id||'')){alert('Pending changes belong to another account. They are preserved; sign in as their author to review them.');return;}
      if(deniedSnapshot.error==='job_identity_stale'){
        // Review once on explicit Sync; no background load loop or unsafe replay.
        let result={kind:'review'};
        try{if(typeof inspectPendingIdentityRecovery==='function')result=await inspectPendingIdentityRecovery()}catch(_){}
        status(result.kind==='already_present'?'MATCHING SERVER RECORDS FOUND — REVIEW REQUIRED':'JOB CARD CHANGED — PENDING CHANGE PRESERVED','warn');
        return false;
      }
      if(isMechanicalConflict(deniedSnapshot.error)){
        if(!await recoverMechanicalQueue())return;
      }else{
        if(!confirm('The server rejected a pending change. Your local data is preserved. Retry this change once after its permission or attribution issue has been corrected?'))return;
        // Only this explicit user action may retry the identical rejected queue.
        deniedSnapshot=null;localStorage.removeItem(DENIED_KEY);
      }
    }
    if(!navigator.onLine){status('OFFLINE — CHANGE QUEUED','warn');return false}
    if(cloudDirty)await push(0);
    if(cloudDirty)return false;
    const refreshed=await pull(true);
    if(liveRole())await pullLiveStatus();
    return refreshed===true&&!cloudDirty;
  }

  async function backupNow(){
    if(!me||me.role!=='Manager')return {ok:false,code:'forbidden'};
    if(cloudDirty)await push(false);
    return await api({action:'backup'});
  }
  async function backupList(){
    if(!me||me.role!=='Manager')return {ok:false,code:'forbidden'};
    return await api({action:'backup_list'});
  }

  window.cloudSyncNow=syncNow;
  window.cloudBackupNow=backupNow;
  window.cloudBackupList=backupList;

  window.resetData=function(){
    alert('Reset Test Data is disabled in the production pilot to protect shared workshop data.');
  };

  function removeSetupButton(){
    const b=document.getElementById('cloudSetupBtn');
    if(b&&b.parentNode)b.parentNode.remove();
  }

  function beginPolling(generation){
    if(generation!==pollGeneration)return;
    pollActive=true;
    let quietTicks=0;
    // Jitter prevents devices that resume together from polling in lockstep.
    // The write queue and explicit employee actions remain independent.
    const pollMs=()=>document.visibilityState==='hidden'?120000:
      quietTicks<3?30000+Math.floor(Math.random()*5000):45000+Math.floor(Math.random()*5000);
    const liveMs=()=>document.visibilityState==='hidden'?60000:15000+Math.floor(Math.random()*3000);
    const delay=(base,action)=>{
      const remaining=api.retryAfter?.(action)||0;
      return Math.min(2147483647,Math.max(base,remaining>0?remaining+Math.floor(Math.random()*1000):0));
    };
    const schedulePoll=()=>{
      if(!pollActive||generation!==pollGeneration)return;
      clearTimeout(pollTimer);
      pollTimer=setTimeout(async()=>{
        if(generation!==pollGeneration)return;
        if(document.visibilityState!=='hidden'&&sessionToken()&&navigator.onLine){
          try{
            const changed=await probeRevision();
            quietTicks=changed?0:Math.min(3,quietTicks+1);
          }finally{schedulePoll();}
        }else schedulePoll();
      },delay(pollMs(),'revision'));
    };
    const scheduleLive=(nextDelay)=>{
      if(!pollActive||generation!==pollGeneration)return;
      clearTimeout(livePollTimer);
      livePollTimer=setTimeout(async()=>{
        if(generation!==pollGeneration)return;
        let nextDelay;
        try{
          if(document.visibilityState!=='hidden'&&sessionToken()&&navigator.onLine&&liveRole()&&!revisionProbeInFlight&&!(api.retryAfter?.('live_status')>0)){
            if(liveStatusLastFetchedAt>0&&Date.now()-liveStatusLastFetchedAt<7000)nextDelay=Math.max(1000,7000-(Date.now()-liveStatusLastFetchedAt));
            else await pullLiveStatus(true);
          }
        }finally{scheduleLive(nextDelay);}
      },delay(nextDelay??liveMs(),'live_status'));
    };
    schedulePoll();scheduleLive();
  }

  async function init(force){
    const epoch=sessionEpoch;
    const generation=++pollGeneration;pollActive=false;
    removeSetupButton();
    clearTimeout(pollTimer);
    clearTimeout(livePollTimer);
    if(!sessionToken()){
      status('LOGIN REQUIRED','local');
      setServerConnection(navigator.onLine?'connecting':'offline',navigator.onLine?'Login required before server connection can be confirmed.':'No internet connection.');
      initialDone=false;
      return false;
    }
    try{
      setServerConnection(navigator.onLine?'connecting':'offline',navigator.onLine?'Connecting to workshop server…':'Server connection unavailable. Check Wi-Fi/internet.');
      if(cloudDirty&&navigator.onLine)await push(0);
      if(!cloudDirty)await pull(!!force);
      if(liveRole())await pullLiveStatus();
    }catch(e){
      if(stale(epoch))return false;
      console.error('Cloud initialization failed',e);
      status(navigator.onLine?'SYNC ERROR':'OFFLINE — LOCAL CACHE',navigator.onLine?'bad':'warn');
      setServerConnection(navigator.onLine?'busy':'offline',navigator.onLine?'Workshop sync is delayed. Retrying automatically; keep this page open.':'No internet connection. Check Wi-Fi/internet.');
      initialDone=false;
      // A transient startup failure must not leave automatic recovery stopped.
      if(sessionToken()&&navigator.onLine&&!['invalid_session','SESSION_IDENTITY_MISMATCH','STALE_SESSION'].includes(String(e?.code||e?.message)))beginPolling(generation);
      return false;
    }
    if(stale(epoch))return false;
    // Start the recovery loop even if a queued save or first read is still pending.
    beginPolling(generation);
    return !!(navigator.onLine&&lastSyncedState);
  }

  function stop(){
    sessionEpoch++;supervisorRowAllocation=false;pendingAllocations.clear();managerEditInFlight=false;for(const c of requestControllers)c.abort();requestControllers.clear();
    pollActive=false;pollGeneration++;
    clearTimeout(pollTimer);pollTimer=null;
    clearTimeout(livePollTimer);livePollTimer=null;
    clearTimeout(pushTimer);pushTimer=null;
    clearTimeout(dashboardRenderTimer);dashboardRenderTimer=null;dashboardRenderPending=false;
  }


  function resetForSession(){
    supervisorRowAllocation=false;pendingAllocations.clear();
    stop();cloudDirty=false;cloudPushing=false;managerEditInFlight=false;cloudApplying=false;pullInFlight=false;liveInFlight=false;revisionProbeInFlight=false;
    cloudRevision=0;paintConfirmedRevision=0;paintConfirmedReceipts.clear();dirtyGeneration=0;initialDone=false;lastSyncedState=null;deniedSnapshot=null;
    lastSuccessfulSyncAt=0;lastRevisionProbeAt=0;lastProbedRevision=-1;lastSyncError='';consecutiveSyncErrors=0;
    liveStatusRows=[];liveStatusRevision=0;liveStatusLastFetchedAt=0;liveStatusServerTime=0;
    readLatestInFlight=null;monthlyReadInFlight=null;confirmedReadState=null;confirmedReadRevision=-1;confirmedReadIdentityEpoch=null;syncRecovery.clear();
    for(const key of [REV_KEY,DIRTY_KEY,PENDING_KEY,DENIED_KEY,KEY])localStorage.removeItem(key);
    state={};users=[];ensureShape();window.zukaitDataIndex?.invalidate?.();publishLiveStatus(false);
  }

  // V100 shared-dashboard consistency: every logged-in device refreshes immediately when the app becomes visible again.
  let visibleRefreshInFlight=false;
  async function refreshVisibleSharedState(){
    if(visibleRefreshInFlight)return;
    if(!sessionToken()||!navigator.onLine||document.visibilityState==='hidden')return;
    const ts=Date.now();if(ts-lastVisibleSyncAt<700)return;lastVisibleSyncAt=ts;
    visibleRefreshInFlight=true;
    try{
      if(cloudDirty&&!cloudPushing)await push(0);
      let refreshed=false;
      if(!cloudDirty&&!cloudPushing&&!pullInFlight){
        if(lastSyncedState)refreshed=await probeRevision();
        else await pull(true);
      }
      if(liveRole()&&!refreshed)await pullLiveStatus();
    }catch(e){console.warn('Visible shared-state refresh failed',e)}finally{visibleRefreshInFlight=false;}
  }
  document.addEventListener('visibilitychange',()=>{
    if(pollActive)beginPolling(++pollGeneration);
    if(document.visibilityState==='visible')refreshVisibleSharedState();
    if(document.visibilityState==='visible')queueDashboardRender();
  });
  window.addEventListener('focus',refreshVisibleSharedState);

  window.addEventListener('zukait-connection-restored',()=>{void refreshVisibleSharedState();});
  window.addEventListener('online',async()=>{if(window.zukaitSessionPrivacy?.interrupted)return;if(document.visibilityState==='hidden'&&!cloudDirty)return;setServerConnection('connecting','Internet restored. Confirming workshop server connection…');status(cloudDirty?'ONLINE — SYNCING QUEUED CHANGES':'ONLINE','info');try{const pending=(()=>{try{return JSON.parse(localStorage.getItem(PENDING_KEY)||'null')}catch(_){return null}})();if(pending&&pending.user&&me?.id&&String(pending.user)!==String(me.id)){localStorage.removeItem(PENDING_KEY);cloudDirty=false;localStorage.removeItem(DIRTY_KEY)}await init(false)}catch(e){lastSyncError=String(e?.code||e?.message||'RECONNECT_FAILED');consecutiveSyncErrors++;console.warn('Reconnect sync failed',e)}});
  window.addEventListener('pagehide',()=>{if(cloudDirty)try{localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:payloadState()}))}catch(_){}});
  window.addEventListener('beforeunload',()=>{if(cloudDirty)try{localStorage.setItem(PENDING_KEY,JSON.stringify({savedAt:Date.now(),user:me?.id||'',revision:cloudRevision,data:payloadState()}))}catch(_){} });
  window.addEventListener('offline',()=>{
    setServerConnection('offline',cloudDirty?'Server connection unavailable. Changes are queued and will sync after reconnection.':'Server connection unavailable. Check Wi-Fi/internet; changes may not sync until connection is restored.');
    status(cloudDirty?'OFFLINE — CHANGE QUEUED':'OFFLINE — LOCAL CACHE','warn');
    publishLiveStatus(false);
  });
  async function stockRequest(command){
    if(!command||typeof command!=='object')throw Error('INVALID_STOCK_COMMAND');
    const mechanicalCatalog=me?.role==='Mechanical Supervisor'&&command.operation==='CATALOG';
    if(!me||!['Manager','Supervisor'].includes(me.role)&&!mechanicalCatalog)throw Error('STOCK_FORBIDDEN');
    return await api({...command,action:'consumables_stock'});
  }
  async function invoicePriceApply(data){
    if(me?.role!=='Manager')throw Error('MANAGER_ONLY');
    if(!initialDone||cloudDirty||cloudPushing||managerEditInFlight)throw Error('SYNC_PENDING');
    const result=await api({action:'consumables_invoice_price_apply',data});
    if(result?.ok){
      // Never call legacy save() for an already committed server transaction.
      try{await pull(true);}catch(e){console.warn('Price application saved; refresh pending',e);}
    }
    return result;
  }
  async function invoicePriceReconcile(operation,data){
    if(me?.role!=='Manager')throw Error('MANAGER_ONLY');
    if(!['PREVIEW','APPLY'].includes(operation))throw Error('INVALID_RECONCILIATION_OPERATION');
    if(!initialDone||cloudDirty||cloudPushing||managerEditInFlight)throw Error('SYNC_PENDING');
    const result=await api({action:'consumables_invoice_price_reconcile',operation,data});
    if(result?.ok&&operation==='APPLY'){
      try{await pull(true);}catch(e){console.warn('Invoice reconciliation saved; refresh pending',e);}
    }
    return result;
  }

  // Vehicle Index uses the existing authenticated, session-epoch guarded API.
  // The bundled catalogue must initialize before these routes are used.
  async function vehicleIndexRequest(command){
    if(window.ZUKAIT_VEHICLE_INDEX_READY!==true||!me?.id||window.zukaitSessionPrivacy?.locked)throw Error('VEHICLE_INDEX_UNAVAILABLE');
    if(!command||!['vehicle_index_read','vehicle_index_approval','vehicle_index_intake_queue'].includes(command.action))throw Error('INVALID_VEHICLE_INDEX_ACTION');
    if(command.action==='vehicle_index_read'){if(!['Manager','Supervisor'].includes(me.role))throw Error('VEHICLE_INDEX_FORBIDDEN');}
    else if(me.role!=='Manager')throw Error('MANAGER_ONLY');
    return api(command);
  }
  async function paintPoCommand(command){
    if(!me||!['Manager','Supervisor'].includes(me.role))throw Error('paint_po_forbidden');
    const identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const epoch=sessionEpoch;
    // Let the identity protocol bind the request ID to its original epoch.
    const result=await api({action:'paint_po_command',command});
    if(!result?.ok||!result.receipt?.after)throw Error(result?.code||'paint_po_commit_unconfirmed');
    const revision=Number(result.server_revision);
    if(!Number.isSafeInteger(revision)||revision<0)throw Error('paint_po_commit_unconfirmed');
    if(stale(epoch))throw Error('STALE_SESSION');
    paintConfirmedRevision=Math.max(paintConfirmedRevision,revision);
    paintConfirmedReceipts.set(result.receipt.id,{receipt:clone(result.receipt),revision});
    return result;
  }
  async function readMaterialRevision(){
    const epoch=sessionEpoch;
    const identity=window.zukaitJobIdentity;
    const result=await api({action:'revision'});
    if(stale(epoch))throw Error('STALE_SESSION');
    if(!result?.ok||!Number.isSafeInteger(Number(result.revision))||result.revision==null||Number(result.revision)<0)
      throw Error(result?.code||'REVISION_CHECK_FAILED');
    if(identity?.required&&(identity.stale||result.job_identity?.epoch!==identity.epoch||state?.jobIdentityEpoch!==identity.epoch))
      throw Error('job_identity_stale');
    return Number(result.revision);
  }
  async function refreshConfirmedPaintingIssue(result,epoch){
    const receipt=result.receipt, revision=Number(result.server_revision);
    let published, publishedRevision=revision;
    try{
      const latest=await readLatest();
      if(latest.revision>=revision){
        published=latest.data?.consumables;
        publishedRevision=latest.revision;
      }
    }catch(e){console.warn('Painting assignment saved; refresh pending',e);}
    if(stale(epoch))throw Error('STALE_SESSION');
    const section=window.ZukaitConsumables.ensureState(state);
    if(publishedRevision<cloudRevision)return;
    const row=published?.issues?.find(i=>i.id===receipt.id)||receipt;
    const index=section.issues.findIndex(i=>i.id===row.id);
    if(index<0)section.issues.push(clone(row));
    else section.issues[index]=clone(row);
    for(const entry of published?.audit||[]){
      if(entry.entityId===row.id&&!section.audit.some(item=>item.id===entry.id))section.audit.push(clone(entry));
    }
  }
  async function consumablesIssueCommand(command){
    if(!me||!['Manager','Supervisor'].includes(me.role))throw Error('CONSUMABLES_FORBIDDEN');
    const epoch=sessionEpoch,identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const result=await api({action:'consumables_issue_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
    if(stale(epoch))throw Error('STALE_SESSION');
    if(!result?.ok||result.receipt?.clientRequestId!==command.clientRequestId||!Number.isSafeInteger(Number(result.server_revision)))throw Error(result?.code||'ISSUE_COMMIT_UNCONFIRMED');
    // A validated commit receipt is authoritative; do not wait for a wide read.
    void refreshConfirmedPaintingIssue(result,epoch).catch(e=>console.warn('Painting assignment confirmed; dashboard refresh pending',e));
    return result;
  }
  async function consumablesIssueMutationCommand(command){
    if(!me||!['Manager','Supervisor'].includes(me.role))throw Error('CONSUMABLES_FORBIDDEN');
    const epoch=sessionEpoch,actor=me.id,identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const result=await api({action:'consumables_issue_mutation_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
    if(stale(epoch)||me?.id!==actor)throw Error('STALE_SESSION');
    if(!result?.ok||result.receipt?.id!==command.issueId||!Number.isSafeInteger(Number(result.server_revision))||(command.operation==='CANCEL'&&result.receipt.voided!==true))throw Error(result?.code||'ISSUE_COMMIT_UNCONFIRMED');
    await refreshConfirmedPaintingIssue(result,epoch);
    return result;
  }
  async function materialMasterCommand(command){
    if(!me||me.role!=='Manager')throw Error('MANAGER_ONLY');
    const epoch=sessionEpoch,actor=me.id,identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const result=await api({action:'material_master_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
    if(stale(epoch)||me?.id!==actor)throw Error('STALE_SESSION');
    if(!result?.ok||!result.receipt?.id||result.server_revision==null||!Number.isSafeInteger(Number(result.server_revision))||
       (command.operation==='CREATE'&&(result.receipt.name!==command.name.trim()||result.receipt.unit!==command.unit||result.receipt.department!==command.department))||
       (command.operation==='CATEGORY'&&result.receipt.id!==command.materialId)||(['CREATE','CATEGORY'].includes(command.operation)&&result.receipt.category!==command.category)||
       (command.operation==='BRAND'&&result.receipt.name!==command.name.trim())||
       (command.operation==='PRICE_CREATE'&&(result.receipt.materialId!==command.materialId||result.receipt.brandId!==command.brandId||Number(result.receipt.effectiveFrom)!==command.effectiveFrom))||
       (command.operation==='PRICE_CORRECT'&&result.receipt.id!==command.priceId)||
       (['PRICE_CREATE','PRICE_CORRECT'].includes(command.operation)&&(Math.round(Number(result.receipt.pricePerUnit)*1000)!==Math.round(command.pricePerUnit*1000)||!Array.isArray(result.changedActuals)||!Array.isArray(result.audit))))throw Error(result?.code||'MATERIAL_COMMIT_UNCONFIRMED');
    return result;
  }
  async function paintingActualMutationCommand(command){
    if(!me||me.role!=='Manager')throw Error('MANAGER_ONLY');
    const epoch=sessionEpoch,actor=me.id,identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const result=await api({action:'painting_actual_mutation_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
    if(stale(epoch)||me?.id!==actor)throw Error('STALE_SESSION');
    if(!result?.ok||result.receipt?.id!==command.actualId||!Number.isSafeInteger(Number(result.server_revision))||result.server_revision==null||
       (command.operation==='CORRECT'&&(!result.receipt.locked||result.receipt.voided))||
       (command.operation!=='CORRECT'&&result.receipt.voided!==true)||
       (command.operation==='REOPEN'&&result.receipt.managerReopen!==true))throw Error(result?.code||'ACTUAL_COMMIT_UNCONFIRMED');
    return result;
  }
  async function paintingActualCommand(command){
    if(!me||!['Manager','Supervisor'].includes(me.role))throw Error('CONSUMABLES_FORBIDDEN');
    const epoch=sessionEpoch,actor=me.id,identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    const result=await api({action:'painting_actual_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
    if(stale(epoch)||me?.id!==actor)throw Error('STALE_SESSION');
    if(result?.ok&&(result.receipt?.clientRequestId!==command.clientRequestId||result.receipt.createdBy!==actor||
      !result.receipt.locked||result.receipt.nilActual!==command.nil||!Number.isSafeInteger(Number(result.server_revision))))
      throw Error('ACTUAL_COMMIT_UNCONFIRMED');
    return result;
  }
  let pendingMaterialsReadFlight=null;
  async function readPendingMaterials(){
    if(!navigator.onLine)throw Error('OFFLINE');
    if(!['Manager','Supervisor'].includes(me?.role))throw Error('material_nil_forbidden');
    const epoch=sessionEpoch,actor=me.id;
    if(pendingMaterialsReadFlight?.epoch===epoch&&pendingMaterialsReadFlight.actor===actor)return pendingMaterialsReadFlight.promise;
    const promise=(async()=>{
      const r=await api({action:'pending_materials_read'});
      if(stale(epoch)||me?.id!==actor)throw Error('STALE_SESSION');
      if(!r.ok&&r.code==='unknown_action')return readLatest();
      if(!r.ok||!Array.isArray(r.data?.jobs)||r.revision==null||!Number.isSafeInteger(Number(r.revision))||Number(r.revision)<cloudRevision)throw Error(r.code||'PENDING_MATERIALS_READ_UNCONFIRMED');
      return {revision:Number(r.revision),data:clone(r.data)};
    })();
    pendingMaterialsReadFlight={epoch,actor,promise};
    try{return await promise}finally{if(pendingMaterialsReadFlight?.promise===promise)pendingMaterialsReadFlight=null}
  }
  async function materialNilCommand(command){
    const identity=window.zukaitJobIdentity;
    if(identity?.required&&(identity.stale||state?.jobIdentityEpoch!==identity.epoch))throw Error('job_identity_stale');
    return api({action:'material_nil_command',command,...(identity?.required?{jobIdentityEpoch:identity.epoch}:{})});
  }
  // Keep paged history out of the cached workshop state and save payload.
  async function readJobEditAuditPage({jobCard=null, cursor=null, limit=50}={}){
    return api({
      action:'job_edit_audit_page',job_card:jobCard,limit,
      before_position:cursor?.position??null,expected_revision:cursor?.revision??null
    });
  }

  window.zukaitCloud={
    readJobEditAuditPage,
    get supervisorRowAllocation(){return supervisorRowAllocation},allocateExistingJob,
    paintPoCommand,readMaterialRevision,consumablesIssueCommand,consumablesIssueMutationCommand,materialMasterCommand,paintingActualMutationCommand,paintingActualCommand,materialNilCommand,readPendingMaterials,resetForSession,init,pull,push,vehicleIndexRequest,stockRequest,invoicePriceApply,invoicePriceReconcile,managerJobEdit,probeRevision,pullLiveStatus,stop,syncNow,readLatest,readMonthlyFollowup,readManagerProfit,readMechanicalQcOverview,openMechanicalWorkspace,openMechanicalDelivery,addSublet,editSublet,backupNow,backupList,timeManagement,employeeTimeAction,inspectObsoleteEmployeeStart,v2CommitEvent,allocateSparePartList:v2AllocateSparePartList,allocateEstimateNo:v2AllocateEstimateNo,v2PilotStatus,v2PilotClaim,
    configured:()=>true,
    get confirmedState(){return confirmedReadRevision>=cloudRevision?confirmedReadState:null},
    get revision(){return cloudRevision},
    get dirty(){return cloudDirty},
    get ready(){return initialDone},
    get liveRevision(){return liveStatusRevision},
    get liveFresh(){return liveStatusLastFetchedAt>0&&Date.now()-liveStatusLastFetchedAt<7000&&navigator.onLine},
    get lastSuccessfulSyncAt(){return lastSuccessfulSyncAt},
    get lastRevisionProbeAt(){return lastRevisionProbeAt},
    get lastSyncAgeMs(){return lastSuccessfulSyncAt?Math.max(0,Date.now()-lastSuccessfulSyncAt):null},
    get syncHealth(){return {online:navigator.onLine,revision:cloudRevision,dirty:cloudDirty,pushing:cloudPushing,correcting:managerEditInFlight,pulling:pullInFlight,ready:initialDone,lastSuccessfulSyncAt,lastSyncAgeMs:lastSuccessfulSyncAt?Math.max(0,Date.now()-lastSuccessfulSyncAt):null,lastError:lastSyncError,consecutiveErrors:consecutiveSyncErrors,pendingConflict:!!localStorage.getItem(PENDING_KEY),liveFresh:liveStatusLastFetchedAt>0&&Date.now()-liveStatusLastFetchedAt<7000&&navigator.onLine,liveAgeMs:liveStatusLastFetchedAt?Math.max(0,Date.now()-liveStatusLastFetchedAt):null}},
    get pendingConflict(){try{return JSON.parse(localStorage.getItem(PENDING_KEY)||'null')}catch(_){return null}}
  };
  // Existing role menus are assigned by scripts loaded after cloud_sync.js.
  // Keep optional UI startup with host wiring, outside reusable read helpers.
  if(window.ZUKAIT_MECHANICAL_ENABLED===true){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>installMechanicalMenu().catch(e=>console.warn('Mechanical menu unavailable',e)),{once:true});
    else installMechanicalMenu().catch(e=>console.warn('Mechanical menu unavailable',e));
  }
})();

