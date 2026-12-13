// A.3.15.2: QA-only full employee lifecycle. Resume is a second START.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
const ref='omqgkqknbdcnotabffek';
const url=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&/^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(url.hostname)&&url.username==='postgres.'+ref&&url.pathname==='/postgres');
url.searchParams.set('sslmode','require');url.searchParams.set('uselibpqcompat','true');
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const id='a315-'+randomUUID(),token=randomBytes(32).toString('hex'),job='QA'+randomBytes(8).toString('hex').toUpperCase(),aid=id+'-assignment',s1=id+'-first',s2=id+'-resumed';
let connected=false,fixture=false,epoch;
const read=async()=> (await db.query("select revision,data from public.workshop_state where id='main'")).rows[0];
async function request(payload){
 const r=await fetch('https://'+ref+'.supabase.co/functions/v1/workshop-api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),headers:{'content-type':'application/json',apikey:'sb_publishable_DBp6FI8Z4ThAq_4LXrZXSg_Xw2uPPgO','x-zukait-session':token},body:JSON.stringify({...payload,...(epoch?{jobIdentityEpoch:epoch}:{})})});
 const body=await r.json();assert.equal(r.status,200,JSON.stringify({code:body.code}));assert.equal(body.ok,true);return body;
}
async function perform(type,sid,label){
 const cmd={action:'employee_time_action',event_type:type,action_id:id+'-'+label,job,assignment_id:aid,client_time:Date.now(),...(type==='START'?{new_session_id:sid}:{session_id:sid})};
 const before=await read(),receipt=await request(cmd);
 assert.equal(receipt.audit.confirmed,true);assert.equal(receipt.audit.type,type);assert.equal(receipt.audit.emp,id);assert.equal(receipt.audit.job,job);assert.equal(receipt.audit.assignmentId,aid);assert.equal(receipt.audit.sessionId,sid);
 assert.ok(Number(receipt.server_revision)>Number(before.revision));
 const replay=await request(cmd);assert.equal(replay.duplicate,true);assert.deepEqual(replay.audit,receipt.audit);
 const saved=await read();
 assert.equal(saved.data.employeeTimeActionAudit.filter(x=>x.id===cmd.action_id).length,1);
 assert.equal(saved.data.sessions.filter(x=>x.id===sid).length,1);
 assert.deepEqual(saved.data.jobEdits,before.data.jobEdits);
 assert.deepEqual(saved.data.jobEditArchive,before.data.jobEditArchive);
 return saved.data;
}
try{
 await db.connect();connected=true;
 await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'Lifecycle QA','Employee','QA','!','!',true,false)",[id]);
 await db.query('insert into public.staff_sessions(user_id,token_hash) values($1,$2)',[id,createHash('sha256').update(token).digest('hex')]);
 await db.query('begin');
 try{
  await db.query('insert into public.workshop_job_numbers(stable_job,current_number) values($1,$1)',[job]);
  await db.query('insert into public.workshop_job_number_aliases(number,stable_job) values(public.zukait_job_number_key($1),$1)',[job]);
  const items=[{no:job,vehicle:'Synthetic QA lifecycle',jobType:'CASH',status:'Open',createdAt:Date.now(),editRevision:0},{id,role:'Employee',name:'Lifecycle QA',department:'QA',active:true},{id:aid,job,emp:id,suggested:60,assignedAt:Date.now(),completed:false,rework:false}];
  await db.query("update public.workshop_state set data=jsonb_set(jsonb_set(jsonb_set(data,'{jobs}',coalesce(data->'jobs','[]')||jsonb_build_array($1::jsonb)),'{users}',coalesce(data->'users','[]')||jsonb_build_array($2::jsonb)),'{assign}',coalesce(data->'assign','[]')||jsonb_build_array($3::jsonb)),revision=revision+1 where id='main'",items.map(x=>JSON.stringify(x)));
  await db.query('commit');fixture=true;
 }catch(e){await db.query('rollback');throw e}
 epoch=Number((await request({action:'revision'})).job_identity?.epoch);assert.ok(Number.isSafeInteger(epoch)&&epoch>0);
 let d=await perform('START',s1,'start');
 let first=d.sessions.find(x=>x.id===s1);assert.equal(first.end,null);assert.equal(first.serverAuthoritative,true);assert.equal(d.assign.find(x=>x.id===aid).completed,false);
 console.log('PASS authenticated START, duplicate receipt, single session and history preservation');
 d=await perform('PAUSE',s1,'pause');
 first=d.sessions.find(x=>x.id===s1);assert.equal(first.paused,true);assert.ok(Number(first.end)>=Number(first.start));
 d=await perform('START',s2,'resume');
 const resumed=d.sessions.find(x=>x.id===s2);assert.equal(resumed.end,null);assert.ok(Number(resumed.start)>=Number(first.end));assert.deepEqual(d.sessions.find(x=>x.id===s1),first);
 assert.equal(d.sessions.filter(x=>x.emp===id&&x.end==null).length,1);
 console.log('PASS authenticated RESUME via START, original session preserved, no overlapping timer');
 d=await perform('FINISH',s2,'finish');
 const finished=d.sessions.find(x=>x.id===s2);assert.equal(finished.finished,true);assert.ok(Number(finished.end)>=Number(finished.start));
 assert.equal(d.assign.find(x=>x.id===aid).completed,true);assert.equal(d.jobs.find(x=>x.no===job).status,'Completed');
 assert.equal(d.sessions.filter(x=>x.emp===id&&x.end==null).length,0);
 assert.deepEqual(d.sessions.find(x=>x.id===s1),first);
 console.log('PASS authenticated FINISH, assignment and Job Card completion, duplicate protection and history preservation');
}catch(e){console.error('FAIL '+String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1}
finally{
 if(connected){
  try{
   if(fixture){
    await db.query('begin');
    try{
     const d=(await db.query("select data from public.workshop_state where id='main' for update")).rows[0].data;
     for(const k of ['jobs','users','assign','sessions','employeeTimeActionAudit']){
      if(Array.isArray(d[k]))d[k]=d[k].filter(x=>k==='jobs'?x.no!==job:k==='users'?x.id!==id:x.emp!==id);
     }
     if(d.lastActions)delete d.lastActions[id];
     await db.query("update public.workshop_state set data=$1::jsonb,revision=revision+1 where id='main'",[JSON.stringify(d)]);
     await db.query('delete from public.workshop_job_number_aliases where stable_job=$1',[job]);
     await db.query('delete from public.workshop_job_numbers where stable_job=$1',[job]);
     await db.query('commit');
    }catch(e){await db.query('rollback');throw e}
   }
  }catch(e){console.error('FAIL cleanup '+e.message);process.exitCode=1}
  finally{try{await db.query('delete from public.staff_sessions where user_id=$1',[id]);await db.query('delete from public.staff_credentials where user_id=$1',[id])}finally{await db.end()}}
 }
}
