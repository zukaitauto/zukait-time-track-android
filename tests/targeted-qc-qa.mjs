import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
import {saveTargetedQc} from '../supabase/functions/workshop-api/extensions/qc_targeted_save.js';
import {qcStatus,preserveQcAuthority} from '../supabase/functions/workshop-api/qc_delivery_rules.js';

const ref='omqgkqknbdcnotabffek', url=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgresql:','postgres:'].includes(url.protocol)&&url.username==='postgres.'+ref&&
 /^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(url.hostname)&&['','5432'].includes(url.port)&&url.pathname==='/postgres','Expected isolated QA session pooler');
url.searchParams.set('sslmode','require');url.searchParams.set('uselibpqcompat','true');
const client=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const row=async(sql,args=[]) => (await client.query(sql,args)).rows[0];
const read='zukait_read_workshop_qc_target', commit='zukait_commit_workshop_state_qc_target';
const digest=s=>createHash('sha256').update(s).digest('hex');
const manager={id:'qa-qc-'+randomUUID(),role:'Manager',name:'Disposable QA Manager'};
const employee={id:manager.id+'-employee',role:'Employee',name:'Disposable QA Employee'};
const paint={id:'SUP002',role:'Supervisor',name:'Painting QA'}, final={id:'SUP001',role:'Supervisor',name:'Final QA'};
const source=readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const start=source.indexOf('    if (action === "qc_delivery") {');
const end=source.indexOf('    if (action === "revision") {',start);
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const endpoint=new AsyncFunction('action','body','user','admin','saveTargetedQc','sha256Hex','reply',source.slice(start,end));
const rpcs=[];
let stale=false;
const admin={async rpc(name,args){
 rpcs.push(name);
 assert.ok([read,commit].includes(name),'Targeted QC called an unexpected RPC');
 if(name===commit&&stale){args={...args,p_expected_revision:Number(args.p_expected_revision)-1};}
 const params=Object.keys(args).map((k,i)=>k+'=> $'+(i+1));
 return {data:(await row('select public.'+name+'('+params.join(',')+') result',Object.values(args))).result};
}};
const call=(actor,operation,expectedQcRevision,extras={})=>endpoint('qc_delivery',
 {jobCard:job,operation,result:'PASS',expectedQcRevision,...extras},actor,admin,saveTargetedQc,digest,(body,status)=>({body,status}));
function allowed(result){
 assert.equal(result.status,200,JSON.stringify([result.status,result.body.code]));
 assert.equal(result.body.ok,true);
 return result.body;
}
function rejected(result,code,status=409){assert.deepEqual([result.status,result.body.code],[status,code]);}
const snapshot=()=>row(`select revision,data as data,
 (select md5(coalesce(string_agg(to_jsonb(l)::text,'' order by employee_id),'')) from public.workshop_live_status l) live
 from public.workshop_state where id='main'`);
