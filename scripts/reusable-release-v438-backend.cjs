'use strict';
// V438 policy is intentionally scoped to the QA-verified identity release.
// No deployment, activation or database writes are performed by this validator.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const qa='43c81675a86ccacd8a29f68aaf139094e6094772';
const base='fecf8a5937a69ef0eb82616df1a6714b1b40ce55';
const production='pjknotnjkufadqavcmii';
const prefix='supabase/functions/workshop-api/';
const migrations=['20261203125550','20261203131833'];
const backendPaths=[
 prefix+'index.ts',prefix+'job_number_rules.js',
 'supabase/migrations/20261203125550_job_identity_reusable_numbers.sql',
 'supabase/migrations/20261203131833_job_identity_relationship.sql'
].sort();
const run=args=>execFileSync('git',args,{maxBuffer:16*1024*1024,timeout:30000});
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

function verifyPublisherSource(candidate,git=run){
 assert.equal(candidate.versionName,'V438');
 assert.equal(candidate.versionCode,401);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 const source=candidate.sourceCommit;
 git(['merge-base','--is-ancestor',qa,source]);
 // A reviewed policy update can change release infrastructure, but never the
 // already QA-qualified client/backend/migration bytes for this exception.
 assert.equal(git(['diff','--name-only',qa,source,'--','app','supabase','package.json','package-lock.json','docs/job-number-identity']).toString(),'','QA-qualified application or database source changed');
 const changes=git(['diff','--no-renames','--name-only','-z',base,source,'--','supabase/']).toString().split('\0').filter(Boolean).sort();
 assert.deepEqual(changes,backendPaths,'Unexpected V438 backend or migration changes');
 assert.ok(git(['show',source+':app/src/main/assets/offline_test.html']).toString().includes('window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true'),'Stock preview guard missing');
}

function verifySchemaEvidence(rows){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Independent V438 database readback required');
 const r=rows[0];
 assert.deepEqual(r.migrations,migrations,'V438 migrations not recorded');
 for(const key of ['unique_current_number','identity_rpc','session_relationship','availability_rpc','number_guard','state_guard_trigger','projection_guard_trigger','correction_preserved','old_number_unclaimed','identity_control_present'])
  assert.equal(r[key],true,'V438 production schema check failed: '+key);
 // Keep reuse disabled until both clients have been published and checked.
 assert.equal(r.enabled,false,'V438 identity activation must remain staged before client publication');
 assert.ok(Number.isSafeInteger(r.epoch)&&r.epoch>0,'Invalid numbering epoch');
 return {migrationVersions:r.migrations,identityEnabled:r.enabled,epoch:r.epoch};
}

function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,git=run){
 verifyPublisherSource(candidate,git);
 assert.equal(previous.sourceCommit,base);
 assert.equal(previous.versionName,'V437');
 assert.equal(previous.versionCode,400);
 for(const key of ['slug','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256'])
  assert.equal(before[key],after[key],'Production changed during readback: '+key);
 assert.equal(after.slug,'workshop-api');assert.equal(after.status,'ACTIVE');
 assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.ok(Number.isSafeInteger(after.version)&&after.version>163,'V438 production API not deployed');
 assert.match(after.ezbr_sha256,/^[a-f0-9]{64}$/);
 assert.notEqual(after.ezbr_sha256,'69e45424f54af58b4278a295a46b940493311a32de1fd1fd68b18fa83a68a5c1');
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']]){
  assert.ok(typeof after[key]==='string'&&after[key].includes('/user_fn_'+production+'_')&&after[key].endsWith('/source/'+file),'Incorrect production project or function path');
 }
 const inventory=[];
 function walk(dir,sub=''){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const name=sub+entry.name;
   assert.ok(/^[\w.-]+$/.test(entry.name)&&entry.name!=='.'&&entry.name!=='..');
   const file=path.join(dir,entry.name);
   if(entry.isDirectory())walk(file,name+'/');
   else{
    assert.ok(entry.isFile(),'Unexpected readback entry '+name);
    assert.deepEqual(fs.readFileSync(file),git(['show',candidate.sourceCommit+':'+prefix+name]),'Git source mismatch: '+name);
    inventory.push(name);
   }
  }
 }
 walk(directory);
 inventory.sort();
 // Exact deployed inventory was independently read from QA v66 and production
 // v163. QA changed only the deployed index.ts; source also changes the
 // separately retained job_number_rules.js and the two migrations.
 assert.equal(inventory.length,62,'Unexpected production bundle size');
 assert.equal(hash(inventory.join('\n')),'b9c1ebd4931423ebf3acac28efe35be41acf4e1b8c71ed0134fcd168ba6250e9','Unexpected production bundle inventory');
 assert.ok(inventory.includes('index.ts')&&inventory.includes('deno.json'));
 return {backendChanged:true,productionVersion:after.version,...verifySchemaEvidence(schema)};
}
module.exports={verifyPublisherSource,verifyDownloadedProduction,verifySchemaEvidence,backendPaths};
