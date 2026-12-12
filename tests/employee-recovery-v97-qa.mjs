import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
const ref='omqgkqknbdcnotabffek';
const url=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&/^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(url.hostname)&&url.username==='postgres.'+ref&&url.pathname==='/postgres');
url.searchParams.set('sslmode','require');
url.searchParams.set('uselibpqcompat','true');
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const id='recovery-qa-'+randomUUID(), token=randomBytes(32).toString('hex');
async function request(payload,session=token){
 const r=await fetch('https://'+ref+'.supabase.co/functions/v1/workshop-api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',apikey:'sb_publishable_DBp6FI8Z4ThAq_4LXrZXSg_Xw2uPPgO','x-zukait-session':session},body:JSON.stringify(payload)});
 return {status:r.status,body:await r.json()};
}
let connected=false;
try{
 await db.connect();connected=true;
 await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'Recovery QA','Employee','QA','!','!',true,false)",[id]);
 await db.query('insert into public.staff_sessions(user_id,token_hash) values($1,$2)',[id,createHash('sha256').update(token).digest('hex')]);
 const invalid=await request({action:'revision'},'invalid-recovery-qa');
 assert.equal(invalid.status,401);
 const revision=await request({action:'revision'});
 assert.equal(revision.status,200);
 assert.equal(revision.body.ok,true);
 console.log('PASS authenticated employee revision and invalid session rejection');
 const epoch=Number(revision.body.job_identity?.epoch);
 assert.ok(Number.isSafeInteger(epoch)&&epoch>0,'Identity epoch required');
 const job=(await db.query(`select n.current_number as public_no,n.stable_job as stable_no from public.workshop_state w cross join lateral jsonb_array_elements(w.data->'jobs') j join public.workshop_job_numbers n on n.stable_job=j->>'no' where w.id='main' and (j->>'vehicle' ilike '%QA%' or n.current_number ilike 'QA%') and upper(coalesce(j->>'status','')) not in ('CANCELLED','ARCHIVED','DELETED','DELIVERED') limit 1`)).rows[0];
 assert.ok(job,'Existing synthetic QA job required');
 const assignment=id+'-assignment',session=id+'-session',action=id+'-pause',start=Date.now()-60000,at=start+30000;
 const fixture=await db.query(`update public.workshop_state set data=jsonb_set(jsonb_set(data,'{assign}',coalesce(data->'assign','[]'::jsonb)||jsonb_build_array($1::jsonb)),'{sessions}',coalesce(data->'sessions','[]'::jsonb)||jsonb_build_array($2::jsonb)),revision=revision+1 where id='main'`,[JSON.stringify({id:assignment,emp:id,job:job.stable_no,assignedAt:start,completed:false}),JSON.stringify({id:session,emp:id,job:job.stable_no,assignmentId:assignment,start,end:null,paused:false,finished:false})]);
 assert.equal(fixture.rowCount,1);
 try{
 const command={action:'employee_time_action',event_type:'PAUSE',action_id:action,job:job.public_no,assignment_id:assignment,session_id:session,client_time:at,jobIdentityEpoch:epoch-1};
 const denied=await request({...command,session_id:session+'-wrong'});
 assert.equal(denied.status,409);
 const wrongAssignment=await request({...command,assignment_id:assignment+'-wrong'});
 assert.equal(wrongAssignment.status,409);
 const future=await request({...command,client_time:Date.now()+600000});
 assert.equal(future.status,409);
 const paused=await request(command);
 assert.equal(paused.status,200,JSON.stringify({code:paused.body.code}));
 assert.equal(paused.body.ok,true);
 const replay=await request(command);
 assert.equal(replay.status,200);
 assert.equal(replay.body.duplicate,true);
 const saved=(await db.query(`select (select x from jsonb_array_elements(data->'sessions') x where x->>'id'=$1) session,(select count(*)::int from jsonb_array_elements(data->'employeeTimeActionAudit') x where x->>'id'=$2) receipts from public.workshop_state where id='main'`,[session,action])).rows[0];
 assert.equal(Number(saved.session.end),at);
 assert.equal(saved.session.paused,true);
 assert.equal(saved.receipts,1);
 console.log('PASS stale PAUSE, original timestamp, invalid session, duplicate HTTP and single audit');
 }finally{
 await db.query(`update public.workshop_state set data=jsonb_set(jsonb_set(jsonb_set(jsonb_set(data,'{assign}',(select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(data->'assign') x where x->>'id' is distinct from $1)),'{sessions}',(select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(data->'sessions') x where x->>'id' is distinct from $2)),'{employeeTimeActionAudit}',(select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(coalesce(data->'employeeTimeActionAudit','[]'::jsonb)) x where x->>'id' is distinct from $3)),'{lastActions}',coalesce(data->'lastActions','{}'::jsonb)-$4),revision=revision+1 where id='main'`,[assignment,session,action,id]);
 }
 const {readFileSync}=await import('node:fs');
 const source=readFileSync('app/src/main/assets/cloud_sync.js','utf8');
 const begin=source.indexOf('        if(stale(epoch))throw Error(\'STALE_SESSION\');\n        const confirmed=r.audit;');
 const end=source.indexOf('        // A mutation receipt',begin);
 assert.ok(begin>=0&&end>begin);
 const validate=new Function('r','payload','actorId','stale','epoch',source.slice(begin,end)+'return receiptRevision;');
 const payload={action_id:'a',event_type:'PAUSE',job:'QA1',assignment_id:'b',session_id:'c'};
 const receipt={server_revision:10,audit:{confirmed:true,emp:'e',id:'a',type:'PAUSE',job:'QA1',assignmentId:'b',sessionId:'c'}};
 assert.equal(validate(receipt,payload,'e',()=>false,1),10);
 for(const [key,value] of Object.entries({confirmed:false,emp:'wrong',id:'wrong',type:'START',job:'wrong',assignmentId:'wrong',sessionId:'wrong'})){
  assert.throws(()=>validate({...receipt,audit:{...receipt.audit,[key]:value}},payload,'e',()=>false,1),/RECEIPT_UNCONFIRMED/);
 }
 assert.throws(()=>validate({...receipt,server_revision:0},payload,'e',()=>false,1),/RECEIPT_UNCONFIRMED/);
 assert.throws(()=>validate(receipt,payload,'e',()=>true,1),/STALE_SESSION/);
 const fn=source.slice(source.indexOf('  async function employeeTimeAction(command){'),source.indexOf('  async function editSublet(command){'));
 assert.ok(fn.includes('localStorage.removeItem(PENDING_KEY)'));
 const run=new Function('response','command','removed',`
 let sessionEpoch=1,me={role:'Employee',id:'e'},dirtyGeneration=0,cloudDirty=false,cloudRevision=1,lastSyncedState={},liveStatusRevision=0;
 const navigator={onLine:true},stale=()=>false,api=async()=>response,state={},clone=x=>structuredClone(x),persistLocal=()=>{},pull=async()=>{},pullLiveStatus=async()=>{},REV_KEY='rev',DIRTY_KEY='dirty',PENDING_KEY='pending';
 const localStorage={setItem(){},removeItem(k){removed.push(k)}};
 `+fn+'return employeeTimeAction(command);');
 for(const type of ['START','PAUSE','FINISH','STOP_ID001']){
  const cmd={...payload,event_type:type,job:type==='STOP_ID001'?'ID001':payload.job};
  const good={...receipt,ok:true,audit:{...receipt.audit,type,job:cmd.job}};
  const removed=[];
  await assert.rejects(run({...good,audit:{...good.audit,id:'wrong'}},cmd,removed),/RECEIPT_UNCONFIRMED/);
  assert.deepEqual(removed,[]);
  await run(good,cmd,removed);
  assert.ok(removed.includes('pending'));
 }
 console.log('PASS actual cloud_sync employeeTimeAction: pending storage retained on invalid receipt and cleared on valid receipt for four action types; native UI NOT_RUN');
}catch(e){console.error('FAIL',String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1;}
finally{if(connected){try{await db.query('delete from public.staff_sessions where user_id=$1',[id]);await db.query('delete from public.staff_credentials where user_id=$1',[id]);}finally{await db.end();}}}
