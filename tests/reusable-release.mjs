import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {nextVersion,prepare,verifyEvidence,requiredPaths}=createRequire(import.meta.url)('../scripts/reusable-release.cjs');
const previous={versionName:'V430',versionCode:393,sourceCommit:'a'.repeat(40)};
const source='b'.repeat(40);
const next=nextVersion(previous);
assert.deepEqual(next,{versionName:'V431',versionCode:394});
const candidate=prepare(previous,source,next,['app/src/main/assets/dashboard.css']);
assert.equal(candidate.approvedForStaff,false);
assert.equal(candidate.physicalAcceptanceStatus,'NOT_PERFORMED');
assert.equal(candidate.risk.tier,'NORMAL_UI');
assert.equal(prepare(previous,source,next,['supabase/migrations/change.sql']).risk.tier,'MAJOR');
assert.throws(()=>prepare(previous,source,{versionName:'V432',versionCode:394},['app/src/main/assets/dashboard.css']));
const runs=requiredPaths.map((path,i)=>({path,id:i+1,head_sha:source,head_branch:'architecture-v2',status:'completed',conclusion:'success'}));
const artifact={id:99,name:'ZUKAIT_SIGNED_ACCEPTANCE_APK',expired:false,digest:'sha256:'+'c'.repeat(64),workflow_run:{id:2}};
assert.equal(verifyEvidence(candidate,runs,artifact).signedAcceptanceRun,2);
for(const path of requiredPaths){
 assert.throws(()=>verifyEvidence(candidate,runs.filter(r=>r.path!==path),artifact));
}
for(const patch of [{expired:true},{digest:'invalid'},{workflow_run:{id:1}},{name:'wrong'}]){
 assert.throws(()=>verifyEvidence(candidate,runs,{...artifact,...patch}));
}
for(const patch of [{head_sha:previous.sourceCommit},{head_branch:'main'},{conclusion:'failure'},{status:'in_progress'}]){
 assert.throws(()=>verifyEvidence(candidate,runs.map(r=>r.id===2?{...r,...patch}:r),artifact));
}
console.log('PASS: reusable release version, risk and provenance regression tests');
