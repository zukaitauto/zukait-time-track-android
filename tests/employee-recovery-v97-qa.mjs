import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
const ref='omqgkqknbdcnotabffek';
const url=new URL(process.env.QA_DB_URL||'');
assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&/^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(url.hostname)&&url.username==='postgres.'+ref&&url.pathname==='/postgres');
url.searchParams.set('sslmode','require');
url.searchParams.set('uselibpqcompat','true');
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000});
const id='recovery-qa-'+randomUUID(), token=randomBytes(32).toString('hex');
async function request(payload,session=token){
 const r=await fetch('https://'+ref+'.supabase.co/functions/v1/workshop-api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',apikey:'sb_publishable_DBp6FI8Z4ThAq_4LXrZXSg_Xw2uPPgO','x-zukait-session':session},body:JSON.stringify(payload)});
 return {status:r.status,body:await r.json()};
}
let connected=false;
try{
 await db.connect();connected=true;
 await db.query("insert into public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change) values($1,'Recovery QA','Employee','QA','!','!',true,false)",[id]);
 await db.query('insert into public.staff_sessions(user_id,token_hash) values($1,$2)',[id,createHash('sha256').update(token).digest('hex')]);
 const invalid=await request({action:'revision'},'invalid-recovery-qa');
 assert.equal(invalid.status,401);
 const revision=await request({action:'revision'});
 assert.equal(revision.status,200);
 assert.equal(revision.body.ok,true);
 console.log('PASS authenticated employee revision and invalid session rejection');
 console.log('PAUSE mutation and duplicate HTTP acceptance NOT_RUN: synthetic job fixture required');
}catch(e){console.error('FAIL',String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1;}
finally{if(connected){try{await db.query('delete from public.staff_sessions where user_id=$1',[id]);await db.query('delete from public.staff_credentials where user_id=$1',[id]);}finally{await db.end();}}}
