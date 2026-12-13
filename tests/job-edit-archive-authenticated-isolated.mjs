// Real Edge handler and PostgreSQL 17; only PostgREST transport is adapted.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';
import pg from 'pg';
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGPASSWORD,'disposable_archive_only');
const db=new pg.Client();await db.connect();
let serve;
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
const one=async(sql,args=[]) => (await rows(sql,args))[0]??null;
const hash=s=>createHash('sha256').update(s).digest('hex');
const wrap=async f=>{try{return {data:await f(),error:null}}catch(e){return {data:null,error:e}}};
const admin={
 from(table){
  let fields,where,value,update,insert;
  const chain={select:s=>(fields=s,chain),eq:(k,v)=>(where=k,value=v,chain),update:v=>(update=v,chain),insert:v=>(insert=v,chain),
   single:()=>chain.maybeSingle(),
   maybeSingle:()=>wrap(async()=>{
    if(table==='workshop_backups'&&insert)return one('insert into workshop_backups(created_by,revision,data) values($1,$2,$3) returning id,created_at,revision',[insert.created_by,insert.revision,insert.data]);
    if(table==='staff_sessions'&&where==='token_hash'){
      if(update){await db.query('update staff_sessions set last_seen_at=$1 where token_hash=$2',[update.last_seen_at,value]);return null;}
      return one('select s.user_id,s.revoked_at,s.last_seen_at,to_jsonb(c) staff_credentials,(select to_jsonb(i) from public.workshop_session_job_identity(s) i) job_identity from staff_sessions s join staff_credentials c using(user_id) where s.token_hash=$1',[value]);
    }
    if(table==='workshop_state'&&where==='id')return one('select revision::integer revision,data,updated_at,updated_by from workshop_state where id=$1',[value]);
    if(table==='workshop_state_history'&&where==='revision')return one('select data from workshop_state_history where revision=$1',[value]);
    throw Error('Unexpected table operation '+table+' '+fields);
   }),
   then:(resolve,reject)=>chain.maybeSingle().then(resolve,reject)
  };return chain;
 },
 rpc:(name,args)=>wrap(async()=>{
  if(name==='zukait_job_identity_rpc')return (await one('select public.zukait_job_identity_rpc($1,$2,$3,$4) result',[args.p_name,args.p_args,args.p_epoch,args.p_write])).result;
  if(name==='zukait_job_edit_archive_prefix')return (await one('select public.zukait_job_edit_archive_prefix($1,$2) result',[args.p_snapshot_revision,args.p_prefix_count])).result;
  if(name==='zukait_commit_workshop_state_v2')return (await one('select public.zukait_commit_workshop_state_v2($1,$2,$3,$4) result',[args.p_expected_revision,args.p_data,args.p_changed_by,JSON.stringify(args.p_live)])).result;
  throw Error('Unexpected RPC '+name);
 })
};
try{
 await db.query('begin');
 // The older schema fixture omits this table. Reproduce only the columns used
 // by the real backup handler in this disposable transaction.
 await db.query('create table if not exists public.workshop_backups(id bigint generated always as identity primary key,created_at timestamptz not null default now(),created_by text not null,revision bigint not null,data jsonb not null)');
 await db.query(fs.readFileSync('supabase/qa/job-edits-synthetic-fixture.sql','utf8'));
 await db.query("insert into private.workshop_job_edit_audit_baseline(snapshot_revision,position,job_no,payload) select 999999999999003,position,payload->>'job',payload from qa_job_edits_fixture where position<=8230");
 for(const [id,role] of [['QA-ARCH-MGR','Manager'],['QA-ARCH-SUP','Supervisor'],['QA-ARCH-EMP','Employee']]){
  await db.query("insert into staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,$1,$2,'DENTING','synthetic','synthetic',true,false)",[id,role]);
  await db.query('insert into staff_sessions(token_hash,user_id) values($1,$2)',[hash(id),id]);
 }
 await db.query("alter table workshop_state disable trigger zukait_job_edit_archive_assertion");
 await db.query("update workshop_state set data=private.preview_compact_job_edit_archive(jsonb_set(data-'jobEditArchive','{jobEdits}',(select jsonb_agg(payload order by position) from qa_job_edits_fixture)),999999999999003) where id='main'");
 await db.query("alter table workshop_state enable trigger zukait_job_edit_archive_assertion");
 await db.query("update private.workshop_job_identity_control set enabled=true where singleton");
 const source=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8');
 const imports={};
 for(const match of source.matchAll(/^import\s+(?:\{([^}]+)\}\s+from\s+)?["'](\.\/[^"']+)["'];?$/gm)){
  const mod=await import(new URL('../supabase/functions/workshop-api/'+match[2],import.meta.url));
  for(const binding of (match[1]||'').split(',').map(x=>x.trim()).filter(Boolean)) {
   const [original,alias]=binding.split(/\s+as\s+/);imports[alias||original]=mod[original];
  }
 }
 vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import[^\n]*\n/gm,'')),{...imports,zukaitPaintOrderRules:globalThis.zukaitPaintOrderRules,Deno:{env:{get:k=>k==='SUPABASE_PUBLISHABLE_KEY'?'isolated-key':''},serve:f=>serve=f},createClient:()=>admin,crypto:webcrypto,TextEncoder,Response,Date,structuredClone,console});
 const call=async(token,body)=>{
  const r=await serve(new Request('https://isolated.invalid',{method:'POST',headers:{apikey:'isolated-key','x-zukait-session':token},body:JSON.stringify(body)}));
  return {status:r.status,body:await r.json()};
 };
 const expected=(await one('select jsonb_agg(payload order by position) entries from qa_job_edits_fixture')).entries;
 assert.equal((await call('bad-token',{action:'load'})).status,401);
 for(const id of ['QA-ARCH-MGR','QA-ARCH-SUP','QA-ARCH-EMP']){
  const r=await call(id,{action:'load'});assert.equal(r.status,200,JSON.stringify(r.body).slice(0,500));assert.deepEqual(r.body.data.jobEdits,expected);assert.ok(!Object.hasOwn(r.body.data,'jobEditArchive'));assert.equal(r.body.user.id,id);
 }
 const base=(await call('QA-ARCH-MGR',{action:'load'})).body;
 const epoch=base.job_identity.epoch;
 const proposal=structuredClone(base.data);proposal.expenses=[{id:'archive-api-expense',amount:1}];
 const saved=await call('QA-ARCH-MGR',{action:'save',expected_revision:base.revision,jobIdentityEpoch:epoch,data:proposal});
 assert.equal(saved.status,200,JSON.stringify(saved.body).slice(0,500));assert.equal(saved.body.ok,true);
 const current=await one("select revision::integer revision,data from workshop_state where id='main'");
 assert.equal(current.data.jobEdits.length,5741);assert.equal(current.data.jobEditArchive.prefixCount,8230);assert.ok(current.data.expenses.some(e=>e.id==='archive-api-expense'));
 const bad=structuredClone(proposal);bad.jobEdits[0]={forged:true};
 const rejected=await call('QA-ARCH-MGR',{action:'save',expected_revision:current.revision,jobIdentityEpoch:epoch,data:bad});
 assert.equal(rejected.status,409);assert.equal(rejected.body.code,'job_edit_archive_refresh_required');
 assert.deepEqual(await one("select revision::integer revision,data from workshop_state where id='main'"),current);
 const reload=await call('QA-ARCH-MGR',{action:'load'});assert.deepEqual(reload.body.data.jobEdits,expected);
 const denied=await call('QA-ARCH-SUP',{action:'backup',jobIdentityEpoch:epoch});assert.equal(denied.status,403);
 const backup=await call('QA-ARCH-MGR',{action:'backup',jobIdentityEpoch:epoch});
 assert.equal(backup.status,200,JSON.stringify(backup.body).slice(0,500));
 const stored=await one('select data,revision::integer revision from workshop_backups where id=$1',[backup.body.backup.id]);
 assert.equal(stored.revision,current.revision);assert.deepEqual(stored.data,reload.body.data);
 assert.ok(!Object.hasOwn(stored.data,'jobEditArchive'));
 // Restore into a separate temporary recovery table with no archive references.
 await db.query('create temp table archive_backup_restore(data jsonb not null)');
 await db.query('insert into archive_backup_restore select data from workshop_backups where id=$1',[backup.body.backup.id]);
 const recovered=await one('select data from archive_backup_restore');
 assert.deepEqual(recovered.data.jobEdits,expected);assert.deepEqual(recovered.data,reload.body.data);
 console.log('PASS Manager self-contained backup and independent recovery of all workshop sections; Supervisor denied');
 await db.query("update staff_sessions set revoked_at=now() where user_id='QA-ARCH-EMP'");
 assert.equal((await call('QA-ARCH-EMP',{action:'load'})).status,401);
 console.log('PASS authenticated Edge handler + real PG17: three roles, exact archive recovery, compact save, tamper rejection and session revocation');
}finally{await db.query('rollback');await db.end();}
