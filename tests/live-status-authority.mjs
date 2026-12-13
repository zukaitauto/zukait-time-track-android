import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync('app/src/main/assets/offline_test.html','utf8');
const cloud=fs.readFileSync('app/src/main/assets/cloud_sync.js','utf8');
const authority=fs.readFileSync('app/src/main/assets/live_status_authority.js','utf8');
const updates=fs.readFileSync('app/src/main/assets/v74_updates.js','utf8');

const stableTag=html.match(/<script src="supervisor_stable\.js\?v=\d+"><\/script>/);
const liveTag=html.match(/<script src="live_status_authority\.js\?v=\d+"><\/script>/);
assert.ok(stableTag && liveTag,'stable Supervisor and live authority scripts must ship');
assert.match(html,/<script src="cloud_sync\.js\?v=\d+"><\/script>/,'Web shell must cache-version the shared sync engine');
assert.match(html,/consumables\.js\?v=\d+/,'Web/Android shell must load a cache-versioned Consumables model');
assert.match(html,/consumables_ui\.js\?v=\d+/,'Web/Android shell must load a cache-versioned Consumables UI');
assert.match(html,/paint_module\.js\?v=\d+/,'Web/Android shell must load a cache-versioned Paint workflow');
assert.match(html,/<script src="v2\/features\/notifications\/center\.js\?v=\d+(?:-[a-z0-9-]+)?"><\/script>/,'Web/Android shell must load a cache-versioned shared notification center');
assert.ok(html.indexOf(liveTag[0])>html.indexOf(stableTag[0]),'server live authority must load last');

