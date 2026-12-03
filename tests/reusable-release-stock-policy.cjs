'use strict';
const assert=require('node:assert/strict');
const {checkChangedPaths}=require('../scripts/reusable-release-stock-policy.cjs');
assert.equal(checkChangedPaths(['app/src/main/assets/purchaser.js','app/build.gradle','tests/purchaser.mjs','release-manifest.json']),true);
assert.equal(checkChangedPaths([]),true);
for(const p of ['supabase/functions/workshop-api/index.ts','supabase/staged/new.sql','.github/workflows/deploy.yml','scripts/deploy.cjs','package.json','app/src/main/assets/migrations/new.js','app/src/main/assets/new.sql','tests/deploy.sh','../app/build.gradle','/app/build.gradle','app/src/main/assets/../../supabase/x','app/src/main/assets/x.ps1'])assert.throws(()=>checkChangedPaths([p]),p);
const {verifyApprovalCommit,verifyClientOnly}=require('../scripts/reusable-release-stock-policy.cjs');
const {requiredWorkflows}=require('../scripts/reusable-release-evidence.cjs');
const {manualChecks}=require('../scripts/reusable-release-approval.cjs');
const source='a'.repeat(40),approval='b'.repeat(40),policy='c'.repeat(40);
const workflowRuns=Object.fromEntries(requiredWorkflows.map((name,i)=>[name,i+1]));
const manifest={
 schemaVersion:1,
 candidate:{versionName:'V999',versionCode:999,sourceCommit:source,signedArtifactId:9,signedArtifactDigest:'sha256:'+'a'.repeat(64),signedAcceptanceRun:workflowRuns['build-signed-acceptance.yml'],workflowRuns},
 previous:{versionName:'V998',versionCode:998,sourceCommit:'d'.repeat(40),releaseTag:'release-V998-architecture-v2',apkSha256:'e'.repeat(64)},
 approval:{approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,releaseScope:'standard',authorizedBy:null,approvedAt:null,publishNonce:null,productionBackendChanges:false,backendDeploymentRequired:false,phase2ActivationApproved:false,manualDeferral:null},
 acceptance:Object.fromEntries(manualChecks.map(k=>[k,{status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null}]))
};
function git(args){
 if(args[0]==='rev-parse')return args[1].split('^')[0]+'\n';
 if(args[0]==='merge-base')return '';
 if(args[0]==='diff')return args.includes('-z')?'release-manifest.json\0':'';
 throw Error('Unexpected git command');
}
assert.doesNotThrow(()=>verifyApprovalCommit(manifest,approval,policy,git));
assert.throws(()=>verifyApprovalCommit(manifest,approval,'',git),/reviewed release policy/);
assert.throws(()=>verifyApprovalCommit(manifest,approval,policy,args=>args.includes('-z')?'app/build.gradle\0':git(args)),/Only the release approval manifest/);
assert.throws(()=>verifyApprovalCommit(manifest,approval,policy,args=>args.includes('.github/')?'.github/workflows/build-apk.yml\n':git(args)),/differs from the protected/);
assert.throws(()=>verifyApprovalCommit(manifest,approval,policy,args=>{if(args[0]==='merge-base')throw Error('Not ancestor');return git(args)}),/Not ancestor/);
console.log('PASS: release policy pins reviewed infrastructure, rejects backend paths and limits approval changes to the manifest.');
const runbook='docs/REUSABLE_RELEASE_TRIGGER.md';
const clientGit=args=>args[0]==='diff'?runbook+'\0':args[0]==='show'?'window.ZUKAIT_STOCK_UI_PREVIEW_ONLY=true':git(args);
assert.deepEqual(verifyClientOnly(manifest,manifest.previous,clientGit).changedPaths,[runbook]);
assert.throws(()=>verifyClientOnly(manifest,manifest.previous,args=>args.includes('-z')?runbook+'.extra\0':clientGit(args)),/Non-client/);
assert.throws(()=>verifyApprovalCommit(manifest,approval,policy,args=>args.includes(runbook)?runbook+'\n':git(args)),/differs from the protected/);
