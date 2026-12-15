import assert from 'node:assert/strict';
import {timeManagementTransition,allocationToken} from '../supabase/functions/workshop-api/time_management_rules.js';
const actor={id:'sup',role:'Supervisor'},at=Date.UTC(2026,11,15,5);
let data={jobs:[{no:'QA1',status:'Open'}],users:[{id:'e1',role:'Employee'},{id:'e2',role:'Employee'}],assign:[{id:'a1',job:'QA1',emp:'e1',suggested:120,assignedAt:at-1000}],sessions:[],additionalActions:[],suggestedEdits:[],cancelledAssignments:[]};
for(const [i,operation,minutes] of [[1,'ADD',30],[2,'REDUCE',10],[3,'SPLIT',20]]){
 const request={operation,minutes,requestId:'tm-qa-regression-000000'+i,reason:'QA regression',assignmentId:'a1',expectedSource:allocationToken(data.assign[0]),targetEmployeeId:'e2',expectedTarget:null};
 const result=timeManagementTransition(data,actor,request,at);assert.equal(result.ok,true,JSON.stringify(result));data=result.data;
 assert.equal(timeManagementTransition(data,actor,request,at).duplicate,true);
 assert.equal(timeManagementTransition(data,actor,{...request,minutes:minutes+1},at).code,'time_request_reused');
}
assert.equal(data.assign[0].suggested,120);assert.equal(data.assign[1].suggested,20);
assert.equal(timeManagementTransition(data,{id:'e1',role:'Employee'},{operation:'ADD'},at).code,'time_permission_denied');
console.log('PASS ADD REDUCE SPLIT replay request reuse permissions');

import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const backend=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const start=backend.indexOf('function employeeTimeTransition('),end=backend.indexOf('// ID001_ASSIGNMENT_RULE_BEGIN',start);
assert.ok(start>=0&&end>start);
const transition=new Function('cloneValue',stripTypeScriptTypes(backend.slice(start,end))+';return employeeTimeTransition;')(structuredClone);
const employee={id:'e1',role:'Employee'};
let state={jobs:[{no:'QA1',status:'Open'}],assign:[{id:'idle',job:'ID001',emp:'e1'},{id:'work',job:'QA1',emp:'e1'}],sessions:[]};
let tick=0;
function event(event_type,job,assignment_id,session_id,new_session_id){
 const body={event_type,job,assignment_id,session_id,new_session_id,action_id:'qa-b8-'+(++tick)};
 const result=transition(state,employee,body,at+tick*60000);
 assert.equal(result.ok,true,JSON.stringify(result));state=result.data;
 assert.equal(transition(state,employee,body,at+999999).duplicate,true);
 assert.equal(transition(state,employee,{...body,event_type:event_type==='START'?'FINISH':'START'},at+999999).code,'employee_time_action_id_conflict');
 return result;
}
event('START','ID001','idle',undefined,'s-idle');
event('START','QA1','work',undefined,'s-work');
assert.equal(state.sessions[0].autoStoppedForNormalWork,true);
assert.equal(state.assign[0].completed,true);
event('PAUSE','QA1','work','s-work');
event('START','QA1','work',undefined,'s-resume');
event('FINISH','QA1','work','s-resume');
assert.equal(state.jobs[0].status,'Completed');
assert.equal(state.sessions.filter(s=>s.end==null).length,0);
state.assign.push({id:'idle2',job:'ID001',emp:'e1'});
event('START','ID001','idle2',undefined,'s-idle2');
event('STOP_ID001','ID001','idle2','s-idle2');
assert.equal(state.sessions.filter(s=>s.end==null).length,0);
assert.equal(transition(state,actor,{event_type:'START'},at).code,'employee_time_forbidden');
console.log('PASS B8 START PAUSE RESUME FINISH ID001 auto-stop explicit stop replay permissions');

import {employeeTimeToken} from '../supabase/functions/workshop-api/time_management_rules.js';
let allocationState={jobs:[{no:'QA2',status:'Open'}],users:[{id:'e1',role:'Employee'}],assign:[],sessions:[]};
const allocate={operation:'ALLOCATE_NEW',job:'QA2',targetEmployeeId:'e1',minutes:120,expectedSource:null,requestId:'tm-qa-allocate-00000001'};
let allocated=timeManagementTransition(allocationState,actor,allocate,at);
assert.equal(allocated.ok,true,JSON.stringify(allocated));allocationState=allocated.data;
assert.equal(timeManagementTransition(allocationState,actor,allocate,at).duplicate,true);
assert.equal(timeManagementTransition(allocationState,actor,{...allocate,requestId:'tm-qa-allocate-00000002'},at).code,'time_allocation_changed');
const a=allocationState.assign[0];
const cancel={operation:'CANCEL_UNSTARTED',assignmentId:a.id,expectedSource:allocationToken(a),expectedSessions:employeeTimeToken(allocationState,'e1'),reason:'QA',requestId:'tm-qa-cancel-000000001'};
const started=structuredClone(allocationState);started.sessions.push({id:'s1',assignmentId:a.id,job:a.job,emp:a.emp,start:at-60000,end:at-30000});
assert.equal(timeManagementTransition(started,actor,cancel,at).code,'time_work_already_started');
const cancelled=timeManagementTransition(allocationState,actor,cancel,at);assert.equal(cancelled.ok,true);assert.equal(cancelled.data.assign[0].cancelled,true);
assert.equal(timeManagementTransition(cancelled.data,actor,cancel,at).duplicate,true);
const correction={operation:'CORRECT_SESSION',assignmentId:a.id,sessionId:'s1',start:at-120000,end:at-30000,expectedSource:allocationToken(a),expectedSessions:employeeTimeToken(started,'e1'),reason:'QA',requestId:'tm-qa-correct-00000001'};
assert.equal(timeManagementTransition(started,actor,correction,at).code,'time_permission_denied');
const manager={id:'mgr',role:'Manager'};
const corrected=timeManagementTransition(started,manager,correction,at);assert.equal(corrected.ok,true,JSON.stringify(corrected));assert.equal(corrected.data.sessions[0].start,correction.start);
assert.equal(timeManagementTransition(corrected.data,manager,correction,at).duplicate,true);
console.log('PASS E1 allocate cancel started-work guard manager correction replay');
