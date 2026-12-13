(function(){'use strict';
  const ACTIVE=new Set(['Working','Overtime','ID001']);
  // The visible live-status heartbeat is 15 seconds. Allow a missed poll before
  // declaring the snapshot stale; otherwise Manager counts blink every cycle.
  const LIVE_STATUS_MAX_AGE_MS=35000;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function live(){
    const x=window.zukaitServerLive;
    if(!x||!x.fresh||!Array.isArray(x.rows)||!x.fetchedAt)return null;
    if(!navigator.onLine||Date.now()-Number(x.fetchedAt)>LIVE_STATUS_MAX_AGE_MS)return null;
    return x;
  }
  function rows(){return live()?.rows||null}
  function consistencyIssues(snapshot=live()){
    if(!snapshot||!Array.isArray(snapshot.rows))return [];
    const issues=[],empSeen=new Map(),sessionSeen=new Map(),serverNow=Number(snapshot.serverTime||0)||Date.now(),futureLimit=serverNow+5*60*1000;
    for(const r of snapshot.rows){
      const emp=String(r?.employee_id||''),status=String(r?.status||''),job=String(r?.job_no||''),sid=String(r?.session_id||''),start=Number(r?.session_start||0);
      if(emp){
        const prior=empSeen.get(emp);
        if(prior)issues.push({code:'DUPLICATE_EMPLOYEE_LIVE_ROW',employeeId:emp,statuses:[prior.status,status],sessions:[prior.sessionId||null,sid||null]});
        else empSeen.set(emp,{status,sessionId:sid});
      }
      if(sid){
        const owner=sessionSeen.get(sid);
        if(owner&&owner!==emp)issues.push({code:'DUPLICATE_ACTIVE_SESSION_ID',sessionId:sid,employees:[owner,emp]});
        else sessionSeen.set(sid,emp);
      }
      if(ACTIVE.has(status)&&!sid)issues.push({code:'ACTIVE_WITHOUT_SESSION',employeeId:emp,status,job:job||null});
      if(status==='ID001'&&job!=='ID001')issues.push({code:'ID001_JOB_MISMATCH',employeeId:emp,job:job||null});
      if(status!=='ID001'&&job==='ID001'&&ACTIVE.has(status))issues.push({code:'NORMAL_STATUS_ON_ID001',employeeId:emp,status});
      if(start&&start>futureLimit)issues.push({code:'SESSION_START_IN_FUTURE',employeeId:emp,sessionId:sid||null,start,serverTime:serverNow});
    }
    return issues;
  }
  function serverRequired(){
    return !!window.me && navigator.onLine && (window.me.role==='Supervisor'||window.me.role==='Manager');
  }
  function unavailableStatus(emp){
    return {emp,status:'Unavailable',session:null,assignment:null,job:null,server:true,unavailable:true};
  }
  function statusObject(r){
    const paused=r.status==='Paused';
    const hasSession=!!r.session_id;
    return {
      emp:r.employee_id,
      status:r.status,
      job:r.job_no||null,
      session:hasSession?{
        id:r.session_id,emp:r.employee_id,job:r.job_no,
        assignmentId:r.assignment_id||null,start:Number(r.session_start||0),
        end:paused?Date.now():null,paused,overtime:!!r.overtime
      }:null,
      assignment:r.assignment_id?{
        id:r.assignment_id,emp:r.employee_id,job:r.job_no,
        suggested:Number(r.suggested_minutes||0),completed:false,cancelled:false
      }:null,
      server:true
    };
  }
  function activeWorkerRow(r){
    return {
      u:{id:r.employee_id,name:r.employee_name,role:'Employee',department:r.department||''},
      s:{id:r.session_id,emp:r.employee_id,job:r.job_no,assignmentId:r.assignment_id,start:Number(r.session_start||0),end:null,paused:false,overtime:!!r.overtime},
      a:r.assignment_id?{id:r.assignment_id,emp:r.employee_id,job:r.job_no,suggested:Number(r.suggested_minutes||0),completed:false,cancelled:false}:null,
      j:{no:r.job_no,vehicle:r.vehicle||'',reg:r.registration||''},
      server:true
    };
  }

  const oldCurrentStaffStatus=window.currentStaffStatus;
  const oldCurrentStaffStatuses=window.currentStaffStatuses;
  const oldCurrentActiveWorkers=window.currentActiveWorkers;
  const oldV79Rows=window.v79CurrentWorkerRows;
  const oldUniqueRows=window.v756UniqueActiveWorkerRows;
  const oldTechState=window.v84TechState;
  const oldOpenActive=window.openActiveWorkers;
  const oldControl=window.v65OpenControl;
  const oldOpenGlance=window.openGlanceList;
  const oldOvertime=window.v74OT;
  const oldAvailable=window.v92OpenAvailableWorkers;

  window.currentStaffStatus=function(emp){
    const rr=rows();
    if(rr){
      const r=rr.find(x=>String(x.employee_id)===String(emp));
      return r?statusObject(r):{emp,status:'Available',session:null,assignment:null,job:null,server:true};
    }
    if(serverRequired())return unavailableStatus(emp);
    return typeof oldCurrentStaffStatus==='function'?oldCurrentStaffStatus.apply(this,arguments):null;
  };
  window.currentStaffStatuses=function(){
    const rr=rows();
    if(rr)return rr.map(statusObject);
    if(serverRequired())return [];
    return typeof oldCurrentStaffStatuses==='function'?oldCurrentStaffStatuses.apply(this,arguments):[];
  };
  const priorActiveSession=window.activeSession;
  function localEmployeeSession(emp){
    // Return the actual state object: Pause/Finish must close persisted history.
    const sessions=typeof state==='object'&&state?state.sessions:window.state?.sessions;
    if(!Array.isArray(sessions))return typeof priorActiveSession==='function'?priorActiveSession(emp):null;
    return sessions.filter(s=>s&&String(s.emp)===String(emp))
      .sort((a,b)=>Number(b.start||0)-Number(a.start||0))[0]||null;
  }
  function employeeDisplaySession(emp){
    const local=localEmployeeSession(emp),cloud=window.zukaitCloud,x=live();
    // With server-confirmed controls, an unsaved legacy Stop is not a stop.
    // Keep the server session visible so the employee can actually stop it.
    if(window.zukaitEmployeeTimeAuthority&&typeof cloud?.employeeTimeAction==='function'&&x&&Number(x.revision)>=Number(cloud?.revision||0)){
      const r=x.rows.find(r=>String(r.employee_id)===String(emp));
      if(r&&ACTIVE.has(r.status)&&r.session_id){
        const persisted=((typeof state==='object'&&state?state.sessions:window.state?.sessions)||[]).find(s=>s&&String(s.emp)===String(emp)&&String(s.id)===String(r.session_id));
        return persisted&&!persisted.end?persisted:{...statusObject(r).session,server:true};
      }
      if(r)return null;
    }
    const localChangedAt=local?Math.max(Number(local.end||0),Number(local.start||0),Number(local.correctedAt||0),Number(local.finishDeviceTime||0),Number(local.pauseDeviceTime||0)):0;
    // START / PAUSE / FINISH must render immediately. If the local session changed
    // after the currently visible server snapshot was fetched, that local action is
    // newer authority until the next live-status revision arrives.
    if(local&&localChangedAt>Number(x?.fetchedAt||0))return local.end?null:local;
    // A Start/Pause/Finish may be queued or already acknowledged while the
    // independent live-status poll still describes the previous revision.
    if(!x||cloud?.dirty||Number(x.revision)<Number(cloud?.revision||0))return local&&!local.end?local:null;
    const r=x.rows.find(x=>String(x.employee_id)===String(emp));
    // A partial response is not evidence that this employee stopped working.
    if(!r)return local&&!local.end?local:null;
    if(!ACTIVE.has(r.status)||!r.session_id)return null;
    const persisted=((typeof state==='object'&&state?state.sessions:window.state?.sessions)||[]).find(s=>s&&String(s.emp)===String(emp)&&String(s.id)===String(r.session_id));
    if(persisted&&!persisted.end)return persisted;
    return {...statusObject(r).session,server:true};
  }
  window.zukaitEmployeeDisplaySession=employeeDisplaySession;
  window.activeSession=function(emp){
    if(window.me?.role==='Employee'&&String(window.me.id)===String(emp))return employeeDisplaySession(emp);
    return typeof priorActiveSession==='function'?priorActiveSession.apply(this,arguments):null;
  };
  // Never close a detached live-status object: refresh state first and leave
  // the controls visible if the network has not recovered the session yet.
  for(const name of ['v74Pause','v74Finish']){
    const action=window[name];
    if(typeof action!=='function')continue;
    window[name]=function(){
      const s=window.me?.role==='Employee'?employeeDisplaySession(window.me.id):null;
      if(s?.server&&!(window.zukaitEmployeeTimeAuthority&&typeof window.zukaitCloud?.employeeTimeAction==='function')){
        window.zukaitCloud?.syncNow?.();
        const message='Running work is syncing. Please retry Pause or Finish after the refresh.';
        return typeof window.v74Msg==='function'?window.v74Msg(message,'Running Work'):alert(message);
      }
      return action.apply(this,arguments);
    };
  }
  function employeeSessionKey(){
    const s=window.me?.role==='Employee'?employeeDisplaySession(window.me.id):null;
    return JSON.stringify([window.me?.id,s?.id,s?.job,s?.assignmentId,s?.start,!!s?.server]);
  }
  let employeeRenderedKey=null;
  const priorEmployeeRender=window.renderEmployee;
  if(typeof priorEmployeeRender==='function')window.renderEmployee=function(){
    const out=priorEmployeeRender.apply(this,arguments);
    employeeRenderedKey=employeeSessionKey();
    return out;
  };
  function refreshEmployeeSession(){
    if(window.me?.role!=='Employee'||document.hidden)return;
    if(employeeSessionKey()!==employeeRenderedKey&&typeof window.render==='function')window.render();
  }

  function serverActiveRows(){
    const rr=rows();
    return rr?rr.filter(r=>ACTIVE.has(r.status)).map(activeWorkerRow):null;
  }
  window.currentActiveWorkers=function(){
    const rr=serverActiveRows();
    if(rr)return rr;
    if(serverRequired())return [];
    return typeof oldCurrentActiveWorkers==='function'?oldCurrentActiveWorkers.apply(this,arguments):[];
  };
  window.v79CurrentWorkerRows=function(){
    const rr=serverActiveRows();
    if(rr)return rr;
    if(serverRequired())return [];
    return typeof oldV79Rows==='function'?oldV79Rows.apply(this,arguments):[];
  };
  window.v756UniqueActiveWorkerRows=function(){
    const rr=serverActiveRows();
    if(rr)return rr;
    if(serverRequired())return [];
    return typeof oldUniqueRows==='function'?oldUniqueRows.apply(this,arguments):[];
  };
  window.v84TechState=function(u){
    const rr=rows();
    if(rr){
      const r=rr.find(x=>String(x.employee_id)===String(u?.id));
      if(r){const x=statusObject(r);return{session:x.session,status:x.status}}
    }
    if(serverRequired())return{session:null,status:'Syncing'};
    return typeof oldTechState==='function'?oldTechState.apply(this,arguments):{session:null,status:'Available'};
  };

  function minutes(v){
    const n=Math.max(0,Number(v||0));
    try{return typeof fmt==='function'?fmt(n):Math.round(n)+'m'}catch(_){return Math.round(n)+'m'}
  }
  function workerTable(list,title){
    const body=list.length?'<div class="manager-scroll"><table><tr><th>Employee</th><th>Department</th><th>Status</th><th>Job Card</th><th>Vehicle</th><th>Reg.</th><th>Allocated</th></tr>'+
      list.map(r=>{const dep=String(r.department||'').toLowerCase(),dc=dep.includes('paint')?'painter':dep.includes('dent')?'denter':dep.includes('mech')?'mechanic':dep.includes('super')?'supervisor':'',ec='z-emp'+(dc?' z-emp-'+dc:''),sc=typeof window.zukaitStatusColourClass==='function'?window.zukaitStatusColourClass(r.status):'pill';return '<tr><td><b class="'+ec+'">'+esc(r.employee_name||r.employee_id)+'</b></td><td>'+esc(r.department||'')+'</td><td><span class="'+sc+'">'+esc(r.status)+'</span></td><td>'+esc(r.job_no||'—')+'</td><td>'+esc(formatVehicleName(r.vehicle)||'—')+'</td><td>'+esc(r.registration||'—')+'</td><td>'+minutes(r.suggested_minutes)+'</td></tr>'}).join('')+
      '</table></div>':'<div class="notice">No matching workers right now.</div>';
    const close='<button type="button" data-active-workers-close="1" aria-label="Close Active Workers" onclick="closeActiveWorkersPopup()" style="margin-left:auto;min-width:42px;min-height:38px;padding:4px 12px;border-radius:10px;font-size:20px;font-weight:900">×</button>';
    const html='<div class="section-title"><h2>'+esc(title)+'</h2><span class="pill">SERVER LIVE</span>'+close+'</div>'+body;
    let out;
    if(window.me?.role==='Supervisor'&&typeof window.showSupervisorModal==='function')out=window.showSupervisorModal(title,body);
    else if(typeof window.openModal==='function')out=window.openModal(html);
    setTimeout(()=>{
      const candidates=[...document.querySelectorAll('.modal,.modal-content,.popup,.dialog,[role="dialog"]')].filter(x=>x.offsetParent!==null);
      const host=candidates[candidates.length-1];
      if(host&&!host.querySelector('[data-active-workers-close]')){
        const b=document.createElement('button');b.type='button';b.dataset.activeWorkersClose='1';b.setAttribute('aria-label','Close Active Workers');b.textContent='×';
        b.style.cssText='position:absolute;right:12px;top:10px;z-index:10002;min-width:42px;min-height:38px;border-radius:10px;font-size:20px;font-weight:900';
        b.onclick=window.closeActiveWorkersPopup;host.style.position=host.style.position||'relative';host.appendChild(b);
      }
    },0);
    return out;
  }
  function managerWorkingList(list,title){
    const sorted=list.slice().sort((a,b)=>(a.status==='ID001')-(b.status==='ID001'));
    const body=sorted.length?'<div class="wo-status-list">'+sorted.map((r,i)=>{
      const dep=String(r.department||'').toLowerCase(),cls=dep.includes('paint')?'painter':dep.includes('dent')?'denter':dep.includes('mech')?'mechanic':'';
      const jc=r.status==='ID001'?'ID001':(r.job_no||'—');
      return '<div class="wo-status-row wo-status-'+cls+'"><b class="wo-status-no">'+(i+1)+'</b><span class="wo-status-name">'+esc(r.employee_name||r.employee_id)+'</span><small class="wo-status-job">JC '+esc(jc)+'</small></div>';
    }).join('')+'</div>':'<div class="notice">No matching workers right now.</div>';
    if(typeof window.openModal==='function')return window.openModal('<div class="section-title"><h2>'+esc(title)+'</h2><span class="pill">SERVER LIVE</span><button class="secondary" onclick="closeModal()">Close</button></div>'+body);
  }

  window.closeActiveWorkersPopup=function(){
    const b=document.querySelector('[data-active-workers-close]');
    const host=b?.closest('.modal,.modal-content,.popup,.dialog,[role="dialog"]');
    const close=host?.querySelector('[data-close],.close,.modal-close,[aria-label="Close"]');
    if(close&&close!==b){close.click();return}
    if(host){host.remove();return}
    try{if(typeof window.closeModal==='function')return window.closeModal()}catch(_){}
  };

  window.openActiveWorkers=function(){
    const rr=rows();
    if(rr)return workerTable(rr.filter(r=>ACTIVE.has(r.status)),'Active Workers — Server Live');
    if(serverRequired()){
      if(typeof window.v74Msg==='function')return window.v74Msg('Live worker status is syncing with the server. Please retry after the SERVER LIVE indicator returns.','Live Status');
      return alert('Live worker status is syncing with the server.');
    }
    return typeof oldOpenActive==='function'?oldOpenActive.apply(this,arguments):undefined;
  };
  window.v65OpenControl=function(type){
    const rr=rows();
    if(rr&&type==='working'){const list=rr.filter(r=>['Working','Overtime','ID001'].includes(r.status));if(window.me?.role==='Manager')return managerWorkingList(list,'Working Now — Server Live');return workerTable(list,'Working Now — Server Live');}
    if(rr&&type==='waiting')return workerTable(rr.filter(r=>r.status==='ID001'),'Waiting / ID001 — Server Live');
    if(rr&&type==='available')return workerTable(rr.filter(r=>r.status==='Available'||r.status==='ID001'),'Available Workers — Server Live');
    if(rr&&type==='paused')return workerTable(rr.filter(r=>r.status==='Paused'),'Paused — Server Live');
    if(serverRequired()&&type==='working'){
      if(typeof window.v74Msg==='function')return window.v74Msg('Live worker status is syncing with the server. Please retry after the SERVER LIVE indicator returns.','Live Status');
      return alert('Live worker status is syncing with the server.');
    }
    return typeof oldControl==='function'?oldControl.apply(this,arguments):undefined;
  };
  window.openGlanceList=function(type){
    const rr=rows();
    if(rr&&type==='paused')return workerTable(rr.filter(r=>r.status==='Paused'),'Paused Jobs — Server Live');
    if(serverRequired()&&type==='paused')return typeof window.v74Msg==='function'?window.v74Msg('Live worker status is syncing with the server. Please retry after the SERVER LIVE indicator returns.','Live Status'):alert('Live worker status is syncing with the server.');
    return typeof oldOpenGlance==='function'?oldOpenGlance.apply(this,arguments):undefined;
  };
  window.v74OT=function(){
    const rr=rows();
    if(rr)return workerTable(rr.filter(r=>r.status==='Overtime'),'Overtime Now — Server Live');
    if(serverRequired())return typeof window.v74Msg==='function'?window.v74Msg('Live worker status is syncing with the server.','Live Status'):undefined;
    return typeof oldOvertime==='function'?oldOvertime.apply(this,arguments):undefined;
  };
  window.v92OpenAvailableWorkers=function(){
    const rr=rows();
    if(rr)return workerTable(rr.filter(r=>r.status==='Available'),'Available Workers — Server Live');
    if(serverRequired())return typeof window.v74Msg==='function'?window.v74Msg('Live worker status is syncing with the server.','Live Status'):undefined;
    return typeof oldAvailable==='function'?oldAvailable.apply(this,arguments):undefined;
  };

  function setCount(root,label,value){
    if(!root)return;
    const target=label.toLowerCase();
    [...root.querySelectorAll('button,.glance-box,.notice,.v67-control,.v143-resource,.v143-top')].forEach(el=>{
      if(!(el.textContent||'').toLowerCase().includes(target))return;
      const n=el.querySelector('.stat')||el.querySelector('strong')||(el.matches('.v67-control')?el.querySelector('b'):null);
      if(n&&n.textContent!==String(value))n.textContent=String(value);
      if(el.dataset&&el.matches?.('.v143-top')){const countState=Number.isFinite(Number(value))?(Number(value)>0?'active':'empty'):'unknown';if(el.dataset.countState!==countState)el.dataset.countState=countState;}
    });
  }
  function applyDepartmentCounts(root,rr){
    if(!root)return;
    const map=[['Denter','denting'],['Painter','painting'],['Mechanic','mechanical']];
    [...root.querySelectorAll('.v84-dept,.v143-tech button')].forEach(el=>{
      const tx=(el.textContent||'').toLowerCase();
      const pair=map.find(x=>tx.includes(x[1]));
      if(!pair)return;
      const team=rr.filter(r=>r.department===pair[0]);
      const working=team.filter(r=>ACTIVE.has(r.status)).length;
      const id001=el.querySelector('[data-department-id001]');
      const id001Label='ID001 · '+team.filter(r=>r.status==='ID001').length;
      if(id001&&id001.textContent!==id001Label)id001.textContent=id001Label;
      const strong=el.querySelector('strong');
      const html=working+' <em>/ '+team.length+'</em>';
      if(strong&&strong.innerHTML!==html)strong.innerHTML=html;
    });
  }
  function markUnavailable(){
    if(!window.me||!['Supervisor','Manager'].includes(me.role))return;
    const root=me.role==='Supervisor'?document.getElementById('supervisorView'):document.getElementById('managerView');
    if(!root)return;
    const labels=me.role==='Supervisor'
      ?['Active Workers','Working Now','Paused Jobs','Available Workers','Overtime Now']
      :['Working Now','Available Workers','Paused','Free Tech','Active Workers'];
    // Keep the last authoritative figures visible during a brief server failure.
    // The indicator states that they are syncing, and actions still require
    // fresh server data. A first load without any snapshot has no figures yet.
    if(!navigator.onLine||!window.zukaitServerLive?.rows?.length)labels.forEach(label=>setCount(root,label,'—'));
    root.querySelectorAll('.v143-live,.v92-live-dot').forEach(b=>{const text=navigator.onLine?'● SYNCING':'● OFFLINE';if(b.textContent!==text)b.textContent=text});
  }
  function apply(){
    const x=live();
    if(!window.me)return;
    refreshEmployeeSession();
    if(!x){markUnavailable();return;}
    const rr=x.rows;
    const active=rr.filter(r=>ACTIVE.has(r.status)).length;
    const working=rr.filter(r=>r.status==='Working'||r.status==='Overtime').length;
    const managerWorking=rr.filter(r=>['Working','Overtime','ID001'].includes(r.status)).length;
    const waiting=rr.filter(r=>r.status==='ID001').length;
    const paused=rr.filter(r=>r.status==='Paused').length;
    const available=rr.filter(r=>r.status==='Available').length;
    const overtime=rr.filter(r=>r.status==='Overtime').length;

    if(me.role==='Supervisor'){
      const root=document.getElementById('supervisorView');
      setCount(root,'Active Workers',active);
      setCount(root,'Working Now',working);
      setCount(root,'Paused Jobs',paused);
      setCount(root,'Available Workers',available);
      setCount(root,'Overtime Now',overtime);
      applyDepartmentCounts(root,rr);
      root?.querySelectorAll('.v143-live,.v92-live-dot').forEach(b=>{if(b.textContent!=='● SERVER LIVE')b.textContent='● SERVER LIVE'});
    }
    if(me.role==='Manager'){
      const root=document.getElementById('managerView');
      applyDepartmentCounts(root?.querySelector?.('#managerTechnicianBoard'),rr);
      setCount(root,'Working Now',managerWorking);
      setCount(root,'Available Workers',available+waiting);
      setCount(root,'Paused',paused);
      setCount(root,'Free Tech',available+waiting);
      setCount(root,'Active Workers',active);
    }
  }

  const priorRender=window.render;
  window.render=function(){
    const out=typeof priorRender==='function'?priorRender.apply(this,arguments):undefined;
    setTimeout(apply,0);
    return out;
  };
  const priorRenderManager=window.renderManager;
  if(typeof priorRenderManager==='function'){
    window.renderManager=function(){
      const out=priorRenderManager.apply(this,arguments);
      setTimeout(apply,0);
      return out;
    };
  }
  const priorRenderSupervisor=window.renderSupervisor;
  if(typeof priorRenderSupervisor==='function'){
    window.renderSupervisor=function(){
      const out=priorRenderSupervisor.apply(this,arguments);
      setTimeout(apply,0);
      return out;
    };
  }

  window.addEventListener('zukait-live-status',apply);
  window.addEventListener('offline',apply);
  window.addEventListener('online',apply);
  window.addEventListener('focus',apply);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)apply()});
  // Event-driven only. A one-second whole-dashboard DOM pass caused visible\n  // repaint/observer storms in Web and Android. Running clocks have their own\n  // narrow timers; server status is applied when a fresh snapshot arrives.\n  setTimeout(apply,0);
  window.zukaitLiveStatusAuthority={apply,rows:()=>rows(),fresh:()=>!!live(),consistencyIssues:()=>consistencyIssues()};
})();
