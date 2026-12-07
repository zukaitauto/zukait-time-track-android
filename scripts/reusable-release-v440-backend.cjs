'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const reviewed='ca3817d7c892731895c09f93b8ef44203e0dfb0d';
const previousSource='1a520befba1baa9d205794a5255cdb59728bc11d';
const prefix='supabase/functions/workshop-api/';
function verifySchemaEvidence(rows,source,run=git){
 assert.ok(Array.isArray(rows)&&rows.length===2);
 const sql=run(['show',source+':supabase/sql/shared_write_identity_recovery.sql']).toString();
 for(const [i,name] of ['zukait_confirm_write_receipt','zukait_v2_commit_job_identity'].entries()){
  const r=rows[i],sig=name==='zukait_confirm_write_receipt'?'text,text,jsonb':'text,jsonb';
  assert.equal(r.signature,'public.'+name+'('+sig+')');
  for(const key of ['installed','invoker_only','volatility_ok','search_path_ok','anon_denied','authenticated_denied','service_allowed','public_denied']) assert.equal(r[key],true,name+': '+key);
  const start=sql.indexOf('create or replace function public.'+name+'(');
  assert.ok(start>=0);
  const expected=sql.slice(start).split('as $fn$')[1].split('$fn$')[0];
  const actual=r.definition.match(/AS (\$[^$]*\$)([\s\S]*?)\1/i);
  assert.ok(actual,'Missing function body');
  // Normalize only the three known declaration indentation differences; preserve all executable text.
  const normalize=body=>body.trim().replace(/^ (legacy public\.workshop_reception_commands; result jsonb; event_row jsonb;|command jsonb:=jsonb_build_object\([^\n]+\);|event_rows jsonb; result jsonb;)$/gm,'$1');
  assert.equal(normalize(actual[2]),normalize(expected),'Function body mismatch: '+name);
 }
}
function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V440');assert.equal(candidate.versionCode,403);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 assert.equal(run(['diff','--name-only',previousSource,candidate.sourceCommit,'--','supabase']).toString(),'supabase/functions/workshop-api/time_management_rules.js\n','Unexpected backend change');
 assert.equal(run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase','package.json','package-lock.json']).toString(),'','Candidate application differs from reviewed source');
 return true;
}
function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V439');assert.equal(previous.versionCode,402);assert.equal(previous.sourceCommit,previousSource);
 for(const k of ['slug','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256'])assert.equal(before[k],after[k]);
 assert.equal(after.slug,'workshop-api');assert.equal(after.status,'ACTIVE');assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.ok(Number.isSafeInteger(after.version)&&after.version>=167);
 assert.match(after.ezbr_sha256,/^[a-f0-9]{64}$/);
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']])assert.ok(after[key].includes('/user_fn_pjknotnjkufadqavcmii_')&&after[key].endsWith('/source/'+file));
 const inventory=[];
 function walk(dir,sub=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){assert.match(e.name,/^[\w.-]+$/);const n=sub+e.name,f=path.join(dir,e.name);if(e.isDirectory())walk(f,n+'/');else{assert.ok(e.isFile());assert.deepEqual(fs.readFileSync(f),run(['show',candidate.sourceCommit+':'+prefix+n]),'Backend mismatch: '+n);inventory.push(n);}}}
 walk(directory);inventory.sort();
 assert.equal(inventory.length,62);assert.equal(crypto.createHash('sha256').update(inventory.join('\n')).digest('hex'),'b9c1ebd4931423ebf3acac28efe35be41acf4e1b8c71ed0134fcd168ba6250e9');
 verifySchemaEvidence(schema,candidate.sourceCommit,run);
 return {backendChanged:true,productionVersion:after.version};
}
module.exports={verifyDownloadedProduction,verifySchemaEvidence,verifyPublisherSource};
