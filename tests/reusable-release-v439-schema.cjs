'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {verifySchemaEvidence}=require('../scripts/reusable-release-v439-backend.cjs');
const sql=fs.readFileSync('supabase/sql/shared_write_identity_recovery.sql','utf8');
const run=()=>Buffer.from(sql);
const keys=['installed','invoker_only','volatility_ok','search_path_ok','anon_denied','authenticated_denied','service_allowed','public_denied'];
const rows=['zukait_confirm_write_receipt','zukait_v2_commit_job_identity'].map((name,i)=>{
 const body=sql.slice(sql.indexOf('create or replace function public.'+name+'(')).split('as $fn$')[1].split('$fn$')[0];
 return {signature:'public.'+name+(i?'(text,jsonb)':'(text,text,jsonb)'),...Object.fromEntries(keys.map(k=>[k,true])),definition:'AS $function$'+body+'$function$'};
});
const verify=r=>verifySchemaEvidence(r,'fixture',run);
verify(rows);
const formatted=structuredClone(rows);
for(const row of formatted)row.definition=row.definition.replace(/^ (legacy public\.|command jsonb:=|event_rows jsonb;)/gm,'$1');
verify(formatted);
for(let i=0;i<2;i++){
 for(const key of keys){const bad=structuredClone(rows);bad[i][key]=false;assert.throws(()=>verify(bad));}
 const bad=structuredClone(rows);bad[i].definition=bad[i].definition.replace('begin','begin\n return null;');assert.throws(()=>verify(bad));
}
assert.throws(()=>verify(rows.slice(0,1)));
assert.throws(()=>verify([...rows].reverse()));
console.log('V439 schema validator positive and negative checks passed');
