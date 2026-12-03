'use strict';
const assert=require('node:assert/strict');
const {validateManifest}=require('../scripts/reusable-release-manifest.cjs');
const {validateApproval,manualChecks}=require('../scripts/reusable-release-approval.cjs');
const {approvalInput}=require('../scripts/reusable-release-manifest.cjs');
// The canonical manifest is the only approval record; legacy request files
// intentionally remain unchanged after signing. Test the held state using a
// separate fixture rather than requiring every future release to remain held.
const current=require('../release-manifest.json');
const held=structuredClone(current);
Object.assign(held.approval,{approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,authorizedBy:null,approvedAt:null,publishNonce:null,manualDeferral:null});
for(const key of manualChecks)held.acceptance[key]={status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null};
if(current.candidate.sourceCommit!==null){
 validateManifest(current);
 validateManifest(held);
 assert.throws(()=>validateApproval({candidate:held.candidate,approval:approvalInput(held),acceptance:held.acceptance,previous:held.previous,authorizedOwner:'fixture-owner',backendChanged:held.approval.productionBackendChanges}),'Held candidate must not authorize publication');
}
const incomplete=structuredClone(held);
for(const key of ['sourceCommit','signedAcceptanceRun','signedArtifactId','signedArtifactDigest'])incomplete.candidate[key]=null;
for(const key of Object.keys(incomplete.candidate.workflowRuns))incomplete.candidate.workflowRuns[key]=null;
assert.throws(()=>validateManifest(incomplete),'Incomplete candidate must not authorize publication');
console.log('PASS: canonical manifest and independent held/incomplete evidence cannot authorize publication');
