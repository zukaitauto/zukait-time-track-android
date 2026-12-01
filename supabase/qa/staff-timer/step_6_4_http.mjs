// QA-only HTTP acceptance. Config contains disposable tokens; never commit it.
// Usage: node step_6_4_http.mjs <config.json> <evidence.json> [disabled|enabled]
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [configPath,evidencePath,mode='enabled']=process.argv.slice(2);
const {users,run}=JSON.parse(fs.readFileSync(configPath,'utf8'));
const url='https://omqgkqknbdcnotabffek.supabase.co/functions/v1/workshop-api-atomic-start-qa';
const apikey=process.env.QA_PUBLISHABLE_KEY;
assert.ok(apikey,'QA_PUBLISHABLE_KEY required');
const evidence={step:'6.4',project_ref:'omqgkqknbdcnotabffek',run,mode,started_at:new Date().toISOString(),checks:[]};
async function check(name,kind,status,patch={},verify=()=>{},headers={}){
 const id=users[kind].id;
 const body={action:'qa_employee_time_start_probe',event_type:'START',action_id:id+'-request',job:kind==='idstart'?'ID001':'QA64-JC',assignment_id:id+'-a',new_session_id:id+'-new',client_time:123,device_id:'http-device',...patch};
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',apikey,'x-zukait-session':users[kind].token,...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
 const data=await response.json();
 evidence.checks.push({name,status:response.status,response:data});
 fs.writeFileSync(evidencePath,JSON.stringify(evidence,null,2));
 assert.equal(response.status,status,name+': '+JSON.stringify(data));verify(data);console.log('PASS '+name);return data;
}
function success(x){assert.equal(x.saved,false);assert.equal(x.probe_only,true);assert.equal(x.rolled_back,true);assert.equal(x.session.start,x.audit.serverAt);assert.equal(x.audit.clientAt,123);assert.equal(x.audit.deviceId,'http-device');}
function closing(x){success(x);assert.equal(x.closed_sessions.length,1);assert.equal(x.closed_assignments.length,1);const s=x.closed_sessions[0],h=x.closed_assignments[0];assert.equal(s.end,x.session.start);assert.equal(s.autoStoppedAt,x.audit.serverAt);assert.equal(s.start,1000);assert.equal(s.reason,'parts');assert.deepEqual(s.metadata,{preserve:3});assert.equal(h.completedAt,x.session.start);assert.equal(h.completed,true);assert.deepEqual(h.metadata,{preserve:2});assert.deepEqual(x.audit.autoStoppedSessionIds,[s.id]);assert.deepEqual(x.audit.autoStoppedAssignmentIds,[h.id]);assert.equal(x.session.emp,s.emp);}
try{
 if(mode==='disabled')await check('probe flag disabled','auto',404,{},x=>assert.equal(x.code,'qa_timer_probe_disabled'));
 else{
  await check('normal Start','normal',200,{},success);
  await check('ID001 auto-close Start','auto',200,{},closing);
  await check('rollback retry','auto',200,{},closing);
  await check('Resume with ID001 auto-close','resume',200,{},closing);
  await check('preserve ID001 Start','idstart',200,{},x=>{success(x);assert.equal(x.session.idealCard,true);assert.equal(x.audit.status,'ID001');assert.equal(x.closed_sessions.length,0);});
  await check('invalid assignment does not close waiting','auto',409,{assignment_id:'missing'});
  await check('other employee assignment rejected','auto',409,{assignment_id:users.resume.id+'-a'});
  await check('invalid target job rejected','auto',409,{job:'MISSING'});
  await check('conflicting productive session rejected','conflict',409,{});
  await check('conflicting session identity rejected','auto',409,{new_session_id:users.auto.id+'-idle'});
  await check('duplicate receipt preserves closure metadata','duplicate',200,{},x=>{assert.equal(x.duplicate,true);assert.equal(x.saved,false);assert.deepEqual(x.audit,users.duplicate.audit);});
  await check('conflicting duplicate job','duplicate',409,{job:'OTHER'});
  await check('conflicting duplicate assignment','duplicate',409,{assignment_id:'OTHER'});
  await check('duplicate request owned by another employee','auto',409,{action_id:users.duplicate.id+'-request'});
  await check('non-employee role','manager',403);
  await check('missing session','auto',401,{},()=>{},{'x-zukait-session':''});
  await check('invalid session','auto',401,{},()=>{},{'x-zukait-session':'invalid'});
  await check('revoked session','revoked',401);
  await check('inactive employee','inactive',401);
  await check('password change required','mustchange',401);
  await check('invalid API key','auto',401,{},()=>{},{apikey:'invalid'});
  await check('unsupported PAUSE','auto',409,{event_type:'PAUSE'});
  await check('persistent timer route unavailable','auto',400,{action:'employee_time_action'});
 }
 evidence.result='PASS';
}catch(error){evidence.result='FAIL';evidence.error=String(error);throw error;}
finally{evidence.finished_at=new Date().toISOString();fs.writeFileSync(evidencePath,JSON.stringify(evidence,null,2));}
