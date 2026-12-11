import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';

const ref='omqgkqknbdcnotabffek';
const target=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(target.protocol) &&
 /^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(target.hostname) &&
 target.username==='postgres.'+ref && (target.port===''||target.port==='5432') &&
 target.pathname==='/postgres','Expected the isolated QA session pooler');
// Require TLS even when the supplied URI omits its connection option.
target.searchParams.set('sslmode','require');
target.searchParams.set('uselibpqcompat','true');
const suffix=randomUUID().replaceAll('-','');
const actor='ns2c-'+suffix, token=randomUUID(), job='QA-'+suffix.slice(0,20);
const pairs=[actor+'-shared',actor+'-invoice'];
const [shared,invoiced]=pairs;
const connections=[];
let db, locked=false, fixture=false;
const result=async (client,sql,params=[]) => (await client.query(sql,params)).rows[0];
async function open(){
 const client=new pg.Client({connectionString:target.href, connectionTimeoutMillis:10000});
 await client.connect();
 connections.push(client);
 // Every wait is bounded, including if a runner is interrupted mid-test.
 await client.query("set statement_timeout='15s'; set idle_in_transaction_session_timeout='20s'");
 return client;
}
async function blocking(waiter,holder){
 for(let i=0;i<100;i++){
  const x=await result(db,'select $2::int=any(pg_blocking_pids($1::int)) blocked',[waiter,holder]);
  if(x.blocked)return;
  await delay(40);
 }
 assert.fail('Competing database session did not wait on the expected transaction');
}
const id=label=>actor+'-'+label;
const line=(materialId,quantity)=>({materialId,brandId:actor,unit:'Liter',quantity});
const call=async (c,name,args)=>{
 const slots=args.map((_,i)=>'$'+(i+1)).join(',');
 return (await result(c,'select public.'+name+'('+slots+') value',args)).value;
};
const stock=(c,key,action,body)=>call(c,'zukait_stock_command',[token,id(key),action,body]);
const paint=(c,key,material,quantity)=>call(c,'zukait_stock_painting_actual_only',[token,id(key),job,material,actor,quantity]);
const mech=(c,key,material,quantity)=>call(c,'zukait_stock_mechanical_issue',[token,id(key),{jobCard:job,lines:[line(material,quantity)]}]);
const purchase=(c,key,quantity)=>stock(c,key,'PURCHASE',{...line(shared,quantity),priceMethod:'unit',price:2});
function observed(promise){return promise.then(value=>({value}),error=>({error}));}
function success(out){if(out.error)throw out.error;return out.value;}
async function balance(material,expected){
 const r=await result(db,`select b.physical::float8,b.reserved::float8,b.stock_value::float8,
 (select sum(physical_delta)::float8 from public.zukait_stock_movements m where m.material_id=b.material_id and m.brand_id=b.brand_id) ledger_qty,
 (select sum(cost_delta)::float8 from public.zukait_stock_movements m where m.material_id=b.material_id and m.brand_id=b.brand_id) ledger_value
 from public.zukait_stock_balances b where material_id=$1 and brand_id=$2`,[material,actor]);
 assert.deepEqual([r.physical,r.reserved,r.stock_value],expected);
 assert.deepEqual([r.ledger_qty,r.ledger_value],[expected[0],expected[2]]);
 return expected;
}
try{
 db=await open();
 const a=await open(), b=await open(), c=await open();
 const pids=await Promise.all([db,a,b,c].map(async client=>(await result(client,'select pg_backend_pid() pid')).pid));
 assert.equal(new Set(pids).size,4,'Expected four independent PostgreSQL backends');
 const [,pa,pb,pc]=pids;
 locked=(await result(db,"select pg_try_advisory_lock(817263542) locked")).locked;
 assert.ok(locked,'Another Stage 2.2 acceptance run is active');
 assert.deepEqual(await result(db,'select frozen from public.zukait_ns2_write_control where id'),{frozen:false});
 await db.query('begin');
 try{
  await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'Stage 2.2 QA','Manager','QA','!','!',true,false)",[actor]);
  await db.query('insert into public.staff_sessions(user_id,token_hash) values($1,$2)',[actor,token]);
  await db.query('insert into zukait_mechanical.intake_jobs(job_card,created_by) values($1,$2)',[job,actor]);
  await db.query("insert into public.zukait_stock_material_keys(material_id,unit,department) select unnest($1::text[]),'Liter','Both'",[pairs]);
  await db.query('insert into public.zukait_stock_brand_keys(brand_id) values($1)',[actor]);
  for(const material of pairs) await stock(db,'open-'+material.slice(-7),'OPENING',{...line(material,20),unitCost:2,countConfirmed:true,reason:'Synthetic QA opening count'});
  await db.query('commit');
  fixture=true;
 }catch(error){await db.query('rollback');throw error;}

 await a.query('begin');
 await paint(a,'painting',shared,4);
 let pending=observed(mech(b,'mechanical',shared,3));
 await blocking(pb,pa);
 await a.query('commit');
 assert.equal(Number(success(await pending).totalCost),6);
 console.log('PASS Painting and Mechanical contention on shared stock',await balance(shared,[13,0,26]));

 await a.query('begin');
 const once=await mech(a,'duplicate',shared,3);
 pending=observed(mech(b,'duplicate',shared,3));
 await blocking(pb,pa);
 await a.query('commit');
 assert.deepEqual(success(await pending),once);
 const dup=await result(db,`select
  (select count(*)::int from public.zukait_stock_request_receipts where request_id=$1) receipts,
  (select count(*)::int from public.zukait_stock_movements where request_id='mech:'||md5($1)||':1') deductions`,[id('duplicate')]);
 assert.deepEqual(dup,{receipts:1,deductions:1});
 console.log('PASS simultaneous duplicate exactly once',dup,await balance(shared,[10,0,20]));

 const invoice=await call(db,'zukait_purchase_invoice_save',[token,id('invoice'),{
  supplier:'NS2 concurrency fixture',invoiceNumber:actor,invoiceDate:'2026-11-01',
  lines:[{...line(invoiced,4),priceMethod:'unit',price:2}]
 }]);
 await a.query('begin');
 await paint(a,'invoice-usage',invoiced,2);
 pending=observed(call(b,'zukait_purchase_invoice_correct_lines',[token,id('invoice-correction'),{
  invoiceId:invoice.id,expectedRevision:invoice.revision,reason:'Concurrent usage acceptance',
  lines:[{...line(invoiced,5),priceMethod:'unit',price:2}]
 }]));
 await blocking(pb,pa);
 await a.query('commit');
 const conflict=(await pending).error;
 assert.equal(conflict?.message,'INVOICE_STOCK_USED_OR_CHANGED');
 const unchanged=await result(db,`select revision,total_amount::float8,(lines->0->>'quantity')::float8 quantity,
  (select count(*)::int from public.zukait_purchase_invoice_audit where invoice_id=$1) audits
  from public.zukait_purchase_invoices where id=$1`,[invoice.id]);
 assert.deepEqual(unchanged,{revision:invoice.revision,total_amount:8,quantity:4,audits:0});
 console.log('PASS invoice correction waited and was rejected after usage',await balance(invoiced,[22,0,44]));

 await a.query('begin');
 await purchase(a,'in-flight',1);
 await b.query('begin');
 pending=observed(b.query('update public.zukait_ns2_write_control set frozen=true where id'));
 await blocking(pb,pa);
 await a.query('commit');
 assert.equal(success(await pending).rowCount,1);
 await b.query('savepoint frozen_probe');
 await assert.rejects(purchase(b,'frozen-probe',1),error=>error.code==='55000'&&error.message==='NS2_STOCK_WRITES_FROZEN');
 await b.query('rollback to savepoint frozen_probe');
 const later=observed(purchase(c,'later',1));
 await blocking(pc,pb);
 // Keep the global freeze rollback-only. Another session must wait until thaw.
 await b.query('rollback');
 success(await later);
 assert.deepEqual(await result(db,'select frozen from public.zukait_ns2_write_control where id'),{frozen:false});
 assert.equal((await result(db,'select count(*)::int n from public.zukait_stock_request_receipts where request_id=$1',[id('frozen-probe')])).n,0);
 console.log('PASS freeze waited for active stock write, blocked writes and thawed on rollback');
 console.log('PASS final physical, reserved, and value (OMR) reconcile to the ledger',
  {shared:await balance(shared,[12,0,24]),invoice:await balance(invoiced,[22,0,44])});
 const costs=await result(db,`select
  (select sum(final_cost)::float8 from public.zukait_stock_reservations where material_id=$1 and created_by=$2) painting,
  (select sum(l.locked_cost)::float8 from public.zukait_stock_mechanical_lines l join public.zukait_stock_mechanical_issues i on i.id=l.issue_id where l.material_id=$1 and i.actor_id=$2) mechanical`,[shared,actor]);
 assert.deepEqual(costs,{painting:8,mechanical:12});
 console.log('PASS locked Painting and Mechanical cost totals',costs);
}catch(error){
 // Do not let connection configuration or secrets reach Actions logs.
 console.error('FAIL',error.message?.replaceAll(target.href,'[QA connection]').replace(/postgres(?:ql)?:\/\/\S+/g,'[QA connection]'));
 process.exitCode=1;
}finally{
 await Promise.allSettled(connections.filter(client=>client!==db).map(client=>client.end()));
 if(fixture){
  await db.query('begin');
  try{
   await db.query('delete from public.zukait_purchase_invoice_audit where actor_id=$1',[actor]);
   await db.query('delete from public.zukait_purchase_invoice_references where invoice_id in (select id from public.zukait_purchase_invoices where actor_id=$1)',[actor]);
   await db.query('delete from public.zukait_purchase_invoices where actor_id=$1',[actor]);
   await db.query('delete from public.zukait_stock_mechanical_lines where issue_id in (select id from public.zukait_stock_mechanical_issues where actor_id=$1)',[actor]);
   await db.query('delete from public.zukait_stock_mechanical_issues where actor_id=$1',[actor]);
   await db.query('delete from public.zukait_stock_movements where material_id=any($1::text[]) and brand_id=$2',[pairs,actor]);
   await db.query('delete from public.zukait_stock_reservation_lots where reservation_id in (select id from public.zukait_stock_reservations where created_by=$1)',[actor]);
   await db.query('delete from public.zukait_stock_reservations where created_by=$1',[actor]);
   await db.query('delete from public.zukait_stock_request_receipts where actor_id=$1',[actor]);
   await db.query('delete from public.zukait_stock_balances where material_id=any($1::text[]) and brand_id=$2',[pairs,actor]);
   await db.query('delete from public.zukait_stock_material_keys where material_id=any($1::text[])',[pairs]);
   await db.query('delete from public.zukait_stock_brand_keys where brand_id=$1',[actor]);
   await db.query('delete from zukait_mechanical.intake_jobs where job_card=$1 and created_by=$2',[job,actor]);
   await db.query('delete from public.staff_sessions where user_id=$1',[actor]);
   await db.query('delete from public.staff_credentials where user_id=$1',[actor]);
   await db.query('commit');
   console.log('PASS synthetic fixtures removed');
  }catch(error){
   await db.query('rollback');
   console.error('FAIL fixture cleanup for '+actor+': '+error.message);
   process.exitCode=1;
  }
 }
 if(locked)await db.query('select pg_advisory_unlock(817263542)');
 if(db)await db.end();
}
