import fs from 'node:fs';import assert from 'node:assert/strict';
const [configPath,out,phase]=process.argv.slice(2),c=JSON.parse(fs.readFileSync(configPath,'utf8'));
const url='https://omqgkqknbdcnotabffek.supabase.co/functions/v1/workshop-api-retry-qa';
const key=process.env.QA_PUBLISHABLE_KEY;if(!key)throw Error('QA_PUBLISHABLE_KEY required');
const evidence={phase,startedAt:new Date().toISOString(),url,checks:[]};
function body(u,extra={}){return {action:'qa65_employee_time_start',event_type:'START',job:u.job,assignment_id:u.aid,new_session_id:u.sid,action_id:u.rid,client_time:1111,device_id:'device-A',...extra};}
async function call(label,u,extra={},status=200,code,token=u?.token,apiKey=key){
 const startedAt=new Date().toISOString();
 const r=await fetch(url,{method:'POST',headers:{apikey:apiKey,'Content-Type':'application/json',...(token?{'x-zukait-session':token}:{})},body:JSON.stringify(body(u||c.users.auto,extra)),signal:AbortSignal.timeout(30000)});
 const value=await r.json();evidence.checks.push({label,startedAt,status:r.status,body:value});
 assert.equal(r.status,status,label+': '+JSON.stringify(value));if(code)assert.equal(value.code,code,label);
 return value;
}
try{
 const a=c.users.auto;
 if(phase==='disabled-before'||phase==='disabled-after'){await call(phase,phase==='disabled-after'?c.users.loss:a,{},404,'qa65_disabled');}
 else if(phase==='enabled'){
 // Both requests are created before either is awaited; different devices, same identity.
 const both=await Promise.all([call('simultaneous-device-A',a),call('simultaneous-device-B',a,{client_time:2222,device_id:'device-B'})]);
 assert.deepEqual(both[0].audit,both[1].audit);assert.ok([1111,2222].includes(both[0].audit.clientAt));
 assert.equal(both[0].audit.autoStoppedSessionIds.length,2);
 const replay=await call('separate-committed-replay',a,{client_time:3333,device_id:'device-C'});assert.deepEqual(replay.audit,both[0].audit);
 await call('conflicting-session',a,{new_session_id:a.sid+'-conflict'},409,'request_conflict');
 await call('cross-employee-request',c.users.other,{action_id:a.rid},409,'employee_time_action_id_conflict');
 await call('distinct-request-active',a,{new_session_id:a.sid+'-new',action_id:a.rid+'-new'},409,'employee_time_already_active');
 const loss=c.users.loss;
 // Drop the successful HTTP response body, as if the app never received its acknowledgement.
 const dropped=await fetch(url,{method:'POST',headers:{apikey:key,'Content-Type':'application/json','x-zukait-session':loss.token},body:JSON.stringify(body(loss)),signal:AbortSignal.timeout(30000)});
 assert.equal(dropped.status,200);await dropped.body.cancel();
 evidence.checks.push({label:'committed-response-body-discarded',status:dropped.status,responseBodyDiscarded:true});
 const recovered=await call('lost-response-replay',loss,{client_time:4444,device_id:'recovery-device'});
 assert.equal(recovered.audit.clientAt,1111);assert.equal(recovered.audit.deviceId,'device-A');
 await call('failed-future-waiting-start',c.users.failure,{},409,'waiting_start_in_future');
 await call('manager-rejected',c.users.manager,{},403,'employee_time_forbidden');
 for(const kind of ['revoked','inactive','mustchange'])await call(kind+'-session',c.users[kind],{},401,'invalid_session');
 await call('missing-session',a,{},401,'invalid_session','');
 await call('invalid-session',a,{},401,'invalid_session','invalid');
 await call('outside-reserved-employee',c.users.outside,{},403,'qa65_fixture_only');
 await call('invalid-api-key',a,{},401,'bad_api_key',a.token,'invalid');
 await call('real-assignment-rejected',a,{assignment_id:'real-assignment'},403,'qa65_fixture_only');
 await call('pause-rejected',a,{event_type:'PAUSE'},409,'employee_time_action_invalid');
 await call('persistent-route-rejected',a,{action:'employee_time_event'},400,'unknown_action');
 }else if(phase==='retry'){
 const r=await call('retry-after-failure',c.users.failure,{client_time:5555,device_id:'retry-device'});
 assert.equal(r.audit.clientAt,5555);assert.equal(r.audit.deviceId,'retry-device');
 const again=await call('retry-receipt-replay',c.users.failure,{client_time:6666,device_id:'late-device'});assert.deepEqual(again.audit,r.audit);
 }else if(phase==='revoked'){await call('previously-valid-session-revoked',a,{},401,'invalid_session');}
 else if(phase==='removed'){await call('removed-session-rejected',a,{},401,'invalid_session');}
 else throw Error('unknown phase');
 evidence.pass=true;
}finally{evidence.finishedAt=new Date().toISOString();fs.writeFileSync(out,JSON.stringify(evidence,null,2));}
console.log('PASS '+phase+': '+evidence.checks.length+' actual HTTP checks');
