'use strict';
// V450 Vehicle Master protected publisher verification. No production mutation.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const reviewed='dfd67d35e1c1230123f4c8945c2355febe6d45ff';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const previousLive={"versionName":"V449","versionCode":412,"sourceCommit":"ffa50cf821fe33bf6e818f2c8e8bb3cf5c3706a4","releaseTag":"release-V449-architecture-v2","apkSha256":"a7cf94412821b5aed0ef3ca72a60a2fbe502dad581265f7404eb779e95ada8f1"};
const previousBackend={"version":187,"digest":"cc0b582cc85dbc2903c7a151a93dd46f1b896666a685f2a28ddd716eb9a65d7e"};
function verifyPublisherSource(c,run=git){
 assert.equal(c.versionName,'V450');assert.equal(c.versionCode,413);assert.match(c.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,c.sourceCommit]);
 assert.equal(run(['diff','--name-only',reviewed,c.sourceCommit,'--','app','supabase']).toString().trim(),'app/build.gradle','V450 app/backend differs from reviewed source');
 const gradle=run(['show',c.sourceCommit+':app/build.gradle']).toString();
 assert.match(gradle,/^\s*versionCode 413\s*$/m);assert.match(gradle,/^\s*versionName ["']V450["']/m);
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
  assert.ok(files.has('index.ts')&&files.has('deno.json')&&files.has('extensions/ready_whatsapp_api.js')&&
    files.has('extensions/workshop_time_rows.js'),'Incomplete reviewed backend inventory');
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


const expectedSchema={"migrations":[{"name":"vehicle_master_number_search_profile","chunks":1,"digest":"53aee4e8004ba56b217c08053791db75"},{"name":"vehicle_model_parts_index","chunks":1,"digest":"bdcde184918d08db5e5c22dfe87a782f"}],"functions":[{"body":"6bca9712a67d9a140d72c90ba4b56851","name":"zukait_vehicle_master_number_search","private":true},{"body":"7bf84d4b06e8402eec8c8c54b8975ecc","name":"zukait_vehicle_master_selected_profile","private":true},{"body":"ec2f2f6d1724c1dac695ae377dfa5edd","name":"zukait_vehicle_model_index","private":true}]};
function verifySchemaEvidence(rows){assert.deepEqual(rows,[expectedSchema],'Vehicle Master migration, function body, or restricted role evidence differs from verified QA');}
function verifyDownloadedProduction(c,previous,before,after,dir,schema,pin,run=git){
 verifyPublisherSource(c,run);assert.deepEqual(previous,previousLive);
 assert.equal(pin?.previousVersion,previousBackend.version);assert.equal(pin?.previousDigest,previousBackend.digest);
 assert.ok(Number.isSafeInteger(pin?.version)&&pin.version>previousBackend.version);assert.match(pin.digest,/^[0-9a-f]{64}$/);assert.notEqual(pin.digest,previousBackend.digest);
 for(const k of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','created_at','updated_at'])assert.equal(before[k],after[k],'Backend changed during readback: '+k);
 assert.equal(after.id,'a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4');assert.equal(after.slug,'workshop-api');assert.equal(after.status,'ACTIVE');assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);assert.equal(after.version,pin.version);assert.equal(after.ezbr_sha256,pin.digest);
 verifyInventory(c.sourceCommit,dir,run);verifySchemaEvidence(schema);
 return {backendChanged:true,productionVersion:after.version};
}
module.exports={verifyPublisherSource,verifySchemaEvidence,verifyDownloadedProduction};
