'use strict';
const assert = require('node:assert/strict');
const {verifyBackend} = require('../scripts/reusable-release-v433-backend.cjs');
const source = 'a46b8b9e8af8bcee299f0a53d5a027155fa7fecb';
const previous = {sourceCommit:'e512804889f92e19781516cd940ca06ad5f44d7a', versionName:'V432', versionCode:395};
const manifest = {candidate:{sourceCommit:source,versionName:'V433',versionCode:396}, previous};
const production = {slug:'workshop-api',status:'ACTIVE',version:163,verify_jwt:false,import_map:true,ezbr_sha256:'a'.repeat(64)};
const receipt = {candidate:source, project:'pjknotnjkufadqavcmii', function:'workshop-api',
  qaManagerDashboard:'PASSED',qaSupervisorDashboard:'PASSED',productionFilesMatchedToQA:62,
  productionVersion:163,productionBundleSha256:production.ezbr_sha256};
const paths=['accountant/api.js','extensions/mechanical_qc_overview.js','extensions/mechanical_section_api.js','reception_dashboard_rules.js'];
const git = args => args[0]==='diff' ? paths.map(p=>'supabase/functions/workshop-api/'+p+'\0').join('') : '';
const verify=(meta=production,record=receipt,runner=git)=>verifyBackend(manifest,previous,meta,record,runner);
assert.deepEqual(verify(),{backendChanged:true});
for(const change of [{version:162},{status:'INACTIVE'},{ezbr_sha256:'b'.repeat(64)},{verify_jwt:true}])
  assert.throws(()=>verify({...production,...change}));
for(const change of [{candidate:'0'.repeat(40)},{qaManagerDashboard:'PENDING'},{qaSupervisorDashboard:'PENDING'},{productionFilesMatchedToQA:61}])
  assert.throws(()=>verify(production,{...receipt,...change}));
assert.throws(()=>verify(production,receipt,args=>git(args)+'supabase/migrations/extra.sql\0'));
console.log('PASS: V433 protected backend verification and drift rejections');
