// A.3.13: authenticated QA-only test with scoped fixture and cleanup.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {allocationToken,employeeTimeToken} from '../supabase/functions/workshop-api/time_management_rules.js';
const ref='omqgkqknbdcnotabffek',url=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&/^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(url.hostname)&&url.username==='postgres.'+ref&&url.pathname==='/postgres');
url.searchParams.set('sslmode','require');url.searchParams.set('uselibpqcompat','true');
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const tag='a313-'+randomUUID(),job='QA'+randomBytes(8).toString('hex').toUpperCase(),ids=['Supervisor','Manager','Employee','Employee'].map((role,i)=>({role,id:tag+'-'+i,token:randomBytes(32).toString('hex')}));
const [sup,mgr,emp,emp2]=ids, aid=tag+'-assignment',sid=tag+'-session',start=Date.now()-120000;
const state=async()=> (await db.query("select revision,data from public.workshop_state where id='main'")).rows[0];
let epoch,fixture=false,connected=false,failures=0;
async function req(actor,payload){
 const r=await fetch('https://'+ref+'.supabase.co/functions/v1/workshop-api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),headers:{'content-type':'application/json',apikey:'sb_publishable_DBp6FI8Z4ThAq_4LXrZXSg_Xw2uPPgO','x-zukait-session':actor.token},body:JSON.stringify({...payload,...(epoch?{jobIdentityEpoch:epoch}:{})})});
 return {status:r.status,body:await r.json()};
}
function ok(r){assert.equal(r.status,200,JSON.stringify({code:r.body.code}));assert.equal(r.body.ok,true);return r.body}
async function test(name,fn){try{await fn();console.log('PASS '+name)}catch(e){failures++;console.error('FAIL '+name+': '+String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'))}}
const command=(op,extra={})=>({action:'time_management',operation:op,requestId:'tm-'+randomUUID(),assignmentId:aid,reason:tag,...extra});
try{
 await db.connect();connected=true;
 const pre=await state();assert.ok(!pre.data.jobEditArchive,'Live compact archive requires separately reviewed fixture cleanup');
 const def=(await db.query("select pg_get_functiondef('private.normalize_job_edit_archive_candidate(jsonb,jsonb)'::regprocedure) d")).rows[0].d;
 assert.ok(def.includes("IF p_candidate->'jobEditArchive' = marker AND incoming = old_tail THEN RETURN p_candidate; END IF;"));
 for(const a of ids){
  await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,$2,$3,'QA','!','!',true,false)",[a.id,tag,a.role]);
  await db.query("insert into public.staff_sessions(user_id,token_hash) values($1,$2)",[a.id,createHash('sha256').update(a.token).digest('hex')]);
 }
 await db.query('begin');
 try{
  await db.query('insert into public.workshop_job_numbers(stable_job,current_number) values($1,$1)',[job]);
  await db.query('insert into public.workshop_job_number_aliases(number,stable_job) values(public.zukait_job_number_key($1),$1)',[job]);
  await db.query("update public.workshop_state set data=jsonb_set(jsonb_set(data,'{jobs}',coalesce(data->'jobs','[]')||jsonb_build_array($1::jsonb)),'{users}',coalesce(data->'users','[]')||$2::jsonb),revision=revision+1 where id='main'",[JSON.stringify({no:job,vehicle:'Synthetic QA',jobType:'CASH',status:'Open',createdAt:start,editRevision:0,notes:tag}),JSON.stringify(ids.map(a=>({id:a.id,name:tag,role:a.role,department:'QA',active:true})))]);
  await db.query('commit');fixture=true;
 }catch(e){await db.query('rollback');throw e}
 epoch=Number(ok(await req(sup,{action:'revision'})).job_identity?.epoch);assert.ok(epoch>0);
 const base=await state(),originalEdits=base.data.jobEdits||[];
 const row={id:aid,job,emp:emp.id,suggested:60,assignedAt:start,assignedBy:sup.id,completed:false,rework:false};
 await test('Supervisor allocation via authenticated save',async()=>{
  const loaded=ok(await req(sup,{action:'load'}));
  const data=structuredClone(loaded.data);(data.assign??=[]).push(row);
  ok(await req(sup,{action:'save',expected_revision:Number(loaded.revision),data}));
  assert.equal((await state()).data.assign.find(x=>x.id===aid)?.suggested,60);
 });
 let add;
 await test('Supervisor allocated-time correction',async()=>{
  add=command('ADD',{minutes:10,expectedSource:allocationToken(row)});
  ok(await req(sup,add));assert.equal((await state()).data.assign.find(x=>x.id===aid)?.suggested,70);
 });
 await test('Duplicate request and stale allocation rejection',async()=>{
  assert.equal(ok(await req(sup,add)).duplicate,true);
  const stale=await req(sup,{...add,requestId:'tm-'+randomUUID()});
  assert.equal(stale.status,409);assert.equal(stale.body.code,'time_allocation_changed');
  assert.equal((await state()).data.additionalActions.filter(x=>x.id===add.requestId).length,1);
 });
 await test('Supervisor actual-time denied; Manager actual-time correction',async()=>{
  const d=(await state()).data,a=d.assign.find(x=>x.id===aid);
  const cmd=command('ADD_SESSION',{start,end:start+60000,expectedSource:allocationToken(a),expectedSessions:employeeTimeToken(d,emp.id)});
  assert.equal((await req(sup,cmd)).status,403);
  assert.equal((await req(emp,cmd)).status,403);
  ok(await req(mgr,cmd));
  assert.equal((await state()).data.sessions.find(x=>x.id===cmd.requestId+'-session')?.end,start+60000);
 });
 await test('Concurrent Supervisor saves retain both changes',async()=>{
  const a=(await state()).data.assign.find(x=>x.id===aid);
  const results=await Promise.all([req(sup,command('ADD',{minutes:5,expectedSource:allocationToken(a)})),req(sup,command('ADD',{minutes:7,expectedSource:allocationToken(a)}))]);
  assert.equal(results.filter(x=>x.status===200).length,1);assert.equal(results.filter(x=>x.status===409).length,1);
  const latest=(await state()).data.assign.find(x=>x.id===aid);
  ok(await req(sup,command('ADD',{minutes:latest.suggested===75?7:5,expectedSource:allocationToken(latest)})));
  assert.equal((await state()).data.assign.find(x=>x.id===aid).suggested,82);
 });
 await test('Manager Job Card edit and stale revision rejection',async()=>{
  const s=await state(),j=s.data.jobs.find(x=>x.no===job),a=s.data.assign.filter(x=>x.job===job&&!x.cancelled);
  const cmd={action:'manager_job_full_edit',operation:'FULL_EDIT',jobCard:job,expectedEditRevision:Number(j.editRevision||0),expectedJob:j,expectedAssignments:a.map(x=>({id:x.id,suggested:x.suggested})),allocations:a.map(x=>({id:x.id,minutes:x.suggested})),patch:{notes:tag+'-edited'},reason:tag};
  assert.equal((await req(sup,cmd)).status,403);const r=ok(await req(mgr,cmd));assert.ok(Number(r.server_revision)>Number(s.revision));
  assert.equal((await req(mgr,cmd)).status,409);
  assert.equal((await state()).data.jobs.find(x=>x.no===job).notes,tag+'-edited');
 });
 await test('Existing history preserved and Manager authenticated retrieval',async()=>{
  const loaded=ok(await req(mgr,{action:'load'}));const edits=loaded.data.jobEdits||[];
  // The database retains stable identities; the API intentionally exposes current numbers.
  const persisted=(await state()).data.jobEdits||[];
  assert.deepEqual(persisted.slice(0,originalEdits.length),originalEdits);
  const {readFileSync}=await import('node:fs');
  const source=readFileSync('supabase/functions/workshop-api/index.ts','utf8');
  const begin=source.indexOf("const key=v=>String(v??'').trim().toUpperCase();");
  const end=source.indexOf('function jobNumberChange(',begin);
  assert.ok(begin>=0&&end>begin,'Server number codec not found');
  const rows=(await db.query('select a.number,n.stable_job,n.current_number from public.workshop_job_number_aliases a join public.workshop_job_numbers n using(stable_job)')).rows;
  const codec=new Function('rows',source.slice(begin,end)+'return jobNumberCodec(rows);')(rows);
  assert.deepEqual(edits.slice(0,originalEdits.length),codec.toPublic(originalEdits));
  assert.ok(edits.some(x=>x.job===job&&x.reason===tag));
 });
 // Synthetic archive remains transaction-local. Never bypass activation assertion on shared QA.
 await test('Synthetic archive fast path and exact recovery',async()=>{
  await db.query('begin');
  try{
   const {readFileSync}=await import('node:fs');
   await db.query(readFileSync('supabase/qa/job-edits-synthetic-fixture.sql','utf8'));
   await db.query(readFileSync('supabase/qa/job-edit-archive-fast-path-regression.sql','utf8'));
  }finally{await db.query('rollback')}
 });
 console.log('NOT_RUN authenticated operations against activated compact archive: activation assertion intentionally preserved');
}catch(e){failures++;console.error('FAIL setup: '+String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'))}
finally{
 if(connected){
  try{
   if(fixture){
    await db.query('begin');
    try{
     const s=await db.query("select data from public.workshop_state where id='main' for update");
     const d=s.rows[0].data;assert.ok(!d.jobEditArchive,'Refuse cleanup after concurrent archive activation');
     // Filter only run-owned records; never restore a whole stale snapshot.
     for(const k of ['jobs','users','assign','sessions','additionalActions','suggestedEdits','corrections','jobEdits']){
      if(!Array.isArray(d[k]))continue;
      d[k]=d[k].filter(x=>!(k==='jobs'?x.no===job:k==='users'?ids.some(a=>a.id===x.id):x.job===job||x.assignmentId===aid||x.reason===tag||ids.some(a=>a.id===x.emp)));
     }
     if(d.lastActions)for(const a of ids)delete d.lastActions[a.id];
     await db.query("update public.workshop_state set data=$1::jsonb,revision=revision+1 where id='main'",[JSON.stringify(d)]);
     await db.query('delete from public.workshop_job_number_aliases where stable_job=$1',[job]);
     await db.query('delete from public.workshop_job_numbers where stable_job=$1',[job]);
     await db.query('commit');
    }catch(e){await db.query('rollback');throw e}
   }
  }catch(e){failures++;console.error('FAIL fixture cleanup: '+String(e.message))}
  finally{try{for(const a of ids){await db.query('delete from public.staff_sessions where user_id=$1',[a.id]);await db.query('delete from public.staff_credentials where user_id=$1',[a.id])}}finally{await db.end()}}
 }
}
if(failures)process.exitCode=1;
