'use strict';
// V451 backend evidence: Manager Full Edit receipt preservation plus Job Card cancellation.
// Read-only verifier. It does not deploy SQL or change the production function.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const reviewedManagerEdit='e13dba5b99b78175b135127ebc35998466b897ce';
const reviewedCancellation='88ec20eb14ba08c45d9f283261fc8775237dae5a';
const previousLive={versionName:'V450',versionCode:413,sourceCommit:'e47f65c776592aba900075c22cf56b7be66e37d6',releaseTag:'release-V450-architecture-v2',apkSha256:'f663c77bb36178f5a628ff2809c73b164505d164f05ff20787d1a6c59603e415'};
const expectedFunction={id:'a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4',slug:'workshop-api',name:'workshop-api',version:189,status:'ACTIVE',verify_jwt:false,import_map:true,ezbr_sha256:'a0638c564411189e42a0b30f702fc41044d5fefabe7c7c6592543b6510d780e0'};
const expectedMigrations=[
 {name:'fix_manager_painting_issue_preservation_assignment',digest:'95028420d202240f5f7ec5acd66f48bb',chunks:1},
 {name:'manager_painting_issue_preservation_keep_new_rows',digest:'837fa636d2f6e0abf50ffd6d51a02974',chunks:1},
 {name:'preserve_painting_actual_receipts_on_manager_edit',digest:'f613a7a866485f89a9f8059ee58e2afe',chunks:1},
 {name:'preserve_painting_issue_and_actual_receipts_manager_edit',digest:'b881ead93e32de4f80ff9fe6c1961e37',chunks:1},
 {name:'route_manager_full_edit_around_stale_painting_receipts',digest:'51d0cc8ec8bf43452ddedcf1df0b4a18',chunks:1}
];
const expectedSchema={
 migrations:expectedMigrations,
 functions:[
  {name:'preserve_manager_painting_actual_receipts',definition_md5:'a391674cc9360300da603895914038ee'},
  {name:'zukait_manager_full_job_edit',definition_md5:'01faf543a75caced4b9d9e240dc5adf4'},
  {name:'zukait_manager_full_job_edit_once',definition_md5:'bc22326756b2cde83a9d934933a3cb5a'}
 ],
 painting_atomic_guard_active:true,
 section_commit_available:true
};
const prefix='supabase/functions/workshop-api/';
const git=args=>execFileSync('git',args,{encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
function verifyPublisherSource(c,run=git){
 assert.equal(c.versionName,'V451');assert.equal(c.versionCode,414);
 assert.match(c.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',previousLive.sourceCommit,c.sourceCommit]);
 run(['merge-base','--is-ancestor',reviewedManagerEdit,c.sourceCommit]);
 run(['merge-base','--is-ancestor',reviewedCancellation,c.sourceCommit]);
 const gradle=run(['show',c.sourceCommit+':app/build.gradle']);
 assert.match(gradle,/^\s*versionCode 414\s*$/m);assert.match(gradle,/^\s*versionName ["']V451["']/m);
 const index=run(['show',c.sourceCommit+':supabase/functions/workshop-api/index.ts']);
 assert.match(index,/action\s*===\s*["']manager_job_cancel["']/);
 assert.match(index,/jobCancellationTransition/);
 const cancel=run(['show',c.sourceCommit+':supabase/functions/workshop-api/job_cancellation_rules.js']);
 assert.match(cancel,/export function jobCancellationTransition/);
 const ui=run(['show',c.sourceCommit+':app/src/main/assets/manager_job_edit.js']);
 assert.match(ui,/Cancel Job Card/);assert.match(ui,/manager_job_cancel/);
 const migrationPaths=[
  'supabase/migrations/20261219080521_preserve_painting_actual_receipts_on_manager_edit.sql',
  'supabase/migrations/20261219080537_route_manager_full_edit_around_stale_painting_receipts.sql',
  'supabase/migrations/20261219081700_preserve_painting_issue_receipts_on_manager_edit.sql',
  'supabase/migrations/20261219081823_fix_manager_painting_issue_preservation_assignment.sql',
  'supabase/migrations/20261220100000_manager_painting_issue_preservation_keep_new_rows.sql'
 ];
 for(const migration of migrationPaths)assert.ok(run(['show',c.sourceCommit+':'+migration]).length>100,'Missing reviewed migration source: '+migration);
 const allowed=[
  /^\.github\/workflows\/(job-card-cancellation-qa|publish-approved-release)\.yml$/,
  /^app\/build\.gradle$/,
  /^app\/src\/main\/assets\/manager_job_edit\.(css|js)$/,
  /^latest-version\.json$/,
  /^package\.json$/,
  /^release-(manifest|request|ui-request)\.json$/,
  /^scripts\/reusable-release-[\w.-]+$/,
  /^scripts\/verify-coordinated-release\.cjs$/,
  /^docs\/REUSABLE_RELEASE_TRIGGER\.md$/,
  /^supabase\/functions\/workshop-api\/(index\.ts|job_edit_rules\.js|job_cancellation_rules\.js)$/,
  /^supabase\/migrations\/20261219080521_preserve_painting_actual_receipts_on_manager_edit\.sql$/,
  /^supabase\/migrations\/20261219080537_route_manager_full_edit_around_stale_painting_receipts\.sql$/,
  /^supabase\/migrations\/20261219081700_preserve_painting_issue_receipts_on_manager_edit\.sql$/,
  /^supabase\/migrations\/20261219081823_fix_manager_painting_issue_preservation_assignment\.sql$/,
  /^supabase\/migrations\/20261220100000_manager_painting_issue_preservation_keep_new_rows\.sql$/,
  /^tests\/(job-cancellation-rules\.mjs|reception-phase1\.mjs)$/
 ];
 const changed=run(['diff','--name-only',previousLive.sourceCommit,c.sourceCommit,'--']).split('\n').filter(Boolean);
 const unexpected=changed.filter(p=>!allowed.some(re=>re.test(p)));
 assert.deepEqual(unexpected,[],'Unreviewed V451 source paths: '+unexpected.join(', '));
 return true;
}
function verifyInventory(source,directory,run=git){
 const entries=run(['ls-tree','-rz',source,'--',prefix]).split('\0').filter(Boolean);
 const files=new Set(entries.map(entry=>{
  const match=/^100(?:644|755) blob [a-f0-9]{40}\tsupabase\/functions\/workshop-api\/([\w./-]+)$/.exec(entry);
  assert.ok(match,'Unexpected repository backend entry');return match[1];
 }));
 assert.ok(files.has('index.ts')&&files.has('deno.json')&&files.has('job_edit_rules.js')&&files.has('job_cancellation_rules.js'));
 assert.ok(fs.lstatSync(directory).isDirectory());
 function walk(dir,relative=''){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   assert.match(entry.name,/^[\w.-]+$/);
   const name=relative+entry.name,file=path.join(dir,entry.name);
   if(entry.isDirectory()){
    assert.ok([...files].some(item=>item.startsWith(name+'/')),'Unexpected deployed directory: '+name);walk(file,name+'/');
   }else{
    assert.ok(entry.isFile()&&files.delete(name),'Unexpected deployed entry: '+name);
    assert.deepEqual(fs.readFileSync(file),Buffer.from(run(['show',source+':'+prefix+name]),'utf8'),'Deployed backend bytes differ: '+name);
   }
  }
 }
 walk(directory);
 const repositoryOnly=new Set(['accountant/extensions/bill_contracts.js','accountant/extensions/payables_rules.js','accountant/extensions/supplier_contracts.js','accountant/extensions/supplier_reads.js','job_number_rules.js']);
 assert.deepEqual([...files].filter(name=>!repositoryOnly.has(name)),[],'Missing deployed backend files');
}
function verifySchemaEvidence(rows){
 assert.deepEqual(rows,[expectedSchema],'V451 Manager Full Edit migration/function or guard evidence differs from verified production');
}
function verifyDownloadedProduction(c,previous,before,after,dir,schema,run=git){
 verifyPublisherSource(c,run);assert.deepEqual(previous,previousLive);
 for(const key of ['id','slug','name','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256','created_at','updated_at'])
  assert.equal(before[key],after[key],'Production function changed during readback: '+key);
 for(const [key,value] of Object.entries(expectedFunction))assert.equal(after[key],value,'Unexpected production workshop-api '+key);
 verifyInventory(c.sourceCommit,dir,run);verifySchemaEvidence(schema);
 return {backendChanged:true,productionFunctionVersion:after.version,migrations:expectedMigrations.map(x=>x.name)};
}
module.exports={verifyPublisherSource,verifySchemaEvidence,verifyDownloadedProduction};
