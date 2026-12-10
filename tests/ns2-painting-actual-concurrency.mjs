import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {paintingActualApi} from '../supabase/functions/workshop-api/extensions/painting_actual_api.js';

// Loopback PostgreSQL only. Use a unique database even on a shared test server.
const config={host:'127.0.0.1',port:55483,user:'postgres'};
const name='ns2_'+randomUUID().replaceAll('-','');
const open=async(database)=>{const connection=new pg.Client({...config,database});await connection.connect();return connection;};
const root=await open('postgres');
const clients=[];
try{
 await root.query('create database "'+name+'"');
 for(let i=0;i<3;i++)clients.push(await open(name));
 const [a,b,observer]=clients;
 const load=path=>observer.query(readFileSync(path,'utf8'));
 await observer.query(`do $$ declare r text; begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if not exists(select from pg_roles where rolname=r) then execute 'create role '||quote_ident(r); end if;
 end loop; end $$;
 create table staff_credentials(user_id text primary key,display_name text,role text,department text,password_hash text,password_salt text,active boolean,must_change boolean);
 create table staff_sessions(user_id text,token_hash text primary key,revoked_at timestamptz);
 create table workshop_state(id text primary key,revision bigint,data jsonb);
 create function zukait_commit_workshop_state_sections(p_expected_revision bigint,p_changed_by text,p_live jsonb,p_sections jsonb,p_removed text[]) returns jsonb language sql as $$
   update public.workshop_state set data=(data-p_removed)||p_sections,revision=revision+1
   where id='main' and revision=p_expected_revision returning jsonb_build_object('ok',true,'revision',revision)
 $$;`);
 await load('supabase/staged/CONSUMABLES_STOCK_COMPACT_FOUNDATION.sql');
 for(const phase of ['signed_balance_constraints','assignment_cutoff','eligible_reservation','assignment_price_fallback',
   'signed_stock_command','painting_actual_only','painting_actual_batch'])await load('supabase/qa/ns2/'+phase+'_candidate.sql');
 const state={jobs:[{no:'QA-ACTUAL'},{no:'QA-NIL'}],consumables:{
  materials:[{id:'qa',unit:'Liter',department:'Painting'}],brands:[{id:'qa'}],
  prices:[{id:'approved',materialId:'qa',brandId:'qa',unit:'Liter',effectiveFrom:1,pricePerUnit:7}]
 }};
 await observer.query("insert into workshop_state values ('main',1,$1)",[state]);
 await load('supabase/qa/ns2/painting_actual_atomic_rollback_test.sql');
 await observer.query(`insert into staff_credentials values ('qa','QA','Manager','Painting','!','!',true,false);
 insert into staff_sessions values ('qa','qa-hash',null);
 insert into zukait_stock_material_keys(material_id,unit,department) values ('qa','Liter','Painting');
 insert into zukait_stock_brand_keys(brand_id) values ('qa');
 insert into zukait_stock_balances(material_id,brand_id,unit,physical,reserved,stock_value) values ('qa','qa','Liter',10,0,50);
 select zukait_stock_command('qa-hash','ns2-test-nil-reservation','RESERVE','{"materialId":"qa","brandId":"qa","quantity":2,"jobCard":"QA-NIL"}');`);
 const api=client=>({
  from:()=>({select:()=>({eq:()=>({single:async()=>({data:(await client.query("select * from workshop_state where id='main'")).rows[0]})})})}),
  rpc:async(name,args)=>{
   assert.equal(name,'zukait_stock_painting_actual_atomic');
   try{const r=await client.query('select '+name+'($1,$2,$3,$4,$5,$6,$7) receipt',[
     args.p_session_hash,args.p_request_id,args.p_job_card,JSON.stringify(args.p_lines),args.p_nil,args.p_row,args.p_expected_revision]);
    return {data:r.rows[0].receipt};
   }catch(error){return {error};}
  }
 });
 const run=(client,command)=>paintingActualApi(api(client),{id:'qa',role:'Manager'},command,'qa-hash',
  async input=>createHash('sha256').update(input).digest('hex'));
 const input={clientRequestId:randomUUID(),jobCard:'QA-ACTUAL',actualAt:1200,nil:false,lines:[{materialId:'qa',brandId:'qa',quantity:2}]};
 async function contend(first,second){
  await a.query('begin');
  const saved=await run(a,first);
  assert.equal(saved.status,200);
  const pending=run(b,second);
  let waiting=false;
  for(let i=0;i<80;i++){
   const r=await observer.query('select $2::integer=any(pg_blocking_pids($1)) blocked',[b.processID,a.processID]);
   if(r.rows[0].blocked){waiting=true;break;}
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  await a.query('commit');
  const competing=await pending;
  assert.equal(waiting,true,'Competing request did not reach the held transaction');
  return {saved,competing};
 }
 const actual=await contend(input,input);
 assert.equal(actual.saved.body.receipt.totalCost,14,'Job Card uses effective-dated price');
 assert.equal(actual.competing.body.replayed,true);
 assert.deepEqual(actual.competing.body.receipt,actual.saved.body.receipt);
 const nil={...input,jobCard:'QA-NIL',clientRequestId:randomUUID(),nil:true,lines:[]};
 const reconciled=await contend(nil,{...nil,clientRequestId:randomUUID(),nil:false,lines:input.lines});
 assert.equal(reconciled.saved.body.receipt.totalCost,0);
 assert.equal(reconciled.competing.body.code,'ACTUAL_RECORD_EXISTS');
 const result=await observer.query(`select physical::float8,reserved::float8,stock_value::float8,
  (select count(*)::integer from zukait_stock_request_receipts where action='PAINTING_ACTUAL_BATCH') batches
  from zukait_stock_balances where material_id='qa'`);
 assert.deepEqual(result.rows[0],{physical:8,reserved:0,stock_value:40,batches:2});
 console.log('PASS forced rollback, exact Actual replay, concurrent NIL vs Actual, effective-dated costing and stock integrity');
}finally{
 await Promise.allSettled(clients.map(client=>client.end()));
 await root.query('drop database if exists "'+name+'"');
 await root.end();
}