assert.match(cloud,/action:'live_status'/,'cloud layer must call the server live-status endpoint');
assert.match(cloud,/livePollTimer=setTimeout/,'cloud layer must keep a slower server-live recovery heartbeat');
assert.match(cloud,/action:'revision'/,'cloud layer must use a lightweight authenticated revision heartbeat');
assert.match(cloud,/quietTicks<3\?30000\+Math\.floor\(Math\.random\(\)\*5000\):45000\+Math\.floor\(Math\.random\(\)\*5000\)/,'visible clients must detect shared-state revisions on the adaptive 30–50 second heartbeat');
assert.match(cloud,/document\.visibilityState==='hidden'\?120000:/,'hidden scheduler must use slower wakeups');
assert.match(cloud,/if\(document\.visibilityState!=='hidden'&&sessionToken\(\)&&navigator\.onLine&&liveRole\(\)/,'hidden clients must not request live status');
assert.match(cloud,/15000\+Math\.floor\(Math\.random\(\)\*3000\)/,'live authority must refresh every 15–18 seconds in foreground');
assert.match(cloud,/dirtyGeneration\+\+/,'every local save must advance a monotonic mutation generation');
assert.match(cloud,/const newerPending=dirtyGeneration!==pushGeneration/,'a save acknowledgement must not clear a newer in-flight click');
assert.match(cloud,/pushTimer=setTimeout\(\(\)=>push\(0\),0\)/,'Start/Pause/Stop/Assign saves must be dispatched immediately');
assert.match(cloud,/if\(liveInFlight\|\|!sessionToken\(\)\|\|!navigator\.onLine\|\|!liveRole\(\)\)return false;/,'live poll must not be blocked by cloudDirty');
assert.match(cloud,/window\.zukaitServerLive=/,'cloud layer must publish authoritative rows');
assert.match(cloud,/r\.server_revision\|\|r\.revision/,'rebased saves must acknowledge the real server revision');
assert.match(cloud,/r\.data&&typeof r\.data==='object'/,'rebased saves must carry an authoritative merged snapshot');
assert.match(cloud,/normalizeRemote\(r\.data,r\.job_identity\)/,'client must apply the merged server snapshot immediately after a rebase');
assert.match(cloud,/r\.force_pull&&!r\.data/,'legacy-compatible rebase responses must force a refresh when no merged payload is present');
assert.match(cloud,/threeWayMerge\(localSnapshot,authoritativeSnapshot,pendingSnapshot\)/,'newer supervisor/manager clicks must be replayed on the acknowledged server snapshot instead of overwriting it');
assert.match(authority,/window\.currentStaffStatuses=function/,'server authority must replace staff status reads');
assert.match(authority,/window\.currentActiveWorkers=function/,'server authority must replace active-worker reads');
assert.match(authority,/window\.openActiveWorkers=function/,'Active Workers details must use server rows');
assert.match(authority,/window\.v65OpenControl=function/,'Manager Working Now details must use server rows');
assert.match(authority,/if\(rr&&type==='working'\)\{const list=rr\.filter\(r=>\['Working','Overtime','ID001'\]\.includes\(r\.status\)\)/,'Working Now popup must be built directly from the same server rows as its count');
assert.match(authority,/window\.openActiveWorkers=function\(\)[\s\S]*rr\.filter\(r=>ACTIVE\.has\(r\.status\)\)/,'Active Workers popup must be built directly from authoritative active rows');
assert.match(authority,/setCount\(root,'Working Now',working\)/,'Supervisor Working Now count must use the same authoritative server rows');
assert.match(updates,/Online shared dashboards are owned exclusively by live_status_authority\.js/,'legacy V115 worker counter must defer to SERVER LIVE authority');
assert.match(updates,/if\(window\.zukaitLiveStatusAuthority\)return;/,'online Manager\/Supervisor local worker counter must not overwrite server-live counts');
const legacyWorkerBlock=updates.split('/* V115 SHARED LIVE WORKER AUTHORITY')[1]?.split('/* V115 MULTI-DEVICE EMPLOYEE ACTION AUTHORITY')[0];
assert.ok(legacyWorkerBlock,'legacy worker compatibility block must remain available');
assert.doesNotMatch(legacyWorkerBlock,/v42SyncNow|scheduleSync|syncRefresh/,'legacy worker UI must not force a second periodic cloud pull');
assert.match(cloud,/window\.addEventListener\('focus',refreshVisibleSharedState\)/,'cloud layer must still refresh when the app regains focus');

const listeners={};
const windowObj={
  me:{role:'Supervisor'},
  zukaitServerLive:{
    fresh:true,
    fetchedAt:Date.now(),
    revision:99,
    rows:[
      {employee_id:'EMP1',employee_name:'One',department:'Painter',status:'Working',job_no:'JC1',assignment_id:'A1',session_id:'S1',session_start:1000,suggested_minutes:60,vehicle:'Car',registration:'R1',overtime:false},
      {employee_id:'EMP2',employee_name:'Two',department:'Denter',status:'Paused',job_no:'JC2',assignment_id:'A2',session_id:'S2',session_start:900,suggested_minutes:45,vehicle:'SUV',registration:'R2',overtime:false},
      {employee_id:'EMP3',employee_name:'Three',department:'Mechanic',status:'ID001',job_no:'ID001',assignment_id:'A3',session_id:'S3',session_start:800,suggested_minutes:0,vehicle:'',registration:'',overtime:false},
      {employee_id:'EMP4',employee_name:'Four',department:'Painter',status:'Overtime',job_no:'JC4',assignment_id:'A4',session_id:'S4',session_start:700,suggested_minutes:120,vehicle:'Sedan',registration:'R4',overtime:true},
      {employee_id:'EMP5',employee_name:'Five',department:'Denter',status:'Available',job_no:null,assignment_id:null,session_id:null,session_start:null,suggested_minutes:0,vehicle:'',registration:'',overtime:false}
    ]
  },
  currentStaffStatuses:()=>[{emp:'LOCAL',status:'Available'}],
  currentStaffStatus:()=>({emp:'LOCAL',status:'Available'}),
  currentActiveWorkers:()=>[],
  v79CurrentWorkerRows:()=>[],
  v756UniqueActiveWorkerRows:()=>[],
  v84TechState:()=>({session:null,status:'Available'}),
  openModal:(html)=>{windowObj.lastModal=html;return html},
  showSupervisorModal:(title,body)=>{windowObj.lastModal=title+' '+body;return windowObj.lastModal},
  v65OpenControl:()=>{windowObj.legacyControl=true},
  openGlanceList:()=>{windowObj.legacyGlance=true},
  v74OT:()=>{windowObj.legacyOvertime=true},
  v92OpenAvailableWorkers:()=>{windowObj.legacyAvailable=true},
  addEventListener:(name,fn)=>{listeners[name]=fn}
};
const documentObj={
  hidden:false,
  addEventListener:()=>{},
  getElementById:()=>null,
  querySelectorAll:()=>[]
};
const context={
  window:windowObj,
  document:documentObj,
  navigator:{onLine:true},
  me:{role:'Supervisor'},
  Date,
  console,
  setInterval:()=>0,
  setTimeout:(fn)=>{fn();return 0}
};
vm.createContext(context);
vm.runInContext(html.slice(html.indexOf('function formatVehicleName('),html.indexOf('const KEY=')),context);
vm.runInContext(authority,context);

const statuses=context.window.currentStaffStatuses();
assert.equal(statuses.length,5);
assert.equal(statuses.find(x=>x.emp==='EMP1').status,'Working');
assert.equal(context.window.currentStaffStatus('EMP2').status,'Paused');
const active=context.window.currentActiveWorkers();
assert.deepEqual(active.map(x=>x.u.id).sort(),['EMP1','EMP3','EMP4']);
assert.equal(context.window.v84TechState({id:'EMP3'}).status,'ID001');
assert.deepEqual(Array.from(context.window.zukaitLiveStatusAuthority.consistencyIssues()),[],'valid server-live snapshot must have no consistency issues');
context.window.zukaitServerLive.rows.push({employee_id:'EMP1',employee_name:'One duplicate',department:'Painter',status:'ID001',job_no:'JCX',assignment_id:'AX',session_id:'SX',session_start:Date.now()+600000,suggested_minutes:0});
const diagnosticCodes=Array.from(context.window.zukaitLiveStatusAuthority.consistencyIssues(),x=>x.code);
assert.ok(diagnosticCodes.includes('DUPLICATE_EMPLOYEE_LIVE_ROW'));
assert.ok(diagnosticCodes.includes('ID001_JOB_MISMATCH'));
assert.ok(diagnosticCodes.includes('SESSION_START_IN_FUTURE'));
context.window.zukaitServerLive.rows.pop();

context.window.v65OpenControl('working');
assert.match(context.window.lastModal,/One/); assert.match(context.window.lastModal,/Four/); assert.doesNotMatch(context.window.lastModal,/Two/);
context.window.v65OpenControl('waiting');
assert.match(context.window.lastModal,/Three/); assert.doesNotMatch(context.window.lastModal,/One/);
context.window.openGlanceList('paused');
assert.match(context.window.lastModal,/Two/); assert.doesNotMatch(context.window.lastModal,/Three/);
context.window.v74OT();
assert.match(context.window.lastModal,/Four/); assert.doesNotMatch(context.window.lastModal,/One/);
context.window.v92OpenAvailableWorkers();
assert.match(context.window.lastModal,/Five/); assert.doesNotMatch(context.window.lastModal,/Four/);
assert.equal(windowObj.legacyControl,undefined,'server-live Working/ID001 popups must not call legacy local control');
assert.equal(windowObj.legacyGlance,undefined,'server-live Paused popup must not call legacy local glance');
assert.equal(windowObj.legacyOvertime,undefined,'server-live Overtime popup must not call legacy local overtime');
assert.equal(windowObj.legacyAvailable,undefined,'server-live Available popup must not call legacy local available list');

context.window.zukaitServerLive.fetchedAt=Date.now()-8000;
assert.equal(context.window.currentStaffStatuses().length,5,'live rows must remain available between 15-second polls');
context.window.zukaitServerLive.fetchedAt=Date.now()-16000;
assert.equal(context.window.currentStaffStatuses().length,5,'one missed heartbeat must not make Manager counts blink');
context.window.zukaitServerLive.fetchedAt=Date.now()-36000;
assert.equal(context.window.currentStaffStatuses().length,0,'online stale server data must never fall back to local worker status');
assert.equal(context.window.currentStaffStatus('EMP1').status,'Unavailable','online stale server data must surface unavailable, not local activity');
assert.equal(context.window.currentActiveWorkers().length,0,'online stale server data must never invent active workers from cache');

const mechanicTotal={innerHTML:'0 <em>/ 1</em>'};
const mechanicId001={textContent:'ID001 · 0'};
const mechanicTile={textContent:'MECHANICAL',querySelector(selector){
  return selector==='strong'?mechanicTotal:selector==='[data-department-id001]'?mechanicId001:null;
}};
const board={querySelectorAll(selector){return selector==='.v84-dept,.v143-tech button'?[mechanicTile]:[]}};
const managerWithBoard={querySelector:selector=>selector==='#managerTechnicianBoard'?board:null,querySelectorAll:()=>[]};
documentObj.getElementById=id=>id==='supervisorView'?board:id==='managerView'?managerWithBoard:null;
windowObj.zukaitServerLive.fetchedAt=Date.now();
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(mechanicTotal.innerHTML,'1 <em>/ 1</em>','Supervisor Technician Board must include active ID001 in Working / Total');
assert.equal(mechanicId001.textContent,'ID001 · 1');
context.me.role='Manager';windowObj.me.role='Manager';
mechanicTotal.innerHTML='0 <em>/ 1</em>';mechanicId001.textContent='ID001 · 0';
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(mechanicTotal.innerHTML,'1 <em>/ 1</em>','Manager Technician Board must refresh from live ID001 status');
assert.equal(mechanicId001.textContent,'ID001 · 1');
const mechanicRow=windowObj.zukaitServerLive.rows.find(row=>row.employee_id==='EMP3');
mechanicRow.status='Available';
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(mechanicTotal.innerHTML,'0 <em>/ 1</em>');
assert.equal(mechanicId001.textContent,'ID001 · 0');
mechanicRow.status='ID001';

let writes=0,value='—';
const stat={get textContent(){return value},set textContent(next){value=next;writes++}};
const button={textContent:'Working Now',querySelector:()=>stat};
const root={querySelectorAll(selector){return selector.includes('button')?[button]:[]}};
documentObj.getElementById=id=>id==='managerView'?root:null;
context.me.role='Manager';windowObj.me.role='Manager';
windowObj.zukaitServerLive.fetchedAt=Date.now();
windowObj.zukaitServerLive.fresh=true;
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(value,'3','Manager Working Now must include Working, Overtime and ID001 active staff from the server snapshot');
const firstWrites=writes;
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(writes,firstWrites,'unchanged worker counts must not be rewritten every second');
windowObj.zukaitServerLive.fresh=false;
windowObj.zukaitLiveStatusAuthority.apply();
assert.equal(value,'3','brief live-status failures must preserve the last server count while syncing');

context.navigator.onLine=false;
assert.equal(context.window.currentStaffStatuses()[0].emp,'LOCAL','offline mode may use local cache as a fallback');

// Employee display must follow fresh server authority, even if local cache still says running.
context.navigator.onLine=true;
context.me.role='Employee';windowObj.me.role='Employee';
context.state={sessions:[{id:'LOCAL-S',assignmentId:'LOCAL-A',job:'STALE-JC',emp:'EMP1',start:111}]};
windowObj.zukaitServerLive={fresh:true,fetchedAt:Date.now(),serverTime:Date.now(),revision:100,rows:[
  {employee_id:'EMP1',employee_name:'One',department:'Painter',status:'Working',job_no:'JC-SERVER',assignment_id:'A-SERVER',session_id:'S-SERVER',session_start:222,suggested_minutes:60,vehicle:'Car',registration:'R1',overtime:false}
]};
let employeeDisplay=context.window.zukaitEmployeeDisplaySession('EMP1');
assert.equal(employeeDisplay.id,'S-SERVER','Employee display must use the fresh server session instead of stale local running state');
assert.equal(employeeDisplay.job,'JC-SERVER');
windowObj.zukaitServerLive.rows=[{employee_id:'EMP1',employee_name:'One',department:'Painter',status:'Available',job_no:null,assignment_id:null,session_id:null,session_start:null,suggested_minutes:0,vehicle:'',registration:'',overtime:false}];
assert.equal(context.window.zukaitEmployeeDisplaySession('EMP1'),null,'fresh server Available must clear a stale local Running display');
windowObj.zukaitServerLive.fetchedAt=Date.now()-36000;
employeeDisplay=context.window.zukaitEmployeeDisplaySession('EMP1');
assert.equal(employeeDisplay.id,'LOCAL-S','stale/unavailable server snapshot must retain the existing local fallback for Employee offline resilience');

assert.match(authority,/setTimeout\(apply,0\)/,'server live counts must be reapplied immediately after dashboard renders');

console.log('Server live-status authority tests passed: server counts/details, dirty-independent polling, no online stale fallback, offline-only cache fallback, and immediate render reapply');

assert.doesNotMatch(authority,/setInterval\(apply,1000\)/,'live status authority must not run an unconditional one-second whole-dashboard DOM pass');
console.log('Live status DOM writer cadence: event-driven anti-blink guard passed');
