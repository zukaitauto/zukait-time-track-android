'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const reviewed='091f82dc9e725a36fc53efa499d978e3a69e0105';
const previousSource='f3e22789f34e27cff133199030c0e30cfa079eb9';
const prefix='supabase/functions/workshop-api/';
const guard='supabase/sql/pending_materials_live_status_guard.sql';
const allowed=[prefix+'extensions/material_nil_policy.js',prefix+'index.ts',guard].sort();
function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V441');assert.equal(candidate.versionCode,404);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 const diff=(a,b)=>run(['diff','--name-only',a,b,'--','supabase']).toString().trim().split('\n').filter(Boolean).sort();
 assert.deepEqual(diff(previousSource,candidate.sourceCommit),allowed,'Unexpected backend change');
 assert.deepEqual(diff(reviewed,candidate.sourceCommit),[],'Backend differs from reviewed source');
 return true;
}
function verifySchemaEvidence(rows,source,run=git){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one guard readback row');
 const r=rows[0];
 for(const k of ['guard_installed','invoker_only','search_path_ok','trigger_enabled'])assert.equal(r[k],true,k);
 const expected=run(['show',source+':'+guard]).toString().split('as $fn$')[1].split('$fn$')[0];
 assert.equal(r.body.trim(),expected.trim(),'Guard body mismatch');
}
function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V440');assert.equal(previous.versionCode,403);assert.equal(previous.sourceCommit,previousSource);
 for(const k of ['slug','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256'])assert.equal(before[k],after[k]);
 assert.equal(after.slug,'workshop-api');assert.equal(after.status,'ACTIVE');assert.equal(after.version,170);
 assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.equal(after.ezbr_sha256,'7af272f0b73cc529a666e5404f44ac3d17ca31d4b2f162155096e01cfc1dfaa5');
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']])assert.ok(after[key].includes('/user_fn_pjknotnjkufadqavcmii_')&&after[key].endsWith('/source/'+file));
 const expected=run(['ls-tree','-r','--name-only',candidate.sourceCommit,'--',prefix]).toString().trim().split('\n').map(n=>n.slice(prefix.length)).sort();
 assert.equal(expected.length,67,'Unexpected repository inventory');
 const inventory=[];
 function walk(dir,sub=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){assert.match(e.name,/^[\w.-]+$/);const n=sub+e.name,f=path.join(dir,e.name);if(e.isDirectory())walk(f,n+'/');else{assert.ok(e.isFile());assert.deepEqual(fs.readFileSync(f),run(['show',candidate.sourceCommit+':'+prefix+n]),'Backend mismatch: '+n);inventory.push(n);}}}
 walk(directory);inventory.sort();
 // Deployment inventory is pinned independently by the exact V170 bundle digest.
 assert.equal(inventory.length,63);
 verifySchemaEvidence(schema,candidate.sourceCommit,run);
 return {backendChanged:true,productionVersion:after.version};
}
module.exports={verifyPublisherSource,verifySchemaEvidence,verifyDownloadedProduction};
