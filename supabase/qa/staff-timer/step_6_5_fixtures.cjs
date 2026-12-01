// QA-only disposable identities. Token config must never be committed.
const fs=require('node:fs'),crypto=require('node:crypto');
const out=process.argv[2];if(!out)throw Error('scratch directory required');fs.mkdirSync(out,{recursive:true});
const run=crypto.randomUUID(),users={};const q=x=>"'"+String(x).replaceAll("'","''")+"'",j=x=>q(JSON.stringify(x))+'::jsonb';
let sql='BEGIN;\n',pos=20000;
for(const kind of ['auto','loss','failure','other','manager','revoked','inactive','mustchange','outside']){
 const emp=(kind==='outside'?'qa65-outside-':'qa65-emp-')+run+'-'+kind;
 const token=crypto.randomBytes(32).toString('hex'),hash=crypto.createHash('sha256').update(token).digest('hex');
 const id=s=>'qa65-'+s+'-'+run+'-'+kind;
 const u={id:emp,token,hash,job:id('job'),aid:id('assignment'),sid:id('session'),rid:id('request')};users[kind]=u;
 sql+=`INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) VALUES(${q(emp)},'Step 6.5 synthetic',${q(kind==='manager'?'Manager':'Employee')},'Mechanical','unusable-'||gen_random_uuid()::text,gen_random_uuid()::text,${kind!=='inactive'},${kind==='mustchange'});\n`;
 sql+=`INSERT INTO public.staff_sessions(token_hash,user_id,revoked_at) VALUES(${q(hash)},${q(emp)},${kind==='revoked'?'now()':'NULL'});\n`;
 if(!['auto','loss','failure','other'].includes(kind))continue;
 const a={id:u.aid,emp,job:u.job,completed:false,cancelled:false,rework:true,metadata:{preserve:1}};
 const add=(table,key,value)=>{sql+=`INSERT INTO private.qa_timer_${table}_records(${key},source_revision,record,record_position) SELECT ${q(value.id)},revision,${j(value)},${pos++} FROM public.workshop_state WHERE id='main';\n`};
 add('assignment','id',a);
 if(['auto','loss','failure'].includes(kind))for(let i=0;i<(kind==='auto'?2:1);i++){
 const h={id:u.aid+'-idle'+i,emp,job:'ID001',completed:false,reason:'parts',metadata:{preserve:2}};
 const s={id:u.sid+'-idle'+i,emp,job:'ID001',assignmentId:h.id,start:kind==='failure'?4102444800000:1000,end:null,reason:'parts',metadata:{preserve:3}};
 add('assignment','id',h);add('session','id',s);
 }
}
sql+='COMMIT;';fs.writeFileSync(out+'/fixtures.sql',sql);fs.writeFileSync(out+'/config.json',JSON.stringify({run,users}));
const ids=Object.values(users).map(u=>q(u.id)).join(',');
let cleanup=`BEGIN; UPDATE public.staff_sessions SET revoked_at=now() WHERE user_id IN (${ids});\n`;
for(const [table,key]of [['audit','request_id'],['session','id'],['assignment','id']])cleanup+=`DELETE FROM private.qa_timer_${table}_records WHERE record->>'emp' IN (${ids}) AND ${key} LIKE 'qa65-%';\n`;
cleanup+=`DELETE FROM public.staff_sessions WHERE user_id IN (${ids}); DELETE FROM public.staff_credentials WHERE user_id IN (${ids}); COMMIT;`;
fs.writeFileSync(out+'/cleanup.sql',cleanup);
fs.writeFileSync(out+'/repair.sql',`UPDATE private.qa_timer_session_records SET record=jsonb_set(record,'{start}','1000') WHERE id=${q(users.failure.sid+'-idle0')} AND record->>'emp'=${q(users.failure.id)};`);
fs.writeFileSync(out+'/revoke.sql',`UPDATE public.staff_sessions SET revoked_at=now() WHERE user_id=${q(users.auto.id)};`);
console.log('Prepared nine synthetic staff identities and cleanup');
