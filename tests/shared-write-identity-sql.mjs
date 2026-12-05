import fs from 'node:fs';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try{
await db.exec(`create schema private;create role anon;create role authenticated;create role service_role;
create table public.staff_credentials(user_id text primary key,role text,active boolean);
create table private.workshop_job_identity_control(singleton boolean,enabled boolean,epoch bigint);insert into private.workshop_job_identity_control values(true,true,1);
create table public.workshop_job_numbers(stable_job text primary key,current_number text unique);
create table public.workshop_job_number_aliases(number text primary key,stable_job text);
create table private.workshop_job_creation_identity(request_id uuid primary key,actor_id text,command jsonb,stable_job text,result jsonb);
create table public.workshop_reception_commands(request_id uuid primary key,actor_id text,command jsonb,result jsonb);
create table public.workshop_v2_events(event_id text primary key,entity_id text,actor_id text,device_id text,event_type text,client_time timestamptz,server_time timestamptz default now(),revision bigint,payload jsonb);
create table public.workshop_v2_jobcards(job_card text primary key);
create view public.workshop_job_number_directory as select current_number as number,stable_job,current_number from public.workshop_job_numbers;
create function public.zukait_job_number_key(text) returns text language sql immutable as 'select upper(trim($1))';
create function public.zukait_v2_commit_event(p_event_id text,p_entity_id text,p_actor_id text,p_device_id text,p_event_type text,p_client_time timestamptz,p_revision bigint,p_payload jsonb)
returns table(event_id text,server_time timestamptz,revision bigint,inserted boolean) language plpgsql as $$declare v public.workshop_v2_events;begin
select * into v from public.workshop_v2_events e where e.event_id=p_event_id;
if found then if v.entity_id<>p_entity_id or v.actor_id<>p_actor_id or v.payload<>p_payload then raise exception 'event_id_conflict';end if;
return query select v.event_id,v.server_time,v.revision,false;return;end if;
if not exists(select 1 from public.workshop_job_numbers where stable_job=p_entity_id) then raise exception 'job_identity_allocation_required';end if;
if p_payload->>'jobType'='INSURANCE' then raise exception 'insurance_job_requires_approved_reception';end if;
insert into public.workshop_v2_events(event_id,entity_id,actor_id,device_id,event_type,client_time,revision,payload) values(p_event_id,p_entity_id,p_actor_id,p_device_id,p_event_type,p_client_time,p_revision,p_payload) returning * into v;
insert into public.workshop_v2_jobcards values(p_entity_id);return query select v.event_id,v.server_time,v.revision,true;end$$;
insert into public.staff_credentials values('M','Manager',true),('S','Supervisor',true),('E','Employee',true),('P','Purchaser',true),('R','Receptionist',true),('A','Accountant',true);`);
await db.exec(fs.readFileSync('supabase/sql/shared_write_identity_recovery.sql','utf8'));
const make=(id,no)=>({eventId:id,type:'JOB_CREATED',entityId:no,actorId:'S',deviceId:'QA',clientTime:'2026-12-05T12:00:00Z',serverRevision:null,payload:{jobCard:no,registration:'QA',vehicleMake:'Qa',vehicleYear:'2026',jobType:'CASH'}});
const create=(actor,e)=>db.query('select public.zukait_v2_commit_job_identity($1,$2) result',[actor,e]).then(r=>r.rows[0].result);
const recover=(actor,action,request)=>db.query('select public.zukait_confirm_write_receipt($1,$2,$3) result',[actor,action,request]).then(r=>r.rows[0].result);
const event=make('evt-1','98620901'),r=await create('S',event);assert.equal(r.events[0].inserted,true);
const mapping=(await db.query('select * from public.workshop_job_numbers')).rows[0];assert.notEqual(mapping.stable_job,event.entityId);assert.equal(mapping.current_number,event.entityId);
assert.equal((await create('S',event)).events[0].inserted,false);assert.equal((await db.query('select count(*)::int n from public.workshop_v2_events')).rows[0].n,1);
await assert.rejects(create('S',{...event,payload:{...event.payload,registration:'changed'}}),/event_id_conflict/);
await assert.rejects(create('S',make('evt-other',event.entityId)),/job_number_duplicate/);
for(const role of ['E','P','R','A'])await assert.rejects(create(role,{...make('evt-'+role,'98620902'),actorId:role}),/job_create_forbidden/);
const manager=make('evt-M','98620903');manager.actorId='M';assert.equal((await create('M',manager)).events[0].inserted,true);
await assert.rejects(create('S',{...make('evt-bad','98620904'),payload:{...make('evt-bad','98620904').payload,jobType:'INSURANCE'}}),/insurance_job_requires_approved_reception/);
assert.equal((await db.query("select count(*)::int n from public.workshop_job_numbers where current_number='98620904'")).rows[0].n,0,'Rejected projection rolls back identity allocation');
await db.exec("insert into public.workshop_job_number_aliases values('98620905','HISTORICAL');");assert.equal((await create('S',make('evt-reuse','98620905'))).events[0].inserted,true);assert.equal((await db.query("select stable_job from public.workshop_job_number_aliases where number='98620905'")).rows[0].stable_job,'HISTORICAL');
const body={action:'v2_commit_event',event};await db.exec('begin read only');assert.equal((await recover('S',body.action,body)).confirmed_receipt,true);await db.exec('rollback');
assert.equal(await recover('M',body.action,body),null);assert.equal(await recover('S',body.action,{...body,event:{...event,payload:{...event.payload,registration:'wrong'}}}),null);
const command={operation:'CREATE_DIRECT_JOB',request_id:'12345678-1234-4234-8234-123456789012',job_card:'98620906',reason:'QA'};
await db.query('insert into private.workshop_job_creation_identity values($1,$2,$3,$4,$5)',[command.request_id,'S',command,'INTERNAL',{ok:true,job_card:'INTERNAL'}]);
assert.equal((await recover('S','reception',{command})).confirmed_receipt,true);
assert.equal(await recover('M','reception',{command}),null);assert.equal(await recover('S','reception',{command:{...command,job_card:'different'}}),null);
for(const role of ['anon','authenticated'])for(const fn of ['zukait_confirm_write_receipt(text,text,jsonb)','zukait_v2_commit_job_identity(text,jsonb)'])assert.equal((await db.query('select has_function_privilege($1,$2,\'execute\') allowed',[role,'public.'+fn])).rows[0].allowed,false);
console.log('PASS shared SQL: atomic opaque identity allocation, original claims, duplicates, number collision/reuse, rollback, all six role boundaries, exact read-only receipts and denied public RPC access.');
}finally{await db.close();}

