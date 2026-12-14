'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const reviewed = '4656c26b29283f8a27b6d5406355cc476c9a0f3c';
const project = 'pjknotnjkufadqavcmii';
const functionId = 'a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const prefix = 'supabase/functions/workshop-api/';
const migration = '20261213190000_workshop_time_row_commands';
const git = args => execFileSync('git', args, {timeout:30000,maxBuffer:32*1024*1024});
const digest = (algorithm,value) => crypto.createHash(algorithm).update(value).digest('hex');
const sha256 = /^[a-f0-9]{64}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;

function verifyPublisherSource(candidate, run=git) {
  assert.equal(candidate.versionName,'V447');
  assert.equal(candidate.versionCode,410);
  assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
  run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
  assert.equal(run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase']).toString().trim(),'',
    'Candidate app or backend differs from reviewed V447 source');
  const gradle=run(['show',candidate.sourceCommit+':app/build.gradle']).toString();
  assert.match(gradle,/^\s*versionCode 410\s*$/m);
  assert.match(gradle,/^\s*versionName ["']V447["'][ \t]*(?:\/\/[^\r\n]*)?\r?$/m);
  return true;
}

function verifyInventory(source, directory, run) {
  const inventory=run(['ls-tree','-rz',source,'--',prefix]).toString().split('\0');
  assert.equal(inventory.pop(),'');
  const files=new Set(inventory.map(entry=>{
    const match=/^100(?:644|755) blob [a-f0-9]{40}\tsupabase\/functions\/workshop-api\/([\w./-]+)$/.exec(entry);
    assert.ok(match,'Unexpected repository backend entry');
    return match[1];
  }));
  assert.ok(files.has('index.ts')&&files.has('deno.json')&&files.has('extensions/workshop_time_rows.js')&&
    files.has('extensions/material_workshop_read.js'),'Incomplete reviewed backend inventory');
  assert.ok(fs.lstatSync(directory).isDirectory(),'Backend download must be a directory');
  function walk(dir,relative='') {
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      assert.match(entry.name,/^[\w.-]+$/);
      const name=relative+entry.name, file=path.join(dir,entry.name);
      if(entry.isDirectory()) {
        assert.ok([...files].some(item=>item.startsWith(name+'/')),'Unexpected deployed directory: '+name);
        walk(file,name+'/');
      } else {
        assert.ok(entry.isFile()&&files.delete(name),'Unexpected deployed entry: '+name);
        assert.deepEqual(fs.readFileSync(file),run(['show',source+':'+prefix+name]),'Deployed backend bytes differ: '+name);
      }
    }
  }
  walk(directory);
  // Supabase bundles only reachable modules. Permit only the five reviewed
  // repository-only modules, and fail closed if any deployed source references them.
  const repositoryOnly=new Set(['accountant/extensions/bill_contracts.js',
    'accountant/extensions/payables_rules.js','accountant/extensions/supplier_contracts.js',
    'accountant/extensions/supplier_reads.js','job_number_rules.js']);
  const omitted=[...files];
  assert.deepEqual(omitted.filter(name=>!repositoryOnly.has(name)),[],'Missing deployed backend files');
  if(omitted.length){
    for(const entry of inventory){
      const name=entry.split('\t')[1].slice(prefix.length);
      if(files.has(name))continue;
      const content=run(['show',source+':'+prefix+name]).toString();
      for(const absent of omitted){
        assert.ok(!content.includes(path.basename(absent)),'Missing referenced backend file: '+absent);
      }
    }
  }
}

function verifySchemaEvidence(rows, pin, migrationSql) {
  assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one production schema readback row');
  const row=rows[0];
  assert.deepEqual(row.migrations,[{version:pin.migrationVersion,digest:pin.migrationDigest}],
    'Time-row migration registration or statements differ');
  const body=/\bAS \$\$([\s\S]*?)\$\$;/i.exec(migrationSql)?.[1];
  assert.ok(body,'Unable to identify reviewed time-row SQL body');
  assert.equal(row.time_body,digest('md5',body),'Time-row SQL body differs from reviewed migration');
  assert.equal(typeof pin.stockFrozen,'boolean','Protected pre-deployment stock freeze state required');
  assert.equal(row.stock_frozen,pin.stockFrozen,'Stock freeze state changed during deployment');
  for(const check of ['time_permissions','time_dependencies','stock_authority']){
    assert.equal(row[check],true,'Required production evidence missing: '+check);
  }
}

function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,pin,flags,run=git) {
  verifyPublisherSource(candidate,run);
  assert.deepEqual(previous,{versionName:'V446',versionCode:409,sourceCommit:'fa384a4a3ff8b87a303cc2cd6d7b217730ea1905',
    releaseTag:'release-V446-architecture-v2',apkSha256:'1148062ad5d1a952713d93b813ac2b4bac7e72861a801e92010c4d62cd698696'});
  assert.ok(pin&&positive(pin.previousVersion)&&positive(pin.version)&&pin.version>pin.previousVersion,
    'Protected V447 production version must advance beyond the existing deployment');
  assert.match(pin.previousDigest||'',sha256);
  assert.match(pin.digest||'',sha256);
  assert.notEqual(pin.digest,pin.previousDigest);
  assert.match(pin.migrationVersion||'',/^\d{14}$/);
  assert.ok(pin.migrationVersion>='20261213190000','Invalid migration application timestamp');
  assert.match(pin.migrationDigest||'',/^[a-f0-9]{32}$/);
  for(const key of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','created_at','updated_at']){
    assert.equal(before[key],after[key],'Backend metadata changed during readback: '+key);
  }
  assert.equal(after.id,functionId);
  assert.equal(after.slug,'workshop-api');
  assert.equal(after.name,'workshop-api');
  assert.equal(after.status,'ACTIVE');
  assert.equal(after.verify_jwt,false);
  assert.equal(after.import_map,true);
  assert.equal(after.version,pin.version);
  assert.equal(after.ezbr_sha256,pin.digest);
  assert.ok(positive(after.created_at)&&positive(after.updated_at)&&after.updated_at>=after.created_at);
  const root='/tmp/user_fn_'+project+'_'+functionId+'_'+pin.version+'/source/';
  for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']]){
    assert.ok([root+file,'file://'+root+file].includes(after[key]),'Unexpected '+key);
  }
  assert.ok(Array.isArray(flags)&&flags.length<=1,'Invalid production activation readback');
  if(flags.length)assert.deepEqual(flags[0],{name:'ZUKAIT_PRODUCTION_TIME_ROWS_ENABLED',digest:digest('sha256','false')},
    'Production time rows must remain disabled for publication');
  verifyInventory(candidate.sourceCommit,directory,run);
  verifySchemaEvidence(schema,pin,run(['show',candidate.sourceCommit+':supabase/migrations/'+migration+'.sql']).toString());
  return {backendChanged:true,productionVersion:after.version};
}

module.exports={verifyPublisherSource,verifySchemaEvidence,verifyDownloadedProduction};
