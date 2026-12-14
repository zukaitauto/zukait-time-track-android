(function(){'use strict';
const H='ID001',E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),P=id=>{try{return user(id)}catch(_){return{name:id,department:''}}},J=n=>{try{const raw=job(n);if(!raw)return null;const live=window.zukaitJobCardMaster?.display?.(n,raw);return live?{...raw,...live}:raw}catch(_){return null}},A=a=>{try{return window.zukaitJobCardMaster?.actualMinutes?.(a)??totalForAssignment(a)??0}catch(_){return 0}},F=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){return Math.round(+m||0)+'m'}},AA=n=>(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===n),READY=()=>(state.jobs||[]).filter(x=>x&&x.no!==H&&!x.delivered&&!x.archived&&AA(x.no).length&&AA(x.no).every(a=>a.completed)),AS=s=>{if(!s)return null;const rows=(state.assign||[]).filter(a=>a&&a.job===s.job&&a.emp===s.emp&&!a.cancelled),byId=rows.find(a=>a.id===s.assignmentId);if(byId)return byId;return rows.filter(a=>!a.completed).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0]||rows.sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0]||null};
window.v74Msg=(m,t='Information')=>openModal('<div class="v74-d"><h2>'+E(t)+'</h2><div class="notice">'+E(m)+'</div><div class="v74-actions"><button class="blue" onclick="closeModal()">OK</button></div></div>');
window.pause=function(){if(!me||me.role!=='Employee')return;let s=activeSession(me.id);if(!s)return;if(s.job===H)return v74Msg('ID001 Ideal Time Card uses START / STOP only.','Ideal Time');openModal('<div class="v74-d"><h2>⏸ Pause Work</h2><div class="v74-jc">Job Card <b>'+E(s.job)+'</b> · '+E(P(me.id).name)+'</div><label>Pause reason <span class="muted">(optional)</span><textarea id="v74pr" rows="3" placeholder=""></textarea></label><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="v74-pause" onclick="v74Pause()">⏸ PAUSE</button></div></div>')};
window.v74Pause=function(){let s=activeSession(me.id);if(!s)return closeModal();if(s.job===H){closeModal();return v74Msg('ID001 Ideal Time Card cannot be paused. Use STOP.','Ideal Time')}let r=(document.getElementById('v74pr')?.value||'').trim(),t=now();s.end=t;s.paused=true;s.pauseReason=r;s.pauseDeviceTime=t;let a=AS(s);if(a){a.pauseReason=r;a.pendingOfflinePause=true;a.pendingOfflinePauseAt=t;state.offlineActionLog=Array.isArray(state.offlineActionLog)?state.offlineActionLog:[];state.offlineActionLog.push({id:'pause-'+String(a.id||s.id)+'-'+t,type:'PAUSE',emp:me.id,job:s.job,assignmentId:a.id||'',sessionId:s.id||'',at:t})}if(typeof setLastAction==='function')setLastAction('Paused '+s.job);try{save()}catch(e){console.warn(e)}closeModal();render()};
window.finish=function(){if(!me||me.role!=='Employee')return;let s=activeSession(me.id),a=AS(s);if(!s)return v74Msg('No active work session was found. Sync and try again.','Finish Work');if(!a)return v74Msg('This running work could not be matched to its assignment. Please ask the Supervisor to refresh the Job Card assignment.','Finish Work');let o=s.job===H?0:AA(s.job).filter(x=>x.id!==a.id&&!x.completed).length,n=s.job===H?'Stop the Ideal Time card?':o?o+' other employee assignment(s) remain open. This Job Card is not Ready for Delivery yet.':'This is the last open employee assignment. The Job Card will become Ready for Delivery.';openModal('<div class="v74-d"><h2>'+(s.job===H?'■ Stop':'✓ Finish Work')+'</h2><div class="v74-jc">Job Card <b>'+E(s.job)+'</b> · '+E(P(me.id).name)+'</div><div class="notice">'+E(n)+'</div><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="green" onclick="v74Finish()">✓ '+(s.job===H?'STOP':'FINISH')+'</button></div></div>')};
window.v74Finish=function(){let s=activeSession(me.id),a=AS(s);if(!s||!a){closeModal();return v74Msg(!s?'No active work session was found. Sync and try again.':'This running work could not be matched to its assignment. Please ask the Supervisor to refresh the Job Card assignment.','Finish Work')}let t=now();s.end=t;s.finished=true;s.paused=false;s.finishDeviceTime=t;a.completed=true;a.completedAt=t;a.pendingOfflineFinish=true;a.pendingOfflineFinishAt=t;state.offlineActionLog=Array.isArray(state.offlineActionLog)?state.offlineActionLog:[];state.offlineActionLog.push({id:'finish-'+String(a.id||s.id)+'-'+t,type:'FINISH',emp:me.id,job:s.job,assignmentId:a.id||'',sessionId:s.id||'',at:t});if(s.job!==H){let j=J(s.job);if(j){let done=AA(s.job).length>0&&AA(s.job).every(x=>x.completed);j.status=done?'Completed':'Open';if(done)j.completedAt=Math.max(...AA(s.job).map(x=>+x.completedAt||0),t);else delete j.completedAt}}if(typeof setLastAction==='function')setLastAction((s.job===H?'Stopped ':'Finished ')+s.job);try{save()}catch(e){console.warn(e)}closeModal();render()};
function T(rows){if(!rows.length)return'<div class="notice">No matching work.</div>';return'<div class="v74-scroll"><table><tr><th>Employee</th><th>JC</th><th>Vehicle / Reg.</th><th>Department</th><th>Allocated</th><th>Actual</th><th>Completed</th><th></th></tr>'+rows.map(a=>{let x=J(a.job)||{},u=P(a.emp);return'<tr><td><b>'+E(u.name)+'</b></td><td><b>'+E(a.job)+'</b></td><td>'+E(formatVehicleName(x.vehicle)||'—')+'<br>'+E(x.reg||'—')+'</td><td>'+E(u.department||'—')+'</td><td>'+F(a.suggested)+'</td><td>'+F(A(a))+'</td><td>'+E(a.completedAt?new Date(a.completedAt).toLocaleString():'—')+'</td><td><button class="blue" onclick="zukaitOpenCompletedDetails(\''+E(a.job)+'\')">VIEW</button>'+(x.delivered||x.archived||x.deleted||x.cancelled||a.rework?'':' <button class="purple" onclick="v71ReopenSameAssignment(\''+E(a.id)+'\')">↻ REOPEN WORK</button>')+'</td></tr>'}).join('')+'</table></div>'}
window.openSupervisorFinishedWindow=()=>{let d=new Date();d.setHours(0,0,0,0);showSupervisorModal('✅ Finished Jobs Today — Individual Work',T((state.assign||[]).filter(a=>a&&!a.cancelled&&a.completed&&a.job!==H&&(a.completedAt||0)>=d.getTime()).sort((a,b)=>(b.completedAt||0)-(a.completedAt||0))))};
window.v74ManagerCompletedJobs=function(){let rows=(state.assign||[]).filter(a=>a&&!a.cancelled&&a.completed&&a.job!==H).sort((a,b)=>(b.completedAt||0)-(a.completedAt||0));openModal('<div class="section-title"><h2>✓ Completed Job Cards — Individual Work</h2><button class="secondary" onclick="closeModal()">Close</button></div><p class="muted">Each completed employee assignment is shown separately. A Job Card may appear more than once when multiple employees completed work on it.</p>'+T(rows).replace(/openSupervisorJob/g,'zukaitOpenWorkDetails'))};
window.openManagerJobsPopup=(function(old){return function(type){if(type==='completed')return window.v74ManagerCompletedJobs();return typeof old==='function'?old.apply(this,arguments):undefined}})(window.openManagerJobsPopup);
window.v74Ready=function(mode){let rows=READY(),body=rows.length?'<div class="v74-scroll"><table><tr><th>JC</th><th>Vehicle / Reg.</th><th>Employees</th><th>Status</th><th></th></tr>'+rows.map(x=>'<tr><td><b>'+E(x.no)+'</b></td><td>'+E(formatVehicleName(x.vehicle)||'—')+'<br>'+E(x.reg||'—')+'</td><td>'+[...new Set(AA(x.no).map(a=>P(a.emp).name))].map(E).join(', ')+'</td><td><b>ALL WORK COMPLETE</b></td><td><button class="blue" onclick="'+'zukaitOpenDeliveryDetails'+'(\''+E(x.no)+'\')">VIEW</button></td></tr>').join('')+'</table></div>':'<div class="notice">No Job Cards are Ready for Delivery.</div>';mode==='manager'?openModal('<div class="section-title"><h2>🚗✓ Ready for Delivery</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body):showSupervisorModal('🚗✓ Ready for Delivery',body)};
window.supervisorOverview=function(rows){let open=(rows||[]).filter(a=>a&&!a.cancelled&&!a.completed&&a.job!==H),active=open.filter(a=>{let s=activeSession(a.emp);return s&&s.job===a.job}).length,paused=open.filter(a=>{try{return empStatus(a)==='Paused'}catch(_){return false}}).length,day=(()=>{let d=new Date();d.setHours(0,0,0,0);return d.getTime()})(),fin=(rows||[]).filter(a=>a&&!a.cancelled&&a.completed&&a.job!==H&&(a.completedAt||0)>=day).length,over=open.filter(a=>(+a.suggested||0)>0&&A(a)>+a.suggested).length,ot=(state.sessions||[]).filter(s=>!s.end&&s.job!==H).filter(s=>{try{return sessionOvertimeMinutes(s,Date.now())>0}catch(_){return false}}).length,r=READY().length,C=(i,l,n,c,k)=>'<div class="notice clickable glance-box v83-glass '+k+'" onclick="'+c+'"><span class="v74-icon">'+i+'</span><div><b>'+l+'</b><div class="stat">'+n+'</div></div></div>';return'<div class="card"><h3><span class="live-dot"></span>Today at a Glance</h3><div class="v74-six">'+C('👷','Active Workers',active,'openActiveWorkers()','ga')+C('⏸','Paused Jobs',paused,"openGlanceList('paused')",'gp')+C('✅','Finished Jobs',fin,'openSupervisorFinishedWindow()','gf')+C('🚗✓','Ready for Delivery',r,"v74Ready(\'supervisor\')",'gr')+C('⏱','Overtime Now',ot,'v74OT()','go')+C('⚠','Over Allocated Time',over,"openGlanceList('over')",'gx')+'</div></div>'+v84TechnicianBoard()+'<div id="v84TechDetails"></div>'+v75EffSection()};
const v103SupervisorOverviewAuthority=window.supervisorOverview;
// Permanent Supervisor Technician Board authority: old V56 modal board is retired.
window.openTechnicianBoardV56=function(){if(me?.role==='Supervisor'){const b=document.querySelector('#supervisorView .v84-tech-board');if(b){b.scrollIntoView({behavior:'smooth',block:'center'});return}}};
window.openTechnicianDeptV56=function(dept){return window.v84OpenDept(dept)};
function v84TechState(u){let s=activeSession(u.id),st='Available';if(s){let ot=0;try{ot=sessionOvertimeMinutes(s,Date.now())}catch(_){}let a=AS(s),paused=false;try{paused=(a&&empStatus(a)==='Paused')||!!s.paused}catch(_){paused=!!s.paused}st=ot>0?'Overtime':(paused?'Paused':'Working')}return{session:s,status:st}}
function v84TechnicianBoard(){let ds=[['Denter','DENTING','🛠️','v84-denter'],['Painter','PAINTING','<span class="v112-carpaint" aria-label="Automotive paint"><span class="v112-car">▰</span><span class="v112-gun">⌁</span><i>•••</i></span>','v84-painter'],['Mechanic','MECHANICAL','⚙️','v84-mechanic']];return '<div class="card v84-tech-board v92-tech-board"><div class="v92-tech-title"><div><h3>👷 Technician Board</h3><small>Live workshop status · tap a department</small></div><span class="v92-live-dot">● LIVE</span></div><div class="v84-depts v92-tech-depts">'+ds.map(d=>{let t=window.zukaitStaffRoster?.filter?.((users||[]).filter(u=>u&&u.role==='Employee'&&u.department===d[0]));let working=t?t.filter(u=>{let x=v84TechState(u);return x.status==='Working'||x.status==='Overtime'}).length:null;return '<button class="v84-dept v92-tech-dept '+d[3]+'" onclick="v84OpenDept(\''+d[0]+'\')"><span class="v92-dept-icon">'+d[2]+'</span><b>'+d[1]+'</b><strong>'+(t?working+' <em>/ '+t.length+'</em>':'— <em>/ —</em>')+'</strong><small>'+(t?'WORKING / TOTAL':'VERIFYING STAFF')+'</small><i>Tap to view ›</i></button>'}).join('')+'</div></div>'}
// Shared read-only department and full-screen workload UI.
window.v84OpenDept=function(dept){return window.openTechnicianDepartment(dept)};
window.v84ToggleTech=function(emp){return window.openTechnicianWorkload(emp)};
window.v74OT=function(){let rows=(state.sessions||[]).filter(s=>!s.end&&s.job!==H).map(s=>({s,m:(()=>{try{return sessionOvertimeMinutes(s,Date.now())}catch(_){return 0}})()})).filter(x=>x.m>0);showSupervisorModal('⏱ Overtime Now',rows.length?'<table><tr><th>Employee</th><th>JC</th><th>Overtime</th></tr>'+rows.map(x=>'<tr><td>'+E(P(x.s.emp).name)+'</td><td>'+E(x.s.job)+'</td><td><b>'+F(x.m)+'</b></td></tr>').join('')+'</table>':'<div class="notice">No employee is in overtime now.</div>')};
function v74AttentionRows(){return (state.assign||[]).filter(a=>a&&!a.cancelled&&!a.completed&&a.job!==H).map(a=>{let rs=[],st='';try{st=empStatus(a)}catch(_){}let x=A(a),sg=+a.suggested||0,j=J(a.job)||{},d=Math.floor((Date.now()-((a.assignedAt||j.createdAt)||Date.now()))/86400000);if(sg&&x>sg)rs.push('Over allocated by '+F(x-sg));if(d>=4)rs.push('Open '+d+' days');if(st==='Paused')rs.push('Paused');if(a.rework)rs.push('Repeat Work open');return{a,rs}}).filter(x=>x.rs.length)}
window.v74AttentionRows=v74AttentionRows;
window.v74AttentionCount=()=>v74AttentionRows().length;
window.v66OpenAttention=function(){let rows=v74AttentionRows(),issues=[];try{issues=window.zukaitLiveStatusAuthority?.consistencyIssues?.()||[]}catch(_){}const labels={DUPLICATE_EMPLOYEE_LIVE_ROW:'Duplicate employee live status',DUPLICATE_ACTIVE_SESSION_ID:'Duplicate active session',ACTIVE_WITHOUT_SESSION:'Active status without session',ID001_JOB_MISMATCH:'ID001 / Job Card mismatch',NORMAL_STATUS_ON_ID001:'Normal work status on ID001',SESSION_START_IN_FUTURE:'Future session start time'};let sync='';if(issues.length){const detail=issues.map(x=>{const id=x.employeeId||(x.employees||[]).join(', ')||'Unknown employee',u=P(id),name=u?.name||id,job=x.job?' · JC '+x.job:'',sid=x.sessionId?' · Session '+x.sessionId:'';return '<div style="margin-top:5px"><b>'+E(name)+'</b> — '+E(labels[x.code]||x.code)+E(job)+E(sid)+'</div>'}).join('');sync='<div class="notice" style="border-color:#f59e0b;background:#fff7ed;color:#7c2d12"><b>⚠ Live synchronization check: '+E(issues.length)+'</b>'+detail+'<small style="display:block;margin-top:7px">Read-only warning. No employee time or session has been changed automatically.</small></div>'}let body=rows.length?'<div class="v74-scroll"><table><tr><th>JC</th><th>Employee</th><th>Reason</th><th>Allocated</th><th>Actual</th><th></th></tr>'+rows.map(x=>'<tr><td><b>'+E(x.a.job)+'</b></td><td>'+E(P(x.a.emp).name)+'</td><td>'+x.rs.map(E).join('<br>')+'</td><td>'+F(x.a.suggested)+'</td><td>'+F(A(x.a))+'</td><td><button class="blue" onclick="zukaitOpenAttentionDetails(\''+E(x.a.job)+'\')">VIEW</button></td></tr>').join('')+'</table></div>':'<div class="notice">No work needs attention.</div>';openModal('<div class="section-title"><h2>⚠ Attention</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+sync+body)};
const OC=window.v65OpenControl;window.v65OpenControl=function(t){if(t!=='completed')return typeof OC==='function'?OC(t):undefined;let d=new Date();d.setHours(0,0,0,0);openModal('<div class="section-title"><h2>✅ Completed Today — Individual Work</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+T((state.assign||[]).filter(a=>a&&!a.cancelled&&a.completed&&a.job!==H&&(a.completedAt||0)>=d.getTime())))};
window.editJobManager=function(no){let x=J(no);if(!x||me?.role!=='Manager')return;let aa=AA(no);window.v74ea=aa.map(a=>a.id);openModal('<div class="section-title"><h3>Edit Job Card '+E(no)+'</h3><button class="secondary" onclick="closeModal()">Cancel</button></div><div class="grid"><label>Job Card Number<br><input id="editJCNo" value="'+E(x.no)+'"></label><label>Vehicle / Model<br><input id="editJCVehicle" value="'+E(x.vehicle||'')+'"></label><label>Registration Number<br><input id="editJCReg" value="'+E(x.reg||'')+'"></label><label>Work Assigned Date<br><input id="editJCDate" type="date" value="'+new Date(x.createdAt||Date.now()).toISOString().slice(0,10)+'"></label></div><div class="v74-times"><h4>Suggested Time by Employee</h4>'+aa.map((a,i)=>'<label><b>'+E(P(a.emp).name)+'</b><input id="v74s'+i+'" inputmode="decimal" value="'+Math.floor((+a.suggested||0)/60)+'.'+String(Math.round((+a.suggested||0)%60)).padStart(2,'0')+'"><span class="small muted">Actual '+F(A(a))+'</span></label>').join('')+'</div><div class="notice small">Actual worked time and history will not be changed.</div><button class="blue" onclick="v74SaveEdit(\''+E(no)+'\')">SAVE CHANGES</button>')};
window.v74SaveEdit=function(oldNo){let x=J(oldNo),n=(document.getElementById('editJCNo')?.value||'').trim().toUpperCase(),v=(document.getElementById('editJCVehicle')?.value||'').trim(),r=(document.getElementById('editJCReg')?.value||'').trim().toUpperCase(),ds=document.getElementById('editJCDate')?.value||'';if(!x||!n||!v||!r)return v74Msg('All Job Card fields are required.');if(n!==oldNo&&J(n))return v74Msg('That Job Card Number already exists.');let ch=[],vals=[];for(let i=0;i<(window.v74ea||[]).length;i++){let id=window.v74ea[i],a=(state.assign||[]).find(z=>z.id===id);if(!a)continue;let raw=(document.getElementById('v74s'+i)?.value||'').trim(),z=parseWorkMinutes(raw);if(!raw||!Number.isFinite(z)||z<=0)return v74Msg('Enter a valid Suggested Time for '+P(a.emp).name+'. Use hours.minutes, for example 1.30.','Suggested Time');vals.push({a,z})}vals.forEach(({a,z})=>{if(z!==+a.suggested){ch.push({assignmentId:a.id,emp:a.emp,oldMinutes:+a.suggested,newMinutes:z});a.suggested=z}});let old={no:x.no,vehicle:x.vehicle,reg:x.reg,assignedDate:x.createdAt};(state.assign||[]).filter(a=>a.job===oldNo).forEach(a=>{a.job=n;if(ds&&!a.assignedAt)a.assignedAt=new Date(ds+'T09:00:00').getTime()});(state.sessions||[]).forEach(s=>{if(s.job===oldNo)s.job=n});['reworks','requests','additionalActions','corrections'].forEach(k=>(state[k]||[]).forEach(z=>{if(z&&z.job===oldNo)z.job=n}));x.no=n;x.vehicle=v;x.reg=r;x.createdAt=ds?new Date(ds+'T09:00:00').getTime():(x.createdAt||now());state.jobEdits=state.jobEdits||[];state.jobEdits.push({old,newValue:{no:n,vehicle:v,reg:r,assignedDate:ds},suggestedChanges:ch,by:me.id,at:now()});state.suggestedEdits=state.suggestedEdits||[];ch.forEach(c=>state.suggestedEdits.push({...c,job:n,by:me.id,at:now()}));try{save()}catch(e){console.warn(e)}closeModal();render()};
const OS=window.v68ManagerSearch;window.v68ManagerSearch=function(){if(!(document.getElementById('v68ManagerSearch')?.value||'').trim())return v74Msg('Enter Job Card Number or Registration Number.','Job Card Search');return typeof OS==='function'?OS():undefined};

function v75MonthBounds(v){let d=v?new Date(v+'-01T00:00:00'):new Date(),y=d.getFullYear(),m=d.getMonth();return{from:new Date(y,m,1).getTime(),to:new Date(y,m+1,1).getTime(),key:y+'-'+String(m+1).padStart(2,'0')}}
function v75NormalMinutes(st,en){try{return window.sessionNormalMinutes({start:st,end:en},en)||0}catch(_){return Math.max(0,(en-st)/60000)}}
function v75EffRows(key){const month=v75MonthBounds(key).key,ranked=window.zukaitWorkshopPerformance?.completedRanking?.(month);if(!Array.isArray(ranked))return[];return ranked.map(r=>({id:r.id,name:r.name,department:r.department||'',jobs:r.jobs,suggested:r.suggested,actual:r.actual,eff:r.efficiency}));}
function v75Group(rows,dept){let x=dept?rows.filter(r=>(r.department||'').toLowerCase()===dept.toLowerCase()):rows,sg=x.reduce((n,r)=>n+r.suggested,0),ac=x.reduce((n,r)=>n+r.actual,0);return{rows:x,eff:ac>0?sg/ac*100:null}}
function v75Pct(v){return v==null?'—':v.toFixed(1)+'%'}
function v75EffSection(key){let rows=v75EffRows(key),all=v75Group(rows),dent=v75Group(rows,'Denter'),paint=v75Group(rows,'Painter'),k=v75MonthBounds(key).key,g=(title,g,cls,mode)=>'<button class="v75-eff '+cls+'" onclick="v75OpenEfficiency(&quot;'+mode+'&quot;,&quot;'+k+'&quot;)"><span class="v75-ring"><span class="v75-eff-logo">↗</span><small>'+title+'</small><b>'+v75Pct(g.eff)+'</b></span></button>';return'<section class="v67-section v75-eff-section"><div class="v67-section-title v75-eff-head"><div><h3>Employee Efficiency</h3></div><label>Month <input id="v75EffMonth" type="month" value="'+k+'" onchange="v75ChangeEfficiency(this.value)"></label></div><div class="v75-eff-row">'+g('Monthly Efficiency',all,'v75-blue','all')+g('Denting Efficiency',dent,'v75-green','denter')+g('Painting Efficiency',paint,'v75-orange','painter')+'</div></section>'}
window.v75ChangeEfficiency=function(key){let old=document.querySelector('.v75-eff-section');if(old)old.outerHTML=v75EffSection(key)}
window.v75OpenEfficiency=function(mode,key){let rows=v75EffRows(key);if(mode==='denter')rows=rows.filter(r=>(r.department||'').toLowerCase()==='denter');if(mode==='painter')rows=rows.filter(r=>(r.department||'').toLowerCase()==='painter');rows.sort((a,b)=>(b.eff??-1)-(a.eff??-1));let title=mode==='all'?'Monthly Efficiency':mode==='denter'?'Denting Efficiency':'Painting Efficiency',body=rows.length?'<div class="v74-scroll"><table><tr><th>#</th><th>Employee</th><th>Department</th><th>Jobs</th><th>Suggested</th><th>Actual</th><th>Efficiency</th></tr>'+rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><b>'+E(r.name)+'</b></td><td>'+E(r.department||'—')+'</td><td>'+r.jobs+'</td><td>'+F(r.suggested)+'</td><td>'+F(r.actual)+'</td><td><b>'+v75Pct(r.eff)+'</b></td></tr>').join('')+'</table></div>':'<div class="notice">No eligible productive work for this month.</div>';openModal('<div class="section-title"><h2>'+E(title)+' — '+E(key)+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)}

function polish(){if(me?.role!=='Manager')return;let root=document.getElementById('managerView'),top=root?.querySelector('.v67-first-row'),att=top?.querySelector('button:nth-child(2):not(.v273-delivered-review) span');if(top){top.classList.remove('v74-top');top.querySelectorAll('.v74-ready').forEach(x=>x.remove());let q=top.querySelector('button:first-child span');if(q&&!q.textContent.startsWith('📩'))q.textContent='📩 '+q.textContent;if(att&&!att.textContent.startsWith('⚠'))att.textContent='⚠ '+att.textContent}if(att){let n=att.closest('button')?.querySelector('b');if(n)n.textContent=String(v74AttentionCount())}if(top){let rb=top.querySelector('.v74-ready b');if(rb)rb.textContent=String(READY().length)}let cc=root?.querySelector('.v67-control.teal b');if(cc){let d=new Date();d.setHours(0,0,0,0);cc.textContent=String((state.assign||[]).filter(x=>x&&!x.cancelled&&x.completed&&x.job!==H&&(x.completedAt||0)>=d.getTime()).length)}root?.querySelectorAll('button[onclick*="v68ManagerSearch"]').forEach(b=>b.classList.add('v74-search'));if(root&&!root.querySelector('.v75-eff-section')){let hours=[...root.querySelectorAll('.v67-section')].find(x=>(x.querySelector('h3')?.textContent||'').includes('Actual Worked Hours'));if(hours){hours.classList.add('v200-hours-section');hours.insertAdjacentHTML('afterend',v75EffSection());const eff=root.querySelector('.v75-eff-section');if(eff)eff.classList.add('v200-efficiency-section')}}}
if(!document.getElementById('v200ManagerHoursGroupStyle')){const s=document.createElement('style');s.id='v200ManagerHoursGroupStyle';s.textContent='#managerView .v200-hours-section{margin-bottom:6px!important;border-bottom-left-radius:10px!important;border-bottom-right-radius:10px!important}#managerView .v200-hours-section .v67-section-title h3:before{content:"Hours & Efficiency · ";font-size:11px;color:#64748b;font-weight:800}#managerView .v200-efficiency-section{margin-top:6px!important;border-top:2px solid #dce7f2!important}';document.head.appendChild(s)}
window.v74ApplyManagerFinal=polish;
const OR=window.render;window.render=function(){OR();if(me?.role==='Manager')polish();};if(me?.role==='Manager')polish();
// V74 final dashboard rendering hook: apply the requested layout after the role view itself renders.
// This avoids later role-specific renderers replacing the V74 dashboard markup.
// Permanent authority: route the final Supervisor overview through one controlled path.
const v101SupervisorOverviewAuthority=v103SupervisorOverviewAuthority;
function v74ApplySupervisorFinal(){
 if(me?.role!=='Supervisor')return;
 let root=document.getElementById('supervisorView')||document.querySelector('[id*="supervisor"][id*="View"]');
 if(!root)return;
 // Lock the agreed Supervisor layout directly on the rendered DOM.
 const quick=root.querySelector('.quick-entry');
 if(quick){quick.classList.add('v89-quick-entry');const qg=quick.querySelector('.grid');if(qg)qg.classList.add('v89-two-col')}
 const assignPanel=[...root.querySelectorAll('.card')].find(x=>/Assign\s*\/\s*Update Job Card/i.test(x.textContent||''));
 if(assignPanel){assignPanel.classList.add('v89-assign-panel');const ag=assignPanel.querySelector('.grid');if(ag)ag.classList.add('v89-two-col')}
 // Rebuild the authoritative Supervisor overview every render. Never depend on a legacy
 // "Today at a Glance" card being present: older layers may already have replaced it.
 let cards=[...root.querySelectorAll('.card')];
 let glance=cards.find(x=>(x.querySelector('h3')?.textContent||'').includes('Today at a Glance'));
 let currentFinal=root.querySelector('.v74-supervisor-final');
 let wrap=document.createElement('div');
 wrap.className='v74-supervisor-final';
 wrap.innerHTML=v101SupervisorOverviewAuthority(state.assign||[]);
 if(currentFinal&&currentFinal.isConnected)currentFinal.replaceWith(wrap);
 else if(glance&&glance.isConnected)glance.replaceWith(wrap);
 else{
   const anchor=assignPanel||quick||root.querySelector('.v92-supervisor-top,.v91-role-identity')||root.firstElementChild;
   if(anchor&&anchor.parentNode)anchor.insertAdjacentElement('afterend',wrap);else root.prepend(wrap);
 }
 // Remove any duplicate legacy overview/board/efficiency surfaces left by earlier renderers.
 [...root.querySelectorAll('.card')].filter(x=>!wrap.contains(x)&&(x.querySelector('h3')?.textContent||'').includes('Today at a Glance')).forEach(x=>x.remove());
 [...root.querySelectorAll('.v56-technician-board-card,.v84-tech-board')].filter(x=>!wrap.contains(x)).forEach(x=>x.remove());
 // Remove every legacy Technician Board by heading/text, even when an old renderer used no known class.
 [...root.querySelectorAll('.card')].filter(x=>!wrap.contains(x)&&/Technician Board(?:\s*[—-]\s*Live)?/i.test(x.querySelector('h3')?.textContent||x.textContent||'')).forEach(x=>x.remove());
 [...root.querySelectorAll('.v75-eff-section')].filter(x=>!wrap.contains(x)).forEach(x=>x.remove());
 // Always apply the authoritative Supervisor panels/header after the overview is guaranteed.
 v84SupervisorPanels(root);
 v91RoleHeader('Supervisor');
 root.dataset.supervisorUi='v103-authoritative';
}
(function(){if(document.getElementById('v151CompactAvailableStyle'))return;const s=document.createElement('style');s.id='v151CompactAvailableStyle';s.textContent='.v151-available-workers{counter-reset:v151worker;display:grid!important;gap:4px!important}.v151-available-worker{counter-increment:v151worker;position:relative!important;min-height:34px!important;padding:6px 7px 6px 34px!important;border-radius:9px!important;border:1px solid #dbe5f0!important;box-shadow:0 1px 4px #17304d0d!important}.v151-available-worker:before{content:counter(v151worker);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.v151-available-worker .v84-tech-name{min-height:0!important;padding:0!important}.v151-available-worker .v151-worker-name{font-size:11px!important}.v151-available-worker .v84-status{font-size:8px!important;padding:3px 5px!important}.v151-available-worker .small{font-size:9px!important;margin-top:1px!important}';document.head.appendChild(s)})();
window.v92OpenAvailableWorkers=function(){let team=(users||[]).filter(u=>u.role==='Employee'&&!v84TechState(u).session),body=team.length?'<div class="v84-tech-grid v151-available-workers">'+team.map(u=>{const cc=typeof window.zukaitEmployeeColourClass==='function'?window.zukaitEmployeeColourClass(u.id):'';return '<div class="v84-tech-card v151-available-worker '+cc+'" data-emp-id="'+E(u.id)+'"><div class="v84-tech-name"><b class="v151-worker-name">'+E(u.name)+'</b><span class="v84-status v84-status-available">● Available</span></div><div class="small muted">'+E(u.department||'Technician')+'</div></div>'}).join('')+'</div>':'<div class="notice">No technicians are available now.</div>';showSupervisorModal('👷 Available Workers',body)};
function v84SupervisorPanels(root){
 const cards=[...root.querySelectorAll('.card')];
 const assignCard=cards.find(x=>{const h=x.querySelector('h3');return h&&/Assign\s*\/\s*Update Job Card/i.test(h.textContent||'')});if(assignCard)assignCard.classList.add('v91-assign-card');
 const byTitle=t=>cards.find(x=>{const h=x.querySelector('h3');return h&&new RegExp(t,'i').test((h.textContent||'').trim())});
 const req=[...root.querySelectorAll('.supervisor-request-top,.card')].find(x=>/EMPLOYEE REQUESTS/i.test(x.textContent||'')),att=byTitle('Need\\s*Attention');
 if(req){let oldRow=req.closest('.v88-alert-row,.v84-alert-row');if(oldRow&&att&&oldRow.contains(att))oldRow.parentNode.insertBefore(att,oldRow.nextSibling);let row=root.querySelector('.v92-supervisor-top');if(!row){row=document.createElement('div');row.className='v92-supervisor-top';const identity=root.querySelector('.v91-role-identity');(identity||root.firstChild).insertAdjacentElement(identity?'afterend':'beforebegin',row)}req.className='v92-top-card v92-request-card clickable';req.onclick=()=>window.openSupervisorRequestsWindow();row.appendChild(req);let av=row.querySelector('.v92-available-card');if(!av){av=document.createElement('button');av.className='v92-top-card v92-available-card clickable';row.appendChild(av)}av.classList.add('v104-incentive-top');av.onclick=()=>window.openIncentiveList();av.innerHTML='<span class="v92-top-icon">⭐</span><span><b>INCENTIVE</b><small>Target · Achieved · Incentive</small></span><strong>›</strong>';if(oldRow&&oldRow.isConnected&&!oldRow.children.length)oldRow.remove()}
 if(att){att.classList.add('v84-attention','clickable');att.onclick=()=>window.v66OpenAttention();}
 // Overtime belongs only in Today at a Glance. Remove any separate legacy Overtime card by its heading.
 [...root.querySelectorAll('.card')].filter(x=>{const h=x.querySelector('h3');return h&&/^\\s*(?:⏱\\s*)?OVERTIME(?:\\s+NOW)?\\s*$/i.test(h.textContent||'')&&!x.closest('.glance-grid,.v74-six')}).forEach(x=>x.remove());
 // Remove legacy duplicate action cards that are not part of the agreed four-card control area.
 [...root.querySelectorAll('.card')].filter(x=>{const h=x.querySelector('h3');return h&&/Finished Job Cards/i.test(h.textContent||'')}).forEach(x=>x.remove());
 const find=t=>[...root.querySelectorAll('.card')].find(x=>{const h=x.querySelector('h3');return h&&new RegExp(t,'i').test(h.textContent||'')});
 let job=find('Job Card Details');const legacyDetails=[...root.querySelectorAll('.card')].filter(x=>{const h=x.querySelector('h3');return h&&/^Details$/i.test((h.textContent||'').trim())});if(!job&&legacyDetails.length)job=legacyDetails.shift();legacyDetails.forEach(x=>x.remove());const assigned=find('Assigned Job Cards'),add=find('Additional Time'),inc=find('Incentive Hours');
 // Supervisor lower controls: one Job Card Details only. Assigned Job Cards and Additional Time open in modal boxes.
 // Create the authoritative Job Card Details tile when an older renderer does not provide one.
 if(!job){
   job=document.createElement('div');
   job.className='card v84-action v84-job-details clickable';
   const anchor=assigned||add||inc||root.querySelector('.v84-tech-board')||root.lastElementChild;
   if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(job,anchor);else root.appendChild(job);
 }
 if(job&&job.isConnected){job.className='card v84-action v84-job-details clickable';job.setAttribute('onclick','openSupervisorJobCardList()');job.innerHTML='<div class="section-title"><h3>📋 Job Card Details</h3><span class="pill">Click to open</span></div><div class="small muted">Full job information · search · status · working time</div>'}
 if(assigned){assigned.classList.add('clickable');assigned.setAttribute('onclick','openSupervisorAssignedWindow()');assigned.innerHTML='<div class="section-title"><h3>📋 Assigned Job Cards</h3><span class="pill">Click to open</span></div><div class="small muted">Open assignments · status · suggested / actual time</div>'}
 if(add){add.classList.add('clickable');add.setAttribute('onclick','manualAdditionalTime()');add.innerHTML='<div class="section-title"><h3>⏱ Additional Time</h3><span class="pill">Click to open</span></div><div class="small muted">Add extra suggested time for an employee</div>'}
 const id001=root.querySelector('#v753ID001Dashboard');
 if(inc&&inc.isConnected)inc.remove();
  const items=[job,assigned,add,id001].filter(x=>x&&x.isConnected);
 // Lower Supervisor area must be compact detail boxes, never a vertical list.
 let g=root.querySelector('.v84-action-grid');
 if(items.length&&!g){g=document.createElement('div');g.className='v84-action-grid';items[0].parentNode.insertBefore(g,items[0])}
 if(g)items.forEach((x,i)=>{x.classList.add('v84-action','v84-action-'+i,'clickable');g.appendChild(x)});
 // Remove empty/legacy detail tiles left behind by earlier Supervisor renderers.
 [...root.querySelectorAll('.v84-action-grid>.card,.v84-action-grid>section')].filter(x=>!(x.textContent||'').trim()).forEach(x=>x.remove());
}
function v91RoleHeader(role){
 const root=document.getElementById(role==='Supervisor'?'supervisorView':role==='Purchaser'?'purchaserView':'managerView');if(!root||!me)return;
 document.body.classList.remove('employee-session');
 const gh=document.getElementById('globalBrandHeader');if(gh){gh.classList.remove('hidden');gh.style.removeProperty('display')}
 const lh=document.getElementById('legacyAppHeader');if(lh){lh.classList.add('hidden');lh.style.setProperty('display','none','important')}
 root.querySelectorAll('.v91-role-identity').forEach(x=>x.remove());
 const dept=String(me.department||role||'').trim();
 const row=document.createElement('div');row.className='v91-role-identity';const menuAction=role==='Manager'?'v135OpenManagerMenu()':'v65OpenAccount()';row.innerHTML='<b>'+E(me.name)+' · '+E(dept||role)+'</b><span class="v91-role-online"><i></i>ONLINE</span><button class="v91-role-menu" onclick="'+menuAction+'" aria-label="Open account menu">☰</button>';
 const top=root.querySelector('.v92-supervisor-top');if(role==='Supervisor'&&top)root.insertBefore(row,top);else root.insertBefore(row,root.firstChild);
 // Supervisor and Manager each own exactly one identity/status row.
 // Legacy/global identity and network badges must never coexist with the role header.
 if(role==='Supervisor'){
   if(gh)gh.style.setProperty('display','none','important');
   const net=document.getElementById('net');if(net){net.textContent='';net.style.setProperty('display','none','important')}
   const hos=document.getElementById('headerOnlineStatus');if(hos)hos.style.setProperty('display','none','important');
   root.querySelectorAll('.header-online-status,.v91-role-online').forEach(x=>{if(x!==row.querySelector('.v91-role-online'))x.remove()});
 }
 if(role==='Purchaser'){
   if(gh)gh.style.setProperty('display','none','important');
   const net=document.getElementById('net');if(net){net.textContent='';net.style.setProperty('display','none','important')}
   const hos=document.getElementById('headerOnlineStatus');if(hos)hos.style.setProperty('display','none','important');
   root.querySelectorAll('.header-online-status,.v91-role-online').forEach(x=>{if(x!==row.querySelector('.v91-role-online'))x.remove()});
 }
}
function v74ApplyManagerFinal(){if(me?.role==='Manager'){polish();v91RoleHeader('Manager')}}
function v182ApplyPurchaserHeader(){if(me?.role!=='Purchaser')return;let root=document.getElementById('purchaserView');if(!root){root=document.createElement('div');root.id='purchaserView';const app=document.getElementById('app');if(app)app.prepend(root);else return}v91RoleHeader('Purchaser');const keep=root.querySelector('.v91-role-online');root.querySelectorAll('.header-online-status,.v91-role-online').forEach(x=>{if(x!==keep)x.remove()});const net=document.getElementById('net');if(net){net.textContent='';net.style.setProperty('display','none','important')}const hos=document.getElementById('headerOnlineStatus');if(hos)hos.style.setProperty('display','none','important')}
window.v182ApplyPurchaserHeader=v182ApplyPurchaserHeader;
const v74SupRender=window.renderSupervisor;
if(typeof v74SupRender==='function')window.renderSupervisor=function(){let r=v74SupRender.apply(this,arguments);v74ApplySupervisorFinal();return r};
const v74MgrRender=window.renderManager;
if(typeof v74MgrRender==='function')window.renderManager=function(){let r=v74MgrRender.apply(this,arguments);setTimeout(v74ApplyManagerFinal,0);return r};

let s=document.createElement('style');s.textContent='.v91-role-identity{margin:0 0 10px;padding:10px 14px;display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #dce5ee;border-radius:16px;box-shadow:0 5px 14px #17324b14}.v91-role-identity>b{font-size:16px}.v91-role-online{margin-left:auto;background:#eaffea;border:1px solid #8cde96;border-radius:20px;padding:7px 10px;font-size:11px;font-weight:900;color:#174526}.v91-role-online i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#15953a;margin-right:5px}.v91-role-menu,.v91-identity-menu{margin-left:0!important;width:42px!important;height:38px!important;padding:0!important;border-radius:11px!important;background:#eef2f7!important;border:1px solid #d5dde8!important;color:#172033!important;font-size:23px!important;box-shadow:none!important}.v80-compact-identity .v91-identity-menu{margin-left:8px!important}.manager-hero .pill{display:none!important}'+'.quick-entry{background:linear-gradient(145deg,rgba(225,247,255,.96),rgba(239,250,255,.90))!important;border:1px solid #a9dff2!important;box-shadow:inset 0 1px 0 #fff,0 8px 18px #0e749018!important}.quick-entry h3{color:#075985!important}.quick-entry>.blue{background:linear-gradient(135deg,#0284c7,#0369a1)!important}.v91-assign-card{background:linear-gradient(145deg,rgba(244,239,255,.97),rgba(250,247,255,.92))!important;border:1px solid #d5c5f4!important;box-shadow:inset 0 1px 0 #fff,0 8px 18px #6d28d918!important}.v91-assign-card h3{color:#5b21b6!important}.v91-assign-card>.blue{background:linear-gradient(135deg,#7c3aed,#5b21b6)!important}.quick-entry input,.quick-entry select,.v91-assign-card input,.v91-assign-card select{background:#fff!important;border-color:#d8e4ee!important}.v89-two-col{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}.v89-two-col>label{min-width:0!important}.v89-two-col input,.v89-two-col select{width:100%!important;box-sizing:border-box!important}.v84-action-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}.v84-action-grid>.card{display:block!important;width:auto!important;margin:0!important}.v92-supervisor-top{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;margin:0 0 10px!important}.v92-top-card{min-height:58px!important;margin:0!important;padding:8px 9px!important;border-radius:11px!important;display:flex!important;align-items:center!important;gap:7px!important;text-align:left!important;box-shadow:0 4px 10px #17324b12!important}.v92-top-card b{display:block!important;font-size:9px!important;line-height:1.15!important}.v92-top-card small{display:block!important;font-size:7px!important;margin-top:2px!important;opacity:.72}.v92-top-card strong,.v92-top-card .request-number{margin-left:auto!important;font-size:18px!important;font-weight:900!important}.v92-top-icon,.v92-top-card .mini-icon{font-size:17px!important}.v92-request-card{background:#eaf3ff!important;border:1px solid #bfd7f2!important;color:#17324b!important}.v92-available-card{background:#eaf9ef!important;border:1px solid #b8e3c4!important;color:#174526!important;width:100%!important}.v92-request-card .small{font-size:7px!important}.v92-request-card .request-number{position:static!important}@media(max-width:360px){.v92-supervisor-top{gap:6px!important}.v92-top-card{padding:7px!important}.v92-top-card b{font-size:8px!important}}.v80-compact-identity .v91-identity-menu{background:linear-gradient(145deg,#26384b,#102235)!important;border:1px solid #071522!important;color:#fff!important;box-shadow:inset 0 1px 0 #ffffff32,0 4px 9px #10223542!important;font-weight:1000!important}.v80-compact-identity .v91-identity-menu:active{transform:translateY(1px)!important;background:#071b2e!important}.v93-employee-menu{display:grid!important;grid-template-columns:1fr 1fr!important;gap:10px!important;padding:12px!important;background:#eef3f7!important;border:1px solid #d3dee8!important;border-radius:16px!important}.v93-menu-action{min-height:58px!important;border-radius:13px!important;border:1px solid!important;font-size:18px!important;font-weight:1000!important;display:flex!important;align-items:center!important;justify-content:center!important;gap:7px!important;box-shadow:0 5px 11px #17324b14!important}.v93-menu-action span{font-size:11px!important}.v93-menu-sync{background:#e5f3ff!important;border-color:#a8d2f4!important;color:#075985!important}.v93-menu-leave{background:#fff4d9!important;border-color:#edcf83!important;color:#704500!important}.v93-menu-update{background:#f0eaff!important;border-color:#c9b7ef!important;color:#5b21b6!important}.v93-menu-logout{background:#ffe8e8!important;border-color:#efb5b5!important;color:#a51d1d!important}.v80-rpm-gauge{overflow:hidden!important;background:repeating-conic-gradient(from 225deg,rgba(23,50,75,.58) 0deg 1.4deg,transparent 1.4deg 8deg),conic-gradient(from 225deg,var(--g) var(--p),rgba(185,199,210,.45) 0)!important;border:2px solid rgba(31,50,67,.32)!important;box-shadow:inset 0 0 0 5px rgba(255,255,255,.34),inset 0 -12px 24px rgba(15,23,42,.08),0 10px 24px #17324b22!important}.v80-rpm-gauge:before{inset:19px!important;background:radial-gradient(circle at 50% 58%,rgba(255,255,255,.96),rgba(239,246,250,.80) 62%,rgba(214,225,233,.68) 100%)!important;border:1px solid rgba(23,50,75,.20)!important}.v80-rpm-gauge:after{left:25%!important;right:25%!important;top:11%!important;height:18%!important}.v93-rpm-redline{position:absolute;z-index:2;width:9px;height:26px;right:18px;top:48%;border-radius:5px;background:#dc2626;transform:rotate(80deg);box-shadow:0 0 8px #dc262677}.v93-rpm-needle{position:absolute;z-index:3;left:50%;bottom:50%;width:3px;height:37%;border-radius:3px;background:var(--g);transform-origin:50% 100%;transform:rotate(calc(-135deg + (var(--p) * .75)));box-shadow:0 0 5px color-mix(in srgb,var(--g) 60%,transparent);transition:transform .35s ease}.v93-rpm-hub{position:absolute;z-index:4;left:50%;top:50%;width:13px;height:13px;margin:-6.5px;border-radius:50%;background:#17324b;border:3px solid #dbe6ee;box-shadow:0 2px 5px #0004}.v80-rpm-gauge .v80-gauge-inner{z-index:5!important;padding-top:28px!important}.v80-rpm-gauge .v80-gauge-title{font-size:9px!important;letter-spacing:.08em!important}.v80-rpm-gauge b{font-size:25px!important;text-shadow:0 1px #fff}.v80-rpm-gauge small{font-size:9px!important}.v93-id001-action{margin:0!important;padding:10px!important;min-height:86px!important}.v93-id001-action .big-action{min-height:42px!important;font-size:10px!important;padding:8px!important}.v93-id001-action .small{font-size:7px!important;line-height:1.2!important}.v84-action-grid>:empty{display:none!important}.v92-tech-board{padding:13px!important;background:linear-gradient(145deg,#f8fbff,#eef5fb)!important;border:1px solid #d7e4ef!important;border-radius:18px!important;box-shadow:inset 0 1px #fff,0 8px 18px #17324b16!important}.v92-tech-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}.v92-tech-title h3{margin:0;color:#17324b}.v92-tech-title small{display:block;margin-top:2px;color:#64748b;font-size:9px}.v92-live-dot{font-size:9px;font-weight:900;color:#15803d;background:#e9f9ef;border:1px solid #a7dfb4;border-radius:20px;padding:5px 8px}.v92-tech-depts{gap:9px!important}.v92-tech-dept{position:relative!important;min-height:126px!important;padding:11px 5px 9px!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;transform:translateY(0);transition:transform .12s ease!important}.v92-tech-dept:active{transform:translateY(2px)!important}.v92-dept-icon{font-size:27px!important;line-height:1!important;margin-bottom:5px}.v92-tech-dept>b{font-size:11px!important;letter-spacing:.04em}.v92-tech-dept>strong{font-size:24px!important;line-height:1.05!important;margin-top:5px}.v92-tech-dept>strong em{font-size:13px;font-style:normal;opacity:.65}.v92-tech-dept>small{font-size:7px!important;letter-spacing:.03em}.v92-tech-dept>i{font-size:8px;font-style:normal;margin-top:6px;opacity:.72}.v92-tech-dept.v84-denter{background:linear-gradient(145deg,#eee7ff,#ddd0ff)!important;border-color:#c7b5f6!important}.v92-tech-dept.v84-painter{background:linear-gradient(145deg,#fff1e6,#ffd8bd)!important;border-color:#f3c39f!important}.v92-tech-dept.v84-mechanic{background:linear-gradient(145deg,#e5f4ff,#cce8ff)!important;border-color:#a9d5f5!important}.v84-tech-board{display:block!important}.v84-depts{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:8px!important}.v84-dept{min-width:0;padding:12px 5px;border:1px solid #ffffffcc;border-radius:15px;color:#172033!important;box-shadow:inset 0 2px 3px #fff,0 7px 0 #00000014,0 10px 18px #0f17221f!important}.v84-dept span,.v84-dept b,.v84-dept strong,.v84-dept small{display:block}.v84-dept small{font-size:8px;margin-top:3px;opacity:.75}.v84-status{font-weight:800}.v84-status-working{color:#15803d!important}.v84-status-paused{color:#b45309!important}.v84-status-overtime{color:#b91c1c!important}.v84-status-available{color:#2563eb!important}.v84-dept span{font-size:22px}.v84-dept b{font-size:11px}.v84-dept strong{font-size:20px}.v84-denter{background:#efe9ff!important}.v84-painter{background:#fff0e5!important}.v84-mechanic{background:#e5f3ff!important}.v84-tech-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.v84-tech-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:13px;overflow:hidden;box-shadow:0 5px 12px #0f172214}.v84-tech-name{width:100%;background:#fff!important;color:#172033!important;box-shadow:none!important;text-align:left;padding:11px}.v84-tech-name b,.v84-tech-name span{display:block;color:#172033}.v84-tech-name span{font-size:11px;margin-top:3px}.v84-tech-body{padding:10px;font-size:12px;line-height:1.55}.v84-alert-row,.v84-action-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:10px 0}.v84-alert-row>*{margin:0!important;min-width:0}.v84-request{background:#eaf3ff!important;color:#172033!important}.v84-attention{background:#fff3df!important;color:#172033!important}.v84-action{margin:0!important;min-width:0;border-radius:15px!important;color:#172033!important;box-shadow:inset 0 2px 3px #fff,0 6px 0 #00000012,0 9px 16px #0f17221c!important}.v84-action-0{background:#e8f1ff!important}.v84-action-1{background:#e9f9ef!important}.v84-action-2{background:#fff2df!important}.v84-action-3{background:#f2eaff!important}.v84-action h3,.v84-action .small,.v84-action .muted{color:#172033!important}.v74-d h2{margin-top:0}.v74-jc{padding:12px;background:#f8fafc;border-radius:10px;margin:10px 0}.v74-d textarea{width:100%;box-sizing:border-box}.v74-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}.v74-actions button{min-width:110px;min-height:46px}.v74-pause{background:#d97706}.v74-scroll{overflow:auto}.v74-scroll table{min-width:760px}.v74-six{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px}.v74-six .glance-box{min-height:92px;min-width:0;padding:10px 7px!important;display:flex;align-items:center;gap:10px;border-radius:14px;box-shadow:0 5px 12px #0f172214}.v74-icon{font-size:24px}.ga{background:#eaf3ff}.gp{background:#fff7df}.gf{background:#eaf9ef}.gr{background:#ecfdf5}.go{background:#f5f3ff}.gx{background:#ffecec}.v74-top{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important}.v74-ready{background:#ecfdf5!important;color:#166534!important}.v74-search{background:linear-gradient(#3b82f6,#1d4ed8)!important;color:#fff!important;box-shadow:0 5px 0 #1e3a8a,0 8px 14px #2563eb40!important;transform:translateY(-2px);font-weight:900!important}.v74-times{margin:14px 0;padding:12px;background:#eff6ff;border-radius:12px}.v74-jlfilters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}.v74-jlfilters label{font-size:12px;font-weight:800}.v74-jlfilters input,.v74-jlfilters select{width:100%;box-sizing:border-box;margin-top:4px}.v74-export{display:flex;gap:8px;margin:10px 0 14px}.v74-times label{display:grid;grid-template-columns:1fr 110px;gap:6px;margin:8px 0}.v75-eff-head{align-items:center}.v75-eff-head label{font-size:12px;font-weight:800}.v75-eff-head input{margin-left:6px}.v75-eff-row{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:center}.v75-eff{background:transparent!important;color:#172033!important;box-shadow:none!important;display:flex;flex-direction:column;align-items:center;gap:8px}.v75-ring{width:178px;height:178px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;border:14px solid;box-shadow:inset 0 5px 14px #fff,0 9px 18px #0f172226,0 0 0 7px #ffffffaa}.v75-ring small{font-size:14px;font-weight:900;max-width:120px;line-height:1.15}.v75-ring b{font-size:36px;margin-top:8px}.v75-eff em{font-style:normal;font-weight:900}.v75-blue .v75-ring{background:#eaf3ff;border-color:#60a5fa;color:#123b72}.v75-green .v75-ring{background:#ecfdf3;border-color:#4ade80;color:#14532d}.v75-orange .v75-ring{background:#fff4e8;border-color:#fb923c;color:#7c2d12}.v75-delivery-ot{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.v75-delivery-ot .glance-box{margin:0}.v75-eff-logo{font-size:18px;font-weight:1000;line-height:1;margin-bottom:3px}.v75-ring{position:relative;box-shadow:inset 0 6px 15px #fff,inset 0 -6px 12px #00000014,0 10px 20px #0f17222b,0 0 0 7px #ffffffaa,0 14px 0 -7px #00000018!important}@media(max-width:700px){.v75-eff-row{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.v75-ring{width:96px;height:96px;border-width:8px}.v75-ring small{font-size:9px;max-width:76px}.v75-ring b{font-size:18px;margin-top:3px}.v75-eff-logo{font-size:13px}}@media(max-width:700px){.v74-top{gap:6px!important}.v74-top button{padding:8px!important}.v74-top button span{font-size:11px!important}.v74-top button small{display:none}}';document.head.appendChild(s);const reopen71=window.v71ReopenSameAssignment;window.v71ReopenSameAssignment=function(id){let a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled),no=a?.job,r=reopen71?.apply(this,arguments);if(no){let j=J(no),aa=AA(no);if(j&&aa.length&&!aa.every(x=>x.completed)){j.status='Open';delete j.completedAt;try{save()}catch(e){console.warn(e)}}}return r};window.v74Loaded=true})();

/* V74 Supervisor complete Job Card Details */
const v74JLH='ID001',v74JLE=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),v74JLP=id=>{try{return user(id)}catch(_){return{name:id,department:''}}};
window.v74JobListRows=function(){
 const q=(document.getElementById('v74jlq')?.value||'').trim().toLowerCase(),from=document.getElementById('v74jlf')?.value,to=document.getElementById('v74jlt')?.value,st=document.getElementById('v74jls')?.value||'all',emp=document.getElementById('v74jle')?.value||'all',dept=document.getElementById('v74jld')?.value||'all',sort=document.getElementById('v74jlo')?.value||'newest';
 let jobs=(state.jobs||[]).filter(j=>j&&j.no&&j.no!==v74JLH&&!j.cancelled).map(j=>{let aa=(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===j.no),ts=(()=>{let v=j.createdAt||j.date;if(v){let n=+v;if(Number.isFinite(n)&&n>0)return n;let d=new Date(v).getTime();if(Number.isFinite(d))return d}let ar=aa.map(a=>+a.assignedAt||0).filter(Boolean);return ar.length?Math.min(...ar):0})(),finished=aa.length>0&&aa.every(a=>a.completed),paused=aa.some(a=>{try{return !a.completed&&empStatus(a)==='Paused'}catch(_){return false}}),repeat=aa.some(a=>a.rework)||!!j.rework;return{j,aa,ts,finished,paused,repeat}});
 if(q)jobs=jobs.filter(x=>[x.j.no,x.j.reg,x.j.vehicle,formatVehicleName(x.j.vehicle),x.j.make,x.j.brand,x.j.model].join(' ').toLowerCase().includes(q));
 if(from){let t=new Date(from+'T00:00:00').getTime();jobs=jobs.filter(x=>x.ts>=t)}
 if(to){let t=new Date(to+'T23:59:59').getTime();jobs=jobs.filter(x=>x.ts<=t)}
 if(st==='finished'||st==='ready')jobs=jobs.filter(x=>x.finished);if(st==='delivered')jobs=jobs.filter(x=>x.j.delivered===true); if(st==='paused')jobs=jobs.filter(x=>x.paused); if(st==='repeat')jobs=jobs.filter(x=>x.repeat); if(st==='working')jobs=jobs.filter(x=>x.aa.some(a=>{try{return !a.completed&&empStatus(a)==='Started'}catch(_){return false}})); if(st==='exceeded')jobs=jobs.filter(x=>x.aa.some(a=>{try{return !a.completed&&overStatus(a)}catch(_){return false}})); if(st==='notstarted')jobs=jobs.filter(x=>!x.finished&&!x.paused&&!x.repeat&&!x.aa.some(a=>{try{return !a.completed&&(empStatus(a)==='Started'||overStatus(a))}catch(_){return false}}));
 if(emp!=='all')jobs=jobs.filter(x=>x.aa.some(a=>String(a.emp)===emp));
 if(dept!=='all')jobs=jobs.filter(x=>x.aa.some(a=>String(v74JLP(a.emp).department||'').toLowerCase()===dept));
 jobs.sort(sort==='job'?((a,b)=>String(a.j.no).localeCompare(String(b.j.no),undefined,{numeric:true,sensitivity:'base'})):sort==='oldest'?((a,b)=>a.ts-b.ts):((a,b)=>b.ts-a.ts));
 return jobs;
};
window.v164JobListLimit=50;
window.v164ResetJobListLimit=function(){window.v164JobListLimit=50};
window.v164LoadMoreJobCards=function(){window.v164JobListLimit=(window.v164JobListLimit||50)+50;v74JobListRender(true)};
window.v74JobListRender=function(keepLimit){
 let el=document.getElementById('v74jlrows');if(!el)return;if(!keepLimit)window.v164JobListLimit=50;let rows=v74JobListRows();let sum=document.getElementById('v74jlsummary');if(sum){let working=rows.filter(x=>x.aa.some(a=>{try{return !a.completed&&empStatus(a)==='Started'}catch(_){return false}})).length,paused=rows.filter(x=>x.paused).length,finished=rows.filter(x=>x.finished).length;sum.innerHTML='<button onclick="v74SetJobListStatus(\'all\')"><b>Total '+rows.length+'</b></button><button onclick="v74SetJobListStatus(\'working\')">Working '+working+'</button><button onclick="v74SetJobListStatus(\'paused\')">Paused '+paused+'</button><button onclick="v74SetJobListStatus(\'ready\')">Ready '+finished+'</button>'}
 const statusOf=x=>{if(x.j.delivered)return['DELIVERED','completed'];let working=x.aa.some(a=>{try{return !a.completed&&empStatus(a)==='Started'}catch(_){return false}}),over=x.aa.some(a=>{try{return !a.completed&&overStatus(a)}catch(_){return false}});return over?['EXCEEDED','exceeded']:working?['WORKING','working']:x.paused?['PAUSED','paused']:x.finished?['COMPLETED','completed']:x.repeat?['REPEAT WORK','repeat']:['NOT STARTED','new']};
 const listView=(localStorage.getItem('zukaitJobListView')||'cards')==='list',limit=Math.max(50,window.v164JobListLimit||50),visible=rows.slice(0,limit);el.innerHTML=rows.length?'<div class="v132-jc-grid '+(listView?'v162-list-view':'')+'">'+visible.map(x=>{let names=[...new Set(x.aa.map(a=>v74JLP(a.emp).name))],[s,cl]=statusOf(x),sg=x.aa.reduce((n,a)=>n+(+a.suggested||0),0),ac=x.aa.reduce((n,a)=>{try{return n+totalForAssignment(a)}catch(_){return n}},0),rem=Math.max(0,sg-ac);return '<div class="v132-jc-card '+cl+'"><div class="v132-jc-top"><b>'+v74JLE(x.j.no)+'</b><span>'+s+'</span></div><h3>'+v74JLE(formatVehicleName(x.j.vehicle)||'—')+'</h3><p>'+v74JLE(x.j.reg||'—')+'</p>'+(window.zukaitJobCardMaster?.locationBadge?.(x.j.no)||'')+'<div class="v132-jc-tech">'+v74JLE(names.join(', ')||'Unassigned')+'</div><div class="v132-jc-mini"><div>Suggested<b>'+fmt(sg)+'</b></div><div>'+(cl==='exceeded'?'Exceeded':'Remaining')+'<b>'+fmt(cl==='exceeded'?Math.max(0,ac-sg):rem)+'</b></div></div><div class="v132-jc-row-actions"><button type="button" class="v132-jc-view" aria-label="View Job Card '+v74JLE(x.j.no)+'" onclick="v132OpenSupervisorJobFull(\''+v74JLE(x.j.no)+'\')">VIEW DETAILS</button><button type="button" class="v132-jc-edit" aria-label="Edit Job Card '+v74JLE(x.j.no)+'" onclick="v132OpenSupervisorVehicleEdit(\''+v74JLE(x.j.no)+'\')">✎ EDIT JOB CARD</button></div></div>'}).join('')+'</div>'+(visible.length<rows.length?'<div class="v164-load-more"><span>Showing '+visible.length+' of '+rows.length+' Job Cards</span><button class="secondary" onclick="v164LoadMoreJobCards()">LOAD NEXT 50</button></div>':'<div class="v164-load-more"><span>Showing all '+rows.length+' Job Cards</span></div>'):'<div class="notice">No Job Cards match the selected filters.</div>';setTimeout(v164ObserveJobListMore,0);
};
window.v132OpenSupervisorJobFull=function(no){
 if(!me||!['Supervisor','Manager'].includes(me.role))return;
 const j=(state.jobs||[]).find(x=>x&&(!x.cancelled||x.receptionNo)&&String(x.no)===String(no));if(!j)return alert('Job Card not found.');
 const aa=(window.zukaitDataIndex?window.zukaitDataIndex.assignmentsForJob(no):(state.assign||[]).filter(a=>a&&a.job===no)).filter(a=>a&&!a.cancelled),sessions=(window.zukaitDataIndex?window.zukaitDataIndex.sessionsForJob(no):(state.sessions||[]).filter(s=>s&&s.job===no)).slice().sort((a,b)=>(a.start||0)-(b.start||0));
 const sg=aa.reduce((n,a)=>n+(+a.suggested||0),0),ac=aa.reduce((n,a)=>{try{return n+totalForAssignment(a)}catch(_){return n}},0);
 const working=aa.some(a=>{try{return !a.completed&&empStatus(a)==='Started'}catch(_){return false}}),paused=aa.some(a=>{try{return !a.completed&&empStatus(a)==='Paused'}catch(_){return false}}),finished=aa.length&&aa.every(a=>a.completed),over=aa.some(a=>{try{return !a.completed&&overStatus(a)}catch(_){return false}});
 const delivered=j.delivered===true||String(j.status||'').toUpperCase()==='DELIVERED',status=j.cancelled?'CANCELLED':delivered?'DELIVERED':over?'EXCEEDED':working?'WORKING':paused?'PAUSED':finished?'COMPLETED':'NOT STARTED',cl=j.cancelled||delivered?'completed':over?'exceeded':working?'working':paused?'paused':finished?'completed':'new';
 const tech=aa.length?aa.map(a=>{let actual=0;try{actual=totalForAssignment(a)}catch(_){ }let st='Not Started';try{st=empStatus(a)}catch(_){}return '<div class="v132-tech" data-emp="'+v74JLE(a.emp)+'"><b data-emp="'+v74JLE(a.emp)+'">'+v74JLE(v74JLP(a.emp).name)+'</b><span>'+v74JLE(v74JLP(a.emp).department||'')+'</span><div>STATUS <strong>'+v74JLE(st)+'</strong></div><div>SUGGESTED <strong>'+fmt(a.suggested||0)+'</strong></div><div>ACTUAL <strong>'+fmt(actual)+'</strong></div></div>'}).join(''):'<div class="notice">No technician assigned.</div>';
 const hist=sessions.length?'<div class="v132-history">'+sessions.map(s=>'<div><b>'+v74JLE(v74JLP(s.emp).name)+'</b> · '+new Date(s.start).toLocaleString()+' → '+(s.end?new Date(s.end).toLocaleString():'Running')+'</div>').join('')+'</div>':'<div class="muted">No work sessions yet.</div>';
 const canReissue=!j.cancelled&&!j.deleted&&!j.archived&&!delivered&&aa.some(a=>a.completed&&!a.rework),reissue=canReissue?'<button class="purple" onclick="v132ReissueJob(\''+v74JLE(no)+'\')">REOPEN WORK</button>':'';
 const reopenDelivered=delivered&&me.role==='Manager'&&!j.deleted&&!j.archived&&!j.cancelled?'<button class="purple" data-jc="'+v74JLE(no)+'" onclick="zukaitReopenDelivered(this.dataset.jc)">REOPEN DELIVERED JC</button>':'';
 const isCash=String(j.jobType||'').toUpperCase()==='CASH',canEditCash=isCash&&!j.delivered,hasCashAmount=Number(j.amount||0)>0,cashAction=canEditCash?'<button class="green" onclick="v132OpenSupervisorVehicleEdit(\''+v74JLE(no)+'\')">💰 '+(hasCashAmount?'EDIT CASH AMOUNT':'ADD CASH AMOUNT')+'</button>':'';
 const body='<div class="v132-full '+cl+'"><div class="v132-status">'+status+'</div><div class="v132-vehicle"><div><small>JOB CARD</small><h2>'+v74JLE(no)+'</h2></div><div><small>VEHICLE</small><h3>'+v74JLE(((j.make||j.brand||'')&&j.model?((j.make||j.brand)+' · '+j.model):(j.vehicle||'—')))+(j.year?' · '+v74JLE(j.year):'')+'</h3><b>'+v74JLE(j.reg||'—')+'</b></div></div><div class="v132-summary"><div>Suggested<b>'+fmt(sg)+'</b></div><div>Actual<b>'+fmt(ac)+'</b></div><div>'+(over?'Exceeded':'Remaining')+'<b>'+fmt(over?Math.max(0,ac-sg):Math.max(0,sg-ac))+'</b></div></div>'+(isCash?'<div class="notice"><b>Cash Amount</b><div class="stat">OMR '+Number(j.amount||0).toFixed(3)+'</div></div>':'')+'<h3>Technicians</h3><div class="v132-tech-grid">'+tech+'</div><h3>Work History</h3>'+hist+'<div class="v132-actions">'+cashAction+'<button class="blue" onclick="v132OpenSupervisorVehicleEdit(\''+v74JLE(no)+'\')">EDIT VEHICLE DETAILS</button>'+reissue+reopenDelivered+'<button class="secondary" onclick="closeSupervisorModal()">BACK</button></div></div>';
 showSupervisorModal('Job Card Details',body);
};
window.v132ReissueJob=function(no){
 if(!me||!['Manager','Supervisor'].includes(me.role))return;
 const target=(state.jobs||[]).find(j=>j&&String(j.no)===String(no));
 if(!target||target.cancelled||target.deleted||target.archived)return alert('Unavailable Job Cards cannot be reopened.');
 if(target.delivered||String(target.status||'').toUpperCase()==='DELIVERED')return alert('Delivered vehicles must be returned by the Manager using REOPEN DELIVERED JC.');
 const aa=(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===no&&!a.rework&&a.completed);if(!aa.length)return alert('No completed assignment is available to reissue.');
 if(aa.length===1)return window.v71ReopenSameAssignment?window.v71ReopenSameAssignment(aa[0].id):alert('Reissue function is unavailable.');
 let opts=aa.map(a=>'<option value="'+v74JLE(a.id)+'">'+v74JLE(v74JLP(a.emp).name)+' · '+v74JLE(v74JLP(a.emp).department||'')+'</option>').join('');
 showSupervisorModal('Reissue Job Card '+no,'<div class="notice">Select the technician whose completed assignment should be reopened. Existing work history will be preserved.</div><label>Technician<br><select id="v132ReissueEmp">'+opts+'</select></label><p><button class="purple" onclick="v132ConfirmReissue(\''+v74JLE(no)+'\')">REISSUE</button></p>');
};
window.v132ConfirmReissue=function(no){let id=document.getElementById('v132ReissueEmp')?.value;if(!id)return;if(!confirm('Reissue Job Card '+no+' to the selected technician?'))return;if(window.v71ReopenSameAssignment)window.v71ReopenSameAssignment(id);else alert('Reissue function is unavailable.');};
if(!document.getElementById('v132-supervisor-jobcards')){let s=document.createElement('style');s.id='v132-supervisor-jobcards';s.textContent='.v164-load-more{display:flex;align-items:center;justify-content:center;gap:10px;padding:16px 6px;color:#64748b;font-size:11px;font-weight:800}.v164-load-more button{min-height:38px!important;margin:0!important}.v132-jc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.v132-jc-row-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:9px}.v132-jc-row-actions button{position:relative;z-index:20;pointer-events:auto!important;width:100%;margin:0!important;min-height:40px!important;border-radius:10px!important;font-size:10px!important;font-weight:900!important;letter-spacing:.25px}.v132-jc-view{background:#1d4ed8!important;color:#fff!important;box-shadow:0 3px 8px #1d4ed833!important}.v132-jc-edit{background:#0f766e!important;color:#fff!important;box-shadow:0 3px 8px #0f766e33!important}.v162-view-switch{display:flex;justify-content:flex-end;gap:7px;margin:0 0 10px}.v162-view-switch button{min-height:36px;padding:7px 12px;border-radius:10px;background:#eef2f7!important;color:#334155!important;box-shadow:none!important;border:1px solid #cbd5e1!important;font-size:10px!important}.v162-view-switch button.active{background:#17324b!important;color:#fff!important;border-color:#17324b!important}.v132-jc-grid.v162-list-view{display:block}.v132-jc-grid.v162-list-view .v132-jc-card{display:grid;grid-template-columns:90px minmax(120px,1.4fr) minmax(90px,1fr) minmax(100px,1fr) minmax(112px,.8fr);align-items:center;gap:8px;min-height:62px;margin-bottom:8px;padding:9px 11px;border-radius:12px;box-shadow:0 3px 0 #8aafd4,0 6px 12px #17324b18}.v132-jc-grid.v162-list-view .v132-jc-top{display:block}.v132-jc-grid.v162-list-view .v132-jc-top span{display:block;width:max-content;margin:4px 0 0}.v132-jc-grid.v162-list-view .v132-jc-card h3{margin:0;font-size:12px}.v132-jc-grid.v162-list-view .v132-jc-card p{margin:2px 0 0;font-weight:900;font-size:11px}.v132-jc-grid.v162-list-view .v132-jc-tech{font-size:10px}.v132-jc-grid.v162-list-view .v132-jc-mini{margin:0;gap:4px}.v132-jc-grid.v162-list-view .v132-jc-mini div{padding:5px;font-size:8px}.v132-jc-grid.v162-list-view .v132-jc-mini b{font-size:10px}.v132-jc-grid.v162-list-view .v132-jc-row-actions{margin:0!important;grid-template-columns:1fr;gap:4px}.v132-jc-grid.v162-list-view .v132-jc-row-actions button{min-height:34px!important;align-self:center!important}.v132-jc-card{position:relative;text-align:left;color:#172033;border:1px solid #9bbfe5;border-radius:20px;padding:13px;background:linear-gradient(145deg,#eaf4ff,#d9eaff 58%,#c8def8);box-shadow:0 7px 0 #8aafd4,0 12px 20px #17324b25,inset 0 2px #fff;overflow:hidden}.v132-jc-card.working{background:linear-gradient(145deg,#e8fff0,#cff3dc,#b9e6ca);border-color:#6bbd8a;box-shadow:0 7px 0 #71ae88,0 12px 20px #17653b25}.v132-jc-card.paused{background:linear-gradient(145deg,#fff7d8,#f8e5a3,#e9cb6c);border-color:#d4ad38;box-shadow:0 7px 0 #b58c22,0 12px 20px #6b531d25}.v132-jc-card.exceeded{background:linear-gradient(145deg,#fff0f0,#ffd6d6,#f2baba);border-color:#df8585;box-shadow:0 7px 0 #bd6b6b,0 12px 20px #711f1f25}.v132-jc-card.completed{background:linear-gradient(145deg,#f1f5f9,#e2e8f0,#cbd5e1);border-color:#94a3b8;box-shadow:0 7px 0 #94a3b8,0 12px 20px #33415520}.v132-jc-top{display:flex;align-items:center;gap:8px}.v132-jc-top b{font-size:14px}.v132-jc-top span{margin-left:auto;font-size:9px;font-weight:1000;border-radius:12px;padding:5px 7px;background:#ffffffa8}.v132-jc-card h3{margin:10px 0 3px}.v132-jc-card p{margin:0 0 8px}.v132-jc-tech{font-size:11px;font-weight:800}.v132-jc-mini,.v132-summary{display:grid;grid-template-columns:repeat(2,1fr);gap:7px;margin-top:10px}.v132-jc-mini div,.v132-summary div{background:#ffffff9c;border-radius:11px;padding:8px;text-align:center;font-size:9px}.v132-jc-mini b,.v132-summary b{display:block;font-size:14px;margin-top:3px}.v132-full{padding-bottom:12px}.v132-status{text-align:center;font-size:14px;font-weight:1000;padding:9px;border-radius:14px;background:#dbeafe}.v132-full.working .v132-status{background:#d1fae5}.v132-full.paused .v132-status{background:#fef3c7}.v132-full.exceeded .v132-status{background:#fee2e2}.v132-vehicle{display:grid;grid-template-columns:.7fr 1.3fr;gap:10px;margin:12px 0}.v132-vehicle>div,.v132-tech{padding:12px;border:1px solid #dbe3ee;border-radius:15px;background:#f8fafc}.v132-vehicle h2,.v132-vehicle h3{margin:4px 0}.v132-summary{grid-template-columns:repeat(3,1fr)}.v132-tech-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.v132-tech span{display:block;font-size:10px;margin-bottom:8px}.v132-tech div{font-size:9px;margin-top:4px}.v132-tech strong{float:right;font-size:11px}.v132-history div{padding:8px 3px;border-bottom:1px solid #e2e8f0;font-size:11px}.v132-actions{position:sticky;bottom:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:12px 0 2px;background:linear-gradient(180deg,#ffffff00,#fff 24%);z-index:6}.v132-actions button{min-height:48px}.v132-full{min-width:0}.v132-full *{box-sizing:border-box}.v132-full h2,.v132-full h3,.v132-jc-card h3,.v132-jc-card p{overflow-wrap:anywhere}.v132-jc-card{width:100%;min-width:0;min-height:150px}.v132-jc-grid,.v132-tech-grid,.v132-summary,.v132-vehicle{min-width:0}.v132-history{max-height:240px;overflow:auto}.v132-full .purple{background:#7c3aed!important;color:#fff!important}@media(max-width:480px){.v132-jc-grid,.v132-tech-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.v132-jc-card{padding:10px;min-height:142px}.v132-vehicle{grid-template-columns:1fr}.v132-summary{grid-template-columns:repeat(3,minmax(0,1fr))}.v132-actions{grid-template-columns:repeat(2,minmax(0,1fr))}}';document.head.appendChild(s)}
window.v164JobListObserver=null;
window.v164ObserveJobListMore=function(){if(window.v164JobListObserver)window.v164JobListObserver.disconnect();const b=document.querySelector('.v164-load-more button');if(!b||!('IntersectionObserver' in window))return;window.v164JobListObserver=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){window.v164JobListObserver.disconnect();window.v164LoadMoreJobCards()}},{root:null,rootMargin:'300px'});window.v164JobListObserver.observe(b)};
window.v162SetJobListView=function(view){localStorage.setItem('zukaitJobListView',view==='list'?'list':'cards');document.querySelectorAll('.v162-view-switch button').forEach(b=>b.classList.toggle('active',b.dataset.view===(view==='list'?'list':'cards')));v74JobListRender()};
window.v74SetJobListStatus=function(st){let el=document.getElementById('v74jls');if(el)el.value=st;v74JobListRender()};
window.v74ClearJobListFilters=function(){['v74jlf','v74jlt','v74jlq'].forEach(id=>{let e=document.getElementById(id);if(e)e.value=''});[['v74jls','all'],['v74jle','all'],['v74jld','all'],['v74jlo','newest']].forEach(([id,v])=>{let e=document.getElementById(id);if(e)e.value=v});v74JobListRender()};
window.openSupervisorJobCardList=function(){
 try{
 let emps=[...new Set((state.assign||[]).filter(a=>a&&!a.cancelled&&a.job!==v74JLH).map(a=>String(a.emp)))].sort((a,b)=>v74JLP(a).name.localeCompare(v74JLP(b).name));
 let savedView=localStorage.getItem('zukaitJobListView')||'cards';let body='<div class="v214-jl-toolbar"><button type="button" class="v214-filter-toggle" onclick="v214ToggleJobFilters()">FILTERS ▴</button><div class="v162-view-switch"><button type="button" data-view="cards" class="'+(savedView==='list'?'':'active')+'" onclick="v162SetJobListView(\'cards\')">▦ CARDS</button><button type="button" data-view="list" class="'+(savedView==='list'?'active':'')+'" onclick="v162SetJobListView(\'list\')">☰ LIST</button></div></div><div id="v214JobFilters" class="v74-jlfilters"><label>From<input id="v74jlf" type="date" onchange="v74JobListRender()"></label><label>To<input id="v74jlt" type="date" onchange="v74JobListRender()"></label><label>Search<input id="v74jlq" placeholder="" oninput="v74JobListRender()"></label><label>Status<select id="v74jls" onchange="v74JobListRender()"><option value="all">All</option><option value="notstarted">Not Started</option><option value="working">Working</option><option value="paused">Paused</option><option value="exceeded">Exceeded</option><option value="finished">Finished</option><option value="delivered">Delivered</option><option value="repeat">Repeat</option><option value="ready">Ready for Delivery</option></select></label><label>Employee<select id="v74jle" onchange="v74JobListRender()"><option value="all">All Employees</option>'+emps.map(id=>'<option value="'+v74JLE(id)+'">'+v74JLE(v74JLP(id).name)+'</option>').join('')+'</select></label><label>Department<select id="v74jld" onchange="v74JobListRender()"><option value="all">All Departments</option><option value="denter">Denter</option><option value="painter">Painter</option><option value="mechanic">Mechanic</option></select></label><label>Sort<select id="v74jlo" onchange="v74JobListRender()"><option value="newest">Newest First</option><option value="oldest">Oldest First</option><option value="job">By Job Card Number</option></select></label></div><div id="v74jlsummary" class="v74-jl-summary"></div><div class="v74-export"><button class="secondary" onclick="v74ClearJobListFilters()">CLEAR</button><button class="green" onclick="v74ExportJobListExcel()">EXCEL</button><button class="blue" onclick="v74ExportJobListPDF()">PDF</button></div><div id="v74jlrows"></div>';
 if(typeof showSupervisorModal==='function')showSupervisorModal('📋 Job Card Details — All Job Cards',body);else if(typeof openModal==='function')openModal('<div class="section-title"><h2>📋 Job Card Details — All Job Cards</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body);setTimeout(v74JobListRender,0);clearTimeout(window.v74JobListLiveTimer);const v164Tick=()=>{if(!document.getElementById('v74jlrows')){window.v74JobListLiveTimer=null;return}if(document.visibilityState==='visible')v74JobListRender(true);window.v74JobListLiveTimer=setTimeout(v164Tick,document.visibilityState==='visible'?5000:30000)};window.v74JobListLiveTimer=setTimeout(v164Tick,5000);
 }catch(err){console.error('Job Card Details',err);if(typeof v74Msg==='function')v74Msg('Job Card Details could not open. Please retry.','Job Card Details')}
};
window.zukaitVehicleAliasIndex=window.zukaitVehicleAliasIndex||{
 key:s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,''),
 read(){try{return JSON.parse(localStorage.getItem('zukaitVehicleAliases')||'{}')}catch(_){return{}}},
 learn(alias,make,model){const k=this.key(alias),mk=String(make||'').trim(),md=String(model||'').trim();if(!k||!mk||!md)return;const all=this.read(),old=all[k]||{};all[k]={make:mk,model:md,count:Number(old.count||0)+1,lastUsedAt:Date.now()};try{localStorage.setItem('zukaitVehicleAliases',JSON.stringify(all))}catch(_){}},
 get(alias){return this.read()[this.key(alias)]||null}
};
window.zukaitNormalizeVehicle=function(make,model,vehicle){
 let mk=String(make||'').trim(),md=String(model||'').trim(),raw=String(vehicle||'').trim(),year='';
 const ym=(raw||[mk,md].join(' ')).match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);if(ym)year=ym[1];
 const stripYear=v=>String(v||'').replace(/\b(19\d{2}|20\d{2}|21\d{2})\b/g,' ').replace(/[._-]+/g,' ').replace(/\s+/g,' ').trim();
 raw=stripYear(raw);mk=stripYear(mk);md=stripYear(md);
 const learned=window.zukaitVehicleAliasIndex.get(raw||[mk,md].join(' '));if(learned)return{make:learned.make,model:learned.model,vehicle:(learned.make+' '+learned.model).trim(),year,learned:true};
 if(!mk&&!md&&raw){let p=raw.split(' ');mk=p.shift()||'';md=p.join(' ')}
 const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const makes={N:'Nissan',NIS:'Nissan',NISS:'Nissan',NISSAN:'Nissan',TOY:'Toyota',TOYO:'Toyota',TOYOTA:'Toyota',CH:'Chevrolet',CHEV:'Chevrolet',CHEVY:'Chevrolet',CHEVROLET:'Chevrolet',HON:'Honda',HONDA:'Honda',HYU:'Hyundai',HYUN:'Hyundai',HYUNDAI:'Hyundai',KIA:'Kia',LEX:'Lexus',LEXUS:'Lexus',MIT:'Mitsubishi',MITS:'Mitsubishi',MITSU:'Mitsubishi',MITSUBISHI:'Mitsubishi',MAZ:'Mazda',MAZDA:'Mazda',FORD:'Ford',F:'Ford',VW:'Volkswagen',VOLKSWAGEN:'Volkswagen',BMW:'BMW',BENZ:'Mercedes-Benz',MERC:'Mercedes-Benz',MERCEDES:'Mercedes-Benz',MERCEDESBENZ:'Mercedes-Benz',GMC:'GMC',JEEP:'Jeep',SUZ:'Suzuki',SUZUKI:'Suzuki',ISU:'Isuzu',ISUZU:'Isuzu',RENAULT:'Renault',REN:'Renault',MG:'MG',BYD:'BYD'};
 const smartTitle=v=>String(v||'').trim().split(/\s+/).map(x=>x?x.charAt(0).toUpperCase()+x.slice(1).toLowerCase():x).join(' ');
 let mkKey=key(mk);if(makes[mkKey])mk=makes[mkKey];else if(mk)mk=smartTitle(mk);
 md=String(md||'').replace(/\b(?:MODEL|MDL)\b/gi,' ').replace(/\s+/g,' ').trim();
 const modelKey=key(md),models={RAV4:'RAV4',LANDCRUISER:'Land Cruiser',PRADO:'Prado',COROLLA:'Corolla',CAMRY:'Camry',YARIS:'Yaris',VERSA:'Versa',SUNNY:'Sunny',PATROL:'Patrol',ALTIMA:'Altima',MAXIMA:'Maxima',MALIBU:'Malibu',TAHOE:'Tahoe',CAPTIVA:'Captiva',CRUZE:'Cruze',C300:'C300',C200:'C200',C180:'C180',CIVIC:'Civic',ACCORD:'Accord',CRV:'CR-V',HRV:'HR-V',TUCSON:'Tucson',ELANTRA:'Elantra',SONATA:'Sonata',SPORTAGE:'Sportage',SORENTO:'Sorento',CERATO:'Cerato',PAJERO:'Pajero',LANCER:'Lancer',CX5:'CX-5',CX9:'CX-9',MUSTANG:'Mustang',EXPLORER:'Explorer',ESCAPE:'Escape',ES350:'ES350',ES300:'ES300',ES250:'ES250',IS250:'IS250',IS300:'IS300',IS350:'IS350',GS300:'GS300',GS350:'GS350',LS460:'LS460',LS500:'LS500',RX300:'RX300',RX350:'RX350',RX450H:'RX450h',NX200:'NX200',NX300:'NX300',UX200:'UX200',GX460:'GX460',LX570:'LX570',LX600:'LX600'};
 if(models[modelKey])md=models[modelKey];else if(md&&/^[A-Za-z]+[0-9][A-Za-z0-9-]*$/.test(md.replace(/\s+/g,'')))md=md.replace(/\s+/g,'').toUpperCase();else if(md)md=smartTitle(md);
 return{make:mk,model:md,vehicle:(mk+' '+md).trim(),year,learned:false}
};
window.zukaitLearnVehicleAlias=function(raw,make,model){window.zukaitVehicleAliasIndex.learn(raw,make,model)};
window.zukaitRepairHistoricalVehicleIdentity=function(){
 const st=typeof state==='undefined'?null:state;if(!st||!Array.isArray(st.jobs))return{changed:0,scanned:0};
 let changed=0,scanned=0;
 st.jobs.forEach(j=>{
  if(!j||!j.no||String(j.no).trim().toUpperCase()==='ID001'||j.deleted)return;
  scanned++;
  const before={make:String(j.make||j.vehicleMake||j.brand||'').trim(),model:String(j.model||j.vehicleModel||'').trim(),vehicle:String(j.vehicle||'').trim(),year:String(j.year||j.modelYear||j.vehicleYear||'').trim()};
  const n=window.zukaitNormalizeVehicle(before.make,before.model,before.vehicle)||{};
  const make=String(n.make||before.make||'').trim(),model=String(n.model||before.model||'').trim(),vehicle=String(n.vehicle||(make+' '+model).trim()||before.vehicle).trim(),year=before.year||String(n.year||'').trim();
  if(!make||!model)return;
  const same=before.make===make&&before.model===model&&before.vehicle===vehicle&&(!year||before.year===year);
  if(same)return;
  j.make=make;j.brand=make;j.vehicleMake=make;j.model=model;j.vehicleModel=model;j.vehicle=vehicle;
  if(year&&!before.year){j.year=year;j.modelYear=year;j.vehicleYear=year}
  j.vehicleIdentityRepairedAt=j.vehicleIdentityRepairedAt||Date.now();
  changed++;
 });
 if(changed){
  try{if(typeof setLastAction==='function')setLastAction('Normalized '+changed+' historical vehicle identit'+(changed===1?'y':'ies'))}catch(_){}
  try{if(typeof save==='function')save()}catch(_){}
  try{window.dispatchEvent(new CustomEvent('zukait:vehicle-identities-repaired',{detail:{changed,scanned}}))}catch(_){}
 }
 return{changed,scanned}
};
(function repairHistoricalVehicleIdentities(){
 let tries=0,done=false;
 const later=typeof setTimeout==='function'?setTimeout:null;
 const run=()=>{if(done)return;tries++;const r=window.zukaitRepairHistoricalVehicleIdentity?.();if(r&&r.scanned){done=true;return}if(tries<12&&later)later(run,500)};
 if(later)later(run,0);else run();
})();
window.v132OpenSupervisorVehicleEdit=function(no){
 if(!me||!['Supervisor','Manager'].includes(me.role))return alert('Supervisor or Manager access required.');
 const j=(state.jobs||[]).find(x=>x&&String(x.no||'').trim().toUpperCase()===String(no||'').trim().toUpperCase());if(!j)return alert('Job Card not found.');
 if(j.receptionNo)return window.zukaitReception?.openRecord?.(j.receptionNo);
 const identity=window.zukaitJobCardMaster?.identity?.(j.no)||{},vehicle=String(identity.vehicle||j.vehicle||'').trim(),make=String(identity.make||j.make||j.brand||'').trim(),model=String(identity.model||j.model||'').trim();
 let normalized=window.zukaitNormalizeVehicle(make,model,vehicle),guessedMake=normalized.make,guessedModel=normalized.model
 const currentType=String(j.jobType||'Cash').toUpperCase(),isCash=currentType==='CASH',canEditType=!j.delivered||me.role==='Manager',canEditAmount=!j.delivered,hasAmount=Number(j.amount||0)>0,typeField=canEditType?'<label>Job Type<br><select id="v132SupJobType"><option value="Cash"'+(currentType==='CASH'?' selected':'')+'>Cash</option><option value="Insurance"'+(currentType==='INSURANCE'?' selected':'')+'>Insurance</option><option value="Credit"'+(currentType==='CREDIT'?' selected':'')+'>Credit</option></select></label><label id="v132InsuranceWrap" style="'+(currentType==='INSURANCE'?'':'display:none')+'">Insurance Company<br><select id="v132SupInsurance"><option value="">Select Insurance Company</option>'+['Almadina Insurance','Liva Insurance','Oman Qatar Insurance','Oman United Insurance','New India Insurance','DAMANA-Saudi Arabian Insurance','Muscat Insurance','Orient Insurance','Orange Card'].map(x=>'<option'+((String(j.insuranceCompany||j.insurance||'').trim().toUpperCase()===x.toUpperCase()||(x==='DAMANA-Saudi Arabian Insurance'&&String(j.insuranceCompany||j.insurance||'').trim().toUpperCase()==='SAICO')||(x==='Oman Qatar Insurance'&&String(j.insuranceCompany||j.insurance||'').trim().toUpperCase()==='OMAN QATAR'))?' selected':'')+'>'+v74JLE(x)+'</option>').join('')+'</select></label>':'',amountField=canEditAmount?'<label id="v132AmountWrap" style="'+(isCash?'':'display:none')+'">Amount (OMR)<br><input id="v132SupAmount" inputmode="decimal" placeholder="0.000" value="'+(hasAmount?v74JLE(Number(j.amount||0).toFixed(3)):'')+'"></label>':'';
 const body='<div class="notice"><b>Job Card:</b> '+v74JLE(j.no)+'</div><div class="grid"><label>Make<br><input id="v132SupMake" value="'+v74JLE(guessedMake)+'"></label><label>Model<br><input id="v132SupModel" value="'+v74JLE(guessedModel)+'"></label><label>Year<br>'+'<input id="v132SupYear" inputmode="numeric" maxlength="4" value="'+v74JLE(identity.year||j.year||j.modelYear||j.vehicleYear||'')+'" placeholder="4-digit year">'+'</label><label>Registration Number<br><input id="v132SupReg" value="'+v74JLE(j.reg||'')+'"></label>'+typeField+amountField+(j.delivered&&me.role==='Manager'?'<label>Correction Reason<br><textarea id="v132JobTypeReason" maxlength="2000" placeholder="Required for delivered Job Type correction"></textarea></label>':'')+'</div><div class="notice small">Vehicle details'+(canEditAmount?' and current Amount':'')+' can be corrected here. Job Card number, technicians and work-time history remain unchanged.</div><p><button class="green" onclick="v132SaveSupervisorVehicleEdit(\''+v74JLE(j.no)+'\')">SAVE CHANGES</button></p>';
 if(typeof showSupervisorModal==='function')showSupervisorModal('Edit Vehicle Details',body);else openModal(body);setTimeout(()=>{const s=document.getElementById('v132SupJobType'),w=document.getElementById('v132InsuranceWrap'),a=document.getElementById('v132AmountWrap');if(s)s.onchange=()=>{if(w)w.style.display=s.value==='Insurance'?'':'none';if(a)a.style.display=s.value==='Cash'?'':'none'}},0);
};
window.v132SaveSupervisorVehicleEdit=function(no){
 if(!me||!['Supervisor','Manager'].includes(me.role))return alert('Supervisor or Manager access required.');
 const j=(state.jobs||[]).find(x=>x&&String(x.no||'').trim().toUpperCase()===String(no||'').trim().toUpperCase());if(!j)return alert('Job Card not found.');
 if(j.receptionNo)return window.zukaitReception?.openRecord?.(j.receptionNo);
 const enteredMake=(document.getElementById('v132SupMake')?.value||'').trim(),enteredModel=(document.getElementById('v132SupModel')?.value||'').trim(),normalized=window.zukaitNormalizeVehicle(enteredMake,enteredModel,''),make=normalized.make,model=normalized.model,yr=window.zukaitReadVehicleYear?window.zukaitReadVehicleYear('v132SupYear'):{ok:true,value:String(document.getElementById('v132SupYear')?.value||'').trim()},year=yr.value,reg=(document.getElementById('v132SupReg')?.value||'').trim().toUpperCase();
 if(!make||!model||!reg)return alert('Make, Model and Registration Number are required.');if(!yr.ok)return alert('Enter a valid 4-digit vehicle year.');
 const amountEl=document.getElementById('v132SupAmount'),selectedType=String(document.getElementById('v132SupJobType')?.value||j.jobType||'Cash'),amount=amountEl&&!j.delivered&&selectedType==='Cash'?Number(String(amountEl.value||'').replace(/,/g,'')):Number(j.amount||0);if(amountEl&&selectedType==='Cash'&&(!Number.isFinite(amount)||amount<0))return alert('Enter a valid Amount in OMR.');
 const typeEl=document.getElementById('v132SupJobType'),jobType=typeEl?String(typeEl.value||'').trim():String(j.jobType||'Cash'),insuranceCompany=jobType==='Insurance'?String(document.getElementById('v132SupInsurance')?.value||'').trim():'';if(jobType==='Insurance'&&!insuranceCompany)return alert('Insurance Company is required.');if(j.delivered&&typeEl&&me.role!=='Manager')return alert('Only Manager can correct Job Type after delivery.');const typeChanged=String(j.jobType||'Cash')!==jobType,correctionReason=String(document.getElementById('v132JobTypeReason')?.value||'').trim();if(j.delivered&&typeChanged&&!correctionReason)return alert('Correction Reason is required for a delivered Job Card.');
 const before={make:j.make||j.brand||'',model:j.model||'',year:j.year||'',reg:j.reg||'',vehicle:j.vehicle||'',amount:Number(j.amount||0),jobType:String(j.jobType||'Cash'),insuranceCompany:String(j.insuranceCompany||j.insurance||'')},after={make,model,year,reg,vehicle:(make+' '+model).trim(),amount,jobType,insuranceCompany};
 if(before.make===after.make&&before.model===after.model&&String(before.year)===String(after.year)&&String(before.reg).toUpperCase()===after.reg&&before.amount===after.amount&&before.jobType===after.jobType&&before.insuranceCompany===after.insuranceCompany)return alert('No changes were made.');
 if(!confirm('Save corrected vehicle details'+(amountEl?' and Amount':'')+' for Job Card '+j.no+'?'))return;
 j.make=make;j.brand=make;j.model=model;j.year=year;j.reg=reg;j.vehicle=after.vehicle;if(amountEl&&!j.delivered&&jobType==='Cash')j.amount=amount;if(typeEl){j.jobType=jobType;if(jobType==='Insurance'){j.insuranceCompany=insuranceCompany;j.insurance=insuranceCompany}else{delete j.insuranceCompany;delete j.insurance}}
 state.jobVehicleEdits=state.jobVehicleEdits||[];state.jobVehicleEdits.push({job:j.no,before,after,by:me.id,byName:me.name||me.id,at:typeof now==='function'?now():Date.now()});if(before.jobType!==after.jobType||before.insuranceCompany!==after.insuranceCompany){state.jobTypeAudit=state.jobTypeAudit||[];state.jobTypeAudit.push({job:j.no,operation:'JOB_TYPE_CORRECTION',from:before.jobType,to:after.jobType,fromInsurance:before.insuranceCompany,toInsurance:after.insuranceCompany,preservedAmount:before.amount,reason:correctionReason,by:me.id,byName:me.name||me.id,at:typeof now==='function'?now():Date.now()})}if(amountEl&&jobType==='Cash'&&before.amount!==after.amount){state.financialAudit=state.financialAudit||[];state.financialAudit.push({job:j.no,operation:before.amount>0?'JOB_AMOUNT_EDIT':'JOB_AMOUNT_ADD',jobType:String(j.jobType||''),from:before.amount,to:after.amount,by:me.id,byName:me.name||me.id,at:typeof now==='function'?now():Date.now()})}
 if(typeof setLastAction==='function')setLastAction('Corrected vehicle details '+j.no);save();if(typeof closeSupervisorModal==='function')closeSupervisorModal();else if(typeof closeModal==='function')closeModal();render();setTimeout(()=>{if(typeof openSupervisorJobCardList==='function')openSupervisorJobCardList()},0);
};
function v74ExportData(){return v74JobListRows().map(x=>{let names=[...new Set(x.aa.map(a=>v74JLP(a.emp).name))],s=x.finished?'Finished':x.paused?'Paused':x.repeat?'Repeat':x.aa.some(a=>!a.completed)?'In Progress':'Unassigned';return[ x.ts?new Date(x.ts).toLocaleDateString():'',x.j.no||'',x.j.vehicle||'',x.j.reg||'',names.join(', '),s]})}
window.v74ExportJobListExcel=function(){let rows=[['Date','Job Card','Vehicle','Registration','Employee','Status'],...v74ExportData()],csv='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');if(window.AndroidBridge&&AndroidBridge.saveExportFile){AndroidBridge.saveExportFile('Zukait_Job_Card_List.csv','text/csv',btoa(unescape(encodeURIComponent(csv))));return}v74Msg('Export is not available on this device.','Excel Export')};
window.v74ExportJobListPDF=function(){let rows=v74ExportData(),html='<html><head><meta charset="utf-8"><style>body{font-family:sans-serif;padding:20px}h2{text-align:center}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #999;padding:6px;text-align:left}th{background:#eee}</style></head><body><h2>ZUKAIT AUTO — JOB CARD LIST</h2><table><tr><th>Date</th><th>Job Card</th><th>Vehicle</th><th>Registration</th><th>Employee</th><th>Status</th></tr>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v74JLE(v)+'</td>').join('')+'</tr>').join('')+'</table></body></html>';if(typeof window.v110ReportActions==='function'){window.v110ReportActions(html,'Zukait_Job_Card_List.pdf');return}if(window.AndroidBridge&&AndroidBridge.printHtml){AndroidBridge.printHtml(html)}else{let w=window.open('','_blank');if(w){w.document.write(html);w.document.close();w.print()}}};


/* V75.1 ID001 SAFE AUTHORITY — START/STOP only, isolated from productive KPIs, no auto-finish. */
(function(){'use strict';
 const H='ID001';
 const safeUser=id=>{try{return user(id)||{name:id}}catch(_){return{name:id}}};
 const openHold=emp=>(state.assign||[]).filter(a=>a&&a.job===H&&a.emp===emp&&!a.cancelled&&!a.completed).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0]||null;
 const openNormal=emp=>(state.assign||[]).filter(a=>a&&a.job!==H&&a.emp===emp&&!a.cancelled&&!a.completed);
 const availableForIdeal=emp=>!activeSession(emp)&&!openHold(emp);
 window.v75IdealAvailableEmployees=()=>users.filter(u=>u&&u.role==='Employee'&&availableForIdeal(u.id));
 const assFor=s=>{if(!s)return null;return (state.assign||[]).find(a=>a&&a.id===s.assignmentId)||openHold(s.emp)};
 const isHoldAssignment=a=>!!a&&a.job===H;
 const isHoldSession=x=>!!x&&x.job===H;

 // Disable every older automatic ID001 completion path. ID001 stops only when the employee presses STOP.
 window.v38CheckID001=function(){return false};

 // Authoritative ID001 assignment creation. A technician can have only one open ID001 assignment.
 const oldAssign=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes,reason,registration,vehicle){
   if(no!==H)return typeof oldAssign==='function'?oldAssign.apply(this,arguments):undefined;
   const m=0;
   const existing=openHold(emp);
   if(existing){const n=safeUser(emp).name||emp;if(typeof v74Msg==='function')return v74Msg('ID001 is already assigned to '+n+'. Stop/complete the existing Ideal Time card before assigning another.','Ideal Time');return alert('ID001 is already assigned to '+n);}
   const active=activeSession(emp);
   // A paused productive JC stays open for later resume, but must not block ID001.
   // Only a currently running session blocks ID001, preserving the one-running-session rule.
   if(active){const n=safeUser(emp).name||emp;if(typeof v74Msg==='function')return v74Msg(n+' already has running workshop work. Pause or finish it before assigning ID001.','Ideal Time');return alert(n+' already has running workshop work.');}
   state.assign=state.assign||[];
   const a={id:uid(),job:H,emp:emp,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:1,idealReason:String(reason||'').trim().slice(0,240),idealRegistration:String(registration||'').trim().slice(0,40),idealRegistrationKey:window.zukaitRegistration?.key?.(registration)||'',idealVehicle:String(vehicle||'').trim().slice(0,120),assignedBy:me&&me.id?me.id:'SYSTEM',assignedAt:now()};
   state.assign.push(a);
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+(safeUser(emp).name||emp));
   save();render();return a;
 };

 // The common ID001 card may be assigned to many available employees at the same time.
 // Each employee receives an independent assignment and independent START/STOP session.
 window.v75AssignIdealToAvailable=function(minutes,employeeIds){
   const m=Number(minutes);if(!Number.isFinite(m)||m<1)return {ok:false,reason:'invalid_time',assigned:[]};
   const wanted=Array.isArray(employeeIds)&&employeeIds.length?new Set(employeeIds.map(String)):null;
   const list=users.filter(u=>u&&u.role==='Employee'&&(!wanted||wanted.has(String(u.id)))&&availableForIdeal(u.id));
   if(!list.length)return {ok:false,reason:'none_available',assigned:[]};
   state.assign=state.assign||[];const ts=now(),by=me&&me.id?me.id:'SYSTEM',created=[];
   for(const u of list){const a={id:uid(),job:H,emp:u.id,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:1,assignedBy:by,assignedAt:ts};state.assign.push(a);created.push(a);}
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+created.length+' available staff');
   save();render();return {ok:true,assigned:created.map(a=>a.emp)};
 };

 // Employee work controls: ID001 START / STOP only and exact assignmentId binding.
 const oldStart=window.start,oldPause=window.pause,oldFinish=window.finish;
 window.start=function(no){
   if(no!==H)return typeof oldStart==='function'?oldStart.apply(this,arguments):undefined;
   if(!me||me.role!=='Employee')return;
   if(activeSession(me.id)){if(typeof v74Msg==='function')return v74Msg('You already have an active job. Stop or finish it before starting ID001.','One Job at a Time');return alert('You already have an active job.');}
   const a=openHold(me.id);if(!a){if(typeof v74Msg==='function')return v74Msg('No open ID001 assignment was found for you.','Ideal Time');return alert('No open ID001 assignment was found.');}
   state.sessions=state.sessions||[];
   state.sessions.push({id:uid(),assignmentId:a.id,job:H,emp:me.id,start:now(),end:null,paused:false,rework:false,idealCard:true,idealSafeVersion:1});
   if(typeof setLastAction==='function')setLastAction('Started ID001');
   save();render();
 };
 window.pause=function(){
   const x=me&&activeSession(me.id);
   if(x&&x.job===H){if(typeof v74Msg==='function')return v74Msg('ID001 Ideal Time Card uses START / STOP only. Pause is not available.','Ideal Time');return alert('ID001 uses START / STOP only.');}
   return typeof oldPause==='function'?oldPause.apply(this,arguments):undefined;
 };
 window.finish=function(){
   const x=me&&activeSession(me.id);
   if(!x||x.job!==H)return typeof oldFinish==='function'?oldFinish.apply(this,arguments):undefined;
   const a=assFor(x);
   if(!a){if(typeof v74Msg==='function')return v74Msg('The active ID001 assignment could not be found. No data was changed.','Ideal Time');return;}
   const stop=()=>{const ts=now();x.end=ts;x.finished=true;x.paused=false;x.idealCard=true;a.completed=true;a.completedAt=ts;a.cancelled=false;if(typeof setLastAction==='function')setLastAction('Stopped ID001');save();if(typeof closeModal==='function')try{closeModal()}catch(_){}render();};
   if(typeof openModal==='function'){openModal('<div class="v74-d"><h2>■ Stop Ideal Time</h2><div class="notice">Stop ID001 Ideal Time Card now?</div><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="danger" id="v75id001stop">■ STOP</button></div></div>');setTimeout(()=>{const b=document.getElementById('v75id001stop');if(b)b.onclick=stop},0);return;}
   if(confirm('Stop ID001 Ideal Time Card?'))stop();
 };

 // ID001 is waiting/ideal time, never productive Actual, Efficiency, Incentive or Labour Cost.
 const oldLabour=window.labourCost;
 window.labourCost=function(a){if(isHoldAssignment(a))return 0;return typeof oldLabour==='function'?oldLabour.apply(this,arguments):0};

 const oldMonthlySuggested=window.monthlySuggestedMinutes;
 if(typeof oldMonthlySuggested==='function')window.monthlySuggestedMinutes=function(emp,from,to){
   // Confirmed workshop rule: ID001 allocated/suggested time counts in monthly Suggested Time.
   // It remains excluded from productive Actual, Efficiency, Incentive, Overtime and Labour Cost.
   return (state.assign||[]).filter(a=>a&&a.emp===emp&&!a.cancelled&&(a.assignedAt||0)>=from&&(a.assignedAt||0)<to).reduce((n,a)=>n+(+a.suggested||0),0);
 };
 const oldMonthlyActual=window.monthlyNormalActualMinutes;
 if(typeof oldMonthlyActual==='function')window.monthlyNormalActualMinutes=function(emp,from,to){
   return (state.sessions||[]).filter(x=>x&&x.emp===emp&&x.job!==H&&x.start<to&&(x.end||Date.now())>from).reduce((sum,x)=>{const st=Math.max(+x.start||0,from),en=Math.min(+(x.end||Date.now()),to);if(en<=st)return sum;try{return sum+(typeof window.sessionNormalMinutes==='function'?window.sessionNormalMinutes({start:st,end:en},en):(en-st)/60000)}catch(_){return sum+(en-st)/60000}},0);
 };

 // Replace the old ID001 refresh path so it can never auto-finish or recursively render all dashboards.
 const oldRefresh=window.refreshActiveRunningTime;
 window.refreshActiveRunningTime=function(){
   const x=me&&me.role==='Employee'?(window.zukaitEmployeeDisplaySession?.(me.id)||null):null;
   if(!x||x.job!==H)return typeof oldRefresh==='function'?oldRefresh.apply(this,arguments):undefined;
   const a=assFor(x),elapsed=Math.max(0,(Date.now()-(+x.start||Date.now()))/60000),allocated=a?(+a.suggested||0):0;
   const put=(id,val)=>{const e=document.getElementById(id);if(e)e.textContent=val};
   put('activeRunningTime',fmt(elapsed));put('currentSuggested',fmt(allocated));put('currentActual',fmt(elapsed));put('currentRemaining',fmt(Math.max(0,allocated-elapsed)));put('currentExceeded',fmt(0));
 };

 // Final UI safety: ID001 always shows STOP, never PAUSE. Any legacy renderer error is contained instead of blanking all staff screens.
 function decorate(){
   if(!me||me.role!=='Employee')return;
   const x=window.zukaitEmployeeDisplaySession?.(me.id)||null;
   if(!x||x.job!==H)return;
   const root=document.getElementById('employeeView');if(!root)return;
   root.querySelectorAll('button').forEach(b=>{const t=(b.textContent||'').toUpperCase();if(t.includes('PAUSE'))b.style.display='none';if(t.includes('FINISH')){b.textContent='■ STOP';b.classList.remove('green');b.classList.add('danger')}});
 }
 const wrap=(name,rootId)=>{
   const prev=window[name];if(typeof prev!=='function')return;
   window[name]=function(){try{const r=prev.apply(this,arguments);setTimeout(decorate,0);return r}catch(err){console.error('Safe render recovery',name,err);const root=document.getElementById(rootId);if(root){root.innerHTML='<div class="card"><h2>Zukait Time Track</h2><div class="notice"><b>Screen recovery mode</b><br>The shared data is safe. Please close and reopen this screen.</div></div>';}return undefined}};
 };
 wrap('renderEmployee','employeeView');wrap('renderSupervisor','supervisorView');wrap('renderManager','managerView');
 
 // Final screenshot-style Employee dashboard built on the stable renderer only.
 // No legacy renderEmployee chain is called here.
 window.renderEmployee=function(){
   if(!me||me.role!=='Employee')return;
   const root=document.getElementById('employeeView');if(!root)return;
   root.classList.remove('hidden');
   const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const fm=v=>{try{return fmt(Math.max(0,+v||0))}catch(_){return Math.round(+v||0)+'m'}};
   const jj=no=>{try{return job(no)||{no:no,vehicle:no===H?'Ideal Time Card':'—',reg:no===H?'Waiting':'—'}}catch(_){return{no:no,vehicle:'—',reg:'—'}}};
   const actual=a=>{try{return Math.max(0,totalForAssignment(a)||0)}catch(_){return 0}};
   const clock=t=>new Date(t).toLocaleTimeString('en-OM',{timeZone:'Asia/Muscat',hour:'2-digit',minute:'2-digit',hour12:true});
   const date=t=>new Date(t).toLocaleDateString('en-OM',{timeZone:'Asia/Muscat',weekday:'short',day:'2-digit',month:'short',year:'numeric'});
   const car=()=>'<div class="v75s-car v82-logo-fallback" aria-label="Unknown vehicle manufacturer"><span class="v80-generic-car">🚘</span></div>';
   const v82EV=v=>/(^|[\\s\\-_/])ev($|[\\s\\-_/])/i.test(String(v||''));
   const vehicleBrand=v=>{const s=String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[._/]+/g,' ').replace(/\s+/g,' ').trim();const mainBrands=[['Mercedes-Benz','mercedes-benz.svg',/\b(?:mercedes(?:[ -]?benz)?|benz)\b/],['BMW','bmw.svg',/\bbmw\b/],['Land Rover','land-rover.svg',/\b(?:land[ -]?rover|range[ -]?rover)\b/],['Lexus','lexus.svg',/\blexus\b/],['Jaguar','jaguar.svg',/\bjaguar\b/],['Toyota','toyota.svg',/\btoyota\b/],['Nissan','nissan-logo.svg',/\bnissan\b/],['Infiniti','infiniti-logo.svg',/\binfiniti\b/],['Porsche','porsche.svg',/\bporsche\b/],['Audi','audi.svg',/\baudi\b/],['Volkswagen','volkswagen.svg',/\b(?:volkswagen|vw)\b/],['Volvo','volvo.svg',/\bvolvo\b/],['Mitsubishi','mitsubishi.svg',/\bmitsubishi\b/],['Mazda','mazda.svg',/\bmazda\b/],['Jeep','jeep.svg',/\bjeep\b/],['Hyundai','hyundai-logo.svg',/\bhyundai\b/],['Kia','kia-logo.svg',/\bkia\b/],['Genesis','genesis-logo.svg',/\bgenesis\b/],['Ford','ford.svg',/\bford\b/],['BYD','byd-logo.svg',/\bbyd\b/],['Jetour','jetour.svg',/\bjetour\b/],['Geely','geely.svg',/\bgeely\b/],['Lincoln','lincoln.svg',/\blincoln\b/],['Chrysler','chrysler.svg',/\bchrysler\b/],['Isuzu','isuzu.svg',/\bisuzu\b/],['RAM','ram.svg',/\bram\b/],['Suzuki','suzuki.svg',/\bsuzuki\b/],['Renault','renault.svg',/\brenault\b/],['Peugeot','peugeot.svg',/\bpeugeot\b/],['Citroën','citroen.svg',/\bcitroen\b/],['Škoda','skoda.svg',/\bskoda\b/],['Bentley','bentley.svg',/\bbentley\b/],['Rolls-Royce','rolls-royce.svg',/\brolls[ -]?royce\b/],['Aston Martin','aston-martin.svg',/\baston[ -]?martin\b/],['Ferrari','ferrari.svg',/\bferrari\b/],['McLaren','mclaren.svg',/\bmclaren\b/],['MAN','man.svg',/\bman\b/],['GWM','gwm.svg',/\b(?:great[ -]?wall|gwm)\b/],['Shacman','shacman.svg',/\b(?:shacman|shaanxi)\b/]];for(const b of mainBrands)if(b[2].test(s))return{name:b[0],file:b[1]};const brands=[
[/mercedes|merc|benz|c[ -]?class|e[ -]?class|s[ -]?class|g[ -]?class|gle|glc|gls|gla|glb|cla|cls|viano|vito|sprinter/,'Mercedes-Benz','mercedes-benz.svg'],[/\\bbmw\\b|\\b(?:x1|x3|x4|x5|x6|x7|m2|m3|m4|m5|m8|i4|i5|i7|ix|z4)\\b/,'BMW','bmw.svg'],[/land rover|range rover|defender|discovery|evoque|velar/,'Land Rover','land-rover.svg'],[/\\blexus\\b|\\b(?:es|is|ls|ux|nx|rx|gx|lx) ?(?:250|300|350|450|460|500|570|600)?\\b/,'Lexus','lexus.svg'],[/\\bjaguar\\b|f[ -]?pace|e[ -]?pace|i[ -]?pace|f[ -]?type|xe|xf|xj/,'Jaguar','jaguar.svg'],[/\\btoyota\\b|camry|corolla|land cruiser|landcruiser|lc ?(?:70|76|78|79|100|200|300)|prado|hilux|fortuner|hiace|rav ?4|yaris|avalon|innova|rush|raize|crown|supra/,'Toyota','toyota.svg'],[/\\bnissan\\b|patrol|super ?safari|safari|x[ -]?trail|rogue|pathfinder|navara|urvan|sunny|altima|maxima|kicks|qashqai|armada|murano|sentra|tiida|370 ?z/,'Nissan','nissan-logo.svg'],[/\\binfiniti\\b|\\b(?:q50|q60|q70|qx50|qx55|qx60|qx80)\\b/,'Infiniti','infiniti-logo.svg'],[/\\bporsche\\b|cayenne|macan|panamera|taycan|boxster|cayman/,'Porsche','porsche.svg'],[/\\baudi\\b|\\b(?:a3|a4|a5|a6|a7|a8|q2|q3|q5|q7|q8|e-tron)\\b/,'Audi','audi.svg'],[/volkswagen|\\bvw\\b|tiguan|touareg|teramont|passat|jetta|golf/,'Volkswagen','volkswagen.svg'],[/\\bvolvo\\b|\\b(?:xc40|xc60|xc90|s60|s90|v60|v90)\\b/,'Volvo','volvo.svg'],[/mitsubishi|pajero|montero|outlander|attrage|eclipse cross|xpander/,'Mitsubishi','mitsubishi.svg'],[/\\bmazda\\b|\\b(?:cx-?3|cx-?30|cx-?5|cx-?60|cx-?9|cx-?90|mazda ?3|mazda ?6|mx-?5)\\b/,'Mazda','mazda.svg'],[/\\bjeep\\b|wrangler|cherokee|compass|renegade|gladiator/,'Jeep','jeep.svg'],[/\\bhyundai\\b|tucson|santa fe|palisade|elantra|accent|sonata|creta|venue|ioniq/,'Hyundai','hyundai-logo.svg'],[/\\bkia\\b|\\b(?:picanto|rio|cerato|forte|k3|k4|k5|k8|k9|sportage|sorento|seltos|sonet|carens|carnival|telluride|stinger|niro|soul|optima|cadenza|mohave|pegas|ev3|ev4|ev5|ev6|ev9)\\b/,'Kia','kia-logo.svg'],[/\\bgenesis\\b|\\b(?:g70|g80|g90|gv60|gv70|gv80)\\b/,'Genesis','genesis-logo.svg'],[/\\bford\\b|\\b(?:mustang|f-?150|ranger|everest|explorer|expedition|escape|edge|bronco|territory|taurus|focus|fusion|ecosport)\\b/,'Ford','ford.svg'],[/\\bbyd\\b|atto ?3|seal(?:ion)? ?[5-7]?|dolphin|han|tang|song plus/,'BYD','byd-logo.svg'],[/\\bjetour\\b|x70|x90|t2/,'Jetour','jetour.svg'],[/\\bgeely\\b|coolray|monjaro|emgrand|okavango|starray/,'Geely','geely.svg'],[/\\blincoln\\b/,'Lincoln','lincoln.svg'],[/\\bchrysler\\b/,'Chrysler','chrysler.svg'],[/\\bisuzu\\b/,'Isuzu','isuzu.svg'],[/\\bram\\b/,'RAM','ram.svg'],[/\\bsuzuki\\b|jimny|vitara|ertiga|baleno|swift|dzire|ciaz/,'Suzuki','suzuki.svg'],[/\\brenault\\b|duster|koleos|megane|captur|symbol/,'Renault','renault.svg'],[/peugeot|\\b(?:2008|3008|5008)\\b/,'Peugeot','peugeot.svg'],[/citro[eë]n/,'Citroën','citroen.svg'],[/\\bskoda\\b|škoda/,'Škoda','skoda.svg'],[/\\bbentley\\b/,'Bentley','bentley.svg'],[/rolls[ -]?royce/,'Rolls-Royce','rolls-royce.svg'],[/aston[ -]?martin/,'Aston Martin','aston-martin.svg'],[/\\bferrari\\b/,'Ferrari','ferrari.svg'],[/mclaren/,'McLaren','mclaren.svg'],[/\\bman\\b/,'MAN','man.svg'],[/great wall|\\bgwm\\b/,'GWM','gwm.svg']
];for(const b of brands)if(b[0].test(s))return{name:b[1],file:b[2]};return null};
   const vehicleBadge=v=>{const b=vehicleBrand(v),ev=v82EV(v),evBadge=ev?'<span class="v82-ev-badge">⚡ EV</span>':'';if(!b)return'<div class="v82-vehicle-mark">'+car()+evBadge+'</div>';return'<div class="v82-vehicle-mark"><div class="v82-brand-logo" title="'+esc(b.name)+'"><img src="vehicle-logos/'+esc(b.file)+'" alt="'+esc(b.name)+' logo" onerror="this.parentElement.outerHTML=\'<div class=&quot;v75s-car v82-logo-fallback&quot; aria-label=&quot;Logo unavailable&quot;><span class=&quot;v80-generic-car&quot;>🚘</span></div>\'"></div>'+evBadge+'</div>'};
   const all=(state.assign||[]).filter(a=>a&&a.emp===me.id&&!a.cancelled);
   const open=all.filter(a=>!a.completed).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0));
   const done=all.filter(a=>a.completed).sort((a,b)=>(b.completedAt||0)-(a.completedAt||0));
   const active=window.zukaitEmployeeDisplaySession?.(me.id)||null,aa=active?((state.assign||[]).find(a=>a&&a.id===active.assignmentId)||open.find(a=>a.job===active.job)):null;
   const j=active?jj(active.job):null,ac=aa?actual(aa):0,sg=aa?(+aa.suggested||0):0,remain=Math.max(0,sg-ac),over=Math.max(0,ac-sg),hold=!!active&&active.job===H;
   const startTime=active?clock(active.start):'—',running=active&&aa?fm(actual(aa)):'0h 00m';

   if(!document.getElementById('v75stableEmployeeStyle')){
     const st=document.createElement('style');st.id='v75stableEmployeeStyle';st.textContent=`
#employeeView.v75s{font-family:Arial,Helvetica,sans-serif;color:#071b3d;background:#eef5fa;padding:0 0 24px}
.v75s-brand{margin:-2px -2px 12px;padding:16px 18px;background:linear-gradient(145deg,#12324e,#061827);color:#fff;display:flex;align-items:center;gap:12px;border-radius:0 0 18px 18px;box-shadow:0 8px 18px #0b1d2c30}
.v82-vehicle-mark{display:flex;align-items:center;gap:5px;flex:0 0 auto;min-height:38px;margin:5px 0 7px}.v82-brand-logo{width:58px;height:38px;border-radius:9px;background:#fff;display:grid;place-items:center;padding:5px;box-sizing:border-box;box-shadow:inset 0 0 0 1px #d8e4ee,0 3px 7px #17324b18;overflow:hidden}.v82-brand-logo img{display:block;width:100%;height:100%;object-fit:contain}.v82-ev-badge{display:inline-flex;align-items:center;white-space:nowrap;padding:6px 8px;border-radius:12px;background:#e7f8ff;border:1px solid #76c9e8;color:#07577a;font-size:11px;font-weight:1000}.v82-logo-fallback{margin:0}.v75s-logo{width:46px;height:46px;border-radius:12px;background:#fff;color:#0d3153;display:grid;place-items:center;font-size:28px;font-weight:1000;font-style:italic;box-shadow:inset 0 -4px 0 #dce5ec,0 4px 10px #0003}
.v75s-brand h2{margin:0;font-size:21px}.v84-emp-account{margin-left:auto;width:46px;height:42px;padding:0;border-radius:12px;background:#ffffff18!important;border:1px solid #ffffff42!important;color:#fff!important;font-size:25px;line-height:1;box-shadow:none!important}.v75s-brand small{display:block;color:#cbd5e1;font-size:10px;letter-spacing:.08em;margin-top:2px}.v75s-menu{margin-left:auto;font-size:28px}
.v75s-identity{margin:0 10px 12px;background:linear-gradient(145deg,#fff,#f5f8fb);border:1px solid #dce5ee;border-radius:20px;min-height:58px;padding:0 18px;display:flex;align-items:center;box-shadow:0 7px 16px #17324b18,inset 0 1px #fff}
.v75s-identity b{font-size:19px}.v75s-online{margin-left:auto;background:#eaffea;border:1px solid #8cde96;border-radius:22px;padding:9px 13px;font-size:12px;font-weight:900;color:#174526;box-shadow:0 3px 8px #45b65b22}.v75s-online i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#15953a;margin-right:6px}
.v75s-shell{margin:0 10px 14px;padding:12px;background:linear-gradient(145deg,#fff,#f8fbfe);border:1px solid #d8e4ee;border-radius:22px;box-shadow:0 12px 24px #17324b20,0 2px 0 #fff inset}
.v75s-top{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(145px,.8fr);gap:12px}
.v75s-live{min-height:108px;padding:16px 17px;border-radius:19px;background:linear-gradient(145deg,#f3ffd8,#bceba9);display:flex;align-items:center;gap:12px;border:1px solid #b3de9c;box-shadow:inset 0 3px 8px #fff9,0 5px 10px #7daa6827}
.v75s-live.off{background:linear-gradient(135deg,#fff3c4 0%,#ffd46b 48%,#ffbd59 100%);border-color:#e9a62d!important;color:#603900;box-shadow:inset 0 2px 0 #fff9,inset 0 -10px 24px #f59e0b18,0 9px 22px #d88a263d!important}.v75s-live.off:after{background:linear-gradient(180deg,rgba(255,255,255,.42),rgba(255,255,255,0))!important}.v75s-live.off .v75s-gear{background:linear-gradient(145deg,#fffdf1,#fff0ad);color:#a94700;border:1px solid #efbd55;box-shadow:inset 0 2px 5px #fff,0 5px 13px #a947002c}.v75s-live.off h2{color:#873c00;letter-spacing:.025em;text-shadow:0 1px #fff8}.v75s-live.off p{color:#603900;font-weight:900}.v75s-gear{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;background:#fff8;font-size:28px;box-shadow:inset 0 -4px 8px #0001,0 4px 10px #0001}.v75s-live h2{margin:0;font-size:22px}.v75s-live p{margin:4px 0 0;font-size:13px}
.v75s-clock{border-radius:19px;background:linear-gradient(145deg,#fff9dc,#f6ddb1);padding:12px;display:flex;flex-direction:column;justify-content:center;text-align:center;border:1px solid #efcf91;box-shadow:inset 0 3px 8px #fff9,0 5px 10px #af864327}.v75s-clock b{font-size:21px}.v75s-clock small{font-size:10px;margin-top:4px}
.v75s-hero{margin:12px 0 10px;padding:12px 14px;border-radius:18px;background:linear-gradient(145deg,#fff,#f7fafc);border:1px solid #e1e8ef;display:flex;align-items:center;min-height:82px;box-shadow:inset 0 2px #fff,0 4px 10px #0f17220d}.v75s-jno{font-size:16px;font-weight:1000;color:#4b6478;letter-spacing:.04em}.v75s-vehicle{font-size:25px;font-weight:1000;margin-top:5px;line-height:1.05}.v75s-reg{font-size:15px;font-weight:800;color:#536779;margin-top:5px}.v75s-hero .v75s-car{margin-left:auto}
.v75s-car{position:relative;width:78px;height:46px;flex:0 0 78px}.v75s-car .body{position:absolute;left:5px;right:5px;bottom:9px;height:19px;background:#17324e;border-radius:13px 17px 7px 7px;box-shadow:inset 0 -5px #07182740}.v75s-car .roof{position:absolute;left:20px;top:6px;width:39px;height:18px;background:#385a74;transform:skew(-19deg);border-radius:9px 9px 2px 2px}.v75s-car b{position:absolute;bottom:2px;width:14px;height:14px;border-radius:50%;background:#101820;border:4px solid #d6dde3}.v75s-car .w1{left:14px}.v75s-car .w2{right:13px}
.v75s-timepair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:8px 0 12px;align-items:center}.v80-gauge{--g:#16a34a;--p:0deg;position:relative;aspect-ratio:1/1;max-width:190px;width:100%;margin:auto;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--g) var(--p),#dce6ee 0);box-shadow:0 7px 16px #17324b1f}.v80-gauge:before{content:'';position:absolute;inset:12px;border-radius:50%;background:#fff;box-shadow:inset 0 2px 8px #17324b14}.v80-gauge-inner{position:relative;z-index:1;text-align:center;padding:8px;line-height:1.05}.v80-gauge-title{display:block;font-size:10px;font-weight:1000;letter-spacing:.04em;color:#526779}.v80-gauge b{display:block;font-size:24px;margin:7px 0 5px;color:#071b3d}.v80-gauge small{display:block;font-size:9px;font-weight:900;color:var(--g)}.v80-gauge .v80-start{margin-top:5px;color:#64748b;font-size:8px;font-weight:800}.v80-green{--g:#16a34a}.v80-blue{--g:#2583d8}.v80-orange{--g:#e98613}.v80-red{--g:#dc2626}.v80-gauge.v80-red:before{background:rgba(255,247,247,.72)}.v80-gauge.v80-red b{color:#b91c1c}
/* V89 Liquid Glass gauges — preserve status colors while matching the Employee glass language. */
.v80-gauge{backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%);background:conic-gradient(var(--g) var(--p),rgba(220,230,238,.56) 0);border:1px solid rgba(255,255,255,.48);box-shadow:inset 0 1px 0 rgba(255,255,255,.76),0 12px 28px rgba(15,23,42,.17)}
.v80-gauge:before{background:radial-gradient(circle at 32% 22%,rgba(255,255,255,.82),rgba(255,255,255,.56) 38%,rgba(244,249,252,.48) 100%);border:1px solid rgba(255,255,255,.60);box-shadow:inset 0 1px 0 rgba(255,255,255,.90),inset 0 -12px 24px rgba(148,163,184,.08)}
.v80-gauge:after{content:'';position:absolute;left:20%;right:20%;top:8%;height:22%;border-radius:50%;background:linear-gradient(180deg,rgba(255,255,255,.68),rgba(255,255,255,.04));pointer-events:none;z-index:1}
.v80-gauge-inner{z-index:2}.v80-gauge b{font-size:26px}.v80-gauge-title{font-size:11px}.v80-gauge small{font-size:10px}
/* V100 Employee gauge clarity: dashboard-style arc, clear USED/LEFT labels, status-coloured remaining time. */
.v80-rpm-gauge{overflow:hidden;background:conic-gradient(from 225deg,var(--g) 0 var(--p),rgba(203,213,225,.42) var(--p) 360deg)!important;border:2px solid rgba(255,255,255,.72);box-shadow:inset 0 0 0 5px rgba(15,23,42,.035),0 12px 26px rgba(15,23,42,.16)}
.v80-rpm-gauge:before{inset:15px!important;background:radial-gradient(circle at 50% 38%,#fff 0,#f8fbfd 62%,#edf3f7 100%)!important}
.v80-rpm-gauge:after{left:24%!important;right:24%!important;top:10%!important;height:16%!important}
.v80-rpm-gauge .v80-gauge-inner{margin-top:16px}.v80-rpm-gauge .v80-gauge-title{font-size:13px;font-weight:1000;letter-spacing:.055em}.v80-rpm-gauge b{font-size:29px!important;margin:6px 0 4px!important}.v80-rpm-gauge small{font-size:12px!important;font-weight:1000!important;letter-spacing:.035em}
.v80-rpm-gauge.v80-red b,.v80-rpm-gauge.v80-red small{color:#dc2626!important}
.v75s-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.v75s-metric{border-radius:17px;padding:14px 7px;min-height:68px;display:flex;flex-direction:column;justify-content:center;text-align:center;border:1px solid;box-shadow:inset 0 3px 6px #fff8,0 5px 10px #0000000f}.v75s-metric span{display:block;font-size:11px;font-weight:900;line-height:1.15}.v75s-metric b{display:block;font-size:21px;margin-top:7px;white-space:nowrap}.v75s-metric.alloc{background:#e8f2ff;border-color:#bad4f1}.v75s-metric.actual{background:#e7f8ea;border-color:#b8dfc0}.v75s-metric.remain{background:#fff7d9;border-color:#ecd487}.v75s-metric.over{background:#ffe7e7;border-color:#efb6b6}
.v75s-request{display:block;width:100%;margin:11px 0 0;padding:13px 10px;border-radius:14px;background:linear-gradient(#3587ef,#1768cc);font-weight:1000;font-size:15px;box-shadow:0 6px 0 #0d4f9e,0 10px 16px #1768cc36}
.v75s-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:11px}.v75s-actions.one{grid-template-columns:1fr}.v75s-actions button{min-height:55px;border-radius:15px;font-size:15px;font-weight:1000}.v75s-pause{background:linear-gradient(#f59e0b,#d97706)!important;box-shadow:0 6px 0 #a65304,0 10px 16px #d9770632}.v75s-finish{background:linear-gradient(#22a447,#128134)!important;box-shadow:0 6px 0 #086626,0 10px 16px #15803d32}
.v75s-allotted-head{margin:0 10px;padding:13px 14px;border-radius:18px;background:linear-gradient(145deg,#12324e,#061827);color:#fff;display:flex;align-items:center;gap:11px;box-shadow:0 7px 0 #04121f,0 12px 20px #0618272c}.v75s-allotted-head h2{margin:0;font-size:19px}.v75s-allotted-head p{margin:3px 0 0;color:#cbd5e1;font-size:10px}.v75s-count{margin-left:auto;background:#fff1;color:#fff;border:1px solid #ffffff33;border-radius:20px;padding:7px 10px;font-size:11px;font-weight:900}
.v75s-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 10px}.v75s-card{position:relative;background:linear-gradient(145deg,#eaf4ff,#d9eaff 58%,#c8def8);border:1px solid #9bbfe5;border-radius:20px;padding:12px;box-shadow:0 8px 0 #8aafd4,0 13px 22px #17324b2b,inset 0 2px 2px #ffffffd9;transform:translateY(0);overflow:hidden}.v75s-card:before{content:"";position:absolute;inset:0 0 auto 0;height:42%;background:linear-gradient(180deg,#ffffff8a,#ffffff0a);pointer-events:none}.v75s-card>*{position:relative;z-index:1}.v75s-card.running{border-color:#6bbd8a;background:linear-gradient(145deg,#e8fff0,#cff3dc 58%,#b9e6ca);box-shadow:0 8px 0 #71ae88,0 13px 22px #17653b25,inset 0 2px 2px #fff}.v75s-card.ideal{border-color:#d3ae67;background:linear-gradient(145deg,#fff7df,#f6e5b9 58%,#ead39a);box-shadow:0 8px 0 #c4a15e,0 13px 22px #6f531d25,inset 0 2px 2px #fff}.v75s-card-top{display:flex;gap:6px;align-items:center}.v75s-card-top b{font-size:13px}.v75s-badge{margin-left:auto;border-radius:12px;padding:4px 7px;font-size:8px;font-weight:1000;background:#e9eef3;color:#36495b}.v75s-card.running .v75s-badge{background:#dbf8df;color:#166534}.v75s-card h3{font-size:15px;margin:10px 0 4px}.v75s-card p{font-size:11px;color:#5b6e7c;margin:0 0 9px}.v75s-mini{display:grid;grid-template-columns:1fr 1fr;gap:6px}.v75s-mini div{background:#ffffff9c;border:1px solid #ffffffc9;border-radius:11px;padding:7px;text-align:center;font-size:9px;box-shadow:inset 0 1px #fff,0 2px 5px #17324b14}.v75s-mini b{display:block;font-size:13px;margin-top:3px}.v75s-start{width:100%;margin-top:9px;border-radius:11px;padding:10px;font-weight:1000;background:linear-gradient(#378bf5,#1d6fd4);box-shadow:0 4px 0 #1154a5}.v75s-start[disabled]{background:#d8e1e8;color:#64748b;box-shadow:none}.v75s-parts{width:100%;margin-top:9px;border-radius:11px;padding:9px;font-size:11px;font-weight:1000;background:linear-gradient(#e0f2fe,#bae6fd)!important;color:#075985!important;border:1px solid #7dd3fc!important;box-shadow:0 3px 0 #38bdf8!important}.v75s-parts.empty{background:#eef2f6!important;color:#7b8794!important;border-color:#d5dde5!important;box-shadow:none!important}.v75s-card .v75s-car{transform:scale(.62);transform-origin:left center;margin:5px 0 7px}.v75s-card .v82-vehicle-mark{height:38px;min-height:38px;margin:4px 0 8px;align-items:center;overflow:hidden}.v75s-card .v82-brand-logo{width:52px;height:32px;min-width:52px;max-width:52px;padding:4px;overflow:hidden}.v75s-card .v82-brand-logo img{display:block;width:100%!important;height:100%!important;max-width:100%!important;max-height:100%!important;object-fit:contain!important}.v82-brand-logo[title="Kia"] img{transform:scale(1.18);transform-origin:center}.v82-brand-logo[title="Mercedes-Benz"] img{width:88%!important;height:88%!important;margin:auto!important;object-position:center center!important;transform:none!important}.v75s-card .v82-logo-fallback{height:32px;display:flex;align-items:center;overflow:hidden}.v75s-card .v80-generic-car{font-size:30px;line-height:1}
.v75s-warning{margin:0 10px 12px;padding:10px 12px;border-radius:14px;background:#fff7d6;border:1px solid #ebd177;color:#6e5312;font-size:11px;font-weight:800}
.v75s-section{margin:12px 10px 0}.v75s-section.card{border-radius:19px;box-shadow:0 7px 16px #17324b16}.v75s-history{overflow:auto}.v75s-history table{min-width:620px}
.v80-compact-brand{padding:10px 14px!important;margin-bottom:7px!important;border-radius:0 0 14px 14px!important}.v80-compact-brand .v75s-logo{width:38px;height:38px;font-size:23px}.v80-compact-brand h2{font-size:19px}.v80-compact-identity{min-height:46px!important;margin-bottom:7px!important;padding:0 14px!important;border-radius:14px!important}.v80-compact-identity b{font-size:16px!important}
.v80-brand-badge{margin-left:auto;min-width:74px;max-width:96px;min-height:58px;border-radius:16px;border:1px solid #d5e0e8;background:linear-gradient(145deg,#fff,#edf3f7);display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:inset 0 2px #fff,0 4px 10px #17324b18}.v80-brand-badge b{font-size:18px;line-height:1;color:#0d3153}.v80-brand-badge small{font-size:8px;font-weight:900;color:#536779;margin-top:5px;text-align:center}.v80-generic-car{font-size:42px;filter:grayscale(.15)}
.v81-month-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;padding:8px 2px 4px}.v81-month-orb{--orb1:#2563eb;--orb2:#0f3f91;position:relative;aspect-ratio:1/1;max-width:170px;width:100%;margin:auto;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:15px;color:#fff;background:radial-gradient(circle at 32% 25%,rgba(255,255,255,.42) 0 5%,transparent 6% 100%),linear-gradient(145deg,var(--orb1),var(--orb2));border:1px solid rgba(255,255,255,.32);box-shadow:inset 0 7px 14px rgba(255,255,255,.22),inset 0 -10px 18px rgba(0,0,0,.20),0 9px 16px rgba(15,23,42,.20)}.v81-month-orb:after{content:'';position:absolute;inset:7px;border-radius:50%;border:1px solid rgba(255,255,255,.24);pointer-events:none}.v81-month-orb b{font-size:28px;line-height:1.05;text-shadow:0 2px 3px rgba(0,0,0,.28);z-index:1}.v81-month-orb span{font-size:12px;font-weight:900;line-height:1.2;letter-spacing:.02em;text-transform:uppercase;margin-top:9px;max-width:128px;z-index:1}.v81-m1{--orb1:#3978e8;--orb2:#174a9e}.v81-m2{--orb1:#18a874;--orb2:#087052}.v81-m3{--orb1:#16a6c7;--orb2:#0a6682}.v81-m4{--orb1:#7658d9;--orb2:#49339b}.v81-m5{--orb1:#e4a11b;--orb2:#a66309}.v81-m6{--orb1:#e46d32;--orb2:#a83b16}.v81-m7{--orb1:#d64b70;--orb2:#932748}.v81-m8{--orb1:#8b5bd6;--orb2:#5731a0}
.v81-month-orb{background:linear-gradient(145deg,var(--orb1),var(--orb2));background-color:var(--orb1)}
.v81-month-orb{backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%);background:radial-gradient(circle at 30% 20%,rgba(255,255,255,.58) 0 4%,rgba(255,255,255,.20) 5% 20%,transparent 42%),linear-gradient(145deg,color-mix(in srgb,var(--orb1) 72%,transparent),color-mix(in srgb,var(--orb2) 78%,transparent));border:1px solid rgba(255,255,255,.46);box-shadow:inset 0 1px 0 rgba(255,255,255,.72),inset 0 -12px 24px rgba(255,255,255,.06),0 12px 28px rgba(15,23,42,.18)}
.v81-month-orb:before{content:'';position:absolute;left:15%;right:15%;top:9%;height:25%;border-radius:50%;background:linear-gradient(180deg,rgba(255,255,255,.48),rgba(255,255,255,.04));filter:blur(.2px);pointer-events:none}
.v75s-live,.v75s-hero,.v75s-timepair{backdrop-filter:blur(18px) saturate(145%);-webkit-backdrop-filter:blur(18px) saturate(145%);border-color:rgba(255,255,255,.38)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.58),0 10px 26px rgba(15,23,42,.14)!important}
.v75s-live:after,.v75s-hero:after{content:'';position:absolute;left:12px;right:12px;top:5px;height:24%;border-radius:18px;background:linear-gradient(180deg,rgba(255,255,255,.20),transparent);pointer-events:none}
.v75s-live,.v75s-hero{position:relative;overflow:hidden}.v81-month-leave{margin:12px 10px 0;width:calc(100% - 20px);border:1px solid #b9d8c5;border-radius:18px;padding:14px 16px;background:linear-gradient(145deg,#f0fff5,#dff4e7);color:#164e32;display:flex;align-items:center;gap:14px;text-align:left;box-shadow:0 7px 16px #17324b16}.v81-month-leave .v81-leave-icon{width:48px;height:48px;flex:0 0 48px;border-radius:50%;display:grid;place-items:center;background:#fff;color:#15803d;font-size:24px;box-shadow:inset 0 2px #fff,0 4px 10px #16653422}.v81-month-leave .v81-leave-copy{flex:1}.v81-month-leave .v81-leave-copy span{display:block;font-size:11px;font-weight:900;letter-spacing:.04em}.v81-month-leave .v81-leave-copy b{display:block;font-size:24px;line-height:1.15;margin:2px 0}.v81-month-leave .v81-leave-copy small{font-size:10px;color:#47705a}.v81-month-leave .v81-leave-open{font-size:24px;font-weight:900}@media(max-width:380px){.v81-month-grid{gap:9px}.v81-month-orb{max-width:145px}.v81-month-orb b{font-size:24px}.v81-month-orb span{font-size:11px}}
@media(max-width:520px){.v75s-top{grid-template-columns:minmax(0,1.5fr) minmax(115px,.75fr)}.v75s-live{min-height:100px;padding:13px}.v75s-gear{width:44px;height:44px;font-size:22px}.v75s-live h2{font-size:17px}.v75s-clock b{font-size:16px}.v75s-vehicle{font-size:21px}.v75s-metrics{gap:7px}.v75s-metric{padding:12px 4px;min-height:64px}.v75s-metric span{font-size:9px}.v75s-metric b{font-size:17px}.v75s-grid{gap:7px}.v75s-card{padding:9px}.v75s-card h3{font-size:13px}.v75s-mini b{font-size:11px}.v75s-identity b{font-size:16px}}
.v89-employee-lower{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important;margin-top:10px}.v89-employee-lower>.card{margin:0!important;min-width:0!important}.v89-employee-lower>.card:last-child:nth-child(odd){grid-column:1/-1}.v89-employee-control{min-height:92px!important}@media(max-width:380px){.v89-employee-lower{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:7px!important}.v89-employee-lower .section-title h3{font-size:12px!important}.v89-employee-lower .small{font-size:9px!important}}
`;document.head.appendChild(st);
   }
   root.classList.add('v75s');

   const dept=String(me.department||P(me.id).department||'Employee').trim()||'Employee';
   // Employee owns exactly one app-title header. Hide every legacy/global title source at render time.
   document.body.classList.add('employee-session');
   const globalHeader=document.getElementById('globalBrandHeader');if(globalHeader){globalHeader.classList.add('hidden');globalHeader.style.setProperty('display','none','important')}
   const legacyHeader=document.getElementById('legacyAppHeader');if(legacyHeader){legacyHeader.classList.add('hidden');legacyHeader.style.setProperty('display','none','important')}
   root.querySelectorAll('.v75s-brand,.v80-compact-brand').forEach(x=>x.remove());
   const brand='<div class="v75s-brand v80-compact-brand"><div class="v75s-logo">Z</div><div><h2>Zukait Time Track</h2></div></div>';
   const identity='<div class="v75s-identity v80-compact-identity"><b>'+esc(me.name)+' · '+esc(dept)+'</b><span class="v75s-online"><i></i>ONLINE</span><button class="v84-emp-account v91-identity-menu" onclick="v84EmployeeAccount()" aria-label="Open account menu">☰</button></div>';

   let runningHtml='<div class="v75s-shell"><div class="v75s-top"><div class="v75s-live '+(active?'':'off')+'"><div class="v75s-gear">'+(active?(hold?'◷':'⚙'):'⚠')+'</div><div><h2>'+(active?(hold?'IDEAL TIME':'RUNNING WORK'):'NO RUNNING WORK')+'</h2><p>'+(active?(hold?'Waiting Time Running...':'Work in Progress...'):'No job is running — select an allotted job below')+'</p></div></div><div class="v75s-clock"><b id="v75sClock">'+clock(Date.now())+'</b><small id="v75sDate">'+date(Date.now())+'</small></div></div>';
   if(active&&aa){
     runningHtml+='<div class="v75s-hero"><div><div class="v75s-jno">JOB NUMBER : <b>'+esc(active.job)+'</b></div><div class="v75s-vehicle">'+esc(hold?'IDEAL TIME':(formatVehicleName(j.vehicle)||'—'))+'</div><div class="v75s-reg">'+esc(hold?'Waiting / No Assigned Work':(j.reg||'—'))+'</div></div>'+(hold?'<div class="v75s-gear" style="margin-left:auto">◷</div>':vehicleBadge(j.vehicle))+'</div>'+
       '<div class="v75s-timepair"><div id="v80RunningGauge" class="v80-gauge v80-rpm-gauge v80-green"><div class="v80-gauge-inner"><span class="v80-gauge-title">RUNNING TIME</span><b id="v75sRunning">'+esc(running)+'</b><small id="v80RunningPct">0% USED</small><span class="v80-start">Started '+esc(startTime)+'</span></div></div><div id="v80RemainingGauge" class="v80-gauge v80-rpm-gauge v80-green"><div class="v80-gauge-inner"><span id="v80RemainingTitle" class="v80-gauge-title">'+(sg>0?'REMAINING TIME':'NO ALLOCATED TIME')+'</span><b id="currentRemaining">'+(sg>0?fm(remain):'—')+'</b><small id="v80RemainingPct">'+(sg>0?'100% LEFT':'SET TIME')+'</small></div></div></div>'+
       '<div class="v75s-metrics"><div class="v75s-metric alloc"><span>Allocated Time</span><b>'+fm(sg)+'</b></div><div class="v75s-metric actual"><span>Actual Work Time</span><b id="currentActual">'+fm(ac)+'</b></div><div class="v75s-metric over"><span>Exceeded Time</span><b id="currentExceeded">'+fm(hold?0:over)+'</b></div></div>'+
       (hold?'':'<button class="v75s-request" onclick="openEmployeeRequestMenu(\''+esc(active.job)+'\')">● INFORM / REQUEST</button>')+
       '<div class="v75s-actions '+(hold?'one':'')+'">'+(hold?'':'<button class="v75s-pause" onclick="pause()">Ⅱ PAUSE WORK</button>')+'<button class="v75s-finish" onclick="finish()">'+(hold?'■ STOP':'✓ FINISH WORK')+'</button></div>';
   }
   runningHtml+='</div>';

   window.v157OpenEmployeeParts=window.v157OpenEmployeeParts||function(no){const sp=window.zukaitV2?.sparePartsMain;if(sp&&typeof sp.openForJobCard==='function')return sp.openForJobCard(no);return typeof window.v74Msg==='function'?window.v74Msg('Parts List is not available yet. Please sync and try again.','Parts List'):undefined};
   const denterPartsButton=jobNo=>{if(dept!=='Denter'||jobNo===H)return'';const sp=window.zukaitV2?.sparePartsMain,s=sp?.partsSummary?sp.partsSummary(jobNo):{exists:false,count:0};return s.exists?'<button class="v75s-parts" onclick="event.stopPropagation();v157OpenEmployeeParts(\''+esc(jobNo)+'\')">🔩 PARTS LIST · '+s.count+'</button>':'<button class="v75s-parts empty" disabled>🔩 NO PARTS LIST</button>'};
   const pendingCards=open.filter(a=>!active||!((active.assignmentId&&active.assignmentId===a.id)||(!active.assignmentId&&active.job===a.job)));
   const cards=pendingCards.length?pendingCards.map(a=>{const x=jj(a.job),run=!!active&&((active.assignmentId&&active.assignmentId===a.id)||(!active.assignmentId&&active.job===a.job)),holdCard=a.job===H,worked=actual(a),remaining=Math.max(0,(+a.suggested||0)-worked),exceeded=!holdCard&&worked>(+a.suggested||0),badge=exceeded?'EXCEEDED':run?'RUNNING':(worked>0?'PAUSED':'NOT STARTED');return '<div class="v75s-card '+(run?'running ':'')+(!run&&worked>0?'paused ':'')+(exceeded?'over ':'')+(holdCard?'ideal':'')+'"><div class="v75s-card-top"><b>JOB : '+esc(a.job)+'</b><span class="v75s-badge">'+badge+'</span></div><h3>'+esc(holdCard?'IDEAL TIME':(formatVehicleName(x.vehicle)||'—'))+'</h3><p>'+esc(holdCard?'Waiting / No Assigned Work':(x.reg||'—'))+'</p>'+(holdCard?'<div class="v75s-gear" style="width:40px;height:40px;font-size:20px">◷</div>':vehicleBadge(x.vehicle))+'<div class="v75s-mini v197-time-history"><div>Allocated<b>'+fm(a.suggested)+'</b></div><div>Actual Worked<b>'+fm(worked)+'</b></div><div>Remaining<b>'+fm(remaining)+'</b></div></div>'+denterPartsButton(a.job)+(run?'<button class="v75s-start" disabled>CURRENTLY RUNNING</button>':active?'<button class="v75s-start" disabled>Pause current work first</button>':'<button class="v75s-start" onclick="start(\''+esc(a.job)+'\')">▶ '+(worked>0?'RESUME WORK':'START WORK')+'</button>')+'</div>'}).join(''):'<div class="notice">No allotted job cards.</div>';
   const allotted='<div class="v75s-allotted-head"><div style="font-size:22px">▣</div><div><h2>ALLOTTED WORK</h2><p>Your assigned job cards (Pause current work to start another)</p></div><span class="v75s-count">'+pendingCards.length+' Job'+(pendingCards.length===1?'':'s')+'</span></div><div class="v75s-grid">'+cards+'</div>'+(active&&open.some(a=>!((active.assignmentId&&active.assignmentId===a.id)||(!active.assignmentId&&active.job===a.job)))?'<div class="v75s-warning">⚠ Please pause your current work before starting another job. You can work on only one job at a time.</div>':'');

   const nowTs=Date.now(),d=new Date(nowTs),mf=+new Date(d.getFullYear(),d.getMonth(),1),mt=+new Date(d.getFullYear(),d.getMonth()+1,1);
   const normalDone=done.filter(a=>a.job!==H&&(a.completedAt||0)>=mf&&(a.completedAt||0)<mt);
   // "Ideal Time" is the duty-hour gap metric. ID001 is waiting coverage and must not be displayed as Ideal Time.
   const idealMin=typeof window.monthlyIdealTimeMinutes==='function'?window.monthlyIdealTimeMinutes(me.id,mf,mt):0;
   const overtimeMin=(state.sessions||[]).filter(x=>x&&x.emp===me.id&&x.job!==H&&x.start<mt&&(x.end||nowTs)>mf).reduce((n,x)=>{const st=Math.max(+x.start||0,mf),en=Math.min(+(x.end||nowTs),mt);if(en<=st)return n;try{return n+(typeof window.sessionOvertimeMinutes==='function'?window.sessionOvertimeMinutes({start:st,end:en},en):0)}catch(_){return n}},0);
   const normalSg=normalDone.reduce((n,a)=>n+(+a.suggested||0),0),normalAc=normalDone.reduce((n,a)=>n+(typeof window.v107AssignmentNormal==='function'?window.v107AssignmentNormal(a,mf,mt):actual(a)),0),eff=normalAc?normalSg/normalAc*100:null;
   const monthSuggested=typeof window.monthlySuggestedMinutes==='function'?window.monthlySuggestedMinutes(me.id,mf,mt):(state.assign||[]).filter(a=>a&&a.emp===me.id&&!a.cancelled&&(a.assignedAt||0)>=mf&&(a.assignedAt||0)<mt).reduce((n,a)=>n+(+a.suggested||0),0),monthActual=typeof window.monthlyNormalActualMinutes==='function'?window.monthlyNormalActualMinutes(me.id,mf,mt):(state.sessions||[]).filter(x=>x&&x.emp===me.id&&x.job!==H&&x.start<mt&&(x.end||nowTs)>mf).reduce((n,x)=>n+Math.max(0,(Math.min(+(x.end||nowTs),mt)-Math.max(+x.start||0,mf))/60000),0),monthRemaining=monthSuggested-monthActual,monthInc=typeof window.incentiveFor==='function'?window.incentiveFor(me.id):{incentive:0},orb=(cl,val,label)=>'<div class="v81-month-orb '+cl+'"><b>'+val+'</b><span>'+label+'</span></div>';
   const progress='<div class="v104-month-progress"><div class="v104-progress target"><span>MONTHLY TARGET</span><b>'+fm(+monthInc.target||0)+'</b></div><div class="v104-progress achieved"><span>MONTHLY ACHIEVED</span><b>'+fm(+monthInc.eligible||+monthInc.actual||0)+'</b></div><div class="v104-progress excess"><span>EXCESS HOURS</span><b>'+fm(+monthInc.excess||0)+'</b></div><div class="v104-progress incentive"><span>INCENTIVE</span><b>'+fm(+monthInc.incentive||0)+'</b></div></div>'; const month='<div class="card month-summary v75s-section"><div class="section-title"><h3>📅 This Month</h3><span class="pill">MONTHLY</span></div>'+progress+'<div class="v81-month-grid">'+orb('v81-m1',String(normalDone.length),'Completed Jobs')+orb('v81-m2',eff==null?'—':eff.toFixed(1)+'%','Efficiency')+orb('v81-m3',fm(monthSuggested),'Suggested Time')+orb('v81-m4',fm(monthActual),'Actual Time')+orb('v81-m5',fm(Math.abs(monthRemaining)),monthRemaining>=0?'Remaining Time':'Over Suggested')+orb('v81-m6',fm(idealMin),'Ideal Time')+orb('v81-m7',fm(overtimeMin),'Overtime')+'</div></div>';
   const monthLeaveRows=window.zukaitV2.leave.history({month:window.zukaitV2.leave.dashboard(state).day.slice(0,7),employee:me.id}),monthLeaveDays=monthLeaveRows.reduce((n,l)=>n+window.v755LeaveDays(l),0);
   window.v81OpenMyMonthlyLeave=function(){const rows=window.zukaitV2.leave.history({month:window.zukaitV2.leave.dashboard(state).day.slice(0,7),employee:me.id}).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))),label=p=>p==='AM'?'Morning Half Day':p==='PM'?'Afternoon Half Day':'Full Day',body=rows.length?'<div class="v75s-history"><table><tr><th>Date</th><th>Leave Type</th><th>Remark</th></tr>'+rows.map(l=>'<tr><td><b>'+esc(l.date)+'</b></td><td>'+esc(window.v755LeaveLabel(l))+'</td><td>'+esc(l.remark||'—')+'</td></tr>').join('')+'</table></div>':'<div class="notice">No leave taken this month.</div>';openModal('<div class="section-title"><h2>🗓 My Leave This Month</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="notice"><b>Total Leave: '+(rows.reduce((n,l)=>n+window.v755LeaveDays(l),0)).toFixed(1).replace('.0','')+' day(s)</b></div>'+body)};
   const leaveBox='<button class="v81-month-leave" onclick="v81OpenMyMonthlyLeave()"><span class="v81-leave-icon">🗓</span><span class="v81-leave-copy"><span>LEAVE THIS MONTH</span><b>'+monthLeaveDays.toFixed(1).replace('.0','')+' day'+(monthLeaveDays===1?'':'s')+'</b><small>Tap to view date, leave type and remark</small></span><span class="v81-leave-open">›</span></button>';
   const finishedDone=done.filter(a=>a.job!==H);window.v89OpenEmployeeFinished=function(){const rows=finishedDone.slice(0,30),body=rows.length?'<div class="v75s-history"><table><tr><th>Job</th><th>Vehicle</th><th>Allocated</th><th>Actual</th><th>Finished</th></tr>'+rows.map(a=>{const x=jj(a.job);return '<tr><td><b>'+esc(a.job)+'</b></td><td>'+esc(formatVehicleName(x.vehicle)||'—')+'</td><td>'+fm(a.suggested)+'</td><td>'+fm(actual(a))+'</td><td>'+esc(a.completedAt?new Date(a.completedAt).toLocaleString():'—')+'</td></tr>'}).join('')+'</table></div>':'<p class="muted">No finished jobs.</p>';openModal('<div class="section-title"><h2>✅ Finished Jobs</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)};const finished='<div class="card v75s-section clickable compact-control v89-employee-control" onclick="v89OpenEmployeeFinished()"><div class="section-title"><h3>✅ Finished Jobs</h3><span class="pill">'+finishedDone.length+'</span></div><div class="small muted">Tap to view completed job details</div></div>';
   const repeatJobs=(state.assign||[]).filter(a=>a&&a.job!==H&&!a.cancelled&&a.rework===true&&String(a.mistakeEmp||'')===String(me.id)).slice().sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0));
   window.v89OpenEmployeeRepeats=function(){const rows=repeatJobs.slice(0,30),body=rows.length?'<div class="v75s-history"><table><tr><th>Job</th><th>Vehicle</th><th>Allocated</th><th>Actual</th><th>Status</th></tr>'+rows.map(a=>{const x=jj(a.job),st=a.completed?'Finished':((state.sessions||[]).some(z=>z&&!z.end&&z.assignmentId===a.id)?'Running':'Assigned');return '<tr><td><b>'+esc(a.job)+'</b></td><td>'+esc(formatVehicleName(x.vehicle)||'—')+'</td><td>'+fm(a.suggested)+'</td><td>'+fm(actual(a))+'</td><td><b>'+esc(st)+'</b>'+(String(a.emp)!==String(me.id)?'<br><small>Repair: '+esc(((users||[]).find(u=>String(u.id)===String(a.emp))||{}).name||a.emp)+'</small>':'')+'</td></tr>'}).join('')+'</table></div>':'<p class="muted">No repeat jobs.</p>';openModal('<div class="section-title"><h2>🔁 Repeat Jobs</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)};const repeatList='<div class="card v75s-section clickable compact-control v89-employee-control" onclick="v89OpenEmployeeRepeats()"><div class="section-title"><h3>🔁 Repeat Jobs</h3><span class="pill">'+repeatJobs.length+'</span></div><div class="small muted">Tap to view repeat-work details</div></div>';
   const historyRows=(state.sessions||[]).filter(x=>x&&x.emp===me.id).slice().sort((a,b)=>(b.start||0)-(a.start||0)).slice(0,30);
   window.v81OpenEmployeeHistory=function(){const rows=(state.sessions||[]).filter(x=>x&&x.emp===me.id).slice().sort((a,b)=>(b.start||0)-(a.start||0)).slice(0,30),body=rows.length?'<div class="v75s-history"><table><tr><th>Job</th><th>Start</th><th>End</th><th>Status</th><th>Time</th></tr>'+rows.map(x=>{const end=x.end||Date.now(),mins=Math.max(0,(end-(+x.start||end))/60000);return '<tr><td><b>'+esc(x.job)+'</b></td><td>'+esc(x.start?new Date(x.start).toLocaleString():'—')+'</td><td>'+esc(x.end?new Date(x.end).toLocaleString():'In progress')+'</td><td>'+esc(x.end?(x.finished?'Finished':x.paused?'Paused':'Finished'):'Running')+'</td><td>'+fm(mins)+'</td></tr>'}).join('')+'</table></div>':'<p class="muted">No work history yet.</p>';openModal('<div class="section-title"><h2>📊 Detailed Performance & Work History</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)};
   const history='<div class="card v75s-section clickable compact-control" onclick="v81OpenEmployeeHistory()"><div class="section-title"><h3>📊 Detailed Performance & Work History</h3><span class="pill">CLICK TO OPEN</span></div><div class="small muted">View the latest 30 work-history records in a separate window.</div></div>';

   const dailyReport='<div class="card v75s-section clickable compact-control v253-daily-report" onclick="v253OpenEmployeeDailyReport()"><div class="section-title"><h3>📅 Daily Report</h3><span class="pill">CLICK TO OPEN</span></div><div class="small muted">View Job Card sessions for today or select a previous date.</div></div>';
   window.v253OpenEmployeeDailyReport=function(selected,jobFilter){
    if(!me||me.role!=='Employee')return;
    // Reuse the session-event rules of Supervisor > Time Details. No second
    // employee time store or writable records are created.
    const OMAN=4*3600000,DAY=86400000,dayStart=t=>Math.floor((t+OMAN)/DAY)*DAY-OMAN;
    const omanDate=t=>new Date(Number(t)+OMAN).toISOString().slice(0,10);
    const today=omanDate(Date.now()),day=/^\d{4}-\d{2}-\d{2}$/.test(String(selected||''))?selected:today;
    const chosen=String(jobFilter||''),fmt=t=>new Date(+t).toLocaleTimeString('en-GB',{timeZone:'Asia/Muscat',hour12:true,hour:'2-digit',minute:'2-digit',second:'2-digit'}).replace(/\b(am|pm)\b/gi,v=>v.toUpperCase());
    const escText=v=>esc(String(v==null?'':v)),same=(a,b)=>String(a)===String(b);
    const sessions=(state.sessions||[]).filter(x=>x&&same(x.emp,me.id)&&Number(x.start)>0).slice().sort((a,b)=>Number(a.start)-Number(b.start)||String(a.id||'').localeCompare(String(b.id||'')));
    const assignmentById=new Map((state.assign||[]).filter(Boolean).map(a=>[String(a.id),a]));
    const sessionJob=x=>String(x.job||assignmentById.get(String(x.assignmentId))?.job||'—');
    const allJobs=[...new Set(sessions.map(sessionJob).filter(Boolean))].sort((a,b)=>String(b).localeCompare(String(a),undefined,{numeric:true}));
    const events=[],priorByJob=new Map();
    for(const x of sessions){
     const start=Number(x.start),end=Number(x.end),job=sessionJob(x),prior=priorByJob.get(job);
     const resumed=!!(prior&&prior.paused&&Number(prior.end)>0&&Number(prior.end)<=start);
     if(omanDate(start)===day&&(!chosen||same(chosen,job)))events.push({at:start,job,action:resumed?'RESUME':'START'});
     if(Number.isFinite(end)&&end>0&&omanDate(end)===day&&(!chosen||same(chosen,job)))events.push({at:end,job,action:x.finished?'FINISH':x.paused?'PAUSE':x.autoOvertime||x.autoStopped?'STOP':'STOP'});
     priorByJob.set(job,x);
    }
    // Same shift boundaries and 10-minute idle threshold as Supervisor Time Details.
    // Merge all employee sessions, regardless of selected JC, so other work is not idle.
    const rows=events.slice(),holidays=new Set((state.workshopHolidays||[]).filter(Boolean).map(x=>String(typeof x==='object'?(x.date||x.dateKey||x.day||''):x).slice(0,10)));
    const ds=Date.parse(day+'T00:00:00Z')-OMAN;
    if(new Date(ds+OMAN).getUTCDay()!==5&&!holidays.has(day)){
     for(const [fromHour,toHour] of [[8,13],[15,19]]){
      const shiftStart=ds+fromHour*3600000,shiftEnd=ds+toHour*3600000;
      const overlaps=sessions.filter(x=>Number(x.start)<shiftEnd&&(!x.end||Number(x.end)>shiftStart)).map(x=>({start:Number(x.start),end:x.end?Number(x.end):Infinity,job:sessionJob(x)}));
      let covered=shiftStart,previousJob=null;
      for(const x of overlaps){
       const at=Math.max(shiftStart,x.start);
       if(at>covered&&at<shiftEnd){
        const duration=at-covered;
        if(duration>600000&&(!chosen||same(chosen,x.job)||same(chosen,previousJob)))rows.push({at,from:covered,action:'IDLE',duration});
       }
       if(x.end>covered){covered=x.end;previousJob=x.job;}
      }
     }
    }
    rows.sort((a,b)=>a.at-b.at||(a.action==='IDLE'?-1:b.action==='IDLE'?1:0));
    const jobs=new Map((state.jobs||[]).filter(Boolean).map(j=>[String(j.no),j]));
    const vehicle=job=>{if(job===String(H))return 'Ideal Time';const j=jobs.get(job)||{},identity=window.zukaitJobCardMaster?.identity?.(job)||{};
     const make=identity.make||j.make||j.vehicleMake||j.brand||'',model=identity.model||j.model||j.vehicleModel||'',year=identity.year||j.year||j.modelYear||j.vehicleYear||'',raw=identity.vehicle||j.vehicle||'';
     const name=[make,model].filter(Boolean).join(' ')||String(raw||'').trim()||'—';
     return year&&!name.split(/\s+/).includes(String(year))?name+' '+year:name;
    };
    const idleText=ms=>{const min=Math.floor(ms/60000);return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');};
    const eventCount=rows.filter(r=>r.action!=='IDLE').length;
    const rowHtml=rows.map(r=>r.action==='IDLE'
      ?'<tr class="v253-idle"><td colspan="4"><strong>IDLE TIME: '+idleText(r.duration)+'</strong><small>'+escText(fmt(r.from))+' – '+escText(fmt(r.at))+'</small></td></tr>'
      :'<tr><td>'+escText(fmt(r.at))+'</td><td><b>'+escText(r.job===String(H)?'ID001':r.job)+'</b></td><td>'+escText(vehicle(r.job))+'</td><td><span class="v253-event v253-'+escText(r.action.toLowerCase())+'">'+escText(r.action)+'</span></td></tr>').join('');
    const options='<option value="">All Job Cards</option>'+allJobs.map(j=>'<option value="'+escText(j)+'"'+(chosen===j?' selected':'')+'>'+escText(j===String(H)?'ID001':j)+'</option>').join('');
    const filter='<div class="card"><label><b>Date</b><input type="date" id="v253DailyDate" value="'+escText(day)+'" max="'+escText(today)+'"></label><label><b>Job Card</b><select id="v253DailyJob">'+options+'</select></label><button type="button" class="blue" onclick="v253OpenEmployeeDailyReport(document.getElementById(\'v253DailyDate\').value,document.getElementById(\'v253DailyJob\').value)">View Report</button></div>';
    const css='<style>.v253-daily-report-modal .v75s-history{overflow-x:auto}.v253-daily-report-modal table{width:100%;border-collapse:collapse;min-width:470px}.v253-daily-report-modal th{background:#202b40;color:#fff;text-align:left;padding:11px 7px}.v253-daily-report-modal td{padding:12px 7px;border-bottom:1px solid #e1e7ee}.v253-event{padding:5px 9px;border-radius:22px;font-weight:700;background:#e8effa;color:#405e91}.v253-start,.v253-resume{background:#e5f5ea;color:#18734d}.v253-pause{background:#fff1d9;color:#905800}.v253-idle{text-align:center;background:#fff0f0;color:#b32222}.v253-idle strong{display:block;font-size:19px}.v253-idle small{display:block}</style>';
    const body=rows.length?'<div class="v75s-history"><table><thead><tr><th>Time</th><th>Job Card</th><th>Vehicle</th><th>Action</th></tr></thead><tbody>'+rowHtml+'</tbody></table></div><p>Red: idle time over 10 minutes · scheduled breaks excluded</p>':'<div class="notice">No time events recorded for this date and Job Card.</div>';
    window.v253EmployeeShareData={owner:String(me.id),day,job:chosen,name:String(me.name||me.id),rows:rows.map(r=>({...r,vehicle:r.action==='IDLE'?'':vehicle(r.job)}))};
    openModal('<div class="v253-daily-report-modal">'+css+'<div class="section-title"><h2>📅 Daily Report</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="tw-workload-tools"><button type="button" class="secondary" onclick="closeModal()">← Back</button><button type="button" class="tw-time-share" onclick="v253ShareEmployeeDailyReport()">↗ Share Card</button></div>'+filter+'<p>Oman time · 12-hour AM/PM · Read only</p><b>'+eventCount+' time events</b>'+body+'</div>');
   };
   window.v253ShareEmployeeDailyReport=async function(){
    if(!me||me.role!=='Employee')return;
    const d=window.v253EmployeeShareData;if(!d||String(d.owner)!==String(me.id))return;
    try{
     const idleText=ms=>{const min=Math.floor(ms/60000);return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');};
     const fmt=t=>new Date(+t).toLocaleTimeString('en-GB',{timeZone:'Asia/Muscat',hour12:true,hour:'2-digit',minute:'2-digit',second:'2-digit'}).replace(/\b(am|pm)\b/gi,v=>v.toUpperCase());
     const c=document.createElement('canvas'),W=1080,rowH=76,rows=d.rows;c.width=W;c.height=Math.max(610,410+Math.max(rows.length,1)*rowH);
     const x=c.getContext('2d');if(!x)throw Error('Canvas unavailable');
     x.fillStyle='#f5f8fc';x.fillRect(0,0,W,c.height);
     const print=(t,a,b,size=21,color='#25364c',weight='600')=>{x.fillStyle=color;x.font=weight+' '+size+'px sans-serif';x.fillText(String(t),a,b);};
     print('ZUKAIT INTERNATIONAL LLC',50,65,25);print(d.name+' · Daily Report',50,117,35);
     print('Date: '+d.day+'     Job Card: '+(d.job||'All Job Cards'),50,160,22);
     print('Oman time · 12-hour AM/PM · Read only',50,194,19,'#64748b');
     const names=['Time','Job Card','Vehicle','Action'],xs=[50,295,465,880];x.fillStyle='#202b40';x.fillRect(34,225,1012,65);
     names.forEach((n,i)=>print(n,xs[i],267,22,'#fff','700'));
     rows.forEach((r,i)=>{const y=290+i*rowH;x.fillStyle=r.action==='IDLE'?'#fff0f0':i%2?'#fff':'#f1f5f9';x.fillRect(34,y,1012,rowH);
      if(r.action==='IDLE'){print('IDLE TIME: '+idleText(r.duration),275,y+30,24,'#b32222','700');print(fmt(r.from)+' – '+fmt(r.at),275,y+57,18,'#b32222');}
      else {const truncate=(v,max)=>String(v||'').length>max?String(v).slice(0,max-1)+'…':String(v||'');
       print(fmt(r.at),xs[0],y+44,20);print(r.job,xs[1],y+44,21);print(truncate(r.vehicle,28),xs[2],y+44,19);print(r.action,xs[3],y+44,19,r.action==='PAUSE'?'#905800':'#18734d');}
     });
     const filename='Zukait_Employee_Daily_Report_'+d.day+'.png',url=c.toDataURL('image/png'),bridge=window.AndroidBridge||window.Android;
     if(bridge&&typeof bridge.shareImageBase64==='function'){bridge.shareImageBase64(filename,url);return;}
     if(typeof File!=='undefined'&&navigator.share&&navigator.canShare){const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));if(blob){const file=new File([blob],filename,{type:'image/png'});if(navigator.canShare({files:[file]})){await navigator.share({title:'Zukait Daily Report',files:[file]});return;}}}
     const a=document.createElement('a');a.href=url;a.download=filename;a.click();
    }catch(error){alert('Daily Report card could not be shared: '+(error?.message||'Unknown error'));}
   };
   const lower='<div class="v89-employee-lower">'+dailyReport+finished+repeatList+history+'</div>';root.innerHTML=brand+identity+runningHtml+allotted+month+leaveBox+lower;
    // V104: Target / Achieved / Incentive capsules are the only Employee incentive display.
    [...root.querySelectorAll('.employee-month-kpi,.card')].filter(x=>/^(?:Total\s+)?Incentive Hours$/i.test((x.querySelector('.kpi-label,h3')?.textContent||'').trim())).forEach(x=>x.remove());
   if(employeeClockTimer)clearInterval(employeeClockTimer);
   employeeClockTimer=setInterval(()=>{const c=document.getElementById('v75sClock'),dt=document.getElementById('v75sDate');if(c)c.textContent=clock(Date.now());if(dt)dt.textContent=date(Date.now());const x=window.zukaitEmployeeDisplaySession?.(me.id)||null;if(!x)return;const a=(state.assign||[]).find(z=>z&&z.id===x.assignmentId)||open.find(z=>z.job===x.job);if(!a)return;const worked=actual(a),alloc=+a.suggested||0,put=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v};const rr=document.getElementById('v75sRunning');if(rr)rr.textContent=fm(worked);put('currentActual',fm(worked));const left=alloc-worked,hasAlloc=alloc>0,usedPct=hasAlloc?(worked/alloc*100):0,leftPct=hasAlloc?(left/alloc*100):0,overMin=x.job===H||!hasAlloc?0:Math.max(0,worked-alloc);put('currentRemaining',!hasAlloc?'—':left<=0?'+'+fm(Math.max(0,-left)):fm(left));put('currentExceeded',fm(overMin));const rg=document.getElementById('v80RunningGauge'),lg=document.getElementById('v80RemainingGauge'),rp=document.getElementById('v80RunningPct'),lp=document.getElementById('v80RemainingPct'),lt=document.getElementById('v80RemainingTitle');const cls=p=>p>=100?'v80-red':p>75?'v80-orange':p>50?'v80-blue':'v80-green';const apply=(el,k,p)=>{if(!el)return;el.classList.remove('v80-green','v80-blue','v80-orange','v80-red');el.classList.add(k);el.style.setProperty('--p',Math.max(0,Math.min(100,p))*3.6+'deg')};apply(rg,cls(usedPct),usedPct);apply(lg,!hasAlloc?'v80-green':left<=0?'v80-red':leftPct<25?'v80-orange':leftPct<50?'v80-blue':'v80-green',hasAlloc?Math.max(0,leftPct):0);if(rp)rp.textContent=hasAlloc?Math.round(usedPct)+'% USED':'TIME RUNNING';if(lp)lp.textContent=!hasAlloc?'SET TIME':left<=0?'OVER ALLOCATED TIME':Math.max(0,Math.round(leftPct))+'% LEFT';if(lt)lt.textContent=!hasAlloc?'NO ALLOCATED TIME':left<=0?'EXCEEDED':'REMAINING TIME'},1000);
 };

 // Employee account menu must remain available with Leave, Update and Logout after the custom dashboard renderer.
 window.v84EmployeeAccount=function(){
   if(!me||me.role!=='Employee')return;
   const name=String(me.name||me.id||'Employee').replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]});
   openModal('<div class="section-title"><h2>'+name+'</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="v63-account v93-employee-menu"><button class="v93-menu-action v93-menu-sync" onclick="v42SyncNow()">↻ <span>SYNC</span></button><button class="v93-menu-action v93-menu-leave" onclick="v84EmployeeLeave()">▣ <span>LEAVE</span></button><button class="v93-menu-action v93-menu-update" onclick="v63OpenAbout()">⬆ <span>ABOUT / UPDATE</span></button><button class="v93-menu-action v93-menu-logout" onclick="closeModal();logout()">↪ <span>LOGOUT</span></button><button class="v93-menu-action v93-menu-exit" onclick="zukaitExitApp()">⏻ <span>EXIT APP</span></button></div>');
 };
 window.v84EmployeeLeave=function(){
   closeModal();
   if(typeof v755OpenLeaveHub==='function')return v755OpenLeaveHub();
   if(typeof v63OpenLeave==='function')return v63OpenLeave();
 };

 // Supervisor accidental-finish recovery uses in-app dialogs only; no browser page alert.
 window.v71ReopenSameAssignment=function(id){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   const a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled);
   if(!a)return v74Msg('Assignment not found.','Reopen Work');
   if(a.job===H)return v74Msg('ID001 must use a new Ideal Time assignment.','Reopen Work');
   if(a.rework)return v74Msg('Repeat Work must be handled from Repeat Work controls.','Reopen Work');
   if(!a.completed)return v74Msg('This assignment is already open.','Reopen Work');
   if((state.assign||[]).some(x=>x&&x.id!==a.id&&x.job===a.job&&x.emp===a.emp&&!x.cancelled&&!x.completed))return v74Msg((safeUser(a.emp).name||a.emp)+' already has an open assignment on this Job Card.','Reopen Work');
   const worked=(()=>{try{return totalForAssignment(a)||0}catch(_){return 0}})(),allocated=+a.suggested||0;
   const doIt=()=>{const finishedAt=a.completedAt||null;a.completed=false;delete a.completedAt;a.reopened=true;a.lastReopenedAt=now();a.lastReopenedBy=me.id;state.reopenLogs=state.reopenLogs||[];state.reopenLogs.push({id:uid(),assignmentId:a.id,job:a.job,emp:a.emp,suggested:allocated,actualAtReopen:worked,previousCompletedAt:finishedAt,by:me.id,at:now()});if(typeof setLastAction==='function')setLastAction('Reopened same assignment '+a.job+' for '+(safeUser(a.emp).name||a.emp));try{if(typeof addNotification==='function')addNotification([a.emp],'Supervisor reopened '+a.job+' with the same allocated time. Previous actual time is retained.',a.id)}catch(_){};save();try{if(typeof closeSupervisorModal==='function')closeSupervisorModal()}catch(_){};render();setTimeout(()=>v74Msg(a.job+' reopened for '+(safeUser(a.emp).name||a.emp)+'. Existing actual time '+fm(worked)+' is retained.','Work Reopened'),0)};
   openModal('<div class="v74-d"><h2>↻ Reopen Same Assignment</h2><div class="notice"><b>Job Card:</b> '+String(a.job)+'<br><b>Technician:</b> '+String(safeUser(a.emp).name||a.emp)+'<br><b>Allocated:</b> '+fm(allocated)+'<br><b>Existing Actual:</b> '+fm(worked)+'</div><p>This keeps the same employee, same allocated time and previous worked time. It is not Repeat Work.</p><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="green" id="v75reopenconfirm">↻ REOPEN SAME</button></div></div>');
   setTimeout(()=>{const b=document.getElementById('v75reopenconfirm');if(b)b.onclick=doIt},0);
 };

 window.v75ID001Safe=true;
})();


/* V75.2 HOLIDAY + ID001 RUNTIME AUTHORITY
   Friday is always a workshop holiday.
   Manager may declare government/public holiday dates in Admin.
   Normal work is allowed on holidays but every worked minute is OVERTIME.
   ID001 is allowed only in normal duty windows on non-holiday working days. */
(function(){'use strict';
 const HOLD='ID001';
 const pad=n=>String(n).padStart(2,'0');
 const dateKey=ts=>{const d=new Date(ts);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
 const entryKey=v=>{if(typeof v==='string')return v.slice(0,10);if(v&&typeof v==='object')return String(v.date||v.dateKey||v.day||'').slice(0,10);return''};
 const holidays=()=>{state.workshopHolidays=Array.isArray(state.workshopHolidays)?state.workshopHolidays:[];return state.workshopHolidays};
 const isFriday=ts=>new Date(ts).getDay()===5;
 const isPublicHoliday=ts=>{const k=dateKey(ts);return holidays().some(v=>entryKey(v)===k)};
 const isClosedDay=ts=>isFriday(ts)||isPublicHoliday(ts);
 const dayStart=ts=>{const d=new Date(ts);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()};
 const dutyWindow=ts=>{
   if(isClosedDay(ts))return null;
   const d=new Date(ts),m=d.getHours()*60+d.getMinutes()+d.getSeconds()/60,ds=dayStart(ts);
   if(m>=480&&m<780)return{start:ds+480*60000,end:ds+780*60000};
   if(m>=900&&m<1140)return{start:ds+900*60000,end:ds+1140*60000};
   return null;
 };
 const onLeave=(emp,ts=Date.now())=>{try{return typeof window.v63IsOnLeave==='function'&&!!window.v63IsOnLeave(emp,ts)}catch(_){return false}};
 const normalMinutes=(start,end)=>{
   start=+start||0;end=+end||0;if(end<=start)return 0;
   let total=0,cur=start;
   while(cur<end){
     const ds=dayStart(cur),de=ds+86400000,se=Math.min(end,de);
     if(!isClosedDay(cur)){
       for(const [a,b] of [[480,780],[900,1140]]){
         total+=Math.max(0,(Math.min(se,ds+b*60000)-Math.max(cur,ds+a*60000))/60000);
       }
     }
     cur=de;
   }
   return Math.max(0,total);
 };
 const overtimeMinutes=(start,end)=>{
   start=+start||0;end=+end||0;if(end<=start)return 0;
   let total=0,cur=start;
   while(cur<end){
     const ds=dayStart(cur),de=ds+86400000,se=Math.min(end,de);
     if(isClosedDay(cur)){
       total+=(se-cur)/60000;
     }else{
       total+=Math.max(0,(Math.min(se,ds+900*60000)-Math.max(cur,ds+780*60000))/60000);
       total+=Math.max(0,(se-Math.max(cur,ds+1140*60000))/60000);
     }
     cur=de;
   }
   return Math.max(0,total);
 };
 window.v75IsWorkshopHoliday=isPublicHoliday;
 window.v75IsClosedWorkshopDay=isClosedDay;
 window.v75IsID001DutyTime=ts=>!!dutyWindow(ts);
 window.sessionNormalMinutes=(session,to=Date.now())=>normalMinutes(session.start,Math.min(session.end||to,to));
 window.sessionOvertimeMinutes=(session,to=Date.now())=>overtimeMinutes(session.start,Math.min(session.end||to,to));
 window.overtimeForSession=window.sessionOvertimeMinutes;
 window.overtimeForEmployee=(emp,from,to)=>(state.sessions||[]).filter(x=>x&&x.emp===emp&&x.job!==HOLD&&x.start<to&&(x.end||Date.now())>from).reduce((n,x)=>{const st=Math.max(+x.start||0,from),en=Math.min(+(x.end||Date.now()),to);return en>st?n+overtimeMinutes(st,en):n},0);
 window.monthlyNormalActualMinutes=(emp,from,to)=>(state.sessions||[]).filter(x=>x&&x.emp===emp&&x.start<to&&(x.end||Date.now())>from).reduce((n,x)=>{const st=Math.max(+x.start||0,from),en=Math.min(+(x.end||Date.now()),to);return en>st?n+normalMinutes(st,en):n},0);

 const normalAssignmentAvailableMinutes=(emp,gapStart,gapEnd,previousJob)=>{
   const intervals=(state.assign||[]).filter(a=>a&&a.emp===emp&&a.job!==HOLD&&a.job!==previousJob)
     .map(a=>{
       const st=Math.max(gapStart,+a.assignedAt||gapStart);
       const rawEnd=a.completedAt||a.cancelledAt||gapEnd;
       const en=Math.min(gapEnd,+rawEnd||gapEnd);
       return {start:st,end:en};
     }).filter(x=>x.end>x.start).sort((a,b)=>a.start-b.start);
   if(!intervals.length)return 0;
   let total=0,cs=intervals[0].start,ce=intervals[0].end;
   for(let i=1;i<intervals.length;i++){
     const x=intervals[i];
     if(x.start<=ce)ce=Math.max(ce,x.end);
     else{total+=normalMinutes(cs,ce);cs=x.start;ce=x.end;}
   }
   total+=normalMinutes(cs,ce);
   return Math.max(0,total);
 };
 const idealGapMinutes=(emp,from,to)=>{
   const rows=(state.sessions||[]).filter(x=>x&&x.emp===emp&&x.start<to&&(x.end||Date.now())>from)
     .map(x=>({job:x.job,start:Math.max(+x.start||0,from),end:Math.min(+(x.end||Date.now()),to)}))
     .filter(x=>x.end>x.start).sort((a,b)=>a.start-b.start);
   let sum=0,last=null;
   for(const x of rows){
     if(last&&x.start>last.end){
       // A gap is Ideal Time only when OTHER normal work was already available.
       // No-work waiting belongs to ID001 and is never charged as Ideal Time.
       sum+=normalAssignmentAvailableMinutes(emp,last.end,x.start,last.job);
     }
     if(!last||x.end>last.end)last={job:x.job,start:x.start,end:x.end};
   }
   return Math.max(0,sum);
 };
 window.v75NormalAssignmentAvailableMinutes=normalAssignmentAvailableMinutes;
 window.monthlyIdealTimeMinutes=idealGapMinutes;

 const id001Assignment=sess=>(state.assign||[]).find(a=>a&&a.id===sess?.assignmentId)||
   (state.assign||[]).filter(a=>a&&a.job===HOLD&&a.emp===sess?.emp&&!a.cancelled&&!a.completed).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0]||null;
 const id001StopBoundary=sess=>{
   if(!sess)return Date.now();
   const st=+sess.start||Date.now(),w=dutyWindow(st);
   return w?w.end:st;
 };
 function stopID001AtDutyEnd(){
   let changed=false,t=Date.now();
   (state.sessions||[]).filter(x=>x&&!x.end&&x.job===HOLD).forEach(sess=>{
     const boundary=id001StopBoundary(sess);
     if(t<boundary)return;
     const a=id001Assignment(sess);if(!a)return;
     sess.end=boundary;sess.finished=true;sess.paused=false;sess.autoStopped=true;sess.autoStopReason='ID001 duty window ended';
     a.completed=true;a.completedAt=boundary;a.autoStopped=true;a.autoStopReason='Duty hours ended';
     state.lastActions=state.lastActions||{};
     state.lastActions[sess.emp]={text:'Stopped ID001 automatically at duty end',at:boundary};
     changed=true;
   });
   if(changed){try{save()}catch(_){}}
   return changed;
 }
 window.v75StopID001AtDutyEnd=stopID001AtDutyEnd;

 const oldAssign=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes){
   if(no!==HOLD)return typeof oldAssign==='function'?oldAssign.apply(this,arguments):undefined;
   const t=Date.now();
   if(isClosedDay(t)){const m=isFriday(t)?'Friday is a workshop holiday. ID001 cannot be assigned.':'This date is marked as a Public Holiday. ID001 cannot be assigned.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   if(!dutyWindow(t)){const m='ID001 can be assigned only during duty hours: 08:00–13:00 and 15:00–19:00.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   if(onLeave(emp,t)){const m=(user(emp)?.name||emp)+' is on leave. ID001 cannot be assigned.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   return typeof oldAssign==='function'?oldAssign.apply(this,arguments):undefined;
 };

 const oldBulk=window.v75AssignIdealToAvailable;
 window.v75AssignIdealToAvailable=function(minutes,employeeIds){
   const t=Date.now();
   if(isClosedDay(t))return{ok:false,reason:'holiday',assigned:[]};
   if(!dutyWindow(t))return{ok:false,reason:'outside_duty',assigned:[]};
   let ids=Array.isArray(employeeIds)&&employeeIds.length?employeeIds.map(String):users.filter(u=>u&&u.role==='Employee').map(u=>String(u.id));
   ids=ids.filter(id=>!onLeave(id,t));
   if(!ids.length)return{ok:false,reason:'none_available',assigned:[]};
   return typeof oldBulk==='function'?oldBulk.call(this,minutes,ids):{ok:false,reason:'unavailable',assigned:[]};
 };

 const oldStart=window.start;
 window.start=function(no){
   if(no!==HOLD)return typeof oldStart==='function'?oldStart.apply(this,arguments):undefined;
   const t=Date.now();
   if(isClosedDay(t)){const m=isFriday(t)?'Friday is a workshop holiday. ID001 cannot run.':'This date is marked as a Public Holiday. ID001 cannot run.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   if(!dutyWindow(t)){const m='ID001 can run only during duty hours: 08:00–13:00 and 15:00–19:00.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   if(me&&onLeave(me.id,t)){const m='ID001 cannot run while you are on leave.';return typeof window.v74Msg==='function'?window.v74Msg(m,'Ideal Time'):alert(m)}
   return typeof oldStart==='function'?oldStart.apply(this,arguments):undefined;
 };

 function updateEmployeeMonthlyLive(){
   if(!me||me.role!=='Employee')return;
   const root=document.getElementById('employeeView');if(!root)return;
   const n=new Date(),from=new Date(n.getFullYear(),n.getMonth(),1).getTime(),to=new Date(n.getFullYear(),n.getMonth()+1,1).getTime();
   const values={'Total Ideal Time':idealGapMinutes(me.id,from,to),'Overtime':window.overtimeForEmployee(me.id,from,to)};
   root.querySelectorAll('.month-summary .notice').forEach(box=>{
     const label=(box.querySelector('b')?.textContent||'').trim(),stat=box.querySelector('.stat');
     if(stat&&Object.prototype.hasOwnProperty.call(values,label))stat.textContent=fmt(values[label]);
   });
 }
 const oldRefresh=window.refreshActiveRunningTime;
 window.refreshActiveRunningTime=function(){
   const stopped=stopID001AtDutyEnd();
   if(stopped){try{render()}catch(_){}return;}
   const out=typeof oldRefresh==='function'?oldRefresh.apply(this,arguments):undefined;
   const sess=me&&me.role==='Employee'?(window.zukaitEmployeeDisplaySession?.(me.id)||null):null;
   if(sess&&sess.job===HOLD){
     const a=id001Assignment(sess),worked=a?(typeof totalForAssignment==='function'?Math.max(0,totalForAssignment(a)||0):normalMinutes(sess.start,Date.now())):0,allocated=+a?.suggested||0;
     const put=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v};
     put('currentActual',fmt(worked));put('currentRemaining',fmt(Math.max(0,allocated-worked)));put('currentExceeded',fmt(0));
   }
   updateEmployeeMonthlyLive();
   return out;
 };

 const oldRenderEmployee=window.renderEmployee;
 window.renderEmployee=function(){
   stopID001AtDutyEnd();
   const out=typeof oldRenderEmployee==='function'?oldRenderEmployee.apply(this,arguments):undefined;
   setTimeout(updateEmployeeMonthlyLive,0);
   return out;
 };
 // The main employeeClockTimer -> refreshActiveRunningTime chain already runs these updates once per second.
 // Retire the duplicate V75.2 timer to avoid parallel DOM writes/repaint pressure.
 if(window.v752EmployeeTimer){clearInterval(window.v752EmployeeTimer);window.v752EmployeeTimer=null;}

 // Reopen SAME assignment: reset the parent Job Card as Open immediately on confirmation.
 window.v71ReopenSameAssignment=function(id){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   const a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled);
   const msg=(m,t='Reopen Work')=>typeof window.v74Msg==='function'?window.v74Msg(m,t):alert(m);
   if(!a)return msg('Assignment not found.');
   if(a.job===HOLD)return msg('ID001 must use a new Ideal Time assignment.');
   if(a.rework)return msg('Repeat Work must be handled from Repeat Work controls.');
   if(!a.completed)return msg('This assignment is already open.');
   if((state.assign||[]).some(x=>x&&x.id!==a.id&&x.job===a.job&&x.emp===a.emp&&!x.cancelled&&!x.completed))return msg((user(a.emp)?.name||a.emp)+' already has an open assignment on this Job Card.');
   const worked=(()=>{try{return totalForAssignment(a)||0}catch(_){return 0}})(),allocated=+a.suggested||0,finishedAt=a.completedAt||null;
   const doIt=()=>{
     a.completed=false;delete a.completedAt;a.reopened=true;a.lastReopenedAt=now();a.lastReopenedBy=me.id;
     const j=typeof job==='function'?job(a.job):null;if(j){j.status='Open';delete j.completedAt;j.reopenedAt=now();}
     state.reopenLogs=state.reopenLogs||[];state.reopenLogs.push({id:uid(),assignmentId:a.id,job:a.job,emp:a.emp,suggested:allocated,actualAtReopen:worked,previousCompletedAt:finishedAt,by:me.id,at:now()});
     if(typeof setLastAction==='function')setLastAction('Reopened same assignment '+a.job+' for '+(user(a.emp)?.name||a.emp));
     save();try{if(typeof closeSupervisorModal==='function')closeSupervisorModal();else closeModal()}catch(_){}
     render();setTimeout(()=>msg(a.job+' reopened for '+(user(a.emp)?.name||a.emp)+'. Existing actual time '+fmt(worked)+' is retained.','Work Reopened'),0);
   };
   openModal('<div class="v74-d"><h2>↻ Reopen Same Assignment</h2><div class="notice"><b>Job Card:</b> '+String(a.job)+'<br><b>Technician:</b> '+String(user(a.emp)?.name||a.emp)+'<br><b>Allocated:</b> '+fmt(allocated)+'<br><b>Existing Actual:</b> '+fmt(worked)+'</div><p>This keeps the same employee, same allocated time and previous worked time. It is not Repeat Work.</p><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="green" id="v752reopenconfirm">↻ REOPEN SAME</button></div></div>');
   setTimeout(()=>{const b=document.getElementById('v752reopenconfirm');if(b)b.onclick=doIt},0);
 };

 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 window.v75OpenPublicHolidays=function(){
   if(!me||me.role!=='Manager')return;
   const rows=holidays().slice().sort((a,b)=>entryKey(a).localeCompare(entryKey(b)));
   const body=rows.length?'<div class="v74-scroll"><table><tr><th>Date</th><th>Holiday</th><th>Action</th></tr>'+rows.map(h=>'<tr><td><b>'+esc(entryKey(h))+'</b></td><td>'+esc(typeof h==='object'?(h.name||'Public Holiday'):'Public Holiday')+'</td><td><button class="danger" onclick="v75RemovePublicHoliday(\''+esc(entryKey(h))+'\')">REMOVE</button></td></tr>').join('')+'</table></div>':'<div class="notice">No additional public holidays are configured.</div>';
   openModal('<div class="section-title"><h2>📅 Public Holidays</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="notice"><b>Friday is always a holiday.</b><br>On Friday or a Manager-declared public holiday, normal Job Card work is allowed but all worked time is OVERTIME. ID001 cannot be assigned or run.</div><div class="grid"><label>Holiday Date<br><input id="v75HolidayDate" type="date"></label><label>Holiday Name<br><input id="v75HolidayName" placeholder="Government Public Holiday"></label></div><p><button class="green" onclick="v75AddPublicHoliday()">+ ADD HOLIDAY</button></p>'+body);
 };
 window.v75AddPublicHoliday=function(){
   if(!me||me.role!=='Manager')return;
   const date=(document.getElementById('v75HolidayDate')?.value||'').trim(),name=(document.getElementById('v75HolidayName')?.value||'').trim()||'Public Holiday';
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return typeof window.v74Msg==='function'?window.v74Msg('Select a valid holiday date.','Public Holidays'):alert('Select a valid holiday date.');
   if(holidays().some(h=>entryKey(h)===date))return typeof window.v74Msg==='function'?window.v74Msg('That date is already marked as a holiday.','Public Holidays'):alert('Holiday already exists.');
   holidays().push({date,name,createdAt:Date.now(),createdBy:me.id});save();window.v75OpenPublicHolidays();
 };
 window.v75RemovePublicHoliday=function(date){
   if(!me||me.role!=='Manager')return;
   state.workshopHolidays=holidays().filter(h=>entryKey(h)!==String(date));save();window.v75OpenPublicHolidays();
 };
 window.v65OpenAdmin=function(){
   if(!me||me.role!=='Manager')return;
   openModal('<div class="section-title"><h2>Admin</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="v65-admin-grid"><button class="blue" onclick="v42SyncNow()">↻ SYNC NOW</button><button class="green" onclick="v63Backup()">☁ BACKUP NOW</button><button class="secondary" onclick="v63BackupHistory()">BACKUP HISTORY</button><button class="secondary" onclick="openUserManagement()">USER MANAGEMENT</button><button class="manager-action manager-amber" onclick="v75OpenPublicHolidays()">📅 PUBLIC HOLIDAYS</button></div><div class="notice"><b>Holiday rules</b><br>Friday is always a holiday. Manager-added public holidays are shared with all staff. Work on holidays is counted as overtime; ID001 is disabled.</div>');
 };

 window.v752HolidayRuntime=true;
})();


/* V75.3 ID001 REPORT + TIME BREAKDOWN
   - Work sessions start only after the employee presses START.
   - ID001 is excluded from every normal Finished Job Card view.
   - ID001 time is reported separately and counts as Actual Working Time,
     while Productive Actual remains normal Job Card work only.
   - Ideal Time is only uncovered duty-hour gaps between sessions. */
(function(){'use strict';
 const HOLD='ID001';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmtMin=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){const n=Math.max(0,Math.round(+m||0));return Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m'}};
 const monthBounds=()=>{const d=new Date();return{from:new Date(d.getFullYear(),d.getMonth(),1).getTime(),to:new Date(d.getFullYear(),d.getMonth()+1,1).getTime()}};
 const dayStart=v=>{const d=new Date(v);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()};
 const sessionNormal=(s,from,to)=>{
   const st=Math.max(+s.start||0,from),en=Math.min(+(s.end||Date.now()),to);
   if(en<=st)return 0;
   try{return window.sessionNormalMinutes?Math.max(0,window.sessionNormalMinutes({start:st,end:en},en)||0):Math.max(0,(en-st)/60000)}catch(_){return Math.max(0,(en-st)/60000)}
 };
 const id001Minutes=(emp,from,to)=>(state.sessions||[]).filter(s=>s&&s.emp===emp&&s.job===HOLD&&s.start<to&&(s.end||Date.now())>from).reduce((n,s)=>n+sessionNormal(s,from,to),0);
 const productiveMinutes=(emp,from,to)=>(state.sessions||[]).filter(s=>s&&s.emp===emp&&s.job!==HOLD&&s.start<to&&(s.end||Date.now())>from).reduce((n,s)=>n+sessionNormal(s,from,to),0);
 const idealMinutes=(emp,from,to)=>{try{return typeof window.monthlyIdealTimeMinutes==='function'?Math.max(0,window.monthlyIdealTimeMinutes(emp,from,to)||0):0}catch(_){return 0}};
 const overtimeMinutes=(emp,from,to)=>{try{return typeof window.overtimeForEmployee==='function'?Math.max(0,window.overtimeForEmployee(emp,from,to)||0):0}catch(_){return 0}};
 window.v753ID001Minutes=id001Minutes;
 window.v753ProductiveMinutes=productiveMinutes;

 function cleanNormalFinishedLists(root=document){
   if(!root)return;
   root.querySelectorAll('table tr').forEach(tr=>{
     const cells=[...tr.querySelectorAll('td')].map(td=>(td.textContent||'').trim().toUpperCase());
     const hasID001=cells.some(v=>v===HOLD||v.startsWith(HOLD+' ')||v.includes(' '+HOLD+' '));
     if(hasID001){
       const section=tr.closest('.card,.manager-section,.v67-section,.v74-scroll,.report-table-wrap,.job-list-wrap')||tr.parentElement;
       const title=((section?.querySelector?.('h2,h3,h4')?.textContent||'')+' '+(section?.textContent||'')).toLowerCase();
       if(title.includes('finished')||title.includes('completed')||title.includes('production'))tr.remove();
     }
   });
 }
 window.v753CleanFinishedLists=cleanNormalFinishedLists;

 function addEmployeeTimeBreakdown(){
   if(!me||me.role!=='Employee')return;
   const put=(el,value)=>{if(el&&el.textContent!==value)el.textContent=value};
   const root=document.getElementById('employeeView');if(!root)return;
   const {from,to}=monthBounds(),productive=productiveMinutes(me.id,from,to),id001=id001Minutes(me.id,from,to),actual=productive+id001,ideal=idealMinutes(me.id,from,to),ot=overtimeMinutes(me.id,from,to);
   const month=[...root.querySelectorAll('.month-summary')][0];if(!month)return;
   let grid=month.querySelector('.grid,.employee-month-grid');if(!grid)return;
   let box=document.getElementById('v753ActualBreakdown');
   const html='<div id="v753ActualBreakdown" class="notice v753-actual-breakdown"><b>Total Actual Working</b><div class="stat">'+fmtMin(actual)+'</div><span class="small">Productive + ID001</span></div>'+
     '<div id="v753ProductiveCard" class="notice"><b>Productive Actual</b><div class="stat">'+fmtMin(productive)+'</div><span class="small">Normal Job Card work</span></div>'+
     '<div id="v753ID001Card" class="notice"><b>ID001 Time</b><div class="stat">'+fmtMin(id001)+'</div><span class="small">Available / no work provided</span></div>';
   if(!box)grid.insertAdjacentHTML('beforeend',html);
   else{
     put(box.querySelector('.stat'),fmtMin(actual));
     const p=document.querySelector('#v753ProductiveCard .stat');put(p,fmtMin(productive));
     const i=document.querySelector('#v753ID001Card .stat');put(i,fmtMin(id001));
   }
   root.querySelectorAll('.month-summary .notice').forEach(card=>{
     const label=(card.querySelector('b')?.textContent||'').trim();
     const stat=card.querySelector('.stat');
     if(!stat)return;
     if(label==='Total Ideal Time')put(stat,fmtMin(ideal));
     if(label==='Overtime')put(stat,fmtMin(ot));
   });
 }

 function filterBounds(){
   const f=document.getElementById('v753From')?.value||'',t=document.getElementById('v753To')?.value||'';
   const now=new Date(),defFrom=new Date(now.getFullYear(),now.getMonth(),1).getTime(),defTo=new Date(now.getFullYear(),now.getMonth()+1,1).getTime();
   const from=f?new Date(f+'T00:00:00').getTime():defFrom;
   const to=t?new Date(t+'T23:59:59.999').getTime()+1:defTo;
   return {from,to};
 }
 function id001Rows(from,to){
   return users.filter(u=>u&&u.role==='Employee').map(u=>{
     const sessions=(state.sessions||[]).filter(s=>s&&s.emp===u.id&&s.job===HOLD&&s.start<to&&(s.end||Date.now())>from);
     const minutes=sessions.reduce((n,s)=>n+sessionNormal(s,from,to),0);
     return {u,sessions,minutes};
   }).filter(x=>x.sessions.length||x.minutes>0).sort((a,b)=>b.minutes-a.minutes);
 }
 window.v753RenderID001Report=function(){
   const host=document.getElementById('v753ReportBody');if(!host)return;
   const {from,to}=filterBounds(),rows=id001Rows(from,to),total=rows.reduce((n,x)=>n+x.minutes,0);
   host.innerHTML='<div class="notice"><b>Total ID001 Hours</b><div class="stat">'+fmtMin(total)+'</div><span class="small">'+rows.length+' employee'+(rows.length===1?'':'s')+'</span></div>'+
     (rows.length?'<div class="v74-scroll"><table><tr><th>Employee</th><th>Department</th><th>Sessions</th><th>ID001 Hours</th><th></th></tr>'+
       rows.map(x=>'<tr><td><b>'+esc(x.u.name)+'</b><br><span class="small">'+esc(x.u.id)+'</span></td><td>'+esc(x.u.department||'—')+'</td><td>'+x.sessions.length+'</td><td><b>'+fmtMin(x.minutes)+'</b></td><td><button class="blue" onclick="v753OpenID001Employee(\''+esc(x.u.id)+'\')">DETAILS</button></td></tr>').join('')+'</table></div>':'<div class="notice">No ID001 time in the selected dates.</div>');
 };
 window.v753ReportFilter=window.v753ReportFilter||{from:'',to:''};
 window.v753SaveReportFilter=function(){
   const f=document.getElementById('v753From')?.value||window.v753ReportFilter.from||'';
   const t=document.getElementById('v753To')?.value||window.v753ReportFilter.to||'';
   window.v753ReportFilter={from:f,to:t};
 };
 window.v753OpenID001Employee=function(emp){
   window.v753SaveReportFilter();
   const {from,to}=filterBounds(),u=user(emp),rows=(state.sessions||[]).filter(s=>s&&s.emp===emp&&s.job===HOLD&&s.start<to&&(s.end||Date.now())>from).sort((a,b)=>b.start-a.start);
   const body=rows.length?'<div class="v74-scroll"><table><tr><th>Date</th><th>Start</th><th>Stop</th><th>ID001 Hours</th></tr>'+
     rows.map(s=>{const en=s.end||Date.now();return '<tr><td>'+esc(new Date(s.start).toLocaleDateString())+'</td><td>'+esc(new Date(s.start).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))+'</td><td>'+esc(s.end?new Date(s.end).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'Running')+'</td><td><b>'+fmtMin(sessionNormal(s,from,to))+'</b></td></tr>'}).join('')+'</table></div>':'<div class="notice">No ID001 sessions in the selected dates.</div>';
   openModal('<div class="section-title"><h2>ID001 — '+esc(u?.name||emp)+'</h2><button class="secondary" onclick="v753OpenID001Report(true)">Back</button></div>'+body);
 };
 window.v753OpenID001Report=function(preserve){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   const d=new Date(),first=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01',today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
   const from=preserve&&window.v753ReportFilter.from?window.v753ReportFilter.from:first;
   const to=preserve&&window.v753ReportFilter.to?window.v753ReportFilter.to:today;
   window.v753ReportFilter={from,to};
   openModal('<div class="section-title"><h2>◷ ID001 Details</h2><div><button class="secondary" onclick="window.print()">Print</button> <button class="secondary" onclick="closeModal()">Close</button></div></div><div class="notice"><b>ID001 purpose</b><br>Time when an employee is available but no normal workshop work is provided. It counts toward Actual Working Time, but stays separate from productive Job Card work and never appears in Finished Job Cards.</div><div class="row"><label>From<br><input id="v753From" type="date" value="'+from+'" onchange="v753SaveReportFilter();v753RenderID001Report()"></label><label>To<br><input id="v753To" type="date" value="'+to+'" onchange="v753SaveReportFilter();v753RenderID001Report()"></label></div><div id="v753ReportBody" style="margin-top:12px"></div>');
   setTimeout(window.v753RenderID001Report,0);
 };

 function injectDashboardID001Button(){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   if(me.role==='Manager')return; // Manager ID001 visibility is consolidated into Workshop Control Center > Available Workers.
   const root=document.getElementById(me.role==='Manager'?'managerView':'supervisorView');if(!root||root.querySelector('#v753ID001Dashboard'))return;
   const b=document.createElement('section');
   b.id='v753ID001Dashboard';b.className='card v753-id001-dashboard';
   b.innerHTML='<button class="blue big-action" style="width:100%" onclick="v753OpenID001Report()">◷ ID001 DETAILS / HOURS</button><div class="small muted" style="margin-top:6px">Employee ID001 hours · From / To date filter · separate from Finished Job Cards</div>';
   // Keep ID001 as a compact lower action; never inject it near Quick Entry / Assign controls.
   const actionGrid=root.querySelector('.v84-action-grid');
   if(actionGrid){b.classList.add('v93-id001-action');actionGrid.appendChild(b)}else root.appendChild(b);
 }
 window.v753InjectDashboardID001Button=injectDashboardID001Button;
 const oldRender=window.render;
 window.render=function(){
   const r=typeof oldRender==='function'?oldRender.apply(this,arguments):undefined;
   setTimeout(()=>{cleanNormalFinishedLists(document);addEmployeeTimeBreakdown();injectDashboardID001Button()},0);
   return r;
 };
 const oldRefresh=window.refreshActiveRunningTime;
 window.refreshActiveRunningTime=function(){
   const r=typeof oldRefresh==='function'?oldRefresh.apply(this,arguments):undefined;
   addEmployeeTimeBreakdown();return r;
 };
 // addEmployeeTimeBreakdown is already chained into refreshActiveRunningTime once per second.
 // Retire the duplicate V75.3 timer so Employee has one second-level DOM update path.
 if(window.v755EmployeeBreakdownTimer){clearInterval(window.v755EmployeeBreakdownTimer);window.v755EmployeeBreakdownTimer=null;}

 // Reconcile stale ID001 sessions from ANY logged-in role/device.
 // If the employee app was closed at duty end, Supervisor/Manager opening or syncing
 // the app still closes the session at the exact 13:00/19:00 boundary.
 function reconcileID001Globally(){
   try{
     if(typeof window.v75StopID001AtDutyEnd==='function'){
       const changed=window.v75StopID001AtDutyEnd();
       if(changed)cleanNormalFinishedLists(document);
       return changed;
     }
   }catch(e){console.warn('ID001 duty-end reconcile failed',e)}
   return false;
 }
 window.v754ReconcileID001Globally=reconcileID001Globally;
 const priorCloudPull=window.v42AfterCloudPull;
 window.v42AfterCloudPull=function(before,after){
   let r;if(typeof priorCloudPull==='function')r=priorCloudPull.apply(this,arguments);
   setTimeout(()=>{if(reconcileID001Globally()){try{if(typeof window.cloudScheduleSave==='function')window.cloudScheduleSave()}catch(_){}}},0);
   return r;
 };
 if(window.v754ID001GlobalTimer)clearInterval(window.v754ID001GlobalTimer);
 window.v754ID001GlobalTimer=setInterval(reconcileID001Globally,15000);
 setTimeout(reconcileID001Globally,0);

 window.v753ManualStartOnly=true;
 window.v753ID001ReportReady=true;
 window.v754FinalRuntimeFixes=true;
})();


/* V75.5 LEAVE CONTROL + PAUSED-JOB ID001 AUTHORITY */
(function(){'use strict';
 const H='ID001';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const dateKey=ts=>window.zukaitV2.leave.dashboard(state,ts).day;
 const dayStartFromKey=k=>{const p=String(k||'').split('-').map(Number);return p.length===3?new Date(p[0],p[1]-1,p[2]).getTime():NaN};
 const periodLabel=p=>p==='AM'?'Morning Half Day — 8:00 AM to 1:00 PM':p==='PM'?'Afternoon Half Day — 3:00 PM to 7:00 PM':'Full Day — 8:00 AM to 1:00 PM + 3:00 PM to 7:00 PM';
 const leaveSegments=l=>window.zukaitV2.leave.segments(l);
 const leaveLabel=l=>window.zukaitV2.leave.label(l);
 const approvedLeaveLabel=l=>({ANNUAL:'Annual Leave Approved',EMERGENCY:'Emergency Leave Approved'})[l.approvalType]||leaveLabel(l);
 window.v755LeaveSegments=leaveSegments;
 window.v755LeaveLabel=leaveLabel;
 window.v755LeaveDays=l=>window.zukaitV2.leave.days(l);
 const timeValue=t=>t==null?'':new Date(Number(t)).toTimeString().slice(0,8);
 function overrideField(prefix){return me?.role==='Manager'?'<label><input type="checkbox" id="'+prefix+'LeaveOverride"> Override incorrect work records (reason required)</label>':'';}
 function leaveTimeField(prefix,l={}){return '<label>Leave from (optional)<br><input type="time" step="1" id="'+prefix+'LeaveFrom" value="'+esc(timeValue(l.startAt))+'"><small>Earlier work is kept. Leave starts after the last recorded work if this is blank.</small></label>';}
 function prepareLeave(l,prefix){
   const time=document.getElementById(prefix+'LeaveFrom')?.value;
   if(time){const t=new Date(l.date+'T'+time).getTime(),base=window.zukaitV2.leave.baseSegments(l);if(!Number.isFinite(t)||!base.length||t<base[0][0]||t>=base[base.length-1][1]){alert('Choose a leave start within the selected duty period.');return null;}l.startAt=t;}else delete l.startAt;
   if(me?.role==='Manager'&&document.getElementById(prefix+'LeaveOverride')?.checked&&hasSessionConflict(l.emp,l)){const reason=window.prompt('Reason for overriding incorrect work records:','');if(reason===null)return null;if(!String(reason).trim()){alert('Manager override reason is required.');return null;}l.managerOverride=true;l.managerOverrideReason=String(reason).trim();return l;}
   const result=window.zukaitV2.leave.afterWork(l,{sessions:state.sessions||[],now:Date.now()});
   if(!result.ok){alert(result.code==='ACTIVE_WORK'?'Pause or stop the current work before marking leave.': 'No duty time remains after the recorded work in this period. Choose another leave period.');return null;}
   return result.leave;
 }
 const activeLeaveRows=()=>window.zukaitV2?.leave?.active?.()||(Array.isArray(state.leaves)?state.leaves.filter(l=>l&&!l.cancelled):[]);
 const leaveRowsFor=(emp,from,to)=>activeLeaveRows().filter(l=>l.emp===emp).filter(l=>leaveSegments(l).some(([a,b])=>b>from&&a<to));
 window.v63LeaveOverlapMinutes=function(emp,from,to){
   return leaveRowsFor(emp,from,to).reduce((sum,l)=>sum+leaveSegments(l).reduce((n,[a,b])=>n+Math.max(0,Math.min(to,b)-Math.max(from,a))/60000,0),0);
 };
 window.v63IsOnLeave=function(emp,ts=Date.now()){
   return activeLeaveRows().some(l=>String(l.emp)===String(emp)&&(l.approvalType?l.date===dateKey(ts):leaveSegments(l).some(([a,b])=>ts>=a&&ts<b)));
 };

 function userSafe(id){try{return user(id)||{id,name:id,role:'',department:''}}catch(_){return{id,name:id,role:'',department:''}}}
 function canManageTarget(target){
   if(!me||!target)return false;
   if(String(target)===String(me.id))return true;
   const u=userSafe(target);
   if(me.role==='Manager')return u.role==='Employee'||u.role==='Supervisor';
   if(me.role==='Supervisor')return u.role==='Employee';
   return false;
 }
 function hasSessionConflict(emp,l){
   return (state.sessions||[]).some(s=>s&&s.emp===emp&&leaveSegments(l).some(([a,b])=>Math.min(s.end||Date.now(),b)>Math.max(s.start||0,a)));
 }
 function hasDuplicate(emp,l){
   return activeLeaveRows().some(x=>x.emp===emp&&x.date===l.date&&(x.period==='FULL'||l.period==='FULL'||x.period===l.period));
 }
 function closedLeaveDay(l){
   const seg=leaveSegments(l)[0];if(!seg)return false;
   const ts=seg[0];
   try{return typeof window.v75IsClosedWorkshopDay==='function'?window.v75IsClosedWorkshopDay(ts):new Date(ts).getDay()===5}catch(_){return new Date(ts).getDay()===5}
 }
 function notifyLeave(l){
   // Leave and leaveAudit are the shared record. Self-entry notifications use
   // the existing requests collection, which the Employee API permits.
   if(l.by===l.emp && userSafe(l.emp).role!=='Manager'){
     state.requests=state.requests||[];
     state.requests.push({id:uid(),type:'leave_notice',emp:l.emp,job:'',status:'New',message:(userSafe(l.emp).name||l.emp)+' marked '+leaveLabel(l)+' leave for '+l.date+(l.remark?' — '+l.remark:''),createdAt:Date.now(),leaveId:l.id});
   }
 }

 window.v755OpenLeaveForm=function(target){
   target=target||me?.id;if(!target||!canManageTarget(target))return;
   const u=userSafe(target),today=dateKey(Date.now()),self=String(target)===String(me.id);
   const rows=activeLeaveRows().filter(l=>l.emp===target).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,12);
   openModal('<div class="section-title"><h2>Leave — '+esc(u.name)+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     (me.role==='Manager'?'<p class="notice">Forgotten leave? Choose a past date and enter a reason.</p>':'')+
     (me.role==='Manager'?'<div class="grid"><label>Approval<br><select id="v755LeaveApproval"><option value="">Regular leave</option><option value="ANNUAL">Annual Leave Approved</option><option value="EMERGENCY">Emergency Leave Approved</option></select></label><label>To date (approved leave)<br><input id="v755LeaveTo" type="date"></label></div>':'')+
     '<div class="grid"><label>Date<br><input type="date" id="v755LeaveDate" '+(me.role==='Manager'?'':'min="'+today+'" ')+'value="'+today+'"></label><label>Leave Type<br><select id="v755LeavePeriod"><option value="FULL">Full Day</option><option value="AM">Morning Half Day — 8:00 AM to 1:00 PM</option><option value="PM">Afternoon Half Day — 3:00 PM to 7:00 PM</option></select></label></div>'+
     leaveTimeField('v755')+overrideField('v755')+
     '<label>Remark / Reason '+(me.role==='Manager'?'(required for past dates)':'(optional)')+'<br><input id="v755LeaveRemark" style="width:100%" placeholder=""></label>'+
     '<p><button class="green big-action" onclick="v755SaveLeave(\''+esc(target)+'\')">'+(self?'MARK MY LEAVE':'MARK LEAVE')+'</button></p>'+
     '<h3>Recent Leave</h3>'+(rows.length?'<div style="overflow:auto"><table><tr><th>Date</th><th>Type</th><th>Marked By</th><th>Remark</th></tr>'+
       rows.map(l=>'<tr><td>'+esc(l.date)+'</td><td>'+esc(approvedLeaveLabel(l))+'</td><td>'+esc(userSafe(l.by).name||l.by)+'</td><td>'+esc(l.remark||'—')+(me.role==='Manager'?'<br><button type="button" class="danger" data-leave-delete="'+esc(l.id)+'">Delete leave</button>':'')+'</td></tr>').join('')+'</table></div>':'<div class="notice">No leave records.</div>'));
 };
 let leaveSaveRefreshing=false;
 window.v755SaveLeave=function(emp,prefix='v755'){
   if(!canManageTarget(emp))return;
   const cloud=window.zukaitCloud;
   // The live worker feed and shared workshop snapshot refresh independently.
   // Validate against a fresh shared snapshot, never close or rewrite sessions.
   if(typeof cloud?.pull==='function'&&window.navigator?.onLine){
     if(leaveSaveRefreshing)return;
     leaveSaveRefreshing=true;
     const actor=me.id;
     return Promise.resolve().then(()=>cloud.pull(true)).then(refreshed=>{
       if(me?.id!==actor||!canManageTarget(emp))return;
       if(!refreshed||cloud.dirty)return alert('Leave and work records are still syncing. Refresh and retry before marking leave.');
       return commitLeave(emp,prefix);
     }).catch(()=>alert('Unable to refresh leave and work records. Refresh and retry before marking leave.'))
       .finally(()=>{leaveSaveRefreshing=false});
   }
   return commitLeave(emp,prefix);
 };
 function commitLeave(emp,prefix){
   if(!canManageTarget(emp))return;
   const date=document.getElementById(prefix+'LeaveDate')?.value,period=document.getElementById(prefix+'LeavePeriod')?.value,remark=document.getElementById(prefix+'LeaveRemark')?.value.trim()||'';
   const approvalType=document.getElementById(prefix+'LeaveApproval')?.value;
   if(approvalType)return commitApprovedLeave(emp,date,document.getElementById(prefix+'LeaveTo')?.value,approvalType,remark);
   if(!date||!['FULL','AM','PM'].includes(period))return alert('Select leave date and leave type.');
   const pastDate=date<dateKey(Date.now());
   if(pastDate&&me.role!=='Manager')return alert('Only a Manager can mark leave for a past date.');
   if(pastDate&&!remark)return alert('Enter a reason for marking forgotten leave.');
   let l={id:uid(),emp,date,period,remark,by:me.id,createdAt:Date.now(),cancelled:false};
   if(pastDate){l.backdated=true;l.backdateReason=remark;}
   if(closedLeaveDay(l))return alert('Leave is not required on Friday or a workshop Public Holiday.');
   if(hasDuplicate(emp,l))return alert('Leave is already recorded for this date/period.');
   l=prepareLeave(l,prefix);if(!l)return;
   const who=userSafe(emp).name||emp;if(!confirm('Confirm Leave\n\nStaff: '+who+'\nDate: '+date+'\nLeave: '+leaveLabel(l)+'\n\nAre you sure you want to mark this leave?'))return;
   state.leaves=state.leaves||[];state.leaveAudit=state.leaveAudit||[];
   state.leaves.push(l);state.leaveAudit.push({id:uid(),action:l.managerOverride?'ADD_OVERRIDE':'ADD',leaveId:l.id,by:me.id,at:Date.now(),reason:l.managerOverrideReason||l.backdateReason||'',backdated:!!l.backdated,leaveDate:l.date,afterWork:!!l.afterWork,startAt:l.startAt??null});notifyLeave(l);
   save();closeModal();render();
   setTimeout(()=>{if(window.zukaitLeaveHistory?.confirmSaved)return window.zukaitLeaveHistory.confirmSaved(l.id);alert('Leave saved on this device. Synchronize to share it with Manager and Supervisor.')},0);
 };
 window.v63OpenLeave=function(emp){return window.v755OpenLeaveForm(emp||me?.id)};
 window.v63SaveLeave=function(emp){return window.v755SaveLeave(emp,'v63')};

 window.v755OpenUpcomingLeave=function(){
   if(me?.role!=='Manager')return;
   const today=dateKey(Date.now()),staff=new Map(users.filter(u=>u&&u.active!==false).map(u=>[String(u.id),u]));
   const nextDay=date=>new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
   function nextWorkingDay(date){
     for(let i=0;i<366;i++){
       date=nextDay(date);
       if(!closedLeaveDay({date,period:'FULL'}))return date;
     }
     return '';
   }
   const groups=new Map();
   for(const leave of activeLeaveRows()){
     const emp=String(leave.emp);
     if(!staff.has(emp)||!Number.isFinite(Date.parse(leave.date)))continue;
     if(!groups.has(emp))groups.set(emp,[]);
     groups.get(emp).push(leave);
   }
   const departments=new Map();
   for(const [emp,leaves] of groups){
     const u=staff.get(emp),department=u.department||u.role||'Other staff';
     leaves.sort((a,b)=>a.date.localeCompare(b.date));
     const blocks=[];
     for(const row of leaves){
       const last=blocks.at(-1);
       if(last&&(last.to===row.date||nextWorkingDay(last.to)===row.date)){
         if(last.to!==row.date)last.endsMorning=row.period==='AM';
         else last.endsMorning=last.endsMorning&&row.period==='AM';
         last.to=row.date;last.labels.add(approvedLeaveLabel(row));
       }else blocks.push({from:row.date,to:row.date,endsMorning:row.period==='AM',labels:new Set([approvedLeaveLabel(row)])});
     }
     for(const block of blocks.filter(b=>b.to>=today)){
       if(!departments.has(department))departments.set(department,[]);
       const back=block.endsMorning?block.to:nextWorkingDay(block.to);
       departments.get(department).push({...block,name:u.name||emp,back});
     }
   }
   const dateText=date=>date?date.split('-').reverse().join('/'):'—';
   const sections=[...departments].sort(([a],[b])=>a.localeCompare(b)).map(([name,rows])=>
     '<h3>'+esc(name)+'</h3><div style="overflow-x:auto"><table><thead><tr><th>Staff</th><th>Leave</th><th>From</th><th>To</th><th>Expected Return</th></tr></thead><tbody>'+
     rows.sort((a,b)=>a.from.localeCompare(b.from)||a.name.localeCompare(b.name)).map(r=>'<tr><td><b>'+esc(r.name)+'</b></td><td>'+esc([...r.labels].join(', '))+'</td><td>'+esc(dateText(r.from))+'</td><td>'+esc(dateText(r.to))+'</td><td><b>'+esc(dateText(r.back)+(r.endsMorning?' · Afternoon':''))+'</b></td></tr>').join('')+'</tbody></table></div>').join('');
   openModal('<div class="section-title"><h2>Upcoming Leave</h2><button class="secondary" onclick="v755OpenLeaveHub()">Back to Leave</button></div><p style="color:#405470">Current and upcoming leave by department. Return dates follow the workshop calendar.</p>'+(sections||'<div class="notice">No current or upcoming leave.</div>'));
 };
 window.v755OpenLeaveHub=function(){
   if(!me)return;
   if(me.role==='Employee')return window.v755OpenLeaveForm(me.id);
   const allowed=users.filter(u=>u&&u.active!==false&&((me.role==='Manager'&&(u.role==='Employee'||u.role==='Supervisor'))||(me.role==='Supervisor'&&u.role==='Employee')));
   openModal('<style>.leave-hub{color:#17263b}.leave-hub .section-title{display:flex;justify-content:space-between;align-items:center;gap:12px}.leave-hub .leave-staff{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px}.leave-hub .leave-staff button{margin:0!important;min-height:60px;padding:10px 12px;text-align:left;background:#f3f7fc!important;color:#17263b!important;border:1px solid #b6c6da!important;border-radius:10px!important;box-shadow:none!important}.leave-hub .leave-staff button:hover{background:#e4eefb!important;border-color:#557ba9!important}.leave-hub button:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}.leave-hub .leave-staff b{font-size:15px}.leave-hub .leave-meta{display:block;margin-top:4px;font-size:13px;color:#405470!important}.leave-hub .leave-caption{font-size:14px;color:#475569}</style><section class="leave-hub" aria-label="Leave management"><div class="section-title"><h2>Leave</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<button class="green big-action" style="width:100%;margin-bottom:12px" onclick="v755OpenLeaveForm(\''+esc(me.id)+'\')">MY LEAVE</button>'+
     '<div class="grid" style="margin-bottom:12px"><button class="blue big-action" onclick="v755OpenLeaveList(\'history\')">TOTAL LEAVE HISTORY</button><button class="secondary big-action" onclick="v755OpenLeaveList(\'month\')">THIS MONTH LEAVE</button>'+(me.role==='Manager'?'<button class="blue big-action" onclick="v755OpenUpcomingLeave()">UPCOMING LEAVE</button>':'')+'</div>'+'<h3>Mark Staff Leave</h3><p class="leave-caption">Select a staff member to record leave.</p><div class="leave-staff">'+allowed.map(u=>'<button class="secondary" onclick="v755OpenLeaveForm(\''+esc(u.id)+'\')"><b>'+esc(u.name)+'</b><span class="leave-meta">'+esc(u.role+(u.department&&u.department!==u.role?' · '+u.department:''))+'</span></button>').join('')+(allowed.length?'':'<p class="leave-caption">No active staff to show.</p>')+'</div></section>');
 };

 if(!document.getElementById('v88-role-account-style')){let css=document.createElement('style');css.id='v88-role-account-style';css.textContent='.v88-role-account{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.v88-role-account button{min-height:48px;border-radius:13px!important;color:#172033!important;font-weight:900!important;border:1px solid rgba(255,255,255,.8)!important;box-shadow:inset 0 1px 2px #fff,0 5px 12px #0f172214!important}.v88-role-account .v88-sync{background:#e5f3ff!important}.v88-role-account .v88-about{background:#efe9ff!important}.v88-role-account .v88-leave{background:#e9f9ef!important}.v88-role-account .v88-logout{background:#ffe8e8!important;color:#991b1b!important}';document.head.appendChild(css)}
 window.v65OpenAccount=function(){
   if(!me)return;
   openModal('<div class="section-title"><h2>'+esc(me.name)+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="v63-account v88-role-account"><button class="v88-sync" onclick="cloudSyncNow&&cloudSyncNow()">↻ SYNC</button><button class="v88-about" onclick="v63OpenAbout()">ℹ ABOUT</button><button class="v88-leave" onclick="v755OpenLeaveHub()">🗓 LEAVE</button><button class="v88-logout" onclick="logout()">↪ LOGOUT</button><button class="v88-exit" onclick="zukaitExitApp()">⏻ EXIT APP</button></div>');
 };

 function leaveToday(){const d=window.zukaitV2?.leave?.dashboard?.(state);const k=d?.day||dateKey(Date.now());return window.zukaitV2?.leave?.forDate?.(k,state)||activeLeaveRows().filter(l=>l.date===k)}
 function leaveMonth(){const d=window.zukaitV2?.leave?.dashboard?.(state),prefix=(d?.day||dateKey(Date.now())).slice(0,7)+'-';return activeLeaveRows().filter(l=>String(l.date||'').startsWith(prefix))}
 function uniquePeople(rows){return new Set(rows.map(l=>String(l.emp))).size}
 function leaveListHtml(rows){
   const sorted=rows.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.createdAt||0)-(a.createdAt||0));
   return sorted.length?'<div style="overflow:auto"><table><tr><th>Name</th><th>Role / Department</th><th>Date</th><th>Leave Type</th><th>Remark</th><th>Marked By</th></tr>'+
     sorted.map(l=>{const u=userSafe(l.emp),by=userSafe(l.by);return'<tr><td><b>'+esc(u.name)+'</b></td><td>'+esc(u.role+(u.department?' / '+u.department:''))+'</td><td>'+esc(l.date)+'</td><td>'+esc(leaveLabel(l))+'</td><td>'+esc(l.remark||'—')+'</td><td>'+esc(by.name||l.by)+'</td></tr>'}).join('')+'</table></div>':'<div class="notice">No leave records.</div>';
 }
 function commitApprovedLeave(emp,from,to,approvalType,remark){
   if(me?.role!=='Manager'||!['ANNUAL','EMERGENCY'].includes(approvalType))return;
   if(userSafe(emp).active===false)return alert('Choose an active staff member.');
   const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
   if(!validDate(from)||!validDate(to)||from>to)return alert('Choose a valid From and To date.');
   const dayMs=86400000,start=Date.parse(from),end=Date.parse(to),today=dateKey(Date.now());
   if(end-start>=366*dayMs)return alert('Choose a leave range of 366 days or fewer.');
   if(from<today&&!remark)return alert('Enter a reason for approving leave for past dates.');
   const rows=[];
   for(let day=start;day<=end;day+=dayMs){
     const date=new Date(day).toISOString().slice(0,10),row={emp,date,period:'FULL',approvalType,remark};
     if(closedLeaveDay(row))continue;
     if(hasDuplicate(emp,row))return alert('Leave is already recorded for '+date+'.');
     if(hasSessionConflict(emp,row))return alert('Work time overlaps leave on '+date+'. Review the work record before approving.');
     rows.push(row);
   }
   if(!rows.length)return alert('No workshop working days in this range.');
   if(!confirm(approvedLeaveLabel(rows[0])+' for '+(userSafe(emp).name||emp)+' from '+from+' to '+to+' ('+rows.length+' working days)?'))return;
   const at=Date.now(),by=me.id,approvalId=uid();
   state.leaves=state.leaves||[];state.leaveAudit=state.leaveAudit||[];
   for(const row of rows){
     const id=uid(),backdated=row.date<today;
     state.leaves.push({...row,id,by,approvalId,createdAt:at,cancelled:false,...(backdated?{backdated,backdateReason:remark}:{})});
     state.leaveAudit.push({id:uid(),action:'ADD',leaveId:id,by,at,reason:remark,backdated,leaveDate:row.date});
   }
   save();closeModal();render();
   alert('Leave recorded on this device. Synchronize to share it with Manager and Supervisor.');
 }
 // Manager-only corrections to an explicit annual approval. Preserve daily audit authority.
 function annualApproval(id){
   if(!id)return [];
   const rows=(state.leaves||[]).filter(l=>l&&String(l.approvalId||'')===String(id)&&!l.cancelled);
   if(!rows.length||rows.some(l=>l.approvalType!=='ANNUAL'||l.period!=='FULL'||l.startAt!=null||l.managerOverride||String(l.emp)!==String(rows[0].emp)))return [];
   if(new Set(rows.map(l=>l.date)).size!==rows.length)return [];
   return rows.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 }
 const validPeriodDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
 let annualPeriodDraft=null,annualPeriodSaving=false;
 window.v755OpenAnnualPeriod=function(id){
   if(me?.role!=='Manager')return;
   const rows=annualApproval(id);
   if(!rows.length)return alert('This approval has individual corrections. Use daily records instead.');
   const first=rows[0],last=rows[rows.length-1];
   annualPeriodDraft={id:String(id),actor:me.id,version:JSON.stringify(rows)};
   openModal('<div class="section-title"><h2>Edit Annual Leave Period</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
    '<p>'+esc(userSafe(first.emp).name||first.emp)+' · '+rows.length+' recorded working days</p>'+
    '<div class="grid"><label>From date<br><input type="date" id="v755PeriodFrom" value="'+esc(first.date)+'"></label><label>Last leave date<br><input type="date" id="v755PeriodTo" value="'+esc(last.date)+'"></label></div>'+
    '<p class="notice">For early return, set the last leave date before duty resumes. Individual corrections inside the period are preserved.</p>'+
    '<label>Reason for change (required)<br><input id="v755PeriodReason"></label>'+
    '<button type="button" class="green" onclick="v755SaveAnnualPeriod()">Save leave period</button>');
 };
 window.v755SaveAnnualPeriod=async function(){
   if(me?.role!=='Manager'||annualPeriodSaving||!annualPeriodDraft||annualPeriodDraft.actor!==me.id)return;
   const draft=annualPeriodDraft,from=document.getElementById('v755PeriodFrom')?.value,to=document.getElementById('v755PeriodTo')?.value,reason=document.getElementById('v755PeriodReason')?.value.trim()||'';
   if(!validPeriodDate(from)||!validPeriodDate(to)||from>to||Date.parse(to)-Date.parse(from)>=366*86400000)return alert('Choose a valid leave range of 366 days or fewer.');
   if(!reason)return alert('Enter a reason for changing the leave period.');
   annualPeriodSaving=true;
   try{
     const cloud=window.zukaitCloud;
     if(typeof cloud?.pull==='function'){
       if(!window.navigator?.onLine)return alert('Connect and synchronize before editing an approved leave period.');
       const refreshed=await cloud.pull(true);
       if(!refreshed||cloud.dirty)return alert('Leave and work records are still syncing. Refresh and retry.');
     }
     if(me?.role!=='Manager'||me.id!==draft.actor||annualPeriodDraft!==draft)return;
     const rows=annualApproval(draft.id);
     if(!rows.length||JSON.stringify(rows)!==draft.version)return alert('The leave period changed. Reopen it before saving.');
     const first=rows[0],last=rows[rows.length-1],emp=first.emp;
     if(userSafe(emp).active===false)return alert('Choose an active staff member.');
     const remove=rows.filter(l=>l.date<from||l.date>to),keep=rows.filter(l=>l.date>=from&&l.date<=to),add=[];
     // Do not silently restore missing or cancelled days inside the original active bounds.
     for(let t=Date.parse(from);t<=Date.parse(to);t+=86400000){
       const date=new Date(t).toISOString().slice(0,10);
       if(date>=first.date&&date<=last.date)continue;
       const row={emp,date,period:'FULL',approvalType:'ANNUAL',approvalId:draft.id,remark:first.remark||''};
       if(closedLeaveDay(row))continue;
       if(hasDuplicate(emp,row))return alert('Leave is already recorded for '+date+'.');
       if(hasSessionConflict(emp,row))return alert('Work time overlaps leave on '+date+'. Review the work record before changing the approval.');
       add.push(row);
     }
     if(!keep.length&&!add.length)return alert('No workshop working days remain. Cancel individual records if the entire approval was incorrect.');
     if(!remove.length&&!add.length)return alert('No recorded leave days need changing.');
     if(!confirm('Change annual leave for '+(userSafe(emp).name||emp)+'?\nFrom '+from+' to '+to+'\nAdd '+add.length+' working days; cancel '+remove.length+' working days.\nReason: '+reason))return;
     const at=Date.now(),by=me.id,today=dateKey(at),audit=[],newRows=[];
     for(const l of remove)audit.push({id:uid(),action:'DELETE',leaveId:l.id,by,at,reason,before:{...l}});
     for(const row of add){
       const id=uid(),backdated=row.date<today;
       newRows.push({...row,id,by,createdAt:at,cancelled:false,...(backdated?{backdated,backdateReason:reason}:{})});
       audit.push({id:uid(),action:'ADD',leaveId:id,by,at,reason,backdated,leaveDate:row.date});
     }
     for(const l of remove)Object.assign(l,{cancelled:true,cancelledAt:at,cancelledBy:by,cancelReason:reason});
     state.leaves.push(...newRows);state.leaveAudit=state.leaveAudit||[];state.leaveAudit.push(...audit);
     annualPeriodDraft=null;save();closeModal();render();
     alert('Leave period updated on this device. Synchronize to share the change.');
   }catch(_){alert('Unable to complete the leave period update. Refresh Leave History before retrying.');}
   finally{annualPeriodSaving=false;}
 };
 window.v755OpenLeaveList=function(mode){
   const rows=mode==='history'?(window.zukaitV2?.leave?.history?.()||activeLeaveRows()):mode==='month'?leaveMonth():leaveToday();
   const title=mode==='history'?'Total Leave History':mode==='month'?'This Month Leave':'Today’s Leave';
   openModal('<div class="section-title"><h2>'+title+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+(mode==='history'?'<div class="notice">Full Day = 1 day · Morning / Afternoon Half Day = 0.5 day · Records: '+rows.length+' · Total leave: '+rows.reduce((n,l)=>n+(l.period==='FULL'?1:.5),0).toFixed(1)+' day(s)</div>':'')+leaveListHtml(rows));
 };
 window.v114EditLeave=function(id){
   if(!me||me.role!=='Manager')return;
   const l=(state.leaves||[]).find(x=>x&&String(x.id)===String(id)&&!x.cancelled);if(!l)return;
   const staff=(users||[]).filter(u=>u&&(u.role==='Employee'||u.role==='Supervisor'));
   openModal('<div class="section-title"><h2>Edit Leave</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
    '<label>Staff<br><select id="v114LeaveEmp">'+staff.map(u=>'<option value="'+esc(u.id)+'" '+(String(u.id)===String(l.emp)?'selected':'')+'>'+esc(u.name)+'</option>').join('')+'</select></label>'+
    '<div class="grid"><label>Date<br><input type="date" id="v114LeaveDate" value="'+esc(l.date)+'"></label><label>Leave Type<br><select id="v114LeavePeriod"><option value="FULL" '+(l.period==='FULL'?'selected':'')+'>Full Day</option><option value="AM" '+(l.period==='AM'?'selected':'')+'>Morning Half Day</option><option value="PM" '+(l.period==='PM'?'selected':'')+'>Afternoon Half Day</option></select></label></div>'+
    leaveTimeField('v114',l)+overrideField('v114')+
    '<label>Remark / Reason<br><input id="v114LeaveRemark" style="width:100%" value="'+esc(l.remark||'')+'"></label>'+
    '<div class="v74-actions"><button class="danger" onclick="v114DeleteLeave(\''+esc(l.id)+'\')">DELETE</button><button class="green" onclick="v114SaveLeaveEdit(\''+esc(l.id)+'\')">SAVE CHANGES</button></div>');
 };
 window.v114SaveLeaveEdit=function(id){
   if(!me||me.role!=='Manager')return;
   const l=(state.leaves||[]).find(x=>x&&String(x.id)===String(id)&&!x.cancelled);if(!l)return;
   const emp=document.getElementById('v114LeaveEmp')?.value,date=document.getElementById('v114LeaveDate')?.value,period=document.getElementById('v114LeavePeriod')?.value,remark=document.getElementById('v114LeaveRemark')?.value.trim()||'';
   if(!emp||!date||!['FULL','AM','PM'].includes(period))return alert('Select staff, date and leave type.');
   let candidate={...l,emp,date,period,remark};delete candidate.managerOverride;delete candidate.managerOverrideReason;delete candidate.afterWork;
   if(closedLeaveDay(candidate))return alert('Leave is not required on Friday or a workshop Public Holiday.');
   candidate=prepareLeave(candidate,'v114');if(!candidate)return;
   const duplicate=activeLeaveRows().some(x=>String(x.id)!==String(id)&&String(x.emp)===String(emp)&&x.date===date&&(x.period==='FULL'||period==='FULL'||x.period===period));
   if(duplicate)return alert('Leave is already recorded for this staff/date/period.');
   const editWho=userSafe(emp).name||emp;if(!confirm('Confirm Leave Change\n\nStaff: '+editWho+'\nDate: '+date+'\nLeave: '+leaveLabel(candidate)+'\n\nSave these changes?'))return;
   const before={...l};delete l.startAt;delete l.afterWork;delete l.managerOverride;delete l.managerOverrideReason;Object.assign(l,candidate,{updatedAt:Date.now(),updatedBy:me.id});
   state.leaveAudit=state.leaveAudit||[];state.leaveAudit.push({id:uid(),action:'EDIT',leaveId:l.id,by:me.id,at:Date.now(),before,after:{...candidate}});
   save();closeModal();render();
 };
 let leaveDeleteRefreshing=false;
 window.v114DeleteLeave=async function(id){
   if(!me||me.role!=='Manager')return;
   if(leaveDeleteRefreshing)return;
   leaveDeleteRefreshing=true;
   const actor=me.id;
   try{
   const cloud=window.zukaitCloud;
   if(typeof cloud?.pull==='function'&&window.navigator?.onLine){
     const refreshed=await cloud.pull(true);
     if(!refreshed||cloud.dirty)return alert('Leave records are still syncing. Synchronize pending changes and retry.');
   }
   if(me?.id!==actor||me?.role!=='Manager')return;
   const l=(state.leaves||[]).find(x=>x&&String(x.id)===String(id)&&!x.cancelled);if(!l)return;
   const reason=prompt('Reason for deleting/cancelling this leave record:','Correction');if(reason===null)return;if(!String(reason).trim())return alert('Enter a reason.');
   if(!confirm('Confirm Delete Leave\n\nStaff: '+(userSafe(l.emp).name||l.emp)+'\nDate: '+l.date+'\nLeave: '+leaveLabel(l)+'\nReason: '+String(reason).trim()+'\n\nRemove this leave from attendance totals? The correction stays in history.'))return;
   const before={...l};
   l.cancelled=true;l.cancelledAt=Date.now();l.cancelledBy=me.id;l.cancelReason=String(reason).trim();
   state.leaveAudit=state.leaveAudit||[];state.leaveAudit.push({id:uid(),action:'DELETE',leaveId:l.id,by:me.id,at:l.cancelledAt,reason:l.cancelReason,before});
   save();closeModal();render();
   setTimeout(()=>window.zukaitLeaveHistory?.confirmDeleted?.(l.id),0);
   }catch(_){alert('Unable to refresh leave records. Retry before deleting leave.');}
   finally{leaveDeleteRefreshing=false;}
 };
 const v114BaseLeaveListHtml=leaveListHtml;
 leaveListHtml=function(rows){
   if(!me||me.role!=='Manager')return v114BaseLeaveListHtml(rows);
   const sorted=rows.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.createdAt||0)-(a.createdAt||0));
   return sorted.length?'<div style="overflow:auto"><table><tr><th>Name</th><th>Role / Department</th><th>Date</th><th>Leave Type</th><th>Remark</th><th>Marked By</th><th>Action</th></tr>'+
    sorted.map(l=>{const u=userSafe(l.emp),by=userSafe(l.by);return'<tr><td><b>'+esc(u.name)+'</b></td><td>'+esc(u.role+(u.department?' / '+u.department:''))+'</td><td>'+esc(l.date)+'</td><td>'+esc(leaveLabel(l))+'</td><td>'+esc(l.remark||'—')+'</td><td>'+esc(by.name||l.by)+'</td><td><button class="blue" onclick="v114EditLeave(\''+esc(l.id)+'\')">EDIT</button></td></tr>'}).join('')+'</table></div>':'<div class="notice">No leave records.</div>';
 };
 window.v114ManagerLeaveCorrection=true;

 function injectManagerLeaveRow(){ /* retired: Leave Management is outside Workshop Control Center */ }


 // Leave must never become Ideal Time. Full-day leave is 5h + 4h; lunch is excluded.
 const leaveAwareIdeal=(emp,from,to)=>{
   const rows=(state.sessions||[]).filter(x=>x&&x.emp===emp&&x.start<to&&(x.end||Date.now())>from)
     .map(x=>({job:x.job,start:Math.max(+x.start||0,from),end:Math.min(+(x.end||Date.now()),to)}))
     .filter(x=>x.end>x.start).sort((a,b)=>a.start-b.start);
   let sum=0,last=null;
   for(const x of rows){
     if(last&&x.start>last.end){
       const avail=typeof window.v75NormalAssignmentAvailableMinutes==='function'?window.v75NormalAssignmentAvailableMinutes(emp,last.end,x.start,last.job):0;
       const leave=window.v63LeaveOverlapMinutes(emp,last.end,x.start);
       sum+=Math.max(0,avail-leave);
     }
     if(!last||x.end>last.end)last={job:x.job,start:x.start,end:x.end};
   }
   return Math.max(0,sum);
 };
 window.monthlyIdealTimeMinutes=leaveAwareIdeal;

 // ID001 may be assigned when all open normal work is PAUSED. Any active or ready/new normal work still blocks it.
 const openHold=emp=>(state.assign||[]).find(a=>a&&a.job===H&&a.emp===emp&&!a.cancelled&&!a.completed)||null;
 const openNormal=emp=>(state.assign||[]).filter(a=>a&&a.job!==H&&a.emp===emp&&!a.cancelled&&!a.completed);
 const normalStatus=a=>{try{return empStatus(a)}catch(_){return a?.completed?'Finished':'New'}};
 // ID001 eligibility is session-authoritative: if no session is currently running,
 // an unfinished productive assignment may remain open/paused for later resume and must not hide the employee.
 const pausedOnlyNormal=emp=>{const rows=openNormal(emp);return rows.length>0&&!activeSession(emp)};
 const idealAvailable=emp=>!activeSession(emp)&&!openHold(emp);
 window.v755PausedOnlyNormal=pausedOnlyNormal;
 window.v75IdealAvailableEmployees=()=>users.filter(u=>u&&u.role==='Employee'&&u.active!==false&&!window.v63IsOnLeave(u.id)&&idealAvailable(u.id));

 const oldAssignCore=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes){
   if(no!==H)return typeof oldAssignCore==='function'?oldAssignCore.apply(this,arguments):undefined;
   const m=Number(minutes),t=Date.now(),n=userSafe(emp).name||emp;
   if(!Number.isFinite(m)||m<1)return typeof window.v74Msg==='function'?window.v74Msg('Enter a valid allocated time for ID001.','Ideal Time'):alert('Enter a valid allocated time for ID001.');
   if(typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t))return typeof window.v74Msg==='function'?window.v74Msg('ID001 cannot be assigned on Friday or a Public Holiday.','Ideal Time'):alert('ID001 cannot be assigned today.');
   if(typeof window.v75IsID001DutyTime==='function'&&!window.v75IsID001DutyTime(t))return typeof window.v74Msg==='function'?window.v74Msg('ID001 can be assigned only during duty hours: 08:00–13:00 and 15:00–19:00.','Ideal Time'):alert('Outside duty hours.');
   if(window.v63IsOnLeave(emp,t))return typeof window.v74Msg==='function'?window.v74Msg(n+' is on leave. ID001 cannot be assigned.','Ideal Time'):alert(n+' is on leave.');
   if(openHold(emp))return typeof window.v74Msg==='function'?window.v74Msg('ID001 is already assigned to '+n+'.','Ideal Time'):alert('ID001 is already assigned.');
   if(activeSession(emp))return typeof window.v74Msg==='function'?window.v74Msg(n+' has an active running job. ID001 cannot be assigned.','Ideal Time'):alert(n+' has an active job.');
   // Open productive assignments are allowed to remain for later resume. The active-session
   // check above is the single authority that prevents productive work and ID001 overlapping.
   state.assign=state.assign||[];
   const a={id:uid(),job:H,emp,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:2,assignedBy:me?.id||'SYSTEM',assignedAt:Date.now(),pausedJobFallback:pausedOnlyNormal(emp)};
   state.assign.push(a);if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+n+' for '+fmt(m));save();render();return a;
 };
 window.v75AssignIdealToAvailable=function(minutes,employeeIds){
   const m=Number(minutes),t=Date.now();if(!Number.isFinite(m)||m<1)return{ok:false,reason:'invalid_time',assigned:[]};
   if(typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t))return{ok:false,reason:'holiday',assigned:[]};
   if(typeof window.v75IsID001DutyTime==='function'&&!window.v75IsID001DutyTime(t))return{ok:false,reason:'outside_duty',assigned:[]};
   const wanted=Array.isArray(employeeIds)&&employeeIds.length?new Set(employeeIds.map(String)):null;
   const list=users.filter(u=>u&&u.role==='Employee'&&(!wanted||wanted.has(String(u.id)))&&!window.v63IsOnLeave(u.id,t)&&idealAvailable(u.id));
   if(!list.length)return{ok:false,reason:'none_available',assigned:[]};
   const created=[];
   for(const u of list){const a={id:uid(),job:H,emp:u.id,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:2,assignedBy:me?.id||'SYSTEM',assignedAt:t,pausedJobFallback:pausedOnlyNormal(u.id)};state.assign.push(a);created.push(a);}
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+created.length+' available staff');save();render();return{ok:true,assigned:created.map(a=>a.emp)};
 };

 const priorRender=window.render;
 window.render=function(){
   const r=typeof priorRender==='function'?priorRender.apply(this,arguments):undefined;
   return r;
 };
 const priorRefresh=window.refreshActiveRunningTime;
 window.refreshActiveRunningTime=function(){
   const r=typeof priorRefresh==='function'?priorRefresh.apply(this,arguments):undefined;
   if(me?.role==='Employee'){
     const root=document.getElementById('employeeView'),n=new Date(),from=new Date(n.getFullYear(),n.getMonth(),1).getTime(),to=new Date(n.getFullYear(),n.getMonth()+1,1).getTime();
     root?.querySelectorAll('.month-summary .notice').forEach(box=>{if((box.querySelector('b')?.textContent||'').trim()==='Total Ideal Time'){const stat=box.querySelector('.stat');if(stat)stat.textContent=fmt(leaveAwareIdeal(me.id,from,to));}});
   }
   return r;
 };

 const css=document.createElement('style');css.id='v755LeaveStyle';css.textContent=
   '.v755-leave-control-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}.v755-leave-card{min-height:95px;border-radius:14px;border:1px solid;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;text-align:left;padding:13px;box-shadow:0 5px 12px rgba(34,55,80,.08)}.v755-leave-card span{font-size:11px;font-weight:900}.v755-leave-card b{font-size:27px;margin:4px 0}.v755-leave-card small{font-size:10px}.v755-leave-card.today{background:#fff1f3;color:#984758;border-color:#f0d4d9}.v755-leave-card.month{background:#f5f0ff;color:#6d4a9d;border-color:#ded1f2}@media(max-width:620px){.v755-leave-control-row{grid-template-columns:1fr 1fr}}';
 document.head.appendChild(css);
 window.v755LeaveAndPausedID001Ready=true;
})();


/* V75.6 SUPERVISOR ACTIVE WORKERS — UNIQUE EMPLOYEES + ID001 COLOUR */
(function(){'use strict';
 const H='ID001';
 const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const P=id=>{try{return user(id)||{id,name:id,department:''}}catch(_){return{id,name:id,department:''}}};
 const J=no=>{try{return job(no)||{no,vehicle:'',reg:''}}catch(_){return{no,vehicle:'',reg:''}}};
 const F=m=>{try{return fmt(Math.max(0,Number(m)||0))}catch(_){return Math.round(Number(m)||0)+'m'}};
 const ass=s=>(state.assign||[]).find(a=>a&&a.id===s?.assignmentId)||
   (state.assign||[]).filter(a=>a&&a.emp===s?.emp&&a.job===s?.job&&!a.cancelled&&!a.completed).sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0]||null;
 const actual=a=>{try{return totalForAssignment(a)||0}catch(_){try{return total(a.job,a.emp)||0}catch(__){return 0}}};
 const status=a=>{try{return empStatus(a)}catch(_){return a?.completed?'Finished':'Started'}};

 function uniqueActiveWorkerRows(){
   const byEmp=new Map();
   (state.sessions||[]).filter(s=>s&&!s.end).forEach(s=>{
     const key=String(s.emp||'');if(!key)return;
     const old=byEmp.get(key);
     // One employee must appear once. When stale overlapping sessions exist,
     // show the latest-started session as the current activity.
     if(!old||(+s.start||0)>(+old.start||0))byEmp.set(key,s);
   });
   return [...byEmp.values()].map(s=>({s,a:ass(s),u:P(s.emp),j:J(s.job)}));
 }
 window.v756UniqueActiveWorkerRows=uniqueActiveWorkerRows;

 window.openActiveWorkers=function(){
   const rows=uniqueActiveWorkerRows();
   const deptName={Denter:'Denting',Painter:'Painting',Mechanic:'Mechanical'};
   const depts=['Denter','Painter','Mechanic'];
   const groups=depts.map(dept=>{
     const list=rows.filter(x=>x.u.department===dept);
     return '<section class="v69-dept v69-'+dept.toLowerCase()+'"><div class="v69-dept-head"><b>'+deptName[dept]+'</b><span>'+list.length+'</span></div>'+
       (list.length?list.map(x=>{
         const hold=x.s.job===H,allocated=x.a?(+x.a.suggested||0):0,ac=x.a?actual(x.a):Math.max(0,(Date.now()-(+x.s.start||Date.now()))/60000);
         return '<details class="v69-worker '+(hold?'v756-id001-worker':'v756-normal-worker')+'"><summary>'+
           E(x.u.name)+' <small class="'+(hold?'v756-id001-badge':'')+'">'+(hold?'ID001 · WAITING':E(x.s.job))+'</small></summary><div>'+
           (hold
             ?'<div class="v756-id001-title">ID001 — AVAILABLE / WAITING</div><b>Current ID001 Time:</b> '+F(ac)+'<br><b>Status:</b> <span class="v756-id001-status">ACTIVE ID001</span>'
             :'<b>Job Card:</b> '+E(x.s.job)+'<br><b>Vehicle:</b> '+E(formatVehicleName(x.j.vehicle)||'—')+' · '+E(x.j.reg||'—')+'<br><b>Allocated:</b> '+F(allocated)+'<br><b>Actual:</b> '+F(ac)+'<br><b>Status:</b> '+E(x.a?status(x.a):'Started')+'<br><button class="blue" onclick="zukaitOpenRunningDetails(\''+E(x.s.job)+'\')">VIEW JOB</button>')+
           '</div></details>';
       }).join(''):'<div class="v69-empty">No active workers</div>')+'</section>';
   }).join('');
   showSupervisorModal('👷 Active Workers','<div class="v756-active-legend"><span class="v756-normal-dot"></span>Normal Job Card <span class="v756-id001-dot"></span>ID001 / Waiting</div><div class="v69-dept-grid">'+groups+'</div>');
 };

 // Today at a Glance: Active Workers means unique people with any current session,
 // including ID001. Never count the same employee twice.
 const prevOverview=window.supervisorOverview;
 window.supervisorOverview=function(rows){
   const html=typeof prevOverview==='function'?prevOverview.apply(this,arguments):'';
   if(!me||me.role!=='Supervisor'||!html)return html;
   const active=uniqueActiveWorkerRows().length;
   // Preserve the complete existing Supervisor overview (including Efficiency,
   // Technician Board, Ready for Delivery, etc.) and change only Active Workers count.
   return html.replace(/(<b>Active Workers<\/b><div class="stat">)\d+(<\/div>)/,'$1'+active+'$2');
 };

 const css=document.createElement('style');css.id='v756ActiveWorkersStyle';css.textContent=
   '.v756-active-legend{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin:0 0 12px;font-size:12px;font-weight:800;color:#475569}.v756-normal-dot,.v756-id001-dot{width:11px;height:11px;border-radius:50%;display:inline-block;margin-right:5px}.v756-normal-dot{background:#2563eb}.v756-id001-dot{background:#7c3aed}.v756-id001-worker{background:#f5f0ff!important;border-color:#d8c8f3!important;box-shadow:0 5px 12px rgba(109,40,217,.12)!important}.v756-id001-worker summary{color:#6d28d9!important}.v756-id001-badge{display:inline-block;background:#ede9fe;color:#6d28d9;border:1px solid #c4b5fd;border-radius:999px;padding:2px 7px;font-weight:900!important}.v756-id001-title{font-weight:900;color:#6d28d9;margin-bottom:7px}.v756-id001-status{display:inline-block;background:#ede9fe;color:#6d28d9;border:1px solid #c4b5fd;border-radius:999px;padding:2px 7px;font-weight:900}';
 document.head.appendChild(css);
 window.v756ActiveWorkersReady=true;
})();


/* V77 IN-APP UPDATE CENTER — SINGLE DOWNLOAD + PROGRESS + INSTALL */
(function(){'use strict';
 const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 window.v77UpdateInfo=window.v77UpdateInfo||{current:'',latest:'',latestCode:0};

 function currentVersion(){try{return window.AndroidBridge?AndroidBridge.getAppVersion():'Web'}catch(_){return'Web'}}
 function currentCode(){try{return window.AndroidBridge?Number(AndroidBridge.getAppVersionCode()||0):0}catch(_){return 0}}
 function updateShell(){
   const cur=currentVersion();window.v77UpdateInfo.current=cur;
   return '<div class="v77-update-card">'+
     '<div class="v77-version-row"><div><span>Current Version</span><b id="v77CurrentVersion">'+E(cur)+'</b></div><div><span>New Version</span><b id="v77NewVersion">—</b></div></div>'+
     '<div id="v77UpdateState" class="v77-update-state muted">Check for updates to see the latest version.</div>'+
     '<div id="v77ProgressWrap" class="v77-progress-wrap" style="display:none"><div class="v77-progress-track"><div id="v77ProgressBar" class="v77-progress-bar" style="width:0%"></div></div><div class="v77-progress-meta"><b id="v77ProgressPct">0%</b><span id="v77ProgressText">Preparing download...</span></div></div>'+
     '<div class="v77-update-actions"><button id="v77CheckBtn" class="blue big-action" onclick="v77CheckUpdate()">CHECK FOR UPDATES</button><button id="v77DownloadBtn" class="green big-action" style="display:none" onclick="v77StartDownload()">DOWNLOAD UPDATE</button><button id="v77InstallBtn" class="green big-action" style="display:none" onclick="v77InstallUpdate()">INSTALL UPDATE</button></div>'+
     '</div>';
 }
 window.v63OpenAbout=function(){
   const version=currentVersion();
   openModal('<div class="section-title"><h2>About</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="notice"><b>Zukait Time Track</b><br>Installed version: '+E(version)+'</div>'+
     (window.AndroidBridge?updateShell():'<div class="muted">Web version updates automatically.</div>'));
   setTimeout(()=>{try{AndroidBridge.requestUpdateDownloadStatus()}catch(_){}try{window.v77CheckUpdate&&window.v77CheckUpdate()}catch(_){}},120);
 };
 window.v77CheckUpdate=function(){
   const st=document.getElementById('v77UpdateState'),b=document.getElementById('v77CheckBtn');
   if(st)st.textContent='Checking for updates…';if(b)b.disabled=true;
   try{AndroidBridge.checkForUpdates()}catch(_){if(st)st.textContent='Unable to check for updates.';if(b)b.disabled=false}
 };
 window.v63CheckUpdate=window.v77CheckUpdate;

 window.v72UpdateCheckResult=function(latestCode,latestName,error){
   const st=document.getElementById('v77UpdateState'),check=document.getElementById('v77CheckBtn'),down=document.getElementById('v77DownloadBtn'),inst=document.getElementById('v77InstallBtn'),nv=document.getElementById('v77NewVersion');
   if(check)check.disabled=false;
   if(error){if(st)st.textContent='Update check failed. Please check internet connection.';return}
   const current=currentCode();window.v77UpdateInfo={current:currentVersion(),latest:String(latestName||''),latestCode:Number(latestCode||0)};
   if(nv)nv.textContent=latestName||'—';
   if(Number(latestCode)<=current){
     if(st)st.innerHTML='<b class="ok">App is up to date.</b>';
     if(down)down.style.display='none';if(inst)inst.style.display='none';
     return;
   }
   if(st)st.innerHTML='<b>Update available: '+E(currentVersion())+' → '+E(latestName||'New version')+'</b>';
   if(down){down.style.display='inline-block';down.disabled=false;down.textContent='DOWNLOAD UPDATE'}
   if(inst)inst.style.display='none';
   try{AndroidBridge.requestUpdateDownloadStatus()}catch(_){}
 };

 window.v77StartDownload=function(){
   const down=document.getElementById('v77DownloadBtn'),st=document.getElementById('v77UpdateState');
   if(down){down.disabled=true;down.textContent='STARTING…'}if(st)st.textContent='Preparing download…';
   try{AndroidBridge.startUpdateDownload()}catch(_){if(st)st.textContent='Unable to start download.';if(down){down.disabled=false;down.textContent='DOWNLOAD UPDATE'}}
 };
 window.v77InstallUpdate=function(){
   const st=document.getElementById('v77UpdateState'),inst=document.getElementById('v77InstallBtn');
   if(inst){inst.disabled=true;inst.textContent='OPENING ANDROID INSTALLER…'}
   if(st)st.innerHTML='<b>Starting native Android installer…</b>';
   try{
     if(!window.AndroidBridge||typeof AndroidBridge.installDownloadedUpdate!=='function') throw new Error('Native updater bridge unavailable');
     AndroidBridge.installDownloadedUpdate();
   }catch(error){
     if(st)st.textContent='Native updater bridge failed: '+String(error&&error.message||error||'unknown error');
     if(inst){inst.disabled=false;inst.textContent='RETRY INSTALL'}
   }
 };
 window.v77UpdateDownloadStatus=function(status,percent,downloaded,total,message){
   const wrap=document.getElementById('v77ProgressWrap'),bar=document.getElementById('v77ProgressBar'),pct=document.getElementById('v77ProgressPct'),txt=document.getElementById('v77ProgressText'),st=document.getElementById('v77UpdateState'),down=document.getElementById('v77DownloadBtn'),inst=document.getElementById('v77InstallBtn');
   const p=Math.max(0,Math.min(100,Number(percent)||0));
   if(['PENDING','DOWNLOADING','PAUSED','COMPLETE'].includes(status)){
     if(wrap)wrap.style.display='block';if(bar)bar.style.width=p+'%';if(pct)pct.textContent=p+'%';if(txt)txt.textContent=message||'Downloading update…';
   }
   if(status==='PENDING'||status==='DOWNLOADING'||status==='PAUSED'){
     if(st)st.textContent=message||'Downloading update…';
     if(down){down.style.display='inline-block';down.disabled=true;down.textContent=status==='PAUSED'?'DOWNLOAD PAUSED':'DOWNLOADING…'}
     if(inst)inst.style.display='none';
   }else if(status==='COMPLETE'){
     if(st)st.innerHTML='<b class="ok">Download complete. Ready to install.</b>';
     if(down)down.style.display='none';if(inst){inst.style.display='inline-block';inst.disabled=false;inst.textContent='INSTALL UPDATE'};
     if(bar)bar.style.width='100%';if(pct)pct.textContent='100%';
   }else if(['SYNCING','INSTALLING','PERMISSION_REQUIRED','SYNC_REQUIRED'].includes(status)){
     if(st)st.textContent=message||'Update kept ready. Retry installation after syncing.';
     if(down)down.style.display='none';
     if(inst){inst.style.display='inline-block';inst.disabled=status==='SYNCING'||status==='INSTALLING';inst.textContent=status==='SYNC_REQUIRED'?'RETRY SYNC & INSTALL':status==='PERMISSION_REQUIRED'?'RETRY INSTALL':status==='SYNCING'?'SYNCING BEFORE INSTALL…':'OPENING ANDROID INSTALLER…'}
   }else if(status==='INSTALL_DIAGNOSTIC'){
     if(st)st.innerHTML='<b style="color:#b91c1c">INSTALLER DIAGNOSTIC</b><div style="margin-top:8px;word-break:break-word">'+E(message||'Unknown installer error')+'</div>';
     if(inst){inst.style.display='inline-block';inst.disabled=false;inst.textContent='RETRY INSTALL'}
     if(down)down.style.display='none';
   }else if(status==='FAILED'){
     if(st)st.textContent=message||'Download failed. Please try again.';
     if(down){down.style.display='inline-block';down.disabled=false;down.textContent='RETRY DOWNLOAD'}
     if(inst)inst.style.display='none';
   }else if(status==='UP_TO_DATE'){
     if(st)st.innerHTML='<b class="ok">App is already up to date.</b>';
     if(down)down.style.display='none';if(inst)inst.style.display='none';if(wrap)wrap.style.display='none';
   }else if(status==='IDLE'){
     if(inst)inst.style.display='none';
   }
 };
 const css=document.createElement('style');css.id='v77UpdateCenterStyle';css.textContent=
   '.v77-update-card{margin-top:12px;padding:14px;border:1px solid #dce4ee;border-radius:14px;background:#fff}.v77-version-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}.v77-version-row>div{padding:12px;border:1px solid #e2e8f0;border-radius:11px;background:#f8fafc}.v77-version-row span{display:block;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase}.v77-version-row b{display:block;font-size:18px;color:#1e3a5f;margin-top:4px}.v77-update-state{margin:12px 0}.v77-progress-wrap{margin:12px 0}.v77-progress-track{height:12px;background:#e5e7eb;border-radius:999px;overflow:hidden}.v77-progress-bar{height:100%;background:#2563eb;border-radius:999px;transition:width .25s ease}.v77-progress-meta{display:flex;justify-content:space-between;gap:10px;margin-top:6px;font-size:11px;color:#475569}.v77-update-actions{display:grid;gap:8px}.v77-update-actions button{width:100%}@media(max-width:520px){.v77-version-row{grid-template-columns:1fr 1fr}}';
 document.head.appendChild(css);
 window.v77InAppUpdaterReady=true;
/* Distinct updater state colours: check=blue, available/download=orange, progress=purple, install=green, success=green, failure=red. */
(function(){
 const paint=(el,cls)=>{if(!el)return;el.classList.remove('v77-check-state','v77-download-state','v77-progress-state','v77-install-state','v77-error-state');if(cls)el.classList.add(cls)};
 const oldCheck=window.v77CheckUpdate;window.v77CheckUpdate=function(){paint(document.getElementById('v77CheckBtn'),'v77-check-state');return oldCheck&&oldCheck.apply(this,arguments)};
 const oldResult=window.v72UpdateCheckResult;window.v72UpdateCheckResult=function(code,name,error){const r=oldResult&&oldResult.apply(this,arguments),down=document.getElementById('v77DownloadBtn'),check=document.getElementById('v77CheckBtn');paint(check,error?'v77-error-state':'v77-check-state');if(down&&Number(code)>currentCode())paint(down,'v77-download-state');return r};
 const oldStatus=window.v77UpdateDownloadStatus;window.v77UpdateDownloadStatus=function(status){const r=oldStatus&&oldStatus.apply(this,arguments),down=document.getElementById('v77DownloadBtn'),inst=document.getElementById('v77InstallBtn'),bar=document.getElementById('v77ProgressBar');if(status==='PENDING'||status==='DOWNLOADING'||status==='PAUSED'){paint(down,'v77-progress-state');paint(bar,'v77-progress-state')}else if(status==='COMPLETE'||status==='INSTALLING'){paint(inst,'v77-install-state');paint(bar,'v77-install-state')}else if(status==='FAILED'||status==='INSTALL_DIAGNOSTIC'){paint(down,'v77-error-state');paint(inst,'v77-error-state');paint(bar,'v77-error-state')}return r};
 const s=document.createElement('style');s.id='v77UpdateStateColours';s.textContent='.v77-check-state{background:#2563eb!important;color:#fff!important;border-color:#1d4ed8!important}.v77-download-state{background:#f59e0b!important;color:#422006!important;border-color:#d97706!important}.v77-progress-state{background:#7c3aed!important;color:#fff!important;border-color:#6d28d9!important}.v77-install-state{background:#16a34a!important;color:#fff!important;border-color:#15803d!important}.v77-error-state{background:#dc2626!important;color:#fff!important;border-color:#b91c1c!important}#v77ProgressBar.v77-progress-state{background:#7c3aed!important}#v77ProgressBar.v77-install-state{background:#16a34a!important}#v77ProgressBar.v77-error-state{background:#dc2626!important}';document.head.appendChild(s);
})();

})();


/* V78 SUPERVISOR LEAVE STATUS + MANAGER PRINTABLE LEAVE REPORT */
(function(){'use strict';
 const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const person=id=>{try{return user(id)||{id,name:id,role:'',department:''}}catch(_){return{id,name:id,role:'',department:''}}};
 const leaveData=()=>window.zukaitV2.leave.dashboard(state);
 const todayRows=()=>leaveData().today;
 const monthRows=()=>leaveData().month;
 const label=p=>p==='AM'?'Morning Half Day — 8:00 AM to 1:00 PM':p==='PM'?'Afternoon Half Day — 3:00 PM to 7:00 PM':'Full Day — 8:00 AM to 1:00 PM + 3:00 PM to 7:00 PM';
 const unique=rows=>new Set(rows.map(l=>String(l.emp))).size;
 const sorted=rows=>rows.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||(+b.createdAt||0)-(+a.createdAt||0));

 function leaveTable(rows){
   const list=sorted(rows);
   return list.length?'<div class="v78-leave-table"><table><tr><th>Name</th><th>Role / Department</th><th>Date</th><th>Leave Type</th><th>Remark</th><th>Marked By</th></tr>'+
     list.map(l=>{const u=person(l.emp),by=person(l.by);return'<tr><td><b>'+E(u.name||l.emp)+'</b></td><td>'+E((u.role||'')+(u.department?' / '+u.department:''))+'</td><td>'+E(l.date||'—')+'</td><td>'+E(window.v755LeaveLabel(l))+'</td><td>'+E(l.remark||'—')+'</td><td>'+E(by.name||l.by||'—')+'</td></tr>'}).join('')+
     '</table></div>':'<div class="notice">No leave records.</div>';
 }

 function leavePrintHtml(mode,rows){
   const title=mode==='month'?'This Month Leave Report':'Today’s Leave Report';
   const period=mode==='month'?new Date().toLocaleDateString(undefined,{timeZone:'Asia/Muscat',month:'long',year:'numeric'}):new Date().toLocaleDateString(undefined,{timeZone:'Asia/Muscat',weekday:'long',day:'numeric',month:'long',year:'numeric'});
   const list=sorted(rows);
   const table=list.length?'<table><thead><tr><th>#</th><th>Name</th><th>Role / Department</th><th>Date</th><th>Leave Type</th><th>Remark</th><th>Marked By</th></tr></thead><tbody>'+
     list.map((l,i)=>{const u=person(l.emp),by=person(l.by);return'<tr><td>'+(i+1)+'</td><td>'+E(u.name||l.emp)+'</td><td>'+E((u.role||'')+(u.department?' / '+u.department:''))+'</td><td>'+E(l.date||'—')+'</td><td>'+E(window.v755LeaveLabel(l))+'</td><td>'+E(l.remark||'—')+'</td><td>'+E(by.name||l.by||'—')+'</td></tr>'}).join('')+
     '</tbody></table>':'<p>No leave records.</p>';
   return '<!doctype html><html><head><meta charset="utf-8"><title>'+E(title)+'</title><style>'+
     '@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#111;font-size:11px}h1{font-size:20px;margin:0 0 4px}h2{font-size:13px;margin:0 0 14px;color:#444}.summary{margin:8px 0 12px;font-weight:700}table{width:100%;border-collapse:collapse}th,td{border:1px solid #777;padding:6px;vertical-align:top}th{background:#eee;text-align:left}footer{margin-top:18px;font-size:9px;color:#666}</style></head><body>'+
     '<h1>ZUKAIT TIME TRACK</h1><h2>'+E(title)+' — '+E(period)+'</h2><div class="summary">Total leave records: '+list.length+' &nbsp; | &nbsp; People on leave: '+unique(list)+'</div>'+table+
     '<footer>Printed from Zukait Time Track</footer></body></html>';
 }

 window.v78PrintLeave=function(mode){
   if(!me||me.role!=='Manager')return;
   const rows=mode==='month'?monthRows():todayRows();
   const html=leavePrintHtml(mode,rows);
   if(typeof window.v110ReportActions==='function'){window.v110ReportActions(html,mode==='month'?'Zukait_Monthly_Leave_Report.pdf':'Zukait_Todays_Leave_Report.pdf');return}
   try{
     if(window.AndroidBridge&&typeof AndroidBridge.printHtml==='function'){AndroidBridge.printHtml(html);return}
   }catch(_){}
   const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();setTimeout(()=>w.print(),250)}
 };

 window.v755OpenLeaveList=function(mode){
   const data=leaveData();
   injectSupervisorLeaveRow(data);
   const rows=mode==='month'?data.month:data.today;
   const title=mode==='month'?'This Month Leave':'Today’s Leave';
   const print=me?.role==='Manager'?'<button class="blue v78-print-leave" onclick="v78PrintLeave(\''+E(mode)+'\')">🖨 PRINT LEAVE REPORT</button>':'';
   const body='<div class="section-title"><h2>'+E(title)+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="v78-leave-summary"><span><b>'+unique(rows)+'</b> people</span><span><b>'+rows.length+'</b> records</span></div>'+
     print+leaveTable(rows);
   if(me?.role==='Supervisor'&&typeof showSupervisorModal==='function')showSupervisorModal(title,body.replace(/^<div class="section-title">[\s\S]*?<\/div>/,''));
   else openModal(body);
 };

 function injectSupervisorLeaveRow(data=leaveData()){
   if(!me||me.role!=='Supervisor')return;
   const root=document.getElementById('supervisorView');if(!root)return;
   let row=root.querySelector('#v78SupervisorLeaveRow');
   if(!row){
     row=document.createElement('div');
     row.id='v78SupervisorLeaveRow';
     row.className='v78-supervisor-leave-row';
     const glance=[...root.querySelectorAll('.card')].find(x=>/Today at a Glance/i.test(x.querySelector('h3')?.textContent||''));
     if(glance)glance.insertAdjacentElement('afterend',row);
     else root.insertAdjacentElement('afterbegin',row);
   }
   const t=data.today,m=data.month;
   const html='<button class="v755-leave-card today" data-leave-count="'+unique(t)+'" onclick="v755OpenLeaveList(\'today\')"><span><i class="leave-rose-icon" aria-hidden="true">🗓</i> TODAY’S LEAVE</span><b>'+unique(t)+'</b><small>Tap to see who is on leave</small></button>'+
     '<button class="v755-leave-card month" onclick="v755OpenLeaveList(\'month\')"><span>THIS MONTH LEAVE</span><b>'+m.length+'</b><small>Leave records · tap for details</small></button>';
   if(row.innerHTML!==html)row.innerHTML=html;
 }

 // The stable Supervisor renderer owns placement; legacy render/pull hooks
 // can safely call this too. An unchanged row causes no DOM mutations.
 window.v78RefreshSupervisorLeave=injectSupervisorLeaveRow;
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')injectSupervisorLeaveRow()});
 window.addEventListener('focus',()=>injectSupervisorLeaveRow());
 // Refresh the date boundary even when no workshop record has changed.
 setInterval(()=>{if(me?.role==='Supervisor'&&document.visibilityState!=='hidden')injectSupervisorLeaveRow()},30000);
 const previousRender=window.render;
 window.render=function(){
   const r=typeof previousRender==='function'?previousRender.apply(this,arguments):undefined;
   setTimeout(injectSupervisorLeaveRow,0);
   return r;
 };
 const prevCloud=window.v42AfterCloudPull;
 window.v42AfterCloudPull=function(){
   const r=typeof prevCloud==='function'?prevCloud.apply(this,arguments):undefined;
   setTimeout(injectSupervisorLeaveRow,0);
   return r;
 };
 setTimeout(injectSupervisorLeaveRow,150);

 const css=document.createElement('style');css.id='v78LeaveStyle';css.textContent=
   '.v78-supervisor-leave-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}.v78-leave-summary{display:flex;gap:10px;margin:0 0 10px}.v78-leave-summary span{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px}.v78-print-leave{margin:0 0 10px}.v78-leave-table{overflow:auto}.v78-leave-table table{min-width:760px}@media(max-width:620px){.v78-supervisor-leave-row{grid-template-columns:1fr 1fr}}';
 css.textContent+="\n/* Today leave visual emphasis follows the existing unique employee count. */\n#supervisorView .v755-leave-card.today{--leave-bg:#ffe4e6;--leave-edge:#fda4af;--leave-ink:#881337;--leave-badge:#e11d48;--leave-shadow:rgba(225,29,72,.16);display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:7px!important;min-height:106px!important;padding:12px!important;border:1.5px solid var(--leave-edge)!important;border-radius:17px!important;background:linear-gradient(145deg,#fff,var(--leave-bg))!important;color:var(--leave-ink)!important;box-shadow:inset 0 2px 1px #fff,0 4px 0 var(--leave-edge),0 9px 15px var(--leave-shadow)!important}\n#supervisorView .v755-leave-card.today[data-leave-count=\"0\"]{--leave-bg:#edf0f4;--leave-edge:#cbd5e1;--leave-ink:#475569;--leave-badge:#64748b;--leave-shadow:rgba(71,85,105,.10)}\n#supervisorView .v755-leave-card.today>span{font-size:13px!important;line-height:1.25;font-weight:900;color:var(--leave-ink)!important}\n#supervisorView .v755-leave-card.today .leave-rose-icon{display:grid;place-items:center;width:33px;height:33px;margin-bottom:6px;font-style:normal;font-size:22px;border:1px solid var(--leave-edge);border-radius:50%;background:linear-gradient(145deg,#fff,var(--leave-bg));box-shadow:0 3px 6px var(--leave-shadow)}\n#supervisorView .v755-leave-card.today>b{display:grid;place-items:center;min-width:38px;height:38px;margin:0!important;padding:0 6px;border-radius:50%;border:1px solid var(--leave-badge);background:linear-gradient(145deg,var(--leave-edge),var(--leave-badge) 65%);color:#fff!important;font-size:23px!important;line-height:1;font-weight:900;box-shadow:inset 0 2px 2px #ffffffaa,0 3px 6px var(--leave-shadow)}\n#supervisorView .v755-leave-card.today>small{grid-column:1/-1;font-size:10px!important;line-height:1.25;color:var(--leave-ink)!important;opacity:.85}\n#supervisorView .v755-leave-card.today:focus-visible{outline:3px solid var(--leave-badge);outline-offset:4px}\n#supervisorView .v755-leave-card.today:active{transform:translateY(2px)}\n@media(max-width:359px){#supervisorView .v755-leave-card.today{padding:9px!important}#supervisorView .v755-leave-card.today>span{font-size:11px!important}}\n";
 document.head.appendChild(css);
 window.v78SupervisorLeavePrintReady=true;
})();


/* V79 WORK SESSION INTEGRITY AUTHORITY
   One employee = one current session.
   Status/time are assignmentId-authoritative.
   Stale overlapping open sessions are reconciled so they cannot keep dashboards "Working". */
(function(){'use strict';
 const HOLD='ID001';
 const sessions=()=>Array.isArray(state.sessions)?state.sessions:(state.sessions=[]);
 const assigns=()=>Array.isArray(state.assign)?state.assign:(state.assign=[]);
 const byStart=(a,b)=>(+a.start||0)-(+b.start||0);
 const byAssigned=(a,b)=>(+a.assignedAt||0)-(+b.assignedAt||0);

 function assignmentForSessionV79(s){
   if(!s)return null;
   if(s.assignmentId){
     const direct=assigns().find(a=>a&&String(a.id)===String(s.assignmentId));
     if(direct)return direct;
   }
   const candidates=assigns().filter(a=>a&&a.emp===s.emp&&a.job===s.job&&!a.cancelled).slice().sort(byAssigned);
   if(!candidates.length)return null;
   let chosen=candidates[0];
   for(const a of candidates){
     if((+a.assignedAt||0)<= (+s.start||0))chosen=a; else break;
   }
   return chosen;
 }
 window.v79AssignmentForSession=assignmentForSessionV79;

 function assignmentSessionsV79(a){
   if(!a)return[];
   const direct=sessions().filter(s=>s&&s.assignmentId&&String(s.assignmentId)===String(a.id));
   const legacy=sessions().filter(s=>s&&!s.assignmentId&&s.emp===a.emp&&s.job===a.job&&assignmentForSessionV79(s)?.id===a.id);
   const map=new Map();
   [...direct,...legacy].forEach(s=>{if(s&&s.id)map.set(String(s.id),s)});
   return [...map.values()].sort(byStart);
 }
 window.v79AssignmentSessions=assignmentSessionsV79;

 function latestSessionForEmployee(emp){
   const rows=sessions().filter(s=>s&&String(s.emp)===String(emp)).slice().sort((a,b)=>{
     const d=(+a.start||0)-(+b.start||0);
     if(d)return d;
     // Deterministic tie-breaker: an open session wins over a closed historical
     // session with the same start timestamp.
     const ao=a.end==null?1:0,bo=b.end==null?1:0;
     if(ao!==bo)return ao-bo;
     return String(a.id||'').localeCompare(String(b.id||''));
   });
   // A Manager/server correction can intentionally reopen a session whose original
   // start is earlier than a later closed history row. Prefer that authoritative
   // open record without mutating any session during display/status reads.
   const open=rows.filter(s=>s&&s.end==null).slice().sort((a,b)=>{
     const d=(+a.correctedAt||+a.syncRefreshAt||+a.start||0)-(+b.correctedAt||+b.syncRefreshAt||+b.start||0);
     return d||String(a.id||'').localeCompare(String(b.id||''));
   });
   return open.length?open[open.length-1]:(rows.length?rows[rows.length-1]:null);
 }
 function latestSessionForAssignment(a){
   const rows=assignmentSessionsV79(a);
   return rows.length?rows[rows.length-1]:null;
 }

 function reconcileEmployeeSessions(emp){
   const rows=sessions().filter(s=>s&&s.emp===emp).slice().sort(byStart);
   if(rows.length<2)return false;
   let changed=false;
   for(let i=0;i<rows.length-1;i++){
     const s=rows[i],next=rows[i+1];
     if(!s.end){
       const boundary=Math.max(+s.start||0,+next.start||0);
       s.end=boundary;
       s.reconciledStaleOpen=true;
       s.reconciledAt=Date.now();
       s.reconciledReason='Newer session exists';
       // Do not mark finished; this is a technical closure only.
       if(!s.finished)s.paused=true;
       changed=true;
     }else if((+s.end||0)>(+next.start||0)){
       // One employee cannot work two jobs at the same time. Clamp older overlap.
       s.end=Math.max(+s.start||0,+next.start||0);
       s.reconciledOverlap=true;
       s.reconciledAt=Date.now();
       s.reconciledReason='Overlap clamped to next session start';
       if(!s.finished)s.paused=true;
       changed=true;
     }
   }
   return changed;
 }
 function reconcileAllSessionsV79(){
   const emps=[...new Set(sessions().map(s=>s?.emp).filter(Boolean))];
   let changed=false;
   emps.forEach(emp=>{if(reconcileEmployeeSessions(emp))changed=true});
   if(changed){try{save()}catch(_){}}
   return changed;
 }
 window.v79ReconcileWorkSessions=reconcileAllSessionsV79;

 window.activeSession=function(emp){
   const latest=latestSessionForEmployee(emp);
   return latest&&!latest.end?latest:null;
 };

 window.empStatus=function(a){
   if(!a)return'New';
   if(a.completed)return'Finished';
   const latest=latestSessionForAssignment(a);
   if(!latest)return'New';
   // Only the exact latest employee session can make this assignment Working.
   const employeeLatest=latestSessionForEmployee(a.emp);
   if(employeeLatest&&employeeLatest.id===latest.id&&!latest.end)return'Started';
   if(latest.paused)return'Paused';
   if(latest.finished)return a.completed?'Finished':'Paused';
   return latest.end?'Paused':'New';
 };

 window.totalForAssignment=function(a){
   if(!a)return 0;
   return assignmentSessionsV79(a).reduce((n,s)=>{
     const end=s.end||Date.now();
     try{return n+(typeof window.sessionNormalMinutes==='function'?window.sessionNormalMinutes(s,end):Math.max(0,(end-(+s.start||end))/60000))}
     catch(_){return n+Math.max(0,(end-(+s.start||end))/60000)}
   },0);
 };

 window.v79OvertimeForAssignment=function(a,from=0,to=Number.MAX_SAFE_INTEGER){
   if(!a)return 0;
   return assignmentSessionsV79(a).reduce((n,s)=>{
     const st=Math.max(+s.start||0,from),en=Math.min(+(s.end||Date.now()),to);
     if(en<=st)return n;
     try{return n+(typeof window.sessionOvertimeMinutes==='function'?window.sessionOvertimeMinutes({start:st,end:en},en):0)}
     catch(_){return n}
   },0);
 };

 // Overtime must not count stale historical open sessions as "now".
 window.v79CurrentOvertimeRows=function(){
   const rows=[];
   for(const u of users.filter(x=>x&&x.role==='Employee')){
     const s=activeSession(u.id);
     if(!s||s.job===HOLD)continue;
     let m=0;try{m=window.sessionOvertimeMinutes(s,Date.now())||0}catch(_){}
     if(m>0)rows.push({s,m});
   }
   return rows;
 };
 window.v74OT=function(){
   const rows=window.v79CurrentOvertimeRows();
   const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const F=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){return Math.round(+m||0)+'m'}};
   const P=id=>{try{return user(id)||{name:id}}catch(_){return{name:id}}};
   showSupervisorModal('⏱ Overtime Now',rows.length?'<table><tr><th>Employee</th><th>JC</th><th>Overtime</th></tr>'+rows.map(x=>'<tr><td>'+E(P(x.s.emp).name)+'</td><td>'+E(x.s.job)+'</td><td><b>'+F(x.m)+'</b></td></tr>').join('')+'</table>':'<div class="notice">No employee is in overtime now.</div>');
 };

 // Active Workers must use authoritative current sessions only.
 function currentWorkerRowsV79(){
   return users.filter(u=>u&&u.role==='Employee').map(u=>{
     const s=activeSession(u.id);if(!s)return null;
     const a=assignmentForSessionV79(s);
     let j={};try{j=job(s.job)||{}}catch(_){}
     return{s,a,u,j};
   }).filter(Boolean);
 }
 window.v79CurrentWorkerRows=currentWorkerRowsV79;
 window.v756UniqueActiveWorkerRows=currentWorkerRowsV79;

 window.openActiveWorkers=function(){
   const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const F=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){return Math.round(+m||0)+'m'}};
   const rows=currentWorkerRowsV79(),deptName={Denter:'Denting',Painter:'Painting',Mechanic:'Mechanical'},depts=['Denter','Painter','Mechanic'];
   const groups=depts.map(dept=>{
     const list=rows.filter(x=>x.u.department===dept);
     return '<section class="v69-dept v69-'+dept.toLowerCase()+'"><div class="v69-dept-head"><b>'+deptName[dept]+'</b><span>'+list.length+'</span></div>'+
       (list.length?list.map(x=>{
         const hold=x.s.job===HOLD,allocated=+x.a?.suggested||0,ac=x.a?totalForAssignment(x.a):0;
         return '<details class="v69-worker '+(hold?'v756-id001-worker':'v756-normal-worker')+'"><summary>'+E(x.u.name)+' <small class="'+(hold?'v756-id001-badge':'')+'">'+(hold?'ID001 · WAITING':E(x.s.job))+'</small></summary><div>'+
           (hold?'<div class="v756-id001-title">ID001 — AVAILABLE / WAITING</div><b>Current ID001 Time:</b> '+F(ac)+'<br><b>Status:</b> <span class="v756-id001-status">ACTIVE ID001</span>':
           '<b>Job Card:</b> '+E(x.s.job)+'<br><b>Vehicle:</b> '+E(formatVehicleName(x.j.vehicle)||'—')+' · '+E(x.j.reg||'—')+'<br><b>Allocated:</b> '+F(allocated)+'<br><b>Actual:</b> '+F(ac)+'<br><b>Status:</b> WORKING<br><button class="blue" onclick="zukaitOpenRunningDetails(\''+E(x.s.job)+'\')">VIEW JOB</button>')+
           '</div></details>';
       }).join(''):'<div class="v69-empty">No active workers</div>')+'</section>';
   }).join('');
   showSupervisorModal('👷 Active Workers','<div class="v756-active-legend"><span class="v756-normal-dot"></span>Normal Job Card <span class="v756-id001-dot"></span>ID001 / Waiting</div><div class="v69-dept-grid">'+groups+'</div>');
 };

 // Patch Supervisor overview counts after all previous wrappers.
 const prevOverview79=window.supervisorOverview;
 window.supervisorOverview=function(rows){
   let html=typeof prevOverview79==='function'?prevOverview79.apply(this,arguments):'';
   if(!html||me?.role!=='Supervisor')return html;
   const open=(rows||state.assign||[]).filter(a=>a&&!a.cancelled&&!a.completed&&a.job!==HOLD);
   const active=currentWorkerRowsV79().filter(x=>x.s.job!==HOLD).length;
   const paused=open.filter(a=>empStatus(a)==='Paused').length;
   const ot=window.v79CurrentOvertimeRows().length;
   html=html.replace(/(<b>Active Workers<\/b><div class="stat">)\d+(<\/div>)/,'$1'+active+'$2');
   html=html.replace(/(<b>Paused Jobs<\/b><div class="stat">)\d+(<\/div>)/,'$1'+paused+'$2');
   html=html.replace(/(<b>Overtime Now<\/b><div class="stat">)\d+(<\/div>)/,'$1'+ot+'$2');
   return html;
 };

 // Prevent duplicate open assignment rows for the same employee + same JC unless it is explicit Repeat Work.
 function reconcileDuplicateOpenAssignments(){
   const groups=new Map();
   for(const a of assigns().filter(a=>a&&!a.cancelled&&!a.completed&&a.job!==HOLD&&!a.rework)){
     const k=String(a.emp)+'||'+String(a.job);
     if(!groups.has(k))groups.set(k,[]);
     groups.get(k).push(a);
   }
   let changed=false;
   for(const rows of groups.values()){
     if(rows.length<2)continue;
     rows.sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0));
     const keep=rows[0];
     for(const a of rows.slice(1)){
       // Only auto-close true duplicates that have no own session history.
       const own=assignmentSessionsV79(a);
       if(own.length===0){
         a.cancelled=true;a.cancelledAt=Date.now();a.cancelReason='Automatic duplicate-open cleanup';a.duplicateOf=keep.id;
         changed=true;
       }
     }
   }
   if(changed){try{save()}catch(_){}}
   return changed;
 }
 window.v79ReconcileDuplicateAssignments=reconcileDuplicateOpenAssignments;

 // Strong Start / Pause / Finish authority for normal jobs and ID001.
 const previousStart79=window.start;
 window.start=function(no){
   if(!me||me.role!=='Employee')return;
   // Starting work must never rewrite/close session history. The server remains
   // authoritative for multi-device conflicts; client Start only checks current state.
   reconcileDuplicateOpenAssignments();
   if(activeSession(me.id))return typeof window.v74Msg==='function'?window.v74Msg('You already have an active job. Pause, finish or stop it before starting another job.','One Job at a Time'):alert('You already have an active job.');
   const candidates=assigns().filter(a=>a&&a.emp===me.id&&a.job===no&&!a.cancelled&&!a.completed).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0));
   if(no===HOLD)return typeof previousStart79==='function'?previousStart79.apply(this,arguments):undefined;
   const a=candidates[0];
   if(!a)return typeof window.v74Msg==='function'?window.v74Msg('This Job Card is not available for work.','Start Work'):alert('This job is not available for work.');
   state.sessions.push({id:uid(),assignmentId:a.id,job:a.job,emp:me.id,start:now(),end:null,paused:false,finished:false,rework:a.rework===true,v79Integrity:true});
   if(typeof setLastAction==='function')setLastAction('Started '+a.job+(a.rework?' repeat work':''));
   save();render();
 };

 window.v74Pause=function(){
   if(!me||me.role!=='Employee')return closeModal();
   const s=activeSession(me.id);if(!s)return closeModal();
   if(s.job===HOLD){closeModal();return typeof window.v74Msg==='function'?window.v74Msg('ID001 cannot be paused. Use STOP.','Ideal Time'):undefined}
   const r=(document.getElementById('v74pr')?.value||'').trim(),t=now();
   s.end=t;s.paused=true;s.finished=false;s.pauseReason=r;s.v79Integrity=true;
   const a=assignmentForSessionV79(s);if(a)a.pauseReason=r;
   if(typeof setLastAction==='function')setLastAction('Paused '+s.job);
   save();closeModal();render();
 };

 window.v74Finish=function(){
   if(!me||me.role!=='Employee')return closeModal();
   const s=activeSession(me.id),a=assignmentForSessionV79(s);if(!s||!a)return closeModal();
   const t=now();s.end=t;s.finished=true;s.paused=false;s.v79Integrity=true;a.completed=true;a.completedAt=t;
   if(s.job!==HOLD){
     let j=null;try{j=job(s.job)}catch(_){}
     if(j){
       const aa=assigns().filter(x=>x&&!x.cancelled&&x.job===s.job);
       const done=aa.length>0&&aa.every(x=>x.completed);
       j.status=done?'Completed':'Open';if(done)j.completedAt=Math.max(...aa.map(x=>+x.completedAt||0),t);else delete j.completedAt;
     }
   }
   if(typeof setLastAction==='function')setLastAction((s.job===HOLD?'Stopped ':'Finished ')+s.job);
   save();closeModal();render();
 };

 // Normal render/cloud refresh must be read-only for work sessions.
 // Automatic reconciliation here used to close a legitimate running session,
 // which then froze Running Time and made Pause/Finish report no active work.
 // Keep duplicate-assignment cleanup, but session repair is explicit maintenance only.
 const priorCloud79=window.v42AfterCloudPull;
 window.v42AfterCloudPull=function(){
   const r=typeof priorCloud79==='function'?priorCloud79.apply(this,arguments):undefined;
   reconcileDuplicateOpenAssignments();return r;
 };
 const priorRender79=window.render;
 window.render=function(){
   reconcileDuplicateOpenAssignments();
   return typeof priorRender79==='function'?priorRender79.apply(this,arguments):undefined;
 };
 setTimeout(()=>{reconcileDuplicateOpenAssignments()},100);


 // Normal assignment guard: never create/reopen a duplicate same JC + employee silently.
 const priorAssignCore79=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes){
   if(no===HOLD)return typeof priorAssignCore79==='function'?priorAssignCore79.apply(this,arguments):undefined;
   const m=Number(minutes);
   if(!Number.isFinite(m)||m<1)return typeof window.v74Msg==='function'?window.v74Msg('Enter a valid allocated time.','Assign Job Card'):alert('Enter a valid allocated time.');
   reconcileDuplicateOpenAssignments();
   const same=assigns().filter(a=>a&&a.job===no&&a.emp===emp&&!a.cancelled&&!a.rework).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0));
   const open=same.filter(a=>!a.completed);
   if(open.length){
     const a=open[0],old=+a.suggested||0;
     a.suggested=m;a.assignedBy=me?.id||a.assignedBy;a.updatedAt=Date.now();
     state.suggestedEdits=state.suggestedEdits||[];
     state.suggestedEdits.push({id:uid(),assignmentId:a.id,job:no,emp,old,newValue:m,by:me?.id||'',at:Date.now(),source:'Supervisor update existing open assignment'});
     if(typeof setLastAction==='function')setLastAction('Updated assignment '+no+' for '+(user(emp)?.name||emp));
     save();render();return a;
   }
   const completed=same.find(a=>a.completed);
   if(completed){
     const msg='This employee already completed this Job Card. Use Reopen Same Assignment for mistaken finish, or Repeat Work when it is repeat work.';
     return typeof window.v74Msg==='function'?window.v74Msg(msg,'Existing Completed Work'):alert(msg);
   }
   const a={id:uid(),job:no,emp,suggested:m,completed:false,cancelled:false,rework:false,assignedBy:me?.id||'SYSTEM',assignedAt:Date.now(),v79Integrity:true};
   assigns().push(a);
   if(typeof setLastAction==='function')setLastAction('Assigned '+no+' to '+(user(emp)?.name||emp));
   save();render();return a;
 };

 // Employee summaries are read-only; calculations must never close/pause work sessions.
 const oldOTEmployee79=window.overtimeForEmployee;
 window.overtimeForEmployee=function(emp,from,to){
   return sessions().filter(x=>x&&x.emp===emp&&x.start<to&&(x.end||Date.now())>from).reduce((n,x)=>{
     const st=Math.max(+x.start||0,from),en=Math.min(+(x.end||Date.now()),to);
     if(en<=st)return n;
     try{return n+(typeof window.sessionOvertimeMinutes==='function'?window.sessionOvertimeMinutes({start:st,end:en},en):0)}
     catch(_){return n}
   },0);
 };
 const oldMonthlyNormal79=window.monthlyNormalActualMinutes;
 window.monthlyNormalActualMinutes=function(emp,from,to){
   return sessions().filter(x=>x&&x.emp===emp&&x.job!==HOLD&&x.start<to&&(x.end||Date.now())>from).reduce((n,x)=>{
     const st=Math.max(+x.start||0,from),en=Math.min(+(x.end||Date.now()),to);
     if(en<=st)return n;
     try{return n+(typeof window.sessionNormalMinutes==='function'?window.sessionNormalMinutes({start:st,end:en},en):(en-st)/60000)}
     catch(_){return n+(en-st)/60000}
   },0);
 };
 window.v79WorkSessionIntegrityReady=true;
})();

/* V104 Employee compact status / gauge readability adjustment. */
(()=>{const s=document.createElement('style');s.textContent='.v75s-live{width:auto!important;max-width:62%!important;padding:8px 10px!important;gap:7px!important}.v75s-live .v75s-gear{width:34px!important;height:34px!important;font-size:18px!important}.v75s-live h2{font-size:14px!important;line-height:1.05!important}.v75s-live p{font-size:9px!important;margin-top:3px!important}.v75s-badge{padding:3px 6px!important;font-size:7px!important;max-width:74px!important}.v80-rpm-gauge .v80-gauge-title{font-size:13px!important}.v80-rpm-gauge b{font-size:29px!important}.v80-rpm-gauge small{font-size:12px!important}.v93-rpm-redline,.v93-rpm-needle,.v93-rpm-hub{display:none!important}';document.head.appendChild(s)})();

/* V104 Employee This Month: use compact capsule tiles for every monthly KPI. */
(()=>{const s=document.createElement('style');s.textContent='.v75s .month-summary .v81-month-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;padding:5px 0!important}.v75s .month-summary .v81-month-orb{aspect-ratio:auto!important;max-width:none!important;width:100%!important;min-height:54px!important;border-radius:999px!important;padding:8px 10px!important;box-sizing:border-box!important}.v75s .month-summary .v81-month-orb:after,.v75s .month-summary .v81-month-orb:before{display:none!important}.v75s .month-summary .v81-month-orb b{font-size:17px!important;line-height:1!important;margin:0!important}.v75s .month-summary .v81-month-orb span{font-size:8px!important;line-height:1.1!important;margin-top:5px!important;max-width:none!important;white-space:normal!important}.v75s .month-summary .v104-month-progress{margin:7px 0 9px!important}.v75s .month-summary .v104-progress{min-height:48px!important;display:flex!important;flex-direction:column!important;justify-content:center!important}@media(max-width:380px){.v75s .month-summary .v81-month-grid{gap:6px!important}.v75s .month-summary .v81-month-orb{min-height:50px!important;padding:7px 6px!important}.v75s .month-summary .v81-month-orb b{font-size:15px!important}.v75s .month-summary .v81-month-orb span{font-size:7px!important}}';document.head.appendChild(s)})();

/* V104 Employee monthly target/achieved/incentive capsules. */
(()=>{const s=document.createElement('style');s.textContent='.v104-month-progress{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:8px 0 12px}.v104-progress{min-width:0;border-radius:999px;padding:8px 6px;text-align:center;border:1px solid rgba(255,255,255,.58);box-shadow:inset 0 1px 0 rgba(255,255,255,.82),0 4px 10px rgba(15,23,42,.12)}.v104-progress span{display:block;font-size:8px;font-weight:1000;letter-spacing:.06em;white-space:nowrap}.v104-progress b{display:block;font-size:15px;line-height:1.1;margin-top:2px;white-space:nowrap}.v104-progress.target{background:#e8f2ff;color:#174ea6}.v104-progress.achieved{background:#e7f8ea;color:#166534}.v104-progress.excess{background:#fff3e0;color:#9a3412}.v104-progress.incentive{background:#f0e8ff;color:#6b21a8}@media(max-width:380px){.v104-month-progress{gap:5px}.v104-progress{padding:7px 4px}.v104-progress b{font-size:13px}.v104-progress span{font-size:7px}}';document.head.appendChild(s)})();


/* V121 MANAGER LOGIC AUTHORITY — keep Manager summaries aligned with final workshop rules. */
(function(){'use strict';
 const H='ID001',RATE=2.5;
 const monthBounds=()=>{const d=new Date();return{from:+new Date(d.getFullYear(),d.getMonth(),1),to:+new Date(d.getFullYear(),d.getMonth()+1,1)}};
 const normalActual=(emp,from,to)=>{try{return typeof window.monthlyNormalActualMinutes==='function'?Math.max(0,window.monthlyNormalActualMinutes(emp,from,to)||0):0}catch(_){return 0}};
 const suggested=(emp,from,to)=>{try{return typeof window.monthlySuggestedMinutes==='function'?Math.max(0,window.monthlySuggestedMinutes(emp,from,to)||0):0}catch(_){return 0}};
 window.v121ManagerMonthEmployee=function(emp){const {from,to}=monthBounds(),sg=suggested(emp,from,to),ac=normalActual(emp,from,to);return{suggested:sg,actual:ac,efficiency:ac?sg/ac*100:null,labourCost:ac*RATE/60}};
 window.v121ManagerMonthSummary=function(){const {from,to}=monthBounds(),emps=(users||[]).filter(u=>u&&u.role==='Employee');let sg=0,ac=0;for(const u of emps){sg+=suggested(u.id,from,to);ac+=normalActual(u.id,from,to)}return{suggested:sg,actual:ac,efficiency:ac?sg/ac*100:null,labourCost:ac*RATE/60}};
 // Manager must use the same final V107 incentive authority as Employee/Supervisor.
 const oldIncentive=window.openIncentiveList;window.openManagerIncentiveList=function(){if(!me||me.role!=='Manager')return;const rows=(users||[]).filter(u=>u&&u.role==='Employee').map(u=>({u,x:typeof window.incentiveFor==='function'?window.incentiveFor(u.id):{target:0,achieved:0,excess:0,repeat:0,incentive:0}})).sort((a,b)=>String(a.u.name||'').localeCompare(String(b.u.name||'')));const e=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])),fm=v=>typeof window.fmt==='function'?window.fmt(Math.max(0,+v||0)):String(Math.max(0,+v||0));const body='<div class="section-title"><h2>⭐ Monthly Incentive</h2><button class="secondary" onclick="closeModal()">Close</button></div><p class="muted">ID001 duty-time is included in Achieved but excluded from productive efficiency and JC labour cost; overtime is excluded. Repeat actual time is deducted from the Mistake Employee.</p><div style="overflow:auto"><table><tr><th>Employee</th><th>Target</th><th>Achieved</th><th>Excess</th><th>Repeat Penalty</th><th>Incentive</th></tr>'+rows.map(r=>'<tr><td><b>'+e(r.u.name||r.u.id)+'</b></td><td>'+fm(r.x.target)+'</td><td>'+fm(r.x.achieved??r.x.eligible)+'</td><td>'+fm(r.x.excess)+'</td><td>'+fm(r.x.repeat)+'</td><td><b>'+fm(r.x.incentive)+'</b></td></tr>').join('')+'</table></div>';return typeof openModal==='function'?openModal(body):undefined};
 window.openIncentiveList=function(){if(me?.role==='Manager')return window.openManagerIncentiveList();return typeof oldIncentive==='function'?oldIncentive.apply(this,arguments):undefined};
 window.v121ManagerLogicAuthority=true;
})();


/* V144 MANAGER PRODUCTION / REPORT INCENTIVE BRIDGE — final incentive authority only. */
(function(){'use strict';
 function openManagerIncentive(){
   if(!window.me||window.me.role!=='Manager')return;
   const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
   const fm=v=>typeof window.fmt==='function'?window.fmt(Math.max(0,+v||0)):String(Math.max(0,+v||0));
   const rows=(window.users||users||[]).filter(u=>u&&u.role==='Employee').map(u=>{
     const x=typeof window.incentiveFor==='function'?window.incentiveFor(u.id):null;
     return {u,x:x||{target:0,achieved:0,eligible:0,excess:0,repeat:0,incentive:0}};
   }).sort((a,b)=>String(a.u.name||'').localeCompare(String(b.u.name||'')));
   const body='<div class="section-title"><h2>⭐ Monthly Incentive</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
    '<p class="muted">Uses the same final monthly calculation as Employee and Supervisor. ID001 duty-time is included in Achieved but excluded from productive efficiency and JC labour cost; overtime is excluded.</p>'+
    '<div style="overflow:auto"><table><tr><th>Employee</th><th>Target</th><th>Achieved</th><th>Excess</th><th>Repeat Penalty</th><th>Incentive</th></tr>'+
    rows.map(r=>'<tr><td><b>'+esc(r.u.name||r.u.id)+'</b><br><span class="small">'+esc(r.u.department||'')+'</span></td><td>'+fm(r.x.target)+'</td><td>'+fm(r.x.achieved??r.x.eligible)+'</td><td>'+fm(r.x.excess)+'</td><td>'+fm(r.x.repeat)+'</td><td><b>'+fm(r.x.incentive)+'</b></td></tr>').join('')+
    '</table></div>';
   return typeof window.openModal==='function'?window.openModal(body):undefined;
 }
 window.openManagerIncentiveList=openManagerIncentive;
 const prior=window.openIncentiveList;
 window.openIncentiveList=function(){
   if(window.me?.role==='Manager')return openManagerIncentive();
   return typeof prior==='function'?prior.apply(this,arguments):undefined;
 };
 window.v144ManagerIncentiveBridge=true;
})();


/* V124 ADDITIONAL TIME FINAL AUTHORITY — single safe mutation path. */
(function(){'use strict';
 const findAssignment=(jobNo,emp)=>(state.assign||[]).filter(a=>a&&!a.cancelled&&!a.completed&&a.job===jobNo&&String(a.emp)===String(emp)).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0))[0]||null;
 function add(a,mins,source,request){
  mins=Number(mins);if(!a||a.cancelled||a.completed)return{ok:false,reason:'inactive'};if(!Number.isFinite(mins)||mins<1)return{ok:false,reason:'invalid'};
  if(request&&request.status!=='New')return{ok:false,reason:'handled'};
  const old=Math.max(0,+a.suggested||0),at=Date.now();a.suggested=old+mins;
  state.additionalActions=state.additionalActions||[];state.suggestedEdits=state.suggestedEdits||[];
  state.additionalActions.push({id:uid(),type:'Additional Time',assignmentId:a.id,job:a.job,emp:a.emp,minutes:mins,oldSuggested:old,newSuggested:a.suggested,by:me?.id||'SYSTEM',at,source});
  state.suggestedEdits.push({assignmentId:a.id,job:a.job,emp:a.emp,old,newValue:a.suggested,by:me?.id||'SYSTEM',at,source});
  if(request){request.status='Approved';request.respondedAt=at;request.responseBy=me?.id||'SYSTEM';request.approvedMinutes=mins;request.appliedAssignmentId=a.id;request.additionalActionApplied=true;request.response='Approved +'+mins+' minutes by supervisor'}
  if(typeof setLastAction==='function')setLastAction('Added '+mins+' min to '+a.job+' for '+((typeof user==='function'&&user(a.emp)?.name)||a.emp));
  save();render();return{ok:true,assignment:a};
 }
 window.v124AddAdditionalTime=add;
 const oldManual=window.manualAdditionalTime;window.manualAdditionalTime=function(){return typeof window.openAdditionalTimeWindow==='function'?window.openAdditionalTimeWindow():typeof oldManual==='function'?oldManual.apply(this,arguments):undefined};
 const oldAdd=window.addTimeToAssignment;window.addTimeToAssignment=function(id){const a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled&&!x.completed);if(!a)return alert('Assignment is no longer active.');const raw=prompt('Additional time approved by supervisor (H.MM or H:MM)','0.30');if(raw===null)return;const mins=typeof parseWorkMinutes==='function'?parseWorkMinutes(raw):NaN;if(!Number.isFinite(mins)||mins<1)return alert('Invalid time. '+(typeof timeInputHint==='function'?timeInputHint():''));const out=add(a,mins,'Supervisor Additional Time');if(out.ok&&typeof window.openAdditionalTimeWindow==='function')window.openAdditionalTimeWindow()};
 window.approveRequest=function(id){const r=(state.requests||[]).find(x=>x&&x.id===id);if(!r)return;if(r.status!=='New')return alert('This request has already been '+String(r.status||'handled').toLowerCase()+'. Additional time was not added again.');if(r.type!=='more_time')return alert('This request is not an additional-time request.');const a=findAssignment(r.job,r.emp);if(!a)return alert('Active assignment no longer exists.');const raw=prompt('Supervisor approved additional time for '+r.job+' / '+((typeof user==='function'&&user(r.emp)?.name)||r.emp)+'\\nRequested: '+fmt(Number(r.minutes)||0)+'\\nEnter approved time (H.MM or H:MM)',((Number(r.minutes)||30)/60).toFixed(2));if(raw===null)return;const mins=typeof parseWorkMinutes==='function'?parseWorkMinutes(raw):NaN;if(!Number.isFinite(mins)||mins<1)return alert('Enter valid approved time. '+(typeof timeInputHint==='function'?timeInputHint():''));const out=add(a,mins,'Employee Request Approved',r);if(!out.ok)return alert(out.reason==='handled'?'This request was already handled.':'Additional time could not be applied.');if(typeof window.openSupervisorRequestsWindow==='function')window.openSupervisorRequestsWindow()};
 window.v124AdditionalTimeAuthority=true;
})();

/* V125 REPEAT CYCLE AUTHORITY — every repeat issue is its own work cycle. */
(function(){'use strict';
 const H='ID001',live=no=>(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===no&&a.job!==H);
 const originals=no=>live(no).filter(a=>!a.rework);
 const repeats=no=>live(no).filter(a=>a.rework).sort((a,b)=>(+a.assignedAt||0)-(+b.assignedAt||0));
 const cycleKey=a=>String(a?.repeatCycleId||a?.id||'');
 function backfill(no){const rr=repeats(no);let changed=false;for(const a of rr){if(!a.repeatCycleId){a.repeatCycleId='legacy-repeat-'+a.id;a.repeatCycleNo=rr.indexOf(a)+1;changed=true}}return changed}
 function current(no){backfill(no);const rr=repeats(no),extra=live(no).filter(a=>a.additionalWork===true).sort((a,b)=>(+a.assignedAt||0)-(+b.assignedAt||0));const latestExtra=extra[extra.length-1],latestRepeat=rr[rr.length-1];if(latestExtra&&(!latestRepeat||Number(latestExtra.assignedAt||0)>=Number(latestRepeat.assignedAt||0)))return [latestExtra];if(!rr.length)return originals(no);const key=cycleKey(latestRepeat);return rr.filter(a=>cycleKey(a)===key)}
 function complete(no){const rows=current(no);return rows.length>0&&rows.every(a=>a.completed)}
 window.v125CurrentCycle=current;window.v125CycleComplete=complete;
 const previousAssign=window.assignRepeatWorkV56;window.assignRepeatWorkV56=function(no){
  const emp=document.getElementById('repeatEmployee')?.value,mistake=document.getElementById('repeatMistakeEmployee')?.value,mins=typeof parseWorkMinutes==='function'?parseWorkMinutes(document.getElementById('repeatAllocatedTime')?.value||''):NaN,reason=(document.getElementById('repeatReason')?.value||'').trim();
  if(!emp||!user(emp)||user(emp).role!=='Employee')return alert('Select Repeat Employee.');if(!mistake||!user(mistake)||user(mistake).role!=='Employee')return alert('Select Mistake Employee.');if(!Number.isFinite(mins)||mins<1)return alert('Enter valid Allocated Repeat Time. '+(typeof timeInputHint==='function'?timeInputHint():''));if(!reason)return alert('Repeat Reason is required.');
  const orig=originals(no);if(!orig.length||orig.some(a=>!a.completed))return alert('Repeat Work can only be issued after the original work is FINISHED.');const existing=repeats(no);if(existing.some(a=>!a.completed))return alert('An unfinished Repeat Work assignment already exists on this Job Card.');
  const cycleNo=(existing.reduce((m,a)=>Math.max(m,+a.repeatCycleNo||0),0)||existing.length)+1,cycleId='repeat-'+no+'-'+Date.now()+'-'+uid();
  const a={id:uid(),job:no,emp,suggested:mins,completed:false,cancelled:false,rework:true,repeatCycleId:cycleId,repeatCycleNo:cycleNo,repeatReason:reason,mistakeEmp:mistake,assignedBy:me.id,assignedAt:Date.now(),repeatSameEmployee:String(emp)===String(mistake),v125Cycle:true};
  state.assign.push(a);state.reworkLogs=state.reworkLogs||[];state.reworkLogs.push({id:uid(),assignmentId:a.id,repeatCycleId:cycleId,repeatCycleNo:cycleNo,job:no,emp,mistakeEmp:mistake,suggested:mins,reason,by:me.id,at:a.assignedAt});
  const j=typeof job==='function'?job(no):null;if(j){j.status='Open';delete j.completedAt;j.delivered=false;delete j.deliveredAt}
  if(typeof setLastAction==='function')setLastAction('Assigned repeat cycle '+cycleNo+' for '+no+' to '+(user(emp)?.name||emp));save();if(typeof closeSupervisorModal==='function')closeSupervisorModal();render();alert('Repeat Work cycle '+cycleNo+' assigned to '+(user(emp)?.name||emp)+' with '+fmt(mins)+' Allocated Time.');return a;
 };
 window.v125RepeatCycleAuthority=true;
})();

/* V120 FINISHED / READY DELIVERY CYCLE AUTHORITY */
(function(){'use strict';
 const H='ID001',esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const asg=no=>(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===no&&a.job!==H);
 const jobs=()=>state.jobs||[];
 function cycle(no){if(typeof window.v125CurrentCycle==='function')return window.v125CurrentCycle(no);const all=asg(no),repeats=all.filter(a=>a.rework===true),normal=all.filter(a=>a.rework!==true);return repeats.length?repeats:normal}
 function complete(no){const rows=cycle(no);return rows.length>0&&rows.every(a=>a.completed)}
 function completedAt(no){const rows=cycle(no);return complete(no)?Math.max(...rows.map(a=>+a.completedAt||0)):0}
 function finishedJobs(todayOnly){let day=0;if(todayOnly){const d=new Date();d.setHours(0,0,0,0);day=d.getTime()}return jobs().filter(j=>j&&j.no!==H&&!j.archived&&complete(j.no)&&(!todayOnly||completedAt(j.no)>=day)).sort((a,b)=>completedAt(b.no)-completedAt(a.no))}
 function readyJobs(){return finishedJobs(false).filter(j=>!j.delivered)}
 function table(rows,mode){
  if(!rows.length)return '<div class="notice">No matching Job Cards.</div>';
  return '<div class="v74-scroll"><table><tr><th>JC</th><th>Vehicle / Reg.</th><th>Employees</th><th>Completed</th><th></th></tr>'+rows.map(j=>{
   const r=cycle(j.no),names=[...new Set(r.map(a=>{try{return user(a.emp)?.name||a.emp}catch(_){return a.emp}}))];
   const openFn='zukaitOpenCompletedDetails';
   return '<tr><td><b>'+esc(j.no)+'</b></td><td>'+esc(formatVehicleName(j.vehicle)||'—')+'<br>'+esc(j.reg||'—')+'</td><td>'+names.map(esc).join(', ')+'</td><td>'+esc(completedAt(j.no)?new Date(completedAt(j.no)).toLocaleString():'—')+'</td><td><button class="blue" data-job="'+esc(j.no)+'" onclick="'+openFn+'(this.dataset.job)">VIEW</button></td></tr>'
  }).join('')+'</table></div>'
}
 window.v120JobCycleAssignments=cycle;window.v120JobCycleComplete=complete;window.v120FinishedJobs=finishedJobs;window.v120ReadyJobs=readyJobs;
 window.openSupervisorFinishedWindow=function(){const f=window.zukaitJobTypeFilter,resolve=j=>j,render=r=>table(r,'supervisor');showSupervisorModal('✅ Finished Job Cards Today',f.renderList('finishedSupervisorTypes',finishedJobs(true),resolve,render));f.bindList('finishedSupervisorTypes',()=>finishedJobs(true),resolve,render)};
 window.v74ManagerCompletedJobs=function(){const f=window.zukaitJobTypeFilter,resolve=j=>j,render=r=>table(r,'manager');openModal('<div class="section-title"><h2>✓ Completed Job Cards</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+f.renderList('finishedManagerTypes',finishedJobs(false),resolve,render));f.bindList('finishedManagerTypes',()=>finishedJobs(false),resolve,render)};
 window.v74Ready=function(mode){const rows=readyJobs(),body=rows.length?table(rows,mode):'<div class="notice">No Job Cards are Ready for Delivery.</div>';mode==='manager'?openModal('<div class="section-title"><h2>🚗✓ Ready for Delivery</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body):showSupervisorModal('🚗✓ Ready for Delivery',body)};
 const oldOverview=window.supervisorOverview;window.supervisorOverview=function(rows){let html=typeof oldOverview==='function'?oldOverview.apply(this,arguments):'';if(!html)return html;const fin=finishedJobs(true).length,ready=readyJobs().length;html=html.replace(/(<b>Finished Jobs<\/b><div class="stat">)\d+(<\/div>)/,'$1'+fin+'$2');html=html.replace(/(<b>Ready for Delivery<\/b><div class="stat">)\d+(<\/div>)/,'$1'+ready+'$2');return html};
 window.v120SyncJobLifecycle=function(no){const j=jobs().find(x=>x&&x.no===no);if(!j||no===H)return false;const done=complete(no),at=completedAt(no);j.status=done?'Completed':'Open';if(done)j.completedAt=at||Date.now();else delete j.completedAt;return done};
 const previousFinish=window.v74Finish;window.v74Finish=function(){const s=typeof activeSession==='function'&&me?activeSession(me.id):null,no=s?.job;const out=typeof previousFinish==='function'?previousFinish.apply(this,arguments):undefined;if(no&&no!==H){window.v120SyncJobLifecycle(no);try{save()}catch(_){}}return out};
 const previousReopen=window.v71ReopenSameAssignment;window.v71ReopenSameAssignment=function(id){const a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled),no=a?.job;const out=typeof previousReopen==='function'?previousReopen.apply(this,arguments):undefined;if(no&&no!==H)setTimeout(()=>{window.v120SyncJobLifecycle(no);try{save()}catch(_){}},0);return out};
 window.v120FinishedReadyAuthority=true;
})();

/* V122 MANAGER FINAL DOM / COUNTER AUTHORITY — one logical source for Manager cards. */
(function(){'use strict';
 const H='ID001';
 function apply(){
  if(!me||me.role!=='Manager')return;
  const root=document.getElementById('managerView');if(!root)return;
  const month=typeof window.v121ManagerMonthSummary==='function'?window.v121ManagerMonthSummary():null;
  if(month){
   const cards=[...root.querySelectorAll('.manager-kpi')];
   const find=t=>cards.find(x=>(x.textContent||'').toUpperCase().includes(t));
   const actual=find('MONTH ACTUAL'),eff=find('MONTH EFFICIENCY');
   if(actual){const n=actual.querySelector('.num'),s=actual.querySelector('.small:last-child');if(n)n.textContent=fmt(month.actual||0);if(s)s.textContent='Suggested '+fmt(month.suggested||0)}
   if(eff){const n=eff.querySelector('.num');if(n)n.textContent=month.efficiency==null?'—':month.efficiency.toFixed(1)+'%'}
  }
  // Completed and Ready counters are JOB CARD counts, never assignment counts.
  const today=typeof window.v120FinishedJobs==='function'?window.v120FinishedJobs(true).length:0;
  const ready=typeof window.v120ReadyJobs==='function'?window.v120ReadyJobs().length:0;
  root.querySelectorAll('button,.manager-kpi,.v67-control,.v67-feature').forEach(el=>{
   const txt=(el.textContent||'').toUpperCase();
   if(txt.includes('TODAY COMPLETED')||txt.includes('COMPLETED TODAY')){const n=el.querySelector('.num,.stat,b');if(n)n.textContent=String(today)}
   if(txt.includes('READY FOR DELIVERY')){const n=el.querySelector('.num,.stat,b');if(n)n.textContent=String(ready)}
  });
  // Remove accidental duplicate identity and incentive controls without changing approved layout.
  const ids=[...root.querySelectorAll('.v91-role-identity')];ids.slice(1).forEach(x=>x.remove());
  const inc=[...root.querySelectorAll('button')].filter(b=>(b.textContent||'').toUpperCase().includes('INCENTIVE'));
  inc.slice(1).forEach(x=>x.remove());
 }
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 window.v122ApplyManagerFinal=apply;window.v122ManagerFinalAuthority=true;
})();

/* V276 MANAGER WORKSHOP CONTROL CENTER — readability/color polish only; preserve source order and actions. */
(function(){if(document.getElementById('v276ManagerControlPolish'))return;const s=document.createElement('style');s.id='v276ManagerControlPolish';s.textContent=`
#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{gap:13px 11px!important}
#managerView .v67-control-grid>.v67-control,#managerView .v66-control-grid>.v67-control,#managerView .v65-control-grid>.v67-control{position:relative!important;min-height:106px!important;padding:14px 13px!important;border-radius:19px!important;text-align:left!important;color:#17324b!important;border-width:1.5px!important;box-shadow:inset 0 2px 1px #fff,0 5px 0 #00000012,0 10px 18px #17324b16!important;overflow:hidden!important}
#managerView .v67-control-grid>.v67-control>span,#managerView .v66-control-grid>.v67-control>span,#managerView .v65-control-grid>.v67-control>span{display:flex!important;align-items:center!important;gap:7px!important;font-size:14px!important;line-height:1.18!important;font-weight:900!important;letter-spacing:0!important;color:inherit!important}
#managerView .v67-control-grid>.v67-control>b,#managerView .v66-control-grid>.v67-control>b,#managerView .v65-control-grid>.v67-control>b{display:block!important;margin-top:7px!important;font-size:27px!important;line-height:1!important;font-weight:1000!important;color:inherit!important}
#managerView .v67-control-grid>.v67-control>small,#managerView .v66-control-grid>.v67-control>small,#managerView .v65-control-grid>.v67-control>small{display:block!important;margin-top:6px!important;font-size:11px!important;line-height:1.3!important;font-weight:750!important;color:inherit!important;opacity:.76!important;white-space:normal!important}
#managerView .v67-control-grid>.v67-control>em,#managerView .v66-control-grid>.v67-control>em,#managerView .v65-control-grid>.v67-control>em{position:absolute!important;right:11px!important;bottom:8px!important;font-size:24px!important;font-style:normal!important;color:inherit!important;opacity:.52!important}
#managerView .v67-control.sky{background:linear-gradient(145deg,#f8fcff,#dcefff)!important;border-color:#9dcaed!important;color:#174d79!important}
#managerView .v67-control.slate{background:linear-gradient(145deg,#fbfcfe,#e7edf4)!important;border-color:#b9c8d8!important;color:#334b62!important}
#managerView .v67-control.teal{background:linear-gradient(145deg,#f5fffb,#d9f5e8)!important;border-color:#91d5b4!important;color:#17603f!important}
#managerView .v67-control.violet{background:linear-gradient(145deg,#fbf8ff,#eadfff)!important;border-color:#c3a9ee!important;color:#5a358d!important}
#managerView .v67-control.gray{background:linear-gradient(145deg,#f7fbff,#e1f1f7)!important;border-color:#a9d3df!important;color:#28566a!important}
#managerView .v67-control.rose,#managerView .v65-consumables,#managerView .v66-consumables,#managerView .v67-consumables{background:linear-gradient(145deg,#fffafd,#ffe2ee)!important;border-color:#efa5c1!important;color:#84244d!important}
#managerView [data-v154-spare],#managerView .v67-spare-parts{background:linear-gradient(145deg,#fffdf7,#ffedc7)!important;border-color:#e9bd61!important;color:#704600!important;--tool-bg:#ffedc7!important;--tool-edge:#e9bd61!important;--tool-ink:#704600!important;--tool-accent:#c77b00!important;--tool-shadow:rgba(199,123,0,.16)!important}
#managerView [data-v154-spare] .v154-spare-logo{background:#fff8e7!important;border:1px solid #e9bd61!important;color:#704600!important}
#managerView .v247-ideal-control{background:linear-gradient(145deg,#fbf8ff,#e8e1ff)!important;border-color:#b8a8ec!important;color:#4d3d83!important}
#managerView .v201-arrived-manager{background:linear-gradient(145deg,#f5fff8,#dff6e7)!important;border-color:#9dd5af!important;color:#23613a!important}
#managerView .estimate-dashboard-card{--tool-bg:#d9f5f1!important;--tool-edge:#78cfc6!important;--tool-ink:#175a55!important;--tool-accent:#16877d!important;--tool-shadow:rgba(22,135,125,.15)!important}
#managerView .v67-control-grid>.v67-control:active,#managerView .v66-control-grid>.v67-control:active,#managerView .v65-control-grid>.v67-control:active{transform:translateY(2px)!important;box-shadow:inset 0 2px 1px #fff,0 3px 0 #00000012,0 6px 12px #17324b12!important}
@media(max-width:420px){#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{gap:11px 9px!important}#managerView .v67-control-grid>.v67-control,#managerView .v66-control-grid>.v67-control,#managerView .v65-control-grid>.v67-control{min-height:101px!important;padding:12px 10px!important}#managerView .v67-control-grid>.v67-control>span,#managerView .v66-control-grid>.v67-control>span,#managerView .v65-control-grid>.v67-control>span{font-size:13px!important}#managerView .v67-control-grid>.v67-control>b,#managerView .v66-control-grid>.v67-control>b,#managerView .v65-control-grid>.v67-control>b{font-size:25px!important}#managerView .v67-control-grid>.v67-control>small,#managerView .v66-control-grid>.v67-control>small,#managerView .v65-control-grid>.v67-control>small{font-size:10px!important}}
`;document.head.appendChild(s)})();

/* V277 MANAGER CONTROL CARD COPY — compact labels only; no workflow/order changes. */
(function(){
 function compact(){
  if(!window.me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;
  const grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');if(!grid)return;
  const txt=b=>(b?.textContent||'').replace(/\s+/g,' ').trim();
  [...grid.children].forEach(b=>{
   const t=txt(b),small=b.querySelector('small');
   if(/Ready\s*to\s*Deliver/i.test(t)&&small)small.textContent='Ready after QC';
   else if(/Invoice\s*Entry/i.test(t)&&small)small.textContent='Pending invoices';
   else if(/Parts\s*Arrived/i.test(t)&&small)small.textContent='Waiting confirmation';
   else if(/Consumables/i.test(t)&&small)small.textContent='Materials';
   else if(/Delivered\s*Vehicles/i.test(t)&&small)small.textContent='Delivery history';
   else if(/^QC\b|Quality\s*Check/i.test(t)){if(small)small.textContent='Painting · Final';}
   else if(/Estimate/i.test(t)&&small)small.textContent='Estimates';
   else if(/Spare\s*Parts/i.test(t)&&small){
    const m=(small.textContent||'').match(/Attention\s*\d+|Waiting\s*\d+/gi);
    small.textContent=m?.length?m.slice(0,2).join(' · '):'Parts & purchasing';
   }
  });
  const ideal=grid.querySelector('.v247-ideal-control');
  if(ideal){const d=ideal.querySelector('.small,.muted');if(d)d.textContent='Idle workers';}
 }
 window.v277CompactManagerControl=compact;
 [0,80,250,700,1500].forEach(ms=>setTimeout(compact,ms));
 document.addEventListener('click',()=>setTimeout(compact,80),true);
 if(!document.getElementById('v277CompactManagerControlStyle')){const s=document.createElement('style');s.id='v277CompactManagerControlStyle';s.textContent='#managerView .v67-control-grid>.v67-control,#managerView .v66-control-grid>.v67-control,#managerView .v65-control-grid>.v67-control{min-width:0!important}#managerView .v67-control-grid>.v67-control>span,#managerView .v66-control-grid>.v67-control>span,#managerView .v65-control-grid>.v67-control>span{min-width:0!important;overflow-wrap:normal!important;word-break:normal!important}#managerView .v67-control-grid>.v67-control>small,#managerView .v66-control-grid>.v67-control>small,#managerView .v65-control-grid>.v67-control>small{max-width:100%!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important}#managerView .estimate-dashboard-card{overflow:hidden!important}#managerView .estimate-dashboard-card h3,#managerView .estimate-dashboard-card b,#managerView .estimate-dashboard-card .estimate-card-copy{font-size:clamp(13px,3.5vw,17px)!important;white-space:normal!important;overflow-wrap:normal!important;word-break:normal!important}#managerView .v247-ideal-control .section-title{gap:5px!important;align-items:center!important}#managerView .v247-ideal-control .section-title h3{font-size:14px!important;margin:0!important}#managerView .v247-ideal-control .small{font-size:11px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}';document.head.appendChild(s)}
})();

/* V123 MANAGER WORKSHOP PERFORMANCE — compact drill-down, no duplicate controls. */
(function(){'use strict';
 const H='ID001',RATE=2.5,e=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 let range='month';
 const omanMonth=()=>new Date(Date.now()+4*3600000).toISOString().slice(0,7);
 const validMonth=v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''));
 const monthName=v=>{const [y,m]=v.split('-').map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})};
 const bounds=()=>{const d=new Date();if(range==='today'){const a=new Date(d);a.setHours(0,0,0,0);return{from:+a,to:+new Date(+a+86400000)}}return{from:+new Date(d.getFullYear(),d.getMonth(),1),to:+new Date(d.getFullYear(),d.getMonth()+1,1)}};
 const assignments=()=>(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job!==H);
 const actual=(a,from,to)=>{try{return typeof window.v107AssignmentNormal==='function'?Math.max(0,window.v107AssignmentNormal(a,from,to)||0):0}catch(_){return 0}}; const totalNormal=a=>actual(a,0,Date.now());
 // Finished-assignment performance: period follows finish date; work uses the full assignment.
 function performanceBounds(month){if(validMonth(month)){const [y,m]=month.split('-').map(Number);return {from:Date.UTC(y,m-1,1)-4*3600000,to:Date.UTC(y,m,1)-4*3600000}}const d=new Date(Date.now()+4*3600000),y=d.getUTCFullYear(),m=d.getUTCMonth(),day=d.getUTCDate();return range==='today'?{from:Date.UTC(y,m,day)-4*3600000,to:Date.UTC(y,m,day+1)-4*3600000}:{from:Date.UTC(y,m,1)-4*3600000,to:Date.UTC(y,m+1,1)-4*3600000}}
 function finishedPerformance(month){
  const {from,to}=performanceBounds(month),source=window.zukaitWorkshopPerformance?.completedRows?.(from,to)||assignments().filter(a=>a.completed&&!a.rework&&Number(a.completedAt)>=from&&Number(a.completedAt)<to).map(a=>({a,sg:Math.max(0,Number(a.suggested)||0),ac:actual(a,0,Number(a.completedAt))})),rows=source.map(({a,sg,ac})=>({a,sg,ac,eff:ac?sg/ac*100:null,cost:ac*RATE/60})).sort((x,y)=>Number(y.a.completedAt)-Number(x.a.completedAt)||String(x.a.id).localeCompare(String(y.a.id)));
  const sg=rows.reduce((n,r)=>n+r.sg,0),ac=rows.reduce((n,r)=>n+r.ac,0);return {from,to,rows,sg,ac,eff:ac?sg/ac*100:null,cost:ac*RATE/60,jcCount:new Set(rows.map(r=>String(r.a.job))).size};
 }
 function data(){const {from,to}=bounds(),rows=assignments(),open=rows.filter(a=>!a.completed),jobs=new Set(open.map(a=>a.job)),over=new Set(open.filter(a=>(+a.suggested||0)>0&&totalNormal(a)>+a.suggested).map(a=>a.job)),repeat=new Set(rows.filter(a=>a.rework&&(a.assignedAt||a.completedAt||0)>=from&&(a.assignedAt||a.completedAt||0)<to).map(a=>a.job)),x=finishedPerformance();return{jobs:window.zukaitManagerWip?.count?.()??jobs.size,ready:typeof window.v120ReadyJobs==='function'?window.v120ReadyJobs().length:0,over:over.size,repeat:repeat.size,sg:x.sg,ac:x.ac,eff:x.eff,cost:x.cost}}
 function performanceDetail(x,month,employeeId){
 const esc=e, perc=n=>n==null?'—':n.toFixed(1)+'%', stamp=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Muscat',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const selected=validMonth(month)?month:omanMonth();
 const filter='<div class="v234-month-filter"><label>Report month (Oman)<input id="v123EfficiencyMonth" type="month" value="'+esc(selected)+'" onchange="v123ManagerPerformanceMonth(this.value)"></label></div>';
 const grouped=new Map();
 for(const r of x.rows){const id=String(r.a.emp??'');if(!grouped.has(id))grouped.set(id,{id,name:(typeof user==='function'?user(id)?.name:null)||id,rows:[],sg:0,ac:0,cost:0});const g=grouped.get(id);g.rows.push(r);g.sg+=r.sg;g.ac+=r.ac;g.cost+=r.cost}
 const staff=[...grouped.values()].sort((a,b)=>(b.ac?b.sg/b.ac:-1)-(a.ac?a.sg/a.ac:-1)||String(a.name).localeCompare(String(b.name)));
 let rows,heads,title,footer;
 if(employeeId!=null){
  const g=grouped.get(String(employeeId));title=(g?.name||'Employee')+' · Finished vehicle details';
  rows=(g?.rows||[]).map((r,i)=>'<tr><td>'+(i+1)+'</td><td><button class="secondary" data-job="'+esc(r.a.job)+'" onclick="zukaitOpenCompletedDetails(this.dataset.job)">'+esc(r.a.job)+'</button></td><td>'+esc(vehicleForJob(r.a.job))+'</td><td>'+esc(stamp(r.a.completedAt))+'</td><td>'+esc(fmt(r.sg))+'</td><td>'+esc(fmt(r.ac))+'</td><td>'+perc(r.eff)+'</td><td>'+r.cost.toFixed(3)+' OMR</td></tr>').join('');
  heads='<th>No.</th><th>Job Card</th><th>Vehicle</th><th>Finished</th><th>Allocated</th><th>Actual</th><th>Efficiency</th><th>Labour Cost</th>';
  footer=g?'<b>'+g.rows.length+' finished assignments</b><p>Allocated: '+esc(fmt(g.sg))+' · Actual: '+esc(fmt(g.ac))+' · Efficiency: '+perc(g.ac?g.sg/g.ac*100:null)+' · Labour Cost: '+g.cost.toFixed(3)+' OMR</p>':'';
 }else{
  title='Staff efficiency ranking';
  rows=staff.map((g,i)=>'<tr><td>'+(i+1)+'</td><td><button class="secondary" data-emp="'+esc(g.id)+'" data-month="'+esc(selected)+'" onclick="v123ManagerPerformanceStaff(this.dataset.emp,this.dataset.month)">'+esc(g.name)+'</button></td><td>'+g.rows.length+'</td><td>'+esc(fmt(g.sg))+'</td><td>'+esc(fmt(g.ac))+'</td><td><strong>'+perc(g.ac?g.sg/g.ac*100:null)+'</strong></td><td>'+g.cost.toFixed(3)+' OMR</td></tr>').join('');
  heads='<th>No.</th><th>Staff Name</th><th>Finished Jobs</th><th>Allocated</th><th>Actual</th><th>Efficiency</th><th>Labour Cost</th>';
  footer='<b>'+staff.length+' staff · '+x.jcCount+' job cards · '+x.rows.length+' finished assignments</b><p>Allocated: '+esc(fmt(x.sg))+' · Actual: '+esc(fmt(x.ac))+' · Efficiency: '+perc(x.eff)+' · Labour Cost: '+x.cost.toFixed(3)+' OMR</p>';
 }
 const back=employeeId==null?'':'<button type="button" class="secondary" onclick="v123ManagerPerformanceStaffBack()">← Staff ranking</button>';
 return '<section class="v234-performance-detail">'+filter+back+'<div class="notice"><b>'+esc(monthName(selected))+' · '+esc(title)+'</b><p>Finish dates: '+esc(stamp(x.from))+' to '+esc(stamp(x.to-1))+' · Oman time</p><p>Completed assignments only. ID001, overtime and repeat work excluded. Efficiency = total allocated ÷ total actual × 100.</p></div><div class="v234-performance-scroll">'+(rows?'<table><thead><tr>'+heads+'</tr></thead><tbody>'+rows+'</tbody></table>':'<p>No finished assignments in this period.</p>')+'</div><div class="v234-performance-total">'+footer+'</div></section>';
 }
 window.v123ManagerPerformanceStaff=function(id,month){if(me?.role!=='Manager'||!validMonth(month))return;window.v123CurrentEfficiencyMonth=month;openModal('<div class="section-title"><h2>Workshop Efficiency</h2><button class="secondary v234-report-close" onclick="closeModal()">Close</button></div>'+performanceDetail(finishedPerformance(month),month,String(id)))};
 window.v123ManagerPerformanceStaffBack=function(){if(me?.role==='Manager')open('eff',window.v123CurrentEfficiencyMonth||omanMonth())};
 function vehicleForJob(jc){try{const j=typeof job==='function'?job(jc):null;return [j?.make||j?.vehicle||'',j?.model||'',j?.year||''].filter(Boolean).join(' ')||'—'}catch(_){return '—'}}

 // Expense periods use workshop dates in Oman, independent of the viewing device.
 const expenseDay=t=>{const d=new Date(t);if(!Number.isFinite(+d))return '';const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Muscat',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-')};
 const shiftDay=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 function expensePeriod(mode,anchor=expenseDay(Date.now()),end=anchor){
  if(mode==='all')return {from:'',to:''};
  if(mode==='month'){const m=anchor.slice(0,7);if(!/^\d{4}-\d{2}$/.test(m))return null;const [y,n]=m.split('-').map(Number);return {from:m+'-01',to:shiftDay(new Date(Date.UTC(y,n,1)).toISOString().slice(0,10),-1)}}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor)||!Number.isFinite(Date.parse(anchor+'T00:00:00Z')))return null;
  if(mode==='week'){const day=new Date(anchor+'T00:00:00Z').getUTCDay(),from=shiftDay(anchor,-((day+1)%7));return {from,to:shiftDay(from,6)}}
  if(mode==='custom'){if(!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<anchor)return null;return {from:anchor,to:end}}
  return {from:anchor,to:anchor};
 }
 function dashboardPurchasePeriod(){return expensePeriod(range)}

 function partsPurchaseRows(filter=dashboardPurchasePeriod()){const report=window.zukaitV2?.sparePartsMain?.reportRows;let rows=[];try{rows=typeof report==='function'?report():[]}catch(_){}if(Array.isArray(rows)&&rows.length){const map=new Map();for(const x of rows){if(!x)continue;const amount=Number(x.amount),day=expenseDay(x.purchaseRecordedAt||x.activityAt||x.createdAt||'');if(!Number.isFinite(amount)||amount<0)continue;if(filter&&((filter.from&&(!day||day<filter.from))||(filter.to&&(!day||day>filter.to))))continue;const jc=String(x.jobCard||'').trim();if(filter?.jc&&jc.toLowerCase()!==filter.jc.toLowerCase())continue;const cur=map.get(jc)||{jc,vehicle:x.vehicle||vehicleForJob(jc),total:0,lists:[]};cur.total+=amount;if(x.listNo&&!cur.lists.includes(x.listNo))cur.lists.push(x.listNo);map.set(jc,cur)}return [...map.values()].filter(x=>x.total>0).sort((a,b)=>b.total-a.total)}let lists=[];try{lists=JSON.parse(localStorage.getItem('zukait_v2_spare_parts_lists_v1')||'[]')}catch(_){}if(!Array.isArray(lists))return [];const map=new Map();for(const l of lists){if(!l)continue;let total=0,confirmed=0;for(const x of l.items||[]){if(!x||String(x.status||'').toUpperCase()==='RETURNED')continue;const p=Number(x.purchaseAmount),q=Number(x.qty)||1,day=expenseDay(x.purchaseRecordedAt||x.createdAt||l.createdAt||'');if(x.purchaseAmount!=null&&x.purchaseAmount!==''&&Number.isFinite(p)&&p>=0){if(filter&&((filter.from&&(!day||day<filter.from))||(filter.to&&(!day||day>filter.to))))continue;total+=p*q;confirmed++}}if(!confirmed)continue;const jc=String(l.jobCard||'').trim();if(filter?.jc&&jc.toLowerCase()!==filter.jc.toLowerCase())continue;const cur=map.get(jc)||{jc,vehicle:[l.vehicle,l.model,l.year].filter(Boolean).join(' ')||vehicleForJob(jc),total:0,lists:[]};cur.total+=total;cur.lists.push(l.listNo);map.set(jc,cur)}return [...map.values()].sort((a,b)=>b.total-a.total)}
 function purchaseRows(filter=dashboardPurchasePeriod()){
  const map=new Map(partsPurchaseRows(filter).map(x=>[String(x.jc).toUpperCase(),{...x,sublet:0}]));
  for(const x of state?.sublets||[]){
   if(!x||!Number.isSafeInteger(x.amountMills)||x.amountMills<=0)continue;
   if(filter&&((filter.from&&x.date<filter.from)||(filter.to&&x.date>filter.to)))continue;
   const jc=String(x.jobCard||'').trim(),key=jc.toUpperCase();
   if(filter?.jc&&key!==filter.jc.toUpperCase())continue;
   const row=map.get(key)||{jc,vehicle:vehicleForJob(jc),total:0,sublet:0,lists:[]};
   row.total+=x.amountMills/1000;row.sublet+=x.amountMills/1000;map.set(key,row);
  }
  return [...map.values()].sort((a,b)=>b.total-a.total);
 }
 function consumableRows(){const rows=[],c=state?.consumables;if(!c||!Array.isArray(c.actuals))return rows;const map=new Map();for(const x of c.actuals){if(!x||x.voided||!x.locked)continue;const jc=String(x.jobCard||'').trim(),cur=map.get(jc)||{jc,vehicle:vehicleForJob(jc),total:0};cur.total+=Number(x.totalCost)||0;map.set(jc,cur)}return [...map.values()].sort((a,b)=>b.total-a.total)}
 function periodIncludes(t){const {from,to}=bounds(),n=Number(t);return !Number.isFinite(n)||(n>=from&&n<to)}
 window.v284MonthlyPurchaseTotal=()=>purchaseRows(expensePeriod('month')).reduce((sum,row)=>sum+row.total,0);
 window.v284OpenMonthlyPurchases=()=>openPurchaseList('month');
 // Parts live in the event projection, separately from workshop-state sublets.
 // Warm it on a visible Manager render; never poll or fetch on every repaint.
 let purchaseLoad=null,purchaseActor='',purchaseCheckedAt=0,purchaseSource='';
 function ensurePurchaseParts(){
  const loader=window.zukaitV2?.sparePartsMain?.loadAuthoritativeManagerReport;
  if(typeof loader!=='function'||typeof navigator==='undefined'||!navigator.onLine||document.hidden)return;
  const actor=String(me?.id||'')+'|'+String(window.zukaitAuth?.getToken?.()||''),now=Date.now();
  if(purchaseLoad)return;
  if(actor===purchaseActor&&purchaseCheckedAt&&(purchaseSource==='server'||now-purchaseCheckedAt<60000))return;
  purchaseActor=actor;purchaseCheckedAt=now;
  purchaseLoad=Promise.resolve().then(()=>loader()).then(result=>{purchaseSource=result?.source==='server'?'server':'cached';}).catch(()=>{purchaseSource='cached';}).finally(()=>{
   purchaseLoad=null;
   if(me?.role==='Manager'&&actor===String(me?.id||'')+'|'+String(window.zukaitAuth?.getToken?.()||''))apply();
  });
 }
 function totalPurchase(){return purchaseRows().reduce((s,x)=>s+x.total,0)}
 function totalConsumables(){const {from,to}=bounds(),c=state?.consumables;return (c?.actuals||[]).filter(x=>x&&!x.voided&&x.locked&&Number(x.actualAt||x.createdAt||0)>=from&&Number(x.actualAt||x.createdAt||0)<to).reduce((s,x)=>s+(Number(x.totalCost)||0),0)}

 function renderPurchaseExpense(){
  if(!me||me.role!=='Manager')return;
  const body=document.getElementById('v123PurchaseBody');if(!body)return;
  const mode=document.getElementById('v123PurchasePeriod').value,anchor=mode==='month'?document.getElementById('v123PurchaseMonth').value:document.getElementById('v123PurchaseDate').value;
  const filter=expensePeriod(mode,anchor,document.getElementById('v123PurchaseTo').value);
  if(!filter){body.innerHTML='<div class="notice">Choose valid dates. The end date must be on or after the start date.</div>';return}
  filter.jc=String(document.getElementById('v123PurchaseJC').value||'').trim();
  const rows=purchaseRows(filter),total=rows.reduce((s,x)=>s+x.total,0);
  body.innerHTML='<p class="small">'+e(filter.from?filter.from+' to '+filter.to:'All dates')+' · Oman time'+(filter.jc?' · JC '+e(filter.jc):'')+'</p>'+
   (rows.length?'<div class="v123-cost-list"><div class="v123-cost-head"><b>No.</b><b>Job Card</b><b>Vehicle</b><b>Purchase</b></div>'+rows.map((x,i)=>'<button type="button" class="v123-cost-row" data-list="'+e(x.lists[0])+'" data-jc="'+e(x.jc)+'" onclick="if(this.dataset.list)zukaitV2.sparePartsMain.openList(this.dataset.list);else zukaitSublet.open(this.dataset.jc)"><span>'+(i+1)+'</span><b>'+e(x.jc)+'</b><span>'+e(x.vehicle)+'</span><strong>'+x.total.toFixed(3)+'</strong></button>').join('')+'</div>':'<div class="notice">No purchase costs yet for these filters.</div>')+
   '<div class="v123-cost-total"><span>Total Parts</span><b>'+rows.reduce((n,x)=>n+(x.total-(x.sublet||0)),0).toFixed(3)+' OMR</b></div><div class="v123-cost-total"><span>Total Sublet</span><b>'+rows.reduce((n,x)=>n+(x.sublet||0),0).toFixed(3)+' OMR</b></div><div class="v123-cost-total"><span>Total Purchase Cost · Parts + Sublet</span><b>'+total.toFixed(3)+' OMR</b><small>'+rows.length+' job cards</small></div>';
 }
 window.v123PurchaseExpensePreset=function(){
  const mode=document.getElementById('v123PurchasePeriod')?.value;if(!mode)return;
  document.getElementById('v123PurchaseMonthLabel').hidden=mode!=='month';
  document.getElementById('v123PurchaseDateLabel').hidden=!['week','date','custom'].includes(mode);
  document.getElementById('v123PurchaseToLabel').hidden=mode!=='custom';
  renderPurchaseExpense();
 };
 window.v123ApplyPurchaseExpenseFilters=renderPurchaseExpense;
 async function openPurchaseList(period=range){
  if(!me||me.role!=='Manager')return;
  try{await window.zukaitV2?.sparePartsMain?.hydrateAuthoritativeLists?.()}catch(_){}
  if(!me||me.role!=='Manager')return;
  const today=expenseDay(Date.now());
  openModal('<div class="section-title"><h2>Purchase Cost</h2><button type="button" class="blue" onclick="zukaitSublet.open()">Sublet</button><button class="secondary" onclick="closeModal()">Close</button></div>'+
   '<div class="v123-purchase-filters"><label>Period<select id="v123PurchasePeriod" onchange="v123PurchaseExpensePreset()">'+[['today','Today'],['month','Month'],['week','Week (Sat–Fri)'],['date','Particular Date'],['custom','Date Range'],['all','All Dates']].map(([v,l])=>'<option value="'+v+'"'+(v===period?' selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
   '<label id="v123PurchaseMonthLabel">Month<input id="v123PurchaseMonth" type="month" value="'+today.slice(0,7)+'" onchange="v123ApplyPurchaseExpenseFilters()"></label>'+
   '<label id="v123PurchaseDateLabel">Date / Week / Start<input id="v123PurchaseDate" type="date" value="'+today+'" onchange="v123ApplyPurchaseExpenseFilters()"></label>'+
   '<label id="v123PurchaseToLabel">End Date<input id="v123PurchaseTo" type="date" value="'+today+'" onchange="v123ApplyPurchaseExpenseFilters()"></label>'+
   '<label>Job Card<input id="v123PurchaseJC" type="search" oninput="v123ApplyPurchaseExpenseFilters()"></label>'+
   '<button type="button" class="secondary" onclick="v123ApplyPurchaseExpenseFilters()">Apply Filters</button></div>'+
   '<p class="small">Final invoice amounts only. Dates use the first recorded final price; older entries use the part creation date.</p><div id="v123PurchaseBody"></div>');
  window.v123PurchaseExpensePreset();
 }
 function openConsumableExpense(){const rows=consumableRows(),total=rows.reduce((s,x)=>s+x.total,0),body=rows.length?'<div class="v123-cost-list"><div class="v123-cost-head"><b>No.</b><b>Job Card</b><b>Vehicle</b><b>Consumables</b></div>'+rows.map((x,i)=>'<button type="button" class="v123-cost-row" data-jc="'+e(x.jc)+'" onclick="openTotalConsumables();setTimeout(()=>consSelectTotalJC(this.dataset.jc),0)"><span>'+(i+1)+'</span><b>'+e(x.jc)+'</b><span>'+e(x.vehicle)+'</span><strong>'+x.total.toFixed(3)+'</strong></button>').join('')+'<div class="v123-cost-total">Consumables Expense <b>'+total.toFixed(3)+' OMR</b></div></div>':'<div class="notice">No finalized Actual Materials cost yet.</div>';openModal('<div class="section-title"><h2>Consumables Expense</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)}
 function open(type,month){const {from,to}=bounds(),rows=assignments();let body='',title='Workshop Performance';if(type==='purchase')return openPurchaseList();if(type==='consumables')return openConsumableExpense();if(type==='progress'){if(window.zukaitManagerWip)return window.zukaitManagerWip.open();const js=[...new Set(rows.filter(a=>!a.completed).map(a=>a.job))];body=js.length?js.map(n=>'<button class="secondary" style="width:100%;margin:4px 0" data-job="'+e(n)+'" onclick="zukaitOpenRunningDetails(this.dataset.job)">'+e(n)+'</button>').join(''):'<div class="notice">No work in progress.</div>';title='Work in Progress'}else if(type==='ready'){return typeof window.v74Ready==='function'?window.v74Ready('manager'):undefined}else if(type==='over'){
  // The current manager popup is the authority. Keep a detailed fallback if its
  // module has not loaded yet, rather than displaying bare JC-number buttons.
  if(typeof window.v377OpenOverAllocated==='function')return window.v377OpenOverAllocated();
  const extra=rows.filter(a=>!a.completed&&!a.rework&&(+a.suggested||0)>0&&totalNormal(a)>+a.suggested);
  const grouped=new Map();
  for(const a of extra){
   const no=String(a.job),j=typeof job==='function'?job(no):null,kind=String(j?.jobType||'').toUpperCase();
   const type=kind==='INSURANCE'?'Insurance':kind==='CASH'?'Cash':kind==='CREDIT'?'Credit':'Not recorded';
   const name=typeof user==='function'?user(a.emp)?.name||a.emp:a.emp;
   const item=grouped.get(no)||{no,type,vehicle:vehicleForJob(no),reg:String(j?.reg||''),workers:[],exceeded:0};
   const exceeded=Math.max(0,totalNormal(a)-Number(a.suggested));
   item.workers.push({name,allocated:Number(a.suggested),actual:totalNormal(a),exceeded});
   item.exceeded+=exceeded;grouped.set(no,item);
  }
  const ordered=[...grouped.values()].sort((a,b)=>b.exceeded-a.exceeded||a.no.localeCompare(b.no));
  body=ordered.length?ordered.map(g=>'<article style="border:1px solid #d5e4ef;background:#fff;border-radius:12px;padding:13px;margin:10px 0;color:#21364c"><button type="button" class="secondary" data-job="'+e(g.no)+'" onclick="zukaitOpenRunningDetails(this.dataset.job)" style="background:#eaf4ff;color:#164b7a;font-weight:800;min-height:44px">JC '+e(g.no)+'</button> <b>'+e(g.type)+'</b> <strong style="color:#a33d22">Exceeded '+e(fmt(g.exceeded))+'</strong><p style="margin:8px 0;font-size:15px">'+e(g.vehicle)+(g.reg?' · '+e(g.reg):'')+'</p>'+g.workers.map(p=>'<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;border-top:1px solid #e5eef6;padding:8px 0"><b>'+e(p.name)+'</b><span>Allocated '+e(fmt(p.allocated))+' · Actual '+e(fmt(p.actual))+' · <b style="color:#a33d22">Exceeded '+e(fmt(p.exceeded))+'</b></span></div>').join('')+'</article>').join(''):'<div class="notice">No over-allocated active or paused jobs.</div>';
  title='Over Allocated Jobs';
 }else if(type==='repeat'){const js=[...new Set(rows.filter(a=>a.rework&&(a.assignedAt||a.completedAt||0)>=from&&(a.assignedAt||a.completedAt||0)<to).map(a=>a.job))];body=js.length?js.map(n=>'<button class="secondary" style="width:100%;margin:4px 0" data-job="'+e(n)+'" onclick="zukaitOpenRepeatDetails(this.dataset.job)">'+e(n)+'</button>').join(''):'<div class="notice">No repeat work in this period.</div>';title='Repeat Work'}else{const filterMonth=type==='eff'?(validMonth(month)?month:omanMonth()):null;body=performanceDetail(finishedPerformance(filterMonth),filterMonth);title=type==='cost'?'Labour Cost':'Workshop Efficiency'}if(typeof openModal==='function')openModal('<div class="section-title"><h2>'+e(title)+'</h2><button class="secondary '+((type==='cost'||type==='eff')?'v234-report-close':'')+'" onclick="closeModal()">Close</button></div>'+body)}
 window.v123CurrentEfficiencyMonth=omanMonth();
 window.v123ManagerPerformanceOpen=open;window.v123ManagerPerformanceMonth=function(v){if(me?.role==='Manager'&&validMonth(v)){window.v123CurrentEfficiencyMonth=v;open('eff',v)}};window.v123OpenTotalPurchase=openPurchaseList;window.v123OpenConsumablesExpense=openConsumableExpense;
 window.v123ManagerPerformanceRange=function(v){range=v==='today'?'today':'month';apply()};
 function apply(){if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;let box=root.querySelector('.v123-manager-performance');if(!box){box=document.createElement('section');box.className='card v123-manager-performance';const identity=root.querySelector('.v91-role-identity');(identity?.parentNode||root).insertBefore(box,identity?identity.nextSibling:root.firstChild)}let consumablesValue=null;try{const p=performanceBounds();consumablesValue=window.v377ConsumablesCostForPeriod?.(p.from,p.to)||null}catch(_){};
 const consCard='<button type="button" class="v123-perf v145-consumables" data-perf-key="consumables" data-perf-icon="▤" onclick="v145OpenConsumablesPerformance()"><span>Consumables Cost</span><b>OMR '+(consumablesValue?consumablesValue.total.toFixed(3):'—')+'</b><small>'+(range==='today'?'Today':'This Month')+' · Paint + Paint Materials</small></button>';

 ensurePurchaseParts();const x=data(),card=(k,l,v,subtitle='')=>'<button class="v123-perf" onclick="v123ManagerPerformanceOpen(\''+k+'\')"><span>'+l+'</span><b>'+v+'</b>'+(subtitle?'<small>'+subtitle+'</small>':'')+'</button>';box.innerHTML='<div class="v123-head"><div><h3>Workshop Performance</h3><small>Manager overview · tap any card for details</small></div><div class="v123-toggle"><button class="'+(range==='today'?'on':'')+'" onclick="v123ManagerPerformanceRange(\'today\')">Today</button><button class="'+(range==='month'?'on':'')+'" onclick="v123ManagerPerformanceRange(\'month\')">This Month</button></div></div><div class="v123-grid">'+card('progress','Work in Progress',x.jobs)+card('eff','Workshop Efficiency',x.eff==null?'—':x.eff.toFixed(1)+'%')+card('repeat','Repeat Work',x.repeat)+card('cost','Labour Cost',x.cost.toFixed(3)+' OMR')+card('purchase','Purchase Cost',purchaseLoad?'Syncing…':totalPurchase().toFixed(3)+' OMR',(range==='today'?'Today':'This Month')+' · Parts + Sublet'+(purchaseSource==='cached'?' · Cached':''))+consCard+'</div>';try{window.v145ApplyConsumablesPerformance?.()}catch(_){}}
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};window.v123ApplyManagerPerformance=apply;
 const s=document.createElement('style');s.textContent='.v234-month-filter{display:flex;align-items:end;flex-wrap:wrap;gap:10px;margin:6px 0 16px;padding:12px;background:#f3f8ff;border:1px solid #cedff1;border-radius:12px}.v234-month-filter label{display:grid;gap:6px;font-size:14px;font-weight:800;color:#254a70}.v234-month-filter input{min-height:44px;min-width:180px;padding:8px;border:1px solid #adc5df;border-radius:10px;background:#fff;color:#173a5d;font-size:16px}.v234-month-filter button{min-height:44px;background:#e4f0ff!important;color:#225584!important;border:1px solid #accaea!important}.v234-report-close{background:linear-gradient(145deg,#fff5f6,#ffe4e9)!important;color:#923347!important;border:1px solid #e5bcc8!important;border-radius:12px;box-shadow:inset 0 2px #fff,0 3px #ddc3cc}.v234-performance-detail{font-size:16px;color:#20364e}.v234-performance-detail .notice{font-size:16px;line-height:1.5}.v234-performance-scroll{overflow:auto}.v234-performance-scroll table{min-width:900px;width:100%;font-size:16px}.v234-performance-scroll th,.v234-performance-scroll td{padding:12px 9px;white-space:nowrap}.v234-performance-scroll button{font-size:16px;background:#edf4ff;color:#285c91;border:1px solid #bfd2ea;border-radius:10px}.v234-performance-total{margin-top:16px;padding:18px;border:1px solid #bdd6ca;border-radius:14px;background:linear-gradient(145deg,#fff,#e8f7ef);box-shadow:inset 0 2px #fff,0 3px #cadfd3;font-size:18px}.v234-performance-total strong{font-size:24px}.v234-performance-total small{font-size:14px}.v123-manager-performance{margin:0 0 12px}.v123-head{display:flex;justify-content:space-between;gap:8px;align-items:center}.v123-head h3{margin:0}.v123-head small{color:#667085}.v123-toggle{display:flex;background:#eef2f6;border-radius:999px;padding:3px}.v123-toggle button{border:0;background:transparent;padding:6px 9px;border-radius:999px;font-size:11px;font-weight:800}.v123-toggle button.on{background:#fff;box-shadow:0 1px 5px #0002}.v123-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:10px}.v123-perf{min-width:0;border:1px solid rgba(255,255,255,.8);background:linear-gradient(145deg,rgba(255,255,255,.94),rgba(238,247,255,.78));backdrop-filter:blur(14px) saturate(145%);-webkit-backdrop-filter:blur(14px) saturate(145%);border-radius:15px;padding:10px 7px;text-align:left;box-shadow:0 8px 20px #17365112,inset 0 1px 0 #fff}.v123-perf span{display:block;font-size:10px;font-weight:800;color:#667085}.v123-perf b{display:block;font-size:17px;margin-top:4px;color:#172033}@media(max-width:520px){.v123-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.v123-perf{padding:8px 5px}.v123-perf span{font-size:8px}.v123-perf b{font-size:12px}.v123-head{align-items:flex-start;flex-direction:column}} .v123-cost-list{display:grid;gap:4px}.v123-cost-head,.v123-cost-row{display:grid;grid-template-columns:28px 74px minmax(0,1fr) 86px;gap:5px;align-items:center}.v123-cost-head{padding:5px 7px;font-size:9px;color:#64748b}.v123-cost-row{width:100%;min-height:34px;padding:5px 7px;border:1px solid #dbe7f1;border-radius:8px;background:#fff;color:#173651;text-align:left}.v123-cost-row span,.v123-cost-row b,.v123-cost-row strong{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.v123-cost-row strong{text-align:right}.v123-cost-total{margin-top:5px;padding:8px;border-radius:9px;background:#eef7ff;text-align:right;font-size:11px}.v123-cost-total b{margin-left:8px}.v123-purchase-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:14px;border:1px solid #d1e1ef;border-radius:16px;background:linear-gradient(145deg,#fff,#edf5ff);box-shadow:inset 0 2px 0 #fff,0 3px 0 #d2dfed;margin-bottom:12px}.v123-purchase-filters label{display:grid;gap:5px;min-width:0;font-size:13px;font-weight:800;color:#33465d}.v123-purchase-filters label[hidden]{display:none}.v123-purchase-filters input,.v123-purchase-filters select{box-sizing:border-box;width:100%;min-width:0;min-height:42px;background:#fff;color:#172033;border:1px solid #bfd1e4;border-radius:10px;padding:8px}.v123-purchase-filters button{background:#e4efff!important;color:#25578b!important;border:1px solid #bcd2ec!important;border-radius:12px;min-height:42px}#v123PurchaseBody .v123-cost-head{font-size:14px;color:#45566b;padding:9px 10px}#v123PurchaseBody .v123-cost-head,#v123PurchaseBody .v123-cost-row{grid-template-columns:30px 82px minmax(0,1fr) 110px;gap:8px}#v123PurchaseBody .v123-cost-row{min-height:48px;padding:10px;border-radius:10px}#v123PurchaseBody .v123-cost-row span,#v123PurchaseBody .v123-cost-row b,#v123PurchaseBody .v123-cost-row strong{font-size:16px;line-height:1.35}#v123PurchaseBody .v123-cost-row span:nth-child(3){white-space:normal;overflow-wrap:anywhere}#v123PurchaseBody .v123-cost-row strong{font-size:17px;font-weight:900}#v123PurchaseBody .v123-cost-total{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:16px;padding:16px 18px;border:1px solid #b5d7ee;border-radius:16px;background:linear-gradient(145deg,#f8fcff,#e0f1ff);color:#173b5a;text-align:left;font-size:17px;font-weight:800;box-shadow:inset 0 2px 0 #fff,0 3px 0 #c4dced,0 7px 16px rgba(35,72,110,.08)}#v123PurchaseBody .v123-cost-total b{margin:0;font-size:30px;font-weight:900;line-height:1.2;color:#145482;white-space:nowrap;font-variant-numeric:tabular-nums}#v123PurchaseBody .v123-cost-total small{flex-basis:100%;font-size:14px;font-weight:700;color:#526a80}#v123PurchaseBody>p.small{font-size:14px;color:#52657a}@media(max-width:480px){#v123PurchaseBody .v123-cost-head,#v123PurchaseBody .v123-cost-row{grid-template-columns:22px 62px minmax(0,1fr) 84px;gap:5px}#v123PurchaseBody .v123-cost-head{font-size:12px;padding:8px 5px}#v123PurchaseBody .v123-cost-row{padding:9px 5px}#v123PurchaseBody .v123-cost-row span,#v123PurchaseBody .v123-cost-row b,#v123PurchaseBody .v123-cost-row strong{font-size:14px}#v123PurchaseBody .v123-cost-total{padding:14px;font-size:16px}#v123PurchaseBody .v123-cost-total b{font-size:26px}}';document.head.appendChild(s);
})();

/* V106 ID001 FINAL AUTHORITY — one authoritative Supervisor assignment path. */
(function(){'use strict';
 const H='ID001',SAFE=2;
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const msg=(text,title='Ideal Time')=>typeof window.v74Msg==='function'?window.v74Msg(text,title):alert(text);
 const openHold=emp=>(state.assign||[]).find(a=>a&&a.job===H&&a.emp===emp&&!a.cancelled&&!a.completed)||null;
 const openNormal=emp=>(state.assign||[]).filter(a=>a&&a.job!==H&&a.emp===emp&&!a.cancelled&&!a.completed);
 const normalStatus=a=>{try{return empStatus(a)}catch(_){return a?.completed?'Finished':'New'}};
 const pausedOnly=emp=>{const rows=openNormal(emp);return rows.length>0&&rows.every(a=>normalStatus(a)==='Paused')};
 const closed=t=>typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t);
 const duty=t=>typeof window.v75IsID001DutyTime!=='function'||window.v75IsID001DutyTime(t);
 const leave=(emp,t)=>typeof window.v63IsOnLeave==='function'&&window.v63IsOnLeave(emp,t);
 const eligibleEmp=(emp,t=Date.now())=>!closed(t)&&duty(t)&&!leave(emp,t)&&!activeSession(emp)&&!openHold(emp)&&(openNormal(emp).length===0||pausedOnly(emp));
 window.v75IdealAvailableEmployees=()=> (users||[]).filter(u=>u&&u.role==='Employee'&&eligibleEmp(u.id));
 window.v755PausedOnlyNormal=pausedOnly;

 const previousAssign=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes){
   if(no!==H)return typeof previousAssign==='function'?previousAssign.apply(this,arguments):undefined;
   const m=Number(minutes),t=Date.now(),n=(user(emp)||{}).name||emp;
   if(!Number.isFinite(m)||m<1)return msg('Enter a valid allocated time for ID001.');
   if(closed(t))return msg('ID001 cannot be assigned on Friday or a Public Holiday.');
   if(!duty(t))return msg('ID001 can be assigned only during duty hours: 08:00–13:00 and 15:00–19:00.');
   if(leave(emp,t))return msg(n+' is on leave. ID001 cannot be assigned.');
   if(openHold(emp))return msg('ID001 is already assigned to '+n+'. Stop/complete it before assigning another.');
   if(activeSession(emp))return msg(n+' has an active running job. ID001 cannot be assigned.');
   if(openNormal(emp).some(a=>normalStatus(a)!=='Paused'))return msg(n+' has normal work available. ID001 is allowed only when normal work is paused and no other job is available.');
   state.assign=state.assign||[];
   const a={id:uid(),job:H,emp,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:SAFE,assignedBy:me?.id||'SYSTEM',assignedAt:t,pausedJobFallback:pausedOnly(emp)};
   state.assign.push(a);
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+n+' for '+fmt(m));
   save();render();return a;
 };
 window.v75AssignIdealToAvailable=function(minutes,employeeIds){
   const m=Number(minutes),t=Date.now();
   if(!Number.isFinite(m)||m<1)return{ok:false,reason:'invalid_time',assigned:[]};
   if(closed(t))return{ok:false,reason:'holiday',assigned:[]};
   if(!duty(t))return{ok:false,reason:'outside_duty',assigned:[]};
   const wanted=Array.isArray(employeeIds)&&employeeIds.length?new Set(employeeIds.map(String)):null;
   const list=(users||[]).filter(u=>u&&u.role==='Employee'&&(!wanted||wanted.has(String(u.id)))&&eligibleEmp(u.id,t));
   if(!list.length)return{ok:false,reason:'none_available',assigned:[]};
   const created=[];
   for(const u of list){
     const a={id:uid(),job:H,emp:u.id,suggested:m,completed:false,cancelled:false,rework:false,idealCard:true,idealSafeVersion:SAFE,assignedBy:me?.id||'SYSTEM',assignedAt:t,pausedJobFallback:pausedOnly(u.id)};
     state.assign.push(a);created.push(a);
   }
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+created.length+' available staff');
   save();render();return{ok:true,assigned:created.map(a=>a.emp)};
 };

 window.v106OpenAssignID001=function(){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   const people=window.v75IdealAvailableEmployees();
   if(!people.length)return msg('No employee is currently available for ID001. The employee must have no running job and either no normal work or only paused normal work.','Assign ID001');
   const opts=people.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+' — '+esc(u.department||'')+'</option>').join('');
   const html='<div class="v74-d"><div class="section-title"><h2>◷ Assign ID001</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="notice">Assign the common Ideal Time card to an available employee.</div>'+
     '<div class="grid"><label>Employee<br><select id="v106IdealEmp">'+opts+'</select></label>'+
     '<label>Allocated Time<br><input id="v106IdealTime" inputmode="decimal" value="1.00"><div class="time-hint">'+(typeof timeInputHint==='function'?timeInputHint():'Use H.MM or H:MM')+'</div></label></div>'+
     '<div class="v74-actions"><button class="blue big-action" onclick="v106ConfirmAssignID001()">ASSIGN ID001</button></div></div>';
   if(typeof openModal==='function')openModal(html);else showSupervisorModal('Assign ID001',html);
 };
 window.v106ConfirmAssignID001=function(){
   const emp=document.getElementById('v106IdealEmp')?.value,raw=document.getElementById('v106IdealTime')?.value||'';
   const mins=typeof parseWorkMinutes==='function'?parseWorkMinutes(raw):Number(raw);
   if(!emp)return;
   const before=!!openHold(emp),result=window.assignJobCore(H,emp,mins),after=openHold(emp);
   if(!before&&after){
     try{if(typeof closeModal==='function')closeModal()}catch(_){}
     msg('ID001 assigned successfully to '+((user(emp)||{}).name||emp)+'.','Assign ID001');
   }
   return result;
 };
 // Backward-compatible names: all Supervisor buttons now route to the same final authority.
 window.v105OpenAssignID001=window.v106OpenAssignID001;
 window.v105ConfirmAssignID001=window.v106ConfirmAssignID001;

 // V112 owns the Supervisor ID001 quick-action placement. Keep V106 assignment logic only.
 window.v106ID001FinalAuthority=true;
})();


/* V107 INCENTIVE FINAL AUTHORITY — one monthly calculation for Employee, Supervisor and Manager. */
(function(){'use strict';
 const HOLD='ID001',DAY=86400000,OMAN=4*3600000;
 const omanDay=ts=>Math.floor((ts+OMAN)/DAY)*DAY-OMAN;
 const omanKey=ts=>new Date(ts+OMAN).toISOString().slice(0,10);
 const monthBounds=(ts=Date.now())=>{const d=new Date(ts+OMAN);return [Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)-OMAN,Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)-OMAN]};
 const isHoliday=ts=>new Date(ts+OMAN).getUTCDay()===5||(state.workshopHolidays||[]).some(h=>String(typeof h==='object'?(h.date||h.dateKey||h.day||''):h).slice(0,10)===omanKey(ts));
 // Calculate duty time in Oman even when the device is set to another timezone.
 const normalSegmentMinutes=(start,end)=>{
   let result=0;
   for(let day=omanDay(start);day<end;day+=DAY){
     if(isHoliday(day))continue;
     for(const [begin,finish] of [[480,780],[900,1140]]){
       result+=Math.max(0,Math.min(end,day+finish*60000)-Math.max(start,day+begin*60000))/60000;
     }
   }
   return result;
 };
 const assignmentFor=s=>(s.assignmentId?(state.assign||[]).find(a=>a&&!a.cancelled&&a.id===s.assignmentId):null)||
   (!s.assignmentId?(state.assign||[]).find(a=>a&&!a.cancelled&&a.job===s.job&&String(a.emp)===String(s.emp)&&!!a.rework===!!s.rework):null);
 const assignmentNormal=(a,from,to)=>{
   const now=Date.now(),seen=new Set(),covered=[],startLimit=Math.max(0,from),endLimit=Math.min(to,now);
   if(endLimit<=startLimit)return 0;
   const sessions=(state.sessions||[]).filter(s=>s&&!s.cancelled&&!s.voided&&String(s.emp)===String(a.emp)&&Number(s.start)>0)
     .map((s,i)=>({s,i,owner:assignmentFor(s)})).filter(x=>x.owner)
     // Productive work takes priority over overlapping ID001; ties use recording order.
     .sort((x,y)=>(x.owner.job===HOLD?1:0)-(y.owner.job===HOLD?1:0)||Number(x.s.start)-Number(y.s.start)||x.i-y.i);
   let result=0;
   for(const {s,owner} of sessions){
     const id=s.id?'id:'+s.id:'span:'+String(s.job)+'|'+String(s.assignmentId||'')+'|'+s.start+'|'+String(s.end||'');
     if(seen.has(id))continue;
     seen.add(id);
     const begin=Math.max(Number(s.start),startLimit),end=Math.min(Number(s.end||now),endLimit);
     if(end<=begin)continue;
     let pieces=[[begin,end]];
     for(const [blockedStart,blockedEnd] of covered){
       pieces=pieces.flatMap(([left,right])=>right<=blockedStart||left>=blockedEnd?[[left,right]]:
         [[left,Math.min(right,blockedStart)],[Math.max(left,blockedEnd),right]].filter(([x,y])=>y>x));
       if(!pieces.length)break;
     }
     covered.push([begin,end]);
     if(String(owner.id)===String(a.id))for(const [left,right] of pieces)result+=normalSegmentMinutes(left,right);
   }
   return result;
 };
 const targetFor=(emp,from,to)=>{
   let target=0,workDays=0,cleaningAllowance=0;
   for(let cur=from;cur<to;cur+=DAY){
     if(isHoliday(cur))continue;
     const leave=typeof window.v63LeaveOverlapMinutes==='function'?Math.max(0,window.v63LeaveOverlapMinutes(emp,cur,cur+DAY)||0):0;
     const dutyAfterLeave=Math.max(0,540-leave);
     if(dutyAfterLeave<=0)continue;
     workDays++;cleaningAllowance+=15;target+=Math.max(0,dutyAfterLeave-15);
   }
   return {target,workDays,cleaningAllowance};
 };
 const achievementFor=(a,from,to)=>{
   const current=assignmentNormal(a,from,to);
   // Achieved means actual recorded duty time, regardless of JC completion.
   if(a.job===HOLD)return {achieved:current,excess:0,actual:current,id001:current};
   const prior=assignmentNormal(a,0,from),suggested=Math.max(0,+a.suggested||0);
   const remainingAtStart=Math.max(0,suggested-prior);
   return {achieved:current,excess:Math.max(0,current-remainingAtStart),actual:current};
 };
 window.incentiveFor=function(emp,ts=Date.now()){
   const [from,to]=monthBounds(ts),t=targetFor(emp,from,to);
   let achieved=0,excess=0,actual=0;
   const assignments=(state.assign||[]).filter(a=>a&&!a.cancelled&&String(a.emp)===String(emp));
   for(const a of assignments){
     // Every JC duty minute counts in Achieved. Repeat penalty is separate.
     const x=achievementFor(a,from,to);achieved+=x.achieved;excess+=x.excess;actual+=x.actual;
   }
   // Deduct five hours per repeat job/cycle in its first month of actual duty work.
   // Multiple workers and continuing sessions never incur a second penalty.
   const repeatGroups=new Map();
   for(const a of (state.assign||[]).filter(a=>a&&!a.cancelled&&a.rework&&String(a.mistakeEmp||a.emp)===String(emp))){
     const cycle=Number(a.repeatCycleNo),cycleKey=Number.isInteger(cycle)&&cycle>0?'cycle:'+cycle:
       a.repeatCycleId?'id:'+String(a.repeatCycleId):'legacy';
     const key=String(a.job||'').trim().toUpperCase()+'|'+cycleKey;
     if(!repeatGroups.has(key))repeatGroups.set(key,[]);
     repeatGroups.get(key).push(a);
   }
   let repeat=0;
   for(const group of repeatGroups.values()){
     if(group.some(a=>assignmentNormal(a,0,from)>0))continue;
     if(group.some(a=>assignmentNormal(a,from,to)>0))repeat+=300;
   }
   const incentive=Math.max(0,achieved-t.target-repeat);
   return {target:t.target,actual,eligible:achieved,achieved,excess,repeat,incentive,workDays:t.workDays,cleaningAllowance:t.cleaningAllowance};
 };
 window.v107AssignmentNormal=assignmentNormal;
 window.v107AchievementFor=achievementFor;
 window.v107IncentiveFinalAuthority=true;
})();


/* V108 retired: V111 is the single Employee monthly metrics UI authority. */

/* V110 REPORT ACTIONS — every print entry gets Print, Share PDF and Close. */
(function(){'use strict';
 let reportHtml='',reportName='Zukait_Report.pdf';
 window.v110ReportActions=function(html,name){
   reportHtml=String(html||'');reportName=String(name||'Zukait_Report.pdf');
   const body='<div class="section-title"><h2>Report Options</h2><button class="secondary" onclick="closeModal()">✕ CLOSE</button></div>'+
   '<div class="notice"><b>Choose what you want to do with this report.</b></div>'+
   '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px"><button class="blue" onclick="v110PrintReport()">🖨 PRINT</button><button class="green" onclick="v110ShareReport()">📄 SHARE PDF / WHATSAPP</button></div>'+
   '<button class="secondary" style="width:100%;margin-top:10px" onclick="closeModal()">← BACK / CLOSE</button>';
   if(typeof openModal==='function')openModal(body);else if(typeof showSupervisorModal==='function')showSupervisorModal('Report Options',body);
 };
 window.v110PrintReport=function(){try{if(window.AndroidBridge&&typeof AndroidBridge.printHtml==='function'){AndroidBridge.printHtml(reportHtml);return}}catch(_){}const w=window.open('','_blank');if(w){w.document.write(reportHtml);w.document.close();setTimeout(()=>w.print(),250)}};
 window.v110ShareReport=function(){if(window.zukaitReportPdf)return window.zukaitReportPdf.share(reportHtml,reportName);try{if(window.AndroidBridge&&typeof AndroidBridge.shareHtmlAsPdf==='function'){AndroidBridge.shareHtmlAsPdf(reportHtml,reportName);return}}catch(_){}alert('PDF tools are unavailable. Reload and try again.')};
 window.v110ReportActionsReady=true;
})();

/* V154 MANAGER WORKSHOP CONTROL ROOT AUTHORITY — fifth-row Spare Parts entry, deduplicated. */
(function(){'use strict';
 const modal=(title,icon)=>{if(!window.me||me.role!=='Manager')return;const body='<div class="notice"><b>'+title+'</b><div>This module is reserved for future use.</div></div>';if(typeof openModal==='function')return openModal('<div class="section-title"><h2>'+icon+' '+title+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body);alert(title+' — Coming Soon')};
 window.v150OpenManagerSpareParts=()=>typeof window.openSpareParts==='function'?window.openSpareParts():modal('Spare Parts','⚙️');window.v153OpenManagerBodyShop=()=>modal('Body Shop','🚘');
 function card(kind){const b=document.createElement('button');b.type='button';b.className='v67-control v154-future '+kind;if(kind==='v154-spare'){b.dataset.v154Spare='1';b.onclick=window.v150OpenManagerSpareParts;b.innerHTML='<span><span class="v154-spare-logo" aria-hidden="true">🚗⚙️</span> Spare Parts</span><b>›</b><small>Parts Lists & purchasing</small><em></em>'}else{b.dataset.v154Body='1';b.onclick=window.v153OpenManagerBodyShop;b.innerHTML='<span>🚘 Body Shop</span><b>›</b><small>Future module</small><em></em>'}return b}
 function apply(){if(!window.me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;const grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');if(!grid)return;
   root.querySelectorAll('.v150-manager-modules,.v150-manager-spare,[data-v153-spare],[data-v153-body]').forEach(x=>x.remove());
   let sp=grid.querySelector('[data-v154-spare]'),bs=grid.querySelector('[data-v154-body]');root.querySelectorAll('[data-v154-spare]').forEach((x,i)=>{if(i)x.remove()});root.querySelectorAll('[data-v154-body]').forEach((x,i)=>{if(i)x.remove()});
   if(!sp){sp=card('v154-spare');grid.appendChild(sp)}
   /* Spare Parts is the single fifth-row module entry. Body Shop remains future-only and is not duplicated into this row. */
   if(bs)bs.remove();root.querySelectorAll('[data-v154-body]').forEach(x=>x.remove());
 }
 if(!document.getElementById('v154ManagerFutureStyle')){const st=document.createElement('style');st.id='v154ManagerFutureStyle';st.textContent='#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}#managerView .v154-future{min-width:0!important;min-height:82px!important}#managerView .v154-future span{font-weight:900!important;font-size:13px!important}#managerView .v154-spare{background:linear-gradient(135deg,#eef6ff,#f8fbff)!important;border-color:#bdd5ef!important;color:#173b63!important}#managerView .v154-spare-logo{display:inline-grid!important;place-items:center!important;width:30px!important;height:30px!important;margin-right:7px!important;border-radius:9px!important;background:#fff!important;box-shadow:0 3px 8px #173b6322!important;font-size:16px!important}#managerView .v154-body{background:linear-gradient(135deg,#f2f7f4,#fbfdfc)!important;border-color:#c5ddd0!important;color:#244c38!important}';document.head.appendChild(st)}
 window.v154ApplyManagerWorkshopControl=apply;[0,80,250,700].forEach(ms=>setTimeout(apply,ms));
})();

/* V149 SHARED COLOUR WIRING — apply identity/status authority to dashboard detail windows. */
(function(){'use strict';
 function mark(root){if(!root)return;const us=window.users||[];root.querySelectorAll('tr').forEach(tr=>{const cells=tr.querySelectorAll('td');if(!cells.length)return;const text=(cells[0]?.textContent||'').trim();const u=us.find(x=>x&&x.role==='Employee'&&(String(x.name||'').trim()===text||String(x.id||'').trim()===text));if(u&&cells[0]){const cls=typeof window.zukaitEmployeeColourClass==='function'?window.zukaitEmployeeColourClass(u.id):'z-emp';const target=cells[0].querySelector('b,strong,span')||cells[0];target.classList.add(...cls.split(' ').filter(Boolean))}cells.forEach(td=>{const v=(td.textContent||'').trim();if(/^(Working|Started|Running|Paused|Overtime|Available|Not Started|New|Completed|Finished|Attention|Over Suggested|Over Allocated)$/i.test(v)){const cls=typeof window.zukaitStatusColourClass==='function'?window.zukaitStatusColourClass(v):'';if(cls){const target=td.querySelector('span,b,strong')||td;target.classList.add(...cls.split(' ').filter(Boolean))}}})})}
 function apply(){if(!window.me||!['Manager','Supervisor'].includes(me.role))return;mark(document.getElementById(me.role==='Manager'?'managerView':'supervisorView'));document.querySelectorAll('.modal,.modal-content,.popup,.dialog,[role="dialog"]').forEach(mark)}
 let v149Pending=false;const obs=new MutationObserver(()=>{if(v149Pending)return;v149Pending=true;requestAnimationFrame(()=>{v149Pending=false;apply()})});obs.observe(document.body,{childList:true,subtree:true});window.v149ApplySharedColours=apply;setTimeout(apply,0);
})();

/* V148 SHARED VISUAL AUTHORITY — operational status + employee department identity. */
(function(){'use strict';
 if(document.getElementById('v148SharedVisualAuthority'))return;
 const s=document.createElement('style');s.id='v148SharedVisualAuthority';s.textContent=
 ':root{--z-status-working:#16794b;--z-status-paused:#a85d00;--z-status-attention:#b42318;--z-status-completed:#175cd3;--z-status-available:#52606d;--z-status-overtime:#6941c6;--z-painter:#175cd3;--z-denter:#7a5af8;--z-mechanic:#087e8b;--z-supervisor:#b54708}'+
 '.z-status{display:inline-flex;align-items:center;gap:5px;font-weight:800;border-radius:999px;padding:3px 8px;border:1px solid currentColor}'+
 '.z-status-working{color:var(--z-status-working);background:#ecfdf3}.z-status-paused{color:var(--z-status-paused);background:#fff7ed}.z-status-attention{color:var(--z-status-attention);background:#fef3f2}.z-status-completed{color:var(--z-status-completed);background:#eff8ff}.z-status-available{color:var(--z-status-available);background:#f2f4f7}.z-status-overtime{color:var(--z-status-overtime);background:#f4f3ff}'+
 '.z-emp{display:inline-flex;align-items:center;gap:5px;font-weight:800}.z-emp:before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor;flex:0 0 auto}.z-emp-painter{color:var(--z-painter)}.z-emp-denter{color:var(--z-denter)}.z-emp-mechanic{color:var(--z-mechanic)}.z-emp-supervisor{color:var(--z-supervisor)}'+
 '#managerView .stat,#supervisorView .stat,#managerView .num,#supervisorView .num{font-weight:900!important}';
 document.head.appendChild(s);
 function dep(u){const x=String((u&&((u.department||u.role)))||'').toLowerCase();return x.includes('paint')?'painter':x.includes('dent')?'denter':x.includes('mech')?'mechanic':x.includes('super')?'supervisor':''}
 window.zukaitEmployeeColourClass=function(id){try{const u=(window.users||[]).find(x=>x&&x.id===id);const d=dep(u);return d?'z-emp z-emp-'+d:'z-emp'}catch(_){return'z-emp'}};
 window.zukaitStatusColourClass=function(v){const x=String(v||'').toLowerCase();if(x.includes('overtime'))return'z-status z-status-overtime';if(x.includes('attention')||x.includes('over suggested')||x.includes('over allocated'))return'z-status z-status-attention';if(x.includes('pause'))return'z-status z-status-paused';if(x.includes('complete')||x.includes('finish'))return'z-status z-status-completed';if(x.includes('work')||x.includes('start')||x.includes('active')||x.includes('running'))return'z-status z-status-working';return'z-status z-status-available'};
})();

/* V184 GLOBAL EMPLOYEE COLOUR AUTHORITY — same employee identity colours everywhere. */
(function(){'use strict';
 function norm(v){return String(v||'').trim().toLowerCase()}
 function findUser(text){const t=norm(text);if(!t)return null;return (window.users||[]).find(u=>u&&['Employee','Supervisor'].includes(u.role)&&(norm(u.name)===t||norm(u.id)===t))||null}
 function colour(el,u){if(!el||!u)return;const cls=typeof window.zukaitEmployeeColourClass==='function'?window.zukaitEmployeeColourClass(u.id):'z-emp';el.classList.add(...cls.split(' ').filter(Boolean));el.dataset.zukaitEmployeeColour='1'}
 function mark(root){if(!root)return;
   root.querySelectorAll('[data-emp],[data-employee],[data-employee-id],[data-technician],[data-tech]').forEach(el=>{const id=el.dataset.emp||el.dataset.employee||el.dataset.employeeId||el.dataset.technician||el.dataset.tech;const u=(window.users||[]).find(x=>x&&String(x.id)===String(id))||findUser(el.textContent);colour(el,u)});
   root.querySelectorAll('td,th,button,.pill,.badge,.chip,.name,.employee,.technician,strong,b,span,label,option').forEach(el=>{if(el.dataset.zukaitEmployeeColour)return;const raw=String(el.textContent||'').trim();if(!raw||raw.length>80)return;let u=findUser(raw);if(!u){const us=(window.users||[]).filter(x=>x&&['Employee','Supervisor'].includes(x.role)&&norm(x.name)&&norm(raw).includes(norm(x.name)));if(us.length===1)u=us[0]}if(u)colour(el,u)});
 }
 function apply(){if(!window.me)return;const id=me.role==='Manager'?'managerView':me.role==='Supervisor'?'supervisorView':me.role==='Employee'?'employeeView':null;if(id)mark(document.getElementById(id));document.querySelectorAll('.modal,.modal-content,.popup,.dialog,[role="dialog"]').forEach(mark)}
 let v184Pending=false;const obs=new MutationObserver(()=>{if(v184Pending)return;v184Pending=true;requestAnimationFrame(()=>{v184Pending=false;apply()})});function start(){if(document.body)obs.observe(document.body,{childList:true,subtree:true});setTimeout(apply,0)}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 window.v184ApplyGlobalEmployeeColours=apply;
})();

/* V147 MANAGER + SUPERVISOR DETAIL READABILITY — popups, safe wrapping and touch targets. */
(function(){'use strict';
 if(document.getElementById('v147DashboardDetailReadability'))return;
 const s=document.createElement('style');s.id='v147DashboardDetailReadability';s.textContent=
 '#managerView button,#supervisorView button{min-height:42px;touch-action:manipulation}'+
 '#managerView .v123-perf,#supervisorView .v123-perf,#managerView .manager-action,#supervisorView .manager-action{overflow:hidden;overflow-wrap:anywhere;word-break:normal}'+
 '#managerView .v123-perf span,#supervisorView .v123-perf span,#managerView .v123-perf b,#supervisorView .v123-perf b{max-width:100%;overflow-wrap:anywhere}'+
 '#modal h2,#modal h3,.modal h2,.modal h3,[role="dialog"] h2,[role="dialog"] h3{font-size:18px!important;line-height:1.3!important}'+
 '#modal button,.modal button,[role="dialog"] button{font-size:13px!important;font-weight:700!important;min-height:42px;line-height:1.3!important;touch-action:manipulation}'+
 '#modal table,.modal table,[role="dialog"] table{font-size:12px!important}'+
 '#modal th,#modal td,.modal th,.modal td,[role="dialog"] th,[role="dialog"] td{line-height:1.35!important;overflow-wrap:anywhere;word-break:normal}'+
 '#modal .small,#modal .muted,.modal .small,.modal .muted,[role="dialog"] .small,[role="dialog"] .muted{font-size:12px!important;line-height:1.4!important}'+
 '#modal input,#modal select,#modal textarea,.modal input,.modal select,.modal textarea,[role="dialog"] input,[role="dialog"] select,[role="dialog"] textarea{font-size:14px!important;min-height:42px}'+
 '@media(max-width:520px){#modal table,.modal table,[role="dialog"] table{font-size:10.5px!important}#modal th,#modal td,.modal th,.modal td,[role="dialog"] th,[role="dialog"] td{padding:5px 4px!important;line-height:1.2!important}#modal td button,.modal td button,[role="dialog"] td button{min-height:30px!important;padding:4px 6px!important;font-size:9px!important;border-radius:7px!important}.v74-scroll{margin-left:-2px!important;margin-right:-2px!important}}';
 document.head.appendChild(s);
})();

/* V146 MANAGER + SUPERVISOR READABILITY — larger labels without changing card geometry. */
(function(){'use strict';
 if(document.getElementById('v146DashboardReadability'))return;
 const s=document.createElement('style');s.id='v146DashboardReadability';s.textContent=
 '#managerView h2,#supervisorView h2{font-size:20px!important;line-height:1.25!important}'+
 '#managerView h3,#supervisorView h3{font-size:18px!important;line-height:1.3!important}'+
 '#managerView button,#supervisorView button{font-size:13px!important;font-weight:700!important;line-height:1.3!important}'+
 '#managerView .manager-action,#supervisorView .manager-action,#managerView .v123-perf,#supervisorView .v123-perf{font-size:13px!important;font-weight:700!important}'+
 '#managerView .v123-perf span,#supervisorView .v123-perf span,#managerView .small,#supervisorView .small{font-size:11px!important;line-height:1.35!important}'+
 '#managerView .muted,#supervisorView .muted{font-size:12px!important;line-height:1.4!important}'+
 '#managerView .pill,#supervisorView .pill{font-size:11px!important;font-weight:700!important}'+
 '#managerView .stat,#supervisorView .stat,#managerView .num,#supervisorView .num,#managerView .v123-perf b,#supervisorView .v123-perf b{font-size:20px!important;font-weight:800!important;line-height:1.2!important}'+
 '@media(max-width:520px){#managerView button,#supervisorView button{font-size:13px!important}#managerView h3,#supervisorView h3{font-size:17px!important}}';
 document.head.appendChild(s);
})();

/* V145 MANAGER WORKSHOP PERFORMANCE — consumables expense follows Today / This Month. */
(function(){'use strict';
 function escx(v){return String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
 function bounds(){const today=!!document.querySelector('#managerView .v123-toggle button:first-child.on'),d=new Date(Date.now()+14400000),y=d.getUTCFullYear(),m=d.getUTCMonth(),day=d.getUTCDate();return today?{from:Date.UTC(y,m,day)-14400000,to:Date.UTC(y,m,day+1)-14400000,label:'Today'}:{from:Date.UTC(y,m,1)-14400000,to:Date.UTC(y,m+1,1)-14400000,label:'This Month'}}
 function calc(from,to){let c=state.consumables||{};try{c=window.ZukaitConsumables?.ensureState(state)||c}catch(_){} const rows=[];(c.actuals||[]).filter(a=>a&&!a.voided&&a.locked&&(+a.actualAt||0)>=from&&(+a.actualAt||0)<to).forEach(a=>(a.lines||[]).forEach(l=>{const m=(c.materials||[]).find(x=>x.id===l.materialId)||{},b=(c.brands||[]).find(x=>x.id===l.brandId)||{},cost=Number(l.lineCost)||0;rows.push({date:Number(a.actualAt)||0,jc:a.jobCard||'',material:m.name||'',brand:b.name||'',unit:l.unit||m.unit||'',category:'Materials',qty:Number(l.actualQuantity)||0,price:Number(l.unitPriceSnapshot)||0,cost})}));const inPeriod=t=>{const n=Number(t)||Date.parse(t);return Number.isFinite(n)&&n>=from&&n<to},money=n=>Math.round((Number(n)||0)*1000)/1000,lineCost=l=>l.lineTotal!=null?money(l.lineTotal):money(Number(l.quantity||0)*Number(l.pricePerLitre||0));
 for(const o of state.paintPurchasing?.orders||[]){if(!o||o.voided||o.nilPaintPurchase||!o.receivedAt)continue;
  if(inPeriod(o.receivedAt))for(const l of o.lines||[])rows.push({date:Number(o.receivedAt)||Date.parse(o.receivedAt)||0,jc:o.jobCard||'',material:l.paintType||'Paint',brand:o.poNumber||'Paint Purchase Order',unit:l.unit||'L',category:'Paint',qty:Number(l.quantity)||0,price:Number(l.pricePerLitre)||0,cost:window.zukaitPaintOrderRules?.costForJob([{...o,lines:[l],returns:[]}],o.jobCard)?.netPaintCost??lineCost(l)});
  for(const r of o.returns||[]){if(!r||r.voided||!inPeriod(r.returnedAt))continue;const l=(o.lines||[]).find(x=>x.id===r.lineId),value=r.value!=null?money(r.value):l&&Number(l.quantity)>0?money(lineCost(l)*Number(r.quantity||0)/Number(l.quantity)):money(Number(r.quantity||0)*Number(r.pricePerLitre||0));rows.push({date:Number(r.returnedAt)||Date.parse(r.returnedAt)||0,jc:o.jobCard||'',material:'Paint Return · '+(r.paintType||l?.paintType||'Paint'),brand:o.poNumber||'Paint Purchase Order',unit:r.unit||'L',category:'Paint',qty:-Number(r.quantity||0),price:Number(r.pricePerLitre??l?.pricePerLitre)||0,cost:-(window.zukaitPaintOrderRules?.costForJob([{...o,returns:[r]}],o.jobCard)?.returnedPaintValue??value)});}
 }let paintMills=0,otherMills=0;rows.forEach(x=>{if(String(x.category).toLowerCase()==='paint')paintMills+=Math.round(x.cost*1000);else otherMills+=Math.round(x.cost*1000)});const paint=paintMills/1000,other=otherMills/1000;const by={};rows.forEach(x=>by[x.jc]=(by[x.jc]||0)+x.cost);const top=Object.entries(by).sort((a,b)=>b[1]-a[1])[0]||null;return{total:(paintMills+otherMills)/1000,paint,other,jobs:Object.keys(by).length,rows,top}}
 window.v377ConsumablesCostForPeriod=calc;
 let expenseMonth='',expenseCategory='all';
 function expenseBounds(){const month=expenseMonth||new Date(Date.now()+14400000).toISOString().slice(0,7),[year,m]=month.split('-').map(Number);return {from:Date.UTC(year,m-1,1)-14400000,to:Date.UTC(year,m,1)-14400000,label:month,month}}
 function expenseRows(rows){return rows.filter(r=>expenseCategory==='all'||(String(r.category).toLowerCase()==='paint')===(expenseCategory==='paint'))}
 window.v145SetExpenseMonth=function(month){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return;expenseMonth=month;window.v145OpenConsumablesPerformance()};
 window.v145SetExpenseCategory=function(category){expenseCategory=['paint','other'].includes(category)?category:'all';window.v145OpenConsumablesPerformance()};
 function vehicle(jc){const j=(state.jobs||[]).find(x=>String(x.no||'').toUpperCase()===String(jc).toUpperCase());return j?[j.make||j.vehicle,j.model,j.year].filter(Boolean).join(' ')||'—':'—'}
 window.v145OpenConsumablesJobCard=function(jc){if(!me||me.role!=='Manager')return;const b=expenseBounds(),rows=expenseRows(calc(b.from,b.to).rows).filter(x=>x.jc===jc),total=rows.reduce((sum,x)=>sum+x.cost,0);const items=rows.map((x,i)=>'<div class="v145-cons-item"><span>'+(i+1)+'</span><div><b>'+escx(x.material||'—')+'</b><small>'+escx(x.brand||'—')+' · '+x.qty+' '+escx(x.unit)+' × OMR '+x.price.toFixed(3)+'</small></div><strong>OMR '+x.cost.toFixed(3)+'</strong></div>').join('')||'<div class="notice">No finalized materials or received paint costs in this period.</div>';openModal('<div class="section-title"><div><h2>'+escx(jc)+'</h2><small>'+escx(vehicle(jc))+' · '+escx(b.label)+'</small></div><div><button class="secondary" onclick="v145OpenConsumablesPerformance()">Back</button> <button class="secondary" onclick="closeModal()">Close</button></div></div><div class="v145-cons-items">'+items+'</div><div class="v123-cost-total">Total Consumables Cost <b>OMR '+total.toFixed(3)+'</b></div>')};
 window.v145OpenConsumablesPerformance=function(){if(!me||me.role!=='Manager')return;const b=expenseBounds(),x=calc(b.from,b.to),by={};expenseRows(x.rows).forEach(r=>{const key=String(r.jc||'');const prev=by[key]||{cost:0,date:0};prev.cost+=r.cost;prev.date=Math.max(prev.date,Number(r.date)||0);by[key]=prev});const list=Object.entries(by).sort((a,c)=>c[1].date-a[1].date||c[0].localeCompare(a[0])).map(([jc,entry],i)=>'<button type="button" class="v145-cons-job" data-jc="'+escx(jc)+'" onclick="v145OpenConsumablesJobCard(this.dataset.jc)"><span>'+(i+1)+'</span><b>'+escx(jc)+'</b><small>'+escx(vehicle(jc))+' · '+escx(entry.date?new Date(entry.date).toLocaleDateString('en-GB',{timeZone:'Asia/Muscat'}):'Date not recorded')+'</small><strong>OMR '+entry.cost.toFixed(3)+'</strong></button>').join('')||'<div class="notice">No finalized materials or received paint costs in this period.</div>';const body='<label class="v145-expense-month">Choose month<input type="month" value="'+escx(b.month)+'" onchange="v145SetExpenseMonth(this.value)"></label><div class="v145-cons-break"><button type="button" class="v145-expense-paint" aria-pressed="'+(expenseCategory==='paint')+'" onclick="v145SetExpenseCategory(\'paint\')"><span>Paint</span><b>OMR '+x.paint.toFixed(3)+'</b><small>View paint job cards →</small></button><button type="button" class="v145-expense-other" aria-pressed="'+(expenseCategory==='other')+'" onclick="v145SetExpenseCategory(\'other\')"><span>Paint Materials</span><b>OMR '+x.other.toFixed(3)+'</b><small>View consumables job cards →</small></button><button type="button" class="v145-expense-total" aria-pressed="'+(expenseCategory==='all')+'" onclick="v145SetExpenseCategory(\'all\')"><span>Total Consumables</span><b>OMR '+x.total.toFixed(3)+'</b><small>View all job cards →</small></button><div><span>Job Cards</span><b>'+Object.keys(by).length+'</b></div></div><p class="small">Paint is counted on receipt date. Returns are deducted on return date. Undated returns require source-date review. Dates use Oman time.</p><h3>'+(expenseCategory==='paint'?'Paint':expenseCategory==='other'?'Paint Materials':'All Consumables')+' · Job Card Expenses</h3><div class="v145-cons-items">'+list+'</div><p><button class="blue" onclick="closeModal();setTimeout(function(){if(typeof consOpenReports===\'function\')consOpenReports()},0)">VIEW FULL REPORT</button></p>';if(typeof openModal==='function')openModal('<div class="section-title"><div><h2>Consumables Cost</h2><small>'+escx(b.label)+' · finalized materials + received paint − returns</small></div><button class="secondary" onclick="closeModal()">Close</button></div>'+body)};
 function apply(){if(!me||me.role!=='Manager')return;const grid=document.querySelector('#managerView .v123-manager-performance .v123-grid');if(!grid)return;let btn=grid.querySelector('.v145-consumables');if(!btn){btn=document.createElement('button');btn.className='v123-perf v145-consumables';btn.onclick=window.v145OpenConsumablesPerformance;grid.appendChild(btn)}const b=bounds(),x=calc(b.from,b.to);btn.innerHTML='<span>Consumables Cost</span><b>OMR '+x.total.toFixed(3)+'</b><small>'+b.label+' · Paint + Paint Materials · '+x.jobs+' job cards</small>';// Materials are already included in Consumables Cost. Keep the Materials detail filter, but do not add a second total card.
    const staleMaterials=grid.querySelectorAll('.v377-materials-consumption');staleMaterials.forEach(node=>node.remove());
   }
 const oldRange=window.v123ManagerPerformanceRange;if(typeof oldRange==='function')window.v123ManagerPerformanceRange=function(v){const r=oldRange.apply(this,arguments);setTimeout(apply,0);return r};
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};window.v145ApplyConsumablesPerformance=apply;
 const s=document.createElement('style');s.id='v145ConsumablesPerformanceStyle';s.textContent='.v377-materials-consumption{--bg:#edf7e9;--edge:#c4e5b8;--fg:#2b6540;--accent:#438e53;order:7;grid-column:span 1}.v377-materials-consumption small{display:block;margin-top:4px;font-size:9px;color:#46634e}.v145-consumables small{display:block;margin-top:4px;font-size:9px;color:#667085}.v145-cons-break{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0}.v145-cons-break>div{padding:12px;border:1px solid #dce5ee;border-radius:12px;background:#f8fafc}.v145-cons-break span,.v145-cons-break b{display:block}.v145-cons-break span{font-size:10px;font-weight:800;color:#667085}.v145-cons-break b{font-size:16px;margin-top:4px;color:#172033}.v145-cons-items{display:grid;gap:5px}.v145-cons-job,.v145-cons-item{display:grid;grid-template-columns:22px 80px minmax(0,1fr) 84px;gap:6px;align-items:center;padding:9px;border:1px solid #dce5ee;border-radius:9px;background:#fff;color:#172033;text-align:left;width:100%;font-size:12px}.v145-cons-job small,.v145-cons-item small{color:#667085;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.v145-cons-job strong,.v145-cons-item strong{text-align:right}.v145-cons-item{grid-template-columns:22px minmax(0,1fr) 84px}.v145-cons-item small{display:block;margin-top:3px}#modal .v145-cons-break>button{padding:14px;border-radius:13px;border:1px solid #dce5ee;text-align:left;min-width:0;margin:0;white-space:normal}#modal .v145-cons-break>.v145-expense-paint{background:#f3e8ff!important;border-color:#c084fc!important;color:#581c87!important}#modal .v145-cons-break>.v145-expense-other{background:#ccfbf1!important;border-color:#2dd4bf!important;color:#115e59!important}#modal .v145-cons-break>.v145-expense-total{background:#dbeafe!important;border-color:#60a5fa!important;color:#1e3a8a!important}#modal .v145-cons-break>button b,#modal .v145-cons-break>button span{color:inherit!important}#modal .v145-cons-break>button small{display:block;font-size:10px;margin-top:8px}#modal .v145-cons-break>button[aria-pressed="true"]{outline:3px solid currentColor;outline-offset:-3px}#modal .v145-cons-break>button:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}#modal .v145-expense-month{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px;background:#f1f5f9;border-radius:10px;margin:12px 0;font-weight:700}#modal .v145-expense-month input{width:auto;max-width:65%;background:#fff;border:1px solid #94a3b8;border-radius:8px;padding:8px}#modal .v145-cons-job{grid-template-columns:22px 65px minmax(0,1fr) 100px;min-height:62px}#modal .v145-cons-job small{white-space:normal}@media(max-width:420px){#modal .v145-cons-job{grid-template-columns:20px minmax(0,1fr) 100px}#modal .v145-cons-job small{grid-column:2;grid-row:2}#modal .v145-cons-job strong{grid-column:3;grid-row:1/3}}';document.head.appendChild(s);
 setTimeout(apply,0);
})();

/* V111 EMPLOYEE PERFORMANCE + SUPERVISOR PAINT + VEHICLE RECOGNITION UI */
(function(){'use strict';
 const style=document.createElement('style');style.id='v111PerformanceUI';style.textContent=
 '.v75s .month-summary .v104-month-progress{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important;margin:12px 0 16px!important}'+
 '.v75s .month-summary .v104-progress{border-radius:18px!important;min-height:92px!important;padding:14px 10px!important;display:flex!important;flex-direction:column!important;justify-content:center!important;box-sizing:border-box!important}'+
 '.v75s .month-summary .v104-progress span{font-size:10px!important;letter-spacing:.055em!important;white-space:normal!important}'+
 '.v75s .month-summary .v104-progress b{font-size:24px!important;line-height:1.08!important;margin-top:7px!important;white-space:normal!important}'+
 '.v111-metric-icon{font-size:21px!important;line-height:1!important;margin-bottom:5px!important}'+
 '@media(max-width:380px){.v75s .month-summary .v104-month-progress{gap:9px!important}.v75s .month-summary .v104-progress{min-height:84px!important;padding:11px 7px!important}.v75s .month-summary .v104-progress b{font-size:20px!important}}';
 document.head.appendChild(style);
 const previousRender=window.render;
 window.render=function(){const out=typeof previousRender==='function'?previousRender.apply(this,arguments):undefined;setTimeout(()=>{if(!me||me.role!=='Employee')return;const row=document.querySelector('#employeeView .v104-month-progress');if(!row)return;const x=typeof window.incentiveFor==='function'?window.incentiveFor(me.id):null;if(!x)return;const values=[['target','🎯','TARGET HOURS',x.target],['achieved','🏆','ACHIEVED HOURS',x.achieved??x.eligible],['excess','⏱','EXCESS HOURS',x.excess],['incentive','⭐','INCENTIVE',x.incentive]];row.innerHTML=values.map(v=>'<div class="v104-progress '+v[0]+'"><i class="v111-metric-icon">'+v[1]+'</i><span>'+v[2]+'</span><b>'+fmt(Math.max(0,+v[3]||0))+'</b></div>').join('')},0);return out};
 window.v111PerformanceUI=true;
})();


/* V117 EMPLOYEE ACHIEVED / INCENTIVE PROGRESS — left-to-right fill and read-only detail windows. */
(function(){'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const fm=v=>typeof window.fmt==='function'?window.fmt(Math.max(0,+v||0)):((Math.floor((+v||0)/60))+'h '+String(Math.round((+v||0)%60)).padStart(2,'0')+'m');
 const css=document.createElement('style');css.textContent=
 '#employeeView .v104-progress.v117-fill{position:relative!important;overflow:hidden!important;isolation:isolate;cursor:pointer!important}'+
 '#employeeView .v104-progress.v117-fill:before{content:"";position:absolute;z-index:-1;left:0;top:0;bottom:0;width:var(--v117-fill,0%);transition:width .65s ease;border-radius:inherit;pointer-events:none}'+
 '#employeeView .v104-progress.achieved.v117-fill:before{background:rgba(34,197,94,.24)}'+
 '#employeeView .v104-progress.incentive.v117-fill:before{background:rgba(250,204,21,.28)}'+
 '#employeeView .v104-progress.v117-fill span,#employeeView .v104-progress.v117-fill b,#employeeView .v104-progress.v117-fill i{position:relative;z-index:1}';
 document.head.appendChild(css);
 function current(){return me&&typeof window.incentiveFor==='function'?window.incentiveFor(me.id):null}
 window.v117OpenAchievedDetails=function(){
   const x=current();if(!x)return;
   const now=new Date(),mf=new Date(now.getFullYear(),now.getMonth(),1).getTime(),mt=new Date(now.getFullYear(),now.getMonth()+1,1).getTime();
   const rows=(state.assign||[]).filter(a=>a&&!a.cancelled&&String(a.emp)===String(me.id)&&((a.assignedAt||a.completedAt||0)<mt)&&((a.completedAt||Date.now())>=mf)).map(a=>{
     const normal=typeof window.v107AssignmentNormal==='function'?window.v107AssignmentNormal(a,mf,mt):(typeof actual==='function'?actual(a):0);
     const metric=typeof window.v107AchievementFor==='function'?window.v107AchievementFor(a,mf,mt):null;let achieved=metric?metric.achieved:(a.job==='ID001'?Math.max(0,normal):(a.completedAt?Math.max(0,Math.min(Math.max(0,+a.suggested||0),2*Math.max(0,+a.suggested||0)-normal)):Math.max(0,normal)));
     return {a,normal,achieved};
   }).filter(r=>r.achieved>0);
   const body='<div class="section-title"><h2>🏆 Achieved Hours</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
    '<div class="notice"><b>Target: '+fm(x.target)+'</b> &nbsp; Achieved: <b>'+fm(x.achieved??x.eligible)+'</b></div>'+
    (rows.length?'<div style="overflow:auto"><table><tr><th>Job Card</th><th>Suggested</th><th>Actual Normal</th><th>Achieved</th></tr>'+rows.map(r=>'<tr><td><b>'+esc(r.a.job)+'</b></td><td>'+fm(r.a.suggested)+'</td><td>'+fm(r.normal)+'</td><td><b>'+fm(r.achieved)+'</b></td></tr>').join('')+'</table></div>':'<div class="notice">No achieved-hour entries this month.</div>');
   if(typeof openModal==='function')openModal(body);
 };
 window.v117OpenIncentiveDetails=function(){
   const x=current();if(!x)return;
   const grossOver=Math.max(0,(+(x.achieved??x.eligible)||0)-(+x.target||0)),penalty=Math.max(0,+x.repeat||0),over=Math.max(0,grossOver-penalty);
   const body='<div class="section-title"><h2>⭐ Incentive Hours</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
    '<div class="report-summary"><div class="notice"><b>Target</b><br>'+fm(x.target)+'</div><div class="notice"><b>Achieved</b><br>'+fm(x.achieved??x.eligible)+'</div><div class="notice"><b>Beyond Target After Repeat Penalty</b><br>'+fm(over)+'</div><div class="notice"><b>Repeat Penalty</b><br>'+fm(penalty)+'</div><div class="notice"><b>Incentive</b><br>'+fm(x.incentive)+'</div></div>';
   if(typeof openModal==='function')openModal(body);
 };
 function apply(){
   if(!me||me.role!=='Employee')return;const row=document.querySelector('#employeeView .v104-month-progress');if(!row)return;const x=current();if(!x)return;
   const achieved=Math.max(0,+(x.achieved??x.eligible)||0),target=Math.max(0,+x.target||0),inc=Math.max(0,+x.incentive||0);
   const ap=target>0?Math.min(100,achieved/target*100):0;
   const ip=achieved>target&&inc>0&&target>0?Math.min(100,inc/target*100):0;
   const ac=row.querySelector('.achieved'),ic=row.querySelector('.incentive');
   if(ac){ac.classList.add('v117-fill');ac.style.setProperty('--v117-fill',ap.toFixed(2)+'%');ac.onclick=window.v117OpenAchievedDetails;ac.title='Tap to view achieved-hour details'}
   if(ic){ic.classList.add('v117-fill');ic.style.setProperty('--v117-fill',ip.toFixed(2)+'%');ic.onclick=window.v117OpenIncentiveDetails;ic.title='Tap to view incentive-hour details'}
 }
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 window.v117EmployeeProgressDetails=true;
})();

/* V115 MONTHLY INCENTIVE — month-controlled Manager/Supervisor read-only report and exports. */
(function(){'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[ch]));
 const fm=v=>typeof window.fmt==='function'?window.fmt(Math.max(0,+v||0)):Math.floor((+v||0)/60)+'h '+String(Math.round((+v||0)%60)).padStart(2,'0')+'m';
 const monthNow=()=>new Date(Date.now()+14400000).toISOString().slice(0,7);
 let month=monthNow();
 const valid=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
 const rows=()=>{
   // Noon on the 15th in Oman avoids timezone rollover when choosing the reporting month.
   const ts=Date.parse(month+'-15T12:00:00+04:00');
   return (users||[]).filter(u=>u&&u.role==='Employee').map(u=>{
     const x=typeof window.incentiveFor==='function'?window.incentiveFor(u.id,ts):null;
     return {u,x:x||{target:0,achieved:0,excess:0,repeat:0,incentive:0}};
   }).sort((a,b)=>(Number(b.x.achieved??b.x.eligible)||0)-(Number(a.x.achieved??a.x.eligible)||0)||String(a.u.name||'').localeCompare(String(b.u.name||'')));
 };
 const columns=['Employee','Department','Target','Achieved','Excess','Repeat Penalty','Incentive'];
 const values=r=>[r.u.name||r.u.id,r.u.department||'',fm(r.x.target),fm(r.x.achieved??r.x.eligible),fm(r.x.excess),fm(r.x.repeat),fm(r.x.incentive)];
 const table=rr=>'<table><thead><tr>'+columns.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
   rr.map(r=>'<tr>'+values(r).map((v,i)=>'<td>'+ (i===0||i===6?'<b>'+esc(v)+'</b>':esc(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const report=()=>'<h2>Monthly Incentive — '+esc(month)+'</h2><p>Employees sorted by achieved hours · Highest first</p>'+table(rows());
 function render(){
   const body='<div class="section-title"><h2>⭐ Monthly Incentive</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="ins-incentive-tools" style="display:flex;flex-wrap:wrap;align-items:end;gap:10px;margin:12px 0">'+
     '<label>Report Month<input id="v115IncentiveMonth" type="month" value="'+esc(month)+'" onchange="v115IncentiveMonth(this.value)"></label>'+
     '<button type="button" onclick="v115IncentiveExport(\'print\')">Print</button>'+
     '<button type="button" onclick="v115IncentiveExport(\'pdf\')">PDF</button>'+
     '<button type="button" onclick="v115IncentiveExport(\'excel\')">Excel</button></div>'+
     '<p class="small muted">Employees sorted by achieved hours · Highest first · '+esc(month)+'</p><div style="overflow:auto">'+table(rows())+'</div>';
   if(typeof openModal==='function')return openModal(body);
   if(typeof showSupervisorModal==='function')return showSupervisorModal('Monthly Incentive',body);
 }
 window.openIncentiveList=function(){
   if(!me||!['Manager','Supervisor'].includes(me.role))return;
   month=monthNow();render();
 };
 window.v115IncentiveMonth=function(m){if(!valid(m))return;month=m;render();};
 window.v115IncentiveExport=function(kind){
   if(!me||!['Manager','Supervisor'].includes(me.role))return;
   if(kind==='excel'){
     const csv=[columns,...rows().map(values)].map(a=>a.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
     const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
     const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ZUKAIT_Monthly_Incentive_'+month+'.csv';
     document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
   }
   if(kind!=='pdf'&&kind!=='print')return;
   const popup=window.open('','_blank');if(!popup){alert('Enable pop-ups to print or save the report as PDF.');return;}
   popup.document.write('<!doctype html><html><head><title>ZUKAIT Monthly Incentive '+esc(month)+'</title><style>body{font:13px Arial;margin:24px;color:#14243b}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:8px;text-align:left}th{background:#e9eef5}@page{size:A4 landscape;margin:12mm}</style></head><body>'+report()+'</body></html>');
   popup.document.close();popup.focus();popup.print();
   // PDF uses the browser's Save as PDF destination; Print sends to the chosen printer.
 };
 window.v115SupervisorIncentiveWindow=true;
})();

/* V116 RETIRED — Supervisor header ownership consolidated into V91 + V128. */

/* V113 NORMAL ASSIGNMENT SAFETY — neutral Technician placeholder must never create a blank employee assignment. */
(function(){'use strict';
 const H='ID001',previous=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes){
   if(no!==H&&!String(emp||'').trim()){
     const msg='Select a technician before assigning the Job Card.';
     return typeof window.v74Msg==='function'?window.v74Msg(msg,'Assign Job Card'):alert(msg);
   }
   return typeof previous==='function'?previous.apply(this,arguments):undefined;
 };
 window.v113NormalAssignmentEmployeeGuard=true;
})();

/* V112 Supervisor assignment UX authority */
(function(){
 'use strict';
 const HOLD='ID001';
 const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 function techPlaceholder(sel){
   if(!sel)return;
   let p=Array.from(sel.options).find(o=>o.value==='');
   if(!p){p=document.createElement('option');p.value='';p.textContent='Technicians';sel.insertBefore(p,sel.firstChild)}
   p.textContent='Technicians';p.disabled=true;p.selected=true;sel.value='';
 }
 function normalJobSelect(sel){
   if(!sel||sel.tagName!=='SELECT')return;
   Array.from(sel.options).forEach(o=>{if(String(o.value||o.textContent).trim().toUpperCase()===HOLD)o.remove()});
 }
 window.v112OpenID001Quick=function(){
   const t=Date.now();
   if(typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t))
     return typeof window.v74Msg==='function'?window.v74Msg('ID001 is available only on workshop working days. Friday and public holidays are excluded.','ID001 · Without Job Card'):alert('ID001 is unavailable on Friday and public holidays.');
   if(typeof window.v75IsID001DutyTime==='function'&&!window.v75IsID001DutyTime(t))
     return typeof window.v74Msg==='function'?window.v74Msg('ID001 can be assigned during duty hours: 08:00–13:00 and 15:00–19:00 Oman time. Work pauses at the duty boundary.','ID001 · Without Job Card'):alert('ID001 is available during duty hours only.');
   let eligible=typeof window.v75IdealAvailableEmployees==='function'?window.v75IdealAvailableEmployees():(users||[]).filter(u=>u&&u.role==='Employee');
   const unavailable=!eligible.length?(typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t)?'ID001 is unavailable on Friday and public holidays.':typeof window.v75IsID001DutyTime==='function'&&!window.v75IsID001DutyTime(t)?'Outside duty hours. ID001 can be assigned from 08:00–13:00 and 15:00–19:00.':'No technician is currently available. Check active work, open Job Cards, existing ID001 assignments and leave.') : '';
   let opts='<option value="" selected disabled>Select Technician</option>'+eligible.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+' · '+esc(u.department||'Technician')+'</option>').join('');
   if(unavailable)opts='<option value="" selected disabled>No technician available</option>';
   let body='<div class="v74-d v112-id001-dialog"><h2>◷ ID001 · IDEAL TIME</h2><div class="notice">'+(unavailable?esc(unavailable):'Assign common Ideal Time quickly. Worked time is recorded automatically from START to STOP.')+'</div><label>Assign Staff<br><select id="v112IdealEmp" class="tech-select">'+opts+'</select></label><div class="notice">Without Job Card / General Waiting: leave registration blank and enter the reason below.</div><label>Vehicle Registration (optional)<br><input id="v112IdealReg" maxlength="40" autocomplete="off" placeholder="Leave blank for No Work" oninput="v112ID001VehicleFields()"></label><div id="v112IdealVehicleFields" class="hidden"><label>Vehicle Make / Model<br><input id="v112IdealVehicle" maxlength="120" placeholder="e.g. Toyota Land Cruiser"></label></div><label>Reason (optional)<br><input id="v112IdealReason" maxlength="240" placeholder="Waiting for job / inspection / checking"></label><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="blue" onclick="v112AssignID001()">ASSIGN</button></div></div>';
   openModal(body);
 };
 window.v112ID001VehicleFields=function(){const reg=String(document.getElementById('v112IdealReg')?.value||'').trim(),box=document.getElementById('v112IdealVehicleFields');if(box)box.classList.toggle('hidden',!reg)};
 window.v112AssignID001=function(){
   let emp=document.getElementById('v112IdealEmp')?.value||'';
   if(!emp)return typeof window.v74Msg==='function'?window.v74Msg('Select a technician.','ID001 Ideal Time'):alert('Select a technician.');
   const reg=String(document.getElementById('v112IdealReg')?.value||'').trim().slice(0,40);
   const vehicle=reg?String(document.getElementById('v112IdealVehicle')?.value||'').trim().slice(0,120):'';
   const reason=String(document.getElementById('v112IdealReason')?.value||'').trim().slice(0,240);
   const assigned=window.assignJobCore(HOLD,emp,0,reason,reg,vehicle);
   if(assigned&&assigned.job===HOLD){assigned.idealRegistration=reg;assigned.idealRegistrationKey=window.zukaitRegistration?.key?.(reg)||'';assigned.idealVehicle=vehicle;save()}
   if(assigned&&assigned.job===HOLD)try{closeModal()}catch(_){}
   return assigned;
 };
 function apply(){
   if(!me||me.role!=='Supervisor')return;
   const root=document.getElementById('supervisorView');if(!root)return;
   techPlaceholder(root.querySelector('#se'));techPlaceholder(root.querySelector('#se2'));
   normalJobSelect(root.querySelector('#sj'));
   const cards=[...root.querySelectorAll('.card')];
   const assign=cards.find(x=>/Assign\s*\/\s*Update Job Card/i.test(x.querySelector('h3')?.textContent||''));
   if(!assign)return;
   let grid=assign.querySelector('.v112-assign-grid');
   if(!grid){
     grid=document.createElement('div');grid.className='v112-assign-grid';
     const movable=[...assign.children].filter(x=>x.tagName!=='H3'&&!x.classList.contains('section-title'));
     movable.forEach(x=>grid.appendChild(x));assign.appendChild(grid);
   }
   // Keep ID001 as its own prominent control, never inside Assign / Update Job Card.
   grid.querySelectorAll('#v112ID001Quick').forEach(x=>x.remove());
   let box=root.querySelector('#v109ID001Standalone');
   if(!box){box=document.createElement('section');box.id='v109ID001Standalone';box.className='card v109-id001-standalone';box.innerHTML='<button id="v109ID001Button" type="button"><b>◷ ID001</b><span>IDEAL TIME</span><small>ASSIGN ID001</small></button>';const btn=box.querySelector('button');btn.onclick=window.v112OpenID001Quick;assign.insertAdjacentElement('afterend',box)}
 }
 const style=document.createElement('style');
 style.textContent='.v113-spray{display:inline-flex;align-items:center;gap:1px;font-size:17px;transform:rotate(-8deg)}.v113-spray i{font-style:normal;font-size:10px;letter-spacing:-1px}#supervisorView .quick-entry{position:relative}.v112-assign-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important;align-items:stretch}.v109-id001-standalone{padding:10px!important}.v109-id001-standalone #v109ID001Button{width:100%;min-height:96px;margin:0;padding:14px 18px;border:1px solid rgba(80,140,255,.40);border-radius:15px;background:rgba(80,140,255,.12);color:#163b68;cursor:pointer;text-align:center}.v109-id001-standalone #v109ID001Button b,.v109-id001-standalone #v109ID001Button span,.v109-id001-standalone #v109ID001Button small{display:block}.v109-id001-standalone #v109ID001Button b{font-size:24px;font-weight:950;line-height:1.1}.v109-id001-standalone #v109ID001Button span{font-size:14px;font-weight:900;letter-spacing:.8px;margin-top:5px}.v109-id001-standalone #v109ID001Button small{font-size:11px;font-weight:800;margin-top:5px;opacity:.78}.v112-id001-dialog label{display:block;margin-top:12px}';
 document.head.appendChild(style);
 const prior=window.render;
 window.render=function(){const r=typeof prior==='function'?prior.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 setTimeout(apply,0);
 window.v112SupervisorAssignmentUX=true;
})();


/* V119 SUPERVISOR UI AUTHORITY — final mobile layout, no duplicate controls. */
(function(){'use strict';
 window.v119OpenAssignedJobs=function(){const el=document.getElementById('assignedRows');if(typeof window.openSupervisorAssignedWindow==='function')return window.openSupervisorAssignedWindow();if(el){el.scrollIntoView({behavior:'smooth',block:'start'});return}if(typeof window.openSupervisorJobCardList==='function')return window.openSupervisorJobCardList()};
 window.assignJobExisting=function(){
   const no=document.getElementById('sj')?.value?.trim()?.toUpperCase()||'';
   const emp=document.getElementById('se2')?.value||'';
   const minutes=typeof parseWorkMinutes==='function'?parseWorkMinutes(document.getElementById('st2')?.value||''):NaN;
   if(!no||!job(no))return alert('Select a valid Job Card.');
   if(!emp||user(emp)?.role!=='Employee')return alert('Select a valid technician.');
   if(!Number.isFinite(minutes)||minutes<1)return alert('Enter valid allocated time.');
   const cloud=window.zukaitCloud;
   if(no==='ID001'||me?.role!=='Supervisor'||!cloud?.supervisorRowAllocation)return window.assignJobCore(no,emp,minutes);
   const open=(state.assign||[]).find(a=>a&&a.job===no&&a.emp===emp&&!a.cancelled&&!a.rework&&!a.completed);
   const notify=message=>typeof window.v74Msg==='function'?window.v74Msg(message,'Assign Job Card'):alert(message);
   return cloud.allocateExistingJob(no,emp,minutes,open).then(result=>{
     notify(result.refreshPending?'Assignment saved. Refresh pending.':'Assignment saved.');
     return result;
   }).catch(error=>notify('Assignment save could not be confirmed ('+(error.code||error.message)+').'));
 };
 const baseAssignCore=window.assignJobCore;window.assignJobCore=function(no,emp,s,reason){no=String(no||'').trim().toUpperCase();emp=String(emp||'').trim();if(no==='ID001')return typeof baseAssignCore==='function'?baseAssignCore(no,emp,s,reason):undefined;if(!no||!job(no))return alert('Select a valid Job Card.');const u=user(emp);if(!emp||!u||u.role!=='Employee')return alert('Select a valid technician.');if(!Number.isFinite(s)||s<1)return alert('Enter valid allocated time.');return typeof baseAssignCore==='function'?baseAssignCore(no,emp,s):undefined};
 const baseCreate=window.createAndAssignJob;window.createAndAssignJob=function(){const no=document.getElementById('newNo')?.value.trim().toUpperCase()||'',v=document.getElementById('newVehicle')?.value.trim()||'',yr=window.zukaitReadVehicleYear?window.zukaitReadVehicleYear('newYear'):{ok:true,value:document.getElementById('newYear')?.value.trim()||''},year=yr.value,reg=document.getElementById('newReg')?.value.trim().toUpperCase()||'',emp=document.getElementById('se')?.value||'',s=typeof parseWorkMinutes==='function'?parseWorkMinutes(document.getElementById('st')?.value||''):NaN;if(!no||!v||!year||!reg||!emp||!user(emp)||user(emp).role!=='Employee'||!Number.isFinite(s)||s<1)return alert('Enter Job Card, Make / Model, Vehicle Year, Registration Number, technician and valid time.');if(!yr.ok)return alert('Enter a valid 4-digit Vehicle Year.');if(job(no))return alert('Job Card Number already exists.');const detectedBrand=(window.v131VehicleBrandAuthority&&typeof window.v131VehicleBrandAuthority.infer==='function')?window.v131VehicleBrandAuthority.infer(v):'';state.jobs.push({no,vehicle:v,year:year,reg:reg,brand:detectedBrand,status:'Open',createdBy:me.id,createdAt:now()});const a=window.assignJobCore(no,emp,s);if(!a){state.jobs=state.jobs.filter(j=>j&&j.no!==no);return}setLastAction('Created and assigned '+no+' to '+user(emp).name);save();render()};
 function apply(){
  if(!me||me.role!=='Supervisor')return;
  const root=document.getElementById('supervisorView');if(!root)return;root.dataset.supervisorUi='v119-authoritative';const legacyID=root.querySelector('#v753ID001Dashboard');if(legacyID)legacyID.remove();
  [...root.querySelectorAll('.v91-role-identity')].slice(1).forEach(x=>x.remove());
  const top=root.querySelector('.v92-supervisor-top');if(top){[...top.children].slice(2).forEach(x=>x.remove());const inc=top.querySelector('.v104-incentive-top,.v92-available-card,.v118-incentive');if(inc){inc.classList.add('v119-incentive');inc.innerHTML='<span class="v92-top-icon">⭐</span><span><b>INCENTIVE</b><small>Target · Achieved · Incentive</small></span><strong>›</strong>';inc.onclick=()=>window.openIncentiveList()}}
  const quick=root.querySelector('.quick-entry');if(quick){quick.querySelectorAll('p.muted,.time-hint').forEach(x=>x.remove());const g=quick.querySelector('.grid');if(g){g.classList.add('v119-grid');const no=g.querySelector('#newNo')?.closest('label'),veh=g.querySelector('#newVehicle')?.closest('label'),reg=g.querySelector('#newReg')?.closest('label'),tech=g.querySelector('#se')?.closest('label'),time=g.querySelector('#st')?.closest('label');let year=g.querySelector('#newYear')?.closest('label');if(!year&&veh){year=document.createElement('label');year.className='v109-vehicle-year';year.innerHTML='📅 Vehicle Year <br><input id="newYear" inputmode="numeric" maxlength="4">';veh.insertAdjacentElement('afterend',year)}const a=[no,veh,year,reg,tech,time,quick.querySelector('.v107-create-assign,button[onclick*="createAndAssignJob"]')].filter(Boolean);const names=['📋 Job Card ','🚗 Vehicle / Make ','📅 Vehicle Year ','🔢 Registration Number ','👨‍🔧 Technician ','⏱ Time '];a.slice(0,6).forEach((x,n)=>{x.childNodes[0].textContent=names[n]});if(a[6]){a[6].classList.add('v119-primary');a[6].innerHTML='✓ Create Job + Assign'}a.forEach(x=>g.appendChild(x))}}
  // Assign / Update layout is owned by the authoritative Supervisor renderer (V140 root correction).
  root.querySelectorAll('.v118-action-grid,.v84-action-grid').forEach(x=>x.remove());let old=[...root.querySelectorAll('details.card')].find(x=>/Additional Action History/i.test(x.textContent||''));if(old)old.remove();let s=root.querySelector('#v119Actions');if(!s){s=document.createElement('section');s.id='v119Actions';s.className='card v119-actions'}const glance=[...root.querySelectorAll('.card')].find(x=>/Today at a Glance/i.test(x.querySelector('h3')?.textContent||''));if(glance&&glance.parentNode){if(glance.previousElementSibling!==s)glance.parentNode.insertBefore(s,glance)}else if(!s.isConnected)root.appendChild(s);s.innerHTML='<div class="v119-actions-grid"><button onclick="openSupervisorJobCardList()">📋<b>Job Card List</b><small>View job card details</small></button><button onclick="v119OpenAssignedJobs()">🗂<b>Assigned Job Cards</b><small>View active assignments</small></button><button onclick="manualAdditionalTime()">⏱<b>Additional Time</b><small>Add allocated time</small></button></div><button class="v119-history-open" onclick="v109OpenAdditionalActionHistory()"><span>🕘</span><b>Additional Action History</b><small>Time changes · Employee changes · Reopen · Repeat Work</small><strong>›</strong></button>';
  [...root.querySelectorAll('.card')].filter(x=>x!==s&&/^(Job Card Details|Assigned Job Cards|Additional Time)$/i.test((x.querySelector('h3')?.textContent||'').trim())).forEach(x=>x.remove());
 }
 const s=document.createElement('style');s.id='v119SupervisorStyle';s.textContent='#supervisorView .v119-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:11px!important;align-items:stretch!important}#supervisorView .v119-grid>*{min-width:0!important;width:100%!important;box-sizing:border-box!important;margin:0!important}#supervisorView .v119-grid label{font-size:12px!important;font-weight:850!important;color:#26384b!important}#supervisorView .v119-grid input,#supervisorView .v119-grid select{width:100%!important;min-height:45px!important;margin-top:5px!important;border-radius:11px!important;background:#fff!important}#supervisorView .v119-primary{min-height:68px!important;border-radius:13px!important;font-weight:900!important;font-size:13px!important;align-self:end!important;background:linear-gradient(135deg,#2563eb,#1747a6)!important;box-shadow:0 6px 14px #2563eb33!important}#supervisorView .v119-id{min-height:76px!important;border-radius:13px!important;border:1px solid #b9d2f2!important;background:linear-gradient(145deg,#f2f8ff,#e6f1ff)!important;color:#163b68!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:3px!important}#supervisorView .v119-id b{font-size:13px!important}#supervisorView .v119-id small{font-size:9px!important;opacity:.72!important}#supervisorView .v119-incentive b{font-size:13px!important}#supervisorView .v119-actions{padding:14px!important;border-radius:16px!important}#supervisorView .v119-history-open{width:100%!important;min-height:62px!important;margin:12px 0 0!important;padding:10px 12px!important;border-radius:13px!important;border:1px solid #dce5ee!important;background:#f8fafc!important;color:#23354a!important;display:grid!important;grid-template-columns:auto 1fr auto!important;grid-template-rows:auto auto!important;column-gap:9px!important;text-align:left!important;align-items:center!important}#supervisorView .v119-history-open>span{grid-row:1/3!important;font-size:21px!important}#supervisorView .v119-history-open>b{font-size:13px!important;font-weight:950!important}#supervisorView .v119-history-open>small{font-size:9px!important;font-weight:700!important;opacity:.72!important}#supervisorView .v119-history-open>strong{grid-column:3!important;grid-row:1/3!important;font-size:20px!important}#supervisorView .v119-actions-grid{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:9px!important}#supervisorView .v119-actions-grid button{min-width:0!important;min-height:112px!important;margin:0!important;padding:12px 7px!important;border-radius:14px!important;background:#f8fafc!important;color:#23354a!important;border:1px solid #dce5ee!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:7px!important;font-size:25px!important;font-weight:900!important}#supervisorView .v119-actions-grid b{font-size:13px!important;line-height:1.2!important;font-weight:950!important;text-align:center!important}#supervisorView .v119-actions-grid small{font-size:10px!important;line-height:1.25!important;font-weight:700!important;opacity:.78!important;text-align:center!important}@media(max-width:370px){#supervisorView .v119-grid{gap:8px!important}#supervisorView .v119-actions-grid{gap:6px!important}}';document.head.appendChild(s);
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};setTimeout(apply,0);window.v119SupervisorUIAuthority=true;
})();

/* V109 SUPERVISOR ADDITIONAL ACTION HISTORY — unified audit viewer. */
(function(){'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const uname=id=>{try{return (user(id)||{}).name||id||'—'}catch(_){return id||'—'}};
 const stamp=t=>{try{return new Date(+t||Date.now()).toLocaleString()}catch(_){return'—'}};
 const ftime=m=>{try{return typeof fmt==='function'?fmt(+m||0):Math.round(+m||0)+' min'}catch(_){return Math.round(+m||0)+' min'}};
 window.v109OpenAdditionalActionHistory=function(){
  if(!me||!['Supervisor','Manager'].includes(me.role))return;
  const rows=[];
  (state.additionalActions||[]).forEach(x=>{let detail=(x.minutes?'Added '+ftime(x.minutes):'Time updated')+(x.source?' · '+x.source:'');if(x.source==='Time Management'){const op=x.command?.operation;detail=(op==='SPLIT'?'Transferred '+ftime(x.changedMinutes)+' from '+uname(x.emp)+' to '+uname(x.targetEmp):op==='REDUCE'?'Reduced '+ftime(x.changedMinutes):'Added '+ftime(x.changedMinutes))+' · '+ftime(x.oldSuggested)+' → '+ftime(x.newSuggested)+(op==='SPLIT'?' · '+uname(x.targetEmp)+': '+ftime(x.targetOldSuggested)+' → '+ftime(x.targetNewSuggested):'')+' · Reason: '+String(x.reason||'');}rows.push({at:x.at,type:x.type||'Additional Time',job:x.job,emp:x.emp,detail,by:x.by})});
  (state.suggestedEdits||[]).forEach(x=>{if(x.source==='Time Management'||String(x.source||'').toLowerCase().includes('additional'))return;rows.push({at:x.at,type:'Allocated Time Changed',job:x.job,emp:x.emp,detail:ftime(x.old)+' → '+ftime(x.newValue),by:x.by})});
  (state.reopenLogs||[]).forEach(x=>rows.push({at:x.at,type:'Job Reopened',job:x.job,emp:x.emp,detail:'Same assignment reopened · Allocated '+ftime(x.suggested),by:x.by}));
  (state.reworkLogs||[]).forEach(x=>rows.push({at:x.at,type:'Repeat Work',job:x.job,emp:x.emp,detail:'Repeat employee: '+uname(x.emp)+' · Mistake employee: '+uname(x.mistakeEmp)+(x.reason?' · '+x.reason:''),by:x.by}));
  (state.reassignLogs||state.employeeChangeLogs||[]).forEach(x=>rows.push({at:x.at||x.changedAt,type:'Employee Changed',job:x.job||x.jobNo,emp:x.newEmp||x.emp,detail:'Employee changed'+(x.oldEmp?' from '+uname(x.oldEmp):'')+(x.newEmp?' to '+uname(x.newEmp):''),by:x.by||x.changedBy}));
  rows.sort((a,b)=>(+b.at||0)-(+a.at||0));
  const body=rows.length?'<div class="v109-history-list">'+rows.map(x=>'<div class="v109-history-row"><div><b>'+esc(x.type)+'</b><small>'+esc(stamp(x.at))+'</small></div><div><strong>'+esc(x.job||'—')+'</strong><span>'+esc(uname(x.emp))+'</span></div><p>'+esc(x.detail||'')+'</p><small>Supervisor: '+esc(uname(x.by))+'</small></div>').join('')+'</div>':'<div class="notice">No additional supervisor actions recorded yet.</div>';
  const html='<div class="section-title"><h2>🕘 Additional Action History</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="notice">Additional time, allocated-time changes, employee changes, reopened work and Repeat Work are shown here.</div>'+body;
  if(typeof openModal==='function')return openModal(html);
  if(typeof showSupervisorModal==='function')return showSupervisorModal('Additional Action History',html);
 };
 const s=document.createElement('style');s.id='v109AdditionalHistoryStyle';s.textContent='.v109-history-list{display:grid;gap:9px}.v109-history-list{counter-reset:v109hist;display:grid;gap:4px}.v109-history-row{counter-increment:v109hist;position:relative;padding:6px 7px 6px 34px;border:1px solid #dce5ee;border-radius:9px;background:#f8fafc;box-shadow:0 1px 4px #17304d0d}.v109-history-row:before{content:counter(v109hist);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.v109-history-row>div{display:flex;justify-content:space-between;gap:6px}.v109-history-row b{font-size:11px}.v109-history-row strong{font-size:10px}.v109-history-row span,.v109-history-row small{font-size:9px;color:#62748a}.v109-history-row p{margin:4px 0;font-size:9px;line-height:1.35;color:#34485d}';document.head.appendChild(s);
 window.v109AdditionalActionHistory=true;
})();

/* V126 RETIRED — Assign / Update layout moved into the authoritative Supervisor renderer. */

/* V127 RETIRED — Supervisor header ownership consolidated into V91 + V128. */

/* V128 SUPERVISOR SURFACE LOCK — source-level guard against legacy header/layout resurrection. */
(function(){'use strict';
 function apply(){
  if(!me||me.role!=='Supervisor')return;const root=document.getElementById('supervisorView');if(!root)return;
  const gh=document.getElementById('globalBrandHeader'),lh=document.getElementById('legacyAppHeader');[gh,lh].filter(Boolean).forEach(x=>{x.classList.add('hidden');x.style.setProperty('display','none','important')});
  const ids=[...root.querySelectorAll('.v91-role-identity')];ids.slice(1).forEach(x=>x.remove());
  const keep=ids[0];if(keep){keep.classList.add('v128-header');const top=root.querySelector('.v92-supervisor-top');if(top&&keep.nextElementSibling!==top)root.insertBefore(keep,top)}
  // Assign / Update layout is owned by the authoritative Supervisor renderer; V128 guards header/surface only.
 }
 const s=document.createElement('style');s.id='v128SupervisorSurfaceStyle';s.textContent='#globalBrandHeader.v128-supervisor-hide,#legacyAppHeader.v128-supervisor-hide{display:none!important}';document.head.appendChild(s);
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};setTimeout(apply,0);window.v128SupervisorSurfaceLock=true;
})();

/* V129 EMPLOYEE MONTHLY LIQUID GLASS — larger readable seven KPI capsules. */
(()=>{const s=document.createElement('style');s.id='v129EmployeeMonthlyGlass';s.textContent=`
.v75s .month-summary .v81-month-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important;padding:10px 0 4px!important}
.v75s .month-summary .v81-month-orb{position:relative!important;overflow:hidden!important;isolation:isolate!important;width:100%!important;min-height:88px!important;border-radius:28px!important;padding:15px 14px!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;border:1px solid rgba(255,255,255,.72)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.95),inset 0 -1px 0 rgba(255,255,255,.22),0 10px 24px rgba(31,41,55,.12)!important;backdrop-filter:blur(16px) saturate(145%)!important;-webkit-backdrop-filter:blur(16px) saturate(145%)!important}
.v75s .month-summary .v81-month-orb:before{content:''!important;display:block!important;position:absolute!important;inset:0!important;z-index:-1!important;background:linear-gradient(145deg,rgba(255,255,255,.64),rgba(255,255,255,.12))!important;pointer-events:none!important}
.v75s .month-summary .v81-month-orb:after{content:''!important;display:block!important;position:absolute!important;left:12%!important;right:12%!important;top:7px!important;height:24px!important;border-radius:999px!important;background:linear-gradient(180deg,rgba(255,255,255,.65),rgba(255,255,255,0))!important;filter:blur(1px)!important;pointer-events:none!important}
.v75s .month-summary .v81-month-orb b{font-size:22px!important;line-height:1.05!important;font-weight:900!important;letter-spacing:-.02em!important;margin:0!important;color:#172033!important;text-shadow:0 1px 0 rgba(255,255,255,.7)!important}
.v75s .month-summary .v81-month-orb span{font-size:11px!important;line-height:1.18!important;font-weight:850!important;letter-spacing:.025em!important;margin-top:7px!important;color:#344054!important;white-space:normal!important;text-align:center!important}
.v75s .month-summary #v81-m1{background:linear-gradient(135deg,rgba(219,234,254,.88),rgba(239,246,255,.58))!important}
.v75s .month-summary #v81-m2{background:linear-gradient(135deg,rgba(209,250,229,.88),rgba(236,253,245,.58))!important}
.v75s .month-summary #v81-m3{background:linear-gradient(135deg,rgba(224,231,255,.88),rgba(238,242,255,.58))!important}
.v75s .month-summary #v81-m4{background:linear-gradient(135deg,rgba(207,250,254,.88),rgba(236,254,255,.58))!important}
.v75s .month-summary #v81-m5{background:linear-gradient(135deg,rgba(254,243,199,.90),rgba(255,251,235,.60))!important}
.v75s .month-summary #v81-m6{background:linear-gradient(135deg,rgba(243,232,255,.90),rgba(250,245,255,.60))!important}
.v75s .month-summary #v81-m7{background:linear-gradient(135deg,rgba(255,228,230,.90),rgba(255,241,242,.60))!important}
.v75s .month-summary .v81-month-orb:last-child:nth-child(odd){grid-column:1/-1!important;max-width:calc(50% - 6px)!important;justify-self:center!important}
@media(max-width:380px){.v75s .month-summary .v81-month-grid{gap:9px!important}.v75s .month-summary .v81-month-orb{min-height:80px!important;border-radius:24px!important;padding:12px 9px!important}.v75s .month-summary .v81-month-orb b{font-size:20px!important}.v75s .month-summary .v81-month-orb span{font-size:10px!important}}
`;document.head.appendChild(s);window.v129EmployeeMonthlyGlass=true})();

/* V130 KIA LOGO RELIABILITY — current-style inline fallback, never generic car. */
(()=>{const kia='<svg viewBox="0 0 240 96" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Kia"><path d="M16 73V23h13v18l34-18h21L45 45l39 28H62L29 50v23H16zm75 0 31-50h17l31 50h-16l-8-13h-31l-8 13H91zm31-25h17l-8-14-9 14zm55 25V23h14l33 50h-17l-23-35v35h-7z" fill="currentColor"/></svg>';window.v130KiaInlineSvg=kia;const fallback=box=>{if(!box)return;box.innerHTML=kia;box.classList.add('v130-kia-inline')};const fix=()=>document.querySelectorAll('.v82-brand-logo[title="Kia"]').forEach(box=>{const img=box.querySelector('img');if(!img||img.complete&&img.naturalWidth===0)fallback(box)});document.addEventListener('error',e=>{const img=e.target,box=img?.closest?.('.v82-brand-logo[title="Kia"]');if(img?.tagName==='IMG'&&box)fallback(box)},true);const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(fix,0);return r};const s=document.createElement('style');s.id='v130KiaLogoStyle';s.textContent='.v82-brand-logo[title="Kia"].v130-kia-inline svg{width:100%;height:100%;display:block;color:#111827}.v82-brand-logo[title="Kia"] img{transform:none!important;object-fit:contain!important}';document.head.appendChild(s);setTimeout(fix,0);window.v130KiaLogoReliability=true})();

/* V131 VEHICLE BRAND AUTHORITY — explicit Job Card brand selection owns dashboard logo. */
(function(){'use strict';
 const brands=['','Toyota','Nissan','Infiniti','Lexus','Mercedes-Benz','BMW','Land Rover','Porsche','Audi','Volkswagen','Volvo','Mitsubishi','Mazda','Jeep','Hyundai','Kia','Genesis','Honda','Ford','Chevrolet','GMC','Cadillac','BYD','Jetour','Geely','Lincoln','Chrysler','Isuzu','RAM','Suzuki','Renault','Peugeot','Citroën','Škoda','Bentley','Rolls-Royce','Aston Martin','Ferrari','McLaren','MAN','GWM','MG','Shacman'];
 const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const opts=sel=>brands.map(b=>'<option value="'+esc(b)+'" '+(b===sel?'selected':'')+'>'+(b||'Auto detect / Other')+'</option>').join('');
 const infer=v=>{v=String(v||'').toLowerCase();const map=[['kia',/\bkia\b|sportage|sorento|seltos|sonet|carens|carnival|telluride|stinger|niro|picanto|cerato|\bk[34589]\b|ev[34569]/],['Toyota',/toyota|corolla|camry|land cruiser|prado|hilux|fortuner/],['Nissan',/nissan|patrol|x[ -]?trail|rogue|pathfinder|sunny|altima/],['Mercedes-Benz',/mercedes|benz|\bgle\b|\bglc\b|\bgls\b|viano|vito/],['BMW',/\bbmw\b/],['Hyundai',/hyundai|tucson|santa fe|palisade|elantra|accent/],['Honda',/honda|civic|accord|cr-?v|hr-?v/],['Land Rover',/land rover|range rover|defender|discovery|evoque/],['Porsche',/porsche|cayenne|macan|panamera|taycan/],['Audi',/\baudi\b/],['Volkswagen',/volkswagen|\bvw\b|tiguan|touareg|golf/],['Lexus',/lexus/],['Mazda',/mazda/],['Mitsubishi',/mitsubishi|pajero|outlander|attrage/],['Ford',/\bford\b|mustang|explorer|expedition|ranger/],['Chevrolet',/chevrolet|\bchevy\b|tahoe|suburban|camaro/],['BYD',/\bbyd\b|atto|dolphin/],['Geely',/geely|coolray|monjaro|emgrand/],['Jetour',/jetour/],['MG',/(?:\bmg\b|\bmg5\b|\bmg7\b|\bmg zs\b|\bmg hs\b|\bmg one\b|cyberster)/],['Shacman',/\bshacman\b|\bshaanxi\b/],['Isuzu',/isuzu/]];for(const [n,r] of map)if(r.test(v))return n==='kia'?'Kia':n;return ''};
 window.v131SetBrand=function(no,brand){const j=(state.jobs||[]).find(x=>x&&x.no===no);if(!j)return;j.brand=String(brand||'').trim();try{save()}catch(_){}render()};
 const logoFiles={'Toyota':'toyota.svg','Nissan':'nissan-logo.svg','Infiniti':'infiniti-logo.svg','Lexus':'lexus.svg','Mercedes-Benz':'mercedes-benz.svg','BMW':'bmw.svg','Land Rover':'land-rover.svg','Porsche':'porsche.svg','Audi':'audi.svg','Volkswagen':'volkswagen.svg','Volvo':'volvo.svg','Mitsubishi':'mitsubishi.svg','Mazda':'mazda.svg','Jeep':'jeep.svg','Hyundai':'hyundai-logo.svg','Kia':'kia-logo.svg','Genesis':'genesis-logo.svg','Honda':'honda.svg','Ford':'ford.svg','Chevrolet':'chevrolet.svg','GMC':'gmc.svg','Cadillac':'cadillac.svg','BYD':'byd-logo.svg','Jetour':'jetour.svg','Geely':'geely.svg','Lincoln':'lincoln.svg','Chrysler':'chrysler.svg','Isuzu':'isuzu.svg','RAM':'ram.svg','Suzuki':'suzuki.svg','Renault':'renault.svg','Peugeot':'peugeot.svg','Citroën':'citroen.svg','Škoda':'skoda.svg','Bentley':'bentley.svg','Rolls-Royce':'rolls-royce.svg','Aston Martin':'aston-martin.svg','Ferrari':'ferrari.svg','McLaren':'mclaren.svg','MAN':'man.svg','GWM':'gwm.svg','MG':'mg.svg','Shacman':'shacman.svg'};
 function bindQuickLogo(root){if(me?.role!=='Supervisor')return;const input=root.querySelector('#newVehicle');if(!input||input.dataset.v109BrandBound)return;input.dataset.v109BrandBound='1';const label=input.closest('label');if(!label)return;let preview=label.querySelector('.v109-brand-preview');if(!preview){preview=document.createElement('span');preview.className='v109-brand-preview';label.appendChild(preview)}const update=()=>{const b=infer(input.value),f=logoFiles[b];preview.innerHTML=b&&f?'<img src="vehicle-logos/'+f+'" alt="'+esc(b)+' logo">':'';preview.title=b?'Detected '+b:''};input.addEventListener('input',update);input.addEventListener('change',update);update()}

 function inject(){if(!me)return;const root=document.getElementById(me.role==='Supervisor'?'supervisorView':me.role==='Manager'?'managerView':'employeeView');if(!root)return;
  // V109 Supervisor Quick Entry authority: Make / Model is the only vehicle identity input here.
  // Never inject the legacy Brand / Auto Detect Brand selector into Quick Job Card Entry.
  if(me.role==='Supervisor'){root.querySelectorAll('#v131NewBrand,.v131-brand-field').forEach(x=>(x.closest('label')||x).remove());bindQuickLogo(root)}
 }
 // Brand inference remains available for logo presentation elsewhere, but Quick Entry has no brand control.
 const oldCreate=window.createAndAssignQuick||window.quickCreateAssign; // preserve existing authority if present
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(inject,0);return r};setTimeout(inject,0);
 if(!document.getElementById('v109QuickBrandLogoStyle')){const st=document.createElement('style');st.id='v109QuickBrandLogoStyle';st.textContent='#supervisorView .v109-brand-preview{display:flex;align-items:center;gap:7px;min-height:25px;margin-top:5px;font-size:10px;font-weight:900;color:#334155}#supervisorView .v109-brand-preview:empty{display:none}#supervisorView .v109-brand-preview img{width:30px;height:22px;object-fit:contain;background:#fff;border-radius:6px;padding:2px}';document.head.appendChild(st)}
 window.v131VehicleBrandAuthority={brands,infer,options:opts};
})();

/* V132 JOB BRAND -> EMPLOYEE LOGO + MANAGER EDIT AUTHORITY. */
(function(){'use strict';
 const files={'Toyota':'toyota.svg','Nissan':'nissan-logo.svg','Infiniti':'infiniti-logo.svg','Lexus':'lexus.svg','Mercedes-Benz':'mercedes-benz.svg','BMW':'bmw.svg','Land Rover':'land-rover.svg','Porsche':'porsche.svg','Audi':'audi.svg','Volkswagen':'volkswagen.svg','Volvo':'volvo.svg','Mitsubishi':'mitsubishi.svg','Mazda':'mazda.svg','Jeep':'jeep.svg','Hyundai':'hyundai-logo.svg','Kia':'kia-logo.svg','Genesis':'genesis-logo.svg','Honda':'honda.svg','Ford':'ford.svg','Chevrolet':'chevrolet.svg','GMC':'gmc.svg','Cadillac':'cadillac.svg','BYD':'byd-logo.svg','Jetour':'jetour.svg','Geely':'geely.svg','Lincoln':'lincoln.svg','Chrysler':'chrysler.svg','Isuzu':'isuzu.svg','RAM':'ram.svg','Suzuki':'suzuki.svg','Renault':'renault.svg','Peugeot':'peugeot.svg','Citroën':'citroen.svg','Škoda':'skoda.svg','Bentley':'bentley.svg','Rolls-Royce':'rolls-royce.svg','Aston Martin':'aston-martin.svg','Ferrari':'ferrari.svg','McLaren':'mclaren.svg','MAN':'man.svg','GWM':'gwm.svg','MG':'mg.svg','Shacman':'shacman.svg'};
 const brandInfo=j=>{if(!j)return null;const n=String(j.brand||'').trim();return n&&files[n]?{name:n,file:files[n]}:null};window.v132JobBrandInfo=brandInfo;
 function applyEmployee(){if(!me||me.role!=='Employee')return;document.querySelectorAll('#employeeView .v75s-card[data-job],#employeeView [data-job]').forEach(card=>{const no=card.dataset.job,j=(state.jobs||[]).find(x=>x&&x.no===no),b=brandInfo(j);if(!b)return;const box=card.querySelector('.v82-brand-logo,.v82-logo-fallback');if(!box)return;const img=box.querySelector('img');if(box.classList.contains('v132-explicit-brand')&&img?.getAttribute('src')==='vehicle-logos/'+b.file)return;box.outerHTML='<div class="v82-brand-logo v132-explicit-brand" title="'+b.name+'"><img src="vehicle-logos/'+b.file+'" alt="'+b.name+' logo"></div>'});const s=activeSession?.(me.id);if(s){const j=(state.jobs||[]).find(x=>x&&x.no===s.job),b=brandInfo(j),mark=document.querySelector('#employeeView .v75s-shell .v82-vehicle-mark');if(b&&mark){const ev=mark.querySelector('.v82-ev-badge')?.outerHTML||'';{const img=mark.querySelector('.v132-explicit-brand img');if(!img||img.getAttribute('src')!=='vehicle-logos/'+b.file)mark.innerHTML='<div class="v82-brand-logo v132-explicit-brand" title="'+b.name+'"><img src="vehicle-logos/'+b.file+'" alt="'+b.name+' logo"></div>'+ev}}}}
 const oldEdit=window.editJobManager;if(typeof oldEdit==='function'&&!oldEdit.v132){const w=function(no){const r=oldEdit.apply(this,arguments);setTimeout(()=>{const j=(state.jobs||[]).find(x=>x&&x.no===no),v=document.getElementById('editJCVehicle');if(!v||document.getElementById('v132EditBrand'))return;const lab=document.createElement('label');lab.innerHTML='Vehicle Brand<br><select id="v132EditBrand">'+window.v131VehicleBrandAuthority.options(j?.brand||window.v131VehicleBrandAuthority.infer(j?.vehicle||''))+'</select>';v.closest('label')?.insertAdjacentElement('afterend',lab)},0);return r};w.v132=true;window.editJobManager=w}
 const oldSave=window.saveJobManagerEdit;if(typeof oldSave==='function'&&!oldSave.v132){const w=function(){const no=document.getElementById('editJCNo')?.value?.trim()?.toUpperCase(),brand=document.getElementById('v132EditBrand')?.value;const r=oldSave.apply(this,arguments);const j=(state.jobs||[]).find(x=>x&&x.no===no);if(j&&brand!==undefined){j.brand=brand;try{save()}catch(_){}}return r};w.v132=true;window.saveJobManagerEdit=w}
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(applyEmployee,0);return r};setTimeout(applyEmployee,0);window.v132JobBrandLogoAuthority=true;
})();

/* V133 MANAGER READABILITY + LEAVE CONTROL — today count, today/month detail, edit authority. */
(function(){'use strict';
 const E=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const active=()=>((state.leaves||[]).filter(l=>l&&!l.cancelled));const person=id=>{try{return user(id)||{name:id,department:''}}catch(_){return{name:id,department:''}}};const label=p=>p==='AM'?'Morning Half Day':p==='PM'?'Afternoon Half Day':'Full Day';
 const today=()=>active().filter(l=>l.date===key(new Date()));const month=()=>{const d=new Date(),p=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-';return active().filter(l=>String(l.date||'').startsWith(p))};
 const table=rows=>rows.length?'<div class="v133-leave-scroll"><table><tr><th>Employee</th><th>Department</th><th>Date</th><th>Leave</th><th>Remark</th><th>Action</th></tr>'+rows.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(l=>{const u=person(l.emp);return'<tr><td><b>'+E(u.name)+'</b></td><td>'+E(u.department||'—')+'</td><td>'+E(l.date)+'</td><td>'+E(window.v755LeaveLabel(l))+'</td><td>'+E(l.remark||'—')+'</td><td><button class="v133-edit-leave" onclick="v114EditLeave(\''+E(l.id)+'\')">Edit</button></td></tr>'}).join('')+'</table></div>':'<div class="notice">No leave records.</div>';
 window.v133LeaveEmployee='';
 window.v133LeaveRows=function(){const all=month();return window.v133LeaveEmployee?all.filter(x=>String(x.emp)===String(window.v133LeaveEmployee)):all};
 window.v133PrintLeave=function(){const rows=window.v133LeaveRows(),title=window.v133LeaveEmployee?'Employee Leave Report':'Monthly Leave Report';const w=window.open('','_blank');if(!w)return alert('Allow pop-ups to print the leave report.');w.document.write('<html><head><title>'+title+'</title><style>body{font-family:Arial;padding:24px}h2{margin-bottom:4px}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #bbb;padding:8px;text-align:left}th{background:#eee}</style></head><body><h2>ZUKAIT AUTO</h2><div>'+title+'</div>'+table(rows)+'</body></html>');w.document.close();w.focus();setTimeout(()=>w.print(),250)};
 window.v133ShareLeave=function(){const rows=window.v133LeaveRows();if(!rows.length)return alert('No leave records to share.');const lines=rows.map(l=>{const u=person(l.emp);return [u.name,l.date,window.v755LeaveLabel(l),l.remark||'—'].join(' | ')});const msg='ZUKAIT AUTO - Leave Report\\n'+lines.join('\\n');const url='https://wa.me/?text='+encodeURIComponent(msg);window.open(url,'_blank')};
 window.v133FilterLeave=function(v){window.v133LeaveEmployee=v||'';window.v133OpenManagerLeave(true)};
 window.v133OpenManagerLeave=function(preserve){if(!me||me.role!=='Manager')return;if(!preserve)window.v133LeaveEmployee='';const t=today(),m=month(),staff=(users||[]).filter(u=>u&&(u.role==='Employee'||u.role==='Supervisor')),sel=window.v133LeaveEmployee,filtered=sel?m.filter(x=>String(x.emp)===String(sel)):m,days=filtered.reduce((n,l)=>n+window.v755LeaveDays(l),0);openModal('<div class="section-title"><h2>🗓 Leave Management</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="v133-leave-tools"><label>Employee<br><select onchange="v133FilterLeave(this.value)"><option value="">All Employees</option>'+staff.map(u=>'<option value="'+E(u.id)+'" '+(String(u.id)===String(sel)?'selected':'')+'>'+E(u.name)+'</option>').join('')+'</select></label><div class="v133-leave-actions"><button onclick="v133PrintLeave()">🖨 PRINT / PDF</button><button onclick="v133ShareLeave()">◉ SEND WHATSAPP</button></div></div><div class="v133-leave-summary"><div><span>ON LEAVE TODAY</span><b>'+new Set(t.filter(x=>!sel||String(x.emp)===String(sel)).map(x=>x.emp)).size+'</b></div><div><span>SELECTED MONTH</span><b>'+days.toFixed(1).replace('.0','')+' days</b></div></div><h3>This Month</h3>'+table(filtered))};
 function apply(){if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;const t=today(),count=new Set(t.map(x=>String(x.emp))).size;
   // V109 authority: remove every legacy Manager leave dashboard injection first.
   root.querySelectorAll('#v755LeaveControlRow,.v755-leave-control-row,.v133-manager-leave').forEach(x=>x.remove());
   root.querySelectorAll('button').forEach(b=>{const tx=(b.textContent||'').trim();if(/^(TODAY[’']?S? LEAVE|THIS MONTH LEAVE|ON LEAVE)\b/i.test(tx)&&!b.closest('.modal'))b.remove()});
   // Consumables belongs only inside Workshop Control Center. Remove the legacy V133 full-width launcher.
   root.querySelectorAll('.v109-manager-consumables,.v133-manager-leave').forEach(x=>x.remove());
 }
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 const s=document.createElement('style');s.id='v133ManagerReadableStyle';s.textContent='.v123-manager-performance{background:linear-gradient(145deg,#f8fbff,#eef5ff)!important;border:1px solid #cbdcf3!important}.v123-head h3{color:#102a43!important;font-size:18px!important}.v123-head small{color:#486581!important}.v123-perf{background:#fff!important;border:1px solid #b9cbe0!important;box-shadow:0 5px 13px rgba(31,65,102,.10)!important;min-height:72px!important}.v123-perf span{color:#334e68!important;font-size:11px!important}.v123-perf b{color:#102a43!important;font-size:19px!important}.v123-toggle{background:#dbeafe!important}.v123-toggle button{color:#334e68!important}.v123-toggle button.on{background:#173f6b!important;color:#fff!important}.v133-manager-leave{width:100%;margin:0 0 12px;padding:13px 16px;border-radius:16px;border:1px solid #b8d5c2;background:linear-gradient(135deg,#ecfdf3,#f7fff9);color:#174a2c;display:grid;grid-template-columns:1fr auto;align-items:center;text-align:left;box-shadow:0 5px 13px #17324b16}.v133-manager-leave span{font-size:12px;font-weight:900}.v133-manager-leave b{grid-row:1/3;grid-column:2;font-size:27px}.v133-manager-leave small{font-weight:700;color:#47745a}.v133-leave-summary{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 16px}.v133-leave-summary div{padding:12px;border-radius:14px;background:#f3f8fc;border:1px solid #d7e3ed}.v133-leave-summary span{display:block;font-size:10px;font-weight:900;color:#52677a}.v133-leave-summary b{display:block;font-size:22px;margin-top:4px}.v133-leave-scroll{overflow:auto}.v133-leave-scroll table{min-width:690px}.v133-edit-leave{background:#173f6b!important;color:#fff!important;font-weight:900!important}';document.head.appendChild(s);setTimeout(apply,0);window.v133ManagerLeaveControl=true;
})();

/* V134 MANAGER AVAILABLE CAPACITY TODAY — leave/session/ID001 aware production planning. */
(function(){'use strict';
 const H='ID001',emps=()=>((users||[]).filter(u=>u&&u.role==='Employee'));
 const onLeave=(id,t)=>{try{return typeof window.v63IsOnLeave==='function'&&window.v63IsOnLeave(id,t)}catch(_){return false}};
 const session=id=>{try{return activeSession(id)}catch(_){return null}};
 const hold=id=>(state.assign||[]).some(a=>a&&a.emp===id&&a.job===H&&!a.cancelled&&!a.completed);
 const openNormal=id=>(state.assign||[]).filter(a=>a&&a.emp===id&&a.job!==H&&!a.cancelled&&!a.completed);
 const status=a=>{try{return empStatus(a)}catch(_){return a?.completed?'Finished':'New'}};
 function data(){const t=Date.now(),all=emps(),leave=all.filter(u=>onLeave(u.id,t)),working=all.filter(u=>{const s=session(u.id);return s&&s.job!==H}),ideal=all.filter(u=>hold(u.id)||session(u.id)?.job===H),available=all.filter(u=>!onLeave(u.id,t)&&!session(u.id)&&!hold(u.id)&&openNormal(u.id).length===0),paused=all.filter(u=>!onLeave(u.id,t)&&!session(u.id)&&openNormal(u.id).length>0&&openNormal(u.id).every(a=>status(a)==='Paused'));return{all,leave,working,ideal,available,paused}}
 const names=rows=>rows.length?rows.map(u=>'<div class="v134-person"><b>'+String(u.name||u.id).replace(/[&<>"']/g,'')+'</b><span>'+String(u.department||'Employee').replace(/[&<>"']/g,'')+'</span></div>').join(''):'<div class="notice">None</div>';
 window.v134OpenCapacity=function(){if(!me||me.role!=='Manager')return;const x=data();openModal('<div class="section-title"><h2>Available Capacity Today</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="v134-cap-summary"><div><span>Available</span><b>'+x.available.length+'</b></div><div><span>Working</span><b>'+x.working.length+'</b></div><div><span>ID001</span><b>'+x.ideal.length+'</b></div><div><span>Leave</span><b>'+x.leave.length+'</b></div></div><h3>Available for New Work</h3>'+names(x.available)+'<h3>Paused Work — Review Next Job</h3>'+names(x.paused)+'<h3>Currently on ID001</h3>'+names(x.ideal))};
 function apply(){if(!me||me.role!=='Manager')return;document.querySelectorAll('#managerView .v123-manager-performance .v134-capacity').forEach(b=>b.remove())}
 window.v134ApplyManagerCapacity=apply;
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};const s=document.createElement('style');s.id='v134CapacityStyle';s.textContent='.v134-capacity{background:linear-gradient(135deg,#eefcf7,#f8fffc)!important;border-color:#b8ddce!important}.v134-capacity small{display:block;margin-top:4px;color:#477565;font-size:9px;font-weight:800}.v134-cap-summary{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:14px}.v134-cap-summary div{padding:11px;border-radius:13px;background:#f5f9fc;border:1px solid #dbe5ed}.v134-cap-summary span{font-size:10px;font-weight:850;color:#52677a}.v134-cap-summary b{display:block;font-size:20px;color:#183b56}.v134-person{display:flex;justify-content:space-between;gap:10px;padding:9px 10px;border-bottom:1px solid #e6edf3}.v134-person span{color:#627d98;font-size:11px}';document.head.appendChild(s);setTimeout(apply,0);window.v134ManagerCapacity=true;
})();

/* V2 CONTROLLED PILOT — Manager may opt this device into V2 authority; all other devices remain legacy. */
window.v2TogglePilotThisDevice=function(){
 if(!window.me||me.role!=='Manager')return alert('Manager access required.');
 const p=window.zukaitV2?.pilot,a=window.zukaitV2?.authorityAdapter;
 if(!p||!a)return alert('V2 pilot controls are unavailable in this build.');
 if(a.enabled()){
   p.disable();
   return alert('V2 pilot disabled on this device. Legacy authority is active.');
 }
 const id=p.deviceId();
 if(!id)return alert('Device ID is unavailable. Synchronize once and try again.');
 p.setPilotDevice(id);
 const r=p.enable();
 alert(r.ok?'V2 pilot enabled on this device only.':'Unable to enable V2 pilot: '+String(r.reason||'unknown'));
};

/* V135 MODERN MANAGER MENU — compact, non-floating, full account controls preserved. */
(function(){'use strict';
 function menu(){if(!me||me.role!=='Manager')return;if(typeof window.v111OpenManagerMenu==='function')return window.v111OpenManagerMenu()}
 window.v135OpenManagerMenu=menu;
 // V110 Manager authority: expose the Manager menu immediately so Logout and About / Update are never dependent on a later render callback.
 window.v110OpenManagerMenu=menu;
 function apply(){if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;
   // Preserve the current header and its notification control; remove duplicate legacy rows.
   const currentHeader=root.querySelector('.v135-manager-header,.v91-role-identity');root.querySelectorAll('.v91-role-identity').forEach(x=>{if(x!==currentHeader)x.remove()});
   root.querySelectorAll('.header-online-status').forEach(x=>x.remove());
   const gh=document.getElementById('globalBrandHeader');if(gh)gh.style.setProperty('display','none','important');
   const lh=document.getElementById('legacyAppHeader');if(lh){lh.classList.add('hidden');lh.style.setProperty('display','none','important')}
   const net=document.getElementById('net');if(net){net.textContent='';net.style.setProperty('display','none','important')}
   const hos=document.getElementById('headerOnlineStatus');if(hos)hos.style.setProperty('display','none','important');
   if(!currentHeader&&typeof window.v91RoleHeader==='function'){try{window.v91RoleHeader('Manager')}catch(_){}}
   let row=root.querySelector('.v91-role-identity');
   // Manager menu must not depend on an older role-header helper. Build the identity row here if needed.
   if(!row){
     row=document.createElement('div');
     row.className='v91-role-identity';
     row.innerHTML='<b>Manager</b><span class="v91-role-online"><i></i>ONLINE</span><button type="button" class="v91-role-menu v135-menu-button" aria-label="Open Manager menu"><span>MENU</span><b>☰</b></button>';
     root.insertBefore(row,root.firstChild);
   }row.classList.add('v135-manager-header');row.style.position='static';row.style.inset='auto';row.style.transform='none';row.style.zIndex='auto';const b=row.querySelector('b');if(b)b.textContent='Manager';let online=row.querySelector('.v91-role-online');if(online)online.innerHTML='<i></i>ONLINE';let mb=row.querySelector('.v91-role-menu,.v91-identity-menu');if(!mb){mb=document.createElement('button');row.appendChild(mb)}mb.className='v91-role-menu v135-menu-button';mb.innerHTML='<span>MENU</span><b>☰</b>';mb.onclick=function(e){e.preventDefault();e.stopPropagation();menu()};mb.setAttribute('aria-label','Open Manager menu');row.onclick=null;row.onkeydown=null;row.removeAttribute('role');row.removeAttribute('tabindex');row.removeAttribute('aria-label');// Manager identity/menu is the dashboard header and must stay above every Manager card.
   if(root.firstElementChild!==row)root.insertBefore(row,root.firstChild);
 }
 window.v135ApplyManagerMenu=apply;
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};const s=document.createElement('style');s.id='v135ManagerMenuStyle';s.textContent='#managerView .v135-manager-header{cursor:pointer!important;transition:transform .16s ease,box-shadow .16s ease!important;position:static!important;top:auto!important;left:auto!important;right:auto!important;width:auto!important;min-height:52px!important;margin:0 0 12px!important;padding:8px 10px 8px 14px!important;border-radius:17px!important;background:linear-gradient(135deg,rgba(255,255,255,.97),rgba(244,249,255,.94))!important;border:1px solid #d5e1ed!important;box-shadow:0 6px 16px rgba(23,50,75,.09)!important;backdrop-filter:blur(12px)}#managerView .v135-manager-header>b{font-size:17px!important;color:#183b56!important}#managerView .v135-manager-header .v91-role-online{margin-left:auto!important;padding:6px 9px!important;font-size:10px!important}.v135-menu-button{width:auto!important;min-width:70px!important;height:36px!important;padding:0 9px!important;display:flex!important;gap:7px!important;align-items:center!important;justify-content:center!important;background:#173f6b!important;color:#fff!important;border-color:#173f6b!important}.v135-menu-button span{font-size:9px;font-weight:900;letter-spacing:.5px}.v135-menu-button b{font-size:16px}.v135-menu-head{display:flex;justify-content:space-between;align-items:center;padding:4px 2px 12px}.v135-menu-head small{font-size:9px;font-weight:900;color:#6b7f91;letter-spacing:1px}.v135-menu-head h2{margin:2px 0 0;color:#183b56}.v135-close{width:38px!important;height:38px!important;border-radius:12px!important;padding:0!important;background:#edf3f8!important;color:#183b56!important;font-size:25px!important}.v135-manager-menu{display:grid;grid-template-columns:1fr 1fr;gap:10px}.v135-action{min-height:82px!important;border-radius:16px!important;padding:12px!important;text-align:left!important;display:flex!important;align-items:center!important;gap:10px!important;border:1px solid!important;box-shadow:0 5px 12px rgba(23,50,75,.08)!important}.v135-action i{font-style:normal;font-size:22px}.v135-action span{display:flex;flex-direction:column;gap:3px}.v135-action b{font-size:12px}.v135-action small{font-size:9px;opacity:.76}.v135-action.sync{background:#eaf5ff!important;border-color:#b9d8f2!important;color:#075985!important}.v135-action.leave{background:#ecfbf2!important;border-color:#b8dec6!important;color:#17633a!important}.v135-action.update{background:#f2edff!important;border-color:#cfc0ef!important;color:#5b36a5!important}.v135-action.pilot{background:#e8f7ff!important;border-color:#a7d8ef!important;color:#075985!important}.v135-action.logout{background:#fff0f0!important;border-color:#edc0c0!important;color:#a12b2b!important}@media(max-width:370px){.v135-manager-menu{grid-template-columns:1fr}.v135-menu-button span{display:none}.v135-menu-button{min-width:42px!important}}';document.head.appendChild(s);setTimeout(apply,0);window.v135ModernManagerMenu=true;
})();

/* V110 SUPERVISOR ID001 REPORT — paired with standalone ID001 assignment control. */
(function(){'use strict';
 const H='ID001', esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const usr=id=>{try{return user(id)||{name:id,department:''}}catch(_){return{name:id,department:''}}};
 const fm=m=>{try{return typeof fmt==='function'?fmt(Math.max(0,+m||0)):Math.round(Math.max(0,+m||0))+' min'}catch(_){return Math.round(Math.max(0,+m||0))+' min'}};
 function day(v,end){if(!v)return null;const d=new Date(v+(end?'T23:59:59.999':'T00:00:00'));return +d}
 function rows(){
   const emp=document.getElementById('v110ID001Emp')?.value||'',from=day(document.getElementById('v110ID001From')?.value,false),to=day(document.getElementById('v110ID001To')?.value,true);
   return (state.sessions||[]).filter(s=>s&&s.job===H&&(!emp||String(s.emp)===String(emp))&&(!from||(+s.start||0)>=from)&&(!to||(+s.start||0)<=to)).slice().sort((a,b)=>(+b.start||0)-(+a.start||0));
 }
 function assignmentForSession(s){return(state.assign||[]).find(a=>a&&a.id===s.assignmentId)||null}
 function registrationForSession(s){return String(assignmentForSession(s)?.idealRegistration||s?.idealRegistration||'').trim()}
 function historyTable(rs,withRegistration){let total=0;const tr=rs.map(s=>{const en=+(s.end||Date.now()),mins=Math.max(0,(en-(+s.start||en))/60000);total+=mins;const u=usr(s.emp),assignment=assignmentForSession(s),reg=registrationForSession(s),label=reg?'ID001 + '+reg:'ID001';return'<tr><td><b>'+esc(label)+'</b></td><td>'+esc(u.name)+'</td><td>'+esc(u.department||'—')+'</td><td>'+esc(s.start?new Date(+s.start).toLocaleDateString():'—')+'</td><td>'+esc(s.start?new Date(+s.start).toLocaleTimeString():'—')+'</td><td>'+esc(s.end?new Date(+s.end).toLocaleTimeString():'Running')+'</td><td><b>'+esc(fm(mins))+'</b></td>'+(withRegistration?'<td>'+esc(reg||'—')+'</td>':'')+'<td>'+esc(assignment?.idealReason||'—')+'</td></tr>'}).join('');const cols=withRegistration?9:8;return'<div class="v110-id001-subtotal"><span>'+rs.length+' record'+(rs.length===1?'':'s')+'</span><b>'+esc(fm(total))+'</b></div><div class="v75s-history"><table><tr><th>ID001</th><th>Employee</th><th>Department</th><th>Date</th><th>Start</th><th>Stop</th><th>ID001 Time</th>'+(withRegistration?'<th>Registration</th>':'')+'<th>Reason</th></tr>'+(tr||'<tr><td colspan="'+cols+'">No ID001 usage found in this section.</td></tr>')+'</table></div>'}
 function body(rs){const withReg=rs.filter(s=>!!registrationForSession(s)),withoutReg=rs.filter(s=>!registrationForSession(s)),total=rs.reduce((n,s)=>{const en=+(s.end||Date.now());return n+Math.max(0,(en-(+s.start||en))/60000)},0);return'<div class="v110-id001-total"><span>TOTAL ID001 TIME · '+rs.length+' RECORDS</span><b>'+esc(fm(total))+'</b></div><div class="v110-id001-section with-reg"><h3>🚗 WITH REGISTRATION <span class="pill">'+withReg.length+'</span></h3><small>Vehicle-related ID001 · shown as ID001 + Registration</small>'+historyTable(withReg,true)+'</div><div class="v110-id001-section without-reg"><h3>◷ WITHOUT REGISTRATION <span class="pill">'+withoutReg.length+'</span></h3><small>General waiting / enquiry / non-vehicle ID001</small>'+historyTable(withoutReg,false)+'</div>'}
 window.v110RefreshID001Report=function(){const out=document.getElementById('v110ID001Rows');if(out)out.innerHTML=body(rows())};
 window.v110PrintID001Report=function(){const rs=rows(),html='<html><head><title>ZUKAIT AUTO - ID001 Report</title><style>body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #bbb;padding:7px;text-align:left}.v110-id001-total{font-size:18px;margin:12px 0}</style></head><body><h2>ZUKAIT AUTO</h2><h3>ID001 Ideal Time Report</h3>'+body(rs)+'</body></html>';if(typeof window.v110ReportActions==='function')return window.v110ReportActions(html,'Zukait_ID001_Report.pdf');if(window.AndroidBridge&&AndroidBridge.printHtml)return AndroidBridge.printHtml(html);const w=window.open('','_blank');if(!w)return alert('Allow pop-ups to print the ID001 report.');w.document.write(html);w.document.close();w.focus();setTimeout(()=>w.print(),250)};
 window.v110OpenID001Report=function(){if(!me||!['Supervisor','Manager'].includes(me.role))return;const staff=(users||[]).filter(u=>u&&u.role==='Employee').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));openModal('<div class="section-title"><h2>◷ ID001 History</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="notice">History is separated automatically into <b>With Registration</b> and <b>Without Registration</b>. Employee and date filters apply to both sections.</div><div class="v110-id001-filters"><label>Employee<br><select id="v110ID001Emp" onchange="v110RefreshID001Report()"><option value="">All Employees</option>'+staff.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+'</option>').join('')+'</select></label><label>From Date<br><input id="v110ID001From" type="date" onchange="v110RefreshID001Report()"></label><label>To Date<br><input id="v110ID001To" type="date" onchange="v110RefreshID001Report()"></label><button onclick="v110PrintID001Report()">🖨 PRINT / PDF</button></div><div id="v110ID001Rows">'+body((state.sessions||[]).filter(s=>s&&s.job===H).slice().sort((a,b)=>(+b.start||0)-(+a.start||0)))+'</div>')};
 function apply(){if(!me||me.role!=='Supervisor')return;const root=document.getElementById('supervisorView'),box=root?.querySelector('#v109ID001Standalone');if(!box)return;box.querySelectorAll('#v110ID001ReportButton').forEach(x=>x.remove());box.classList.add('v110-id001-pair');const b=document.createElement('button');b.id='v110ID001ReportButton';b.type='button';b.onclick=window.v110OpenID001Report;b.innerHTML='<b>▤ ID001</b><span>REPORT</span><small>VIEW · FILTER · PRINT</small>';box.appendChild(b)}
 const old=window.render;window.render=function(){const r=typeof old==='function'?old.apply(this,arguments):undefined;setTimeout(apply,0);return r};setTimeout(apply,0);
 const s=document.createElement('style');s.id='v110ID001ReportStyle';s.textContent='#supervisorView .v110-id001-pair{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}#supervisorView .v110-id001-pair>button{width:100%;min-height:96px!important;margin:0!important;padding:14px 18px!important;border-radius:15px!important}#v110ID001ReportButton{border:1px solid rgba(28,126,93,.4)!important;background:rgba(28,126,93,.11)!important;color:#145a43!important}#v110ID001ReportButton b,#v110ID001ReportButton span,#v110ID001ReportButton small{display:block}.v110-id001-filters{display:grid;grid-template-columns:1.2fr 1fr 1fr auto;gap:8px;align-items:end;margin:10px 0}.v110-id001-filters select,.v110-id001-filters input{width:100%}.v110-id001-total,.v110-id001-subtotal{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:12px;background:rgba(80,140,255,.10);margin:10px 0}.v110-id001-subtotal{padding:7px 10px;font-size:12px}.v110-id001-section{margin:14px 0;padding:12px;border:1px solid #dbe3ec;border-radius:14px}.v110-id001-section.with-reg{background:#f0fdf4;border-color:#bbdfc8}.v110-id001-section.without-reg{background:#fffaf0;border-color:#f2d28f}.v110-id001-section h3{margin:0 0 4px}.v110-id001-section>small{display:block;color:#64748b;margin-bottom:8px}@media(max-width:700px){.v110-id001-filters{grid-template-columns:1fr 1fr}.v110-id001-filters label:first-child{grid-column:1/-1}}';document.head.appendChild(s)
})();



/* V112 MANAGER ACTION + OUTPUT AUTHORITY — restore Leave Marking, native print/share, explicit Back. */
(function(){'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 window.v112ManagerBack=function(){try{closeModal()}catch(_){}};
 window.v112OpenLeaveMarking=function(){try{closeModal()}catch(_){};setTimeout(()=>{if(typeof window.v755OpenLeaveHub==='function')window.v755OpenLeaveHub()},0)};
 window.v112PrintHtml=function(html,title){
   if(window.AndroidBridge&&typeof AndroidBridge.printHtml==='function'){try{return AndroidBridge.printHtml(html)}catch(_){}}
   const w=window.open('','_blank');if(!w)return alert('Unable to open print preview.');
   w.document.write(html);w.document.close();w.focus();setTimeout(()=>w.print(),250)
 };
 window.v112ShareText=function(msg){
   if(!msg)return;
   if(window.AndroidBridge){
     for(const fn of ['shareText','shareWhatsApp','openWhatsApp'])if(typeof AndroidBridge[fn]==='function'){try{return AndroidBridge[fn](msg)}catch(_){}}
   }
   const url='https://wa.me/?text='+encodeURIComponent(msg);
   try{const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();a.remove()}catch(_){location.href=url}
 };
 function leavePrintHtml(){
   const rows=typeof window.v133LeaveRows==='function'?window.v133LeaveRows():[];
   const title=window.v133LeaveEmployee?'Employee Leave Report':'Monthly Leave Report';
   const tr=rows.map(l=>{let u;try{u=user(l.emp)||{name:l.emp,department:''}}catch(_){u={name:l.emp,department:''}};const label=window.v755LeaveLabel(l);return '<tr><td>'+esc(u.name)+'</td><td>'+esc(u.department||'—')+'</td><td>'+esc(l.date)+'</td><td>'+esc(label)+'</td><td>'+esc(l.remark||'—')+'</td></tr>'}).join('');
   return '<html><head><title>'+title+'</title><style>body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #bbb;padding:8px;text-align:left}th{background:#eee}</style></head><body><h2>ZUKAIT AUTO</h2><h3>'+title+'</h3><table><tr><th>Employee</th><th>Department</th><th>Date</th><th>Leave</th><th>Remark</th></tr>'+(tr||'<tr><td colspan="5">No leave records.</td></tr>')+'</table></body></html>'
 }
 window.v133PrintLeave=function(){window.v112PrintHtml(leavePrintHtml(),'Leave Report')};
 window.v133ShareLeave=function(){const rows=typeof window.v133LeaveRows==='function'?window.v133LeaveRows():[];if(!rows.length)return alert('No leave records to share.');const lines=rows.map(l=>{let u;try{u=user(l.emp)||{name:l.emp}}catch(_){u={name:l.emp}};const label=window.v755LeaveLabel(l);return [u.name,l.date,label,l.remark||'—'].join(' | ')});window.v112ShareText('ZUKAIT AUTO - Leave Report\\n'+lines.join('\\n'))};
 const oldOpen=window.v133OpenManagerLeave;
 if(typeof oldOpen==='function')window.v133OpenManagerLeave=function(){const r=oldOpen.apply(this,arguments);setTimeout(()=>{const modal=document.querySelector('.modal:not(.hidden),#modal:not(.hidden)')||document.querySelector('.modal');if(!modal)return;const head=modal.querySelector('.section-title');if(head&&!head.querySelector('.v112-back')){const b=document.createElement('button');b.className='secondary v112-back';b.textContent='← BACK';b.onclick=window.v112ManagerBack;head.appendChild(b)}},0);return r};
 window.v112ManagerActionAuthority=true;
})();

/* V111 MANAGER LAYOUT AUTHORITY — header menu + dashboard Leave Management; Workshop Control Center On Leave becomes Consumables. */
(function(){'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 window.v111OpenManagerMenu=function(){if(!me||me.role!=='Manager')return;openModal('<div class="v135-menu-head"><div><small>MANAGER ACCOUNT</small><h2>'+esc(me.name||'Manager')+'</h2></div><button class="v135-close" onclick="closeModal()">×</button></div><div class="v135-manager-menu"><button class="v135-action sync" onclick="v42SyncNow();closeModal()"><i>↻</i><span><b>Synchronize</b><small>Sync workshop data</small></span></button><button class="v135-action leave" onclick="v112OpenLeaveMarking()"><i>🗓</i><span><b>Leave Marking</b><small>Mark employee / supervisor leave</small></span></button><button class="v135-action update" onclick="closeModal();v63OpenAbout()"><i>⬆</i><span><b>About / Update</b><small>Check software version</small></span></button><button class="v135-action health" onclick="closeModal();window.zukaitOpenSystemHealth?.()"><i>⚙</i><span><b>System Health</b><small>Sync, live status & integrity</small></span></button><button class="v135-action logout" onclick="closeModal();logout()"><i>↪</i><span><b>Logout</b><small>Sign out safely</small></span></button><button class="v135-action exit" onclick="zukaitExitApp()"><i>⏻</i><span><b>Exit App</b><small>Close Zukait Time Track</small></span></button></div>')};
 const v377ManagerMenuBase=window.v111OpenManagerMenu;
 window.v111OpenManagerMenu=function(){const result=v377ManagerMenuBase.apply(this,arguments);const removeMechanical=()=>(document.querySelectorAll?.('.v135-manager-menu button, .v135-manager-menu a, .modal-box button')||[]).forEach(el=>{if(me?.role==='Manager'&&Array.from(el.querySelectorAll('b,span,strong')).concat(el).some(node=>/^Mechanical Department$/i.test((node.textContent||'').trim())))el.remove()});removeMechanical();setTimeout(removeMechanical,0);return result};
 window.v135OpenManagerMenu=window.v111OpenManagerMenu;window.v110OpenManagerMenu=window.v111OpenManagerMenu;
 function apply(){if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;
   root.querySelectorAll('.v91-role-identity').forEach(x=>x.remove());
   const row=document.createElement('div');row.className='v91-role-identity v135-manager-header v111-manager-header';row.innerHTML='<b>Manager</b><span class="v91-role-online"><i></i>ONLINE</span><button type="button" class="v91-role-menu v135-menu-button" aria-label="Open Manager menu"><span>MENU</span><b>☰</b></button>';
   const open=e=>{if(e){e.preventDefault();e.stopPropagation()}window.v111OpenManagerMenu()};row.querySelector('.v135-menu-button').onclick=open;
   root.insertBefore(row,root.firstChild);

   // The standalone dashboard card is Leave Management and opens the full leave window (filter, edit, Print/PDF, WhatsApp).
   root.querySelectorAll('.v109-manager-consumables').forEach(x=>x.remove());
   let leave=root.querySelector('.v111-manager-leave');
   if(!leave){leave=document.createElement('button');leave.type='button';leave.className='v133-manager-leave v111-manager-leave';const pp=root.querySelector('.v123-manager-performance');(pp?.parentNode||root).insertBefore(leave,pp?pp.nextSibling:root.firstChild)}
   const todayCount=window.zukaitV2.leave.dashboard(state).todayCount;leave.onclick=()=>window.v133OpenManagerLeave();leave.innerHTML='<span>🗓 EMPLOYEE LEAVE MANAGEMENT</span><span class="v111-leave-today" title="Today on leave">'+todayCount+'</span>';

   // Consumables is owned by the source Workshop Control renderers (V65/V66/V67). Never append a dashboard tile here.
   root.querySelectorAll('#v755LeaveControlRow,.v755-leave-control-row,.v109-manager-consumables,.v111-control-consumables,.v113-control-consumables').forEach(x=>{if(!x.matches('.v65-consumables,.v66-consumables,.v67-consumables'))x.remove()});
 }
 // V156 is the final Manager post-render authority. Keep this legacy apply helper
 // callable for compatibility, but do not independently mutate/rebuild Manager DOM
 // after every render or run a timed settle loop.
 window.v111ApplyManagerLegacy=apply;
})();

(function(){if(document.getElementById('v111LeaveBadgeStyle'))return;const s=document.createElement('style');s.id='v111LeaveBadgeStyle';s.textContent='#managerView .v111-manager-leave{grid-template-columns:1fr auto!important}#managerView .v111-manager-leave .v111-leave-today{grid-column:2;grid-row:1/3;align-self:center;justify-self:end;display:flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 6px;border-radius:999px;background:#d92d20;color:#fff;font-size:11px;font-weight:950;line-height:1;box-shadow:0 2px 7px rgba(217,45,32,.28)}#managerView .v111-manager-leave small{grid-column:1}';document.head.appendChild(s)})();

/* V112 SUPERVISOR INPUT + AUTOMOTIVE PAINT ICON AUTHORITY. */
(function(){'use strict';
 function apply(){
  if(!me||me.role!=='Supervisor')return;
  const root=document.getElementById('supervisorView');if(!root)return;
  const y=root.querySelector('#newYear');if(y){y.removeAttribute('placeholder');if(String(y.value||'').toUpperCase()==='YYYY')y.value=''}
  const sj=root.querySelector('#sj');if(sj){
    sj.removeAttribute('placeholder');
    if(sj.tagName==='SELECT'){const first=sj.options&&sj.options[0];if(first&&!first.value){first.textContent='';if(!sj.dataset.v112blank){sj.value='';sj.dataset.v112blank='1'}}}
    else if(!sj.dataset.v112blank){sj.value='';sj.dataset.v112blank='1'}
  }
 }
 const old=window.render;window.render=function(){const r=typeof old==='function'?old.apply(this,arguments):undefined;setTimeout(apply,0);return r};setTimeout(apply,0);
 if(!document.getElementById('v112SupervisorCleanStyle')){const s=document.createElement('style');s.id='v112SupervisorCleanStyle';s.textContent='.v112-carpaint{position:relative;display:inline-block;width:46px;height:30px}.v112-carpaint .v112-car{position:absolute;left:1px;bottom:1px;font-size:25px;transform:scaleX(1.25);border-radius:10px}.v112-carpaint .v112-gun{position:absolute;right:0;top:-5px;font-size:24px;font-weight:950;transform:rotate(-18deg)}.v112-carpaint i{position:absolute;right:10px;top:11px;font-size:12px;font-style:normal;letter-spacing:1px;transform:rotate(-18deg)}';document.head.appendChild(s)}
})();

/* V115 SHARED LIVE WORKER AUTHORITY — one source for Manager/Web/Supervisor live counts. */
(function(){'use strict';
 function liveRows(){
   const out=[];
   for(const u of (window.users||[]).filter(x=>x&&x.role==='Employee')){
     let s=null;try{s=activeSession(u.id)}catch(_){}
     if(!s||s.end)continue;
     let a=null;try{a=(state.assign||[]).find(x=>x&&x.id===s.assignmentId&&!x.cancelled&&!x.completed)||null}catch(_){}
     if(s.job!==HOLD&&!a)continue;
     let j={};try{j=job(s.job)||{}}catch(_){}
     out.push({u,s,a,j});
   }
   return out;
 }
 window.currentActiveWorkers=liveRows;
 window.v79CurrentWorkerRows=liveRows;
 window.v756UniqueActiveWorkerRows=liveRows;
 function normal(){return liveRows().filter(x=>x.s.job!==HOLD)}
 function waiting(){return liveRows().filter(x=>x.s.job===HOLD)}
 function replaceCount(root,label,n){
   if(!root)return;
   [...root.querySelectorAll('button,.notice,.glance-box,.v67-control')].forEach(el=>{
     const tx=(el.textContent||'').trim();
     if(!tx.toLowerCase().includes(label.toLowerCase()))return;
     const b=el.querySelector('b.stat,.stat,b');if(b&&b.textContent!==String(n))b.textContent=String(n);
   });
 }
 function refresh(){
   if(!window.me)return;
   // Online shared dashboards are owned exclusively by live_status_authority.js.
   // Do not let this legacy local-session timer race with SERVER LIVE counts.
   if(navigator.onLine&&(me.role==='Supervisor'||me.role==='Manager')){
     const live=window.zukaitServerLive;
     if(live&&live.fresh&&Array.isArray(live.rows)&&live.fetchedAt&&Date.now()-Number(live.fetchedAt)<=35000)return;
     // While server status is still loading, leave the count untouched so the
     // final live authority can show SYNCING instead of a stale local number.
     if(window.zukaitLiveStatusAuthority)return;
   }
   const rows=liveRows(),work=normal(),wait=waiting();
   if(me.role==='Supervisor'){
     const root=document.getElementById('supervisorView');
     replaceCount(root,'Active Workers',rows.length);
   }else if(me.role==='Manager'){
     const root=document.getElementById('managerView');
     replaceCount(root,'Working Now',work.length);
     replaceCount(root,'Waiting / ID001',wait.length);
   }
 }
 const oldControl=window.v65OpenControl;
 window.v65OpenControl=function(type){
   if(type==='working'){
     const list=normal().map(x=>x.a).filter(Boolean);
     if(typeof assignmentRowsHtml==='function')return openModal('<div class="section-title"><h2>Working Now</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+assignmentRowsHtml(list));
   }
   return typeof oldControl==='function'?oldControl.apply(this,arguments):undefined;
 };
 const oldActive=window.openActiveWorkers;
 window.openActiveWorkers=function(){
   // Existing detail renderer now consumes the shared authority through v79CurrentWorkerRows.
   return typeof oldActive==='function'?oldActive.apply(this,arguments):undefined;
 };
 const oldRender=window.render;
 window.render=function(){const r=typeof oldRender==='function'?oldRender.apply(this,arguments):undefined;setTimeout(refresh,0);return r};
 // cloud_sync.js owns revision polling, live-status polling and visibility refresh.
 // This legacy 10-second forced pull redrew every dashboard independently.
 window.addEventListener('storage',refresh);
 let v166RefreshTimer=null;
  const scheduleWorkers=()=>{clearTimeout(v166RefreshTimer);v166RefreshTimer=setTimeout(()=>{if(document.visibilityState==='visible')refresh();scheduleWorkers()},document.visibilityState==='visible'?3000:30000)};
  scheduleWorkers();
 setTimeout(refresh,0);
 window.v115RefreshLiveWorkers=refresh;
})();

/* V115 MULTI-DEVICE EMPLOYEE ACTION AUTHORITY */
(function(){'use strict';
 let actionBusy=false;
 async function fresh(){
   if(actionBusy)return false;actionBusy=true;
   try{if(window.zukaitCloud?.syncNow)await window.zukaitCloud.syncNow();return true}
   catch(_){return false}finally{actionBusy=false}
 }
 function openFor(emp){return (state.sessions||[]).filter(s=>s&&s.emp===emp&&!s.end).sort((a,b)=>(+b.start||0)-(+a.start||0))}
 function closeDuplicates(emp){
   const rows=openFor(emp);if(rows.length<2)return rows[0]||null;
   const keep=rows[0],at=Date.now();
   rows.slice(1).forEach(s=>{s.end=Math.max(+s.start||0,at);s.paused=true;s.multiDeviceClosed=true;s.closeReason='MULTI_DEVICE_RECONCILE'});
   save();return keep;
 }
 const coreStart=window.start,corePause=window.pause,coreFinish=window.finish;
 window.start=async function(no){
   if(!me||me.role!=='Employee')return coreStart.apply(this,arguments);
   await fresh();const active=closeDuplicates(me.id);
   if(active)return alert('You already have active work on '+active.job+'. Pause or finish it first.');
   return coreStart.call(this,no);
 };
 window.pause=async function(){
   if(!me||me.role!=='Employee')return corePause.apply(this,arguments);
   await fresh();closeDuplicates(me.id);return corePause.apply(this,arguments);
 };
 window.finish=async function(){
   if(!me||me.role!=='Employee')return coreFinish.apply(this,arguments);
   await fresh();closeDuplicates(me.id);return coreFinish.apply(this,arguments);
 };
 window.v115ReconcileEmployeeOpenSessions=closeDuplicates;
})();

/* V115 MULTI-TECHNICIAN REOPEN SELECTOR */
(function(){'use strict';
 const previous=window.v71ReopenSameAssignment;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fm=v=>{try{return fmt(Math.max(0,+v||0))}catch(_){return Math.round(+v||0)+'m'}};
 function completedFor(jobNo){
   return (state.assign||[]).filter(a=>a&&a.job===jobNo&&!a.cancelled&&a.completed&&!a.rework&&a.job!=='ID001');
 }
 function choose(jobNo){
   const rows=completedFor(jobNo);
   if(!rows.length)return typeof v74Msg==='function'?v74Msg('No completed technician assignment is available to reopen.','Reopen Work'):undefined;
   if(rows.length===1)return previous.call(window,rows[0].id);
   const body=rows.map(a=>{
     let actual=0;try{actual=totalForAssignment(a)||0}catch(_){}
     const u=(()=>{try{return user(a.emp)||{}}catch(_){return{}}})();
     return '<button class="v115-reopen-tech" data-id="'+esc(a.id)+'"><b>'+esc(u.name||a.emp)+'</b><span>'+esc(u.department||'')+'</span><small>Allocated '+fm(a.suggested)+' · Actual '+fm(actual)+'</small><em>SELECT ›</em></button>';
   }).join('');
   openModal('<div class="v74-d"><h2>↻ Select Employee to Reopen</h2><div class="notice"><b>Job Card:</b> '+esc(jobNo)+'<br>Select only the technician whose completed assignment needs to be reopened. Other technicians remain finished.</div><div class="v115-reopen-list">'+body+'</div><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button></div></div>');
   setTimeout(()=>document.querySelectorAll('.v115-reopen-tech').forEach(b=>b.onclick=()=>{const id=b.dataset.id;closeModal();previous.call(window,id)}),0);
 }
 window.v115ChooseReopenEmployee=choose;
 window.v71ReopenJobCard=function(jobNo){return choose(jobNo)};
 window.v71ReopenSameAssignment=function(id){
   const a=(state.assign||[]).find(x=>x&&x.id===id&&!x.cancelled);
   if(!a)return previous.apply(this,arguments);
   const peers=completedFor(a.job);
   if(peers.length>1)return choose(a.job);
   return previous.apply(this,arguments);
 };
 const style=document.createElement('style');style.textContent='.v115-reopen-list{display:grid;gap:4px;margin:8px 0;counter-reset:v115reopen}.v115-reopen-tech{counter-increment:v115reopen;position:relative;width:100%;display:grid;grid-template-columns:1fr auto;gap:2px 7px;text-align:left;padding:6px 7px 6px 34px;border:1px solid #dbe3ee;border-radius:9px;background:#fff;color:#0f172a;box-shadow:0 1px 4px #17304d0d}.v115-reopen-tech:before{content:counter(v115reopen);position:absolute;left:7px;top:7px;display:grid;place-items:center;width:21px;height:21px;border-radius:6px;background:#edf4fb;color:#31577d;font-size:9px;font-weight:900}.v115-reopen-tech b{font-size:11px}.v115-reopen-tech span,.v115-reopen-tech small{font-size:9px;color:#64748b}.v115-reopen-tech small{grid-column:1}.v115-reopen-tech em{grid-column:2;grid-row:1/4;align-self:center;font-style:normal;font-weight:900;font-size:11px;color:#166534}';document.head.appendChild(style);
})();

/* V115 UNIFIED REAL-TIME STAFF STATUS AUTHORITY */
(function(){'use strict';
 const HOLD='ID001';
 function latest(emp){
   const ss=(state.sessions||[]).filter(s=>s&&s.emp===emp).slice().sort((a,b)=>(+b.start||0)-(+a.start||0)||String(b.id||'').localeCompare(String(a.id||'')));
   return ss[0]||null;
 }
 function assignmentOf(s){
   if(!s)return null;
   if(s.assignmentId){const a=(state.assign||[]).find(x=>x&&String(x.id)===String(s.assignmentId)&&!x.cancelled);if(a)return a}
   return (state.assign||[]).filter(a=>a&&a.emp===s.emp&&a.job===s.job&&!a.cancelled).slice().sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0))[0]||null;
 }
 function authority(emp){
   let s=null;try{s=activeSession(emp)}catch(_){s=latest(emp);if(s?.end)s=null}
   if(s){
     const a=assignmentOf(s);
     if(s.job!==HOLD&&(!a||a.completed||a.cancelled))return{emp,status:'Available',session:null,assignment:null,job:null};
     let overtime=0;try{overtime=s.job!==HOLD?(sessionOvertimeMinutes(s,Date.now())||0):0}catch(_){}
     return{emp,status:s.job===HOLD?'ID001':(overtime>0?'Overtime':'Working'),session:s,assignment:a,job:s.job,overtime};
   }
   const l=latest(emp);
   if(l&&l.end&&l.paused){
     const a=assignmentOf(l);
     if(a&&!a.completed&&!a.cancelled)return{emp,status:'Paused',session:l,assignment:a,job:l.job};
   }
   return{emp,status:'Available',session:null,assignment:null,job:null};
 }
 window.currentStaffStatus=authority;
 window.currentStaffStatuses=()=> (users||[]).filter(u=>u&&u.role==='Employee').map(u=>authority(u.id));
 window.empStatus=function(a){
   if(!a)return'New';if(a.completed)return'Finished';
   const x=authority(a.emp);
   if(x.assignment&&String(x.assignment.id)===String(a.id)){
     if(x.status==='Working'||x.status==='Overtime'||x.status==='ID001')return'Started';
     if(x.status==='Paused')return'Paused';
   }
   let ss=[];try{ss=window.v79AssignmentSessions?window.v79AssignmentSessions(a):(state.sessions||[]).filter(s=>s.emp===a.emp&&s.job===a.job)}catch(_){}
   const l=ss.slice().sort((p,q)=>(+q.start||0)-(+p.start||0))[0];
   return l?'Paused':'New';
 };
 window.v84TechState=function(u){const x=authority(u.id);return{session:x.session,status:x.status==='ID001'?'ID001':x.status}};
 function reconcileUI(){
   if(!window.me)return;
   const statuses=window.currentStaffStatuses();
   if(me.role==='Supervisor'){
     const root=document.getElementById('supervisorView');if(!root)return;
     const active=statuses.filter(x=>['Working','Overtime','ID001'].includes(x.status)).length;
     const paused=statuses.filter(x=>x.status==='Paused').length;
     [...root.querySelectorAll('.glance-box,button,.notice')].forEach(el=>{
       const tx=(el.textContent||'').toLowerCase(),stat=el.querySelector('.stat,b.stat');
       if(!stat)return;
       if(tx.includes('active workers')&&stat.textContent!==String(active))stat.textContent=String(active);
       if(tx.includes('paused jobs')&&stat.textContent!==String(paused))stat.textContent=String(paused);
     });
   }
 }
 const prior=window.v115RefreshLiveWorkers;
 window.v115RefreshLiveWorkers=function(){if(typeof prior==='function')prior();reconcileUI()};
 // SERVER LIVE is the sole periodic status authority. Reconcile only when its snapshot changes.\n window.addEventListener('zukait-live-status',reconcileUI);\n setTimeout(reconcileUI,0);
})();


/* V136 + V137 RETIRED — Job Card search now lives in the authoritative Supervisor renderer. */

/* V139 MANAGER CONSUMABLES FINAL AUTHORITY — compatibility contract retained; V156 owns final layout. */
(function(){'use strict';
 function open(){if(typeof me==='undefined'||!me||me.role!=='Manager')return;if(typeof window.v144OpenManagerConsumables==='function')return window.v144OpenManagerConsumables();if(typeof window.openConsumablesModule==='function')return window.openConsumablesModule()}
 window.v139OpenManagerConsumables=open;
 function bind(){if(typeof me==='undefined'||!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;let buttons=[...root.querySelectorAll('.v65-consumables,.v66-consumables,.v67-consumables,.v139-manager-consumables,.v141-manager-consumables,[data-v144-consumables]')];if(buttons.length>1){const grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');const keep=buttons.find(b=>grid&&b.parentElement===grid)||buttons[0];buttons.filter(b=>b!==keep).forEach(b=>b.remove());buttons=[keep]}buttons.forEach(b=>{b.removeAttribute('onclick');b.onclick=open})}
 window.v139BindManagerConsumables=bind;
})();

/* V140 MANAGER JOB CARD REVIEW — PRINT / PDF */
(function(){'use strict';
 const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 function report(no){
   const j=typeof job==='function'?job(no):null;if(!j)return'';
   const rows=(state.assign||[]).filter(a=>a&&a.job===no&&!a.cancelled);
   const rate=Number(state.labourRate||2.5);
   const suggested=rows.reduce((n,a)=>n+(+a.suggested||0),0);
   const actual=rows.reduce((n,a)=>n+(typeof totalForAssignment==='function'?(+totalForAssignment(a)||0):0),0);
   const assignedDate=typeof jobAssignedDate==='function'?jobAssignedDate(j):j.createdAt;
   const status=typeof jobManagerStatus==='function'?jobManagerStatus(j):(j.status||'—');
   const team=rows.map(a=>{const u=typeof user==='function'?user(a.emp):{name:a.emp,department:''};const ac=typeof totalForAssignment==='function'?(+totalForAssignment(a)||0):0;const sg=+a.suggested||0;return '<tr><td>'+esc(u.name||a.emp)+'</td><td>'+esc(u.department||'—')+'</td><td>'+fmt(sg)+'</td><td>'+fmt(ac)+'</td><td>OMR '+(sg/60*rate).toFixed(3)+'</td><td>OMR '+(ac/60*rate).toFixed(3)+'</td></tr>'}).join('');
   const sessions=(state.sessions||[]).filter(s=>s&&s.job===no).sort((a,b)=>(+a.start||0)-(+b.start||0)).map(s=>{const u=typeof user==='function'?user(s.emp):{name:s.emp};const end=s.end||Date.now();return '<tr><td>'+esc(u.name||s.emp)+'</td><td>'+new Date(s.start).toLocaleString()+'</td><td>'+(s.end?new Date(s.end).toLocaleString():'Working now')+'</td><td>'+fmt((end-s.start)/60000)+'</td></tr>'}).join('');
   return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172033;font-size:11px}h1{font-size:20px;margin:0}h2{font-size:14px;margin:18px 0 7px}.head{border-bottom:2px solid #172033;padding-bottom:10px;margin-bottom:12px}.sub{color:#5b6575;margin-top:4px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.box{border:1px solid #d6dce5;border-radius:7px;padding:8px}.box b{display:block;font-size:9px;color:#687386;margin-bottom:4px}.box strong{font-size:13px}table{width:100%;border-collapse:collapse;margin-top:6px}th,td{border:1px solid #d6dce5;padding:6px;text-align:left}th{background:#f1f4f8;font-size:9px}.foot{margin-top:18px;padding-top:8px;border-top:1px solid #d6dce5;color:#687386;font-size:9px}</style></head><body><div class="head"><h1>ZUKAIT INTERNATIONAL LLC</h1><div class="sub">Manager Job Card Review</div></div><div class="grid"><div class="box"><b>JOB CARD</b><strong>'+esc(j.no)+'</strong></div><div class="box"><b>VEHICLE / MODEL</b><strong>'+esc(formatVehicleName(j.vehicle)||'—')+'</strong></div><div class="box"><b>REGISTRATION</b><strong>'+esc(j.reg||'—')+'</strong></div><div class="box"><b>ASSIGNED / CREATED</b><strong>'+(assignedDate?new Date(assignedDate).toLocaleString():'—')+'</strong></div><div class="box"><b>STATUS</b><strong>'+esc(status)+'</strong></div><div class="box"><b>LABOUR RATE</b><strong>OMR '+rate.toFixed(3)+'/hr</strong></div><div class="box"><b>TOTAL SUGGESTED</b><strong>'+fmt(suggested)+'</strong></div><div class="box"><b>TOTAL ACTUAL</b><strong>'+fmt(actual)+'</strong></div><div class="box"><b>TOTAL ACTUAL LABOUR COST</b><strong>OMR '+(actual/60*rate).toFixed(3)+'</strong></div></div><h2>Technician Labour Review</h2><table><tr><th>Technician</th><th>Department</th><th>Suggested</th><th>Actual</th><th>Suggested Cost</th><th>Actual Cost</th></tr>'+(team||'<tr><td colspan="6">No technician assignments.</td></tr>')+'</table><h2>Work Session History</h2><table><tr><th>Technician</th><th>Start</th><th>End</th><th>Duration</th></tr>'+(sessions||'<tr><td colspan="4">No work sessions recorded.</td></tr>')+'</table><div class="foot">Generated from Zukait Time Track · '+new Date().toLocaleString()+'</div></body></html>';
 }
 window.v140PrintManagerJob=function(no){const html=report(no);if(!html)return alert('Job Card not found.');if(window.AndroidBridge&&typeof AndroidBridge.printHtml==='function')AndroidBridge.printHtml(html);else{const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();w.print()}else alert('Printing is not available on this device.')}};
 window.v140PdfManagerJob=function(no){const html=report(no);if(!html)return alert('Job Card not found.');const fn='Zukait_Job_Card_'+String(no).replace(/[^A-Za-z0-9_-]/g,'_')+'.pdf';if(window.AndroidBridge&&typeof AndroidBridge.shareHtmlAsPdf==='function')AndroidBridge.shareHtmlAsPdf(html,fn);else{const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();w.print()}else alert('PDF export is not available on this device.')}};
 const old=window.openManagerJobDetails;
 window.openManagerJobDetails=function(no){const r=typeof old==='function'?old.apply(this,arguments):undefined;setTimeout(()=>{if(!me||me.role!=='Manager')return;const modal=document.querySelector('#modal .modal-content,#modalContent,.modal-content');const scope=modal||document.getElementById('modal');if(!scope||scope.querySelector('.v140-review-actions'))return;const row=scope.querySelector('.row[style*="margin-top:12px"]');if(!row)return;const a=document.createElement('div');a.className='row v140-review-actions';a.style.marginTop='10px';const target=(state.jobs||[]).find(j=>j&&String(j.no)===String(no)),done=(state.assign||[]).some(x=>x&&!x.cancelled&&x.completed&&!x.rework&&String(x.job)===String(no));const canReopen=!!target&&!target.cancelled&&!target.deleted&&!target.archived&&!target.delivered&&String(target.status||'').toUpperCase()!=='DELIVERED'&&done;const escNo=String(no).replace(/'/g,"\\'");a.innerHTML='<button class="blue" onclick="v140PrintManagerJob(\''+escNo+'\')">🖨 PRINT</button><button class="green" onclick="v140PdfManagerJob(\''+escNo+'\')">PDF / SHARE</button>'+(canReopen?'<button class="purple" onclick="v132ReissueJob(\''+escNo+'\')">↻ REOPEN WORK</button>':'');row.parentNode.insertBefore(a,row);},0);return r};
 window.v140ManagerJobReviewPrintPdf=true;
})();


/* V141 MANAGER CONSUMABLES ROOT AUTHORITY */
/* RETIRED: V156 Manager UI consolidation. Launcher compatibility is owned by V144 + final Manager settle. */

/* V144 MANAGER CONSUMABLES SELF-CONTAINED WEB AUTHORITY */
(function(){'use strict';
 function role(){return typeof me==='undefined'?'':(me&&me.role)||''}
 function show(title,body){
   if(typeof window.openModal==='function')return window.openModal('<div class="cons-page"><div class="section-title"><h2>'+title+'</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body+'</div>');
   return alert(title);
 }
 function fallback(){
   if(!['Manager','Supervisor'].includes(role()))return;
   const painting='<button class="cons-dept" onclick="v144OpenPaintingConsumables()"><span>🎨</span><b>Painting Consumables</b><small>Open module</small></button>';
   const dent='<button class="cons-dept disabled" disabled><span>🛠️</span><b>Denting Consumables</b><small>Coming soon</small></button>';
   const mech='<button class="cons-dept disabled" disabled><span>⚙️</span><b>Mechanical Consumables</b><small>Coming soon</small></button>';
   show('Consumables','<div class="cons-depts">'+painting+dent+mech+'</div>');
 }
 window.v144OpenPaintingConsumables=function(){
   if(typeof window.openPaintingConsumables==='function')return window.openPaintingConsumables();
   show('🎨 Painting Consumables','<div class="notice">Painting Consumables UI asset is unavailable in this web deployment. The dashboard launcher is working, but the deployed web files must include consumables_ui.js.</div>');
 };
 function open(){
   if(role()!=='Manager')return;
   if(typeof window.openConsumablesModule==='function')return window.openConsumablesModule();
   return fallback();
 }
 window.v144OpenManagerConsumables=open;
 window.v141OpenManagerConsumables=open;
 window.v139OpenManagerConsumables=open;
 function bind(){
   if(role()!=='Manager')return;
   const root=document.getElementById('managerView');if(!root)return;
   [...root.querySelectorAll('button')].filter(b=>/^\s*(?:📦\s*)?CONSUMABLES\b/i.test((b.textContent||'').trim())).forEach(b=>{
     b.removeAttribute('onclick');b.onclick=e=>{e.preventDefault();e.stopPropagation();open()};b.dataset.v144Consumables='1';
   });
 }
 window.v144BindManagerConsumables=bind;
 setTimeout(bind,0);
 window.v144ManagerConsumablesAuthority=true;
})();

/* V156 FINAL MANAGER UI AUTHORITY — one post-render owner for Manager layout and launchers. */
(function(){'use strict';
 function settle(){if(!window.me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;
   const sup=document.getElementById('supervisorView');if(sup&&!sup.classList.contains('hidden'))sup.classList.add('hidden');
   root.classList.remove('hidden');
   if(!root.querySelector('.v111-manager-header')){try{window.v111ApplyManagerLegacy?.()}catch(_){}}
   // Reapply every additive Manager module after the base renderer. This keeps the
   // stable V67 control center while restoring newer Manager features deterministically.
   try{window.v135ApplyManagerMenu?.()}catch(_){}
   try{window.v123ApplyManagerPerformance?.()}catch(_){}
   try{window.v145ApplyConsumablesPerformance?.()}catch(_){}
   try{window.v134ApplyManagerCapacity?.()}catch(_){}
   try{window.v753InjectDashboardID001Button?.()}catch(_){}
   try{window.zukaitEstimate?.ensureDashboardCards?.()}catch(_){}
   try{window.v154ApplyManagerWorkshopControl?.()}catch(_){}
   try{window.v144BindManagerConsumables?.()}catch(_){}
   try{window.v184ApplyManagerOutputNavigation?.()}catch(_){}
   const grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');
   // One Manager Consumables launcher only: the Workshop Control Center tile.
   const cons=[...root.querySelectorAll('.v65-consumables,.v66-consumables,.v67-consumables,.v139-manager-consumables,.v141-manager-consumables,[data-v144-consumables]')];
   if(cons.length){const keep=cons.find(x=>grid&&x.parentElement===grid);cons.filter(x=>x!==keep).forEach(x=>x.remove());if(keep){keep.type='button';keep.removeAttribute('onclick');keep.onclick=e=>{e.preventDefault();e.stopPropagation();if(typeof window.v144OpenManagerConsumables==='function')window.v144OpenManagerConsumables()}}}
   const heads=[...root.querySelectorAll('.v91-role-identity')];if(heads.length>1)heads.slice(0,-1).forEach(x=>x.remove());
   const leaves=[...root.querySelectorAll('.v111-manager-leave')];if(leaves.length>1)leaves.slice(1).forEach(x=>x.remove());
 }
 window.v156SettleManagerUI=settle;
 window.v156ManagerSparePartsInvariant=function(){settle();const root=document.getElementById('managerView'),grid=root?.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');return !!(grid&&grid.querySelector('[data-v154-spare]'))};
 const prior=window.render;window.render=function(){const r=typeof prior==='function'?prior.apply(this,arguments):undefined;if(window.me&&me.role==='Manager')settle();return r};
 const pm=window.renderManager;if(typeof pm==='function'&&!pm.__v156){const fn=function(){const r=pm.apply(this,arguments);settle();return r};fn.__v156=true;window.renderManager=fn}
 settle();window.v156ManagerUIAuthority=true;
})();
/* V148 SUPERVISOR UI ORGANISATION RETIRED.
   The authoritative Supervisor renderer now owns the approved top row, Quick Entry,
   Assign/Update, Consumables + Spare Parts and ID001 layout directly.
   Keep only the compatibility launcher so older saved onclick references remain safe. */
(function(){'use strict';
 window.v148Spare=function(){
   if(typeof window.openSpareParts==='function')return window.openSpareParts();
   if(typeof window.v143OpenSpareParts==='function')return window.v143OpenSpareParts();
   if(typeof showSupervisorModal==='function')return showSupervisorModal('⚙️ Spare Parts','<div class="notice">Spare Parts is loading. Please retry.</div>');
 };
 window.v148SupervisorApply=function(){};
})();


/* V130 ID001 NORMAL WORKING HOURS FINAL AUTHORITY
   Final workshop rules:
   - Supervisor assigns ID001 to one employee at a time; no suggested/allocated time.
   - Employee may receive ID001 whenever no work session is running; pending jobs do not block waiting time.
   - Once assigned, ID001 is the employee's Current Work (Assigned until START).
   - START/STOP only. Starting/resuming a normal Job Card automatically closes ID001 first.
   - ID001 actual duty-time counts in Normal Working Hours, but remains separate from Productive Actual.
   - ID001 never contributes to Suggested Time, Job Card Efficiency, Incentive, Overtime or Labour Cost. */
(function(){'use strict';
 const H='ID001',SAFE=130;
 const msg=(m,t='ID001')=>typeof window.v74Msg==='function'?window.v74Msg(m,t):alert(m);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const openHold=emp=>(state.assign||[]).filter(a=>a&&String(a.job||'').trim().toUpperCase()===H&&String(a.emp||'').trim().toUpperCase()===String(emp||'').trim().toUpperCase()&&!a.cancelled&&!a.completed).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0))[0]||null;
 const openNormal=emp=>(state.assign||[]).filter(a=>a&&a.job!==H&&String(a.emp)===String(emp)&&!a.cancelled&&!a.completed);
 const status=a=>{try{return typeof empStatus==='function'?empStatus(a):(a.completed?'Finished':'New')}catch(_){return a?.completed?'Finished':'New'}};
 const exactLatestSession=a=>{
   if(!a)return null;
   const rows=(state.sessions||[]).filter(s=>s&&(
     (s.assignmentId&&String(s.assignmentId)===String(a.id))||
     (!s.assignmentId&&String(s.emp)===String(a.emp)&&String(s.job)===String(a.job))
   )).slice().sort((x,y)=>(+x.start||0)-(+y.start||0));
   return rows.length?rows[rows.length-1]:null;
 };
 const assignmentPaused=a=>{const s=exactLatestSession(a);return !!(s&&s.end&&s.paused===true&&s.finished!==true)};
 const pausedOnly=emp=>{const rows=openNormal(emp);return rows.length>0&&rows.every(assignmentPaused)};
 const closed=t=>typeof window.v75IsClosedWorkshopDay==='function'&&window.v75IsClosedWorkshopDay(t);
 const duty=t=>typeof window.v75IsID001DutyTime!=='function'||window.v75IsID001DutyTime(t);
 const leave=(emp,t)=>typeof window.v63IsOnLeave==='function'&&window.v63IsOnLeave(emp,t);
 const eligible=(emp,t=Date.now())=>!closed(t)&&duty(t)&&!leave(emp,t)&&!activeSession(emp)&&!openHold(emp);
 window.v130ID001Eligible=eligible;
 window.v75IdealAvailableEmployees=()=> (users||[]).filter(u=>u&&u.role==='Employee'&&eligible(u.id));

 // Final assignment authority: ID001 has no Suggested / Allocated Time.
 const priorAssign=window.assignJobCore;
 window.assignJobCore=function(no,emp,minutes,reason,registration,vehicle){
   if(no!==H)return typeof priorAssign==='function'?priorAssign.apply(this,arguments):undefined;
   const t=Date.now(),u=typeof user==='function'?user(emp):null,n=u?.name||emp;
   if(!String(emp||'').trim())return msg('Select an employee.','Assign ID001');
   if(closed(t))return msg('ID001 cannot be assigned on Friday or a Public Holiday.','Assign ID001');
   if(!duty(t))return msg('ID001 can be assigned only during duty hours: 08:00–13:00 and 15:00–19:00.','Assign ID001');
   if(leave(emp,t))return msg(n+' is on leave. ID001 cannot be assigned.','Assign ID001');
   if(openHold(emp))return msg('ID001 is already assigned to '+n+'.','Assign ID001');
   if(activeSession(emp))return msg(n+' has an active running job. ID001 cannot be assigned.','Assign ID001');
   state.assign=state.assign||[];
   const a={id:uid(),job:H,emp,suggested:0,completed:false,cancelled:false,rework:false,idealCard:true,noSuggestedTime:true,countsAsNormalWorking:true,idealSafeVersion:SAFE,idealReason:String(reason||'').trim().slice(0,240),idealRegistration:String(registration||'').trim().slice(0,40),idealRegistrationKey:window.zukaitRegistration?.key?.(registration)||'',idealVehicle:String(vehicle||'').trim().slice(0,120),assignedBy:me?.id||'SYSTEM',assignedAt:t,pausedJobFallback:pausedOnly(emp)};
   state.assign.push(a);
   if(typeof setLastAction==='function')setLastAction('Assigned ID001 to '+n);
   save();render();return a;
 };

 // Bulk assignment is intentionally retired. Supervisors assign one employee per action.
 window.v75AssignIdealToAvailable=function(){return{ok:false,reason:'one_by_one_only',assigned:[]}};

 window.v106OpenAssignID001=function(){
   if(!me||!['Supervisor','Manager'].includes(me.role))return;
   const people=window.v75IdealAvailableEmployees();
   if(!people.length)return msg('No employee is currently available for ID001. The employee must have no running job or existing ID001 assignment and must be available during duty hours.','Assign ID001');
   const opts=people.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+' — '+esc(u.department||'')+'</option>').join('');
   const body='<div class="v74-d"><div class="section-title"><h2>◷ Assign ID001</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+
     '<div class="notice"><b>ID001 / Waiting Time</b><br>Select one employee. No suggested time is required.</div>'+
     '<label>Employee<br><select id="v106IdealEmp">'+opts+'</select></label>'+
     '<div class="v74-actions"><button class="blue big-action" onclick="v106ConfirmAssignID001()">ASSIGN ID001</button></div></div>';
   if(typeof openModal==='function')openModal(body);else if(typeof showSupervisorModal==='function')showSupervisorModal('Assign ID001',body);
 };
 window.v106ConfirmAssignID001=function(){
   const emp=document.getElementById('v106IdealEmp')?.value;if(!emp)return;
   const before=!!openHold(emp),result=window.assignJobCore(H,emp,0),after=openHold(emp);
   if(!before&&after){
     try{if(typeof closeModal==='function')closeModal()}catch(_){}
     msg('ID001 assigned successfully to '+((typeof user==='function'&&user(emp)?.name)||emp)+'.','Assign ID001');
   }
   return result;
 };
 window.v105OpenAssignID001=window.v106OpenAssignID001;
 window.v105ConfirmAssignID001=window.v106ConfirmAssignID001;

 function assignmentForSession(s){
   if(!s)return null;
   return (state.assign||[]).find(a=>a&&a.id===s.assignmentId)||
     (state.assign||[]).filter(a=>a&&a.job===H&&String(a.emp)===String(s.emp)&&!a.cancelled).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0))[0]||null;
 }
 function closeID001BeforeNormal(emp,at=Date.now()){
   const a=openHold(emp);if(!a)return false;
   const s=activeSession(emp);
   if(s&&s.job!==H)return false;
   if(s&&s.job===H){
     s.end=at;s.finished=true;s.paused=false;s.autoStoppedForNormalWork=true;s.autoStoppedAt=at;
   }
   a.completed=true;a.completedAt=at;a.cancelled=false;a.autoStoppedForNormalWork=true;
   if(typeof setLastAction==='function')setLastAction('Stopped ID001 automatically before normal work');
   return true;
 }
 window.v130StopID001BeforeNormal=closeID001BeforeNormal;

 // Starting/resuming a valid normal Job Card automatically stops/completes ID001 first.
 const priorStart=window.start;
 window.start=function(no){
   if(no===H)return typeof priorStart==='function'?priorStart.apply(this,arguments):undefined;
   if(!me||me.role!=='Employee')return typeof priorStart==='function'?priorStart.apply(this,arguments):undefined;
   const candidate=(state.assign||[]).filter(a=>a&&String(a.emp)===String(me.id)&&a.job===no&&!a.cancelled&&!a.completed).sort((a,b)=>(+b.assignedAt||0)-(+a.assignedAt||0))[0]||null;
   if(!candidate)return typeof priorStart==='function'?priorStart.apply(this,arguments):undefined;
   const changed=closeID001BeforeNormal(me.id,Date.now());
   const out=typeof priorStart==='function'?priorStart.apply(this,arguments):undefined;
   if(changed&&out&&typeof out.then==='function')return out.then(result=>{const current=activeSession(me.id);if(!current||current.job!==no){try{save();render()}catch(_){}}return result});
   if(changed){const current=activeSession(me.id);if(!current||current.job!==no){try{save();render()}catch(_){}}}
   return out;
 };

 // Calculation separation: productive normal work, ID001 waiting, and total normal working hours.
 const clipped=(s,from,to)=>{
   const st=Math.max(+s.start||0,+from||0),en=Math.min(+(s.end||Date.now()),+to||Number.MAX_SAFE_INTEGER);
   if(en<=st)return 0;
   try{return typeof window.sessionNormalMinutes==='function'?Math.max(0,window.sessionNormalMinutes({start:st,end:en},en)||0):Math.max(0,(en-st)/60000)}
   catch(_){return Math.max(0,(en-st)/60000)}
 };
 const productive=(emp,from,to)=>{
   return (state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.job!==H&&(+s.start||0)<to&&(+s.end||Date.now())>from).reduce((n,s)=>n+clipped(s,from,to),0);
 };
 const waiting=(emp,from,to)=>{
   return (state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.job===H&&(+s.start||0)<to&&(+s.end||Date.now())>from).reduce((n,s)=>n+clipped(s,from,to),0);
 };
 window.v130ProductiveMinutes=productive;
 window.v130ID001Minutes=waiting;
 window.monthlyProductiveActualMinutes=productive;
 window.monthlyNormalActualMinutes=productive;
 window.monthlyNormalWorkingMinutes=(emp,from,to)=>productive(emp,from,to)+waiting(emp,from,to);

 // Suggested Time belongs only to productive Job Cards; historical ID001 allocations are ignored.
 window.monthlySuggestedMinutes=(emp,from,to)=>(state.assign||[]).filter(a=>a&&String(a.emp)===String(emp)&&a.job!==H&&!a.cancelled&&(a.assignedAt||0)>=from&&(a.assignedAt||0)<to).reduce((n,a)=>n+(+a.suggested||0),0);

 // ID001 is normal-duty waiting only; it can never create overtime.
 window.overtimeForEmployee=(emp,from,to)=>{
   return (state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.job!==H&&(+s.start||0)<to&&(+s.end||Date.now())>from).reduce((n,s)=>{
     const st=Math.max(+s.start||0,from),en=Math.min(+(s.end||Date.now()),to);if(en<=st)return n;
     try{return n+(typeof window.sessionOvertimeMinutes==='function'?Math.max(0,window.sessionOvertimeMinutes({start:st,end:en},en)||0):0)}catch(_){return n}
   },0);
 };

 function applyEmployeeUI(){
   if(!me||me.role!=='Employee')return;
   const root=document.getElementById('employeeView');if(!root)return;
   const a=openHold(me.id),active=window.zukaitEmployeeDisplaySession?.(me.id)||null,activeHold=!!active&&active.job===H;
   const fm=v=>{try{return fmt(Math.max(0,+v||0))}catch(_){const m=Math.max(0,Math.round(+v||0));return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m'}};

   // ID001 becomes Current Work immediately after Supervisor assignment, even before START.
   if(a&&!active){
     const live=root.querySelector('.v75s-live');
     if(live){
       live.classList.remove('off');
       const gear=live.querySelector('.v75s-gear'),h=live.querySelector('h2'),p=live.querySelector('p');
       if(gear&&gear.textContent!=='◷')gear.textContent='◷';if(h&&h.textContent!=='ID001 ASSIGNED')h.textContent='ID001 ASSIGNED';if(p&&p.textContent!=='Current Work · Press START to begin waiting time')p.textContent='Current Work · Press START to begin waiting time';
     }
     const top=root.querySelector('.v75s-top');
     if(top&&!root.querySelector('.v130-id001-current')){
       top.insertAdjacentHTML('afterend','<div class="v75s-hero v130-id001-current"><div><div class="v75s-jno">CURRENT WORK : <b>ID001</b></div><div class="v75s-vehicle">WAITING TIME</div><div class="v75s-reg">Assigned · Not started</div><button class="v75s-start" onclick="start(&quot;ID001&quot;)">▶ START ID001</button></div><div class="v75s-gear" style="margin-left:auto">◷</div></div>');
     }
   }

   // ID001 never shows Allocated / Suggested / Remaining / Exceeded fields.
   if(activeHold){
     const pair=root.querySelector('.v75s-timepair');if(pair)pair.style.gridTemplateColumns='1fr';
     const remaining=root.querySelector('#v80RemainingGauge');if(remaining)remaining.style.display='none';
     const metrics=root.querySelector('.v75s-metrics');
     if(metrics){
       const currentID001=a&&typeof totalForAssignment==='function'?Math.max(0,+totalForAssignment(a)||0):Math.max(0,(Date.now()-(+active.start||Date.now()))/60000);
       let value=metrics.querySelector('.v130-id001-metric #currentActual');
       if(!value){
         metrics.innerHTML='<div class="v75s-metric actual v130-id001-metric" style="grid-column:1/-1"><span>ID001 WAITING TIME</span><b id="currentActual">'+fm(currentID001)+'</b></div>';
         value=metrics.querySelector('.v130-id001-metric #currentActual');
       }
       if(value&&value.textContent!==fm(currentID001))value.textContent=fm(currentID001);
     }
   }

   // Hide duplicate ID001 allotted card. Paused normal jobs remain visible and can be resumed;
   // if ID001 is running, their button is enabled and START will auto-stop ID001 first.
   root.querySelectorAll('.v75s-card').forEach(card=>{
     const label=(card.querySelector('.v75s-card-top b')?.textContent||'').trim();
     if(label==='JOB : ID001'){card.style.display=root.querySelector('.v130-id001-current')?'none':'';return}
     if(activeHold){
       const b=card.querySelector('.v75s-start');
       const m=label.match(/^JOB\s*:\s*(.+)$/);
       if(b&&m){if(b.disabled)b.disabled=false;if(b.textContent!=='▶ RESUME / START')b.textContent='▶ RESUME / START';const action="start('"+String(m[1]).replace(/'/g,"\\\\'")+"')";if(b.getAttribute('onclick')!==action)b.setAttribute('onclick',action)}
     }
   });
   const count=root.querySelector('.v75s-count');
   if(count){
     const n=[...root.querySelectorAll('.v75s-grid .v75s-card')].filter(card=>card.style.display!=='none').length;const label=n+' Job'+(n===1?'':'s');if(count.textContent!==label)count.textContent=label;
   }

   // Monthly figures: productive and waiting hours remain separate, while Normal Working Hours includes both.
   const now=new Date(),from=+new Date(now.getFullYear(),now.getMonth(),1),to=+new Date(now.getFullYear(),now.getMonth()+1,1);
   const prod=productive(me.id,from,to),hold=waiting(me.id,from,to),normal=prod+hold;
   const grid=root.querySelector('.month-summary .v81-month-grid');
   if(grid){
     [...grid.querySelectorAll('.v81-month-orb')].forEach(box=>{
       const label=box.querySelector('span'),value=box.querySelector('b');if(!label||!value)return;
       const t=(label.textContent||'').trim();
       if(t==='Suggested Time'){label.textContent='Productive Suggested'}
       if(t==='Actual Time'){label.textContent='Productive Actual';value.textContent!==fm(prod)&&(value.textContent=fm(prod))}
       if(t==='Remaining Time'||t==='Over Suggested'){label.textContent='Productive '+t}
     });
     if(!grid.querySelector('.v130-id001-hours'))grid.insertAdjacentHTML('beforeend','<div class="v81-month-orb v81-m8 v130-id001-hours"><b>'+fm(hold)+'</b><span>ID001 Hours</span></div>');
     else {const value=grid.querySelector('.v130-id001-hours b');if(value&&value.textContent!==fm(hold))value.textContent=fm(hold)}
     if(!grid.querySelector('.v130-normal-hours'))grid.insertAdjacentHTML('beforeend','<div class="v81-month-orb v81-m2 v130-normal-hours"><b>'+fm(normal)+'</b><span>Normal Working Hours</span></div>');
     else {const value=grid.querySelector('.v130-normal-hours b');if(value&&value.textContent!==fm(normal))value.textContent=fm(normal)}
   }
 }
 window.v130ApplyEmployeeID001UI=applyEmployeeUI;
 const priorEmployeeRender=window.renderEmployee;
 window.renderEmployee=function(){const r=typeof priorEmployeeRender==='function'?priorEmployeeRender.apply(this,arguments):undefined;setTimeout(applyEmployeeUI,0);return r};
 setInterval(()=>{if(me?.role==='Employee')applyEmployeeUI()},1000);

 window.v130ID001NormalWorkingAuthority=true;
})();


/* SUPERVISOR MODAL CLOSE AUTHORITY — every Supervisor popup must be escapable. */
(function(){'use strict';
 const previous=window.showSupervisorModal;
 if(typeof previous!=='function'||window.v150SupervisorModalCloseReady)return;
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 window.showSupervisorModal=function(title,body){
   const safeTitle=esc(title||'Details');
   const content=String(body||'');
   const header='<div class="v150-supervisor-modal-head"><h2>'+safeTitle+'</h2><button type="button" class="secondary v150-supervisor-modal-close" onclick="closeModal()" aria-label="Close">✕ CLOSE</button></div>';
   return previous.call(this,'',header+content);
 };
 const st=document.createElement('style');st.id='v150SupervisorModalCloseStyle';st.textContent=
   '.v150-supervisor-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 14px}.v150-supervisor-modal-head h2{margin:0;min-width:0;line-height:1.15}.v150-supervisor-modal-close{flex:0 0 auto!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:82px!important;min-height:42px!important;padding:8px 12px!important;border-radius:12px!important;font-weight:900!important;visibility:visible!important;opacity:1!important;position:relative!important;z-index:5!important}@media(max-width:420px){.v150-supervisor-modal-head h2{font-size:20px!important}.v150-supervisor-modal-close{min-width:72px!important;padding:7px 9px!important;font-size:11px!important}}';
 document.head.appendChild(st);
 window.v150SupervisorModalCloseReady=true;
})();

/* V157 EMPLOYEE LIVE REFRESH AUTHORITY — one final scheduler for employee-only UI refresh work. */
(function(){'use strict';
 function refresh(){
   if(!me||me.role!=='Employee')return;
   try{if(typeof window.refreshActiveRunningTime==='function')window.refreshActiveRunningTime()}catch(e){console.warn('Employee running refresh failed',e)}
   try{if(typeof window.v130ApplyEmployeeID001UI==='function')window.v130ApplyEmployeeID001UI()}catch(e){console.warn('Employee ID001 UI refresh failed',e)}
 }
 // Retire independent employee UI timers after all legacy layers have loaded.
 ['v752EmployeeTimer','v755EmployeeBreakdownTimer','v157EmployeeLiveTimer'].forEach(k=>{try{if(window[k]){clearInterval(window[k]);clearTimeout(window[k])}}catch(_){}});
 window.v157EmployeeLiveRefresh=refresh;
 const scheduleEmployee=()=>{clearTimeout(window.v157EmployeeLiveTimer);window.v157EmployeeLiveTimer=setTimeout(()=>{if(document.visibilityState==='visible')refresh();scheduleEmployee()},document.visibilityState==='visible'?1000:30000)};scheduleEmployee();
 window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 const prior=window.renderEmployee;
 window.renderEmployee=function(){const r=typeof prior==='function'?prior.apply(this,arguments):undefined;setTimeout(refresh,0);return r};
 window.v157EmployeeLiveAuthority=true;
})();

/* V134
})();


/* V134 SUPERVISOR VEHICLE LOGO AUTHORITY — use the same Job Card brand mapping as Employee cards. */
(function(){'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const logo=j=>{let b=typeof window.v132JobBrandInfo==='function'?window.v132JobBrandInfo(j):null;if(!b&&window.v131VehicleBrandAuthority){const n=window.v131VehicleBrandAuthority.infer(String(j?.brand||'')+' '+String(j?.vehicle||''));const map={'Toyota':'toyota.svg','Nissan':'nissan-logo.svg','Infiniti':'infiniti-logo.svg','Lexus':'lexus.svg','Mercedes-Benz':'mercedes-benz.svg','BMW':'bmw.svg','Land Rover':'land-rover.svg','Porsche':'porsche.svg','Audi':'audi.svg','Volkswagen':'volkswagen.svg','Volvo':'volvo.svg','Mitsubishi':'mitsubishi.svg','Mazda':'mazda.svg','Jeep':'jeep.svg','Hyundai':'hyundai-logo.svg','Kia':'kia-logo.svg','Genesis':'genesis-logo.svg','Honda':'honda.svg','Ford':'ford.svg','Chevrolet':'chevrolet.svg','GMC':'gmc.svg','BYD':'byd-logo.svg','Jetour':'jetour.svg','Geely':'geely.svg','Lincoln':'lincoln.svg','Chrysler':'chrysler.svg','Isuzu':'isuzu.svg','RAM':'ram.svg','Suzuki':'suzuki.svg','Renault':'renault.svg','Peugeot':'peugeot.svg','Citroën':'citroen.svg','Škoda':'skoda.svg','Bentley':'bentley.svg','Rolls-Royce':'rolls-royce.svg','Aston Martin':'aston-martin.svg','Ferrari':'ferrari.svg','McLaren':'mclaren.svg','MAN':'man.svg','GWM':'gwm.svg','MG':'mg.svg','Shacman':'shacman.svg'};if(n&&map[n])b={name:n,file:map[n]}}return b?'<div class="v132-supervisor-logo v82-brand-logo" title="'+esc(b.name)+'"><img src="vehicle-logos/'+esc(b.file)+'" alt="'+esc(b.name)+' logo"></div>':'<div class="v132-supervisor-logo v82-logo-fallback"><span class="v80-generic-car">🚘</span></div>'};
 const old=window.v132OpenSupervisorJobFull;if(typeof old==='function'&&!old.v134logo){const w=function(no){const r=old.apply(this,arguments);setTimeout(()=>{if(me?.role!=='Supervisor')return;const j=(state.jobs||[]).find(x=>x&&String(x.no||'').trim().toUpperCase()===String(no||'').trim().toUpperCase());const v=document.querySelector('#modal .v132-vehicle');if(!j||!v||v.querySelector('.v132-supervisor-logo'))return;v.insertAdjacentHTML('afterbegin',logo(j))},0);return r};w.v134logo=true;window.v132OpenSupervisorJobFull=w}
 function cards(){if(me?.role!=='Supervisor')return;document.querySelectorAll('#modal .v132-jc-card').forEach(card=>{if(card.querySelector('.v132-supervisor-logo'))return;const m=String(card.getAttribute('onclick')||'').match(/v132OpenSupervisorJobFull\('([^']+)'\)/);if(!m)return;const j=(state.jobs||[]).find(x=>x&&String(x.no||'').trim().toUpperCase()===String(m[1]).trim().toUpperCase());if(j)card.querySelector('.v132-jc-top')?.insertAdjacentHTML('afterend',logo(j))})}
 window.v166SupervisorLogoCards=cards;
 if(!document.getElementById('v134SupervisorLogoStyle')){const st=document.createElement('style');st.id='v134SupervisorLogoStyle';st.textContent='.v132-jc-card .v132-supervisor-logo{margin:8px 0 2px;width:48px;height:32px}.v132-vehicle>.v132-supervisor-logo{width:64px;height:46px;align-self:center;justify-self:center}.v132-supervisor-logo img{width:100%!important;height:100%!important;object-fit:contain!important}';document.head.appendChild(st)}
})();

/* V134 modal close de-duplication: keep one visible CLOSE control per modal.
   Action buttons such as BACK, CANCEL, SAVE and STOP are intentionally untouched. */
(function(){
 function v134DeduplicateModalClose(){
  const modal=document.getElementById('modal');if(!modal||modal.classList.contains('hidden'))return;
  const buttons=[...modal.querySelectorAll('button')];
  const closes=buttons.filter(b=>{
   const t=String(b.textContent||'').replace(/[✕×]/g,'').trim().toUpperCase();
   const oc=String(b.getAttribute('onclick')||'');
   return t==='CLOSE'&&(oc.includes('closeModal')||oc.includes('closeSupervisorModal'));
  });
  closes.slice(1).forEach(b=>b.remove());
 }
 window.v166DeduplicateModalClose=v134DeduplicateModalClose;
})();


/* V134 SUPERVISOR + MANAGER READABILITY — modest global type increase, layout-safe. */
(function(){
 if(document.getElementById('v134RoleReadability'))return;
 const st=document.createElement('style');st.id='v134RoleReadability';
 st.textContent=`
 #supervisorView,#managerView{font-size:15px!important;line-height:1.38}
 #supervisorView button,#managerView button{font-size:13px!important;font-weight:850;line-height:1.25}
 #supervisorView h2,#managerView h2{font-size:21px!important;line-height:1.2}
 #supervisorView h3,#managerView h3{font-size:16px!important;line-height:1.25}
 #supervisorView small,#managerView small{font-size:11px!important;line-height:1.3}
 #supervisorView .muted,#managerView .muted,#supervisorView .notice,#managerView .notice{font-size:12px!important;line-height:1.4}
 #supervisorView label,#managerView label{font-size:12px!important;font-weight:800}
 #supervisorView input,#supervisorView select,#supervisorView textarea,#managerView input,#managerView select,#managerView textarea{font-size:14px!important}
 #supervisorView table,#managerView table{font-size:12px!important}
 #supervisorView th,#managerView th{font-size:11px!important}
 #modal .modal-box{font-size:14px;line-height:1.38}
 #modal .modal-box button{font-size:13px;font-weight:850;line-height:1.25}
 #modal .modal-box h2{font-size:20px;line-height:1.2}
 #modal .modal-box h3{font-size:16px;line-height:1.25}
 #modal .modal-box label{font-size:12px;font-weight:800}
 #modal .modal-box input,#modal .modal-box select,#modal .modal-box textarea{font-size:14px}
 #modal .modal-box table{font-size:12px}
 #modal .modal-box th{font-size:11px}
 #modal .modal-box .muted,#modal .modal-box .notice,#modal .modal-box small{font-size:11.5px;line-height:1.4}
 @media(max-width:480px){
  #supervisorView,#managerView{font-size:14px!important}
  #supervisorView button,#managerView button,#modal .modal-box button{font-size:12.5px!important}
  #supervisorView h3,#managerView h3,#modal .modal-box h3{font-size:15px!important}
 }`;
 document.head.appendChild(st);
})();


/* V134 UNIFIED WORK STATUS COLOURS — same semantic colours on every dashboard/modal. */
(function(){
 if(document.getElementById('v134UnifiedStatusColours'))return;
 const st=document.createElement('style');st.id='v134UnifiedStatusColours';
 st.textContent=`
 :root{--zuk-start-bg:#dbeafe;--zuk-start-fg:#1e40af;--zuk-run-bg:#d1fae5;--zuk-run-fg:#166534;--zuk-pause-bg:#fef3c7;--zuk-pause-fg:#92400e;--zuk-over-bg:#fee2e2;--zuk-over-fg:#991b1b;--zuk-idle-bg:#f6e5b9;--zuk-idle-fg:#704500;--zuk-finish-bg:#e2e8f0;--zuk-finish-fg:#334155}
 #employeeView .v75s-start:not([disabled]),#supervisorView .v132-jc-card.new,#managerView .status-not-started{background:var(--zuk-start-bg)!important;color:var(--zuk-start-fg)!important;border-color:#93c5fd!important}
 #employeeView .v75s-card.running,#supervisorView .v132-jc-card.working,#supervisorView .v132-full.working .v132-status,#managerView .status-working,#modal .status-working{background:var(--zuk-run-bg)!important;color:var(--zuk-run-fg)!important;border-color:#6bbd8a!important}
 #employeeView .v75s-card.paused,#supervisorView .v132-jc-card.paused,#supervisorView .v132-full.paused .v132-status,#managerView .status-paused,#modal .status-paused{background:var(--zuk-pause-bg)!important;color:var(--zuk-pause-fg)!important;border-color:#d4ad38!important}
 #employeeView .v75s-card.over,#supervisorView .v132-jc-card.exceeded,#supervisorView .v132-full.exceeded .v132-status,#managerView .status-exceeded,#modal .status-exceeded{background:var(--zuk-over-bg)!important;color:var(--zuk-over-fg)!important;border-color:#df8585!important}
 #employeeView .v75s-card.ideal,#supervisorView .status-id001,#managerView .status-id001,#modal .status-id001{background:var(--zuk-idle-bg)!important;color:var(--zuk-idle-fg)!important;border-color:#d3ae67!important}
 #supervisorView .v132-jc-card.completed,#managerView .status-completed,#modal .status-completed{background:var(--zuk-finish-bg)!important;color:var(--zuk-finish-fg)!important;border-color:#94a3b8!important}
 .v134-status-key{font-weight:900}
 `;
 document.head.appendChild(st);
})();


/* V134 EMPLOYEE IDENTITY COLOUR AUTHORITY — one department colour everywhere. */
(function(){'use strict';
 if(document.getElementById('v134EmployeeIdentityColours'))return;
 const st=document.createElement('style');st.id='v134EmployeeIdentityColours';st.textContent=`
 :root{--zuk-emp-painter:#175cd3;--zuk-emp-denter:#7a5af8;--zuk-emp-mechanic:#087e8b;--zuk-emp-supervisor:#b54708}
 .zuk-emp-name{font-weight:900!important}
 .zuk-emp-painter{color:var(--zuk-emp-painter)!important}.zuk-emp-denter{color:var(--zuk-emp-denter)!important}.zuk-emp-mechanic{color:var(--zuk-emp-mechanic)!important}.zuk-emp-supervisor{color:var(--zuk-emp-supervisor)!important}
 .zuk-emp-name:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:currentColor;margin-right:5px;vertical-align:1px}
 `;document.head.appendChild(st);
 function cls(id){let u;try{u=(window.users||[]).find(x=>x&&String(x.id)===String(id))||user(id)}catch(_){u=null}const d=String(u?.department||u?.role||'').toLowerCase();return 'zuk-emp-name '+(d.includes('paint')?'zuk-emp-painter':d.includes('dent')?'zuk-emp-denter':d.includes('mech')?'zuk-emp-mechanic':d.includes('super')?'zuk-emp-supervisor':'')}
 window.zukaitEmployeeIdentityClass=cls;
 function apply(root=document){if(!root)return;root.querySelectorAll('[data-emp],[data-emp-id],[data-employee-id],[data-technician]').forEach(el=>{const id=el.getAttribute('data-emp')||el.getAttribute('data-emp-id')||el.getAttribute('data-employee-id')||el.getAttribute('data-technician');if(id)el.classList.add(...cls(id).split(' '))})}
 window.zukaitApplyEmployeeIdentityColours=apply;
 let identityPending=false;const scheduleIdentity=()=>{if(identityPending)return;identityPending=true;requestAnimationFrame(()=>{identityPending=false;apply(document)})};const obs=new MutationObserver(scheduleIdentity);obs.observe(document.body,{childList:true,subtree:true});setTimeout(scheduleIdentity,0);
})();


/* V134 SUPERVISOR QUICK ENTRY VOICE ASSIST */
(function(){'use strict';
 function box(){return document.getElementById('v143VoiceStatus')}
 window.v143StartVoiceEntry=function(){const b=box();if(b){b.textContent='Listening... Say job card, vehicle, year, registration, technician and time.';b.classList.remove('hidden')}if(window.AndroidBridge&&typeof AndroidBridge.startNativeVoiceRecognition==='function')AndroidBridge.startNativeVoiceRecognition();else if(b)b.textContent='Voice entry is available in the Android app.'};
 window.v143ApplyVoiceEntry=function(text){const raw=String(text||'').trim(),low=raw.toLowerCase(),put=(id,v)=>{const e=document.getElementById(id);if(e&&v)e.value=String(v).trim()};const jc=(raw.match(/(?:job\s*card|jc)\s*(?:number|no)?\s*([a-z0-9-]+)/i)||[])[1];if(jc)put('newNo',jc.toUpperCase());const yr=(raw.match(/\b(19\d{2}|20\d{2})\b/)||[])[1];if(yr)put('newYear',yr);const reg=(raw.match(/(?:registration|reg)\s*(?:number|no)?\s*([a-z0-9 -]+?)(?=\s+(?:technician|tech|time|allocated|hours?|minutes?)\b|$)/i)||[])[1];if(reg)put('newReg',reg.toUpperCase());const n=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,'');const q=n(raw),tech=(window.users||[]).filter(u=>u&&u.role==='Employee').sort((a,b)=>String(b.name||'').length-String(a.name||'').length).find(u=>q.includes(n(u.name||u.id)));if(tech){const e=document.getElementById('se');if(e)e.value=tech.id}const h=low.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)/),m=low.match(/(\d+)\s*(?:minutes?|mins?)/);if(h){const mins=Math.round(parseFloat(h[1])*60)+(m?parseInt(m[1],10):0);if(mins>0)put('st',(mins/60).toFixed(2))}let v=raw;if(jc)v=v.replace(new RegExp('(?:job\\s*card|jc)\\s*(?:number|no)?\\s*'+jc,'i'),' ');if(yr)v=v.replace(yr,' ');if(reg)v=v.replace(reg,' ');if(tech)v=v.replace(tech.name,' ');v=v.replace(/\b(?:registration|reg|technician|tech|allocated|time)\b/ig,' ').replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\b/ig,' ').replace(/\s+/g,' ').trim();if(v)put('newVehicle',v);const b=box();if(b){b.textContent='Transcript: '+raw+' — Check the filled fields, then press Create Job + Assign.';b.classList.remove('hidden')}};
 const prior=window.v69OnVoiceResult;window.v69OnVoiceResult=function(text,error){if(document.getElementById('v143VoiceStatus')){const b=box();if(error){if(b){b.textContent=error;b.classList.remove('hidden')}return}return window.v143ApplyVoiceEntry(text)}if(typeof prior==='function')return prior.apply(this,arguments)};
 function enhance(){if(!window.me||me.role!=='Supervisor')return;const q=document.querySelector('#supervisorView .v143-quick');if(!q||document.getElementById('v143VoiceEntry'))return;const b=document.createElement('button');b.id='v143VoiceEntry';b.type='button';b.className='v143-voice-entry';b.textContent='🎤 VOICE ENTRY';b.onclick=window.v143StartVoiceEntry;q.parentNode.insertBefore(b,q);const x=document.createElement('div');x.id='v143VoiceStatus';x.className='v143-voice-status hidden';q.parentNode.insertBefore(x,q)}
 let voicePending=false;const scheduleVoice=()=>{if(voicePending)return;voicePending=true;requestAnimationFrame(()=>{voicePending=false;enhance()})};new MutationObserver(scheduleVoice).observe(document.body,{childList:true,subtree:true});setTimeout(scheduleVoice,0);
 const st=document.createElement('style');st.textContent='#supervisorView .v143-voice-entry{width:100%;min-height:42px;margin:0 0 8px!important;border-radius:10px!important;background:#e8f1ff!important;color:#174ea6!important;border:1px solid #b8d1f5!important;font-weight:900!important}#supervisorView .v143-voice-status{margin:0 0 8px;padding:8px 10px;border-radius:9px;background:#f0f7ff;border:1px solid #cfe2fa;color:#334155;font-size:11px;line-height:1.35}#supervisorView .v143-voice-status.hidden{display:none!important}';document.head.appendChild(st);
})();

/* V152 VEHICLE YEAR AUTHORITY — one normalizer/validator for create + edit flows. */
(function(){'use strict';
 window.zukaitVehicleYear=function(v){
   const raw=String(v??'').trim();
   if(!raw)return {ok:true,value:''};
   const digits=raw.replace(/[^0-9]/g,'');
   if(digits.length!==4)return {ok:false,value:raw};
   const n=Number(digits),max=(new Date()).getFullYear()+1;
   if(!Number.isInteger(n)||n<1900||n>max)return {ok:false,value:digits};
   return {ok:true,value:digits};
 };
 window.zukaitReadVehicleYear=function(id){const e=document.getElementById(id),r=window.zukaitVehicleYear(e?.value);if(r.ok&&e)e.value=r.value;return r};
})();

/* V151 AVAILABLE WORKERS READABILITY — employee identity colour + larger names. */
(function(){if(document.getElementById('v151AvailableWorkersStyle'))return;const s=document.createElement('style');s.id='v151AvailableWorkersStyle';s.textContent='.v151-available-workers .v151-available-worker{border-left:6px solid var(--emp,#64748b)!important;background:linear-gradient(135deg,var(--emp-soft,#f8fafc),#fff)!important}.v151-available-workers .v151-worker-name{font-size:18px!important;line-height:1.2!important;font-weight:950!important;color:var(--emp-ink,#172033)!important;letter-spacing:.1px}.v151-available-workers .v84-tech-name{align-items:center!important;gap:8px!important}.v151-available-workers .v84-status{flex:0 0 auto!important}';document.head.appendChild(s)})();


/* V158 EV CARD AUTHORITY */
(()=>{
  const isEV=v=>/(^|[\s\-_/])ev($|[\s\-_/])/i.test(String(v||''));
  const jobForCard=card=>{
    const no=card?.dataset?.job||card?.getAttribute?.('data-job');
    return no?(state.jobs||[]).find(j=>j&&String(j.no)===String(no)):null;
  };
  const ensureEV=card=>{
    const j=jobForCard(card);
    const vehicle=String(j?.vehicle||'');
    if(!isEV(vehicle)){card?.classList?.remove('v158-ev-card');return;}
    card.classList.add('v158-ev-card');
    const mark=card.querySelector('.v82-vehicle-mark');
    if(mark&&!mark.querySelector('.v82-ev-badge')) mark.insertAdjacentHTML('beforeend','<span class="v82-ev-badge">⚡ EV</span>');
  };
  const apply=()=>{
    document.querySelectorAll('[data-job]').forEach(ensureEV);
    const s=me?(window.zukaitEmployeeDisplaySession?.(me.id)||null):null;
    if(s){
      const j=(state.jobs||[]).find(x=>x&&x.no===s.job);
      const mark=document.querySelector('#employeeView .v75s-shell .v82-vehicle-mark');
      const shell=mark?.closest('.v75s-card,.v75s-hero');
      if(j&&isEV(j.vehicle)){
        shell?.classList.add('v158-ev-card');
        if(mark&&!mark.querySelector('.v82-ev-badge'))mark.insertAdjacentHTML('beforeend','<span class="v82-ev-badge">⚡ EV</span>');
      }
    }
  };
  const css=document.createElement('style');
  css.textContent='.v158-ev-card{background-image:linear-gradient(rgba(220,252,231,.38),rgba(220,252,231,.38))!important}.v158-ev-card .v82-ev-badge{box-shadow:0 2px 7px rgba(22,101,52,.16)}';
  document.head.appendChild(css);
  apply();
  window.v158ApplyEVCardAuthority=apply;
})();


/* V159 HEAVY VEHICLE CLASS AUTHORITY */
(()=>{
  const heavyClass=v=>{
    const s=String(v||'').toLowerCase().replace(/[_-]+/g,' ');
    if(/\bprime\s*mover(s)?\b|\btractor\s*(head|unit)?\b/.test(s))return 'PRIME MOVER';
    if(/\b3\s*(ton|tonne|t)\b/.test(s))return '3 TON';
    if(/\b7\s*(ton|tonne|t)\b/.test(s))return '7 TON';
    if(/\b10\s*(ton|tonne|t)\b/.test(s))return '10 TON';
    return '';
  };
  const apply=()=>{
    document.querySelectorAll('[data-job]').forEach(card=>{
      const no=card.dataset.job,j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no));
      const cls=heavyClass(j?.vehicle);
      let badge=card.querySelector('.v159-heavy-badge');
      if(!cls){badge?.remove();return;}
      if(!badge){
        badge=document.createElement('span');badge.className='v159-heavy-badge';
        const mark=card.querySelector('.v82-vehicle-mark')||card.querySelector('.v75s-card-top')||card;
        mark.appendChild(badge);
      }
      if(badge.textContent!==cls)badge.textContent=cls;
    });
  };
  const css=document.createElement('style');
  css.textContent='.v159-heavy-badge{display:inline-flex;align-items:center;white-space:nowrap;padding:5px 8px;border-radius:10px;background:#f1f5f9;border:1px solid #94a3b8;color:#334155;font-size:10px;font-weight:1000;letter-spacing:.3px}';
  document.head.appendChild(css);
  apply();
  window.v159HeavyVehicleClass=heavyClass;
  window.v159ApplyHeavyVehicleClass=apply;
})();


/* V160 HEAVY BRAND AUTHORITY */
(()=>{
 const defs=[
  ['Hino','hino.svg',/\bhino\b/i],
  ['FUSO','fuso.svg',/\b(?:fuso|canter)\b/i],
  ['UD Trucks','ud-trucks.svg',/\b(?:ud trucks?|nissan ud|quon|quester|kuzer)\b/i],
  ['Scania','scania.svg',/\bscania\b/i],
  ['Iveco','iveco.svg',/\biveco\b/i],
  ['DAF','daf.svg',/\bdaf\b/i],
  ['Renault Trucks','renault-trucks.svg',/\brenault trucks?\b/i],
  ['Tata Motors','tata-motors.svg',/\b(?:tata motors?|tata truck)\b/i],
  ['Ashok Leyland','ashok-leyland.svg',/\b(?:ashok leyland|leyland)\b/i]
 ];
 window.v160HeavyBrandInfo=v=>{const s=String(v||'');for(const [name,file,re] of defs)if(re.test(s))return{name,file};return null};
 const apply=()=>{
  document.querySelectorAll('[data-job]').forEach(card=>{
   const no=card.dataset.job,j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no));
   const b=window.v160HeavyBrandInfo(j?.brand||j?.vehicle);
   if(!b)return;
   let mark=card.querySelector('.v82-vehicle-mark');
   if(!mark)return;
   let logo=mark.querySelector('.v82-brand-logo');
   const html='<div class="v82-brand-logo v160-heavy-brand" title="'+b.name+'"><img src="vehicle-logos/'+b.file+'" alt="'+b.name+' logo"></div>';
   if(logo){
     if(!logo.classList.contains('v160-heavy-brand')||logo.querySelector('img')?.getAttribute('src')!=='vehicle-logos/'+b.file)logo.outerHTML=html;
   }else mark.insertAdjacentHTML('afterbegin',html);
  });
 };
 apply();
 window.v160ApplyHeavyBrandAuthority=apply;
})();


/* V161 OMAN BRAND AUTHORITY */
(()=>{
 const defs=[
 ['Tesla','tesla.svg',/\b(?:tesla|model\s*[3sxy]|cybertruck)\b/i,true],
 ['Changan','changan.svg',/\bchangan\b/i,false],['Chery','chery.svg',/\b(?:chery|tiggo|arrizo|himla)\b/i,false],
 ['Haval','haval.svg',/\bhaval\b/i,false],['Tank','tank.svg',/\btank\s*(?:300|400|500|700)?\b/i,false],
 ['JAC','jac.svg',/\bjac\b/i,false],['BAIC','baic.svg',/\bbaic\b/i,false],['GAC','gac.svg',/\b(?:gac|trumpchi)\b/i,false],
 ['Bestune','bestune.svg',/\bbestune\b/i,false],['Maxus','maxus.svg',/\bmaxus\b/i,false],['Dongfeng','dongfeng.svg',/\bdongfeng\b/i,false],
 ['Foton','foton.svg',/\bfoton\b/i,false],['OMODA','omoda.svg',/\bomoda\b/i,false],['JAECOO','jaecoo.svg',/\bjaecoo\b/i,false],
 ['EXEED','exeed.svg',/\bexeed\b/i,false],['Deepal','deepal.svg',/\bdeepal\b/i,true],['Hongqi','hongqi.svg',/\bhongqi\b/i,false],
 ['Soueast','soueast.svg',/\bsoueast\b/i,false],['Dodge','dodge.svg',/\bdodge\b/i,false],['Subaru','subaru.svg',/\bsubaru\b/i,false],
 ['Polestar','polestar.svg',/\bpolestar\b/i,true],['Lucid','lucid.svg',/\blucid\b/i,true],['Zeekr','zeekr.svg',/\bzeekr\b/i,true],
 ['XPeng','xpeng.svg',/\b(?:xpeng|x\s*peng)\b/i,true],['NIO','nio.svg',/\bnio\b/i,true],['Voyah','voyah.svg',/\bvoyah\b/i,true],
 ['VinFast','vinfast.svg',/\bvin\s*fast\b/i,true],['AVATR','avatr.svg',/\bavatr\b/i,true],['ROX','rox.svg',/\brox\b/i,true],
 ['Li Auto','li-auto.svg',/\b(?:li auto|lixiang)\b/i,true],['Seres','seres.svg',/\bseres\b/i,true]
 ];
 window.v161OmanBrandInfo=v=>{const s=String(v||'');for(const [name,file,re,ev] of defs)if(re.test(s))return{name,file,ev};return null};
 const apply=()=>{
  document.querySelectorAll('[data-job]').forEach(card=>{
   const no=card.dataset.job,j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no)); if(!j)return;
   const b=window.v161OmanBrandInfo([j.brand,j.make,j.model,j.vehicle].filter(Boolean).join(' ')); if(!b)return;
   const mark=card.querySelector('.v82-vehicle-mark'); if(!mark)return;
   const old=mark.querySelector('.v82-brand-logo');
   const html='<div class="v82-brand-logo v161-oman-brand" title="'+b.name+'"><img src="vehicle-logos/'+b.file+'" alt="'+b.name+' logo"></div>';
   if(old){
     if(!old.classList.contains('v161-oman-brand')||old.querySelector('img')?.getAttribute('src')!=='vehicle-logos/'+b.file)old.outerHTML=html;
   }else mark.insertAdjacentHTML('afterbegin',html);
   const explicitEV=/(^|[\s\-_/])ev($|[\s\-_/])/i.test([j.brand,j.make,j.model,j.vehicle].filter(Boolean).join(' '));
   if((b.ev||explicitEV)&&!mark.querySelector('.v82-ev-badge'))mark.insertAdjacentHTML('beforeend','<span class="v82-ev-badge">⚡ EV</span>');
  });
 };
 apply();
 window.v161ApplyOmanBrandAuthority=apply;
})();

/* V166 CONSOLIDATED DOM DECORATION OBSERVER — one scheduler for modal cleanup, logos, EV and vehicle badges. */
(()=>{'use strict';let pending=false;const apply=()=>{pending=false;try{window.v166DeduplicateModalClose?.()}catch(_){}try{window.v166SupervisorLogoCards?.()}catch(_){}try{window.v158ApplyEVCardAuthority?.()}catch(_){}try{window.v159ApplyHeavyVehicleClass?.()}catch(_){}try{window.v160ApplyHeavyBrandAuthority?.()}catch(_){}try{window.v161ApplyOmanBrandAuthority?.()}catch(_){}};const schedule=()=>{if(pending)return;pending=true;requestAnimationFrame(apply)};const start=()=>{const root=document.body;if(!root)return;window.v166DecorationObserver?.disconnect?.();window.v166DecorationObserver=new MutationObserver(schedule);window.v166DecorationObserver.observe(root,{childList:true,subtree:true});schedule()};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();window.v166ApplyDecorations=apply})();


/* V184 MANAGER OUTPUT NAVIGATION — every Manager print/PDF/share modal has Back/Close. */
(function(){'use strict';
 function apply(){
   if(!window.me||me.role!=='Manager')return;
   const modal=document.getElementById('modal');if(!modal)return;
   const scope=modal.querySelector('.modal-content,#modalContent')||modal;
   const buttons=[...scope.querySelectorAll('button')];
   if(!buttons.some(b=>/\b(print|pdf|share|whatsapp)\b/i.test(String(b.textContent||''))))return;
   if(buttons.some(b=>/\b(close|back)\b/i.test(String(b.textContent||''))))return;
   const bar=document.createElement('div');bar.className='v184-manager-output-nav';
   bar.innerHTML='<button type="button" class="secondary" onclick="closeModal()">← BACK / CLOSE</button>';
   scope.insertBefore(bar,scope.firstChild);
 }
 let navPending=false;const scheduleNav=()=>{if(navPending)return;navPending=true;requestAnimationFrame(()=>{navPending=false;apply()})};const obs=new MutationObserver(scheduleNav);
 function start(){if(document.body)obs.observe(document.body,{childList:true,subtree:true});setTimeout(scheduleNav,0)}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 window.v184ApplyManagerOutputNavigation=apply;
 const s=document.createElement('style');s.id='v184ManagerOutputNavigationStyle';s.textContent='.v184-manager-output-nav{display:flex;justify-content:flex-end;margin:0 0 8px}.v184-manager-output-nav button{width:auto!important;min-height:30px!important;padding:6px 10px!important;border-radius:9px!important;font-size:10px!important;font-weight:900!important}';document.head.appendChild(s);
})();

/* V204 Employee mobile visual polish only: preserves workflow, timers, calculations and click handlers. */
(()=>{if(document.getElementById('v204EmployeePolish'))return;const s=document.createElement('style');s.id='v204EmployeePolish';s.textContent=`
@media(max-width:799px){
.v75s .v75s-top{gap:8px!important}
.v75s .v75s-live,.v75s .v75s-clock{min-height:78px!important;padding:10px!important}
.v75s .v75s-live h2{font-size:13px!important}.v75s .v75s-live p{font-size:9px!important;line-height:1.25!important}.v75s .v75s-clock b{font-size:16px!important}
.v75s .v75s-job{padding:10px!important}.v75s .v75s-job h3{font-size:14px!important}.v75s .v75s-job .small,.v75s .v75s-job small{color:#52647a!important}.v75s .v75s-card-top .v75s-badge{background:#f59e0b!important;color:#3b2200!important;border:1px solid #d97706!important;box-shadow:0 2px 7px rgba(180,108,0,.22)!important;font-weight:900!important;padding:4px 8px!important}
.v75s .month-summary .v104-month-progress{gap:9px!important;margin:9px 0 11px!important}
.v75s .month-summary .v104-progress{min-height:78px!important;padding:10px 8px!important;border-radius:17px!important;box-shadow:0 6px 15px rgba(31,41,55,.09)!important}
.v75s .month-summary .v104-progress b{font-size:21px!important;margin-top:5px!important}.v75s .month-summary .v104-progress span{font-size:9px!important;color:#344054!important}
.v75s .month-summary .v81-month-grid{gap:9px!important;padding:7px 0 3px!important}
.v75s .month-summary .v81-month-orb{min-height:74px!important;border-radius:23px!important;padding:10px!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 6px 15px rgba(31,41,55,.09)!important}
.v75s .month-summary .v81-month-orb:after{height:17px!important}.v75s .month-summary .v81-month-orb b{font-size:20px!important}.v75s .month-summary .v81-month-orb span{font-size:9px!important;margin-top:5px!important;color:#344054!important}
.v75s .month-summary .v81-month-grid .v130-normal-hours{grid-column:1/-1!important;max-width:none!important;width:100%!important;justify-self:stretch!important;min-height:68px!important}
.v75s .v89-employee-control{min-height:78px!important;padding:11px!important}.v75s .v89-employee-control .section-title{margin-bottom:5px!important}
.v75s .compact-control:not(.v89-employee-control){min-height:78px!important;padding:11px!important}.v75s .compact-control:not(.v89-employee-control) .section-title{margin-bottom:5px!important}
.v75s .compact-control:not(.v89-employee-control) .pill{font-size:0!important;padding:7px 10px!important}.v75s .compact-control:not(.v89-employee-control) .pill:after{content:'OPEN ›';font-size:9px!important;font-weight:900!important}
}
`;document.head.appendChild(s)})();


/* V201 ARRIVED PARTS DASHBOARD FOLLOW-UP — presentation-only launcher; workflow stays in V2 spare-parts authority. */
(function(){'use strict';
 const KEY='zukait_v2_spare_parts_lists_v1';
 function pendingCount(){try{return window.zukaitV2?.sparePartsMain?.arrivalPendingCount?.()||0}catch(_){return 0}}
 function incompleteCount(){try{return window.zukaitV2?.sparePartsMain?.arrivalIncompleteCount?.()||0}catch(_){return 0}}
 function updateReceiptNote(card){const n=incompleteCount(),label=card.querySelector('small'),text=n?n+' need receipt quantity':'Waiting confirmation';if(label&&label.textContent!==text)label.textContent=text}
 async function openArrival(){const api=window.zukaitV2?.sparePartsMain;try{if(api?.openArrivalConfirmation)return await api.openArrivalConfirmation();if(api?.openPartsArrived)return await api.openPartsArrived();if(typeof window.openSparePartsModule==='function')return await window.openSparePartsModule()}finally{apply()}}
 function removeManagerQuick(root){[...root.querySelectorAll('.card,.manager-section,section')].forEach(x=>{const h=x.querySelector(':scope > h2,:scope > h3,:scope > .section-title h2,:scope > .section-title h3');if(h&&/^\s*(?:⚡\s*)?Quick\s+(?:Action|Actions|Management)\s*$/i.test(h.textContent||''))x.remove()})}
 function applySupervisor(){
   const root=document.getElementById('supervisorView');if(!root||!window.me||me.role!=='Supervisor')return;
   let card=root.querySelector('[data-v201-arrived-supervisor]');
   if(!card){card=document.createElement('button');card.type='button';card.dataset.v201ArrivedSupervisor='1';card.className='v201-arrived-followup';card.onclick=openArrival;card.innerHTML='<span class="v201-arrived-icon">📦</span><span><b>PARTS ARRIVED</b><small>Purchaser marked arrived · confirm each item</small></span><strong data-v201-arrived-count>0</strong><em>›</em>';const top=root.querySelector('.v143-top-three,.v92-supervisor-top,.v84-alert-row');if(top)top.insertAdjacentElement('afterend',card);else root.prepend(card)}
   const count=pendingCount(),countState=count>0?'active':'empty';if(card.dataset.countState!==countState)card.dataset.countState=countState;const n=card.querySelector('[data-v201-arrived-count]');if(n&&n.textContent!==String(count))n.textContent=String(count);updateReceiptNote(card);
 }
 function applyManager(){
   const root=document.getElementById('managerView');if(!root||!window.me||me.role!=='Manager')return;
   removeManagerQuick(root);
   let grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');
   if(!grid)return;
   let card=grid.querySelector('[data-v201-arrived-manager]');
   if(!card){card=document.createElement('button');card.type='button';card.dataset.v201ArrivedManager='1';card.className='v67-control v201-arrived-manager';card.onclick=openArrival;card.innerHTML='<span>📦 Parts Arrived</span><b data-v201-arrived-count>0</b><small>Waiting confirmation</small>';grid.appendChild(card)}
   const count=pendingCount(),countState=count>0?'active':'empty';if(card.dataset.countState!==countState)card.dataset.countState=countState;const n=card.querySelector('[data-v201-arrived-count]');if(n&&n.textContent!==String(count))n.textContent=String(count);updateReceiptNote(card);
 }
 function apply(){try{applySupervisor();applyManager()}catch(e){console.warn('V201 arrived-parts dashboard launcher',e)}}
 if(!document.getElementById('v201ArrivedDashboardStyle')){const s=document.createElement('style');s.id='v201ArrivedDashboardStyle';s.textContent='.v201-arrived-followup{width:100%;display:grid;grid-template-columns:34px minmax(0,1fr) auto 12px;gap:8px;align-items:center;margin:8px 0 10px;padding:9px 11px;border:1px solid #b9dfcf;border-radius:13px;background:linear-gradient(145deg,#f3fff9,#edf9f5);color:#174c39;text-align:left;box-shadow:0 4px 12px #17304d0d}.v201-arrived-followup .v201-arrived-icon{font-size:21px}.v201-arrived-followup b{display:block;font-size:12px}.v201-arrived-followup small{display:block;margin-top:2px;font-size:9px;color:#5d746c}.v201-arrived-followup strong{display:grid;place-items:center;min-width:27px;height:27px;padding:0 5px;border-radius:8px;background:#fff;font-size:13px}.v201-arrived-followup em{font-style:normal;font-size:17px}.v201-arrived-manager{background:linear-gradient(145deg,#effbf6,#f9fffc)!important;border-color:#b9dfcf!important;color:#174c39!important}';s.textContent+="\n.v201-arrived-followup,.v201-arrived-manager,.v2-sp-arrival-tile{--arr-bg:#ccfbf1;--arr-edge:#2dd4bf;--arr-ink:#134e4a;--arr-badge:#0d9488;--arr-shadow:rgba(13,148,136,.18);border:1.5px solid var(--arr-edge)!important;border-radius:17px!important;background:linear-gradient(145deg,#fff,var(--arr-bg))!important;color:var(--arr-ink)!important;box-shadow:inset 0 2px 1px #fff,0 4px 0 var(--arr-edge),0 9px 15px var(--arr-shadow)!important}\n.v201-arrived-followup[data-count-state=\"empty\"],.v201-arrived-manager[data-count-state=\"empty\"],.v2-sp-arrival-tile[data-count-state=\"empty\"]{--arr-bg:#edf0f4;--arr-edge:#cbd5e1;--arr-ink:#475569;--arr-badge:#64748b;--arr-shadow:rgba(71,85,105,.10)}\n.v201-arrived-followup{grid-template-columns:40px minmax(0,1fr) auto 12px!important;padding:12px!important;min-height:78px!important}\n.v201-arrived-followup .v201-arrived-icon{display:grid;place-items:center;width:37px;height:37px;border-radius:50%;border:1px solid var(--arr-edge);background:linear-gradient(145deg,#fff,var(--arr-bg));box-shadow:0 3px 6px var(--arr-shadow);font-size:23px!important}\n.v201-arrived-followup b{font-size:14px!important;color:var(--arr-ink)!important}\n.v201-arrived-followup small,.v201-arrived-manager small{font-size:10px!important;line-height:1.3;color:var(--arr-ink)!important;opacity:.85}\n.v201-arrived-followup strong,.v201-arrived-manager [data-v201-arrived-count],.v2-sp-arrival-tile>strong{display:grid!important;place-items:center;min-width:39px!important;width:auto!important;height:39px!important;padding:0 7px!important;border-radius:50%!important;background:linear-gradient(145deg,var(--arr-edge),var(--arr-badge) 65%)!important;border:1px solid var(--arr-badge)!important;color:#fff!important;box-shadow:inset 0 2px 2px #ffffffaa,0 3px 6px var(--arr-shadow)!important;font-size:23px!important;line-height:1!important;font-weight:900!important}\n.v201-arrived-manager{position:relative;display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:7px!important;padding:12px!important;min-height:95px!important}\n.v201-arrived-manager>span{font-size:14px!important;font-weight:900!important;color:var(--arr-ink)!important}\n.v201-arrived-manager>small{grid-column:1/-1}\n.v2-sp-arrival-tile{position:relative!important;display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:8px!important;padding:13px!important;min-height:118px!important}\n.v2-sp-arrival-tile>span{grid-column:1;grid-row:1;display:grid;place-items:center;width:36px;height:36px;border:1px solid var(--arr-edge);border-radius:50%;background:linear-gradient(145deg,#fff,var(--arr-bg));font-size:23px!important}\n.v2-sp-arrival-tile>strong{grid-column:2;grid-row:1}\n.v2-sp-arrival-tile>b{grid-column:1/-1;grid-row:2;margin:0!important;color:var(--arr-ink)!important;font-size:15px!important}\n.v201-arrived-followup:focus-visible,.v201-arrived-manager:focus-visible,.v2-sp-arrival-tile:focus-visible{outline:3px solid var(--arr-badge);outline-offset:4px}\n.v201-arrived-followup:active,.v201-arrived-manager:active,.v2-sp-arrival-tile:active{transform:translateY(2px)}\n@media(max-width:359px){.v201-arrived-followup{padding:9px!important;gap:6px!important}.v201-arrived-followup b,.v201-arrived-manager>span{font-size:12px!important}.v201-arrived-followup small{font-size:9px!important}}\n";s.textContent+=' .v201-arrived-manager [data-v201-arrived-count]{grid-column:2!important;grid-row:1!important;justify-self:end!important;width:max-content!important;max-width:none!important}';document.head.appendChild(s)}
 const prev=window.render;window.render=function(){const r=typeof prev==='function'?prev.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 const after=window.v42AfterCloudPull;window.v42AfterCloudPull=function(){const r=typeof after==='function'?after.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 window.v201ApplyArrivedPartsDashboard=apply;window.v201OpenArrivalConfirmation=openArrival;
 [0,120,450].forEach(ms=>setTimeout(apply,ms));
})();


/* V213 READY FOR DELIVERY — additive QC/costing/parts status; preserves V120 lifecycle authority. */
(function(){'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const sp=()=>window.zukaitV2?.sparePartsMain;
 function ready(){return typeof window.v120ReadyJobs==='function'?window.v120ReadyJobs():[]}
 function paintState(no){
  const c=state.consumables||{},jc=String(no||'').toUpperCase(),issued=(c.issues||[]).some(x=>x&&!x.voided&&String(x.jobCard||'').toUpperCase()===jc&&String(x.type||'').toLowerCase()==='issued'),actual=(c.actuals||[]).some(x=>x&&!x.voided&&x.locked&&String(x.jobCard||'').toUpperCase()===jc);
  return {used:issued,final:!issued||actual,pending:issued&&!actual};
 }
 function partCount(no){
  const api=sp();if(!api?.listsForJobCard||!api?.isPartPending)return 0;
  return api.listsForJobCard(no).flatMap(l=>l.items||[]).filter(api.isPartPending).reduce((n,x)=>n+(api.pendingQty?api.pendingQty(x):Number(x.qty)||1),0);
 }
 function badge(text,ok){return '<span class="v213-badge '+(ok?'ok':'warn')+'">'+esc(text)+'</span>'}
 function row(j,mode){
  const p=paintState(j.no),parts=partCount(j.no),qc=j.qcPassed===true,openFn='zukaitOpenDeliveryDetails';
  return '<div class="v213-ready-row"><div class="v213-ready-main"><b>JC '+esc(j.no)+'</b><span>'+esc(formatVehicleName(j.vehicle)||'Vehicle')+' · '+esc(j.reg||'—')+'</span></div><div class="v213-badges">'+badge(qc?'QC Done':'QC Pending',qc)+badge(p.pending?'Paint Final Pending':'Paint Final Done',!p.pending)+badge('Parts Pending '+parts,parts===0)+badge(p.pending?'Costing Pending':'Costing Ready',!p.pending)+'</div><div class="v213-actions"><button class="'+(qc?'secondary':'blue')+'" data-jc="'+esc(j.no)+'" onclick="v213ToggleQC(this.dataset.jc)">'+(qc?'QC DONE':'QC')+'</button><button class="secondary" data-jc="'+esc(j.no)+'" onclick="'+openFn+'(this.dataset.jc)">VIEW</button><button class="green" data-jc="'+esc(j.no)+'" onclick="v213AskDelivered(this.dataset.jc)">MARK DELIVERED</button></div></div>'
 }
 window.v213ToggleQC=function(no){if(!['Manager','Supervisor'].includes(me?.role))return;const j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no));if(!j||j.delivered)return;j.qcPassed=!j.qcPassed;j.qcUpdatedAt=Date.now();j.qcUpdatedBy=me.id||'';try{save()}catch(_){}window.v74Ready(me.role==='Manager'?'manager':'supervisor')};
 window.v213AskDelivered=function(no){if(!['Manager','Supervisor'].includes(me?.role))return;const j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no));if(!j||j.delivered)return;const p=paintState(no),parts=partCount(no),notes=[j.qcPassed?'QC Done':'QC Pending',p.pending?'Final Paint Material Pending / Costing Pending':'Paint Final Done',parts?parts+' spare part(s) pending':'No spare parts pending'];openModal('<div class="v74-d"><h2>Confirm Vehicle Delivery</h2><div class="v74-jc">Job Card <b>'+esc(no)+'</b></div><div class="notice">'+notes.map(esc).join('<br>')+'</div><p class="muted">Pending paint costing or spare parts do not block delivery. Outstanding spare parts will appear under Delivered · Pending Parts.</p><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="green" data-jc="'+esc(no)+'" onclick="v213ConfirmDelivered(this.dataset.jc)">CONFIRM DELIVERED</button></div></div>')};
 window.v213ConfirmDelivered=function(no){if(!['Manager','Supervisor'].includes(me?.role))return;const j=(state.jobs||[]).find(x=>x&&String(x.no)===String(no));if(!j||j.delivered)return;const current=ready().some(x=>String(x.no)===String(no));if(!current)return alert('This Job Card is no longer Ready for Delivery. Refresh and check the work status.');j.delivered=true;j.deliveredAt=Date.now();j.status='Delivered';try{if(typeof setLastAction==='function')setLastAction('Vehicle delivered '+no);save()}catch(_){}closeModal();render();if(navigator.onLine&&window.zukaitCloud?.syncNow)window.zukaitCloud.syncNow().catch(()=>{});};
 window.v74Ready=function(mode){const rows=ready(),body=rows.length?'<div class="v213-ready-list">'+rows.map(j=>row(j,mode)).join('')+'</div>':'<div class="notice">No Job Cards are Ready for Delivery.</div>';mode==='manager'?openModal('<div class="section-title"><h2>🚗✓ Ready for Delivery</h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body):showSupervisorModal('🚗✓ Ready for Delivery',body)};
 if(!document.getElementById('v213ReadyStyle')){const s=document.createElement('style');s.id='v213ReadyStyle';s.textContent='.v213-ready-row{margin:7px 0;padding:9px;border:1px solid #dbe5ef;border-radius:12px;background:#fff;box-shadow:0 2px 7px #17304d0d;display:grid;grid-template-columns:minmax(130px,1fr) minmax(220px,1.4fr) auto;gap:8px;align-items:center}.v213-ready-main{display:grid;gap:2px}.v213-ready-main b{font-size:13px}.v213-ready-main span{font-size:10px;color:#60748d}.v213-badges{display:flex;gap:4px;flex-wrap:wrap}.v213-badge{padding:4px 7px;border-radius:999px;font-size:9px;font-weight:900}.v213-badge.ok{background:#eaf8ef;color:#23723e}.v213-badge.warn{background:#fff4df;color:#9a5b00}.v213-actions{display:flex;gap:4px;flex-wrap:wrap}.v213-actions button{min-height:34px!important;padding:6px 8px!important;font-size:9px!important}@media(max-width:700px){.v213-ready-row{grid-template-columns:1fr}.v213-actions button{flex:1}}';document.head.appendChild(s)}
 window.v213ReadyDeliveryAuthority=true;
})();

/* V214 compact mobile Job Card Details UI only; filtering/export/data authority unchanged. */
window.v214ToggleJobFilters=function(){
 const box=document.getElementById('v214JobFilters'),btn=document.querySelector('.v214-filter-toggle');if(!box)return;
 const hidden=box.classList.toggle('v214-hidden');if(btn)btn.textContent=hidden?'FILTERS ▾':'FILTERS ▴';
};
if(!document.getElementById('v214-job-list-compact')){
 const s=document.createElement('style');s.id='v214-job-list-compact';s.textContent=`
 .v214-jl-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
 .v214-jl-toolbar .v162-view-switch{margin:0}
 .v214-filter-toggle{min-height:36px!important;padding:7px 11px!important;border-radius:10px!important;background:#eef2f7!important;color:#334155!important;border:1px solid #cbd5e1!important;box-shadow:none!important;font-size:10px!important;font-weight:900!important}
 .v74-jlfilters.v214-hidden{display:none!important}
 .v74-export button{flex:1;min-width:0}
 @media(max-width:700px){
  .v74-jlfilters{gap:6px!important;margin-bottom:7px!important}
  .v74-jlfilters label{font-size:10px!important}
  .v74-jlfilters input,.v74-jlfilters select{min-height:39px!important;height:39px!important;margin-top:2px!important;padding:6px 8px!important;font-size:12px!important}
  .v74-export{gap:6px!important;margin:7px 0 10px!important}
  .v74-export button{min-height:38px!important;padding:7px 5px!important;font-size:10px!important}
  .v162-view-switch{gap:5px!important}
  .v162-view-switch button{min-height:36px!important;padding:7px 10px!important}
  .v132-jc-grid{gap:8px!important}
  .v132-jc-card{padding:10px!important;border-radius:15px!important;box-shadow:0 4px 0 #8aafd4,0 7px 12px #17324b20,inset 0 1px #fff!important}
  .v132-jc-card h3{margin:7px 0 2px!important;font-size:13px!important}
  .v132-jc-card p{margin:0 0 5px!important;font-size:11px!important}
  .v132-jc-tech{font-size:9px!important}
  .v132-jc-mini{gap:4px!important;margin-top:6px!important}
  .v132-jc-mini div{padding:5px!important}
 }
 `;document.head.appendChild(s);
}

(function(){const style=document.createElement('style');style.id='employeeAssignedRaisedCards';style.textContent="\n/* Employee assigned work: raised status colours without replacing action controls. */\n#employeeView .v75s-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px 10px}\n#employeeView .v75s-card{--job-bg:#e0f2fe;--job-edge:#7dd3fc;--job-ink:#0c4a6e;--job-badge:#0284c7;--job-shadow:rgba(2,132,199,.16);border:1.5px solid var(--job-edge)!important;border-radius:18px!important;background:linear-gradient(145deg,#fff,var(--job-bg))!important;color:var(--job-ink)!important;box-shadow:inset 0 2px 1px #fff,0 5px 0 var(--job-edge),0 10px 16px var(--job-shadow)!important;padding:12px!important}\n#employeeView .v75s-card.running{--job-bg:#d1fae5;--job-edge:#34d399;--job-ink:#064e3b;--job-badge:#059669;--job-shadow:rgba(5,150,105,.17)}\n#employeeView .v75s-card.paused{--job-bg:#fef3c7;--job-edge:#fbbf24;--job-ink:#78350f;--job-badge:#b45309;--job-shadow:rgba(217,119,6,.16)}\n#employeeView .v75s-card.over{--job-bg:#ffe4e6;--job-edge:#fda4af;--job-ink:#881337;--job-badge:#e11d48;--job-shadow:rgba(225,29,72,.16)}\n#employeeView .v75s-card.ideal{--job-bg:#f3e8ff;--job-edge:#d8b4fe;--job-ink:#581c87;--job-badge:#9333ea;--job-shadow:rgba(147,51,234,.14)}\n#employeeView .v75s-card .v75s-card-top{flex-wrap:wrap;align-items:center;gap:6px}\n#employeeView .v75s-card .v75s-card-top>b{font-size:14px;line-height:1.2;color:var(--job-ink)}\n#employeeView .v75s-card .v75s-badge{background:linear-gradient(145deg,var(--job-edge),var(--job-badge) 65%)!important;color:#fff!important;border:1px solid var(--job-badge)!important;border-radius:999px!important;padding:5px 8px!important;font-size:9px!important;line-height:1.1;font-weight:900;box-shadow:inset 0 1px 2px #ffffffaa,0 3px 6px var(--job-shadow)}\n#employeeView .v75s-card h3{font-size:15px!important;line-height:1.25;overflow-wrap:anywhere;color:var(--job-ink)}\n#employeeView .v75s-card p{font-size:12px!important;line-height:1.2;color:var(--job-ink);opacity:.85}\n#employeeView .v75s-card .v75s-mini>div{border:1px solid #ffffffd9!important;border-radius:12px;background:linear-gradient(145deg,#ffffffef,#ffffff99);box-shadow:inset 0 1px #fff,0 2px 5px var(--job-shadow);color:var(--job-ink);font-size:10px}\n#employeeView .v75s-card .v75s-mini b{font-size:13px!important;line-height:1.2;overflow-wrap:anywhere}\n#employeeView .v75s-card .v75s-start:not([disabled]){border:1px solid #0284c7!important;border-radius:12px!important;background:linear-gradient(145deg,#38bdf8,#0284c7)!important;color:#fff!important;box-shadow:inset 0 1px #ffffff88,0 3px 0 #0369a1!important;min-height:40px;white-space:normal}\n#employeeView .v75s-card .v75s-start[disabled]{background:#edf2f7!important;color:#52647a!important;box-shadow:none!important;border:1px solid #cbd5e1!important;white-space:normal}\n#employeeView .v75s-card .v82-brand-logo{border-radius:10px;background:#ffffffbb;box-shadow:0 2px 5px var(--job-shadow)}\n@media(max-width:359px){#employeeView .v75s-card{padding:9px!important}#employeeView .v75s-card h3{font-size:13px!important}#employeeView .v75s-card .v75s-card-top>b{font-size:12px}#employeeView .v75s-card .v75s-badge{font-size:8px!important;padding:4px 6px!important}}\n";document.head.appendChild(style)})();

(function(){const style=document.createElement('style');style.id='workshopToolsRaisedDesign';style.textContent="\n#supervisorView #supervisorSparePartsTile,#managerView [data-v154-spare],#supervisorView #supervisorConsumablesTile,#supervisorView .cons-supervisor-tile,#managerView .v65-consumables,#managerView .v66-consumables,#managerView .v67-consumables,#managerView .v139-manager-consumables,#managerView .v141-manager-consumables,#managerView [data-v144-consumables],#supervisorView #supervisorEstimateTile,#supervisorView .estimate-dashboard-card,#managerView .estimate-dashboard-card{--tool-bg:#e0f2fe;--tool-edge:#7dd3fc;--tool-ink:#0c4a6e;--tool-accent:#0284c7;--tool-shadow:rgba(2,132,199,.17);min-width:0!important;border:1.5px solid var(--tool-edge)!important;border-radius:18px!important;background:linear-gradient(145deg,#fff,var(--tool-bg))!important;color:var(--tool-ink)!important;box-shadow:inset 0 2px 1px #fff,0 5px 0 var(--tool-edge),0 10px 16px var(--tool-shadow)!important;padding:13px!important;text-align:left!important;min-height:100px!important}\n#supervisorView #supervisorConsumablesTile,#supervisorView .cons-supervisor-tile,#managerView .v65-consumables,#managerView .v66-consumables,#managerView .v67-consumables,#managerView .v139-manager-consumables,#managerView .v141-manager-consumables,#managerView [data-v144-consumables]{--tool-bg:#ffe4ef;--tool-edge:#f5a6c6;--tool-ink:#831843;--tool-accent:#db2777;--tool-shadow:rgba(219,39,119,.17)}\n#supervisorView #supervisorEstimateTile,#supervisorView .estimate-dashboard-card,#managerView .estimate-dashboard-card{--tool-bg:#b8f3ef;--tool-edge:#2bb8ad;--tool-ink:#134e4a;--tool-accent:#0f766e;--tool-shadow:rgba(15,118,110,.20)}\n#supervisorView #supervisorSparePartsTile b,#supervisorView #supervisorSparePartsTile h3,#supervisorView #supervisorSparePartsTile >span,#supervisorView #supervisorSparePartsTile .estimate-card-copy,#supervisorView #supervisorSparePartsTile .estimate-card-arrow,#managerView [data-v154-spare] b,#managerView [data-v154-spare] h3,#managerView [data-v154-spare] >span,#managerView [data-v154-spare] .estimate-card-copy,#managerView [data-v154-spare] .estimate-card-arrow,#supervisorView #supervisorConsumablesTile b,#supervisorView #supervisorConsumablesTile h3,#supervisorView #supervisorConsumablesTile >span,#supervisorView #supervisorConsumablesTile .estimate-card-copy,#supervisorView #supervisorConsumablesTile .estimate-card-arrow,#supervisorView .cons-supervisor-tile b,#supervisorView .cons-supervisor-tile h3,#supervisorView .cons-supervisor-tile >span,#supervisorView .cons-supervisor-tile .estimate-card-copy,#supervisorView .cons-supervisor-tile .estimate-card-arrow,#managerView .v65-consumables b,#managerView .v65-consumables h3,#managerView .v65-consumables >span,#managerView .v65-consumables .estimate-card-copy,#managerView .v65-consumables .estimate-card-arrow,#managerView .v66-consumables b,#managerView .v66-consumables h3,#managerView .v66-consumables >span,#managerView .v66-consumables .estimate-card-copy,#managerView .v66-consumables .estimate-card-arrow,#managerView .v67-consumables b,#managerView .v67-consumables h3,#managerView .v67-consumables >span,#managerView .v67-consumables .estimate-card-copy,#managerView .v67-consumables .estimate-card-arrow,#managerView .v139-manager-consumables b,#managerView .v139-manager-consumables h3,#managerView .v139-manager-consumables >span,#managerView .v139-manager-consumables .estimate-card-copy,#managerView .v139-manager-consumables .estimate-card-arrow,#managerView .v141-manager-consumables b,#managerView .v141-manager-consumables h3,#managerView .v141-manager-consumables >span,#managerView .v141-manager-consumables .estimate-card-copy,#managerView .v141-manager-consumables .estimate-card-arrow,#managerView [data-v144-consumables] b,#managerView [data-v144-consumables] h3,#managerView [data-v144-consumables] >span,#managerView [data-v144-consumables] .estimate-card-copy,#managerView [data-v144-consumables] .estimate-card-arrow,#supervisorView #supervisorEstimateTile b,#supervisorView #supervisorEstimateTile h3,#supervisorView #supervisorEstimateTile >span,#supervisorView #supervisorEstimateTile .estimate-card-copy,#supervisorView #supervisorEstimateTile .estimate-card-arrow,#supervisorView .estimate-dashboard-card b,#supervisorView .estimate-dashboard-card h3,#supervisorView .estimate-dashboard-card >span,#supervisorView .estimate-dashboard-card .estimate-card-copy,#supervisorView .estimate-dashboard-card .estimate-card-arrow,#managerView .estimate-dashboard-card b,#managerView .estimate-dashboard-card h3,#managerView .estimate-dashboard-card >span,#managerView .estimate-dashboard-card .estimate-card-copy,#managerView .estimate-dashboard-card .estimate-card-arrow{color:var(--tool-ink)!important}\n#supervisorView #supervisorSparePartsTile small,#supervisorView #supervisorSparePartsTile .small,#managerView [data-v154-spare] small,#managerView [data-v154-spare] .small,#supervisorView #supervisorConsumablesTile small,#supervisorView #supervisorConsumablesTile .small,#supervisorView .cons-supervisor-tile small,#supervisorView .cons-supervisor-tile .small,#managerView .v65-consumables small,#managerView .v65-consumables .small,#managerView .v66-consumables small,#managerView .v66-consumables .small,#managerView .v67-consumables small,#managerView .v67-consumables .small,#managerView .v139-manager-consumables small,#managerView .v139-manager-consumables .small,#managerView .v141-manager-consumables small,#managerView .v141-manager-consumables .small,#managerView [data-v144-consumables] small,#managerView [data-v144-consumables] .small,#supervisorView #supervisorEstimateTile small,#supervisorView #supervisorEstimateTile .small,#supervisorView .estimate-dashboard-card small,#supervisorView .estimate-dashboard-card .small,#managerView .estimate-dashboard-card small,#managerView .estimate-dashboard-card .small{color:var(--tool-ink)!important;opacity:.85;font-size:11px!important;line-height:1.3;white-space:normal!important}\n#supervisorView #supervisorSparePartsTile>span,#supervisorView #supervisorConsumablesTile>span,#supervisorView #supervisorEstimateTile>span,#supervisorView .cons-supervisor-tile .cons-supervisor-icon,#managerView [data-v154-spare] .v154-spare-logo,#managerView .estimate-dashboard-card .estimate-card-icon,#supervisorView .estimate-dashboard-card .estimate-card-icon{display:inline-grid!important;place-items:center;width:37px!important;height:37px!important;flex-shrink:0;border-radius:50%!important;border:1px solid var(--tool-edge)!important;background:linear-gradient(145deg,#fff,var(--tool-bg))!important;box-shadow:inset 0 1px #fff,0 3px 6px var(--tool-shadow)!important;font-size:22px!important;color:var(--tool-ink)!important}\n#managerView [data-v154-spare]>span{display:flex!important;align-items:center;gap:6px;line-height:1.25}\n#managerView [data-v154-spare] .v154-spare-logo{margin-right:0!important;min-width:37px}\n#managerView .v65-consumables>span:first-child,#managerView .v66-consumables>span:first-child,#managerView .v67-consumables>span:first-child,#managerView .v139-manager-consumables>span:first-child,#managerView .v141-manager-consumables>span:first-child,#managerView [data-v144-consumables]>span:first-child{display:flex!important;align-items:center;gap:7px;line-height:1.25}\n#managerView .v65-consumables>span:first-child:before,#managerView .v66-consumables>span:first-child:before,#managerView .v67-consumables>span:first-child:before,#managerView .v139-manager-consumables>span:first-child:before,#managerView .v141-manager-consumables>span:first-child:before,#managerView [data-v144-consumables]>span:first-child:before{content:\"🎨\";display:grid;place-items:center;flex-shrink:0;width:34px;height:34px;border-radius:50%;border:1px solid var(--tool-edge);background:linear-gradient(145deg,#fff,var(--tool-bg));box-shadow:0 3px 6px var(--tool-shadow);font-size:21px}\n#supervisorView #supervisorSparePartsTile:focus-visible,#managerView [data-v154-spare]:focus-visible,#supervisorView #supervisorConsumablesTile:focus-visible,#supervisorView .cons-supervisor-tile:focus-visible,#managerView .v65-consumables:focus-visible,#managerView .v66-consumables:focus-visible,#managerView .v67-consumables:focus-visible,#managerView .v139-manager-consumables:focus-visible,#managerView .v141-manager-consumables:focus-visible,#managerView [data-v144-consumables]:focus-visible,#supervisorView #supervisorEstimateTile:focus-visible,#supervisorView .estimate-dashboard-card:focus-visible,#managerView .estimate-dashboard-card:focus-visible{outline:3px solid var(--tool-accent);outline-offset:4px}\n#supervisorView #supervisorSparePartsTile:active,#managerView [data-v154-spare]:active,#supervisorView #supervisorConsumablesTile:active,#supervisorView .cons-supervisor-tile:active,#managerView .v65-consumables:active,#managerView .v66-consumables:active,#managerView .v67-consumables:active,#managerView .v139-manager-consumables:active,#managerView .v141-manager-consumables:active,#managerView [data-v144-consumables]:active,#supervisorView #supervisorEstimateTile:active,#supervisorView .estimate-dashboard-card:active,#managerView .estimate-dashboard-card:active{transform:translateY(2px)}\n@media(max-width:420px){#supervisorView #supervisorSparePartsTile,#managerView [data-v154-spare],#supervisorView #supervisorConsumablesTile,#supervisorView .cons-supervisor-tile,#managerView .v65-consumables,#managerView .v66-consumables,#managerView .v67-consumables,#managerView .v139-manager-consumables,#managerView .v141-manager-consumables,#managerView [data-v144-consumables],#supervisorView #supervisorEstimateTile,#supervisorView .estimate-dashboard-card,#managerView .estimate-dashboard-card{padding:10px!important;min-height:94px!important}#supervisorView #supervisorSparePartsTile small,#supervisorView #supervisorSparePartsTile .small,#managerView [data-v154-spare] small,#managerView [data-v154-spare] .small,#supervisorView #supervisorConsumablesTile small,#supervisorView #supervisorConsumablesTile .small,#supervisorView .cons-supervisor-tile small,#supervisorView .cons-supervisor-tile .small,#managerView .v65-consumables small,#managerView .v65-consumables .small,#managerView .v66-consumables small,#managerView .v66-consumables .small,#managerView .v67-consumables small,#managerView .v67-consumables .small,#managerView .v139-manager-consumables small,#managerView .v139-manager-consumables .small,#managerView .v141-manager-consumables small,#managerView .v141-manager-consumables .small,#managerView [data-v144-consumables] small,#managerView [data-v144-consumables] .small,#supervisorView #supervisorEstimateTile small,#supervisorView #supervisorEstimateTile .small,#supervisorView .estimate-dashboard-card small,#supervisorView .estimate-dashboard-card .small,#managerView .estimate-dashboard-card small,#managerView .estimate-dashboard-card .small{font-size:10px!important}#supervisorView #supervisorSparePartsTile b,#supervisorView #supervisorConsumablesTile b,#supervisorView #supervisorEstimateTile b{font-size:13px!important}}\n";document.head.appendChild(style)})();

/* V360: route read-only Job Card review entry points through one authoritative 360° view. Editing/reopen/print functions remain untouched. */
window.zukaitOpenJob360=function(no){
 const jc=String(no??'').trim().toUpperCase();
 if(!jc)return;
 if(!window.me||!['Manager','Supervisor'].includes(me.role))return;
 const found=(window.state?.jobs||[]).some(j=>j&&!j.cancelled&&String(j.no||'').trim().toUpperCase()===jc);
 if(!found)return alert('Job Card not found.');
 if(me.role==='Manager'){
   if(typeof window.openManagerJobDetails==='function')return window.openManagerJobDetails(jc);
   if(typeof window.v132OpenSupervisorJobFull==='function')return window.v132OpenSupervisorJobFull(jc);
 }
 if(me.role==='Supervisor'&&typeof window.v132OpenSupervisorJobFull==='function')return window.v132OpenSupervisorJobFull(jc);
 if(typeof window.openSupervisorJob==='function')return window.openSupervisorJob(jc);
 return alert('Job Card details are unavailable. Please sync and try again.');
};
window.zukaitOpenJobReview360=function(no){return window.zukaitOpenJob360(no)};


/* V247 IDEAL TIME MONITOR — read-only productive-work gap reporting.
   ID001 remains unchanged. Live list uses a 5-minute visibility grace period.
   History retains the full uncovered duty-time gap and excludes ID001, leave,
   Friday/public holidays, lunch and outside-duty time. */
(function(){'use strict';
 const H='ID001',GRACE=5*60000;
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const fm=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){const n=Math.max(0,Math.round(+m||0));return Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m'}};
 const dt=t=>new Date(t).toLocaleString([],{year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'});
 const tm=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
 const day0=t=>{const d=new Date(t);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()};
 const closed=t=>{try{return typeof window.v75IsClosedWorkshopDay==='function'?window.v75IsClosedWorkshopDay(t):new Date(t).getDay()===5}catch(_){return new Date(t).getDay()===5}};
 const leave=(emp,t)=>{try{return typeof window.v63IsOnLeave==='function'&&window.v63IsOnLeave(emp,t)}catch(_){return false}};
 function dutySegments(from,to){
   const out=[];for(let d=day0(from);d<to;d+=86400000){if(closed(d+12*3600000))continue;for(const [a,b] of [[480,780],[900,1140]]){const s=Math.max(from,d+a*60000),e=Math.min(to,d+b*60000);if(e>s)out.push([s,e])}}return out;
 }
 function merge(xs){xs=xs.filter(x=>x[1]>x[0]).sort((a,b)=>a[0]-b[0]);if(!xs.length)return[];const out=[xs[0].slice()];for(let i=1;i<xs.length;i++){const z=out[out.length-1],x=xs[i];if(x[0]<=z[1])z[1]=Math.max(z[1],x[1]);else out.push(x.slice())}return out}
 function covered(emp,from,to){
   const xs=(state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.start<to&&(s.end||Date.now())>from).map(s=>[Math.max(from,+s.start||0),Math.min(to,+(s.end||Date.now()))]);
   const leaves=(state.leaves||[]).filter(l=>l&&!l.cancelled&&String(l.emp)===String(emp));
   for(const l of leaves){const p=String(l.date||'').split('-').map(Number);if(p.length!==3)continue;const d=new Date(p[0],p[1]-1,p[2]).getTime(),segs=l.period==='AM'?[[480,780]]:l.period==='PM'?[[900,1140]]:[[480,780],[900,1140]];for(const [a,b] of segs)xs.push([Math.max(from,d+a*60000,Number(l.startAt||0)),Math.min(to,d+b*60000)])}
   return merge(xs);
 }
 function uncovered(emp,from,to){
   if(to<=from)return{minutes:0,segments:[]};const cov=covered(emp,from,to),out=[];
   for(const [ds,de] of dutySegments(from,to)){let cur=ds;for(const [a,b] of cov){if(b<=cur||a>=de)continue;if(a>cur)out.push([cur,Math.min(a,de)]);cur=Math.max(cur,b);if(cur>=de)break}if(cur<de)out.push([cur,de])}
   const segs=out.filter(([a,b])=>b>a&&!leave(emp,(a+b)/2));return{minutes:segs.reduce((n,[a,b])=>n+(b-a)/60000,0),segments:segs};
 }
 function productive(emp,from,to){return (state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.job!==H&&s.start<to&&(s.end||Date.now())>from).slice().sort((a,b)=>(+a.start||0)-(+b.start||0))}
 function lastProductive(emp,at=Date.now()){return productive(emp,0,at+1).filter(s=>(s.end||0)&&+s.end<=at).sort((a,b)=>(+b.end||0)-(+a.end||0))[0]||null}
 function statusFor(s){if(!s)return'—';return s.finished?'Finished':'Paused'}
 function activeProductive(emp,at=Date.now()){
   // Current work can be represented either by an open session OR by the latest
   // assignment/session state after cloud reconciliation. Do not let an older
   // paused session keep a technician in Ideal Time after a later START/RESUME.
   const rows=(state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&s.job!==H&&+s.start<=at)
     .slice().sort((a,b)=>(+b.start||0)-(+a.start||0));
   const latest=rows[0]||null;
   if(latest&&!latest.end)return latest;
   try{
     const live=typeof window.activeSession==='function'?window.activeSession(emp):null;
     if(live&&live.job!==H&&!live.end)return live;
   }catch(_){}
   const open=(state.assign||[]).filter(a=>a&&String(a.emp)===String(emp)&&a.job!==H&&!a.cancelled&&!a.completed)
     .map(a=>({a,s:(state.sessions||[]).filter(s=>s&&((s.assignmentId&&String(s.assignmentId)===String(a.id))||(!s.assignmentId&&String(s.emp)===String(emp)&&String(s.job)===String(a.job)))).sort((x,y)=>(+y.start||0)-(+x.start||0))[0]||null}))
     .filter(x=>x.s&&!x.s.end).sort((x,y)=>(+y.s.start||0)-(+x.s.start||0));
   return open[0]?.s||null;
 }
 function activeAnyWork(emp,at=Date.now()){
   // Starting ANY work (productive JC or ID001) ends the live Ideal Worker state immediately.
   // The completed uncovered gap remains available to history through the session boundaries.
   try{
     const live=typeof window.activeSession==='function'?window.activeSession(emp):null;
     if(live&&!live.end&&+live.start<=at)return live;
   }catch(_){}
   return (state.sessions||[]).filter(s=>s&&String(s.emp)===String(emp)&&+s.start<=at&&!s.end)
     .sort((a,b)=>(+b.start||0)-(+a.start||0))[0]||null;
 }
 function currentRow(u,at=Date.now()){
   if(!dutySegments(at,at+1).length||activeAnyWork(u.id,at)||activeProductive(u.id,at)||leave(u.id,at)||closed(at))return null;
   const prev=lastProductive(u.id,at);if(!prev||!prev.end)return null;
   const gap=uncovered(u.id,+prev.end,at);if(gap.minutes<5)return null;
   return{u,prev,status:statusFor(prev),since:+prev.end,minutes:gap.minutes};
 }
 window.v247CurrentIdealRows=()=>users.filter(u=>u&&u.role==='Employee'&&u.active!==false).map(u=>currentRow(u)).filter(Boolean).sort((a,b)=>b.minutes-a.minutes);
 function history(emp,from,to,includeOpen=true){
   const ss=productive(emp,from-86400000,to),blocks=[];
   ss.forEach(s=>{const st=+s.start||0,en=+(s.end||Date.now())||0;if(!st||en<=st)return;const last=blocks[blocks.length-1];if(last&&st<=last.end){if(en>=last.end){last.end=en;last.tail=s}return}blocks.push({start:st,end:en,head:s,tail:s})});
   const rows=[];
   for(let i=0;i<blocks.length-1;i++){const a=blocks[i],b=blocks[i+1],st=a.end,en=b.start;if(en<=st||en<from||st>=to)continue;const x=uncovered(emp,Math.max(st,from),Math.min(en,to));if(x.minutes>0)rows.push({emp,fromJob:a.tail.job,toJob:b.head.job,status:statusFor(a.tail),start:Math.max(st,from),end:Math.min(en,to),minutes:x.minutes,open:false})}
   if(includeOpen){const p=blocks[blocks.length-1];if(p&&p.end<to){const st=Math.max(p.end,from);if(st<to){const x=uncovered(emp,st,to);if(x.minutes>=5)rows.push({emp,fromJob:p.tail.job,toJob:'—',status:statusFor(p.tail),start:st,end:to,minutes:x.minutes,open:true})}}}
   return rows;
 }
 window.v247IdealHistory=history;
 function bounds(){const f=document.getElementById('v247From')?.value,t=document.getElementById('v247To')?.value,n=new Date(),a=f?new Date(f+'T00:00:00').getTime():new Date(n.getFullYear(),n.getMonth(),1).getTime(),b=t?new Date(t+'T23:59:59.999').getTime()+1:Date.now();return{from:a,to:Math.min(b,Date.now())}}

 function renderLive(){
   const host=document.getElementById('v247Live');if(!host)return;
   const rows=window.v247CurrentIdealRows();
   const onDuty=dutySegments(Date.now(),Date.now()+1).length>0;
   const empty='<div class="notice">'+(onDuty?'No employee has been without productive work for more than 5 minutes.':'Outside duty hours. Current Without Work is shown only from 08:00–13:00 and 15:00–19:00 on workshop working days.')+'</div>';
   const table=rows.length?'<div class="v74-scroll"><table><tr><th>Employee</th><th>Department</th><th>Previous JC</th><th>Status</th><th>Without Work Since</th><th>Ideal Time</th></tr>'+rows.map(x=>'<tr><td><b>'+esc(x.u.name)+'</b></td><td>'+esc(x.u.department||'—')+'</td><td><b>'+esc(x.prev.job)+'</b></td><td>'+esc(x.status)+'</td><td>'+esc(tm(x.since))+'</td><td><b>'+fm(x.minutes)+'</b></td></tr>').join('')+'</table></div>':empty;
   host.innerHTML='<h3>Current Without Work <span class="pill">'+rows.length+'</span></h3><div class="small muted">Appears after 5 minutes without starting another productive Job Card.</div>'+table;
 }
 function renderHistory(){
   const host=document.getElementById('v247History');if(!host)return;
   const {from,to}=bounds(),filter=document.getElementById('v247Employee')?.value||'';
   const us=users.filter(u=>u&&u.role==='Employee'&&(!filter||String(u.id)===filter));
   const rows=us.flatMap(u=>history(u.id,from,to,true).map(x=>({...x,u}))).sort((a,b)=>b.start-a.start);
   const total=rows.reduce((n,x)=>n+x.minutes,0);
   let html='<div class="notice"><b>Total Ideal Time</b><div class="stat">'+fm(total)+'</div><span class="small">'+rows.length+' gap'+(rows.length===1?'':'s')+'</span></div>';
   if(rows.length){
     html+='<div class="v74-scroll"><table><tr><th>Employee</th><th>Date / Start</th><th>Previous JC</th><th>Next JC</th><th>Previous Status</th><th>End</th><th>Ideal Time</th></tr>';
     html+=rows.map(x=>'<tr><td><b>'+esc(x.u.name)+'</b><br><span class="small">'+esc(x.u.department||'')+'</span></td><td>'+esc(dt(x.start))+'</td><td>'+esc(x.fromJob)+'</td><td>'+esc(x.toJob)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.open?'Current':dt(x.end))+'</td><td><b>'+fm(x.minutes)+'</b></td></tr>').join('');
     html+='</table></div>';
   }else{
     html+='<div class="notice">No Ideal Time gaps in the selected period.</div>';
   }
   host.innerHTML=html;
 }
 window.v247RenderIdeal=function(){renderLive();renderHistory()};
 window.v247OpenIdealTime=function(){
   if(!me||!['Manager','Supervisor'].includes(me.role))return;const n=new Date(),first=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-01',today=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'),opts=users.filter(u=>u&&u.role==='Employee').map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+' · '+esc(u.department||'')+'</option>').join('');
   openModal('<div class="section-title"><h2>◷ Ideal Time</h2><div><button class="secondary" onclick="window.print()">Print</button> <button class="secondary" onclick="closeModal()">Close</button></div></div><div id="v247Live"></div><hr><h3>Ideal Time History</h3><div class="row"><label>From<br><input id="v247From" type="date" value="'+first+'" onchange="v247RenderIdeal()"></label><label>To<br><input id="v247To" type="date" value="'+today+'" onchange="v247RenderIdeal()"></label><label>Employee<br><select id="v247Employee" onchange="v247RenderIdeal()"><option value="">All Employees</option>'+opts+'</select></label></div><div id="v247History" style="margin-top:12px"></div>');
   setTimeout(window.v247RenderIdeal,0);
 };
 function inject(){
   if(!me||!['Manager','Supervisor'].includes(me.role))return;
   const root=document.getElementById(me.role==='Manager'?'managerView':'supervisorView');if(!root)return;
   if(me.role==='Supervisor'){
     const tile=root.querySelector('.v143-top-three .ideal-worker');
     if(tile){
       const n=window.v247CurrentIdealRows?window.v247CurrentIdealRows().length:0;
       const stat=tile.querySelector('.stat,strong');if(stat)stat.textContent=String(n);
       tile.setAttribute('onclick','v143OpenIdealWorker()');tile.setAttribute('data-count-state',n>0?'active':'empty');
     }
     root.querySelectorAll('#v247IdealDashboard').forEach(x=>x.remove());
     return;
   }
   let b=root.querySelector('#v247IdealDashboard');
   if(!b){b=document.createElement('button');b.id='v247IdealDashboard'}
   b.className='v67-control v247-ideal-control clickable';
   b.setAttribute('onclick','v247OpenIdealTime()');
   b.innerHTML='<div class="section-title"><h3>◷ Ideal Time</h3><span class="pill">LIVE</span></div><div class="small muted">Employees without productive work · 5-minute grace · full history</div>';
   const g=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');
   if(g&&b.parentNode!==g)g.appendChild(b);else if(!g&&!b.isConnected)root.appendChild(b);
 }
 window.v247InjectDashboard=inject;
 if(typeof window.v156SettleManagerUI==='function'&&!window.v156SettleManagerUI.__v247){
   const prior=window.v156SettleManagerUI;
   const wrapped=function(){const r=prior.apply(this,arguments);setTimeout(inject,0);return r};wrapped.__v247=true;window.v156SettleManagerUI=wrapped;
 }
 const oldRender=window.render;window.render=function(){const r=typeof oldRender==='function'?oldRender.apply(this,arguments):undefined;setTimeout(inject,0);return r};
 if(window.v247IdealTimer)clearInterval(window.v247IdealTimer);window.v247IdealTimer=setInterval(()=>{if(document.getElementById('v247Live'))renderLive();inject()},15000);
 setTimeout(inject,0);window.v247IdealTimeReady=true;
})();


/* V270 MANAGER OVERDUE TIME REVIEW — completed JC employee overrun follow-up. */
(function(){'use strict';
 const H='ID001';
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const fm=m=>{try{return typeof F==='function'?F(Math.max(0,+m||0)):fmt(Math.max(0,+m||0))}catch(_){const n=Math.max(0,Math.round(+m||0));return Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m'}};
 const person=id=>{try{return typeof P==='function'?P(id):user(id)}catch(_){return{name:id||'—',department:''}}};
 const job=no=>(state.jobs||[]).find(j=>j&&String(j.no)===String(no))||{};
 const actual=a=>{try{return typeof A==='function'?A(a):totalForAssignment(a)}catch(_){return 0}};
 const assigns=no=>(state.assign||[]).filter(a=>a&&String(a.job)===String(no)&&a.job!==H&&!a.cancelled);
 const jcComplete=no=>{const j=job(no);return j.delivered||String(j.status||'').toLowerCase()==='delivered'};
 const key=a=>String(a.id||[a.job,a.emp,a.assignedAt||0].join('|'));
 const reviews=()=>{state.overdueTimeReviews=Array.isArray(state.overdueTimeReviews)?state.overdueTimeReviews:[];return state.overdueTimeReviews};
 const reviewed=a=>reviews().some(r=>r&&String(r.assignmentKey)===key(a)&&r.reviewed===true);
 function pending(){
   return (state.assign||[]).filter(a=>a&&a.job!==H&&!a.cancelled&&a.completed&&jcComplete(a.job)&&(+a.suggested||0)>0&&actual(a)>(+a.suggested||0)&&!reviewed(a))
     .map(a=>({a,j:job(a.job),u:person(a.emp),sg:+a.suggested||0,ac:actual(a),over:actual(a)-(+a.suggested||0)}))
     .sort((x,y)=>(+y.a.completedAt||0)-(+x.a.completedAt||0));
 }
 window.v270OverdueRows=pending;
 window.v270OverdueCount=()=>pending().length;
 function sessions(a){return (state.sessions||[]).filter(s=>s&&((s.assignmentId&&String(s.assignmentId)===String(a.id))||(!s.assignmentId&&String(s.job)===String(a.job)&&String(s.emp)===String(a.emp)))).slice().sort((x,y)=>(+x.start||0)-(+y.start||0))}
 function shareData(a){const j=job(a.job),u=person(a.emp),sg=+a.suggested||0,ac=actual(a);return{reg:j.reg||j.registration||'—',vehicle:j.vehicle||[j.make,j.model].filter(Boolean).join(' ')||'—',jc:a.job,person:u.name||a.emp,sg,ac,over:Math.max(0,ac-sg)}}
 function shareHtml(a){const x=shareData(a);return '<!doctype html><html><head><meta charset="utf-8"><title>Overdue Time Review - '+esc(x.jc)+'</title><style>@page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;color:#102a43;margin:0}.card{max-width:620px;margin:20px auto;border:1px solid #bfd0df;border-radius:16px;overflow:hidden}.head{background:#173f6b;color:#fff;padding:16px 20px}.head small{font-weight:800;letter-spacing:.5px}.head h2{margin:4px 0 0}.grid{display:grid;grid-template-columns:1fr 1fr}.item{padding:13px 16px;border-bottom:1px solid #e2e8f0}.item:nth-child(odd){border-right:1px solid #e2e8f0}.item span{display:block;font-size:10px;font-weight:800;color:#627d98;text-transform:uppercase}.item b{display:block;margin-top:4px;font-size:16px}.over{background:#fff0f2;color:#9b1c31}.foot{padding:10px 16px;font-size:10px;color:#627d98}@media(max-width:520px){.grid{grid-template-columns:1fr}.item:nth-child(odd){border-right:0}}</style></head><body><div class="card"><div class="head"><small>ZUKAIT AUTO SERVICES</small><h2>Overdue Time Review</h2></div><div class="grid"><div class="item"><span>Vehicle Number</span><b>'+esc(x.reg)+'</b></div><div class="item"><span>Vehicle</span><b>'+esc(formatVehicleName(x.vehicle))+'</b></div><div class="item"><span>Job Card</span><b>'+esc(x.jc)+'</b></div><div class="item"><span>Worked Person</span><b>'+esc(x.person)+'</b></div><div class="item"><span>Suggested Time</span><b>'+esc(fm(x.sg))+'</b></div><div class="item"><span>Actual Time</span><b>'+esc(fm(x.ac))+'</b></div><div class="item over"><span>Overdue Time</span><b>'+esc(fm(x.over))+'</b></div></div><div class="foot">Workshop time review summary</div></div></body></html>'}
 function shareText(a){const x=shareData(a);return 'ZUKAIT AUTO SERVICES - Overdue Time Review\\nVehicle Number: '+x.reg+'\\nVehicle: '+x.vehicle+'\\nJob Card: '+x.jc+'\\nWorked Person: '+x.person+'\\nSuggested Time: '+fm(x.sg)+'\\nActual Time: '+fm(x.ac)+'\\nOverdue Time: '+fm(x.over)}
 window.v270SharePdf=function(id){const a=(state.assign||[]).find(x=>x&&String(x.id)===String(id));if(!a)return alert('Work record not found.');const html=shareHtml(a);if(typeof window.v112PrintHtml==='function')return window.v112PrintHtml(html,'Overdue Time Review '+a.job);const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();w.print()}};
 window.v270ShareWhatsApp=function(id){const a=(state.assign||[]).find(x=>x&&String(x.id)===String(id));if(!a)return alert('Work record not found.');const t=shareText(a);if(typeof window.v112ShareText==='function')return window.v112ShareText(t);if(navigator.share)return navigator.share({title:'Overdue Time Review',text:t});};
 window.v270Share=function(id){const a=(state.assign||[]).find(x=>x&&String(x.id)===String(id));if(!a)return alert('Work record not found.');const t=shareText(a);if(navigator.share)return navigator.share({title:'Overdue Time Review',text:t}).catch(()=>{});if(typeof window.v112ShareText==='function')return window.v112ShareText(t)};
 window.v270MarkReviewed=function(id){if(!me||me.role!=='Manager')return;const a=(state.assign||[]).find(x=>x&&String(x.id)===String(id));if(!a)return alert('Work record not found.');if(!confirm('Mark this employee overdue-time item as Reviewed? It will leave the pending list but remain in review history.'))return;reviews().push({id:'OTR-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),assignmentKey:key(a),assignmentId:a.id||'',job:a.job,emp:a.emp,suggested:+a.suggested||0,actual:actual(a),overdue:Math.max(0,actual(a)-(+a.suggested||0)),reviewed:true,reviewedBy:me.id,reviewedAt:Date.now()});save();if(typeof window.v273OpenTimeAttention==='function')window.v273OpenTimeAttention('completed');else window.v270OpenOverdue();setTimeout(window.v270Inject,0)};
 window.v270OpenReview=function(id){const a=(state.assign||[]).find(x=>x&&String(x.id)===String(id));if(!a)return alert('Work record not found.');const x=shareData(a),ss=sessions(a);const hist=ss.length?'<div class="v74-scroll"><table><tr><th>Start</th><th>End</th><th>Duration</th></tr>'+ss.map(s=>'<tr><td>'+esc(new Date(s.start).toLocaleString())+'</td><td>'+esc(s.end?new Date(s.end).toLocaleString():'—')+'</td><td>'+esc(fm(((s.end||Date.now())-s.start)/60000))+'</td></tr>').join('')+'</table></div>':'<div class="notice">No session history found.</div>';openModal('<div class="section-title"><h2>⏱ Overdue Time Review</h2><button class="secondary" onclick="window.v273OpenTimeAttention?window.v273OpenTimeAttention(\'completed\'):v270OpenOverdue()">← Back</button></div><div class="v270-review-card"><div><span>Vehicle / Reg.</span><b>'+esc(formatVehicleName(x.vehicle))+' · '+esc(x.reg)+'</b></div><div><span>Job Card</span><b>'+esc(x.jc)+'</b></div><div><span>Worked Person</span><b>'+esc(x.person)+'</b></div><div><span>Suggested</span><b>'+esc(fm(x.sg))+'</b></div><div><span>Actual</span><b>'+esc(fm(x.ac))+'</b></div><div class="over"><span>Overdue</span><b>'+esc(fm(x.over))+'</b></div></div><h3>Employee Work Time</h3>'+hist+'<div class="v270-actions"><button class="blue" onclick="zukaitOpenCompletedDetails(\''+esc(a.job)+'\')">WORK DETAILS</button><button onclick="v270SharePdf(\''+esc(a.id)+'\')">PDF</button><button class="green" onclick="v270ShareWhatsApp(\''+esc(a.id)+'\')">WHATSAPP</button><button onclick="v270Share(\''+esc(a.id)+'\')">SHARE</button><button class="purple" onclick="v270MarkReviewed(\''+esc(a.id)+'\')">✓ REVIEWED</button></div>')};
 window.v270OpenOverdue=function(){if(!me||me.role!=='Manager')return;const rows=pending();const body=rows.length?'<div class="v74-scroll"><table><tr><th>JC</th><th>Vehicle / Reg.</th><th>Employee</th><th>Department</th><th>Suggested</th><th>Actual</th><th>Overdue</th><th></th></tr>'+rows.map(x=>'<tr><td><b>'+esc(x.a.job)+'</b></td><td>'+esc(formatVehicleName(x.j.vehicle)||'—')+'<br><span class="small">'+esc(x.j.reg||'—')+'</span></td><td><b>'+esc(x.u.name||x.a.emp)+'</b></td><td>'+esc(x.u.department||'—')+'</td><td>'+esc(fm(x.sg))+'</td><td>'+esc(fm(x.ac))+'</td><td><b class="v270-over">'+esc(fm(x.over))+'</b></td><td><button class="blue" onclick="v270OpenReview(\''+esc(x.a.id)+'\')">REVIEW</button></td></tr>').join('')+'</table></div>':'<div class="notice"><b>No overdue-time reviews pending.</b><br><span class="small">Completed Job Cards appear here only when an employee actual time exceeds their suggested time.</span></div>';openModal('<div class="section-title"><h2>⏱ Overdue Time Review <span class="pill">'+rows.length+'</span></h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body)};
 function inject(){
   if(typeof window.v273SettleTimeAttention==='function')return window.v273SettleTimeAttention();
   if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;const n=pending().length;
   let b=root.querySelector('#v270OverdueTile');
   if(!b){const attention=[...root.querySelectorAll('button')].filter(x=>/^\\s*(?:⚠\\s*)?Attention\\b/i.test((x.textContent||'').trim()));const target=attention.length>1?attention[attention.length-1]:null;if(target){b=target;b.id='v270OverdueTile'}else{const g=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');if(!g)return;b=document.createElement('button');b.id='v270OverdueTile';g.appendChild(b)}}
   b.type='button';b.className='v67-control v270-overdue-control';b.removeAttribute('onclick');b.onclick=e=>{e.preventDefault();e.stopPropagation();window.v270OpenOverdue()};b.innerHTML='<span>⏱ Overdue Time Review</span><b>'+n+'</b><small>Completed work awaiting manager review</small><em>›</em>';
 }
 window.v270Inject=inject;
 if(typeof window.v156SettleManagerUI==='function'&&!window.v156SettleManagerUI.__v270){const prior=window.v156SettleManagerUI;const fn=function(){const r=prior.apply(this,arguments);setTimeout(inject,0);return r};fn.__v270=true;window.v156SettleManagerUI=fn}
 const oldRender=window.render;window.render=function(){const r=typeof oldRender==='function'?oldRender.apply(this,arguments):undefined;setTimeout(inject,0);return r};
 const st=document.createElement('style');st.id='v270OverdueStyle';st.textContent='.v270-overdue-control{background:linear-gradient(145deg,#fff4df,#ffe7b3)!important;border:1px solid #e4b85d!important;color:#603b00!important}.v270-overdue-control>span{font-weight:900!important}.v270-overdue-control>b{font-size:24px!important;color:#9a5200!important}.v270-overdue-control small{color:#79520d!important}.v270-over{color:#b42318}.v270-review-card{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}.v270-review-card>div{padding:12px;border:1px solid #cbd8e5;border-radius:12px;background:#f7fbff}.v270-review-card span{display:block;font-size:10px;font-weight:900;color:#52677a;text-transform:uppercase}.v270-review-card b{display:block;margin-top:5px;color:#102a43}.v270-review-card .over{background:#fff0f2;border-color:#efc2c9}.v270-review-card .over b{color:#a61b32}.v270-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.v270-actions button{min-height:42px}@media(max-width:620px){.v270-review-card{grid-template-columns:repeat(2,1fr)}.v270-actions button{flex:1 1 46%}}';document.head.appendChild(st);
 setTimeout(inject,0);window.v270OverdueReviewReady=true;
})();


/* V271 SUPERVISOR WORKSHOP MODULE ORDER + DISTINCT CARD IDENTITY — presentation only. */
(function(){'use strict';
 function card(root,re){return [...root.querySelectorAll('button')].find(b=>re.test((b.textContent||'').replace(/\s+/g,' ').trim()))||null}
 function apply(){
  if(!window.me||me.role!=='Supervisor')return;
  const root=document.getElementById('supervisorView');if(!root)return;
  // Match the approved mobile layout: Invoice, Consumables, Parts, QC,
  // Ready, Delivered, then Estimate + Need Attention on the final row.
  // Existing identity classes keep their established colors and icons.
  const items=[
   [card(root,/\bInvoice Entry\b/i),1],
   [card(root,/\bCONSUMABLES\b/i),2],
   [card(root,/\bSPARE PARTS\b/i),3],
   [card(root,/^QC\b/i),4],
   [card(root,/\bReady\s+to\s+Deliver\b/i),5],
   [card(root,/\bDelivered\s+Vehicles\b/i),6],
   [card(root,/\bESTIMATE\b/i),0]
  ];
  const present=items.filter(([x])=>!!x).map(([x])=>x);if(present.length<5)return;
  const counts=new Map();present.forEach(x=>counts.set(x.parentElement,(counts.get(x.parentElement)||0)+1));
  const grid=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0];if(!grid||counts.get(grid)<5)return;
  grid.classList.add('v271-workshop-grid');
  items.forEach(([x,i])=>{if(x&&x.parentElement===grid){x.classList.add('v271-workshop-card','v271-card-'+i);grid.appendChild(x)}});
  const estimate=items[6][0],attention=root.querySelector('#supervisorNeedAttentionTile');
  if(estimate&&estimate.parentElement===grid&&attention){
   attention.classList.add('v271-workshop-card','v271-card-7');
   estimate.insertAdjacentElement('afterend',attention);
  }
 }
 window.v271ArrangeSupervisorModules=apply;
 const prior=window.render;window.render=function(){const r=typeof prior==='function'?prior.apply(this,arguments):undefined;setTimeout(apply,0);return r};
 if(!document.getElementById('v271SupervisorModuleStyle')){const s=document.createElement('style');s.id='v271SupervisorModuleStyle';s.textContent='#supervisorView .v271-workshop-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:13px 10px!important;align-items:stretch!important}#supervisorView .v271-workshop-card{width:100%!important;margin:0!important;min-height:112px!important;position:relative!important;border-radius:19px!important;padding:13px!important;text-align:left!important;box-shadow:inset 0 2px 1px #fff,0 5px 0 var(--v271-edge),0 10px 17px var(--v271-shadow)!important;border:1.5px solid var(--v271-edge)!important;background:linear-gradient(145deg,#fff,var(--v271-bg))!important;color:var(--v271-ink)!important}#supervisorView .v271-card-0{--v271-bg:#ccfbf1;--v271-edge:#2dd4bf;--v271-ink:#134e4a;--v271-shadow:#0f766e2b}#supervisorView .v271-card-1{--v271-bg:#ede9fe;--v271-edge:#a78bfa;--v271-ink:#5b21b6;--v271-shadow:#7c3aed29}#supervisorView .v271-card-2{--v271-bg:#ffe4ef;--v271-edge:#f5a6c6;--v271-ink:#831843;--v271-shadow:#db27772b}#supervisorView .v271-card-3{--v271-bg:#e0f2fe;--v271-edge:#38bdf8;--v271-ink:#075985;--v271-shadow:#0284c72b}#supervisorView .v271-card-4{--v271-bg:#e0e7ff;--v271-edge:#818cf8;--v271-ink:#3730a3;--v271-shadow:#4f46e52b}#supervisorView .v271-card-5{--v271-bg:#d1fae5;--v271-edge:#34d399;--v271-ink:#065f46;--v271-shadow:#0596692b}#supervisorView .v271-card-6{--v271-bg:#dbeafe;--v271-edge:#60a5fa;--v271-ink:#1e40af;--v271-shadow:#2563eb2b}#supervisorView .v271-workshop-card:before{display:grid;place-items:center;position:absolute;left:12px;top:50%;transform:translateY(-50%);width:39px;height:39px;border-radius:50%;background:#ffffffc9;border:1px solid var(--v271-edge);box-shadow:0 3px 7px var(--v271-shadow);font-size:20px}#supervisorView .v271-card-0:before{content:"🧾"}#supervisorView .v271-card-1:before{content:"📄"}#supervisorView .v271-card-2:before{content:"🎨"}#supervisorView .v271-card-3:before{content:"⚙️"}#supervisorView .v271-card-4:before{content:"✓"}#supervisorView .v271-card-5:before{content:"🚗"}#supervisorView .v271-card-6:before{content:"🚙"}#supervisorView .v271-workshop-card{padding-left:61px!important}#supervisorView .v271-workshop-card *{color:inherit!important}#supervisorView .v271-workshop-card>span:first-child{font-size:0!important;width:0!important;height:0!important;margin:0!important;border:0!important;box-shadow:none!important;background:none!important}#supervisorView .v271-workshop-card>span:first-child:after{content:none!important}@media(max-width:420px){#supervisorView .v271-workshop-card{min-height:104px!important;padding:10px 8px 10px 52px!important}#supervisorView .v271-workshop-card:before{left:8px;width:35px;height:35px;font-size:18px}}';document.head.appendChild(s)}
 if(!document.getElementById('v271SupervisorAttentionStyle')){
  const style=document.createElement('style');style.id='v271SupervisorAttentionStyle';
  style.textContent='#supervisorView #supervisorNeedAttentionTile{position:relative!important;min-width:0!important;min-height:100px!important;padding:13px 63px 13px 12px!important;border:1.5px solid #f6bd35!important;border-radius:19px!important;background:linear-gradient(145deg,#ffffff,#fff1cd)!important;color:#7c2d12!important;box-shadow:inset 0 2px 1px #fff,0 5px 0 #f6bd35,0 10px 17px #d977062b!important;text-align:left!important}#supervisorView #supervisorNeedAttentionTile .v143-attention-count{position:absolute;right:23px;top:50%;transform:translateY(-50%);display:grid;place-items:center;min-width:34px;height:34px;padding:0 3px;border-radius:99px;background:#f59e0b!important;border:1px solid #d97706;color:#ffffff!important;font-size:16px;font-weight:900;line-height:1}#supervisorView #supervisorNeedAttentionTile em{position:absolute;top:50%;right:7px;transform:translateY(-50%);font-size:21px;font-style:normal;font-weight:900;color:#7c2d12!important}#supervisorView #supervisorNeedAttentionTile b{font-size:11px!important;line-height:1.15}#supervisorView #supervisorNeedAttentionTile small{font-size:9px!important;color:#7c2d12!important;line-height:1.2}#supervisorView #supervisorNeedAttentionTile.v271-workshop-card{--v271-bg:#fff1cd;--v271-edge:#f6bd35;--v271-ink:#7c2d12;--v271-shadow:#d977062b;padding-left:60px!important}#supervisorView #supervisorNeedAttentionTile.v271-workshop-card:before{content:"⚠️";background:#fff9eb}#supervisorView #supervisorNeedAttentionTile.v271-workshop-card>span:first-child{font-size:0!important;width:0!important;height:0!important}#supervisorView #supervisorNeedAttentionTile:focus-visible{outline:3px solid #d97706;outline-offset:3px}@media(max-width:420px){#supervisorView #supervisorNeedAttentionTile{min-height:104px!important;padding:10px 55px 10px 8px!important}#supervisorView #supervisorNeedAttentionTile.v271-workshop-card{padding-left:51px!important}#supervisorView #supervisorNeedAttentionTile .v143-attention-count{right:20px;min-width:29px;height:29px;font-size:14px}}';
  document.head.appendChild(style);
 }
 setTimeout(apply,0);window.v271SupervisorModuleOrderReady=true;
})();


/* V271 SPARE PARTS MODERN MOBILE UI — presentation only; preserves existing actions/data. */
(function(){'use strict';
 function t(e){return(e&&e.textContent||'').replace(/\s+/g,' ').trim()}
 function apply(){const root=document.getElementById('modal')||document.body,bs=[...root.querySelectorAll('button')],defs=[[/\bCreate Parts List\b/i,'sp-create','📝'],[/\bNew Parts List\b/i,'sp-new','NEW'],[/^Parts List\b/i,'sp-list','📋'],[/\bParts Arrived\b/i,'sp-arrived','📦'],[/\bParts Waiting\b/i,'sp-wait','⌛'],[/\bParts Pending\b/i,'sp-pending','🔎'],[/\bPurchase Completed\b/i,'sp-complete','✓'],[/\bDelivered Vehicle\s*[–-]\s*Pending Parts\b/i,'sp-delivered','🚗'],[/\bInvoice Entry\b/i,'sp-invoice','🧾']];const cards=defs.map(d=>{const b=bs.find(x=>d[0].test(t(x)));if(b){b.classList.add('v271-sp-card','v271-'+d[1]);b.dataset.v271Icon=d[2]}return b}).filter(Boolean);if(cards.length<7)return;const m=new Map;cards.forEach(x=>m.set(x.parentElement,(m.get(x.parentElement)||0)+1));const grid=[...m.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0];if(grid&&m.get(grid)>=6)grid.classList.add('v271-sp-grid');const inp=[...root.querySelectorAll('input')].find(x=>/JC\s*\/\s*PL|registration\s*\/\s*part/i.test(x.placeholder||''));if(inp){inp.classList.add('v271-sp-search');inp.parentElement&&inp.parentElement.classList.add('v271-sp-search-wrap')}const sb=bs.find(b=>/^Search$/i.test(t(b)));if(sb)sb.classList.add('v271-sp-search-btn');const at=bs.find(b=>/\bParts Attention\b/i.test(t(b)))||[...root.querySelectorAll('div')].find(x=>/\bParts Attention\b/i.test(t(x))&&t(x).length<80);if(at)at.classList.add('v271-sp-attention')}
 window.v271ModernSpareParts=apply;document.addEventListener('click',()=>setTimeout(apply,0),true);const om=window.openModal;if(typeof om==='function'&&!om.__v271sp){const fn=function(){const r=om.apply(this,arguments);setTimeout(apply,0);return r};fn.__v271sp=true;window.openModal=fn}
 if(!document.getElementById('v271SparePartsStyle')){const s=document.createElement('style');s.id='v271SparePartsStyle';s.textContent='.v271-sp-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:14px 12px!important;align-items:stretch!important}.v271-sp-card{--sp:#2f80ed;--spbg:#eaf4ff;position:relative!important;min-height:118px!important;margin:0!important;padding:16px 46px 14px 68px!important;border-radius:22px!important;border:1px solid #c9dcec!important;background:linear-gradient(145deg,#fff,var(--spbg))!important;box-shadow:inset 0 1px 0 #fff,0 7px 18px #163a5f18!important;text-align:left!important;color:#153553!important;overflow:hidden!important}.v271-sp-card:before{content:attr(data-v271-icon);position:absolute;left:14px;top:17px;width:42px;height:42px;border-radius:14px;display:grid;place-items:center;background:#ffffffd9;border:1px solid #d4e1ec;box-shadow:0 4px 10px #163a5f16;font-size:21px;font-weight:900;color:var(--sp)}.v271-sp-card:after{content:"›";position:absolute;right:14px;bottom:14px;font-size:30px;line-height:1;color:var(--sp);opacity:.72}.v271-sp-create,.v271-sp-list{--sp:#3b6ff5;--spbg:#edf3ff}.v271-sp-new,.v271-sp-pending{--sp:#12aeda;--spbg:#e7faff}.v271-sp-arrived,.v271-sp-complete{--sp:#25b94f;--spbg:#e9fbef}.v271-sp-wait{--sp:#ed9400;--spbg:#fff5dc}.v271-sp-delivered{--sp:#e3343d;--spbg:#fff0f1}.v271-sp-invoice{--sp:#8057e8;--spbg:#f3efff}.v271-sp-search-wrap{display:flex!important;gap:10px!important;align-items:stretch!important}.v271-sp-search{min-height:58px!important;border-radius:18px!important;border:1px solid #c9d7e5!important;background:#fff!important;box-shadow:0 5px 14px #163a5f12!important;font-size:17px!important}.v271-sp-search-btn{min-height:58px!important;border-radius:18px!important;background:linear-gradient(145deg,#3b82f6,#1767df)!important;box-shadow:0 6px 14px #1767df38!important}.v271-sp-attention{border-radius:20px!important;border:1px solid #ffbe55!important;background:linear-gradient(145deg,#fffaf0,#fff0cc)!important;color:#995200!important;box-shadow:0 5px 14px #a7660018!important}@media(max-width:420px){.v271-sp-grid{gap:11px 9px!important}.v271-sp-card{min-height:108px!important;padding:13px 35px 12px 55px!important;border-radius:18px!important;font-size:14px!important}.v271-sp-card:before{left:10px;top:13px;width:36px;height:36px;border-radius:12px;font-size:18px}.v271-sp-card:after{right:9px;bottom:10px;font-size:25px}.v271-sp-search{font-size:15px!important}}';document.head.appendChild(s)}setTimeout(apply,0);window.v271SparePartsModernReady=true;
})();


/* V271 PARTS LIST DETAIL COMPACT UI — presentation only. */
(function(){'use strict';
 function tx(e){return(e&&e.textContent||'').replace(/\s+/g,' ').trim()}
 function apply(){const root=document.getElementById('modal')||document.body,bs=[...root.querySelectorAll('button')];const pdf=bs.find(b=>/Print\s*\/\s*PDF/i.test(tx(b))),wa=bs.find(b=>/WhatsApp List/i.test(tx(b))),add=bs.find(b=>/Add Additional/i.test(tx(b)));if(!pdf||!wa)return;[pdf,wa,add].filter(Boolean).forEach(b=>b.classList.add('v271-pl-action'));const heads=[...root.querySelectorAll('div,h1,h2,h3')].filter(e=>/^Parts List$/i.test(tx(e)));heads.forEach(e=>e.classList.add('v271-pl-heading'));const edits=bs.filter(b=>/^\s*(?:✏️|✎|🖊️)?\s*Edit\s*$/i.test(tx(b)));edits.forEach(b=>{b.classList.add('v271-pl-edit');const row=b.closest('tr,.part-row,.parts-row,.item,.card')||b.parentElement?.parentElement;if(row)row.classList.add('v271-pl-row')});const dels=bs.filter(b=>/Delete/i.test(tx(b)));dels.forEach(b=>b.classList.add('v271-pl-delete'));[...root.querySelectorAll('span,b,div,td')].forEach(e=>{const z=tx(e);if(/^(LISTED|ENQUIRY|ORDERED|RECEIVED|COMPLETED)$/i.test(z)&&e.children.length===0)e.classList.add('v271-pl-status','v271-pl-'+z.toLowerCase())});const total=[...root.querySelectorAll('div')].find(e=>/Total Final Price/i.test(tx(e))&&/OMR/i.test(tx(e))&&tx(e).length<100);if(total)total.classList.add('v271-pl-total');edits.forEach(b=>{const row=b.closest('.v271-pl-row');if(!row)return;const candidates=[...row.querySelectorAll('div,span,b,td')].filter(e=>e.children.length===0&&tx(e)&&!/^\d+$/.test(tx(e))&&!/^(Edit|Delete|LISTED|ENQUIRY|ORDERED|RECEIVED|COMPLETED|—|-|\d+(\.\d+)?)$/i.test(tx(e)));if(candidates.length)candidates.sort((a,b)=>tx(b).length-tx(a).length)[0].classList.add('v271-pl-partname')})}
 window.v271CompactPartsList=apply;document.addEventListener('click',()=>setTimeout(apply,0),true);const om=window.openModal;if(typeof om==='function'&&!om.__v271pl){const fn=function(){const r=om.apply(this,arguments);setTimeout(apply,0);return r};fn.__v271pl=true;window.openModal=fn}
 if(!document.getElementById('v271PartsListDetailStyle')){const s=document.createElement('style');s.id='v271PartsListDetailStyle';s.textContent='.v271-pl-action{min-height:50px!important;border-radius:16px!important;font-weight:850!important;box-shadow:0 5px 12px #163a5f20!important}.v271-pl-heading{font-weight:900!important;color:#173958!important}.v271-pl-row{min-height:68px!important;border-radius:15px!important;box-shadow:0 3px 10px #163a5f10!important}.v271-pl-partname{font-size:18px!important;font-weight:900!important;line-height:1.22!important;color:#102f50!important;letter-spacing:-.15px!important}.v271-pl-edit{min-width:44px!important;width:auto!important;min-height:38px!important;padding:7px 10px!important;border-radius:11px!important;font-size:13px!important}.v271-pl-delete{min-width:44px!important;min-height:38px!important;padding:7px 10px!important;border-radius:11px!important;font-size:13px!important}.v271-pl-status{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:76px!important;padding:6px 10px!important;border-radius:999px!important;font-size:11px!important;font-weight:900!important}.v271-pl-listed{background:#e8eef5!important;color:#536b84!important}.v271-pl-enquiry{background:#fff0bd!important;color:#8a5600!important}.v271-pl-ordered{background:#dbeafe!important;color:#1757b8!important}.v271-pl-received,.v271-pl-completed{background:#d9f8e5!important;color:#087a3d!important}.v271-pl-total{position:sticky!important;bottom:0!important;z-index:12!important;background:#eef7ffed!important;backdrop-filter:blur(8px)!important;border:1px solid #c6dced!important;border-radius:18px!important;box-shadow:0 -5px 18px #163a5f18!important}@media(max-width:420px){.v271-pl-partname{font-size:17px!important}.v271-pl-row{min-height:62px!important}.v271-pl-action{min-height:46px!important;font-size:13px!important}.v271-pl-edit,.v271-pl-delete{font-size:12px!important;padding:6px 8px!important}}';document.head.appendChild(s)}setTimeout(apply,0);window.v271PartsListDetailReady=true;
})();


/* V271 PARTS PENDING DETAIL MODERN UI — presentation only. */
(function(){'use strict';
 function tx(e){return(e&&e.textContent||'').replace(/\s+/g,' ').trim()}
 function apply(){const root=document.getElementById('modal')||document.body,bs=[...root.querySelectorAll('button')],pdf=bs.find(b=>/Print\s*\/\s*PDF/i.test(tx(b))),wa=bs.find(b=>/^WhatsApp(?: List)?$/i.test(tx(b)));if(!pdf||!wa)return;const pendingText=[...root.querySelectorAll('span,b,div')].some(e=>/\bPending\b/i.test(tx(e)));if(!pendingText)return;pdf.classList.add('v271-pp-action','v271-pp-pdf');wa.classList.add('v271-pp-action','v271-pp-wa');[...root.querySelectorAll('div,span,b')].forEach(e=>{const z=tx(e);if(/^\d+\s*Pending$/i.test(z)&&e.children.length===0)e.classList.add('v271-pp-count');if(/^Enquiry$/i.test(z)&&e.children.length===0)e.classList.add('v271-pp-status');if(/^Age\s+\d+\s*day\(s\)$/i.test(z)&&e.children.length===0){e.classList.add('v271-pp-age');const n=parseInt((z.match(/\d+/)||[0])[0],10);if(n>=7)e.classList.add('v271-pp-age-old')}});const enquiry=[...root.querySelectorAll('.v271-pp-status')];enquiry.forEach(st=>{const row=st.closest('tr,.part-row,.parts-row,.item,.card')||st.parentElement?.parentElement;if(!row)return;row.classList.add('v271-pp-row');const leaves=[...row.querySelectorAll('div,span,b,td')].filter(e=>e.children.length===0&&tx(e)&&!/^\d+$/.test(tx(e))&&!/^(Enquiry|Qty\s*\d+|Required\s*\d+|Age\s*\d+\s*day\(s\))$/i.test(tx(e)));if(leaves.length)leaves.sort((a,b)=>tx(b).length-tx(a).length)[0].classList.add('v271-pp-partname')});const header=[...root.querySelectorAll('div')].find(e=>/PL\d+/i.test(tx(e))&&/JC\s*\d+/i.test(tx(e))&&/Pending/i.test(tx(e))&&tx(e).length<180);if(header)header.classList.add('v271-pp-header')}
 window.v271ModernPartsPending=apply;document.addEventListener('click',()=>setTimeout(apply,0),true);const om=window.openModal;if(typeof om==='function'&&!om.__v271pp){const fn=function(){const r=om.apply(this,arguments);setTimeout(apply,0);return r};fn.__v271pp=true;window.openModal=fn}
 if(!document.getElementById('v271PartsPendingStyle')){const s=document.createElement('style');s.id='v271PartsPendingStyle';s.textContent='.v271-pp-header{border-radius:20px!important;border-left:5px solid #2377ed!important;background:linear-gradient(145deg,#fff,#f1f7ff)!important;box-shadow:0 5px 14px #163a5f16!important}.v271-pp-action{min-height:50px!important;border-radius:16px!important;font-weight:900!important;box-shadow:0 5px 13px #163a5f20!important}.v271-pp-pdf{background:linear-gradient(145deg,#3b82f6,#1767df)!important}.v271-pp-wa{background:linear-gradient(145deg,#21bd5a,#07983d)!important}.v271-pp-row{min-height:86px!important;border-radius:17px!important;border-left:4px solid #7dbbe0!important;background:linear-gradient(145deg,#fff,#f8fbff)!important;box-shadow:0 4px 12px #163a5f12!important}.v271-pp-partname{font-size:18px!important;font-weight:900!important;line-height:1.2!important;color:#102f50!important;letter-spacing:-.15px!important}.v271-pp-status{display:inline-flex!important;align-items:center!important;justify-content:center!important;padding:7px 12px!important;border-radius:999px!important;background:#fff0bd!important;color:#8a5600!important;font-size:11px!important;font-weight:900!important}.v271-pp-age{display:inline-flex!important;padding:5px 9px!important;border-radius:999px!important;background:#edf3f8!important;color:#536b84!important;font-weight:750!important}.v271-pp-age-old{background:#ffe5e8!important;color:#c11f2b!important}.v271-pp-count{padding:6px 11px!important;border-radius:999px!important;background:#ffe8eb!important;color:#c91f2c!important;font-weight:900!important}@media(max-width:420px){.v271-pp-partname{font-size:17px!important}.v271-pp-row{min-height:80px!important}.v271-pp-action{min-height:46px!important;font-size:13px!important}}';document.head.appendChild(s)}setTimeout(apply,0);window.v271PartsPendingModernReady=true;
})();
/* V273 MANAGER TIME ATTENTION — consolidate Attention, Over Allocated and Completed Overdue entry points. */
(function(){'use strict';
 const H='ID001',E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const P=id=>{try{return user(id)}catch(_){return{name:id}}};
 const F=m=>{try{return fmt(Math.max(0,+m||0))}catch(_){return Math.round(+m||0)+'m'}};
 function actual(a){try{return (window.zukaitV2?.efficiency?.assignmentActualMinutes?.(state,a)??totalForAssignment(a))||0}catch(_){return 0}}
 function runningRows(){
   const grouped=new Map(),jobs=state.jobs||[],flags=typeof window.v74AttentionRows==='function'?window.v74AttentionRows():[];
   const runningJob=j=>j&&!j.deleted&&!j.archived&&!j.delivered&&String(j.status||'').toLowerCase()!=='delivered'&&String(j.no)!==H;
   function add(j,a,reasons){if(!reasons.length)return;const k=String(j.no);if(!grouped.has(k))grouped.set(k,{job:j,items:[]});grouped.get(k).items.push({a,reasons})}
   for(const a of state.assign||[]){
     if(!a||a.cancelled||a.completed||a.job===H)continue;
     const j=jobs.find(j=>String(j.no)===String(a.job));if(!runningJob(j))continue;
     const reasons=flags.find(x=>x.a===a||String(x.a?.id||'')===String(a.id||''))?.rs?.filter(r=>!/^Over allocated by /i.test(String(r)))||[];
     if((+a.suggested||0)>0&&actual(a)>+a.suggested)reasons.unshift('Suggested time exceeded by '+F(actual(a)-+a.suggested));
     add(j,a,[...new Set(reasons)]);
   }
   const api=window.zukaitWorkshopOverview;
   for(const j of api?.unassigned?.(jobs,state.assign||[])||[])if(runningJob(j))add(j,null,['No technician assigned']);
   return [...grouped.values()];
 }
 function completed(){try{const api=window.zukaitWorkshopOverview;if(api?.overdueTimeRows)return api.overdueTimeRows().map(x=>({a:x.assignment,j:x.job,u:{name:x.employee},sg:x.suggested,ac:x.actual,over:x.exceeded,signature:x.signature}));return typeof window.v270OverdueRows==='function'?window.v270OverdueRows():[]}catch(_){return[]}}
 window.v273RunningAttentionRows=runningRows;
 window.v273RunningAttentionCount=()=>runningRows().length;
 window.v273TimeAttentionCount=window.v273RunningAttentionCount;
 window.v273OpenCompletedOverdueReview=function(id){
   if(!me||me.role!=='Manager')return;
   const row=completed().find(x=>String(x.a?.id||'')===String(id||''));
   if(!row)return alert('Overdue review item not found. Please refresh Delivered Vehicle Time Review.');
   if(window.zukaitWorkshopOverview?.openOverdueReview)return window.zukaitWorkshopOverview.openOverdueReview(row.a.job,row.a.id,row.signature);
   const x=row.a,j=row.j||{},u=row.u||{},ss=(state.sessions||[]).filter(s=>s&&((s.assignmentId&&String(s.assignmentId)===String(x.id))||(!s.assignmentId&&String(s.job)===String(x.job)&&String(s.emp)===String(x.emp)))).slice().sort((a,b)=>(+a.start||0)-(+b.start||0));
   const hist=ss.length?'<div class="v74-scroll"><table><tr><th>Start</th><th>End</th><th>Duration</th></tr>'+ss.map(s=>'<tr><td>'+E(new Date(s.start).toLocaleString())+'</td><td>'+E(s.end?new Date(s.end).toLocaleString():'—')+'</td><td>'+F(Math.max(0,((s.end||Date.now())-s.start)/60000))+'</td></tr>').join('')+'</table></div>':'<div class="notice">No session history found.</div>';
   const action=(label,fn,value,cls='')=>'<button type="button" class="'+cls+'" data-value="'+E(value)+'" onclick="window.'+fn+'(this.dataset.value)">'+label+'</button>';
   openModal('<div class="section-title"><h2>⏱ Delivered Vehicle Time Review</h2>'+action('← Back','v273OpenTimeAttention','completed','secondary')+'</div><div class="v270-review-card"><div><span>Vehicle / Reg.</span><b>'+E(j.vehicle||[j.make,j.model].filter(Boolean).join(' ')||'—')+' · '+E(j.reg||j.registration||'—')+'</b></div><div><span>Job Card</span><b>'+E(x.job)+'</b></div><div><span>Worked Person</span><b>'+E(u.name||x.emp)+'</b></div><div><span>Suggested</span><b>'+F(row.sg)+'</b></div><div><span>Actual</span><b>'+F(row.ac)+'</b></div><div class="over"><span>Overdue</span><b>'+F(row.over)+'</b></div></div><h3>Employee Work Time</h3>'+hist+'<div class="v270-actions">'+action('WORK DETAILS','zukaitOpenCompletedDetails',x.job,'blue')+action('PDF','v270SharePdf',x.id)+action('WHATSAPP','v270ShareWhatsApp',x.id,'green')+action('SHARE','v270Share',x.id)+action('✓ REVIEWED','v270MarkReviewed',x.id,'purple')+'</div>');
 };
 window.v273OpenTimeAttention=function(tab){
   if(!me||me.role!=='Manager')return;
   let title,body,count;
   if(tab==='completed'){
     const c=completed();title='Delivered Vehicle Time Review';count=c.length;
     body=window.zukaitWorkshopOverview?.completedTimeHtml?.()||(c.length?'<div class="v74-scroll"><table><tr><th>JC</th><th>Employee</th><th>Suggested</th><th>Actual</th><th>Exceeded</th><th></th></tr>'+c.map(x=>'<tr><td>'+E(x.a.job)+'</td><td>'+E(x.u?.name||x.a.emp)+'</td><td>'+F(x.sg)+'</td><td>'+F(x.ac)+'</td><td>'+F(x.over)+'</td><td><button class="blue" data-assignment="'+E(x.a.id)+'" onclick="window.v273OpenCompletedOverdueReview(this.dataset.assignment)">REVIEW</button></td></tr>').join('')+'</table></div>':'<div class="notice">No delivered vehicles are waiting for time review.</div>');
   }else{
     const rows=runningRows(),sync=window.zukaitLiveStatusAuthority?.consistencyIssues?.()||[];title='Running Work Attention';count=rows.length;
     const syncLabels={DUPLICATE_EMPLOYEE_LIVE_ROW:'Duplicate employee live status',DUPLICATE_ACTIVE_SESSION_ID:'Duplicate active session',ACTIVE_WITHOUT_SESSION:'Active status without session',ID001_JOB_MISMATCH:'ID001 / Job Card mismatch',NORMAL_STATUS_ON_ID001:'Normal work status on ID001',SESSION_START_IN_FUTURE:'Future session start time'};
     const syncHtml=sync.length?'<div class="notice"><b>⚠ Live Sync Warning</b><br><span class="muted">Read-only server-status check. No work record is changed here.</span>'+sync.map(x=>{const id=x.employeeId||(x.employees||[])[0]||'',u=id?P(id):null;return '<p><b>'+E(u?.name||id||'Unknown employee')+'</b> · '+E(syncLabels[x.code]||x.code)+(x.job?'<br>JC '+E(x.job):'')+(x.sessionId?'<br>Session '+E(x.sessionId):'')+'</p>'}).join('')+'</div>':'';
     body=syncHtml+'<p class="muted">One list of ongoing Job Cards needing attention. Time exceeded, pauses, older work, repeat work and unassigned jobs appear together. Each Job Card is counted once.</p>'+(rows.length?rows.map(x=>'<div class="wo-row"><div><b>JC '+E(x.job.no)+' · '+E(formatVehicleName(x.job.vehicle)||'Vehicle')+'</b><span>'+E(x.job.reg||'—')+'</span>'+x.items.map(i=>'<p><b>'+E(i.a?P(i.a.emp).name||i.a.emp:'Unassigned')+'</b><br>'+i.reasons.map(E).join('<br>')+(i.a?'<br>Suggested '+F(i.a.suggested)+' · Actual '+F(actual(i.a)):'')+'</p>').join('')+'</div><button class="blue" data-job="'+E(x.job.no)+'" onclick="window.zukaitOpenAttentionDetails(this.dataset.job)">VIEW</button></div>').join(''):'<div class="notice">No ongoing work needs attention.</div>');
   }
   openModal('<div class="section-title"><h2>'+title+' <span class="pill">'+count+'</span></h2><button class="secondary" onclick="closeModal()">Close</button></div>'+body);
 };
 function settle(){
   if(!me||me.role!=='Manager')return;const root=document.getElementById('managerView');if(!root)return;
   const legacyLiveOver=root.querySelector('.v43-kpi.over');if(legacyLiveOver)legacyLiveOver.style.display='none';
   const overdue=root.querySelector('#v270OverdueTile'),buttons=[...root.querySelectorAll('button')];
   const attention=buttons.filter(b=>/^\s*(?:⚠\s*)?Attention(?:\b|\d)/i.test((b.textContent||'').replace(/\s+/g,' ').trim()));
   if(!root.querySelector('#v273TimeAttentionTile')&&!overdue&&!attention.length){
     const grid=root.querySelector('.v67-control-grid,.v66-control-grid,.v65-control-grid');
     if(grid){const b=document.createElement('button');b.id='v273TimeAttentionTile';grid.appendChild(b)}
   }
   let tile=root.querySelector('#v273TimeAttentionTile')||overdue||attention[0];
   if(tile){
     tile.id='v273TimeAttentionTile';tile.type='button';tile.style.display='';tile.className='v67-feature v273-delivered-review';tile.removeAttribute?.('onclick');
     tile.onclick=e=>{e.preventDefault();e.stopPropagation();window.v273OpenTimeAttention('completed')};
     const html='<div><span>⏱ Delivered Vehicle Time Review</span><b>'+completed().length+'</b><small>Time exceeded · pending manager review</small></div><em>›</em>';
     if(tile.innerHTML!==html)tile.innerHTML=html;
     const request=buttons.find(b=>/Employee Requests/i.test(b.textContent||''));
     if(request&&request.nextElementSibling!==tile)request.insertAdjacentElement('afterend',tile);
   }
   attention.forEach(b=>{if(b!==tile)b.style.display='none'});
   const old=root.querySelector('#v270OverdueTile');if(old&&old!==tile)old.style.display='none';
   buttons.filter(b=>b!==tile&&/Over\s*-?\s*Allocated/i.test((b.textContent||'').replace(/\s+/g,' ').trim())).forEach(b=>{const perf=b.closest('.v123-manager-performance');if(!perf)b.style.display='none'});
   const perfOver=buttons.find(b=>/Over\s*Allocated/i.test((b.textContent||'').replace(/\s+/g,' ').trim())&&b.closest('.v123-manager-performance'));if(perfOver){perfOver.style.display='none'}
 }
 window.v273SettleTimeAttention=settle;
 window.v270OpenReview=function(id){return window.v273OpenCompletedOverdueReview(id)};
 window.v270OpenOverdue=function(){return window.v273OpenTimeAttention('completed')};
 window.v270Inject=settle;
 const legacyAttention=window.v66OpenAttention;window.v66OpenAttention=function(){if(me?.role==='Manager')return window.v273OpenTimeAttention('running');return legacyAttention?.apply(this,arguments)};
 const oldRender=window.render;window.render=function(){const r=typeof oldRender==='function'?oldRender.apply(this,arguments):undefined;setTimeout(settle,0);return r};
 if(!document.getElementById('v273TimeAttentionStyle')){const s=document.createElement('style');s.id='v273TimeAttentionStyle';s.textContent='#managerView .v67-first-row{grid-template-columns:repeat(2,minmax(0,1fr))!important}#managerView .v273-delivered-review{background:linear-gradient(145deg,#fff1f2,#ffd9de)!important;border:2px solid #dc3545!important;color:#9f1239!important;min-width:0!important;min-height:120px!important;padding:14px!important;text-align:left!important}#managerView .v273-delivered-review span{font-size:14px!important;font-weight:900!important;white-space:normal!important;overflow-wrap:anywhere!important}#managerView .v273-delivered-review b{color:#b91c1c!important;font-size:32px!important}#managerView .v273-delivered-review small{color:#9f1239!important}.v273-time-attention{background:linear-gradient(145deg,#fff0e8,#ffe0cf)!important;border:1px solid #efb48f!important;color:#71380f!important}.v273-time-attention>b{font-size:24px!important;color:#b45309!important}.v273-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:8px 0 12px}.v273-tabs button{min-height:48px;border:1px solid #cdd9e5;border-radius:12px;background:#f5f8fb;color:#31516f;font-weight:850;padding:7px}.v273-tabs button.on{background:#e7f1ff;border-color:#6aa6e8;color:#174f8b}.v273-tabs b{display:block;font-size:17px;margin-top:3px}@media(max-width:560px){.v273-tabs{grid-template-columns:1fr}.v273-tabs button{display:flex;justify-content:space-between;align-items:center;min-height:42px}.v273-tabs b{display:inline;margin:0}}';document.head.appendChild(s)}
 [0,100,400,900].forEach(ms=>setTimeout(settle,ms));
})();



/* V253 Daily Report readability: layout only; session data and report logic unchanged. */
(function(){
 const css=document.createElement('style');
 css.id='v253DailyReportReadability';
 css.textContent=`
 #modal .modal-box:has(.v253-daily-report-modal){width:min(96vw,980px)!important;max-width:96vw!important;padding:14px!important}
 .v253-daily-report-modal{width:100%;box-sizing:border-box}
 .v253-daily-report-modal>.section-title{margin:0 0 8px!important;gap:10px}
 .v253-daily-report-modal>.section-title h2{margin:0;font-size:22px;line-height:1.15}
 .v253-daily-report-modal>.section-title .secondary{min-height:38px;padding:7px 12px}
 .v253-daily-report-modal>.card{margin:0 0 10px!important;padding:10px 12px!important;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:10px}
 .v253-daily-report-modal>.card label{margin:0;display:grid;gap:4px;font-size:14px}
 .v253-daily-report-modal>.card input{box-sizing:border-box;width:100%;min-height:42px;font-size:16px}
 .v253-daily-report-modal>.card .blue{min-height:42px;margin:0;padding:8px 18px}
 .v253-daily-report-modal .v75s-history{width:100%;overflow-x:auto;margin:0}
 .v253-daily-report-modal .v75s-history table{width:100%;min-width:0!important;table-layout:fixed;border-collapse:collapse;font-size:15px}
 .v253-daily-report-modal .v75s-history th,.v253-daily-report-modal .v75s-history td{padding:11px 8px!important;line-height:1.3;vertical-align:middle;white-space:normal;overflow-wrap:normal}
 .v253-daily-report-modal .v75s-history th{font-size:13px}
 .v253-daily-report-modal .v75s-history th:nth-child(1){width:9%}
 .v253-daily-report-modal .v75s-history th:nth-child(2){width:27%}
 .v253-daily-report-modal .v75s-history th:nth-child(3){width:27%}
 .v253-daily-report-modal .v75s-history th:nth-child(4){width:37%}
 .v253-daily-report-modal .v75s-history td:nth-child(1){text-align:center}
 .v253-daily-report-modal .v75s-history td:nth-child(2){font-size:16px}
 .v253-daily-report-modal .v75s-history td:nth-child(3),.v253-daily-report-modal .v75s-history td:nth-child(4){font-variant-numeric:tabular-nums}
 @media(max-width:520px){
   #modal .modal-box:has(.v253-daily-report-modal){width:97vw!important;max-width:97vw!important;padding:10px!important}
   .v253-daily-report-modal>.section-title h2{font-size:20px}
   .v253-daily-report-modal>.card{grid-template-columns:minmax(0,1fr) auto;padding:8px!important;gap:7px}
   .v253-daily-report-modal>.card .blue{padding:8px 13px}
   .v253-daily-report-modal .v75s-history table{font-size:14px}
   .v253-daily-report-modal .v75s-history th,.v253-daily-report-modal .v75s-history td{padding:10px 5px!important}
   .v253-daily-report-modal .v75s-history th{font-size:12px}
   .v253-daily-report-modal .v75s-history th:nth-child(1){width:8%}
   .v253-daily-report-modal .v75s-history th:nth-child(2){width:24%}
   .v253-daily-report-modal .v75s-history th:nth-child(3){width:27%}
   .v253-daily-report-modal .v75s-history th:nth-child(4){width:41%}
 }
 `;
 document.head.appendChild(css);
})();


/* V300 SERVER-AUTHORITATIVE EMPLOYEE TIME CONTROLS
   START / PAUSE / FINISH / ID001 STOP remain pending until workshop-api confirms.
   Server receipt time is the canonical work timestamp; device time is audit-only. */
(()=>{
 'use strict';
 let pending=null;
 // Keep uncertain commands across reload, privacy cleanup and lost receipts.
 // Only the same employee can explicitly retry; no automatic background writes.
 const journalKey=()=> 'zukait_employee_time_pending_v1:'+String(me?.id||'');
 const readCommand=()=>{
   const raw=localStorage.getItem(journalKey());
   if(!raw)return null;
   const saved=JSON.parse(raw);
   if(saved.actor!==String(me?.id)||!saved.command?.action_id)throw Error('EMPLOYEE_TIME_JOURNAL_INVALID');
   return saved;
 };
 const retryPending=(type,job)=>{
   try{const saved=readCommand();if(!saved)return null;
     if(saved.command.event_type!==type||(job!==undefined&&String(saved.command.job)!==String(job))){
       // If PAUSE was saved on this phone before an interrupted response,
       // recover its ORIGINAL action ID before allowing any new START/RESUME.
       // Never send the requested START in this click: another device or a
       // manager correction may already have resumed a different Job Card.
       if(type==='START'&&saved.command.event_type==='PAUSE'){
         return Promise.resolve(run('PAUSE',saved.command,saved.label)).then(receipt=>{
           if(receipt?.ok!==true)return receipt;
           const row=liveRow(),working=ACTIVE.has(String(row?.status||''));
           const detail=working&&row?.job_no?' Server currently shows '+String(row.job_no)+' as '+String(row.status)+'.':'';
           return msg('Previous PAUSE for JC '+String(saved.command.job)+' is now confirmed. Refresh the Job Cards before another work action.'+detail,'Work Recovered');
         });
       }
       return Promise.resolve(msg('An earlier '+saved.command.event_type+' for '+saved.command.job+' is unconfirmed. Use Retry pending '+saved.command.event_type+' on the employee screen first.','Work Pending'));
     }
     return run(saved.command.event_type,saved.command,saved.label)}
   catch(e){return Promise.resolve(msg('Pending work could not be read safely. Keep this device data and contact support.','Work Pending'))}
 };
 const ACTIVE=new Set(['Working','Overtime','ID001']);
 const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const msg=(m,t='Work Status')=>typeof window.v74Msg==='function'?window.v74Msg(m,t):alert(m);
 const actionId=()=>{try{return crypto.randomUUID()}catch(_){return 'time-'+Date.now()+'-'+Math.random().toString(36).slice(2)}};
 const deviceId=()=>{
   const k='zukait_employee_time_device_v1';let v='';
   try{v=localStorage.getItem(k)||'';if(!v){v=actionId();localStorage.setItem(k,v)}}catch(_){v='device-unknown'}
   return v;
 };
 const liveRow=()=>{
   const rows=window.zukaitServerLive?.rows;
   return Array.isArray(rows)&&me?rows.find(r=>String(r?.employee_id||'')===String(me.id))||null:null;
 };
 const active=()=>{
   const r=liveRow();
   if(r&&ACTIVE.has(String(r.status||''))&&r.session_id)return{id:String(r.session_id),emp:String(r.employee_id),job:String(r.job_no||''),assignmentId:String(r.assignment_id||''),start:Number(r.session_start||0),end:null,server:true};
   try{return window.zukaitEmployeeDisplaySession?.(me?.id)||activeSession(me?.id)||null}catch(_){return null}
 };
 const openAssignment=no=>(state.assign||[]).filter(a=>a&&String(a.emp)===String(me?.id)&&String(a.job)===String(no)&&!a.cancelled&&!a.completed).sort((a,b)=>Number(b.assignedAt||0)-Number(a.assignedAt||0))[0]||null;
 const pendingUi=(label)=>{
   let e=document.getElementById('v300TimePending');
   if(!e){e=document.createElement('div');e.id='v300TimePending';e.style.cssText='position:fixed;left:10px;right:10px;top:72px;z-index:100000;padding:14px 16px;border-radius:16px;background:#fff7d6;border:2px solid #f0b429;color:#543600;font:900 15px Arial,sans-serif;box-shadow:0 10px 24px #0003;text-align:center';document.body.appendChild(e)}
   e.innerHTML='⏳ '+esc(label)+'<br><small style="font-weight:700">Waiting for workshop server confirmation…</small>';
   document.querySelectorAll('#employeeView button').forEach(b=>{if(!b.dataset.v300WasDisabled)b.dataset.v300WasDisabled=b.disabled?'1':'0';b.disabled=true});
 };
 const clearPendingUi=()=>{
   document.getElementById('v300TimePending')?.remove();
   document.querySelectorAll('#employeeView button[data-v300-was-disabled]').forEach(b=>{b.disabled=b.dataset.v300WasDisabled==='1';delete b.dataset.v300WasDisabled});
 };
 const fail=(e,label)=>{
   clearPendingUi();pending=null;
   const code=String(e?.code||e?.message||'');
   const text=code==='NETWORK'?'Server connection unavailable. '+label+' was NOT confirmed. Check internet and retry.'
     :code==='EMPLOYEE_TIME_CONFIRM_TIMEOUT'||code==='TIMEOUT'?'Server confirmation was not received within 30 seconds. The app will not assume the status changed. Refresh and retry.'
     :code==='employee_time_already_active'?'Server says another work session is already active. Refresh before starting another job.'
     :code==='employee_time_no_session'?'Server could not find an active session. Refresh the dashboard before retrying.'
     :code==='employee_time_assignment_not_open'?'Server says this assignment is not open for work.'
     :'Server did not confirm this action ('+code+'). Refresh and retry.';
   try{window.zukaitCloud?.pull?.(true).then(()=>window.zukaitCloud?.pullLiveStatus?.()).finally(()=>{try{render()}catch(_){}})}catch(_){}
   return msg(text+' The original command is saved. Retry the same work control to check it; do not clear app data.','Not Confirmed');
 };
 const run=async(type,payload,label)=>{
   if(pending)return msg('Another work action is waiting for server confirmation.','Please Wait');
   if(!window.zukaitCloud?.employeeTimeAction)return msg('This app version does not yet contain server-confirmed time controls. Please install the latest version.','Update Required');
   const actor=String(me?.id||''),key=journalKey();
   let command;
   try{
     const saved=readCommand();
     if(saved){command=saved.command;label=saved.label;}
     else{
       command={event_type:type,action_id:actionId(),device_id:deviceId(),client_time:Date.now(),...payload};
       localStorage.setItem(key,JSON.stringify({actor,command,label}));
       if(localStorage.getItem(key)!==JSON.stringify({actor,command,label}))throw Error('journal_write_failed');
     }
   }catch(e){return msg('Cannot safely save the pending work command. No work request was sent. Keep device data and contact support.','Work Pending')}
   pending={type:command.event_type,at:Date.now()};pendingUi(label);
   try{
     const r=await window.zukaitCloud.employeeTimeAction(command);
     if(String(me?.id)!==actor)throw Error('EMPLOYEE_TIME_ACTOR_CHANGED');
     if(r?.ok!==true||r.audit?.confirmed!==true||String(r.audit.id)!==String(command.action_id)||String(r.audit.emp)!==actor||String(r.audit.type)!==String(command.event_type))throw Error('EMPLOYEE_TIME_RECEIPT_MISMATCH');
     localStorage.removeItem(key);
     clearPendingUi();pending=null;
     try{if(typeof closeModal==='function')closeModal()}catch(_){}
     try{render()}catch(_){}
     return r;
   }catch(e){
     if(String(e?.code||e?.message)==='job_identity_stale'&&command.event_type==='START'){
       try{
         const original=localStorage.getItem(key);
         const evidence=await window.zukaitCloud.inspectObsoleteEmployeeStart?.(command);
         if(evidence?.kind==='completed_assignment'&&evidence.actor===actor&&evidence.assignmentId===String(command.assignment_id)&&evidence.actionId===String(command.action_id)&&String(me?.id)===actor&&me?.role==='Employee'&&original&&localStorage.getItem(key)===original&&readCommand()?.command.action_id===command.action_id){
           // Retain the original command separately; do not fabricate a receipt.
           const archiveKey='zukait_employee_time_resolved_v1:'+actor+':'+command.action_id;
           const archive=JSON.stringify({original:JSON.parse(original),evidence});
           localStorage.setItem(archiveKey,archive);
           if(localStorage.getItem(archiveKey)!==archive)throw Error('archive_write_failed');
           localStorage.removeItem(key);
           clearPendingUi();pending=null;
           try{await window.zukaitCloud.pull(true);await window.zukaitCloud.pullLiveStatus()}catch(_){}
           if(String(me?.id)===actor){try{render()}catch(_){}return msg('The previous assignment is already finished on the server. Original request retained for audit. Refresh and select your next work.','Work Recovered')}
           return;
         }
       }catch(_){}
     }
     return fail(e,label)
   }
 };

 // START and RESUME: no local session is created. The server creates it and
 // returns the authoritative timestamp/revision before the UI changes.
 window.start=function(no){
   if(!me||me.role!=='Employee')return;
   const retry=retryPending('START',no);if(retry)return retry;
   const current=active();
   if(current&&!(String(current.job)==='ID001'&&String(no)!=='ID001'))return msg('Server shows active work on '+String(current.job||'another job')+'. Pause, finish or stop it first.','One Job at a Time');
   const a=openAssignment(no);
   if(!a)return msg('No open assignment was found for '+String(no)+'. Refresh and try again.','Start Work');
   return run('START',{job:String(a.job),assignment_id:String(a.id),new_session_id:actionId()},'Starting '+String(a.job));
 };

 // PAUSE: old modal remains useful for the optional reason; only the confirm
 // button is replaced. The UI continues showing Running + "Pausing..." until
 // the server commits Paused.
 window.v74Pause=function(){
   if(!me||me.role!=='Employee')return;
   const retry=retryPending('PAUSE');if(retry)return retry;
   const s=active();
   if(!s){
     const r=liveRow();
     if(r&&String(r.status)==='Paused')return msg('This work is already confirmed as Paused by the server.','Already Paused');
     return msg('Server does not show an active work session. Refresh and try again.','Pause Work');
   }
   if(String(s.job)==='ID001')return msg('ID001 uses START / STOP only.','Ideal Time');
   const reason=String(document.getElementById('v74pr')?.value||'').trim();
   return run('PAUSE',{job:String(s.job),assignment_id:String(s.assignmentId||''),session_id:String(s.id||''),reason},'Pausing '+String(s.job));
 };

 // FINISH / ID001 STOP: likewise, assignment/job completion is committed on
 // the server first. No local completion is trusted ahead of confirmation.
 window.v74Finish=function(){
   if(!me||me.role!=='Employee')return;
   const retry=retryPending(active()?.job==='ID001'?'STOP_ID001':'FINISH');if(retry)return retry;
   const s=active();
   if(!s)return msg('Server does not show an active work session. Refresh and try again.','Finish Work');
   const type=String(s.job)==='ID001'?'STOP_ID001':'FINISH';
   return run(type,{job:String(s.job),assignment_id:String(s.assignmentId||''),session_id:String(s.id||'')},type==='STOP_ID001'?'Stopping ID001':'Finishing '+String(s.job));
 };

 // ID001 must use the same server-confirmed path as every other time action.
 // The older finish modal closes local state directly and can strand server work.
 const priorFinish=window.finish;
 let idleStop=null;
 window.finish=function(){
   if(!me||me.role!=='Employee')return typeof priorFinish==='function'?priorFinish.apply(this,arguments):undefined;
   try{if(readCommand()?.command.event_type==='STOP_ID001')return retryPending('STOP_ID001')}catch(_){return retryPending('STOP_ID001')}
   const s=active();
   if(!s||String(s.job)!=='ID001')return typeof priorFinish==='function'?priorFinish.apply(this,arguments):undefined;
   if(pending)return msg('Another work action is waiting for server confirmation.','Please Wait');
   idleStop={actor:String(me.id),session:{...s}};
   openModal('<div class="v74-d"><h2>■ Stop Ideal Time</h2><div class="notice">Stop ID001 Ideal Time Card now?</div><div class="v74-actions"><button class="secondary" onclick="closeModal()">CANCEL</button><button class="danger" onclick="zukaitConfirmID001Stop()">■ STOP</button></div></div>');
 };
 window.zukaitConfirmID001Stop=function(){
   if(!me||me.role!=='Employee'||!idleStop||idleStop.actor!==String(me.id))return;
   const s=idleStop.session;
   const current=active();
   if(!current||String(current.id)!==String(s.id)||String(current.job)!=='ID001')return msg('Running work changed on another device. Reopen the work controls before stopping.','Work Changed');
   return run('STOP_ID001',{job:'ID001',assignment_id:String(s.assignmentId||''),session_id:String(s.id||'')},'Stopping ID001');
 };

 window.zukaitEmployeeTimeAuthority={
   get pending(){return pending?{...pending}:null},
   get serverRow(){return liveRow()},
   // The journal belongs to the signed-in employee, and stays intact until an
   // idempotent server receipt confirms the original action ID.
   get savedPending(){
     try{
       const saved=readCommand();
       return saved?{type:String(saved.command.event_type||''),job:String(saved.command.job||''),clientTime:Number(saved.command.client_time||0)}:null;
     }catch(_){return {invalid:true}}
   },
   recoverPending:()=>{
     try{
       const saved=readCommand();
       if(!saved)return msg('There is no pending work action to recover.','Work Status');
       return run(saved.command.event_type,saved.command,saved.label);
     }catch(_){return msg('Pending work could not be read safely. Do not clear app data; contact the manager.','Work Pending')}
   },
   refresh:async()=>{await window.zukaitCloud?.pull?.(true);await window.zukaitCloud?.pullLiveStatus?.();try{render()}catch(_){}}
 };
})();

/* EMPLOYEE OCEAN TIMER — shared presentation; existing server time controls remain authoritative. */
(function(){
 'use strict';
 if(typeof window.addEventListener!=='function'||typeof document.addEventListener!=='function')return;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const minutes=v=>{const n=Math.max(0,Math.floor(Number(v)||0)),h=Math.floor(n/60),m=n%60;return h?h+' '+(h===1?'hr':'hrs')+(m?' '+m+' min':''):n+' min'};
 const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true});
 function current(){
   if(!me||me.role!=='Employee')return null;
   const s=window.zukaitEmployeeDisplaySession?.(me.id)||null;
   if(!s||String(s.job)==='ID001')return null;
   const mine=(state.assign||[]).filter(a=>a&&String(a.emp)===String(me.id)&&!a.cancelled&&!a.completed);
   // Preserve the existing assigned ID001 waiting-card priority.
   if(!s&&mine.some(a=>String(a.job)==='ID001'))return null;
   // An active session may only display its own assignment, never another employee's job.
   const a=s?mine.find(a=>String(a.id)===String(s.assignmentId))||(!s.assignmentId?mine.find(a=>String(a.job)===String(s.job)):null):mine.filter(a=>a.job!=='ID001').sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0))[0];
   if(!a)return null;
   let status='Not started';if(s)status='Working';else{try{if(String(empStatus(a)).toLowerCase()==='paused')status='Paused'}catch(_){}}
   const used=Math.max(0,Number(totalForAssignment(a))||0),allotted=Math.max(0,Number(a.suggested)||0),extra=allotted>0?Math.max(0,used-allotted):0;
   return {a,s,status,used,allotted,extra,left:Math.max(0,allotted-used),j:job(a.job)||{},key:[me.id,a.id,s?.id||'',status].join('|')};
 }
 const car='<svg viewBox="0 0 240 125" role="img" aria-label="3D car illustration"><defs><linearGradient id="oceanPaint" x2=".2" y2="1"><stop stop-color="#edfaff"/><stop offset=".38" stop-color="#84c8e8"/><stop offset=".56" stop-color="#3d8cb9"/><stop offset=".8" stop-color="#156184"/><stop offset="1" stop-color="#b2deeb"/></linearGradient><linearGradient id="oceanGlass" x2=".5" y2="1"><stop stop-color="#afdfed"/><stop offset=".4" stop-color="#2e607d"/><stop offset="1" stop-color="#0b263f"/></linearGradient><radialGradient id="oceanWheel"><stop stop-color="#e1f4fa"/><stop offset=".3" stop-color="#618297"/><stop offset=".4" stop-color="#d8e8ef"/><stop offset=".63" stop-color="#607987"/><stop offset=".68" stop-color="#172333"/><stop offset="1" stop-color="#080f1a"/></radialGradient></defs><ellipse cx="126" cy="108" rx="102" ry="10" fill="#16617d" opacity=".15"/><g class="ocean-car-motion"><path d="M18 70L38 57 66 49 91 26Q100 18 127 20L160 25 185 48 216 56Q229 59 232 73L229 92 192 101 49 101 18 89Z" fill="url(#oceanPaint)" stroke="#3a7495" stroke-width="1.5"/><path d="M72 50L96 28 125 27 124 51Z M131 28L157 32 176 51 132 51Z" fill="url(#oceanGlass)" stroke="#d5edf8" stroke-width="2"/><path d="M40 59L182 55 215 63 192 70 25 75Z" fill="#c1e5f5" opacity=".65"/><path d="M181 55L215 63 229 72 195 80 177 69Z" fill="#81b6d0"/><path d="M194 82L229 75 227 89 194 96Z" fill="#10344c"/><path d="M197 85L225 80M197 90L225 85" stroke="#7bafc7" stroke-width="2"/><path d="M172 70L194 74 200 67 180 63Z M221 65L231 69 231 73 225 73Z" fill="#edfdff"/><path d="M22 69L36 66 34 73 19 77Z" fill="#f07763"/><path d="M123 56L123 88 87 91M68 58L62 84M165 57L175 83" fill="none" stroke="#2c6888" opacity=".7"/><path d="M130 62L141 62M76 63L85 63" stroke="#e4f7ff" stroke-width="3" stroke-linecap="round"/><ellipse cx="61" cy="92" rx="18" ry="23" fill="#122538"/><ellipse cx="63" cy="92" rx="14" ry="21" fill="url(#oceanWheel)"/><ellipse cx="178" cy="94" rx="18" ry="23" fill="#122538"/><ellipse cx="180" cy="94" rx="14" ry="21" fill="url(#oceanWheel)"/><path d="M45 81Q60 64 78 83M161 83Q178 65 196 84" fill="none" stroke="#b8e7f9" stroke-width="3"/><path d="M22 82L40 85M86 95L156 96" stroke="#d2eef9" stroke-width="2"/></g></svg>';
 function details(){
   const d=current();if(!d)return;
   const sessions=(state.sessions||[]).filter(s=>s&&String(s.emp)===String(me.id)&&String(s.assignmentId)===String(d.a.id));
   const history=sessions.map(s=>'<tr><td>'+esc(clock(s.start))+'</td><td>'+esc(s.end?clock(s.end):'Working')+'</td></tr>').join('');
   openModal('<div class="section-title"><h2>Vehicle details</h2><button class="secondary" onclick="closeModal()">Close</button></div><div class="ocean-vehicle-window">'+car+'<h2>'+esc(formatVehicleName(d.j.vehicle)||'Vehicle')+'</h2><p>Registration '+esc(d.j.reg||'—')+'</p><p>JC '+esc(d.a.job)+' · '+esc(me.name)+'</p><p>Allotted time: <b>'+minutes(d.allotted)+'</b></p><p>Total worked on this job: <b>'+minutes(d.used)+'</b></p>'+(history?'<h3>Your work sessions</h3><table><tr><th>Started</th><th>Ended</th></tr>'+history+'</table>':'')+'</div>');
 }
 // A PAUSE can remain unconfirmed after the server has already closed the
 // session. In that state the normal Pause control is no longer visible.
 // Always expose explicit recovery without creating a new work event.
 function showPendingRecovery(root){
   const authority=window.zukaitEmployeeTimeAuthority,info=authority?.savedPending;
   let el=root.querySelector('#v300RecoveryBanner');
   if(!info){el?.remove();return}
   if(!el){
     el=document.createElement('section');el.id='v300RecoveryBanner';
     el.setAttribute('role','status');
     el.style.cssText='margin:12px auto;padding:15px;max-width:660px;box-sizing:border-box;border:2px solid #e0a800;border-radius:15px;background:#fff8dc;color:#5d4100;font:700 15px/1.45 Arial,sans-serif;box-shadow:0 3px 12px #7d55001a';
     root.prepend(el);
   }
   const signature=[info.invalid?'invalid':info.type,info.job,info.clientTime,!!authority.pending].join('|');
   if(el.dataset.signature===signature)return;
   el.dataset.signature=signature;
   if(info.invalid){
     el.innerHTML='<strong>Pending work needs assistance</strong><p>Saved work cannot be read. Keep app data on this phone and contact the manager.</p>';
     return;
   }
   const label='Retry pending '+String(info.type||'work action')+' for JC '+String(info.job||'');
   el.innerHTML='<strong>Work confirmation pending</strong><p>'+esc(String(info.type||'Work'))+' for JC '+esc(String(info.job||''))+' has not been confirmed. Retry the original request to recover it safely. Do not clear app data.</p><button type="button" class="v300-retry-work" style="background:#1459b8!important;color:white!important;font-weight:850;padding:12px 17px;border-radius:10px;width:100%;max-width:340px;min-height:50px"></button>';
   const button=el.querySelector('button');
   button.textContent=label;
   button.disabled=!!authority.pending;
   button.onclick=()=>authority.recoverPending();
 }
 function refresh(){
   const root=document.getElementById('employeeView');if(!root||!me||me.role!=='Employee')return;
   showPendingRecovery(root);
   const session=window.zukaitEmployeeDisplaySession?.(me.id)||null;
   root.classList.toggle('ocean-no-running',!session);
   const d=current();if(!d){
     if(session){root.classList.remove('ocean-employee');root.querySelector('.ocean-idle-banner')?.remove();return}
     const shell=root.querySelector('.v75s-shell');if(!shell)return;
     root.classList.add('ocean-employee');shell.classList.add('ocean-shell');
     const key='idle|'+me.id;
     if(shell.dataset.oceanKey!==key){
       shell.dataset.oceanKey=key;shell.dataset.working='false';
       shell.innerHTML='<div class="ocean-header"><div><b>'+esc(me.name)+'</b><p>'+esc(me.department||'Employee')+'</p></div><div class="ocean-header-right"><time id="oceanClock"></time><p id="oceanWorkStatus">No running work</p></div><button type="button" class="ocean-account" aria-label="Open account menu">☰</button></div><div class="ocean-idle-banner"><strong>NO RUNNING WORK</strong><p>Select a job card below and tap Start Work or Resume Work.</p></div>';
       shell.querySelector('.ocean-account').onclick=()=>window.v84EmployeeAccount();
     }
     const time=document.getElementById('oceanClock');if(time)time.textContent=clock(Date.now());
     return;
   }
   root.querySelector('.ocean-idle-banner')?.remove();
   const shell=root.querySelector('.v75s-shell');if(!shell)return;
   root.classList.add('ocean-employee');
   if(shell.dataset.oceanKey!==d.key){
     shell.dataset.oceanKey=d.key;shell.classList.add('ocean-shell');
     shell.innerHTML='<div class="ocean-header"><div><b>'+esc(me.name)+'</b><p>'+esc(me.department||'Employee')+'</p></div><div class="ocean-header-right"><time id="oceanClock"></time><p id="oceanWorkStatus"></p></div><button type="button" class="ocean-account" aria-label="Open account menu">☰</button></div><div class="ocean-job ocean-panel"><div><small>JC '+esc(d.a.job)+'</small><h2>'+esc(formatVehicleName(d.j.vehicle)||'Vehicle')+'</h2><p>Registration '+esc(d.j.reg||'—')+'</p></div><button type="button" class="ocean-car" aria-label="Open vehicle details window">'+car+'<span>Open vehicle ↗</span></button></div><div class="ocean-time ocean-panel"><h2 id="oceanTimeLabel"></h2><strong id="oceanRemaining"></strong><p id="oceanTimeStatus"></p></div><div class="ocean-stats ocean-panel"><div class="ocean-columns"><div><span>Allotted time</span><b id="oceanAllotted"></b></div><div><span>Used time</span><b id="oceanUsed"></b></div><div><span>Exceeded time</span><b id="oceanExceeded"></b></div></div><p class="ocean-worked-note">Total worked on this job · includes earlier sessions, normal duty time</p><progress id="oceanProgress" max="100" aria-label="Allotted time used"></progress><p id="oceanPercent"></p></div><div class="ocean-session ocean-panel"><span>◷</span><div><p id="oceanSessionLabel"></p><b id="oceanSessionTime"></b></div></div><button type="button" class="ocean-request">♧ Inform / Request <span>›</span></button><div class="ocean-actions"><button type="button" class="ocean-pause">Ⅱ Pause Work</button><button type="button" class="ocean-finish">✓ Finish Work</button></div>';
     shell.querySelector('.ocean-account').onclick=()=>window.v84EmployeeAccount();
     shell.querySelector('.ocean-car').onclick=details;
     shell.querySelector('.ocean-request').onclick=()=>{const x=current();if(x)window.openEmployeeRequestMenu(x.a.job)};
     shell.querySelector('.ocean-pause').onclick=()=>{const x=current();if(!x)return;x.s?window.pause():window.start(x.a.job)};
     shell.querySelector('.ocean-finish').onclick=()=>{if(current()?.s)window.finish()};
   }
   const put=(id,v)=>{const el=document.getElementById(id);if(el&&el.textContent!==v)el.textContent=v};
   const tone=d.extra>0?'over':d.allotted>0&&d.left/d.allotted<=.2?'near':'safe';
   shell.dataset.tone=tone;shell.dataset.working=d.s?'true':'false';
   put('oceanClock',clock(Date.now()));put('oceanWorkStatus',(d.s?'● ':d.status==='Paused'?'Ⅱ ':'○ ')+d.status);
   put('oceanTimeLabel',!d.s?'WORK STATUS':d.allotted<=0?'NO ALLOTTED TIME':d.extra>0?'OVER ALLOTTED BY':'REMAINING TIME');
   put('oceanRemaining',!d.s?'NO RUNNING WORK':d.allotted>0?minutes(d.extra>0?d.extra:d.left):'—');
   put('oceanTimeStatus',!d.s?(d.status==='Paused'?'Work paused. Tap Resume Work to continue.':'Tap Start Work to begin.')+(d.allotted>0?' '+(d.extra>0?'Over allotted by: '+minutes(d.extra):'Remaining time: '+minutes(d.left))+'.':''):d.allotted<=0?'Allotted time has not been set':d.extra>0?'Allotted time exceeded':tone==='near'?'Nearing allotted time':'✓ Within allotted time');
   put('oceanAllotted',minutes(d.allotted));put('oceanUsed',minutes(d.used));put('oceanExceeded',d.extra>0?minutes(d.extra):'0 hrs');
   const pct=d.allotted>0?d.used/d.allotted*100:0,progress=document.getElementById('oceanProgress');if(progress)progress.value=Math.min(100,pct);
   put('oceanPercent',d.allotted>0?Math.round(pct)+'% used':'No allotted time');
   const last=(state.sessions||[]).filter(s=>s&&String(s.emp)===String(me.id)&&String(s.assignmentId)===String(d.a.id)).sort((a,b)=>b.start-a.start)[0];
   put('oceanSessionLabel',d.s?'Current session started':last?'Last session started':'Session');
   put('oceanSessionTime',d.s?clock(d.s.start):last?clock(last.start):'Not started');
   const pending=!!window.zukaitEmployeeTimeAuthority?.pending;
   shell.querySelector('.ocean-pause').textContent=d.s?'Ⅱ Pause Work':d.status==='Paused'?'▶ Resume Work':'▶ Start Work';
   shell.querySelector('.ocean-pause').disabled=pending;shell.querySelector('.ocean-finish').disabled=pending||!d.s;
 }
 const priorRender=window.renderEmployee;
 window.renderEmployee=function(){const result=priorRender?.apply(this,arguments);refresh();return result};
 // Reuse the existing employee refresh scheduler; never create another timer or write work state.
 const priorRefresh=window.refreshActiveRunningTime;
 window.refreshActiveRunningTime=function(){const result=priorRefresh?.apply(this,arguments);refresh();return result};
 window.addEventListener('zukait-live-status',refresh);window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 window.zukaitEmployeeOceanTimer={refresh,current};
 const style=document.createElement('style');style.id='employeeOceanTimerStyle';style.textContent=`
 #employeeView.ocean-employee{padding-bottom:115px!important;color:#0b2e50;background:linear-gradient(145deg,#e8faff,#c8edf7);border-radius:22px}
 #employeeView.ocean-employee.ocean-no-running{padding-bottom:16px!important}
 #employeeView.ocean-employee>.v75s-identity{display:none!important}
 #employeeView .ocean-shell{max-width:660px;margin:10px auto 18px!important;padding:18px!important;background:transparent!important;border:0!important;box-shadow:none!important}
 .ocean-header{display:flex;align-items:center;gap:12px;margin:0 0 20px}.ocean-header b{font-size:24px}.ocean-header p{margin:4px 0;font-size:13px;color:#456680}.ocean-header-right{margin-left:auto;text-align:right}.ocean-header time{font-size:17px;font-weight:800}.ocean-header-right p{color:#087b4a;font-weight:700}.ocean-account{background:#ffffffb3!important;color:#123c5b!important;min-width:38px;padding:5px!important;border:1px solid white!important;box-shadow:none!important}
 .ocean-panel{border:1px solid #ffffffeb;border-radius:22px;background:linear-gradient(135deg,#ffffffc4,#dcf5fb9c);box-shadow:inset 0 1px white,0 7px 13px #267e981c;margin-bottom:15px;padding:18px}
 .ocean-job{display:flex;align-items:center;gap:12px}.ocean-job>div{flex:1;min-width:0}.ocean-job small{color:#456680}.ocean-job h2{font-size:23px;line-height:1.15;margin:9px 0;overflow-wrap:anywhere}.ocean-job p{font-size:13px;color:#456680;margin:5px 0}
 #employeeView .ocean-car{width:125px;flex:0 0 125px;min-height:113px;padding:8px 4px!important;border:1px solid #efffff!important;border-radius:18px!important;background:linear-gradient(145deg,#e1fbff,#8fd6e9)!important;color:#083b57!important;box-shadow:inset 0 1px 3px white,0 6px 12px #057f9a35!important}.ocean-car svg{width:100%;height:77px;display:block;filter:drop-shadow(0 4px 3px #0c587c30)}.ocean-car span{font-size:11px}.ocean-shell[data-working=true] .ocean-car-motion{animation:oceanDrive 1.8s ease-in-out infinite;transform-origin:center}@keyframes oceanDrive{50%{transform:translate(2px,-1px)}}
 .ocean-time{text-align:center;padding:27px 12px;background:radial-gradient(ellipse at bottom right,#66e0e375,transparent 65%),linear-gradient(135deg,#c4f9fc,#e6fbff);border:2px solid #eaffff;box-shadow:inset 0 0 10px #fff9,0 8px 17px #1babbe26}.ocean-time h2{font-size:13px;letter-spacing:1.7px;margin:0 0 12px;color:#345e79}.ocean-time strong{font-size:clamp(36px,13vw,68px);line-height:1.12;letter-spacing:-2px;display:block}.ocean-time p{font-size:15px;font-weight:750;color:#087846;margin:14px 0 0}.ocean-columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.ocean-columns>div{padding-left:10px;border-left:1px solid #aed4e0}.ocean-columns>div:first-child{padding:0;border:0}.ocean-columns span{display:block;font-size:12px;color:#345570}.ocean-columns b{display:block;margin-top:8px;font-size:21px;line-height:1.2}.ocean-worked-note{font-size:11px;color:#456680;line-height:1.4;margin:15px 0}.ocean-stats progress{display:block;appearance:none;width:100%;height:15px;overflow:hidden;border:0;border-radius:20px;background:#b9d9e4}.ocean-stats progress::-webkit-progress-bar{background:#b9d9e4;box-shadow:inset 0 2px 4px #32627d20}.ocean-stats progress::-webkit-progress-value{background:linear-gradient(#20dcce,#009cac);border-radius:20px;box-shadow:inset 0 1px 2px #fff9}.ocean-stats progress::-moz-progress-bar{background:#00a5ad;border-radius:20px}#oceanPercent{text-align:right;font-size:12px;margin:8px 0 0;font-weight:700}
 .ocean-session{display:flex;gap:14px;align-items:center}.ocean-session>span{font-size:32px;color:#226886}.ocean-session p{margin:0 0 5px;font-size:12px;color:#456680}.ocean-session b{font-size:19px}#employeeView .ocean-request{width:100%;background:transparent!important;color:#153f61!important;box-shadow:none!important;text-align:left;padding:12px 7px!important;margin:0 0 10px!important;font-size:14px!important}.ocean-request span{float:right}
 #employeeView .ocean-actions{position:fixed;bottom:0;left:50%;transform:translateX(-50%);z-index:86;display:flex;gap:12px;width:min(100%,660px);padding:15px 18px max(18px,env(safe-area-inset-bottom));background:#def5faed;border:1px solid white;border-radius:22px 22px 0 0;box-shadow:0 -4px 15px #24677c18;backdrop-filter:blur(15px)}#employeeView .ocean-actions button{flex:1;min-width:0;min-height:58px;padding:13px 6px!important;font-size:16px!important;font-weight:800;border-radius:17px!important;border:1px solid #ffffffb0!important;box-shadow:inset 0 2px 2px #ffffffb0,0 5px 9px #14557130!important}#employeeView .ocean-pause{background:linear-gradient(145deg,#ffda53,#ffa40b)!important;color:#12304d!important}#employeeView .ocean-finish{background:linear-gradient(145deg,#00adb4,#00617a)!important;color:white!important}.ocean-actions button:disabled{opacity:.48;cursor:default}.ocean-shell[data-tone=near] .ocean-time p{color:#985700}.ocean-shell[data-tone=over] .ocean-time{background:linear-gradient(135deg,#ffe5e6,#fff3f3)}.ocean-shell[data-tone=over] .ocean-time p{color:#b42138}.ocean-shell[data-tone=near] progress::-webkit-progress-value{background:#ffb32e}.ocean-shell[data-tone=over] progress::-webkit-progress-value{background:#e73750}.ocean-vehicle-window>svg{width:100%;max-width:340px;display:block;margin:auto}.ocean-vehicle-window p{overflow-wrap:anywhere}
 #employeeView .ocean-shell[data-working=false] .ocean-time,#employeeView .ocean-idle-banner{background:linear-gradient(135deg,#cc263e,#9d1630)!important;border:2px solid #f7a4af!important;color:#fff!important;box-shadow:inset 0 1px #ffffff55,0 8px 18px #a51a3030!important}
 #employeeView .ocean-shell[data-working=false] .ocean-time h2,#employeeView .ocean-shell[data-working=false] .ocean-time p{color:#fff!important}
 #employeeView .ocean-shell[data-working=false] #oceanRemaining{font-size:clamp(32px,9vw,48px)!important;letter-spacing:.3px;line-height:1.12;max-width:400px;margin:auto;font-weight:900}
 #employeeView .ocean-shell[data-working=false] #oceanWorkStatus{color:#b21e36!important}
 #employeeView .ocean-idle-banner{text-align:center;padding:28px 18px;margin:10px;border-radius:22px}
 #employeeView .ocean-idle-banner strong{display:block;font-size:clamp(30px,8vw,44px);line-height:1.15;font-weight:900;letter-spacing:.3px}
 #employeeView .ocean-idle-banner p{color:white;font-size:15px;line-height:1.45;margin:14px 0 0}
 #employeeView.ocean-no-running:not(.ocean-employee) .v75s-live{display:none!important}
 @media(max-width:370px){#employeeView .ocean-shell{padding:11px!important}.ocean-job{gap:7px;padding:13px}.ocean-job h2{font-size:19px}#employeeView .ocean-car{width:101px;flex-basis:101px}.ocean-columns span{font-size:10px}.ocean-columns b{font-size:18px}#employeeView .ocean-actions button{font-size:14px!important}}
 @media(prefers-reduced-motion:reduce){.ocean-shell .ocean-car-motion{animation:none!important}}
 `;document.head.appendChild(style);refresh();
})();



/* V400 Workshop Control Center readability: CSS-only styling, no handlers or data changes. */
(function(){if(document.getElementById('zukaitControlCenterReadableV400'))return;const s=document.createElement('style');s.id='zukaitControlCenterReadableV400';s.textContent="\n/* Modern Workshop Control Center: two-column mobile readability, decorative copy hidden only. */\n#managerView .v67-section:has(>.v67-control-grid){padding:14px!important;border-radius:17px!important}\n#managerView .v67-section:has(>.v67-control-grid)>.v67-section-title{margin-bottom:12px!important}\n#managerView .v67-section:has(>.v67-control-grid)>.v67-section-title h3{margin:0!important;font-size:19px!important;line-height:1.3!important;color:#19385b!important}\n#managerView .v67-section:has(>.v67-control-grid)>.v67-section-title p{display:none!important}\n#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important;align-items:stretch!important}\n#managerView .v67-control-grid>.v67-control,#managerView .v66-control-grid>.v67-control,#managerView .v65-control-grid>.v67-control{box-sizing:border-box!important;display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;grid-template-rows:auto auto!important;align-content:center!important;gap:6px!important;width:100%!important;min-width:0!important;min-height:108px!important;height:auto!important;max-height:148px!important;padding:12px!important;overflow:hidden!important;border:1px solid!important;border-radius:15px!important;box-shadow:0 3px 10px rgba(25,59,98,.09)!important}\n#managerView .v67-control-grid>.v67-control>span,#managerView .v66-control-grid>.v67-control>span,#managerView .v65-control-grid>.v67-control>span{display:block!important;grid-column:1!important;min-width:0!important;font-size:clamp(12px,3.5vw,15px)!important;line-height:1.32!important;letter-spacing:0!important;font-weight:850!important;white-space:normal!important;overflow-wrap:normal!important;word-break:normal!important;hyphens:none!important;color:inherit!important}\n#managerView .v67-control-grid>.v67-control>b,#managerView .v66-control-grid>.v67-control>b,#managerView .v65-control-grid>.v67-control>b{grid-column:1!important;font-size:clamp(26px,7vw,32px)!important;line-height:1.05!important;font-weight:900!important;margin:2px 0 0!important;color:inherit!important}\n#managerView .v67-control-grid>.v67-control>small,#managerView .v66-control-grid>.v67-control>small,#managerView .v65-control-grid>.v67-control>small{display:none!important}\n#managerView .v67-control-grid>.v67-control>em,#managerView .v66-control-grid>.v67-control>em,#managerView .v65-control-grid>.v67-control>em{grid-column:2!important;grid-row:1/3!important;align-self:center!important;justify-self:end!important;position:static!important;opacity:.65!important;font-size:23px!important}\n#managerView .v67-control-grid>.v67-control:focus-visible{outline:3px solid #1659a4!important;outline-offset:2px!important}\n#managerView .v67-control-grid [data-v154-spare]>span,#managerView .v66-control-grid [data-v154-spare]>span,#managerView .v65-control-grid [data-v154-spare]>span{display:block!important;width:100%!important;min-width:0!important;white-space:normal!important;overflow-wrap:normal!important;word-break:normal!important;hyphens:none!important;font-size:14px!important;line-height:1.35!important;text-align:left!important}\n#managerView .v67-control-grid [data-v154-spare] .v154-spare-logo,#managerView .v66-control-grid [data-v154-spare] .v154-spare-logo,#managerView .v65-control-grid [data-v154-spare] .v154-spare-logo{display:inline-flex!important;vertical-align:middle!important;flex:0 0 auto!important;width:30px!important;height:30px!important;min-width:30px!important;margin:0 5px 0 0!important;border-radius:9px!important;font-size:16px!important}\n#managerView .v67-control-grid .v247-ideal-control,#managerView .v66-control-grid .v247-ideal-control,#managerView .v65-control-grid .v247-ideal-control{display:flex!important;flex-direction:column!important;justify-content:center!important;gap:8px!important}\n#managerView .v247-ideal-control .section-title{display:flex!important;flex-wrap:wrap!important;gap:7px!important;align-items:center!important;margin:0!important;padding:0!important}\n#managerView .v247-ideal-control .section-title h3{font-size:15px!important;line-height:1.35!important;font-weight:850!important;color:#4e4382!important;word-break:normal!important;overflow-wrap:normal!important}\n#managerView .v247-ideal-control .small,#managerView .v247-ideal-control .muted{display:none!important}\n#managerView .v247-ideal-control .section-title .pill{padding:3px 7px!important;min-width:auto!important;white-space:nowrap!important;font-size:9px!important}\n#managerView .v67-control-grid .v201-arrived-manager,#managerView .v66-control-grid .v201-arrived-manager,#managerView .v65-control-grid .v201-arrived-manager{align-content:center!important}\n#managerView .v67-control-grid .v67-consumables>span,#managerView .v66-control-grid .v66-consumables>span,#managerView .v65-control-grid .v65-consumables>span{display:flex!important;align-items:center;gap:7px}\n#managerView .v67-control-grid .v67-consumables>span:before,#managerView .v66-control-grid .v66-consumables>span:before,#managerView .v65-control-grid .v65-consumables>span:before{width:28px!important;height:28px!important;font-size:17px!important}\n@media(min-width:1024px){#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{grid-template-columns:repeat(4,minmax(0,1fr))!important}}\n@media(max-width:350px){#managerView .v67-control-grid,#managerView .v66-control-grid,#managerView .v65-control-grid{gap:8px!important}#managerView .v67-control-grid>.v67-control,#managerView .v66-control-grid>.v67-control,#managerView .v65-control-grid>.v67-control{padding:10px!important;min-height:104px!important}#managerView .v67-control-grid [data-v154-spare]>span{font-size:12px!important}}\n@media(prefers-reduced-motion:reduce){#managerView .v67-control-grid>.v67-control{transition:none!important}}\n";document.head.appendChild(s)})();
