import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {allocationToken,timeManagementTransition} from '../supabase/functions/workshop-api/time_management_rules.js';
import {workshopTimeRows} from '../supabase/functions/workshop-api/extensions/workshop_time_rows.js';

const db=new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.staff_credentials(user_id text, role text, active boolean);
  INSERT INTO public.staff_credentials VALUES ('SUP001','Supervisor',true),('EMP1','Employee',true),('DISABLED','Supervisor',false);
  CREATE TABLE public.workshop_state(id text primary key, revision bigint, data jsonb, updated_at timestamptz, updated_by text);
  CREATE TABLE public.workshop_state_history(revision bigint primary key,data jsonb,updated_at timestamptz,updated_by text);
  GRANT SELECT ON staff_credentials TO service_role;
  GRANT SELECT,UPDATE ON workshop_state TO service_role;
  GRANT SELECT,INSERT ON workshop_state_history TO service_role;
`);
const migration=readFileSync('supabase/migrations/20261213190000_workshop_time_row_commands.sql','utf8');
await db.exec(migration);
await db.exec(migration);
const supervisor={id:'SUP001',role:'Supervisor'};
const state={users:[supervisor,{id:'EMP1',role:'Employee'}],jobs:[{no:'123'}],assign:[],sessions:[],
  consumables:{untouched:true},additionalActions:[{legacy:true}],lastActions:{EMP2:{at:12}}};
await db.query("INSERT INTO workshop_state VALUES ('main',1,$1,now(),'seed')",[state]);
const save=async (revision,actor,kind,patch)=>(await db.query(
  'SELECT zukait_commit_workshop_time_rows($1,$2,$3,$4) AS result',[revision,actor,kind,patch])).rows[0].result;
const command={requestId:'tm-1234567890abcdef',operation:'ALLOCATE_NEW',job:'123',targetEmployeeId:'EMP1',minutes:45,expectedSource:null};
const allocation=timeManagementTransition(state,supervisor,command,100);
assert.equal(allocation.ok,true);
const allocationKeys=['assign','additionalActions','suggestedEdits','lastActions'];
const patch=workshopTimeRows(state,allocation.data,allocationKeys);
assert.deepEqual(Object.keys(patch).sort(),['additionalActions','assign','lastActions']);
assert.equal(timeManagementTransition(state,{id:'EMP1',role:'Employee'},command,100).code,'time_permission_denied');
assert.equal(timeManagementTransition(state,supervisor,{...command,job:'ID001'},100).code,'invalid_time_change');
await db.exec('SET ROLE service_role');
assert.equal((await save(1,'DISABLED','allocation',patch)).code,'time_permission_denied');
assert.equal((await save(1,'SUP001','allocation',{consumables:{}})).code,'invalid_time_section');
const inactiveTarget=structuredClone(patch);
inactiveTarget.additionalActions.append[0].emp='DISABLED';
assert.equal((await save(1,'SUP001','allocation',inactiveTarget)).code,'time_permission_denied');
assert.equal((await save(1,'SUP001','allocation',patch)).revision,2);
assert.equal((await save(1,'SUP001','allocation',patch)).code,'conflict');
let stored=(await db.query("SELECT data FROM workshop_state WHERE id='main'")).rows[0].data;
assert.deepEqual(stored,allocation.data);
assert.equal(timeManagementTransition(stored,supervisor,command,101).duplicate,true);
assert.equal(timeManagementTransition(stored,supervisor,{...command,minutes:20},101).code,'time_request_reused');

const edit={...command,requestId:'tm-fedcba0987654321',minutes:55,expectedSource:allocationToken(stored.assign[0])};
const adjusted=timeManagementTransition(stored,supervisor,edit,102);
assert.equal((await save(2,'SUP001','allocation',workshopTimeRows(stored,adjusted.data,allocationKeys))).revision,3);
assert.equal(timeManagementTransition(adjusted.data,supervisor,{...edit,requestId:'tm-retry-0123456789'},103).code,'time_allocation_changed');

const timerKeys=['assign','sessions','jobs','employeeTimeActionAudit','lastActions'];
const api=readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const transitionSource=api.slice(api.indexOf('function employeeTimeTransition('),api.indexOf('// ID001_ASSIGNMENT_RULE_BEGIN'));
const timer=new Function('cloneValue',stripTypeScriptTypes(transitionSource)+'\nreturn employeeTimeTransition;')(structuredClone);
const employee={id:'EMP1',role:'Employee'};
const saveTimer=async (revision,before,event,at)=>{
  const change=timer(before,employee,{job:'123',assignment_id:stored.assign[0].id,...event},at);
  assert.equal(change.ok,true);
  const patch=workshopTimeRows(before,change.data,timerKeys);
  const result=await save(revision,'EMP1','employee',patch);
  assert.equal(result.revision,revision+1,JSON.stringify({result,patch}));
  return change.data;
};
const startEvent={event_type:'START',action_id:'start-1',new_session_id:'S1'};
const afterStart=await saveTimer(3,adjusted.data,startEvent,104);
const pauseEvent={event_type:'PAUSE',action_id:'pause-1',session_id:'S1'};
const afterPause=await saveTimer(4,afterStart,pauseEvent,105);
assert.equal(timer(afterPause,employee,pauseEvent,106).duplicate,true);
const afterResume=await saveTimer(5,afterPause,{event_type:'START',action_id:'resume-1',new_session_id:'S2'},106);
const afterFinish=await saveTimer(6,afterResume,{event_type:'FINISH',action_id:'finish-1',session_id:'S2'},107);
assert.equal(afterFinish.jobs[0].status,'Completed');
assert.equal(afterFinish.assign[0].completed,true);
assert.deepEqual(afterFinish.sessions.map(row=>[row.id,row.start,row.end]),[['S1',104,105],['S2',106,107]]);
stored=(await db.query("SELECT data FROM workshop_state WHERE id='main'")).rows[0].data;
assert.deepEqual(stored,afterFinish);
assert.equal((await save(4,'EMP1','employee',workshopTimeRows(afterStart,afterPause,timerKeys))).code,'conflict');
await db.exec('RESET ROLE; SET ROLE authenticated');
await assert.rejects(save(7,'EMP1','employee',{}),/permission denied/);
await db.exec('RESET ROLE');
assert.deepEqual((await db.query('SELECT revision FROM workshop_state_history ORDER BY revision')).rows.map(row=>row.revision),[1,2,3,4,5,6]);

const receipts=Array.from({length:5000},(_,i)=>({id:String(i)}));
const capped=workshopTimeRows({employeeTimeActionAudit:receipts},
  {employeeTimeActionAudit:[...receipts.slice(1),{id:'new'}]},timerKeys);
assert.deepEqual(capped.employeeTimeActionAudit,{trim:1,replace:{},append:[{id:'new'}]});
await db.close();
console.log('PASS row commands, migration reapplication, permissions, allocation retry and stale revision, timer row writes, history and unrelated data');

 // Execute the actual activation expression for every supported environment.
 const gateSource=api.slice(api.indexOf('    const timeRowsProject ='),api.indexOf('    if (action === "employee_time_action") {',api.indexOf('    const timeRowsProject =')));
 assert.ok(gateSource.includes('const qaTimeRows ='));
 const gate=new Function('Deno',gateSource+';return qaTimeRows;');
 const qa='https://omqgkqknbdcnotabffek.supabase.co',prod='https://pjknotnjkufadqavcmii.supabase.co';
 for(const [url,q,p,expected] of [[qa,'true',undefined,true],[qa,undefined,'true',false],[prod,'true',undefined,false],[prod,undefined,'true',true],[prod,undefined,'false',false],[prod,undefined,undefined,false],['https://unknown.supabase.co','true','true',false],[prod+'/','false','true',true]]){
   const env={SUPABASE_URL:url,ZUKAIT_QA_COMPACT_EMPLOYEE_TIME_ENABLED:q,ZUKAIT_PRODUCTION_TIME_ROWS_ENABLED:p};
   assert.equal(gate({env:{get:key=>env[key]}}),expected,JSON.stringify(env));
 }
 console.log('PASS eight environment activation and default-off checks');
