'use strict';
// V448 Package 2. Fail closed; no deployment or activation is performed here.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const baseline={
  "previous": {
    "versionName": "V447",
    "versionCode": 410,
    "sourceCommit": "e1c8d798d853b8820d6c6c3f59e5cd8e6959579b",
    "releaseTag": "release-V447-architecture-v2",
    "apkSha256": "305993c9007f484bb2fcbd0217c92087e32ecb747ebfe26b31d366f277b10bcd"
  },
  "previousBackend": {
    "version": 181,
    "digest": "61023d8b1d6455bb4e99030187f9297fbfa687c81a44f788f2b5ff9b063acd0e"
  },
  "migration": {
    "name": "package_2_actual_material_master",
    "digest": "a7fc91b44df64b6a2d0e4d9895945ed1",
    "chunks": 1
  },
  "functions": {
    "zukait_actual_stock_projection(jsonb)": {
      "body": "a4e49a57fe1c0eacdc5ebd74044a1e1f",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": false,
      "service_execute": true,
      "anon_execute": true,
      "authenticated_execute": true,
      "private_acl": false
    },
    "zukait_guard_painting_actual_state()": {
      "body": "d41a8747b77ba0dee14e6a92eca62ee4",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": false,
      "service_execute": true,
      "anon_execute": true,
      "authenticated_execute": true,
      "private_acl": false
    },
    "zukait_commit_painting_actual_section(bigint,text,jsonb,boolean)": {
      "body": "799985d7d5ddaa8d6c38bf524b55d5c5",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": false,
      "service_execute": false,
      "anon_execute": false,
      "authenticated_execute": false,
      "private_acl": true
    },
    "zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text)": {
      "body": "c126a5099426b6a364d96e8c387a9f1b",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": true,
      "service_execute": true,
      "anon_execute": false,
      "authenticated_execute": false,
      "private_acl": true
    },
    "zukait_stock_painting_actual_void_atomic(text,text,text,bigint,text)": {
      "body": "24d08616b731c13c1897f822b63dde8b",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": true,
      "service_execute": true,
      "anon_execute": false,
      "authenticated_execute": false,
      "private_acl": true
    },
    "zukait_stock_painting_actual_reopen_atomic(text,text,text,bigint,text)": {
      "body": "2837a820d0e924be3897b53c1c2276be",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": true,
      "service_execute": true,
      "anon_execute": false,
      "authenticated_execute": false,
      "private_acl": true
    },
    "zukait_material_master_atomic(text,text,bigint,jsonb)": {
      "body": "629d938d81f4351da8776a8fc67fc812",
      "owner": "postgres",
      "safe_path": true,
      "security_definer": false,
      "service_execute": true,
      "anon_execute": false,
      "authenticated_execute": false,
      "private_acl": true
    }
  },
  "priorFunctions": {
    "zukait_commit_painting_issue_section(bigint,text,jsonb)": "c11f03c1ce856d31247d99a8cf1b8ee7",
    "zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)": "8621200ea23b83eeb57a15cb45644b02",
    "zukait_invoice_price_apply_commit(text,uuid,integer,text,jsonb,bigint,jsonb,jsonb,jsonb)": "089394143c8cb8ef009ebef0b78156bb",
    "zukait_invoice_price_reconcile_commit(text,uuid,integer,text,text,text,jsonb,jsonb,bigint,jsonb,jsonb,jsonb)": "8223cffd5d1d5cd025d1b8fe92198eb6",
    "zukait_invoice_price_reconciliation_guard()": "36f718236604c41ce822480b0810e788",
    "zukait_stock_command(text,text,text,jsonb)": "78d35b94835fcd8f95a957b9aed061fe",
    "zukait_stock_cutoff_eligible(timestamp with time zone)": "af2b1e59894162a1a7a689eff789c22d",
    "zukait_stock_painting_actual_only(text,text,text,text,text,numeric)": "bffa0b942d19198596c6aae7ccb7b128"
  },
  "triggers": {
    "ns2_freeze_guard": {
      "body": "43f9945d27a89213a2bd4b7b9c36186e",
      "enabled": "O",
      "definition": "71f66c87cf238cf8018f1c7ccf8a9438"
    },
    "ab_reception_cancel_state": {
      "body": "cf8dc1fc16047c5e4cb12baf4081ee35",
      "enabled": "O",
      "definition": "438e00360174fd18e5d22f04aa4ea9a8"
    },
    "zz_job_edit_archive_guard": {
      "body": "d983627db887ea5e0e9f94e51e84d12b",
      "enabled": "O",
      "definition": "afbbd6e33f8415ec5bfdc1fdb953db15"
    },
    "aa_reception_vehicle_state": {
      "body": "f2fd435b91f5f66f0b640124c9814fda",
      "enabled": "O",
      "definition": "38d695bb22d19b0271f14e58890259a6"
    },
    "job_number_namespace_state": {
      "body": "4bbfb663062e3202238b03d523cab9df",
      "enabled": "O",
      "definition": "0b681dc06da874de10a6160f68b29755"
    },
    "mechanical_delivery_authority": {
      "body": "1f2af4e31eb41f4bca57c993cac4cc17",
      "enabled": "O",
      "definition": "55ca073c71be7dccaa145574564d1155"
    },
    "zz_painting_issue_state_guard": {
      "body": "b81243a8df985c1040b419d75330045b",
      "enabled": "O",
      "definition": "c67bbf82f8e18ce97e0283073145ace3"
    },
    "workshop_direct_identity_state": {
      "body": "07e3885436cb8d748b15edd1597c6654",
      "enabled": "O",
      "definition": "306c9aff0b4b8a5113ea4f6d4350ce04"
    },
    "workshop_reception_guard_state": {
      "body": "27c85a47f094cb278757407556090c61",
      "enabled": "O",
      "definition": "7d4824cd02b1cac766b6ad475d3f61bd"
    },
    "mechanical_assignment_authority": {
      "body": "07007520e10c4815a314f22cae5234a2",
      "enabled": "O",
      "definition": "1516af08252fc197e39f5d75c4fc7aac"
    },
    "mechanical_intake_separate_jobs": {
      "body": "711f8c3f603d28edcd9bd1948fbb01aa",
      "enabled": "O",
      "definition": "ad77b2f6aa95439bce932704ec3b5538"
    },
    "trg_zukait_workshop_live_status": {
      "body": "d9dc5d0daf6aa56e5e430dfe883e9ac6",
      "enabled": "O",
      "definition": "52796ab6190e4ae6b7c7e2726d3ff793"
    }
  },
  "stockFrozen": false,
  "freezeGuards": 13
};
const reviewed='2564fa3b23058ce56f549a7dfea31be9fcb6abdf';
const project='pjknotnjkufadqavcmii';
const functionId='a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4';
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const positive=value=>Number.isSafeInteger(value)&&value>0;
const sha256=/^[a-f0-9]{64}$/;
function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V448');
 assert.equal(candidate.versionCode,411);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 assert.equal(run(['diff','--name-only',reviewed,candidate.sourceCommit,'--','app','supabase']).toString().trim(),'','V448 app or backend differs from reviewed signed source');
 const gradle=run(['show',candidate.sourceCommit+':app/build.gradle']).toString();
 assert.match(gradle,/^\s*versionCode 411\s*$/m);
 assert.match(gradle,/^\s*versionName ["']V448["']/m);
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

function verifySchemaEvidence(rows,pin){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one production schema row');
 assert.match(pin.migrationVersion||'',/^\d{14}$/);
 assert.ok(pin.migrationVersion>='20261215140500','Unexpected migration timestamp');
 assert.equal(pin.migrationDigest,baseline.migration.digest,'Protected migration digest differs from accepted QA');
 const row=rows[0];
 assert.deepEqual(row.migrations,[{version:pin.migrationVersion,...baseline.migration}],'Exact migration registration required');
 assert.deepEqual(row.new_functions,baseline.functions,'Atomic SQL bodies, owners or grants differ');
 assert.deepEqual(row.prior_functions,baseline.priorFunctions,'Existing stock and invoice authority changed');
 assert.deepEqual(row.preserved_triggers,baseline.triggers,'Existing workshop triggers changed');
 assert.equal(row.actual_guard,true,'Actual guard missing or altered');
 assert.equal(row.invoice_guard,true,'Invoice guard missing');
 assert.equal(row.freeze_guards,baseline.freezeGuards,'Stock freeze guards changed');
 assert.equal(pin.stockFrozen,baseline.stockFrozen,'Protected stock freeze baseline differs');
 assert.equal(row.stock_frozen,pin.stockFrozen,'Stock freeze changed');
}
function verifyActivation(flags){
 const digest=crypto.createHash('sha256').update('true').digest('hex');
 assert.ok(Array.isArray(flags)&&flags.length===2,'Both V448 mutation gates must be explicitly enabled for staff publication');
 assert.deepEqual([...flags].sort((a,b)=>a.name.localeCompare(b.name)),[
 {name:'ZUKAIT_MATERIAL_MASTER_ENABLED',digest},
 {name:'ZUKAIT_PAINTING_ACTUAL_MUTATION_ENABLED',digest}
 ],'V448 clients require both active server routes; separate owner-authorized activation required');
}
// The observed V448 secret-only activation advanced metadata 182 -> 184
// without rebuilding the bundle. Permit that exact verified deployment identity,
// not arbitrary older paths. Digest, full source inventory and schema remain mandatory.
function verifyDeploymentPaths(after,pin){
 const activatedBundle=pin.version===184&&pin.digest==='8fc601d388dd432b3a946dda6b26abb0b9890126d0d9b0ab8c93609f11755e46';
 const allowed=activatedBundle?[184,182]:[pin.version];
 const rootFor=version=>'/tmp/user_fn_'+project+'_'+functionId+'_'+version+'/source/';
 const normalize=value=>typeof value==='string'?value.replace(/^file:\/\//,''):'';
 const entry=normalize(after.entrypoint_path),imports=normalize(after.import_map_path);
 assert.ok(allowed.some(version=>entry===rootFor(version)+'index.ts'&&imports===rootFor(version)+'deno.json'),'Unexpected deployment source paths');
}
function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,pin,flags,run=git){
 verifyPublisherSource(candidate,run);
 assert.deepEqual(previous,baseline.previous,'Previous published release mismatch');
 assert.ok(pin&&positive(pin.version)&&pin.version>baseline.previousBackend.version,'Protected backend version must advance');
 assert.equal(pin.previousVersion,baseline.previousBackend.version);
 assert.equal(pin.previousDigest,baseline.previousBackend.digest);
 assert.match(pin.digest||'',sha256);
 assert.notEqual(pin.digest,pin.previousDigest);
 for(const key of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','created_at','updated_at'])assert.equal(before[key],after[key],'Backend metadata changed during readback: '+key);
 assert.equal(after.id,functionId);assert.equal(after.slug,'workshop-api');assert.equal(after.name,'workshop-api');
 assert.equal(after.status,'ACTIVE');assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.equal(after.version,pin.version);assert.equal(after.ezbr_sha256,pin.digest);
 assert.ok(positive(after.created_at)&&positive(after.updated_at)&&after.updated_at>=after.created_at);
 verifyDeploymentPaths(after,pin);
 verifyActivation(flags);
 verifyInventory(candidate.sourceCommit,directory,run);
 verifySchemaEvidence(schema,pin);
 return {backendChanged:true,productionVersion:after.version};
}
module.exports={verifyPublisherSource,verifySchemaEvidence,verifyActivation,verifyDeploymentPaths,verifyDownloadedProduction};
