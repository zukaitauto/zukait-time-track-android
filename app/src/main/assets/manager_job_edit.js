(function(){'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fields=[['make','Make'],['model','Model'],['year','Year'],['reg','Registration Number'],['vin','VIN / Chassis Number'],['color','Vehicle Color'],['colorCode','Paint Color Code'],['jobIntakeOdometer','Intake Odometer','odometer'],['jobIntakeOdometerUnit','Odometer Unit','unit'],['customer','Customer Name'],['mobile','Phone'],['email','Email','email'],['customerAddress','Customer Address','textarea'],['insuranceCompany','Insurance Company'],['claimNo','Claim Number'],['creditAccount','Credit Account / Reference'],['createdAt','Job Created Date','date'],['promiseDate','Promise Date','date'],['invoiceDate','Invoice Date','date'],['deliveredAt','Delivered Date','date'],['workDescription','Work Description','textarea'],['notes','Job Notes','textarea'],['amount','Cash Amount (OMR) — optional','number']];
let draft=null,saving=false,confirmedView=null;
const locationBox=j=>j.receptionLocation==='VWC'?'<span title="Vehicle With Customer" style="display:inline-block;padding:2px 6px;border:1px solid #e9b949;border-radius:4px;background:#fff0c9;color:#765000;font-size:10px;font-weight:800;line-height:1.4;vertical-align:middle">VWC</span>':'';
const manager=()=>typeof me!=='undefined'&&me?.role==='Manager';
const find=no=>(state.jobs||[]).find(j=>j&&j.no===no);
const day=v=>{if(!v)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return String(v);const d=new Date(v);return Number.isFinite(d.getTime())?new Date(d.getTime()+14400000).toISOString().slice(0,10):''};
const clone=v=>JSON.parse(JSON.stringify(v));
const read=k=>String(document.getElementById('mje-'+k)?.value??'').trim();
const insuranceCompanies=['Almadina Insurance','Liva Insurance','Oman Qatar Insurance','Oman United Insurance','New India Insurance','SAICO','Muscat Insurance','Orient Insurance'];
function vehicleParts(j,identity={}){let make=String(identity.make||j.make||j.brand||'').trim(),model=String(identity.model||j.model||'').trim(),vehicle=String(identity.vehicle||j.vehicle||'').trim();if((!make||!model)&&typeof window.zukaitNormalizeVehicle==='function'){const n=window.zukaitNormalizeVehicle(make,model,vehicle)||{};make=make||n.make||'';model=model||n.model||'';vehicle=n.vehicle||vehicle}return{make,model,vehicle:(make+' '+model).trim()||vehicle}}
function values(j){const identity=window.zukaitJobCardMaster?.identity?.(j.no)||{},vehicle=vehicleParts(j,identity);return {...j,...identity,...vehicle,customer:identity.customer??j.customer??j.customerName??'',mobile:identity.mobile??j.mobile??j.customerMobile??j.customerContact??j.contact??j.phone??'',year:identity.year??j.year??j.modelYear??j.vehicleYear??'',reg:identity.reg??j.reg??j.registration??'',insuranceCompany:identity.insuranceCompany??j.insuranceCompany??j.insurance??'',make:vehicle.make,model:vehicle.model,finalInvoiceAmount:j.finalInvoiceAmount??j.invoiceAmount??'',amount:j.amount??'',createdAt:day(j.createdAt),deliveredAt:day(j.deliveredAt),invoiceDate:day(j.invoiceDate),promiseDate:day(j.promiseDate),email:j.email||'',customerAddress:j.customerAddress??j.address??'',jobIntakeOdometer:Object.prototype.hasOwnProperty.call(j,'jobIntakeOdometer')?(j.jobIntakeOdometer??''):(j.intakeOdometer??j.odometer??''),jobIntakeOdometerUnit:String(j.jobIntakeOdometerUnit||j.jobIntakeUnit||j.intakeOdometerUnit||j.odometerUnit||'KM').toUpperCase(),workDescription:j.workDescription??j.work_description??j.workDetails??j.requestedWork??j.description??'',notes:j.notes??j.jobNotes??j.remarks??''}}
const insuranceSelect=(value,id='mje-insuranceCompany')=>{const current=String(value||'').trim(),all=insuranceCompanies.includes(current)||!current?insuranceCompanies:[current,...insuranceCompanies];return '<label>Insurance Company<select id="'+id+'"><option value="">Select Insurance Company</option>'+all.map(x=>'<option'+(x===current?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>'};
window.editJobManager=function(no,defaults={}){
 if(!manager())return;const j=find(no);if(!j)return;
 const v=values(j);if(!v.workDescription&&defaults.workDescription)v.workDescription=defaults.workDescription;const assign=(state.assign||[]).filter(a=>a.job===no&&!a.cancelled);const assignmentIds=new Set(assign.map(a=>String(a.id)));const stage=String(j.status||'').toUpperCase(),qc=j.qcWorkflow||{};const hasStarted=j.completed===true||!!j.completedAt||j.qcPassed===true||qc.painting?.result==='PASS'||qc.final?.result==='PASS'||['COMPLETED','WORKING','IN_PROGRESS','IN PROGRESS','WIP','WORK_STARTED','READY','READY_TO_DELIVER','PAINTING_QC','FINAL_QC'].includes(stage)||assign.some(a=>a.completed||a.started===true||Number(a.startedAt||a.startAt||a.workStartedAt||0)>0||Number(a.actual||0)>0||Number(a.worked||0)>0||Number(a.actualMinutes||a.workedMinutes||0)>0)||(state.sessions||[]).some(x=>String(x.job)===String(no)||assignmentIds.has(String(x.assignmentId)));const canCancel=!hasStarted&&!j.delivered&&!j.cancelled&&!j.archived&&!j.deleted&&String(j.status||'').toUpperCase()!=='DELIVERED'&&String(j.status||'').toUpperCase()!=='CANCELLED';draft={no,before:clone(j),values:clone(v),assign:assign.map(a=>({id:a.id,suggested:a.suggested}))};
 const input=(key,label,type='text')=>type==='textarea'?'<label class="mje-wide">'+esc(label)+'<textarea id="mje-'+key+'" rows="5" maxlength="'+(key==='workDescription'?10000:2000)+'">'+esc(v[key])+'</textarea></label>':type==='unit'?'<label>'+esc(label)+'<select id="mje-'+key+'"><option value="KM"'+(v[key]==='KM'?' selected':'')+'>KM</option><option value="MILES"'+(v[key]==='MILES'?' selected':'')+'>Miles</option></select></label>':key==='insuranceCompany'?insuranceSelect(v[key]):'<label>'+esc(label)+'<input id="mje-'+key+'" type="'+(type==='odometer'?'number':type)+'" '+(type==='number'?'min="0" step="0.001" ':'')+(key==='vin'?'maxlength="32" autocapitalize="characters" autocomplete="off" ':'')+'value="'+esc(v[key])+'">'+(key==='vin'?'<button type="button" class="secondary" onclick="zukaitVinScan?.open(\'mje-vin\')">▣ Scan Barcode</button><button type="button" class="secondary" onclick="zukaitVinScan?.capture(\'mje-vin\')">📷 Capture VIN</button>':'')+'</label>';
 const type=String(j.jobType||'Cash').toLowerCase();
 const group=(title,keys)=>'<fieldset class="mje-section"><legend>'+title+'</legend><div class="grid">'+keys.filter(k=>k!=='deliveredAt'||j.delivered).map(k=>{const f=fields.find(f=>f[0]===k);return input(f[0],k==='amount'&&j.finalInvoiceAmount!=null?'Final Invoice Amount (OMR)':k==='amount'&&type==='insurance'?'Approx. Repair Amount (OMR)':f[1],f[2])}).join('')+'</div></fieldset>';
 openModal('<section class="mje-form mje-editor"><header class="mje-editor-header"><div><small>JOB CARD</small><h3>Full Edit · '+esc(no)+' '+locationBox(j)+'</h3></div><div class="mje-header-actions">'+(canCancel?'<button type="button" class="mje-cancel-job" onclick="zukaitCancelJobCard()">Cancel Job Card</button>':'')+'<button type="button" class="secondary" onclick="zukaitCancelManagerEdit()">Close</button></div></header><div class="mje-vehicle-summary"><strong>'+esc(formatVehicleName(j.vehicle))+'</strong><span>'+esc(j.reg)+'</span></div><fieldset class="mje-section"><legend>Job Details</legend><div class="grid"><label>Job Card Number<input id="mje-number" inputmode="numeric" maxlength="10" autocomplete="off" value="'+esc(no)+'"><small>A number change needs your confirmation before saving.</small></label><label>Job Type<select id="mje-jobType">'+['Cash','Credit','Insurance'].map(t=>'<option'+(t.toLowerCase()===type?' selected':'')+'>'+t+'</option>').join('')+'</select></label><label>Vehicle Location<select id="mje-location"'+(j.delivered?' disabled':'')+'><option value="VIW"'+(v.receptionLocation!=='VWC'?' selected':'')+'>In Workshop</option><option value="VWC"'+(v.receptionLocation==='VWC'?' selected':'')+'>With Customer (VWC)</option></select><small>This records vehicle location and keeps the Job Card open.</small></label><label id="mje-location-date-wrap" hidden><span id="mje-location-date-label">Vehicle Arrival Date</span><input id="mje-location-date" type="date" max="'+day(Date.now())+'" value="'+day(Date.now())+'"><small>Actual movement date (Oman).</small></label></div></fieldset>'+group('Vehicle Details',['make','model','year','reg','vin','color','colorCode','jobIntakeOdometer','jobIntakeOdometerUnit'])+group('Customer Details',['customer','mobile','email','customerAddress'])+group('Dates & Payment',['createdAt','promiseDate','invoiceDate','deliveredAt','amount','creditAccount','insuranceCompany','claimNo'])+'<p id="mje-classification-note" class="notice" hidden>Correcting the job type records your Manager identity and reason. It does not record insurer approval or payment.</p>'+group('Work Description & Notes',['workDescription','notes'])+'<fieldset class="mje-section"><legend>Technician Allocations</legend>'+(assign.length?'<div class="grid">'+assign.map((a,i)=>{const name=(typeof users!=='undefined'?users:[]).find(u=>u.id===a.emp)?.name||a.emp;return '<label>'+esc(name)+(a.rework?' · Repeat Work':'')+'<input id="mje-time-'+i+'" inputmode="decimal" value="'+Math.floor((Number(a.suggested)||0)/60)+'.'+String(Math.round((Number(a.suggested)||0)%60)).padStart(2,'0')+'"><small>Hours.minutes, for example 1.30</small></label>'}).join('')+'</div>':'<p>No technicians assigned.</p>')+'</fieldset><fieldset class="mje-section"><legend>Save Correction</legend><label>Reason for Change<textarea id="mje-reason" maxlength="2000" placeholder="Required for corrections"></textarea></label><p class="muted">Work history, QC results and delivery status are maintained by their own workflows.</p></fieldset><footer class="mje-editor-actions"><button type="button" class="secondary" onclick="zukaitCancelManagerEdit()">Cancel</button><button type="button" class="blue" id="mje-save" onclick="zukaitSaveManagerFullEdit()">Save Changes</button></footer></section>');
 document.querySelector?.('.mje-editor')?.closest?.('.modal-box')?.classList?.add('mje-editor-modal');
 window.zukaitVehicleAutocomplete?.attach?.(document.querySelector?.('.mje-editor'),undefined,{make:document.getElementById('mje-make'),model:document.getElementById('mje-model')});
 const movement=document.getElementById('mje-location'),movementDate=document.getElementById('mje-location-date'),movementWrap=document.getElementById('mje-location-date-wrap'),movementLabel=document.getElementById('mje-location-date-label');
 if(movement&&movementDate&&movementWrap&&movementLabel){const showMovementDate=()=>{const changed=movement.value!==(j.receptionLocation||'VIW');movementWrap.hidden=!changed;movementDate.required=changed;movementLabel.textContent=movement.value==='VIW'?'Vehicle Arrival Date *':'Vehicle Release Date *';};movement.onchange=showMovementDate;showMovementDate();}
 const editType=document.getElementById('mje-jobType');
 const updateInsuranceVisibility=()=>{
  const visible=editType.value==='Insurance';
  for(const key of ['insuranceCompany','claimNo']){
   const field=document.getElementById('mje-'+key);
   const label=field?.closest?.('label');
   if(label)label.hidden=!visible;
  }
 };
 const visibility=updateInsuranceVisibility;
 const updateAllVisibility=()=>{visibility();const note=document.getElementById('mje-classification-note');if(note)note.hidden=editType.value!=='Insurance'||type==='insurance';const credit=document.getElementById('mje-creditAccount')?.closest?.('label');if(credit)credit.hidden=editType.value!=='Credit';};
 editType.onchange=updateAllVisibility;
 updateAllVisibility();
 if(j.finalInvoiceAmount!=null&&j.finalInvoiceAmount!==''){const note=document.createElement('p');note.textContent='Changing the amount also corrects the finalized invoice amount. Your reason is recorded in the audit history.';document.querySelector('.mje-form').prepend(note);}
 if(j.receptionNo){const link=document.createElement('p');link.textContent='Linked Reception details are corrected together with this Job Card. Insurance identity corrections require approval review.';document.querySelector('.mje-form').prepend(link);}

};
window.zukaitCancelJobCard=async function(){
 if(saving||!manager()||!draft)return;
 const current=draft,job=find(current.no);
 if(!job||job.delivered||job.cancelled||job.archived||job.deleted)return alert("This Job Card is no longer eligible for cancellation.");
 const reason=String(current.cancelReason||prompt("Enter the reason for cancelling Job Card "+current.no+":")||"").trim();
 if(reason.length<3)return alert("A cancellation reason is required (at least 3 characters).");
 current.cancelReason=reason;
 if(!current.cancelRequestId)current.cancelRequestId=crypto.randomUUID();
 if(!confirm("Cancel Job Card "+current.no+" · "+(job.vehicle||"Vehicle")+"?\\n\\nReason: "+reason+"\\n\\nThis action cannot be undone."))return;
 saving=true;const button=document.querySelector(".mje-cancel-job");if(button){button.disabled=true;button.textContent="Cancelling…";}
 try{
  const response=await fetch("https://pjknotnjkufadqavcmii.supabase.co/functions/v1/workshop-api",{method:"POST",headers:{"Content-Type":"application/json",apikey:"sb_publishable_-sg597IpB0MLIHdDoedRIA_MTt0Sa9A","x-zukait-session":window.zukaitAuth?.getToken?.()||""},body:JSON.stringify({action:"manager_job_cancel",jobCard:current.no,reason,requestId:current.cancelRequestId})});
  const result=await response.json();
  if(!response.ok||!result.ok){const messages={job_cancel_work_started_use_foc:"Work has already started. Do not cancel this Job Card. Complete the normal process and enter 0.000 OMR in Invoice Entry for FOC.",job_cancel_already_cancelled:"This Job Card is already cancelled.",job_cancel_closed:"A delivered Job Card cannot be cancelled.",job_cancel_conflict:"The Job Card changed on the server. Refresh and review it before retrying.",job_cancel_manager_required:"Only Manager can cancel a Job Card."};throw Error(messages[result.code]||result.message||"Cancellation could not be confirmed. Check the Job Card before retrying.");}
  draft=null;closeModal();await window.zukaitCloud?.pull?.(true);if(typeof render==="function")render();window.dispatchEvent(new Event("zukait:state-updated"));alert("Job Card "+current.no+" cancelled successfully. The original record and audit history are retained.");
 }catch(error){alert(error.message||"Cancellation unconfirmed. Reopen the Job Card and check its status before retrying.");}
 finally{saving=false;if(button){button.disabled=false;button.textContent="Cancel Job Card";}}
};
window.zukaitCancelManagerEdit=function(){if(saving)return;draft=null;closeModal()};
window.zukaitSaveManagerFullEdit=async function(){
 if(saving||!manager()||!draft)return;
 if(draft.uncertain)return alert('Previous save is unconfirmed. Your edits remain here. Review the current Job Card before submitting another correction.');
 if(!navigator.onLine||window.zukaitSessionPrivacy?.interrupted)return alert('Connection unavailable. Your Job Card draft remains on this screen; review before saving.');
 const j=find(draft.no);if(!j)return;
 const old=draft.before,v=draft.values,patch={},reason=read('reason');
 // Build changes from the original displayed form, never the background-refreshed snapshot.
 const location=document.getElementById('mje-location')?read('location'):(old.receptionLocation||'VIW');
 if(!['VIW','VWC'].includes(location))return alert('Choose In Workshop or With Customer (VWC).');
 if(location!==(old.receptionLocation||'VIW')){const movementDate=read('location-date');if(!/^\d{4}-\d{2}-\d{2}$/.test(movementDate)||day(Date.parse(movementDate+'T12:00:00+04:00'))!==movementDate||movementDate>day(Date.now())||(day(old.createdAt)&&movementDate<day(old.createdAt)))return alert('Choose a valid vehicle movement date between Job Card creation and today.');patch.receptionLocation=location;patch.receptionLocationDate=movementDate;}
 for(const [key,,type] of fields){if(key==='deliveredAt'&&!old.delivered)continue;const raw=read(key);if(raw===String(v[key]??'').trim())continue;if(type==='number'){if(raw===''&&key==='amount'){if(j.finalInvoiceAmount!=null&&j.finalInvoiceAmount!=='')return alert('Final Invoice Amount is authoritative.');if(j.amount!=null&&j.amount!=='')patch.amount=null;continue}if(raw===''&&key==='finalInvoiceAmount'){if(j.finalInvoiceAmount!=null||j.invoiceAmount!=null)return alert('An existing final invoice amount cannot be cleared.');continue}const num=Number(raw);if(!Number.isFinite(num)||num<0||num>1000000)return alert('Enter a valid '+key+' between 0 and 1,000,000 OMR.');patch[key]=Math.round(num*1000)/1000;}else if(type==='odometer'){if(raw==='')patch[key]=null;else{const n=Number(raw);if(!Number.isFinite(n)||n<0||n>100000000)return alert('Enter a valid odometer reading.');patch[key]=n;}}else if(type==='date'){if(raw&&!/^\d{4}-\d{2}-\d{2}$/.test(raw))return alert('Enter a valid date.');if(raw&&day(Date.parse(raw+'T12:00:00+04:00'))!==raw)return alert('Enter a valid calendar date.');if((key==='createdAt'||key==='deliveredAt'&&v.deliveredAt)&&!raw)return alert('Created and existing delivery dates are required.');if(raw!==v[key])patch[key]=(key==='createdAt'||key==='deliveredAt')?Date.parse(raw+'T09:00:00+04:00'):raw;}else patch[key]=raw;}
 if('vin' in patch){patch.vin=window.zukaitJobCardMaster?.normalizeVin?.(patch.vin)??String(patch.vin||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(patch.vin&&!(window.zukaitJobCardMaster?.confirmManualVin?.(patch.vin)??true))return;}
 if(['make','model','reg'].some(k=>k in patch&&!patch[k]))return alert('Make, Model and Registration Number are required.');
 if(patch.year&&!/^\d{4}$/.test(patch.year))return alert('Enter a four-digit vehicle year.');
 const jobType=read('jobType');if(!['Cash','Credit','Insurance'].includes(jobType))return alert('Choose a valid Job Type.');if(jobType.toUpperCase()!==String(old.jobType||'Cash').toUpperCase())patch.jobType=jobType;if((('jobType' in patch)||('insuranceCompany' in patch))&&jobType==='Insurance'&&!(patch.insuranceCompany??v.insuranceCompany))return alert('Insurance Company is required.');

 if(!reason)return alert('Enter the reason for this correction.');

 const newNumber=read('number'),numberChanged=newNumber!==old.no;
 // Renumbering retains the legacy whole-job/whole-allocation concurrency guard.
 const updates=[];for(let i=0;i<draft.assign.length;i++){
  const prior=draft.assign[i],raw=read('time-'+i);
  if(!/^\d+\.[0-5]\d$/.test(raw))return alert('Enter technician time as hours.minutes, for example 1.30.');
  const [h,m]=raw.split('.').map(Number),minutes=h*60+m;
  if(!Number.isSafeInteger(minutes)||minutes<=0)return alert('Technician allocated time must be greater than zero.');
  if(numberChanged||minutes!==Number(prior.suggested))updates.push({id:prior.id,minutes});
 }
 if('reg' in patch)patch.reg=patch.reg.toUpperCase();
 if(!numberChanged&&!Object.keys(patch).length&&!updates.length)return alert('No changes were made.');
 if(numberChanged){
  if(!/^[1-9]\d{0,9}$/.test(newNumber))return alert('Enter a Job Card number using 1 to 10 digits, without leading zeros.');
  if((state.jobs||[]).some(other=>other!==j&&String(other.no).trim()===newNumber))return alert('That Job Card number is already in use. Choose a different number.');
  if(!window.confirm('Change Job Card number from '+j.no+' to '+newNumber+'?\n\nSave this number change and the other corrections?'))return;
 }
 let confirmed=null,submitted=false,definite=false;
 saving=true;const saveButton=document.getElementById('mje-save');if(saveButton){saveButton.disabled=true;saveButton.textContent='Saving…';}
 const account={id:String(me.id),token:window.zukaitAuth?.getToken?.()||''};
 try{
  if(!navigator.onLine)throw Error('Connect to the server before saving Job Card corrections.');
  if(typeof window.zukaitCloud?.managerJobEdit!=='function')throw Error('Refresh the app before saving Job Card corrections.');
  submitted=true;const result=await window.zukaitCloud.managerJobEdit({action:'manager_job_full_edit',operation:'FULL_EDIT',jobCard:old.no,expectedEditRevision:Number(old.editRevision||0),expectedJob:old,expectedAssignments:draft.assign,fieldEdit:!numberChanged,patch,reason,...(numberChanged?{newJobNumber:newNumber,expectedJobNumber:old.no,numberChangeConfirmed:true}:{}),allocations:updates});
  if(String(me?.id)!==account.id||(window.zukaitAuth?.getToken?.()||'')!==account.token)return;
  definite=result.ok===true||Number(result._status)>=400&&Number(result._status)<500&&Number(result._status)!==429;
  if(!result.ok)throw Error(result.code==='job_edit_conflict'?'A field you changed was also changed on the server. Your entered corrections are still here. Copy the affected values before reopening to review the latest record.':result.code==='insurance_job_requires_approved_reception'?'This server does not yet support the audited Manager job-type correction. The original job has not changed.':({job_edit_invalid_location:'Choose In Workshop or With Customer (VWC).',job_edit_timeout:'The server did not confirm this save. Reopen the Job Card and check its location before retrying. Do not submit repeatedly.',job_edit_invalid_location_date:'Choose a valid movement date not before the previous movement or Job Card creation, and not after today.',reception_vehicle_location_invalid_date:'Choose a movement date not earlier than the last recorded Reception movement and not after today.',job_edit_location_closed:'A closed Job Card cannot change vehicle location here.',reception_vehicle_location_closed:'A closed Job Card cannot change vehicle location here.',reception_vehicle_location_invalid:'Choose In Workshop or With Customer (VWC).',job_number_duplicate:'That number is already assigned or reserved for another Job Card. Choose a different number.',job_number_conflict:'The Job Card number changed on another device. Reopen Full Edit.',job_number_invalid:'Enter a Job Card number using 1 to 10 digits, without leading zeros.',job_number_confirmation_required:'Confirm the number change before saving.'}[result.code])||result.message||'Correction could not be confirmed. Reopen the Job Card before retrying.');
  confirmed={no:String(result.job?.no||(numberChanged?newNumber:old.no)),revision:Number(result.server_revision||0),refreshPending:!!result.refresh_pending,account};
 }catch(e){if(String(me?.id)!==account.id||(window.zukaitAuth?.getToken?.()||'')!==account.token)return;if(submitted&&!definite&&e.message!=='JOB_EDIT_SYNC_PENDING'){draft.uncertain=true;return alert('Save unconfirmed. Your entries remain here. Review the current Job Card before submitting another correction.');}return alert(e.message==='JOB_EDIT_SYNC_PENDING'?'Wait for pending changes to finish syncing, then save this correction.':e.message||'Changes could not be confirmed. Reopen the Job Card before retrying.');}
 finally{saving=false;if(saveButton){saveButton.disabled=false;saveButton.textContent='Save Changes';}}
 // A confirmed save must not reopen the list or permit a second submission.
 draft=null;closeModal();if(typeof render==='function')render();
 if(!confirmed)return;
 if(!confirmed.refreshPending&&find(confirmed.no)){window.zukaitOpenManagedJob(confirmed.no);return;}
 confirmedView=confirmed;showConfirmedView();

};
// A receipt can arrive before the authoritative workshop refresh. Do not
// render stale details or allow a duplicate save while waiting for that read.
const confirmedOwner=entry=>manager()&&String(me?.id)===entry.account.id&&(window.zukaitAuth?.getToken?.()||'')===entry.account.token;
function showConfirmedView(){
 const entry=confirmedView;if(!entry||!confirmedOwner(entry))return;
 openModal('<section class="mje-form"><div class="section-title"><h3>Job Card '+esc(entry.no)+'</h3><button class="secondary" onclick="zukaitCloseConfirmedJobView()">Close</button></div><div class="notice" role="status"><b>Saved successfully.</b><br>The latest Job Card details are still refreshing. Do not submit the correction again.</div><button type="button" class="secondary" id="mje-refresh-confirmed" onclick="zukaitRefreshConfirmedJobView()">Open updated Job Card</button></section>');
}
window.zukaitCloseConfirmedJobView=function(){confirmedView=null;closeModal();};
window.zukaitRefreshConfirmedJobView=async function(){
 const entry=confirmedView;if(!entry||!confirmedOwner(entry))return;
 const button=document.getElementById('mje-refresh-confirmed');if(button)button.disabled=true;
 let refreshed=false;try{if(!window.zukaitCloud?.dirty&&typeof window.zukaitCloud?.pull==='function')refreshed=await window.zukaitCloud.pull(true)}catch(_){}
 if(confirmedView!==entry||!confirmedOwner(entry))return;
 if(refreshed&&find(entry.no)&&(!entry.revision||Number(window.zukaitCloud.revision)>=entry.revision)){confirmedView=null;window.zukaitOpenManagedJob(entry.no);return;}
 if(button)button.disabled=false;
 alert('Saved successfully. The updated details are not available yet. Try opening them again when the connection is ready.');
};
const minutes=n=>{n=Math.max(0,Math.round(Number(n)||0));return Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m'};
const person=id=>(typeof users!=='undefined'?users:state.users||[]).find(u=>String(u.id)===String(id))||{name:id};
const assignments=no=>(state.assign||[]).filter(a=>a&&!a.cancelled&&String(a.job)===String(no));
function sessions(a){return(state.sessions||[]).filter(s=>{if(!s||s.cancelled||String(s.emp)!==String(a.emp)||s.preliminaryLinkedJob)return false;if(s.assignmentId)return String(s.assignmentId)===String(a.id);if(String(s.job)!==String(a.job))return false;const candidates=assignments(a.job).filter(x=>String(x.emp)===String(a.emp)).sort((x,y)=>Number(x.assignedAt||0)-Number(y.assignedAt||0));let owner=candidates[0];for(const x of candidates){if(Number(x.assignedAt||0)<=Number(s.start||0))owner=x;else break}return owner?.id===a.id})}
function actual(a){if(window.zukaitJobCardMaster?.actualMinutes)return window.zukaitJobCardMaster.actualMinutes(a);if(typeof totalForAssignment==='function')return totalForAssignment(a);return sessions(a).reduce((n,s)=>n+Math.max(0,((Number(s.end)||Date.now())-Number(s.start))/60000),0)}
const stamp=t=>t?new Date(Number(t)).toLocaleString('en-GB',{timeZone:'Asia/Muscat',hour12:true}):'—';
const action=(title,fn,no,emp)=>'<button type="button" class="secondary '+(fn==='editJobManager'?'mje-edit':emp==null?'':'mje-employee')+'" data-job="'+esc(no)+'"'+(emp==null?'':' data-employee="'+esc(emp)+'"')+' onclick="'+fn+'(this.dataset.job'+(emp==null?'':',this.dataset.employee')+')">'+title+'</button>';
window.zukaitOpenManagedJob=function(no){
 if(!manager())return;const j=find(no);if(!j)return;draft=null;
 const aa=assignments(no),ids=[...new Set(aa.map(a=>String(a.emp)))],running=ids.filter(id=>aa.some(a=>String(a.emp)===id&&sessions(a).some(s=>!s.end))),allocated=aa.reduce((n,a)=>n+(Number(a.suggested)||0),0),worked=aa.reduce((n,a)=>n+actual(a),0),v=values(j);
 openModal('<section class="mje-form"><div class="section-title"><h3>Job Card '+esc(no)+' '+locationBox(j)+'</h3><button class="secondary" onclick="closeModal()">Close</button></div>'+action('✎ Full Edit','editJobManager',no)+'<h4>Car & Job Details</h4><div class="grid">'+[['Make',v.make],['Model',v.model],['Year',v.year],['Vehicle',v.vehicle],['Registration',v.reg],['VIN / Chassis',v.vin],['Color',v.color],['Paint Code',v.colorCode],['Job Type',v.jobType||j.jobType||'Not set'],['Insurance Company',v.insuranceCompany],['Created',stamp(j.createdAt)]].map(([label,value])=>'<div class="notice"><small>'+label+'</small><br><b>'+esc(value||'—')+'</b></div>').join('')+'</div><h4>Employee Work</h4><div class="grid mje-stats"><div class="notice"><b>'+ids.length+' employees assigned</b></div><div class="notice"><b>'+running.length+' working now</b></div><div class="notice">Assigned time <b>'+minutes(allocated)+'</b></div><div class="notice">Worked time <b>'+minutes(worked)+'</b></div></div><p>Tap an employee to see start, pause, finish and work-time details.</p><div class="grid">'+(ids.map(id=>{const rows=aa.filter(a=>String(a.emp)===id),sg=rows.reduce((n,a)=>n+(Number(a.suggested)||0),0),ac=rows.reduce((n,a)=>n+actual(a),0),status=running.includes(id)?'Working now':rows.every(a=>a.completed)?'Completed':rows.some(a=>sessions(a).some(s=>s.end))?'Paused / Open':'Not started';return action('<b>'+esc(person(id).name)+'</b><br><span class="mje-status" data-status="'+esc(status)+'">'+esc(status)+'</span><br>Assigned '+minutes(sg)+' · Worked '+minutes(ac),'zukaitOpenManagedEmployee',no,id)}).join('')||'<p>No employees assigned.</p>')+'</div></section>');
};
window.zukaitOpenManagedEmployee=function(no,emp){
 if(!manager())return;const j=find(no),aa=assignments(no).filter(a=>String(a.emp)===String(emp));if(!j||!aa.length)return;
 openModal('<section class="mje-form"><div class="section-title"><h3>'+esc(person(emp).name)+' · JC '+esc(no)+'</h3><button class="secondary" onclick="closeModal()">Close</button></div>'+action('← Job Card','zukaitOpenManagedJob',no)+'<p>'+esc(formatVehicleName(j.vehicle))+' · '+esc(j.reg)+' · Times shown in Oman time</p>'+aa.map(a=>{const ss=sessions(a).sort((x,y)=>Number(y.start)-Number(x.start)),ac=actual(a),sg=Number(a.suggested)||0;return '<h4>'+(a.rework?'Repeat Work':'Assigned Work')+' · '+esc(a.completed?'Completed':'Open')+'</h4><div class="notice">Assigned '+minutes(sg)+' · Worked '+minutes(ac)+' · Remaining '+minutes(Math.max(0,sg-ac))+' · Exceeded '+minutes(Math.max(0,ac-sg))+'</div><p>Assigned on '+esc(stamp(a.assignedAt))+'</p>'+(ss.length?ss.map(s=>'<div class="notice"><b>'+esc(!s.end?'Working now':s.finished?'Finished':'Paused')+'</b><br>Start: '+esc(stamp(s.start))+'<br>'+(s.finished?'Finish':'Pause')+': '+esc(s.end?stamp(s.end):'Still running')+'<br>Elapsed: '+minutes(Math.max(0,((Number(s.end)||Date.now())-Number(s.start))/60000))+'</div>').join(''):'<p>No recorded work sessions.</p>')}).join('')+'</section>');
};

const row=window.jobManagerRow;if(typeof row==='function')window.jobManagerRow=function(){return row.apply(this,arguments).replace(/openManagerJobDetails/g,'zukaitOpenManagedJob').replace(/>Edit<\/button>/g,'>Full Edit</button>')};
})();
