(function(){
  const AUTH_URL='https://pjknotnjkufadqavcmii.supabase.co/functions/v1/staff-auth';
  const PUBLISHABLE_KEY='sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A';
  const SESSION_KEY='zukait_secure_session_v42';
  let restoring=false,authGeneration=0,loginBusy=false;
  const privacy=()=>window.zukaitSessionPrivacy;
  function current(ticket){if(ticket!==authGeneration||!navigator.onLine)throw Error('STALE_SESSION');}
  async function verifiedDashboard(userObj,ticket){
    if(!userObj?.id||!['Manager','Supervisor','Mechanical Supervisor','Employee','Purchaser','Receptionist','Accountant'].includes(userObj.role))throw Error('Invalid server identity');
    current(ticket);
    if(['Receptionist','Accountant','Mechanical Supervisor'].includes(userObj.role)){openApp(userObj);return;}
    me=userObj;window.me=userObj;window.currentUser=userObj;
    if(!window.zukaitCloud?.init||!(await window.zukaitCloud.init(true)))throw Error('Connection unavailable. Dashboard could not be verified.');
    current(ticket);
    render();current(ticket);openApp(userObj);privacy()?.unlock();
    if(['Manager','Supervisor'].includes(userObj.role)&&window.zukaitVehicleIndexQaSync){const key=token();void window.zukaitVehicleIndexQaSync.start({read:body=>window.zukaitCloud.vehicleIndexRequest(body),isCurrent:()=>ticket===authGeneration&&window.me?.id===userObj.id&&window.me?.role===userObj.role&&token()===key&&!privacy()?.locked});}
    try{await window.zukaitV2?.pilot?.autoClaim?.();current(ticket);}catch(e){console.warn('V2 pilot session setup failed',e);}
  }
  function resetDashboard(){
    window.zukaitVehicleIndexQaSync?.reset();
    window.zukaitCloud?.resetForSession?.();
    privacy()?.clearCachedStorage();
    if(typeof closeModal==='function')closeModal();
    for(const id of ['employeeView','supervisorView','managerView','modal'])document.getElementById(id)?.replaceChildren?.();
    const purchaserHost=document.getElementById('managerView');
    if(purchaserHost){delete purchaserHost.dataset.zukaitPurchaserActor;delete purchaserHost.dataset.zukaitPurchaserShell;}
  }
  let nativeTokenCache='';

  function secureBridge(){
    const b=window.AndroidBridge;
    return b && typeof b.saveSecureSessionToken==='function' && typeof b.getSecureSessionToken==='function' ? b : null;
  }
  function persistNative(b,t){
    try{if(b.saveSecureSessionToken(t)===false)return false;return String(b.getSecureSessionToken()||'')===t}catch(_){return false}
  }

  function savedSession(){
    try{
      const s=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');
      if(!s)return null;
      const b=secureBridge();
      if(s.token){
        nativeTokenCache=String(s.token);
        if(b && persistNative(b,nativeTokenCache)){
          delete s.token;
          localStorage.setItem(SESSION_KEY,JSON.stringify(s));
        }
      }
      if(b && !nativeTokenCache){try{nativeTokenCache=String(b.getSecureSessionToken()||'')}catch(_){}}
      return Object.assign({},s,{token:nativeTokenCache});
    }catch(_){return null}
  }
  function saveSession(token,user){
    if(!token||!user?.id||!user?.role)throw Error('Invalid server session');
    nativeTokenCache=String(token);
    const b=secureBridge();
    const s={user,savedAt:Date.now()};
    if(b){
      if(!persistNative(b,nativeTokenCache))throw new Error('Secure login storage is unavailable. Please try again.');
    }else{s.token=nativeTokenCache}
    localStorage.setItem(SESSION_KEY,JSON.stringify(s));
  }
  function clearSession(){
    nativeTokenCache='';
    try{window.AndroidBridge.clearSecureSessionToken()}catch(_){}
    localStorage.removeItem(SESSION_KEY);
  }
  function token(){return savedSession()?.token||''}

  async function callAuth(payload){
    if(!navigator.onLine)throw new Error('Phone is offline. Check Wi-Fi or mobile data.');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    let res;
    try{
      res=await fetch(AUTH_URL,{
        method:'POST',
        headers:{'Content-Type':'application/json','apikey':PUBLISHABLE_KEY},
        body:JSON.stringify(payload),
        signal:controller.signal
      });
    }catch(e){
      if(e && e.name==='AbortError')throw new Error('Login server did not respond within 15 seconds. Check internet and try again.');
      throw new Error('Cannot reach the login server. Check Wi-Fi/mobile data and try again.');
    }finally{
      clearTimeout(timer);
    }
    let body={};
    try{body=await res.json()}catch(_){}
    body._status=res.status;
    return body;
  }

  function authMessage(r){
    if(r?.code==='locked')return 'Too many incorrect attempts. This User ID is locked for 10 minutes.';
    if(r?.code==='weak')return 'Password must be at least 8 characters.';
    if(r?.code==='exists')return 'That User ID already exists.';
    if(r?.code==='not_found')return 'User ID not found.';
    if(r?.code==='forbidden')return 'Manager authorization required.';
    if(r?.code==='invalid_session')return 'This saved login is no longer valid. Please login again.';
    if(r?._status>=500)return 'Login server error. Please try again.';
    return 'Invalid User ID or password.';
  }

  function passwordPrompt(title){
    const a=prompt(title+'\nMinimum 8 characters.');
    if(a===null)return null;
    if(a.length<8){alert('Password must be at least 8 characters.');return null;}
    const b=prompt('Confirm new password');
    if(b===null)return null;
    if(a!==b){alert('Passwords do not match.');return null;}
    return a;
  }

  async function forceFirstChange(id,current){
    alert('This is your temporary password. You must create your own password before continuing.');
    const np=passwordPrompt('Create your new password');
    if(np===null)return null;
    const r=await callAuth({action:'change_password',user_id:id,current_password:current,new_password:np});
    if(!r.ok){alert(authMessage(r));return null;}
    alert('Password changed successfully.');
    return r.session_token||null;
  }

  function openApp(userObj){
    if(userObj?.role==='Mechanical Supervisor'){window.location.replace('mechanical_supervisor.html');return;}
    if(userObj?.role==='Receptionist'){window.location.replace('receptionist.html');return;}
    if(userObj?.role==='Accountant'){window.location.replace('accountant.html');return;}
    me=userObj;
    window.me=userObj;window.currentUser=userObj;
    const login=document.getElementById('login');
    const app=document.getElementById('app');
    if(login)login.classList.add('hidden');
    if(app)app.classList.remove('hidden');
  }
  function showLogin(){
    me=null;
    window.me=null;window.currentUser=null;
    const app=document.getElementById('app');
    const login=document.getElementById('login');
    if(app)app.classList.add('hidden');
    if(login)login.classList.remove('hidden');
  }

  window.login=async function(){
    if(loginBusy)return;loginBusy=true;
    const ticket=++authGeneration;
    const id=(document.getElementById('uid')?.value||'').trim().toUpperCase();
    const p=document.getElementById('pw')?.value||'';
    if(!id||!p){loginBusy=false;return alert('Enter User ID and password.');}
    showLogin();resetDashboard();privacy()?.lock('Verifying account and loading workshop data…');

    const btn=document.querySelector('#login button.big-action');
    if(btn){btn.disabled=true;btn.textContent='Checking...';}
    try{
      const r=await callAuth({action:'login',user_id:id,password:p});
      if(!r.ok){privacy()?.unlock();alert(authMessage(r));return;}
      if(r.user?.id!==id)throw Error('Login identity mismatch');
      let sessionToken=r.session_token||'';
      if(r.must_change){
        const replacement=await forceFirstChange(id,p);
        if(!replacement)return;
        sessionToken=replacement;
      }
      current(ticket);
      saveSession(sessionToken,r.user);
      await verifiedDashboard(r.user,ticket);
    }catch(err){
      console.error(err);
      if(ticket===authGeneration){showLogin();if(savedSession()?.token)privacy()?.lock('Connection or session unavailable. Reconnect or sign out.');else privacy()?.unlock();alert(err?.message||'Login failed.');}
    }finally{
      loginBusy=false;
      if(!me&&!savedSession()?.token&&navigator.onLine)privacy()?.unlock();
      if(btn){btn.disabled=false;btn.textContent='Login';}
      const pw=document.getElementById('pw');if(pw)pw.value='';
    }
  };

  window.quickLogin=function(){alert('Quick Login is disabled. Use your individual User ID and password.');};

  window.logout=async function(){
    ++authGeneration;showLogin();
    if(employeeClockTimer)clearInterval(employeeClockTimer);employeeClockTimer=null;
    if(liveSupervisorTimer)clearInterval(liveSupervisorTimer);liveSupervisorTimer=null;
    // Invalidate transports before any cache deletion or asynchronous revocation.
    if(privacy()){const done=privacy().signOut();resetDashboard();return done;}
    window.zukaitCloud?.stop?.();clearSession();resetDashboard();
  };

  window.changeOwnPassword=async function(){
    if(!me)return;
    const current=prompt('Enter your current password');
    if(current===null)return;
    const np=passwordPrompt('Enter your new password');
    if(np===null)return;
    const r=await callAuth({action:'change_password',user_id:me.id,current_password:current,new_password:np});
    if(!r.ok)return alert(authMessage(r));
    saveSession(r.session_token,me);
    alert('Your password has been changed successfully.');
  };

  window.resetPassword=async function(id){
    if(!me||me.role!=='Manager')return alert('Manager access required.');
    const np=passwordPrompt('New temporary password for '+id);
    if(np===null)return;
    const managerPassword=prompt('Enter Manager password to confirm reset');
    if(managerPassword===null)return;
    const r=await callAuth({
      action:'manager_reset',
      manager_id:me.id,
      manager_password:managerPassword,
      target_id:id,
      new_password:np
    });
    if(!r.ok)return alert(authMessage(r));
    alert('Password reset for '+id+'. The user must change this temporary password at next login.');
  };

  window.createUserSecure=async function(){
    if(!me||me.role!=='Manager')return alert('Manager access required.');
    if(!navigator.onLine||window.zukaitServerConnection?.state==='offline')return alert('Server connection required. Check Wi-Fi/internet and wait for Server Connected, then try again.');
    const btn=document.querySelector('[data-create-user-button]');
    const id=(document.getElementById('newUserCode')?.value||'').trim().toUpperCase();
    const name=(document.getElementById('newUserName')?.value||'').trim();
    const role=document.getElementById('newUserRole')?.value||'Employee';
    let department=document.getElementById('newUserDept')?.value||'';
    const password=document.getElementById('newUserPassword')?.value||'';
    if(!id||!name||!password)return alert('Enter all required fields.');
    if(password.length<8)return alert('Initial password must be at least 8 characters.');
    if(user(id).role!=='Unknown')return alert('That User ID already exists.');
    if(role==='Mechanical Supervisor')department='Mechanic';
    if(role==='Purchaser')department='Spare Parts';
    if(role==='Receptionist')department='Reception';
    if(role==='Accountant'){
      if(!window.zukaitAccountantAccounts?.createFromUserForm)return alert('Account creation is still loading. Please try again.');
      if(btn){btn.disabled=true;btn.textContent='CREATING...';}
      try{await window.zukaitAccountantAccounts.createFromUserForm({id,name,password});if(typeof filterUserMgmt==='function')filterUserMgmt();alert('Accountant created. The temporary password must be changed at first login.');}
      catch(e){alert(e.message||'Accountant could not be created.');}
      finally{if(btn&&document.body.contains(btn)){btn.disabled=false;btn.textContent='CREATE USER';}}
      return;
    }
    const managerPassword=prompt('Enter Manager password to create this user');
    if(managerPassword===null)return;
    if(!managerPassword)return alert('Enter Manager password.');
    if(btn){btn.disabled=true;btn.textContent='CREATING...';}
    try{
      const r=await callAuth({
        action:'manager_create', manager_id:me.id, manager_password:managerPassword,
        user_id:id, display_name:name, role, department, password
      });
      if(!r.ok)return alert(authMessage(r));
      if(user(id).role==='Unknown')users.push({id,name,role,department});
      save();
      if(typeof filterUserMgmt==='function')filterUserMgmt();
      alert('User created. The initial password must be changed at first login.');
    }catch(err){
      console.error('Create user failed',err);
      alert(err?.message||'User could not be created. Please check the connection and try again.');
    }finally{
      if(btn&&document.body.contains(btn)){btn.disabled=false;btn.textContent='CREATE USER';}
    }
  };
  window.addUserFromPopup=window.createUserSecure;

    window.confirmDeleteJob=async function(no){
    if(!me||me.role!=='Manager')return alert('Manager access required.');
    const j=job(no);
    if(j?.receptionNo){if(window.zukaitReception?.openCancellation)return window.zukaitReception.openCancellation(j.receptionNo);return alert('Use Reception cancellation review for this linked insurance Job Card.');}
    const pw=document.getElementById('deleteJCPassword')?.value||'';
    const reason=document.getElementById('deleteJCReason')?.value.trim()||'';
    if(!j)return;
    if(!reason)return alert('Delete reason is required.');
    if(!pw)return alert('Enter Manager password.');
    const check=await callAuth({action:'verify_password',user_id:me.id,password:pw});
    if(!check.ok)return alert('Incorrect Manager Password.');

    const snapshot={
      job:structuredClone(j),
      assign:structuredClone(state.assign.filter(a=>a.job===no)),
      sessions:structuredClone(state.sessions.filter(s=>s.job===no)),
      reworks:structuredClone((state.reworks||[]).filter(r=>r.job===no))
    };
    state.jobDeletes=state.jobDeletes||[];
    state.jobDeletes.push({job:no,vehicle:j.vehicle,reg:j.reg,deletedBy:me.id,deletedAt:now(),reason,snapshot});
    state.jobs=state.jobs.filter(x=>x.no!==no);
    state.assign=state.assign.filter(a=>a.job!==no);
    state.sessions=state.sessions.filter(x=>x.job!==no);
    state.reworks=(state.reworks||[]).filter(x=>x.job!==no);
    save();closeModal();render();
  };

  async function restoreSession(){
    if(restoring||loginBusy)return false;
    restoring=true;const ticket=++authGeneration;
    showLogin();resetDashboard();
    try{
      const s=savedSession();
      if(!s?.token||!s?.user){privacy()?.unlock();return false;}
      if(!navigator.onLine){privacy()?.lock();return false;}
      const r=await callAuth({action:'session',session_token:s.token});current(ticket);
      if(!r.ok){if(r.code==='invalid_session'||r._status===401)clearSession();throw Error(authMessage(r));}
      if(r.user?.id!==s.user.id)throw Error('Saved session identity mismatch');
      saveSession(s.token,r.user);
      await verifiedDashboard(r.user,ticket);return true;
    }catch(e){
      if(ticket===authGeneration){showLogin();privacy()?.lock('Connection or session unavailable. Reconnect or sign out.');}
      console.warn('Session verification failed',e);return false;
    }finally{restoring=false}
  }
  try{
    passwords={};
    delete state.passwords;
    localStorage.setItem(KEY,JSON.stringify(state));
  }catch(e){console.warn('Credential cleanup warning',e)}

  function ensureAccountantRoleOption(){
    const select=document.getElementById('newUserRole');
    if(!select || !select.options || Array.from(select.options).some(o=>o.value==='Accountant'))return;
    const option=document.createElement('option');
    option.value='Accountant';
    option.textContent='Accountant';
    select.appendChild(option);
  }

  const observer=new MutationObserver(()=>{    ensureAccountantRoleOption();

    const app=document.getElementById('app');
    if(!app||app.classList.contains('hidden'))return;
    const row=app.querySelector(':scope > .row');
    if(row&&!document.getElementById('changePasswordBtn')){
      const b=document.createElement('button');
      b.id='changePasswordBtn';
      b.className='secondary';
      b.textContent='🔐 Change Password';
      b.onclick=()=>window.changeOwnPassword();
      const logout=[...row.querySelectorAll('button')].find(x=>(x.textContent||'').toLowerCase().includes('logout'));
      row.insertBefore(b,logout||null);
    }
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  ensureAccountantRoleOption();

  // Verified staff status is separate from the historical workshop employee directory.
  // Never infer account activity from state.users (it has no auth status field).
  let rosterCache=null,rosterFor='',rosterAt=0,rosterPending=null;
  const rosterIdentity=()=>String(me?.id||'')+'|'+String(token()||'');
  async function refreshTechnicianRoster(force=false){
    if(!me||!['Manager','Supervisor'].includes(me.role)||!token()||!navigator.onLine)return null;
    const identity=rosterIdentity(),now=Date.now();
    if(!force&&rosterCache&&rosterFor===identity&&now-rosterAt<60000)return rosterCache;
    if(rosterPending)return rosterPending;
    rosterPending=(async()=>{
      try{
        const result=await callAuth({action:'technician_roster',session_token:token()});
        if(!result?.ok||!Array.isArray(result.technicians))throw Error('Staff roster unavailable');
        const ids=new Map();
        for(const item of result.technicians){
          if(item?.id)ids.set(String(item.id),item.active===true);
        }
        if(rosterIdentity()!==identity)return null;
        rosterCache=ids;rosterFor=identity;rosterAt=Date.now();
        try{window.render?.()}catch(_){}
        return rosterCache;
      }catch(_){
        if(rosterIdentity()===identity){rosterCache=null;rosterFor=identity;rosterAt=Date.now();}
        return null;
      }finally{rosterPending=null;}
    })();
    return rosterPending;
  }
  window.zukaitStaffRoster={
    filter(team){
      if(!me||!['Manager','Supervisor'].includes(me.role)||!token())return null;
      const identity=rosterIdentity();
      if(rosterFor!==identity){rosterCache=null;rosterAt=0;rosterFor=identity;}
      if(rosterCache&&Date.now()-rosterAt<60000)
        return (team||[]).filter(u=>rosterCache.has(String(u.id))&&rosterCache.get(String(u.id))===true);
      if(!rosterPending&&Date.now()-rosterAt>10000)void refreshTechnicianRoster();
      return null; // Do not count unverified inactive accounts as active.
    },
    refresh:refreshTechnicianRoster,
    invalidate(){rosterCache=null;rosterAt=0;rosterFor='';}
  };
    window.zukaitAuth={
    getToken:()=>token(),
    getSavedUser:()=>savedSession()?.user||null,
    restoreSession,
    clearSession,
    managerStaff:async(command,request_id)=>{
      if(!me||me.role!=='Manager'||!token())throw Error('A verified Manager login is required.');
      return callAuth({action:'manager_staff',session_token:token(),command,...(request_id?{request_id}:{})});
    }
  };

  window.addEventListener?.('offline',()=>{if(privacy()?.connectionLost?.())return;++authGeneration;showLogin();});
  setTimeout(()=>restoreSession(),50);
})();
