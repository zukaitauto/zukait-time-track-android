import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';

const run=promisify(execFile);
const key=process.env.ZUKAIT_B8_TEST_KEY;
const session=process.env.ZUKAIT_B8_TEST_EMPLOYEE;
const enemy=process.env.ZUKAIT_B8_TEST_OTHER_EMPLOYEE;
const device=process.env.ZUKAIT_B8_TEST_DEVICE_SESSION;
assert.equal(process.env.ZUKAIT_OPERATIONAL_QA_OPT_IN,'1','Explicit isolated QA opt-in required');
assert.ok(device && device!==session,'Independent device token required');
assert.ok(key && session && enemy,'QA employee fixture credentials are required');
const scope='https://omqgkqknbdcnotabffek.supabase.co/functions/v1/workshop-api-job-save-archive-qa';
const suffix=process.env.ZUKAIT_B8_RUN_SUFFIX;
assert.match(suffix ?? '', /^[0-9]+-[0-9]+$/);
const employee='qa-b1-emp-b8-direct-http-'+suffix;
const assignment='qa-b1-assignment-b8-direct-http-'+suffix;
const job='qa-b1-job-b8-direct-http-'+suffix;
const observations=[];
let identityEpoch=Number(process.env.ZUKAIT_QA_IDENTITY_EPOCH);
assert.ok(Number.isSafeInteger(identityEpoch)&&identityEpoch>=0,'Verified QA identity epoch required');

async function call(command,token=session) {
  const input=JSON.stringify({...command,jobIdentityEpoch:identityEpoch});
  const {stdout}=await run('curl',['--silent','--show-error','--max-time','20',
    '--header','apikey: '+key,'--header','Content-Type: application/json',
    '--header','x-zukait-session: '+token,'--data',input,
    '--write-out','\n%{http_code} %{time_total} %{size_download}',scope]);
  const offset=stdout.lastIndexOf('\n');
  const [status,seconds,bytes]=stdout.slice(offset+1).trim().split(' ').map(Number);
  const data=JSON.parse(stdout.slice(0,offset));
  if(command.action==='employee_time_action') observations.push({
    operation:command.event_type, status, ms:Math.round(seconds*1000),
    requestBytes:Buffer.byteLength(input), responseBytes:bytes, duplicate:data.duplicate??false
  });
  return {status,data};
}

const initial=await call({action:'load'});
assert.equal(initial.status,200);
assert.ok(initial.data.data.assign.some(a=>a.id===assignment));
assert.ok(initial.data.data.users.every(u=>u.id===employee));
const forbidden=await call({action:'save'});
assert.equal(forbidden.status,403);

const dom=new JSDOM('<!doctype html><body></body>',{url:'https://b8-timer.invalid',runScripts:'outside-only'});
const w=dom.window;
const lostReplies=new Set(['START','PAUSE','FINISH']);
let failBeforeSend=true;
let preSendFailures=0;
w.me={id:employee,role:'Employee'};
w.state=initial.data.data;
w.users=w.state.users;
w.KEY='b8_test_only';
w.render=()=>{};
w.zukaitAuth={getToken:()=>session};
w.fetch=async (url,options)=>{
  assert.match(url,/\/functions\/v1\/workshop-api$/);
  assert.equal(options.headers['x-zukait-session'],session);
  const command=JSON.parse(options.body);
  if(command.action==='employee_time_action' && failBeforeSend){
    failBeforeSend=false;preSendFailures++;
    throw new Error('Injected connection loss before transmission');
  }
  const {status,data}=await call(command);
  if (command.action==='employee_time_action' && status===200 && lostReplies.has(command.event_type)) {
    lostReplies.delete(command.event_type);
    throw new Error('Injected lost response after commit');
  }
  return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
};
w.eval(readFileSync('app/src/main/assets/cloud_sync.js','utf8'));
const start={event_type:'START',job,assignment_id:assignment,action_id:'b8-direct-http-start-'+suffix,
  new_session_id:'direct-http-start-'+suffix,client_time:Date.now(),device_id:'QA'};
