'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const baseline=require('./reusable-release-v444-production-baseline.json');

const reviewed='fe26b2dca51e8b9045f77ff2ef230492565b4ca6';
const project='pjknotnjkufadqavcmii';
const functionId='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const previousApkDigest='eb9893a81c33f6982c6525f20cc387f0d956e60bf52595b70c1e5fd9782f47f7';
const previousSource='e51210dbadf247bc490613d393dc92b623ccbcac';
const materialBodies={zukait_stock_painting_actual_atomic:'81492a5091257160fb7db403f264d1b5',zukait_stock_painting_issue_atomic:'515fab4f6de53a7ee8338d9fbeee4bb2',zukait_stock_painting_issue_cancel_atomic:'dd9a474306b1135d2c658c93b5bd14b9',zukait_stock_painting_issue_correct_atomic:'58f1bd873303c96111a591d02b1819a6'};
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});

function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V445');
 assert.equal(candidate.versionCode,408);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 const drift=run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase']).toString().trim();
 assert.equal(drift,'','Candidate app or backend differs from the signed V445 review');
 const config=run(['show',candidate.sourceCommit+':app/build.gradle']).toString();
 assert.match(config,/^\s*versionCode 408\s*$/m);
 assert.match(config,/^\s*versionName ["\x27]V445["\x27]/m);
 return true;
}

function verifyQcEvidence(qc){
 assert.ok(Array.isArray(qc?.migrations)&&qc.migrations.length===1,'Expected one targeted QC migration registration');
 const [{version,...migration}]=qc.migrations;
 const {sourceVersion,...expectedMigration}=baseline.qc.migration;
 // Supabase's Management API sets the version to the application timestamp.
 assert.ok(typeof version==='string'&&/^\d{14}$/.test(version)&&version>=sourceVersion,
  'Invalid targeted QC migration registration version');
 assert.deepEqual(migration,expectedMigration,'Targeted QC migration name, chunk count or digest differs');
 const expected=structuredClone(baseline.qc.functions);
 // The targeted QC migration deliberately retains preexisting live-status skip rules.
 // Reviewed production variant: skip only when all four projection inputs are unchanged.
 const trigger=expected['zukait_workshop_state_live_status_trigger()'];
 const observed=qc.functions?.['zukait_workshop_state_live_status_trigger()'];
 if(observed?.body==='d9dc5d0daf6aa56e5e430dfe883e9ac6'){
  trigger.body='d9dc5d0daf6aa56e5e430dfe883e9ac6';
  trigger.definition='524b07bb8211d939e57a77c9479d9fad';
 }
 assert.deepEqual(qc.functions,expected,'Targeted QC function fingerprints, ownership or permissions differ');
 assert.deepEqual(qc.receipt,baseline.qc.receipt,'Targeted QC receipt table, ownership, RLS, policy or permissions differ');
}

function verifySchemaEvidence(rows,liveBaseline){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one V445 readback row');
 const row=rows[0];
 assert.deepEqual(row.migration,baseline.migration,'Migration components must match reviewed V444 state');
 assert.ok(liveBaseline&&typeof liveBaseline.frozen==='boolean','Independent pre-deployment live baseline required');
 assert.deepEqual(Object.keys(liveBaseline.preserved||{}).sort(),Object.keys(baseline.preserved).sort(),'Incomplete live preservation baseline');
 for(const entry of Object.values(liveBaseline.preserved)){
  assert.ok(Number.isSafeInteger(entry.rows)&&entry.rows>=0&&/^[a-f0-9]{32}$/.test(entry.digest),'Invalid live preservation evidence');
 }
 assert.equal(row.frozen,liveBaseline.frozen,'Stock freeze state changed during release');
 assert.equal(row.control_rls,true,'Stock freeze control RLS missing');
 assert.equal(row.control_private,true,'Stock freeze control exposed');
 assert.deepEqual(row.guards,baseline.guards,'Expected all 13 NS2 freeze guards');
 const expectedFunctions=structuredClone(baseline.functions);
 for(const [name,body] of Object.entries(materialBodies)){
  const key=Object.keys(expectedFunctions).find(k=>k.startsWith(name+'('));
  assert.ok(key);expectedFunctions[key].body=body;
 }
 expectedFunctions['zukait_guard_painting_issue_state()'].body='0d99d4e681b6de70f8b466a594f585fd';
 assert.deepEqual(row.functions,expectedFunctions,'Stock RPCs, body fingerprints, ownership or permissions differ');
 assert.equal(Number(row.historical_guards),2,'Historical baseline or legacy-write protection missing');
 assert.ok([0,'0'].includes(row.ledger_mismatches),'Current stock balances do not reconcile to the ledger');
 assert.deepEqual(row.december,baseline.december,'December baseline audit or reconciliation differs');
 // QC receipts are live append-only transaction evidence, not frozen stock history.
 const {qc_receipts:receipts,...stockPreserved}=row.preserved;
 const {qc_receipts:initial,...expectedStock}=liveBaseline.preserved;
 assert.deepEqual(stockPreserved,expectedStock,'Live historical records, prices or stock ledger changed');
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

function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,pin,previousPin,liveBaseline,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V444');
 assert.equal(previous.versionCode,407);
 assert.equal(previous.sourceCommit,previousSource);
 const match=typeof pin==='string'&&/^([1-9][0-9]{2,8}):([a-f0-9]{64})$/.exec(pin);
 assert.ok(match&&match[0]===pin,'Protected V445 backend version and digest required');
 const prior=typeof previousPin==='string'&&/^([1-9][0-9]{2,8}):([a-f0-9]{64})$/.exec(previousPin);
 assert.ok(prior&&prior[0]===previousPin,'Protected previous production backend pin required');
 assert.notEqual(match[2],prior[2],'Previous backend digest cannot authorize V445');
 assert.notEqual(match[2],previousApkDigest,'Previous APK digest cannot authorize a backend deployment');
 assert.equal(previous.apkSha256,previousApkDigest);
 // Identical tested bytes may be deployed to both environments; production identity is verified below.
 assert.ok(Number(match[1])>Number(prior[1]),'V445 production deployment must advance beyond V444');
 assert.equal(after.version,Number(match[1]),'Unexpected production backend version');
 verifyMetadata(before,after,Number(match[1]),match[2]);
 verifyInventory(candidate.sourceCommit,directory,run);
 verifySchemaEvidence(schema,liveBaseline);
 return {backendChanged:true,productionVersion:after.version};
}

module.exports={verifyPublisherSource,verifyQcEvidence,verifySchemaEvidence,verifyDownloadedProduction};