let connected=false,job;
try{
 await client.connect();connected=true;
 await client.query("begin; set local lock_timeout='5s'; set local statement_timeout='20s'");
 const jobRow=await row(`select j->>'no' no from public.workshop_state w,jsonb_array_elements(w.data->'jobs') j
  where w.id='main' and (j->>'vehicle' ilike '%QA%' or j->>'no' ilike 'QA%')
  and upper(coalesce(j->>'status','')) not in ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
  and not (j @> '{"delivered":true}' or j @> '{"deleted":true}' or j @> '{"archived":true}' or j @> '{"cancelled":true}')
  order by j->>'no' limit 1`);
 assert.ok(jobRow?.no,'Isolated QA synthetic Job Card unavailable');job=jobRow.no;
 for(const a of [manager,employee])await client.query(
  "insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,$2,$3,'QA','!','!',true,false)",
  [a.id,a.name,a.role]);
 const original=await snapshot();
 const fixture=structuredClone(original.data);
 const index=fixture.jobs.findIndex(x=>x.no===job);
 fixture.jobs[index]={...fixture.jobs[index],qcWorkflow:{revision:0,history:[{operation:'FIXTURE_AUDIT'}]},qcPassed:false};
 fixture.assign=[...(fixture.assign||[]).filter(x=>x.job!==job),{id:manager.id+'-assign',job,emp:employee.id,completed:true,completedAt:25}];
 fixture.sessions=[...(fixture.sessions||[]).filter(x=>x.job!==job),{id:manager.id+'-session',job,emp:employee.id,start:10,end:null}];
 await client.query("update public.workshop_state set data=$1,revision=revision+1 where id='main'",[fixture]);
 const inWork=await snapshot();
 const grants=await row(`select has_function_privilege('service_role','public.zukait_commit_workshop_state_qc_target(bigint,text,jsonb,boolean,text,text,jsonb)','EXECUTE') service,
 has_function_privilege('authenticated','public.zukait_commit_workshop_state_qc_target(bigint,text,jsonb,boolean,text,text,jsonb)','EXECUTE') authenticated,
 has_function_privilege('anon','public.zukait_read_workshop_qc_target(text,text,text,jsonb)','EXECUTE') anon`);
 assert.deepEqual(grants,{service:true,authenticated:false,anon:false});
 // Calls execute with exactly the database permissions available to the Edge API.
 await client.query('set local role service_role');
 rejected(await call(manager,'PAINTING_QC',0),'work_not_finished');
 rejected(await call({...employee,role:'Manager'},'PAINTING_QC',0),'qc_permission_denied',403);
 rejected(await call(final,'PAINTING_QC',0),'qc_permission_denied',403);
 assert.equal((await snapshot()).revision,inWork.revision);
 await client.query('reset role');
 fixture.sessions.at(-1).end=25;
 await client.query("update public.workshop_state set data=$1,revision=revision+1 where id='main'",[fixture]);
 const before=await snapshot();
 await client.query('set local role service_role');
 rejected(await call(manager,'FINAL_QC',0),'painting_qc_required');
 rejected(await call(paint,'PAINTING_QC',0,{result:'FAIL'}),'qc_failure_reason_required');
 assert.equal((await snapshot()).revision,before.revision);
 stale=true;
 rejected(await call(manager,'PAINTING_QC',0),'qc_conflict');
 assert.deepEqual(rpcs.slice(-2),[read,commit]);
 stale=false;
 assert.equal((await snapshot()).revision,before.revision);
 const operation={result:'FAIL',reason:'QA paint surface defect'};
 assert.equal(allowed(await call(paint,'PAINTING_QC',0,operation)).job.qcWorkflow.painting.reason,operation.reason);
 assert.equal(allowed(await call(manager,'PAINTING_QC',1)).job.qcWorkflow.painting.by,manager.id);
 const expectedQcRevision=2, requestId='qc-'+randomUUID();
 const result=allowed(await call(manager,'FINAL_QC',expectedQcRevision,{requestId}));
 assert.equal(result.job.qcPassed,true);
 assert.equal(qcStatus((await snapshot()).data,result.job).deliveryReady,true);
 const n=rpcs.length;
 const retry=allowed(await call(manager,'FINAL_QC',expectedQcRevision,{requestId}));
 assert.equal(retry.duplicate,true);
 assert.equal(retry.server_revision,result.server_revision);
 assert.deepEqual(rpcs.slice(n),[read]);
 rejected(await call(manager,'FINAL_QC',expectedQcRevision,{requestId,result:'FAIL',reason:'Changed input'}),'qc_request_reused');
 rejected(await call(final,'FINAL_QC',1),'qc_conflict');
 const authorized=allowed(await call(final,'FINAL_QC',3));
 assert.equal(authorized.job.qcWorkflow.final.by,final.id);
 const finalReplay=allowed(await call(final,'FINAL_QC',3));
 assert.equal(finalReplay.duplicate,true,'Legacy payloads also recover their receipt');
 assert.equal(finalReplay.server_revision,authorized.server_revision);
 const after=await snapshot();
 assert.equal(Number(after.revision),Number(before.revision)+4);
 assert.equal(after.live,before.live);
 const audited=after.data.jobs[index];
 assert.equal(audited.qcWorkflow.history.length,5);
 assert.equal(audited.qcWorkflow.history[0].operation,'FIXTURE_AUDIT');
 const preserved=structuredClone(after.data);
 preserved.jobs[index].qcWorkflow=before.data.jobs[index].qcWorkflow;
 preserved.jobs[index].qcPassed=false;
 assert.deepEqual(preserved,before.data,'Only the target job QC fields may change');
 const obsolete=structuredClone(before.data);
 preserveQcAuthority(obsolete,after.data,manager);
 assert.deepEqual(obsolete.jobs[index].qcWorkflow,audited.qcWorkflow);
 assert.equal((await row('select count(*)::int n from public.zukait_qc_request_receipts where job_no=$1 and committed_revision>$2',[job.toUpperCase(),before.revision])).n,4);
 assert.equal((await row('select count(*)::int n from public.workshop_state_history where revision >= $1 and revision < $2',[before.revision,after.revision])).n,4);
 console.log('PASS QA: Manager and designated Supervisors, wrong role/stage, finished work, failure reason, Ready to Deliver, exact replay, stale revisions, audit and data preservation, no live-status rewrite');
 await client.query('rollback');
 assert.equal((await row('select count(*)::int n from public.staff_credentials where user_id=$1',[manager.id])).n,0);
 assert.equal((await row("select data->'jobs'->$1::int job from public.workshop_state where id='main'",[index])).job.no,job);
 console.log('PASS QA: fixture transaction rolled back');
}catch(error){
 console.error('FAIL',error.message?.replace(/postgres(?:ql)?:\/\/\S+/g,'[QA connection]'));
 process.exitCode=1;
}finally{if(connected){await client.query('rollback');await client.end();}}
