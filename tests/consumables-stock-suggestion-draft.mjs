import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table workshop_state(id text primary key,data jsonb not null,revision bigint not null default 0);
    insert into workshop_state(id,data) values ('main','{"jobs":[{"no":"JC200"},{"no":"JC201","delivered":true},{"no":"JC202","department":"Mechanical"},{"no":"JC203"},{"no":"JC204"},{"no":"JC204"},{"no":"JC205","cancelled":true}],"consumables":{"issues":[{"jobCard":"JC203"}],"actuals":[]}}');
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
  const publish=async(id,revision,{session='s',draft='d3'}={})=>
    (await db.query('select public.zukait_stock_publish_suggestion_draft($1,$2,$3,$4) result',
      [session,id,draft,revision])).rows[0].result;
  const fresh=await save('new-draft',0,[line('clear',5)],{draft:'d3'});
  await assert.rejects(publish('wrong-owner-publish',1,{session:'other'}),/STOCK_FORBIDDEN/);
  await assert.rejects(publish('stale-publish',2),/SUGGESTION_REVISION_CONFLICT/);
  const beforePublish=(await db.query('select count(*)::int n from zukait_stock_movements')).rows[0].n;
  const published=await publish('publish1',1);
  assert.equal(published.revision,2);
  assert.ok(published.publishedAt);
  assert.equal(published.lines[0].reservationId,fresh.lines[0].reservationId);
  assert.deepEqual(await balance(),[20,5,100]);
  assert.deepEqual(await publish('publish1',1),published);
  await assert.rejects(publish('publish-again',2),/SUGGESTION_DRAFT_PUBLISHED/);
  await assert.rejects(save('edit-published',2,[line('clear',6)],{draft:'d3'}),/SUGGESTION_DRAFT_PUBLISHED/);
  await assert.rejects(save('cancel-published',2,[],{draft:'d3'}),/SUGGESTION_DRAFT_PUBLISHED/);
  assert.deepEqual(await balance(),[20,5,100]);
  assert.equal((await db.query('select count(*)::int n from zukait_stock_movements')).rows[0].n,beforePublish);
  await save('empty-draft',0,[],{draft:'empty'});
  await assert.rejects(publish('empty-publish',1,{draft:'empty'}),/SUGGESTION_RESERVATION_CONFLICT/);
  const issue=async(id,revision,{session='s',draft='d3'}={})=>
    (await db.query('select public.zukait_stock_issue_suggestion_draft($1,$2,$3,$4) result',
      [session,id,draft,revision])).rows[0].result;
  await assert.rejects(issue('unpublished-issue',1,{draft:'empty'}),/SUGGESTION_DRAFT_NOT_PUBLISHED/);
  await assert.rejects(issue('wrong-owner-issue',2,{session:'other'}),/STOCK_FORBIDDEN/);
  await assert.rejects(issue('stale-issue',1),/SUGGESTION_REVISION_CONFLICT/);
  const issued=await issue('issue1',2);
  assert.equal(issued.revision,3);
  assert.ok(issued.issuedAt);
  assert.equal(Number(issued.lines[0].quantity),5);
  assert.equal(Number(issued.lines[0].inventoryCost),25);
  assert.deepEqual(await balance(),[15,0,75]);
  assert.deepEqual(await issue('issue1',2),issued);
  await assert.rejects(issue('issue-again',3),/SUGGESTION_DRAFT_ISSUED/);
  assert.deepEqual(await balance(),[15,0,75]);
  const last=(await db.query('select action,physical_delta,reserved_delta from zukait_stock_movements order by id desc limit 1')).rows[0];
  assert.deepEqual([last.action,Number(last.physical_delta),Number(last.reserved_delta)],['FINALISE',-5,-5]);
  const multi=await save('multi-draft',0,[line('clear',4),line('hardener',1)],{draft:'multi'});
  await publish('multi-publish',multi.revision,{draft:'multi'});
  const multiIssue=await issue('multi-issue',2,{draft:'multi'});
  assert.equal(multiIssue.lines.length,2);
  assert.deepEqual(await balance(),[11,0,55]);
  assert.deepEqual(await balance('hardener'),[1,0,5]);
  assert.deepEqual(await issue('multi-issue',2,{draft:'multi'}),multiIssue);
  assert.deepEqual(await balance(),[11,0,55]);
  const primary=async(operation,job,request=null,revision=null,lines=null,session='s')=>
    (await db.query('select public.zukait_stock_primary_suggestion($1,$2,$3,$4,$5,$6::jsonb) result',
      [session,operation,job,request,revision,lines===null?null:JSON.stringify(lines)])).rows[0].result;
  const before=await primary('GET','jc200');
  assert.equal(before.revision,0);
  assert.deepEqual(before.lines,[]);
  const saved=await primary('SAVE','JC200','primary-save',0,[line('clear',2)]);
  assert.equal(saved.draftId,before.draftId);
  assert.equal(saved.revision,1);
  assert.deepEqual(await balance(),[11,2,55]);
  assert.equal((await primary('GET','jc200')).revision,1);
  assert.deepEqual(await primary('SAVE','jc200','primary-save',0,[line('clear',2)]),saved);
  await assert.rejects(primary('SAVE','JC200','primary-stale',0,[line('clear',3)]),/SUGGESTION_REVISION_CONFLICT/);
  await assert.rejects(primary('GET','JC200',null,null,null,'other'),/STOCK_FORBIDDEN/);
  assert.equal((await primary('GET','JC200',null,null,null,'m')).revision,1);
  for(const no of ['JC201','JC202','JC204','JC205','JC999'])
    await assert.rejects(primary('GET',no),/SUGGESTION_JOB_UNAVAILABLE/);
  await assert.rejects(primary('GET','JC203'),/SUGGESTION_LEGACY_REVIEW_REQUIRED/);
  await assert.rejects(primary('GET','ID001'),/INVALID_SUGGESTION_DRAFT/);
  await primary('SAVE','JC200','primary-cancel',1,[]);
  assert.deepEqual(await balance(),[11,0,55]);
  // Isolated commit boundary stand-in: tests rollback, not production history encoding.
  await db.exec(`
    create function public.zukait_commit_workshop_state_v2(p_revision bigint,p_candidate jsonb,p_actor text,p_live jsonb)
    returns jsonb language plpgsql as $stub$
    begin
      if p_live='[]'::jsonb then return '{"ok":false}'::jsonb; end if;
      update public.workshop_state set data=p_candidate,revision=revision+1 where id='main' and revision=p_revision;
      if not found then return '{"ok":false}'::jsonb;end if;
      return jsonb_build_object('ok',true,'revision',p_revision+1);
    end $stub$;
  `);
  const initialState=(await db.query("select data from workshop_state where id='main'")).rows[0].data;
  const primaryIssue=await primary('SAVE','JC200','primary-issue-save',2,[line('clear',3)]);
  await publish('primary-issue-publish',primaryIssue.revision,{draft:primaryIssue.draftId});
  const issueId=(await db.query("select 'stock-issued:'||md5('JC200') id")).rows[0].id;
  const issueRow={id:issueId,type:'issued',department:'Painting',jobCard:'JC200',
    clientRequestId:'suggestion-bridge:bridge-1',createdBy:'s',createdByRole:'Supervisor',
    locked:true,lines:[{...line('clear',3),unit:'Liter',no:1}]};
  const bridge=async(row=issueRow,live=[{}],rev=0,request='bridge-1')=>
    (await db.query('select public.zukait_stock_commit_primary_issue($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb) result',
      ['s',request,'JC200',4,rev,JSON.stringify(row),JSON.stringify(live)])).rows[0].result;
  await assert.rejects(bridge(issueRow,[{}],99),/SUGGESTION_WORKSHOP_REVISION_CONFLICT/);
  await assert.rejects(bridge({...issueRow,lines:[{...issueRow.lines[0],quantity:4}]}),/SUGGESTION_ISSUE_LINES_MISMATCH/);
  await assert.rejects(bridge(issueRow,[]),/SUGGESTION_WORKSHOP_COMMIT_FAILED/);
  assert.deepEqual(await balance(),[11,3,55]);
  assert.equal((await primary('GET','JC200')).revision,4);
  assert.deepEqual((await db.query("select data from workshop_state where id='main'")).rows[0].data,initialState);
  const result=await bridge();
  assert.equal(result.serverRevision,1);
  assert.deepEqual(await balance(),[8,0,40]);
  assert.deepEqual(await bridge(),result);
  assert.deepEqual(await balance(),[8,0,40]);
  await assert.rejects(bridge({...issueRow,createdBy:'other'}),/REQUEST_ID_CONFLICT/);
  const finalState=(await db.query("select data from workshop_state where id='main'")).rows[0].data;
  assert.deepEqual(finalState,{...initialState,consumables:{...initialState.consumables,issues:[...initialState.consumables.issues,issueRow]}});
  await db.exec("update staff_sessions set revoked_at=now() where token_hash='s'");
  await assert.rejects(publish('publish1',1),/STOCK_FORBIDDEN/);
  await assert.rejects(issue('issue1',2),/STOCK_FORBIDDEN/);
  console.log('Draft reservation, publication and issue transactional regression passed');
} finally {
  await db.close();
}
