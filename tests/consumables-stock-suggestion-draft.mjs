import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table staff_credentials(user_id text primary key,role text not null,active boolean default true,must_change boolean default false);
    create table staff_sessions(token_hash text primary key,user_id text references staff_credentials,revoked_at timestamptz);
    insert into staff_credentials(user_id,role) values ('s','Supervisor'),('other','Supervisor'),('m','Manager'),('a','Accountant');
    insert into staff_sessions(token_hash,user_id) values ('s','s'),('other','other'),('m','m'),('a','a');
  `);
  for(const name of ['COMPACT_FOUNDATION','COMPACT_RPC','SUGGESTION_DRAFT'])
    await db.exec(readFileSync('supabase/staged/CONSUMABLES_STOCK_'+name+'.sql','utf8'));
  await db.exec(`
    insert into zukait_stock_material_keys(material_id,unit,department) values
      ('clear','Liter','Both'),('hardener','Liter','Painting'),('mechanical','Liter','Mechanical');
    insert into zukait_stock_brand_keys(brand_id) values ('brand');
    insert into zukait_stock_balances(material_id,brand_id,unit,physical,reserved,stock_value) values
      ('clear','brand','Liter',20,0,100),('hardener','brand','Liter',2,0,10),('mechanical','brand','Liter',10,0,50);
  `);
  const line=(materialId,quantity)=>({materialId,brandId:'brand',quantity});
  const save=async(id,revision,lines,{session='s',draft='d1',job='JC100'}={})=>
    (await db.query('select public.zukait_stock_save_suggestion_draft($1,$2,$3,$4,$5,$6::jsonb) result',
      [session,id,draft,job,revision,JSON.stringify(lines)])).rows[0].result;
  const balance=async(material='clear')=>{
    const r=(await db.query('select physical,reserved,stock_value from zukait_stock_balances where material_id=$1',[material])).rows[0];
    return [Number(r.physical),Number(r.reserved),Number(r.stock_value)];
  };
  const first=await save('save1',0,[line('clear',5)]);
  assert.equal(first.revision,1);
  assert.deepEqual(await balance(),[20,5,100]);
  assert.deepEqual(await save('save1',0,[line('clear',5)]),first);
  assert.deepEqual(await balance(),[20,5,100]);
  await assert.rejects(save('save1',0,[line('clear',6)]),/REQUEST_ID_CONFLICT/);
  await assert.rejects(save('stale',0,[line('clear',4)]),/SUGGESTION_REVISION_CONFLICT/);
  await assert.rejects(save('other',1,[line('clear',4)],{session:'other'}),/STOCK_FORBIDDEN/);
  await assert.rejects(save('accountant',1,[line('clear',4)],{session:'a'}),/STOCK_FORBIDDEN/);
  await assert.rejects(save('wrong-job',1,[line('clear',4)],{job:'JC999'}),/STOCK_FORBIDDEN/);
  await assert.rejects(save('atomic-fail',1,[line('clear',8),line('hardener',3)]),/INSUFFICIENT_STOCK/);
  assert.deepEqual(await balance(),[20,5,100]);
  assert.deepEqual(await balance('hardener'),[2,0,10]);
  await assert.rejects(save('department',1,[line('mechanical',1)]),/INVALID_SUGGESTION_STOCK_PAIR/);
  await assert.rejects(save('duplicate',1,[line('clear',1),line('clear',2)]),/INVALID_SUGGESTION_LINE/);
  const increased=await save('save2',1,[line('clear',8),line('hardener',1)]);
  assert.equal(increased.revision,2);
  assert.equal(increased.lines.find(x=>x.materialId==='clear').reservationId,first.lines[0].reservationId);
  assert.deepEqual(await balance(),[20,8,100]);
  await assert.rejects(save('other-draft',0,[line('clear',13)],{draft:'d2',job:'JC101'}),/INSUFFICIENT_STOCK/);
  const reduced=await save('save3',2,[line('clear',3)]);
  assert.equal(reduced.revision,3);
  assert.deepEqual(await balance(),[20,3,100]);
  assert.deepEqual(await balance('hardener'),[2,0,10]);
  await save('cancel',3,[]);
  assert.deepEqual(await balance(),[20,0,100]);
  const movement=(await db.query('select action,physical_delta,actor_id from zukait_stock_movements order by id')).rows;
  assert.deepEqual(movement.map(x=>x.action),['RESERVE','CHANGE','RESERVE','CHANGE','CANCEL','CANCEL']);
  assert.ok(movement.every(x=>Number(x.physical_delta)===0&&x.actor_id==='s'));
  console.log('Draft reservation transactional regression passed');
} finally {
  await db.close();
}
