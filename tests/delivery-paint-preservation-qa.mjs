import assert from 'node:assert/strict';
import pg from 'pg';
import fs from 'node:fs';
import {qcTransition,qcWork} from '../supabase/functions/workshop-api/qc_delivery_rules.js';
const url=new URL(process.env.QA_DB_URL||'');
assert.equal(url.username,'postgres.omqgkqknbdcnotabffek');
assert.match(url.hostname,/^[a-z0-9.-]+\.pooler\.supabase\.com$/);
assert.equal(url.pathname,'/postgres');
url.searchParams.set('sslmode','require');url.searchParams.set('uselibpqcompat','true');
const client=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const row=async(s,a=[]) => (await client.query(s,a)).rows[0];
const snapshot=()=>row("select revision,data,md5((data-'jobs')::text) as preserved from public.workshop_state where id='main'");
const source=fs.readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const start=source.indexOf('    if (action === "qc_delivery") {');
const end=source.indexOf('    if (action === "revision") {',start);
const endpoint=new (Object.getPrototypeOf(async function(){}).constructor)('admin','qcTransition','computeLiveStatus','reply','user','body','action',source.slice(start,end));
const actor={id:'SUP001',role:'Supervisor',name:'QA Supervisor'};
try{
 await client.connect(); await client.query("begin; set local lock_timeout='5s'; set local statement_timeout='25s'");
 const original=await snapshot();
 const no='QA-DELIVERY-PRECISION';
 const job={no,status:'Completed',jobType:'CASH',qcPassed:true};
 const work={jobs:[job],assign:[{id:no,job:no,emp:'QA-EMP',completed:true,completedAt:20}],sessions:[]};
 job.qcWorkflow={revision:2,fingerprint:qcWork(work,no).fingerprint,painting:{result:'PASS'},final:{result:'PASS'},history:[]};
 await client.query("update public.workshop_state set data=jsonb_set(jsonb_set(data,'{jobs}',data->'jobs'||$1::jsonb),'{assign}',coalesce(data->'assign','[]')||$2::jsonb),revision=revision+1 where id='main'",[JSON.stringify([job]),JSON.stringify(work.assign)]);
 // Seed a precision-sensitive atomic issue using the existing scoped helper, not by disabling protection.
 const f=await row("select revision,data->'consumables' c from public.workshop_state where id='main'");
 const c=await row("select jsonb_set(coalesce($1::jsonb,'{}'),'{issues}',coalesce($1::jsonb->'issues','[]')||jsonb_build_array(jsonb_build_object('id','QA-DELIVERY-PRECISION-ISSUE','department','Painting','stockReceipts','[]'::jsonb,'precisionProbe',0.12345678901234567890123456789))) c",[JSON.stringify(f.c)]);
 // Build the section entirely in SQL to preserve existing arbitrary-precision JSON.
 const seeded=await row("select public.zukait_commit_painting_issue_section(revision,'SUP001',jsonb_set(coalesce(data->'consumables','{}'),'{issues}',coalesce(data->'consumables'->'issues','[]')||jsonb_build_array(jsonb_build_object('id','QA-DELIVERY-PRECISION-ISSUE','department','Painting','stockReceipts','[]'::jsonb,'precisionProbe',0.12345678901234567890123456789)))) result from public.workshop_state where id='main'");
 assert.equal(seeded.result.ok,true);
 const before=await snapshot();
 await client.query('set local role service_role');
 const admin={from(){return {select(){return this},eq(){return this},async single(){return {data:await snapshot()}}}},async rpc(name,args){assert.equal(name,'zukait_commit_workshop_state_sections');assert.deepEqual(Object.keys(args.p_sections),['jobs']);return {data:(await row("select public.zukait_commit_workshop_state_sections($1,$2::jsonb,$3::text[],$4,$5::jsonb) result",[args.p_expected_revision,JSON.stringify(args.p_sections),args.p_removed,args.p_changed_by,JSON.stringify(args.p_live)])).result}}};
 const request={operation:'DELIVER',jobCard:no,expectedQcRevision:2};
 const response=await endpoint(admin,qcTransition,()=>[],(body,status=200)=>({body,status}),actor,request,'qc_delivery');
 assert.equal(response.status,200);assert.equal(response.body.job.delivered,true);
 const after=await snapshot();assert.equal(after.preserved,before.preserved);assert.equal(Number(after.revision),Number(before.revision)+1);
 const repeat=await endpoint(admin,qcTransition,()=>[],(body,status=200)=>({body,status}),actor,request,'qc_delivery');assert.equal(repeat.body.code,'already_delivered');
 assert.equal((await snapshot()).revision,after.revision);
 console.log('PASS QA real database delivery, exact non-job preservation including precision-sensitive Painting issue, and duplicate rejection');
 await client.query('rollback');
 assert.equal((await snapshot()).preserved,original.preserved);
 console.log('PASS QA fixture rolled back');
}catch(e){console.error('FAIL',String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[QA connection]'));process.exitCode=1;}finally{await client.query('rollback').catch(()=>{});await client.end();}
