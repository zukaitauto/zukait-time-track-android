'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const baseline=require('./reusable-release-v443-production-baseline.json');

const reviewed='2f3f4437f1b02aeee8ee9d184aad56932ec09bfc';
const v172Source='54f556b40ed4ae4618b2b470d2ae15eb8c426128';
const project='pjknotnjkufadqavcmii';
const functionId='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const v172Digest='5dd8c7ca33d6d9c143dcb3d21a06e85110ce5c13da6f481d4838b8cebe373a93';
const previousSource='a900bd7918d1f495fbd2d18b0222907d6828c618';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});

function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V443');
 assert.equal(candidate.versionCode,406);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 const drift=run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase']).toString().trim();
 assert.equal(drift,'','Candidate app or backend differs from the signed V443 review');
 const config=run(['show',candidate.sourceCommit+':app/build.gradle']).toString();
 assert.match(config,/^\s*versionCode 406\s*$/m);
 assert.match(config,/^\s*versionName ["']V443["']/m);
 return true;
}

function verifySchemaEvidence(rows){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one V443 readback row');
 const row=rows[0];
 assert.deepEqual(row.migration,baseline.migration,'Seven ordered stock components must match the reviewed combined migration');
 assert.equal(row.frozen,true,'NS2 stock writes must remain frozen');
 assert.equal(row.control_rls,true,'Stock freeze control RLS missing');
 assert.equal(row.control_private,true,'Stock freeze control exposed');
 assert.deepEqual(row.guards,baseline.guards,'Expected all 13 enabled and unconditional freeze guards');
 assert.deepEqual(row.functions,baseline.functions,'Stock RPCs, body fingerprints, ownership or permissions differ');
 assert.equal(Number(row.historical_guards),2,'Historical baseline or legacy-write protection missing');
 assert.ok([0,'0'].includes(row.ledger_mismatches),'Current stock balances do not reconcile to the ledger');
 assert.deepEqual(row.december,baseline.december,'December baseline audit or reconciliation differs');
 assert.deepEqual(row.preserved,baseline.preserved,'Frozen historical records, prices or stock ledger changed');
}

function verifyMetadata(before,after,version,digest){
 for(const k of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','updated_at'])
  assert.equal(before[k],after[k],'Backend metadata changed during download: '+k);
 assert.equal(after.id,functionId);
 assert.equal(after.slug,'workshop-api');assert.equal(after.name,'workshop-api');
 assert.equal(after.status,'ACTIVE');assert.equal(after.version,version);
 assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.equal(after.ezbr_sha256,digest);
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']]){
  const expected='/tmp/user_fn_'+project+'_'+functionId+'_'+version+'/source/'+file;
  assert.ok([expected,'file://'+expected].includes(after[key]),'Unexpected production '+key);
 }
}

function verifyInventory(source,directory,run){
 const repo=run(['ls-tree','-r','--name-only',source,'--',prefix]).toString().trim().split('\n');
 assert.deepEqual(repo.sort(),[...baseline.deployedFiles,...baseline.repositoryExcluded].map(n=>prefix+n).sort(),
  'Unexpected repository backend inventory');
 const names=[];
 function walk(dir,relative=''){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   assert.match(e.name,/^[\w.-]+$/);
   const file=path.join(dir,e.name), name=relative+e.name;
   if(e.isDirectory())walk(file,name+'/');
   else{
    assert.ok(e.isFile()&&baseline.deployedFiles.includes(name),'Unexpected deployed entry: '+name);
    assert.deepEqual(fs.readFileSync(file),run(['show',source+':'+prefix+name]),'Deployed backend bytes differ: '+name);
    names.push(name);
   }
  }
 }
 assert.ok(fs.lstatSync(directory).isDirectory(),'Backend download must be a directory');
 walk(directory);
 assert.deepEqual(names.sort(),baseline.deployedFiles,'Deployed backend inventory mismatch');
}

function verifyObservedV172(before,after,directory,schema,run=git){
 verifyMetadata(before,after,172,v172Digest);
 const parent=run(['rev-parse','b5db84cab0bc4b6a7b3d0b53bb9ed4a6ba290676^']).toString().trim();
 assert.equal(parent,v172Source);
 verifyInventory(parent,directory,run);
 verifySchemaEvidence(schema);
 return {productionVersion:172,publicationReady:false,blocker:'Reception runtime correction absent from V172'};
}

function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,pin,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V442');
 assert.equal(previous.versionCode,405);
 assert.equal(previous.sourceCommit,previousSource);
 assert.notEqual(after.version,172,'Step 2 required: V172 lacks the Reception runtime correction');
 const match=/^([1-9][0-9]{2,8}):([a-f0-9]{64})$/.exec(pin||'');
 assert.ok(match&&Number(match[1])>172&&match[2]!==v172Digest,'Protected Step 2 V443 backend version and digest required');
 verifyMetadata(before,after,Number(match[1]),match[2]);
 verifyInventory(candidate.sourceCommit,directory,run);
 verifySchemaEvidence(schema);
 return {backendChanged:true,productionVersion:after.version};
}

module.exports={verifyPublisherSource,verifySchemaEvidence,verifyObservedV172,verifyDownloadedProduction};