try{
  let first;
  try { first=await w.zukaitCloud.employeeTimeAction(start); } catch(error) {
    assert.equal(preSendFailures,1);
    first=await w.zukaitCloud.employeeTimeAction(start);
  }
  assert.equal(preSendFailures,1);
  assert.equal(first.duplicate,true);
  assert.equal(first.audit.id,start.action_id);
  assert.equal(first.status,'Working');
  assert.ok(w.state.sessions.some(s=>s.id===first.session.id && s.start===first.session.start));
  const action=(type,id,sessionId)=>({...start,event_type:type,action_id:id,session_id:sessionId});
  const deny=await call({action:'employee_time_action',...action('PAUSE','b8-direct-http-foreign-'+suffix,first.session.id)},enemy);
  assert.equal(deny.status,409);
  const paused=await w.zukaitCloud.employeeTimeAction(action('PAUSE','b8-direct-http-pause-'+suffix,first.session.id));
  assert.equal(paused.status,'Paused');
  assert.equal(paused.duplicate,true);
  const resumed=await w.zukaitCloud.employeeTimeAction({...start,action_id:'b8-direct-http-resume-'+suffix,new_session_id:'direct-http-resume-'+suffix});
  assert.notEqual(resumed.session.id,first.session.id);
  const finished=await w.zukaitCloud.employeeTimeAction(action('FINISH','b8-direct-http-finish-'+suffix,resumed.session.id));
  assert.equal(finished.duplicate,true);
  assert.equal(finished.assignment.completed,true);
  assert.equal(finished.status,'Available');
  for (const old of [start,action('PAUSE','b8-direct-http-pause-'+suffix,first.session.id),action('FINISH','b8-direct-http-finish-'+suffix,resumed.session.id)]) {
    const replay=await call({action:'employee_time_action',...old});
    assert.equal(replay.status,200);
    assert.equal(replay.data.duplicate,true);
    assert.equal(replay.data.audit.id,old.action_id);
    assert.equal(replay.data.status,'Available');
    assert.equal(replay.data.server_revision,finished.server_revision);
    assert.equal(replay.data.live_row.state_revision,finished.server_revision);
  }
  const loaded=await call({action:'load'});
  assert.equal(loaded.status,200);
  assert.equal(loaded.data.data.sessions.length,2);
  assert.equal(loaded.data.revision,finished.server_revision);
  assert.equal((await call({action:'live_status'})).data.rows[0].status,'Available');
  const waiting={...start,job:'ID001',assignment_id:'qa-b1-assignment-b8-wait-'+suffix,action_id:'b8-wait-start-'+suffix,new_session_id:'wait-'+suffix,client_time:Date.now()};
  const wait=await call({action:'employee_time_action',...waiting});
  assert.equal(wait.status,200,JSON.stringify({code:wait.data.code}));
  assert.equal(wait.data.status,'ID001');
  assert.equal((await call({action:'live_status'})).data.rows[0].status,'ID001');
  const retry=await call({action:'employee_time_action',...waiting});
  assert.equal(retry.status,200);
  assert.equal(retry.data.duplicate,true);
  const stop={...waiting,event_type:'STOP_ID001',action_id:'b8-wait-stop-'+suffix,session_id:wait.data.session.id};
  const stopped=await call({action:'employee_time_action',...stop});
  assert.equal(stopped.status,200,JSON.stringify({code:stopped.data.code}));
  assert.equal(stopped.data.status,'Available');
  const stopRetry=await call({action:'employee_time_action',...stop});
  assert.equal(stopRetry.status,200);
  assert.equal(stopRetry.data.duplicate,true);
  const afterWait=await call({action:'load'});
  assert.equal(afterWait.status,200);
  assert.equal(afterWait.data.data.sessions.length,3);
  assert.ok(afterWait.data.data.sessions.every(s=>s.end!=null));
  assert.equal((await call({action:'live_status'})).data.rows[0].status,'Available');
  const wait2={...waiting,assignment_id:'qa-b1-assignment-b8-wait2-'+suffix,action_id:'b8-wait2-start-'+suffix,new_session_id:'wait2-'+suffix,client_time:Date.now()};
  // The first waiting assignment is now closed. Create the next through the
  // isolated fixture helper, never through an employee's unrestricted save.
  assert.ok(process.env.ZUKAIT_QA_WAIT_FIXTURE_HELPER,'QA fixture helper required');
  await run('bash',[process.env.ZUKAIT_QA_WAIT_FIXTURE_HELPER,suffix]);
  const activeWait=await call({action:'employee_time_action',...wait2});
  assert.equal(activeWait.status,200,JSON.stringify({code:activeWait.data.code}));
  assert.equal(activeWait.data.status,'ID001');
  const nextJob={...start,job:job+'-next',assignment_id:assignment+'-next',action_id:'b8-next-start-'+suffix,new_session_id:'next-'+suffix,client_time:Date.now()};
  const transition=await call({action:'employee_time_action',...nextJob});
  assert.equal(transition.status,200,JSON.stringify({code:transition.data.code}));
  assert.equal(transition.data.status,'Working');
  const closed=transition.data.closed_sessions.find(s=>s.id===activeWait.data.session.id);
  assert.ok(closed);
  assert.equal(closed.end,transition.data.session.start);
  assert.ok(transition.data.closed_assignments.some(a=>a.id===wait2.assignment_id&&a.completed===true));
  const readTransition=await call({action:'load'});
  assert.equal(readTransition.status,200);
  assert.equal(readTransition.data.data.sessions.filter(s=>s.end==null).length,1);
  const nextFinish=await call({action:'employee_time_action',...nextJob,event_type:'FINISH',action_id:'b8-next-finish-'+suffix,session_id:transition.data.session.id});
  assert.equal(nextFinish.status,200);
  assert.equal(nextFinish.data.status,'Available');
  const otherJob=job+'-other', otherAssignment=assignment+'-other';
  const parallelA={...start,job:job+'-race',assignment_id:assignment+'-race',action_id:'b8-race-a-'+suffix,new_session_id:'race-a-'+suffix,client_time:Date.now()};
  const parallelB={...parallelA,job:otherJob,assignment_id:otherAssignment,action_id:'b8-race-b-'+suffix,new_session_id:'race-b-'+suffix};
  const send=(c,t=session)=>call({action:'employee_time_action',...c},t);
  const [a,b]=await Promise.all([send(parallelA),send(parallelB,enemy)]);
  assert.equal(a.status,200);assert.equal(b.status,200);
  const [ra,rb]=await Promise.all([send(parallelA),send(parallelA,device)]);
  for(const replay of [ra,rb]) {assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);assert.equal(replay.data.session.id,a.data.session.id);}
  const conflicting={...parallelA,action_id:'b8-race-conflict-'+suffix,new_session_id:'race-conflict-'+suffix};
  const conflictResult=await send(conflicting,device);
  assert.ok([200,409].includes(conflictResult.status));
  if(conflictResult.status===200) assert.equal(conflictResult.data.session.id,a.data.session.id);
  const [la,lb]=await Promise.all([call({action:'load'}),call({action:'load'},enemy)]);
  assert.equal(la.status,200);assert.equal(lb.status,200);
  assert.equal(la.data.data.sessions.filter(s=>s.end==null).length,1);
  assert.equal(lb.data.data.sessions.filter(s=>s.end==null).length,1);
  assert.ok(la.data.data.sessions.every(s=>s.emp===employee));
  assert.ok(lb.data.data.sessions.every(s=>s.emp===('qa-b1-emp-b8-direct-http-other-'+suffix)));
  const pauseRace=(c,id)=>({...c,event_type:'PAUSE',action_id:c.action_id+'-pause',session_id:id});
  const [pa,pb]=await Promise.all([send(pauseRace(parallelA,a.data.session.id)),send(pauseRace(parallelB,b.data.session.id),enemy)]);
  assert.equal(pa.status,200);assert.equal(pb.status,200);
  assert.equal(pa.data.status,'Paused');assert.equal(pb.data.status,'Paused');
  const resumeRace=c=>({...c,action_id:c.action_id+'-resume',new_session_id:c.new_session_id+'-resume',client_time:Date.now()});
  const resumeA=resumeRace(parallelA);
  const rival={...resumeA,action_id:resumeA.action_id+'-device',new_session_id:resumeA.new_session_id+'-device',device_id:'QA-device-2'};
  const [one,two,bb]=await Promise.all([send(resumeA),send(rival,device),send(resumeRace(parallelB),enemy)]);
  assert.ok([one.status,two.status].every(status=>[200,409].includes(status)));
  assert.ok(one.status===200||two.status===200);
  if(one.status===200&&two.status===200) assert.equal(one.data.session.id,two.data.session.id);
  const aa=one.status===200?one:two;
  const deviceRead=await call({action:'load'},device);
  assert.equal(deviceRead.status,200);
  assert.equal(deviceRead.data.data.sessions.filter(s=>s.end==null).length,1);
  assert.ok(deviceRead.data.data.sessions.some(s=>s.id===aa.data.session.id&&s.end==null));
  const originalRead=await call({action:'load'},session);
  assert.equal(originalRead.status,200);
  assert.deepEqual(originalRead.data.data.sessions.filter(s=>s.end==null).map(s=>s.id),[aa.data.session.id]);
  assert.equal(originalRead.data.revision,deviceRead.data.revision);
  const activeRows=await Promise.all([call({action:'live_status'},session),call({action:'live_status'},device)]);
  for(const row of activeRows){assert.equal(row.status,200);assert.equal(row.data.rows[0].status,'Working');assert.equal(row.data.rows[0].session_id,aa.data.session.id);}
  const winningCommand=one.status===200?resumeA:rival;
  const winningReplay=await send(winningCommand,device);
  assert.equal(winningReplay.status,200);
  assert.equal(winningReplay.data.duplicate,true);
  assert.equal(winningReplay.data.audit.id,winningCommand.action_id);
  assert.equal(winningReplay.data.session.id,aa.data.session.id);
  console.log('PASS both device readbacks and winning Resume receipt replay');
  assert.equal(aa.status,200);assert.equal(bb.status,200);
  assert.equal(aa.data.status,'Working');assert.equal(bb.data.status,'Working');
  assert.notEqual(aa.data.session.id,a.data.session.id);assert.notEqual(bb.data.session.id,b.data.session.id);
  const finishRace=(c,id)=>({...c,event_type:'FINISH',action_id:c.action_id+'-finish',session_id:id});
  const [fa,fb]=await Promise.all([send(finishRace(parallelA,aa.data.session.id)),send(finishRace(parallelB,bb.data.session.id),enemy)]);
  assert.equal(fa.status,200);assert.equal(fb.status,200);
  assert.equal(fa.data.status,'Available');assert.equal(fb.data.status,'Available');
  // Exercise the actual employee journal handler across fresh browser contexts.
  const source=readFileSync('app/src/main/assets/v74_updates.js','utf8');
  const begin=source.indexOf('/* V300 SERVER-AUTHORITATIVE EMPLOYEE TIME CONTROLS');
  const end=source.indexOf('/* EMPLOYEE OCEAN TIMER',begin);
  assert.ok(begin>=0&&end>begin);
  const journalKey='zukait_employee_time_pending_v1:'+employee;
  const journal=new Map();
  const commands=[];
  let browser;
  function reopen(actor=employee,transport=async()=>{throw Error('NETWORK')},data={assign:[],sessions:[]}){
    browser?.window.close();
    browser=new JSDOM('<!doctype html><body><div id="employeeView"></div></body>',{url:'https://b8-reopen.invalid',runScripts:'outside-only'});
    const win=browser.window;
    Object.defineProperty(win,'localStorage',{value:{getItem:k=>journal.get(k)??null,setItem:(k,v)=>journal.set(k,String(v)),removeItem:k=>journal.delete(k)}});
    win.me={id:actor,role:'Employee'};
    win.state=data;
    win.activeSession=emp=>data.sessions.find(x=>x.emp===emp&&x.end==null)||null;
    win.render=()=>{};
    win.closeModal=()=>{};
    win.v74Msg=(message,title)=>({message,title});
    win.zukaitCloud={employeeTimeAction:async command=>{commands.push(JSON.parse(JSON.stringify(command)));return transport(command)},pull:async()=>true,pullLiveStatus:async()=>true};
    win.eval(source.slice(begin,end));
    return win;
  }
  try{
    // Use the actual Start control to create a durable command before transmission.
    let win=reopen(employee,async()=>{throw Error('NETWORK')},{assign:[{id:assignment,emp:employee,job,completed:false}],sessions:[]});
    await win.start(job);
    const original=JSON.parse(journal.get(journalKey)).command;
    assert.equal(original.event_type,'START');
    assert.ok(original.action_id&&original.client_time);
    const before=commands.length;
    win=reopen(employee+'-foreign');
    await win.zukaitEmployeeTimeAuthority.recoverPending();
    assert.equal(commands.length,before,'account switch must not replay original journal');
    assert.ok(journal.has(journalKey));
    win=reopen();
    await win.zukaitEmployeeTimeAuthority.recoverPending();
    assert.deepEqual(commands.at(-1),original);
    assert.deepEqual(JSON.parse(journal.get(journalKey)).command,original);
    win=reopen(employee,async c=>({ok:true,audit:{confirmed:true,id:c.action_id,emp:employee,type:c.event_type}}));
    await win.zukaitEmployeeTimeAuthority.recoverPending();
    assert.deepEqual(commands.at(-1),original);
    assert.equal(journal.has(journalKey),false);
    const count=commands.length;
    win=reopen();
    await win.zukaitEmployeeTimeAuthority.recoverPending();
    assert.equal(commands.length,count);
    for(const [type,control] of [['PAUSE','v74Pause'],['FINISH','v74Finish']]){
      const active={id:'browser-session',emp:employee,job,assignmentId:assignment,end:null};
      win=reopen(employee,async()=>{throw Error('NETWORK')},{assign:[],sessions:[active]});
      await win[control]();
      const pending=JSON.parse(journal.get(journalKey)).command;
      assert.equal(pending.event_type,type);
      win=reopen(employee,async c=>({ok:true,audit:{confirmed:true,id:c.action_id,emp:employee,type:c.event_type}}));
      await win.zukaitEmployeeTimeAuthority.recoverPending();
      assert.deepEqual(commands.at(-1),pending);
      assert.equal(journal.has(journalKey),false);
    }
    // Reopen against real QA receipts for the already committed isolated commands.
    for(const [command,expectedSession] of [
      [start,first.session.id],
      [action('PAUSE','b8-direct-http-pause-'+suffix,first.session.id),first.session.id],
      [action('FINISH','b8-direct-http-finish-'+suffix,resumed.session.id),resumed.session.id]
    ]){
      journal.set(journalKey,JSON.stringify({actor:employee,command,label:'Recover '+command.event_type}));
      win=reopen(employee,async c=>{
        const result=await send(c);
        assert.equal(result.status,200);
        assert.equal(result.data.duplicate,true);
        assert.equal(result.data.audit.id,command.action_id);
        assert.equal(result.data.session.id,expectedSession);
        throw Error('NETWORK');
      });
      await win.zukaitEmployeeTimeAuthority.recoverPending();
      assert.deepEqual(JSON.parse(journal.get(journalKey)).command,command);
      win=reopen(employee,async c=>{
        const result=await send(c);
        assert.equal(result.status,200);
        assert.equal(result.data.duplicate,true);
        assert.equal(result.data.audit.id,command.action_id);
        return result.data;
      });
      await win.zukaitEmployeeTimeAuthority.recoverPending();
      assert.deepEqual(commands.at(-1),command);
      assert.equal(journal.has(journalKey),false);
    }
    console.log('PASS actual journal recovery against hosted QA duplicate receipts after simulated reopening');
    // An obsolete, never-committed START must be archived only on authoritative completion evidence.
    const obsolete={...start,action_id:'b8-obsolete-'+suffix,new_session_id:'obsolete-'+suffix};
    const actualLoad=await call({action:'load'});
    assert.equal(actualLoad.status,200);
    assert.ok(actualLoad.data.data.assign.some(a=>a.id===assignment&&a.completed===true));
    journal.set(journalKey,JSON.stringify({actor:employee,command:obsolete,label:'Starting '+job}));
    win=reopen(employee,async()=>{const e=Error('job_identity_stale');e.code='job_identity_stale';throw e});
    const cloudSource=readFileSync('app/src/main/assets/cloud_sync.js','utf8');
    const inspectStart=cloudSource.indexOf('  async function inspectObsoleteEmployeeStart(');
    const inspectEnd=cloudSource.indexOf('  async function timeManagement(',inspectStart);
    assert.ok(inspectStart>=0&&inspectEnd>inspectStart);
    win.sessionEpoch=1;win.sessionToken=()=>session;win.stale=()=>false;
    win.cloudRevision=actualLoad.data.revision;
    win.api=async payload=>{assert.equal(payload.action,'load');return (await call(payload)).data};
    win.zukaitCloud.inspectObsoleteEmployeeStart=win.eval('('+cloudSource.slice(inspectStart,inspectEnd).trim()+')');
    await win.zukaitEmployeeTimeAuthority.recoverPending();
    assert.equal(journal.has(journalKey),false);
    const archived=JSON.parse(journal.get('zukait_employee_time_resolved_v1:'+employee+':'+obsolete.action_id));
    assert.deepEqual(archived.original.command,obsolete);
    assert.equal(archived.evidence.kind,'completed_assignment');
    const afterObsolete=await call({action:'load'});
    assert.equal(afterObsolete.data.revision,actualLoad.data.revision);
    console.log('PASS obsolete START archived using actual QA assignment readback and existing recovery handler');
    console.log('PASS simulated browser reopening: actual employee controls and journal handler, original command, account isolation, repeated reopening');
  }finally{browser?.window.close();}
  // Check complete isolated employee histories, including ID001 handoff periods.
  for(const [token,owner,expected] of [[session,employee,7],[device,employee,7],[enemy,'qa-b1-emp-b8-direct-http-other-'+suffix,2]]){
    const read=await call({action:'load'},token);
    assert.equal(read.status,200);
    const rows=read.data.data.sessions;
    assert.equal(rows.length,expected);
    assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
    assert.ok(rows.every(x=>x.emp===owner&&x.end!=null&&Number(x.end)>=Number(x.start)));
    const sorted=rows.slice().sort((a,b)=>Number(a.start)-Number(b.start)||Number(a.end)-Number(b.end));
    for(let i=1;i<sorted.length;i++)assert.ok(Number(sorted[i-1].end)<=Number(sorted[i].start),'overlapping periods');
    assert.equal((await call({action:'live_status'},token)).data.rows[0].status,'Available');
  }
  console.log('PASS all isolated employee histories: expected session counts, ownership, no overlaps, no open periods');
  console.log(JSON.stringify(observations));
  console.log('Hosted direct Employee timer passed Start, lost reply replay, Pause, Resume, Finish, owner isolation and scoped readback.');
} finally {
  dom.window.close();
}
