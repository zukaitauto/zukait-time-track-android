const fs=require('fs'),crypto=require('crypto');
const out=process.argv[2]||'work'; fs.mkdirSync(out,{recursive:true});
const run='qa64-'+crypto.randomUUID();const users={};
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
const j=x=>q(JSON.stringify(x))+'::jsonb';
let pos=10000; let sql='BEGIN;\n';
for(const kind of ['auto','resume','normal','idstart','conflict','duplicate','manager','revoked','inactive','mustchange']){
 const id=run+'-'+kind,token=crypto.randomBytes(32).toString('hex');users[kind]={id,token};
 const hash=crypto.createHash('sha256').update(token).digest('hex');
 sql+=`INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) VALUES(${q(id)},'Step 6.4 fixture',${q(kind==='manager'?'Manager':'Employee')},'Mechanical','unusable-'||gen_random_uuid()::text,gen_random_uuid()::text,${kind!=='inactive'},${kind==='mustchange'});\n`;
 sql+=`INSERT INTO public.staff_sessions(token_hash,user_id,revoked_at) VALUES(${q(hash)},${q(id)},${kind==='revoked'?'now()':'NULL'});\n`;
 if(['manager','revoked','inactive','mustchange'].includes(kind))continue;
 const a={id:id+'-a',emp:id,job:kind==='idstart'?'ID001':'QA64-JC',completed:false,cancelled:false,rework:true,metadata:{preserve:1}};
 sql+=`INSERT INTO private.qa_timer_assignment_records(id,source_revision,record,record_position) SELECT ${q(a.id)},revision,${j(a)},${pos++} FROM public.workshop_state WHERE id='main';\n`;
 if(['auto','resume','conflict','duplicate'].includes(kind)){
  const h={id:id+'-h',emp:id,job:'ID001',completed:kind==='duplicate',reason:'parts',metadata:{preserve:2}};
  const s={id:id+'-idle',emp:id,job:'ID001',assignmentId:h.id,start:1000,end:kind==='duplicate'?2000:null,reason:'parts',metadata:{preserve:3}};
  sql+=`INSERT INTO private.qa_timer_assignment_records(id,source_revision,record,record_position) SELECT ${q(h.id)},revision,${j(h)},${pos++} FROM public.workshop_state WHERE id='main';\n`;
  sql+=`INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT ${q(s.id)},revision,${j(s)},${pos++} FROM public.workshop_state WHERE id='main';\n`;
 }
 if(['resume','conflict'].includes(kind)){
  const s={id:id+'-prior',emp:id,job:'QA64-JC',assignmentId:a.id,start:500,end:kind==='resume'?900:null,paused:kind==='resume',finished:false};
  sql+=`INSERT INTO private.qa_timer_session_records(id,source_revision,record,record_position) SELECT ${q(s.id)},revision,${j(s)},${pos++} FROM public.workshop_state WHERE id='main';\n`;
 }
 if(kind==='duplicate'){
  const audit={id:id+'-request',type:'START',emp:id,job:'QA64-JC',assignmentId:a.id,sessionId:id+'-new',clientAt:123,serverAt:2000,status:'Working',confirmed:true,deviceId:'original-device',autoStoppedSessionIds:[id+'-idle'],autoStoppedAssignmentIds:[id+'-h']};users[kind].audit=audit;
  sql+=`INSERT INTO private.qa_timer_audit_records(request_id,source_revision,record,record_position) SELECT ${q(audit.id)},revision,${j(audit)},${pos++} FROM public.workshop_state WHERE id='main';\n`;
 }
}
sql+='COMMIT;';fs.writeFileSync(out+'/http-fixtures.sql',sql);fs.writeFileSync(out+'/http-config.json',JSON.stringify({run,users}));
let cleanup=`BEGIN; UPDATE public.staff_sessions SET revoked_at=now() WHERE user_id LIKE ${q(run+'-%')};\n`;
for(const [table,col] of [['qa_timer_audit_records','request_id'],['qa_timer_session_records','id'],['qa_timer_assignment_records','id']])cleanup+=`DELETE FROM private.${table} WHERE ${col} LIKE ${q(run+'-%')};\n`;
cleanup+=`DELETE FROM public.staff_sessions WHERE user_id LIKE ${q(run+'-%')}; DELETE FROM public.staff_credentials WHERE user_id LIKE ${q(run+'-%')}; COMMIT;`;
fs.writeFileSync(out+'/http-cleanup.sql',cleanup);console.log('Prepared synthetic Step 6.4 fixtures and cleanup');
