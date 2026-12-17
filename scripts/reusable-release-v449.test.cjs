'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const p=require('./reusable-release-v449-backend.cjs');const {workflowsFor}=require('./reusable-release-evidence.cjs');
const proof={migrations:[{name:'reception_ready_whatsapp',version:'20261217085950',digest:'1570f129bc96d7f9af53c443918ad59d',chunks:1}],rpc_body:'72ccf61fa59c9393bb8ce667271e256b',view_definition:'0da2a6a7372f0a8d80f01ac0ae6a9bcf',constraints_digest:'68d8fda61d51bd0184e3cc32874d3a7f',rpc_private:true,append_only_private:true,view_private:true,freeze_guards:13};
test('V449 QA schema proof accepted; permission, migration, body and stock drift rejected',()=>{p.verifySchemaEvidence([proof]);for(const field of ['rpc_private','append_only_private','view_private','rpc_body','view_definition','constraints_digest','freeze_guards','migrations'])assert.throws(()=>p.verifySchemaEvidence([{...proof,[field]:null}]));});
test('V449 validator and NS2 checks are mandatory',()=>{assert.ok(workflowsFor('V449').includes('reusable-release-tests.yml'));assert.ok(workflowsFor('V449').includes('ns2-consolidated-regression.yml'));});

test('V449 approval requires verified backend and routes to its own source verifier',()=>{
 const {validateApproval,manualChecks}=require('./reusable-release-approval.cjs');
 const candidate={versionName:'V449',versionCode:412,sourceCommit:'d90dceb8197c13cd25f08ba3ea9e97f653946c15',signedAcceptanceRun:50048044121,signedArtifactId:17114490238,signedArtifactDigest:'sha256:'+'a'.repeat(64)};
 const previous={versionCode:411};const owner='zukaitauto';
 const acceptance=Object.fromEntries(manualChecks.map(k=>[k,{status:'DEFERRED_BY_OWNER_NOT_PERFORMED',passed:false,verifiedBy:null,verifiedAt:null}]));
 const approval={...candidate,approvedForStaff:true,ownerPublicationRequested:true,releaseHeldByOwner:false,releaseScope:'standard',previousPublishedRelease:previous,authorizedBy:owner,approvedAt:'2026-12-17T12:00:00Z',publishNonce:'V449-approved-test-nonce',productionBackendChanges:true,backendDeploymentRequired:true,phase2ActivationApproved:false,manualDeferral:{...candidate,authorizedBy:owner,status:'DEFERRED_BY_OWNER_NOT_PERFORMED',reason:'Test fixture deferred by owner',checks:[...manualChecks]}};
 const input={candidate,approval,acceptance,previous,authorizedOwner:owner};
 assert.throws(()=>validateApproval({...input,backendChanged:false}),/V449 requires protected backend evidence/);
 const original=p.verifyPublisherSource;let calls=0;
 try{p.verifyPublisherSource=(actual)=>{assert.equal(actual,candidate);calls++;return true;}; assert.equal(validateApproval({...input,backendChanged:true}),true);assert.equal(calls,1);}finally{p.verifyPublisherSource=original;}
});
