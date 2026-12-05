import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {timeManagementTransition as change,allocationToken,employeeTimeToken} from '../supabase/functions/workshop-api/time_management_rules.js';
assert.equal(fs.readFileSync('supabase/functions/workshop-api/time_management_rules.js','utf8'),fs.readFileSync('app/src/main/assets/time_management_rules.js','utf8'));
const t=s=>Date.parse('2026-12-05T'+s+'+04:00'),at=t('16:00:00'),manager={id:'M',role:'Manager'};
const fixture=()=>({users:[manager,{id:'E',role:'Employee'}],jobs:[{no:'12222',status:'Open'}],assign:[{id:'A',job:'12222',emp:'E',suggested:240,completed:false,timeManagementRevision:7}],sessions:[{id:'S1',assignmentId:'A',job:'12222',emp:'E',start:t('12:12:23'),end:t('12:12:42'),paused:true,finished:false},{id:'S2',assignmentId:'A',job:'12222',emp:'E',start:t('12:14:18'),end:t('13:00:00'),paused:true,finished:false}],lastActions:{E:{text:'Paused 12222',at:t('13:00:00')}}});
const command=d=>({requestId:'tm-'+randomUUID(),operation:'CORRECT_SESSION',assignmentId:'A',sessionId:'S1',start:t('09:30:00'),end:t('12:12:00'),workStatus:'PAUSED',reason:'Synthetic historical correction',expectedSource:allocationToken(d.assign[0]),expectedSessions:employeeTimeToken(d,'E')});
for(const state of ['paused','running','completed']){
 const d=fixture();
 if(state==='running'){d.sessions[1].end=null;d.sessions[1].paused=false;d.lastActions.E.text='Started 12222';}
 if(state==='completed'){d.assign[0].completed=true;d.assign[0].completedAt=t('13:00:00');d.assign[0].managerTimeCompletion=true;d.jobs[0].status='Completed';d.sessions[1].finished=true;d.sessions[1].paused=false;}
 const original=structuredClone(d),req=command(d),r=change(d,manager,req,at);
 assert.equal(r.ok,true,state+': '+r.code);
 assert.deepEqual(d,original,'Pure transition preserves input');
 assert.deepEqual(r.data.sessions[1],original.sessions[1]);assert.deepEqual(r.data.assign,original.assign);assert.deepEqual(r.data.jobs,original.jobs);assert.deepEqual(r.data.lastActions,original.lastActions);
 assert.equal(r.data.sessions[0].start,req.start);assert.equal(r.data.sessions[0].end,req.end);assert.equal(r.data.sessions[0].paused,true);
 assert.deepEqual(r.audit.before,original.sessions[0]);assert.deepEqual(r.audit.after,r.data.sessions[0]);assert.deepEqual(r.audit.assignmentBefore,r.audit.assignmentAfter);
 assert.equal(r.data.corrections[0].oldStart,original.sessions[0].start);assert.equal(r.data.corrections[0].newStart,req.start);
 const retry=change(r.data,manager,req,at+1);assert.equal(retry.duplicate,true);assert.equal(retry.data.additionalActions.length,1);assert.equal(retry.data.sessions.length,2);
 assert.equal(change(r.data,manager,{...req,end:t('12:11:00')},at).code,'time_request_reused');
 for(const role of ['Supervisor','Employee','Accountant','Purchaser'])assert.equal(change(d,{id:'X',role},req,at).code,'time_permission_denied');
 const stale=structuredClone(d);stale.sessions[1].start++;assert.equal(change(stale,manager,req,at).code,'time_sessions_changed');
 const allocation=structuredClone(d);allocation.assign[0].suggested++;assert.equal(change(allocation,manager,req,at).code,'time_allocation_changed');
}
let d=fixture(),req=command(d);assert.equal(change(d,manager,{...req,end:t('12:15:00')},at).ok,false,'Overlap with later work remains rejected');
d.sessions.push({id:'OTHER',emp:'E',job:'OTHER-JOB',start:t('10:00:00'),end:t('10:30:00')});assert.equal(change(d,manager,command(d),at).code,'time_session_overlap');
for(const flag of ['delivered','archived','deleted','cancelled']){const d=fixture();d.jobs[0][flag]=true;assert.equal(change(d,manager,command(d),at).ok,false,flag);}
d=fixture();req=command(d);assert.equal(change(d,manager,{...req,start:req.end},at).code,'invalid_session_time');
assert.equal(change(d,manager,{...req,workStatus:'FINISHED'},at).code,'time_later_session','Historical Finished cannot change later assignment disposition');
d=fixture();d.sessions[1].start=t('12:12:00');assert.equal(change(d,manager,command(d),at).ok,true,'Adjacent boundaries remain allowed');
console.log('PASS historical correction: actual reported interval, later paused/running/completed work, assignment/job status, audit before/after, duplicates, permissions, genuine conflicts, overlap and boundary protections.');

