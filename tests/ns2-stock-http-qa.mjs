import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';

const ref='omqgkqknbdcnotabffek';
const target=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(target.protocol) &&
 /^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(target.hostname) &&
 target.username==='postgres.'+ref && ['', '5432'].includes(target.port) &&
 target.pathname==='/postgres','Expected the isolated QA session pooler');
target.searchParams.set('sslmode','require');
target.searchParams.set('uselibpqcompat','true');
const endpoint='https://'+ref+'.supabase.co/functions/v1/workshop-api-ns2-stage23-qa';
const apikey='sb_publishable_DBp6FI8Z4ThAq_4LXrZXSg_Xw2uPPgO';
const prefix='ns23-'+randomUUID().replaceAll('-','');
const [manager,supervisor,accountant,employee]=['Manager','Supervisor','Accountant','Employee'].map(role=>({
 role,id:prefix+'-'+role.toLowerCase(), token:randomBytes(32).toString('hex')
}));
const actors=[manager,supervisor,accountant,employee];
const ids=actors.map(a=>a.id);
const materialId=prefix,brandId=prefix;
const db=new pg.Client({connectionString:target.href,connectionTimeoutMillis:10000});
let connected=false, fixture=false, ownsFreeze=false, locked=false;
const row=async (sql,params=[]) => (await db.query(sql,params)).rows[0];
async function request(actor,payload){
 const response=await fetch(endpoint,{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{'content-type':'application/json',apikey,...(actor?{'x-zukait-session':actor.token}:{})},
  body:JSON.stringify({...payload,...(Number.isSafeInteger(actor?.epoch)?{jobIdentityEpoch:actor.epoch}:{})})
 });
 return {status:response.status,body:await response.json()};
}
function ok(response){
 assert.equal(response.status,200,'HTTP '+response.status+' '+response.body.code);
 assert.equal(response.body.ok,true);
 return response.body;
}
function denied(response,status,code){
 assert.deepEqual([response.status,response.body.ok,response.body.code],[status,false,code]);
}
const stock=(actor,operation,fields={})=>request(actor,{action:'consumables_stock',operation,...fields});
const write=(actor,name,command,data)=>stock(actor,'WRITE',{command,requestId:prefix+'-'+name,data:{materialId,brandId,...data}});
const balance=(actor)=>stock(actor,'BALANCE',{materialId,brandId,department:'Painting'});
const quantities=item=>[Number(item.physical),Number(item.reserved),Number(item.stock_value)];
const forgedId='issued-'+prefix, legacyId='legacy-'+prefix;
try{
 await db.connect();
 connected=true;
 await db.query("set statement_timeout='12s'");
 assert.equal((await row("select to_regclass('public.zukait_invoice_price_applications') is not null and to_regclass('public.zukait_invoice_price_reconciliations') is not null ready")).ready,true,'QA invoice price prerequisites missing');
 locked=(await row('select pg_try_advisory_lock(817263542) locked')).locked;
 assert.ok(locked,'Another NS2 acceptance run is active');
 assert.deepEqual(await row('select frozen from public.zukait_ns2_write_control where id'),{frozen:false});

 await db.query('begin');
 try{
  for(const a of actors){
   await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'HTTP Stage 2.3 QA',$2,'QA','!','!',true,false)",[a.id,a.role]);
   await db.query('insert into public.staff_sessions(user_id,token_hash) values($1,$2)',[a.id,createHash('sha256').update(a.token).digest('hex')]);
  }
  await db.query("insert into public.zukait_stock_material_keys(material_id,unit,department) values($1,'Liter','Painting')",[materialId]);
  await db.query('insert into public.zukait_stock_brand_keys(brand_id) values($1)',[brandId]);
  await db.query('commit');
  fixture=true;
 }catch(error){await db.query('rollback');throw error;}

 // The epoch is project-wide. Accountant may only use its scoped routes.
 const probe=ok(await request(manager,{action:'revision'}));
 for(const a of actors)a.epoch=probe.job_identity?.epoch;
 denied(await request(accountant,{action:'revision'}),403,'accountant_forbidden');
 const opening={quantity:10,unitCost:2,countConfirmed:true,reason:'Synthetic QA stock count'};
 const posted=ok(await write(manager,'opening','OPENING',opening));
 assert.equal(Number(posted.receipt.physical),10);
 assert.deepEqual(quantities(ok(await balance(supervisor)).item),[10,0,20]);
 denied(await write(supervisor,'denied','ADJUST',{countedQuantity:9,reason:'Synthetic denied adjustment'}),403,'manager_only');
 assert.deepEqual(quantities(ok(await balance(accountant)).item),[10,0,20]);
 denied(await write(accountant,'denied','RESERVE',{quantity:1,jobCard:'ID001'}),403,'stock_forbidden');
 console.log('PASS Manager opening, Supervisor read and write restriction, Accountant scoped read and issue restriction');
 denied(await balance(employee),403,'stock_forbidden');
 denied(await balance(null),401,'invalid_session');
 console.log('PASS Employee and unauthenticated stock read rejected');

 assert.deepEqual(ok(await write(manager,'opening','OPENING',opening)).receipt,posted.receipt);
 denied(await write(manager,'opening','OPENING',{...opening,quantity:11}),409,'request_id_conflict');
 const dedup=await row(`select
  (select count(*)::int from public.zukait_stock_movements where material_id=$1) movements,
  (select count(*)::int from public.zukait_stock_request_receipts where request_id=$2) receipts`,[materialId,prefix+'-opening']);
 assert.deepEqual(dedup,{movements:1,receipts:1});
 console.log('PASS duplicate HTTP request replays original receipt and changed payload conflicts',dedup);
 const adjusted=ok(await write(accountant,'adjust','ADJUST',{countedQuantity:8,reason:'Synthetic QA stock correction'}));
 assert.equal(Number(adjusted.receipt.physical),8);
 console.log('PASS Accountant authorized adjustment');

 
 assert.equal(ok(await stock(manager,'INVOICE_STATUS')).ready,true,'QA invoice feature must be enabled before creating invoice fixtures');
 const invoiceId=randomUUID(), purchaseId=prefix+'-invoice-purchase';
 const im=prefix+'-invoice', ib=im;
 await db.query("insert into public.zukait_stock_material_keys(material_id,unit,department) values($1,'Liter','Painting')",[im]);
 await db.query("insert into public.zukait_stock_brand_keys(brand_id) values($1)",[ib]);
 await db.query("insert into public.zukait_stock_balances(material_id,brand_id,unit,physical,stock_value) values($1,$2,'Liter',2,4)",[im,ib]);
 await db.query("insert into public.zukait_stock_movements(material_id,brand_id,action,physical_delta,cost_delta,actor_id,request_id) values($1,$2,'PURCHASE',2,4,$3,$4)",[im,ib,accountant.id,purchaseId]);
 const line={materialId:im,brandId:ib,unit:'Liter',quantity:2,price:2,priceMethod:'unit',unitPrice:2,totalAmount:4,stockReceiptId:purchaseId};
 const inv=await row("insert into public.zukait_purchase_invoices(id,request_id,actor_id,fingerprint,supplier,invoice_number,invoice_key,invoice_date,lines,total_amount) values($1,$2,$3,'{}','QA',$2,$2,current_date,$4,4) returning revision",[invoiceId,prefix+'-invoice',accountant.id,JSON.stringify([line])]);
 const payload={invoiceId,expectedRevision:inv.revision,reason:'QA correction',lines:[{materialId:im,brandId:ib,unit:'Liter',quantity:3,price:2,priceMethod:'unit'}]};
 const invoice=(actor,operation,data,name)=>stock(actor,operation,{data,requestId:prefix+'-'+name});
 denied(await invoice(supervisor,'INVOICE_CORRECT_LINES',payload,'denied-invoice'),403,'manager_only');
 await db.query("insert into public.zukait_invoice_price_applications(invoice_id,invoice_revision,request_id,actor_id,fingerprint,receipt,workshop_revision) values($1,$2,$3,$4,'{}','{}',1)",[invoiceId,inv.revision,prefix+'-price',accountant.id]);
 denied(await invoice(accountant,'INVOICE_CORRECT_LINES',payload,'guard-correct'),409,'invoice_price_reconciliation_required');
 denied(await invoice(manager,'INVOICE_CANCEL',{invoiceId,expectedRevision:inv.revision,reason:'QA cancellation'},'guard-cancel'),409,'invoice_price_reconciliation_required');
 await db.query("update public.zukait_invoice_price_applications set reconciled_at=now() where request_id=$1",[prefix+'-price']);
 console.log('PASS pending price reconciliation blocks both HTTP operations');
 const corrected=ok(await invoice(accountant,'INVOICE_CORRECT_LINES',payload,'correct-invoice')).invoice;
 assert.deepEqual(ok(await invoice(accountant,'INVOICE_CORRECT_LINES',payload,'correct-invoice')).invoice,corrected);
 assert.deepEqual(await row("select physical::float8 physical,stock_value::float8 value from public.zukait_stock_balances where material_id=$1",[im]),{physical:3,value:6});
 const cancel={invoiceId,expectedRevision:corrected.revision,reason:'QA cancellation'};
 const cancelled=ok(await invoice(manager,'INVOICE_CANCEL',cancel,'cancel-invoice')).invoice;
 assert.deepEqual(ok(await invoice(manager,'INVOICE_CANCEL',cancel,'cancel-invoice')).invoice,cancelled);
 assert.deepEqual(await row("select physical::float8 physical,stock_value::float8 value from public.zukait_stock_balances where material_id=$1",[im]),{physical:0,value:0});
 console.log('PASS authenticated Accountant correction, Manager cancellation, Supervisor rejection and replay');

 const latest=ok(await request(manager,{action:'load'}));
 const qaJob=await row(`select n.current_number as no from public.workshop_state w
  cross join lateral jsonb_array_elements(w.data->'jobs') j
  join public.workshop_job_numbers n on n.stable_job=j->>'no'
  where w.id='main' and (j->>'vehicle' ilike '%QA%' or n.current_number ilike 'QA%')
  and upper(coalesce(j->>'status','')) not in ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
  order by n.current_number limit 1`);
 assert.ok(qaJob?.no,'No synthetic job available for legacy rejection probe');
 const saveIssue=(id,extra={})=>{
  const snapshot=structuredClone(latest.data);
  snapshot.consumables={...snapshot.consumables,
   issues:[...(snapshot.consumables?.issues||[]),{id,jobCard:qaJob.no,department:'Painting',type:'issued',locked:true,
    clientRequestId:id,createdBy:manager.id,lines:[{materialId,brandId,unit:'Liter',quantity:1}],...extra}]};
  return request(manager,{action:'save',expected_revision:latest.revision,data:snapshot});
 };
 for(const response of [await saveIssue(forgedId,{stockReceipts:[]}),await saveIssue(legacyId)]){
  denied(response,403,'consumables_correction_forbidden');
  assert.equal(response.body.message,'painting_issue_stock_server_owned');
 }
 assert.equal((await row(`select count(*)::int n from public.workshop_state w,
 jsonb_array_elements(coalesce(w.data->'consumables'->'issues','[]')) x where w.id='main' and x->>'id'=any($1::text[])`,[[forgedId,legacyId]])).n,0);
 console.log('PASS legacy HTTP save rejects forged receipts and receipt-free Painting creation');

 const freeze=await db.query('update public.zukait_ns2_write_control set frozen=true where id and not frozen');
 ownsFreeze=freeze.rowCount===1;
 assert.ok(ownsFreeze,'QA was already frozen by another operator');
 const after={countedQuantity:7,reason:'Synthetic QA freeze retry'};
 try{
  denied(await write(accountant,'freeze-retry','ADJUST',after),423,'stock_writes_frozen');
  assert.deepEqual(quantities(ok(await balance(manager)).item),[8,0,16]);
  assert.equal((await row('select count(*)::int n from public.zukait_stock_request_receipts where request_id=$1',[prefix+'-freeze-retry'])).n,0);
 }finally{
  await db.query('update public.zukait_ns2_write_control set frozen=false where id and frozen');
  ownsFreeze=false;
 }
 const retried=ok(await write(accountant,'freeze-retry','ADJUST',after));
 assert.equal(Number(retried.receipt.physical),7);
 assert.deepEqual(quantities(ok(await balance(manager)).item),[7,0,14]);
 assert.deepEqual(await row(`select count(*)::int movements,sum(physical_delta)::float8 physical,sum(cost_delta)::float8 value
  from public.zukait_stock_movements where material_id=$1 and brand_id=$2`,[materialId,brandId]),{movements:3,physical:7,value:14});
 console.log('PASS freeze returns HTTP 423, allows stock reads and leaves the same request safe to retry after thaw');
}catch(error){
 console.error('FAIL',error.message?.replaceAll(target.href,'[QA connection]').replace(/postgres(?:ql)?:\/\/\S+/g,'[QA connection]'));
 process.exitCode=1;
}finally{
 try{
  if(ownsFreeze)await db.query('update public.zukait_ns2_write_control set frozen=false where id and frozen');
  if(fixture){
   await db.query('begin');
   try{
    await db.query("delete from public.zukait_invoice_price_applications where request_id=$1",[prefix+'-price']);
    await db.query("delete from public.zukait_purchase_invoice_audit where invoice_id in (select id from public.zukait_purchase_invoices where request_id=$1)",[prefix+'-invoice']);
    await db.query("delete from public.zukait_purchase_invoice_references where invoice_id in (select id from public.zukait_purchase_invoices where request_id=$1)",[prefix+'-invoice']);
    await db.query("delete from public.zukait_purchase_invoices where request_id=$1",[prefix+'-invoice']);
    await db.query("delete from public.zukait_stock_movements where material_id=$1",[prefix+'-invoice']);
    await db.query("delete from public.zukait_stock_balances where material_id=$1",[prefix+'-invoice']);
    await db.query("delete from public.zukait_stock_material_keys where material_id=$1",[prefix+'-invoice']);
    await db.query("delete from public.zukait_stock_brand_keys where brand_id=$1",[prefix+'-invoice']);
    await db.query('delete from public.zukait_stock_movements where material_id=$1 and brand_id=$2',[materialId,brandId]);
    await db.query('delete from public.zukait_stock_request_receipts where actor_id=any($1::text[])',[ids]);
    await db.query('delete from public.zukait_stock_balances where material_id=$1 and brand_id=$2',[materialId,brandId]);
    await db.query('delete from public.zukait_stock_material_keys where material_id=$1',[materialId]);
    await db.query('delete from public.zukait_stock_brand_keys where brand_id=$1',[brandId]);
    await db.query('delete from public.staff_sessions where user_id=any($1::text[])',[ids]);
    await db.query('delete from public.staff_credentials where user_id=any($1::text[])',[ids]);
    await db.query('commit');
    console.log('PASS synthetic accounts, sessions, stock, movements and receipts removed');
   }catch(error){await db.query('rollback');throw error;}
  }
  if(locked)await db.query('select pg_advisory_unlock(817263542)');
 }catch(error){
  console.error('FAIL cleanup for '+prefix+': '+error.message);
  process.exitCode=1;
 }finally{if(connected)await db.end();}
}
