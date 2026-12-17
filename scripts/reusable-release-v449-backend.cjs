'use strict';
// V449 protected publisher verification. No production mutation.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const reviewed='a9187780e2d5d72643a16f507beb0b491d4e8c6f';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const previousLive={versionName:'V448',versionCode:411,sourceCommit:'cf4cb074454bbf7071d46595a67d5ce74a585fd0',releaseTag:'release-V448-architecture-v2',apkSha256:'0923c35d6cfb24fbec4862c0b1bba3b95b15de2b1ff4edbb265bbd41e3c1e4f2'};
const previousBackend={version:185,digest:'3bfb8f6267e46cdadcbaead20249be5c5934a7fa83a4dc113b9679bce58e90f3'};
function verifyPublisherSource(c,run=git){
 assert.equal(c.versionName,'V449');assert.equal(c.versionCode,412);assert.match(c.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,c.sourceCommit]);
 assert.equal(run(['diff','--name-only',reviewed,c.sourceCommit,'--','app','supabase']).toString().trim(),'','V449 app/backend differs from reviewed source');
 const gradle=run(['show',c.sourceCommit+':app/build.gradle']).toString();
 assert.match(gradle,/^\s*versionCode 412\s*$/m);assert.match(gradle,/^\s*versionName ["']V449["']/m);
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


function verifySchemaEvidence(rows){
 assert.ok(Array.isArray(rows)&&rows.length===1);
 const r=rows[0];assert.equal(r.migrations?.length,1);
 const m=r.migrations[0];assert.equal(m.name,'reception_ready_whatsapp');assert.match(m.version,/^\d{14}$/);assert.ok(m.version>='20261217085950');
 assert.equal(m.digest,'1570f129bc96d7f9af53c443918ad59d');assert.equal(m.chunks,1);
 assert.equal(r.rpc_body,'72ccf61fa59c9393bb8ce667271e256b');
 assert.equal(r.view_definition,'0da2a6a7372f0a8d80f01ac0ae6a9bcf');
 assert.equal(r.constraints_digest,'68d8fda61d51bd0184e3cc32874d3a7f');
 for(const f of ['rpc_private','append_only_private','view_private'])assert.equal(r[f],true,f);
 assert.equal(r.freeze_guards,13);
}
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
