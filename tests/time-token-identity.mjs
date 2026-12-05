import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {jobNumberCodec,jobNumberRequest,translateTimeManagementTokens} from '../supabase/functions/workshop-api/job_number_rules.js';
import {allocationToken,employeeTimeToken,timeManagementTransition} from '../supabase/functions/workshop-api/time_management_rules.js';
const at=Date.parse('2026-12-05T06:00:00Z'),actor={id:'M1',role:'Manager'};
const rows=[{number:'12141',stable_job:'opaque-mercedes',current_number:'12141'}, {number:'12209',stable_job:'12219',current_number:'12209'}, {number:'12219',stable_job:'opaque-reused',current_number:'12219'}];
const codec=jobNumberCodec(rows,{currentOnly:true});
for(const number of ['12141','12209','12219','11000']){
 const publicData={users:[actor,{id:'E1',role:'Employee'},{id:'E2',role:'Employee'}],jobs:[{no:number,status:'Open'}],assign:[{id:'A1',job:number,emp:'E1',suggested:120,assignedAt:at-86400000,completed:false}],sessions:[]};
 for(const status of ['CONTINUE','PAUSED','FINISHED']){
  const command={action:'time_management',operation:'ADD_SESSION',requestId:'tm-1234567890123456'+status,assignmentId:'A1',reason:'Missing time',workStatus:status,start:at-3600000,end:status==='CONTINUE'?null:at-1800000,expectedSource:allocationToken(publicData.assign[0]),expectedSessions:employeeTimeToken(publicData,'E1')};
  const internal=codec.toInternal(publicData);
  if(number!=='11000')assert.equal(timeManagementTransition(internal,actor,command,at).code,'time_allocation_changed','Reproduces V438 public/internal mismatch');
  const translated=jobNumberRequest(codec,command),result=timeManagementTransition(internal,actor,translated,at);
  assert.equal(result.ok,true,number+' '+status);assert.equal(result.data.sessions.length,1);
  assert.equal(result.data.sessions[0].job,internal.jobs[0].no);
  assert.equal(timeManagementTransition(result.data,actor,translated,at).duplicate,true);
  const changed=structuredClone(internal);changed.assign[0].suggested++;
  assert.equal(timeManagementTransition(changed,actor,translated,at).code,'time_allocation_changed');
  assert.equal(timeManagementTransition(internal,{id:'E1',role:'Employee'},translated,at).code,'time_permission_denied');
 }
 const sessions=[{id:'S1',assignmentId:'A1',emp:'E1',job:number,start:at-7200000,end:at-3600000,paused:true,custom:'preserved'}];
 const expectedSessions=JSON.stringify(sessions),source=allocationToken(publicData.assign[0]);
 const legacy=JSON.stringify(['S1','A1',number,'E1',at-7200000,at-3600000,true,false,false,false]);
 const translated=translateTimeManagementTokens(codec,{action:'time_management',expectedSource:source,expectedTarget:source,expectedSessions,expectedSession:legacy});
 assert.deepEqual(JSON.parse(translated.expectedSessions),codec.toInternal(sessions));
 for(const field of ['expectedSource','expectedTarget']){const a=JSON.parse(source),b=JSON.parse(translated[field]);a[1]=codec.internalNumber(number);assert.deepEqual(b,a);}
 const a=JSON.parse(legacy);a[2]=codec.internalNumber(number);assert.deepEqual(JSON.parse(translated.expectedSession),a);
 const original=structuredClone(publicData);original.sessions=sessions;
 const req={action:'time_management',operation:'CORRECT_SESSION',requestId:'tm-abcdefghijklmnop',assignmentId:'A1',sessionId:'S1',reason:'Correction',start:at-7000000,end:at-3600000,expectedSource:source,expectedSessions};
 assert.equal(timeManagementTransition(codec.toInternal(original),actor,jobNumberRequest(codec,req),at).ok,true);
 const concurrent=codec.toInternal(original);concurrent.sessions[0].end++;
 assert.equal(timeManagementTransition(concurrent,actor,jobNumberRequest(codec,req),at).code,'time_sessions_changed');
}
// All allocation workflows pass through the same request translation.
for(const op of ['SET_ALLOCATION','ADD','REDUCE','SPLIT','REASSIGN','CANCEL_UNSTARTED','CANCEL_ASSIGNMENT','REOPEN']){
 const data={users:[actor,{id:'E1',role:'Employee'},{id:'E2',role:'Employee'}],jobs:[{no:'12141',status:'Open'}],assign:[{id:'A1',job:'12141',emp:'E1',suggested:120,assignedAt:at-86400000,completed:op==='REOPEN'}],sessions:[]};
 const req={action:'time_management',operation:op,requestId:'tm-matrix1234567890'+op.replaceAll('_','-'),assignmentId:'A1',targetEmployeeId:'E2',reason:'QA synthetic',minutes:30,expectedSource:allocationToken(data.assign[0]),expectedSessions:employeeTimeToken(data,'E1'),expectedTarget:null};
 for(const role of ['Manager','Supervisor']){
  const result=timeManagementTransition(codec.toInternal(data),{id:'M1',role},jobNumberRequest(codec,req),at);
  if(role==='Supervisor'&&['SET_ALLOCATION','REASSIGN','CANCEL_ASSIGNMENT','REOPEN'].includes(op))assert.equal(result.code,'time_permission_denied');
  else assert.equal(result.ok,true,op+' '+role+' '+result.code);
 }
}
for(const bad of ['invalid','{}','[1]',null])assert.equal(translateTimeManagementTokens(codec,{action:'time_management',expectedSource:bad}).expectedSource,bad);
assert.throws(()=>translateTimeManagementTokens(jobNumberCodec([rows[1]],{currentOnly:true}),{action:'time_management',expectedSource:allocationToken({id:'A',job:'12219',emp:'E'})}),/job_number_retired/);
// The inline deployed handler and reusable module must use the same translator.
const api=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const start=api.indexOf('function translateTimeManagementTokens('),end=api.indexOf('\nfunction jobNumberRequest(',start);
const inline=vm.runInNewContext(api.slice(start,end)+';translateTimeManagementTokens');
const request={action:'time_management',expectedSource:allocationToken({id:'A',job:'12141',emp:'E'})};
assert.equal(JSON.stringify(inline(codec,request)),JSON.stringify(translateTimeManagementTokens(codec,request)));
console.log('PASS identity translation: reported conflict reproduced; Continue/Pause/Finish, correction, old/opaque/renumbered/reused jobs, every token field, duplicate receipts, concurrent allocation/session changes, permissions and malformed-token protection.');


