'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const baseline=require('./reusable-release-v444-production-baseline.json');

const reviewed='d798791a961df326e1a0b9d9c56809a55cc99825';
const project='pjknotnjkufadqavcmii';
const functionId='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const v443BackendDigest='c757b03e97f8a2157830a7e9881e9e54dfade7e82cb4e0d72cef5bbf0de6a948';
const v443ApkDigest='fd38bbb2575e6bb667a93bf6b490e5d0a42336704ad9fde9a807118d25e3a17b';
const previousSource='92f35fd7174130f1406650c812b350e43b3cd7ac';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});

function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V444');
 assert.equal(candidate.versionCode,407);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 const drift=run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase']).toString().trim();
 assert.equal(drift,'','Candidate app or backend differs from the signed V444 review');
 const config=run(['show',candidate.sourceCommit+':app/build.gradle']).toString();
 assert.match(config,/^\s*versionCode 407\s*$/m);
 assert.match(config,/^\s*versionName ["\x27]V444["\x27]/m);
 return true;
}

function verifyQcEvidence(qc){
 assert.ok(Array.isArray(qc?.migrations)&&qc.migrations.length===1,'Expected one targeted QC migration registration');
 const [{version,...migration}]=qc.migrations;
 const {sourceVersion,...expected}=baseline.qc.migration;
 // Supabase's Management API sets the version to the application timestamp.
 assert.ok(typeof version==='string'&&/^\d{14}$/.test(version)&&version>=sourceVersion,
  'Invalid targeted QC migration registration version');
 assert.deepEqual(migration,expected,'Targeted QC migration name, chunk count or digest differs');
 assert.deepEqual(qc.functions,baseline.qc.functions,'Targeted QC function fingerprints, ownership or permissions differ');
 assert.deepEqual(qc.receipt,baseline.qc.receipt,'Targeted QC receipt table, ownership, RLS, policy or permissions differ');
}

function verifySchemaEvidence(rows){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one V444 readback row');
 const row=rows[0];
 assert.deepEqual(row.migration,baseline.migration,'Migration components must match reviewed V444 state');
 assert.equal(row.frozen,true,'NS2 stock writes must remain frozen');
 assert.equal(row.control_rls,true,'Stock freeze control RLS missing');
 assert.equal(row.control_private,true,'Stock freeze control exposed');
 assert.deepEqual(row.guards,baseline.guards,'Expected all 13 NS2 freeze guards');
 assert.deepEqual(row.functions,baseline.functions,'Stock RPCs, body fingerprints, ownership or permissions differ');
 assert.equal(Number(row.historical_guards),2,'Historical baseline or legacy-write protection missing');
 assert.ok([0,'0'].includes(row.ledger_mismatches),'Current stock balances do not reconcile to the ledger');
 assert.deepEqual(row.december,baseline.december,'December baseline audit or reconciliation differs');
 // QC receipts are live append-only transaction evidence, not frozen stock history.
 const {qc_receipts:receipts,...stockPreserved}=row.preserved;
 const {qc_receipts:initial,...expectedStock}=baseline.preserved;
 assert.deepEqual(stockPreserved,expectedStock,'Frozen historical records, prices or stock ledger changed');
 assert.ok(receipts&&Number.isSafeInteger(receipts.rows)&&receipts.rows>=initial.rows&&
  typeof receipts.digest==='string'&&/^[a-f0-9]{32}$/.test(receipts.digest)&&
  (receipts.rows===initial.rows?receipts.digest===initial.digest:receipts.digest!=='d41d8cd98f00b204e9800998ecf8427e'),
  'Invalid live QC receipt evidence');
 verifyQcEvidence(row.qc);
}

function verifyMetadata(before,after,version,digest){
 for(const k of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','created_at','updated_at'])
  assert.equal(before[k],after[k],'Backend metadata changed during download: '+k);
 assert.equal(after.id,functionId);
 assert.equal(after.slug,'workshop-api');assert.equal(after.name,'workshop-api');
 assert.equal(after.status,'ACTIVE');assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.equal(after.ezbr_sha256,digest,'Unexpected production backend digest');
 assert.ok(Number.isSafeInteger(after.created_at)&&after.created_at>0&&
  Number.isSafeInteger(after.updated_at)&&after.updated_at>=after.created_at,'Invalid backend metadata timestamps');
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']]){
  const expected='/tmp/user_fn_'+project+'_'+functionId+'_'+version+'/source/'+file;
  assert.ok([expected,'file://'+expected].includes(after[key]),'Unexpected production '+key);
 }
}

function verifyInventory(source,directory,run){
 const entries=run(['ls-tree','-rz',source,'--',prefix]).toString().split('\0');
 assert.equal(entries.pop(),'','Incomplete repository backend inventory');
 const repo=entries.map(entry=>{
  const match=/^100(?:644|755) blob [a-f0-9]{40}\t([^\r\n]+)$/.exec(entry);
  assert.ok(match,'Unexpected repository backend entry: '+entry);
  return match[1];
 });
 assert.deepEqual(repo.sort(),[...baseline.deployedFiles,...baseline.repositoryExcluded].map(n=>prefix+n).sort(),
  'Unexpected repository backend inventory');
 const expectedDirectories=new Set();
 for(const file of baseline.deployedFiles){
  for(let dir=path.posix.dirname(file);dir!=='.';dir=path.posix.dirname(dir)) expectedDirectories.add(dir);
 }
 const names=[];
 function walk(dir,relative=''){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   assert.match(e.name,/^[\w.-]+$/);
   const file=path.join(dir,e.name), name=relative+e.name;
   if(e.isDirectory()){
    assert.ok(expectedDirectories.has(name),'Unexpected deployed directory: '+name);
    walk(file,name+'/');
   }else{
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

function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,pin,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V443');
 assert.equal(previous.versionCode,406);
 assert.equal(previous.sourceCommit,previousSource);
 const match=typeof pin==='string'&&/^([1-9][0-9]{2,8}):([a-f0-9]{64})$/.exec(pin);
 assert.ok(match&&match[0]===pin,'Protected V444 backend version and digest required');
 assert.notEqual(match[2],v443BackendDigest,'V443 backend digest cannot authorize V444');
 assert.notEqual(match[2],v443ApkDigest,'V443 APK digest cannot authorize a backend deployment');
 // Identical tested bytes may be deployed to both environments; production identity is verified below.
 assert.ok(Number(match[1])>174,'V444 production deployment must advance beyond V443');
 assert.equal(after.version,Number(match[1]),'Unexpected production backend version');
 verifyMetadata(before,after,Number(match[1]),match[2]);
 verifyInventory(candidate.sourceCommit,directory,run);
 verifySchemaEvidence(schema);
 return {backendChanged:true,productionVersion:after.version};
}

module.exports={verifyPublisherSource,verifyQcEvidence,verifySchemaEvidence,verifyDownloadedProduction};
