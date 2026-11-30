'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const required=['client_https_restart','physical_android','physical_safari','full_data_preservation','fresh_backup_restored','pc_site_reconciled','production_backend_smoke'];
function validate(approval,record) {
 assert.equal(approval.approvedForStaff,true,'Staff approval required');
 assert.match(String(approval.sourceCommit||''),/^[0-9a-f]{40}$/i,'Approved source SHA required');
 assert.ok(typeof approval.approvedAt==='string'&&!Number.isNaN(Date.parse(approval.approvedAt)),'Approval timestamp required');
 assert.ok(typeof approval.publishNonce==='string'&&approval.publishNonce.length>=12,'Publication nonce required');
 assert.ok(Number.isSafeInteger(approval.signedAcceptanceRun)&&approval.signedAcceptanceRun>0,'Signed acceptance run required');
 assert.equal(record.versionName,approval.versionName,'Acceptance version mismatch');
 assert.equal(record.versionCode,approval.versionCode,'Acceptance version code mismatch');
 assert.equal(record.sourceCommit,approval.sourceCommit,'Acceptance source SHA mismatch');
 for(const key of required) {
  const check=record.checks?.[key];
  // One-time V421 owner-directed release exception. No deferred check is a pass.
  if(approval.v421AcceptanceDeferral) {
   const waiver=approval.v421AcceptanceDeferral;
   assert.equal(approval.versionName,'V421','Exception limited to V421');
   assert.equal(approval.versionCode,384);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'5e02808249f536505d115d2f054651c161617408');
   assert.equal(approval.signedAcceptanceRun,45571357825);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V420');
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,'3 bypass; fix and publish');
   assert.equal(waiver.recordedDate,'2026-11-25');
   assert.equal(approval.physicalAcceptanceStatus,waiver.status);
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V421 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // One-time V422 owner-directed release exception. No deferred check is a pass.
  if(approval.v422AcceptanceDeferral) {
   const waiver=approval.v422AcceptanceDeferral;
   assert.equal(approval.versionName,'V422','Exception limited to V422');
   assert.equal(approval.versionCode,385);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'4f390af88fea04b28f72cb5b063ed549916f110d');
   assert.equal(approval.signedAcceptanceRun,45593239658);
   assert.equal(approval.verificationRun,45593239138);
   assert.equal(approval.accountantVerificationRun,45593239082);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V421');
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,'Bypass and publish');
   assert.equal(waiver.recordedDate,'2026-11-25');
   assert.equal(approval.physicalAcceptanceStatus,waiver.status);
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V422 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // One-time V423 owner-directed release exception. No deferred check is a pass.
  if(approval.v423AcceptanceDeferral) {
   const waiver=approval.v423AcceptanceDeferral;
   assert.equal(approval.versionName,'V423','Exception limited to V423');
   assert.equal(approval.versionCode,386);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'84038ef89c235c0e056dc47bbadbed24992e2547');
   assert.equal(approval.signedAcceptanceRun,45618137923);
   assert.equal(approval.verificationRun,45618137889);
   assert.equal(approval.accountantVerificationRun,45618137977);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V422');
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,"Defer all remaining manual acceptance checks and backup restore verification, and publish V423 Android and web.");
   assert.equal(waiver.recordedDate,'2026-11-25');
   assert.equal(approval.physicalAcceptanceStatus,waiver.status);
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V423 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(approval.v432AcceptanceDeferral) {
   const waiver=approval.v432AcceptanceDeferral;
   assert.equal(approval.versionName,'V432');
   assert.equal(approval.versionCode,395);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'e512804889f92e19781516cd940ca06ad5f44d7a');
   assert.equal(approval.signedAcceptanceRun,46464533039);
   assert.equal(approval.verificationRun,46464533138);
   assert.equal(approval.receptionVerificationRun,46464532819);
   assert.equal(approval.accountantVerificationRun,46464533068);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.releaseHeldByOwner,false);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V431');
   assert.deepEqual(waiver,{"versionName":"V432","versionCode":395,"sourceCommit":"e512804889f92e19781516cd940ca06ad5f44d7a","signedAcceptanceRun":46464533039,"status":"DEFERRED_BY_OWNER_NOT_PERFORMED","authorizedBy":"Owner in this conversation","instruction":"Defer and publish","recordedDate":"2026-11-30","checks":["physical_android","physical_safari","fresh_backup_restored","production_authenticated_acceptance"]});
   assert.deepEqual(approval.releasePreparation?.verifiedCandidate,{"sourceCommit":"e512804889f92e19781516cd940ca06ad5f44d7a","automatedChecksPassed":8,"signedArtifactId":15400975598,"signedArtifactDigest":"sha256:0cd2eb9f193acc1a1121a6d873b4e1771ade50afe548c8d087f69b6168c3f2c1","signedAcceptanceRun":46464533039,"verificationRun":46464533138,"receptionVerificationRun":46464532819,"accountantVerificationRun":46464533068});
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance']) assert.equal(approval[field],waiver.status);
   assert.equal(check?.verifiedBy,null);
   assert.equal(check?.verifiedAt,null);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V432 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(approval.v431AcceptanceDeferral) {
   const waiver=approval.v431AcceptanceDeferral;
   assert.equal(approval.versionName,'V431');
   assert.equal(approval.versionCode,394);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'14ecd950d263defcf6323f73555ddc4cb862059b');
   assert.equal(approval.signedAcceptanceRun,46416498051);
   assert.equal(approval.verificationRun,46416498077);
   assert.equal(approval.receptionVerificationRun,46416497962);
   assert.equal(approval.accountantVerificationRun,46416497967);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.releaseHeldByOwner,false);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V430');
   assert.deepEqual(waiver,{"versionName":"V431","versionCode":394,"sourceCommit":"14ecd950d263defcf6323f73555ddc4cb862059b","signedAcceptanceRun":46416498051,"status":"DEFERRED_BY_OWNER_NOT_PERFORMED","authorizedBy":"Owner in this conversation","instruction":"DEFER","recordedDate":"2026-11-30","checks":["physical_android","physical_safari","fresh_backup_restored","production_authenticated_acceptance"]});
   assert.deepEqual(approval.releasePreparation?.verifiedCandidate,{"sourceCommit":"14ecd950d263defcf6323f73555ddc4cb862059b","automatedChecksPassed":10,"signedArtifactId":15376922028,"signedArtifactDigest":"sha256:74781ecd9f379f0d1267990372cab642c2aa3c35c6090f10743b80eaba6c0c20"});
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance']) assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V431 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(approval.v430AcceptanceDeferral) {
   const waiver=approval.v430AcceptanceDeferral;
   assert.equal(approval.versionName,'V430');
   assert.equal(approval.versionCode,393);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'dbeb11224127bde839f4be680fd7550d02acee4c');
   assert.equal(approval.signedAcceptanceRun,46362514563);
   assert.equal(approval.verificationRun,46362514530);
   assert.equal(approval.receptionVerificationRun,46362514517);
   assert.equal(approval.accountantVerificationRun,46362514535);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.releaseHeldByOwner,false);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V429');
   assert.deepEqual(waiver,{"versionName":"V430","versionCode":393,"sourceCommit":"dbeb11224127bde839f4be680fd7550d02acee4c","signedAcceptanceRun":46362514563,"checks":["client_https_restart","physical_android","physical_safari","full_data_preservation","fresh_backup_restored","pc_site_reconciled","production_backend_smoke"],"status":"DEFERRED_BY_OWNER_NOT_PERFORMED","authorizedBy":"Owner in this conversation","instruction":"defer the manual acceptance checks AND PUBLISH","recordedDate":"2026-11-30"});
   assert.deepEqual(approval.releasePreparation?.verifiedCandidate,{"sourceCommit":"dbeb11224127bde839f4be680fd7550d02acee4c","automatedChecksPassed":8,"signedArtifactId":15351326413,"signedArtifactDigest":"sha256:2a1140d18ae8dbed3b387cd7f5448e77471c584627b48c7e7a6f5424bac0fce6"});
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance']) assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V430 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(approval.v429AcceptanceDeferral) {
   const waiver=approval.v429AcceptanceDeferral;
   assert.equal(approval.versionName,'V429');
   assert.equal(approval.versionCode,392);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'2a0a7472a4e5d6f6822f574e1393a975515f788f');
   assert.equal(approval.signedAcceptanceRun,46262410319);
   assert.equal(approval.verificationRun,46262410271);
   assert.equal(approval.receptionVerificationRun,46262410284);
   assert.equal(approval.accountantVerificationRun,46262410299);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.releaseHeldByOwner,false);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V428');
   assert.deepEqual(waiver,{"versionName":"V429","versionCode":392,"sourceCommit":"2a0a7472a4e5d6f6822f574e1393a975515f788f","signedAcceptanceRun":46262410319,"checks":["client_https_restart","physical_android","physical_safari","full_data_preservation","fresh_backup_restored","pc_site_reconciled","production_backend_smoke"],"status":"DEFERRED_BY_OWNER_NOT_PERFORMED","authorizedBy":"Owner in this conversation","instruction":"Defer and publish","recordedDate":"2026-11-29"});
   assert.deepEqual(approval.releasePreparation?.verifiedCandidate,{"sourceCommit":"2a0a7472a4e5d6f6822f574e1393a975515f788f","automatedChecksPassed":8,"signedArtifactId":15310118263,"signedArtifactDigest":"sha256:da0d8c349bda1153f4f312c1311d0fb64f3bbb2e74aa02be4736bef8bcc18045"});
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance']) assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V429 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(approval.v428AcceptanceDeferral) {
   const waiver=approval.v428AcceptanceDeferral;
   assert.equal(approval.versionName,'V428');
   assert.equal(approval.versionCode,391);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'de7e5f6586feeadf5058ac5e12202d56d4003a47');
   assert.equal(approval.signedAcceptanceRun,46248217371);
   assert.equal(approval.verificationRun,46248217474);
   assert.equal(approval.receptionVerificationRun,46248217369);
   assert.equal(approval.accountantVerificationRun,46248217420);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.releaseHeldByOwner,false);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V427');
   assert.deepEqual(waiver,{"versionName":"V428","versionCode":391,"sourceCommit":"de7e5f6586feeadf5058ac5e12202d56d4003a47","signedAcceptanceRun":46248217371,"checks":["client_https_restart","physical_android","physical_safari","full_data_preservation","fresh_backup_restored","pc_site_reconciled","production_backend_smoke"],"status":"DEFERRED_BY_OWNER_NOT_PERFORMED","authorizedBy":"Owner in this conversation","instruction":"Defer and publish","recordedDate":"2026-11-29"});
   assert.deepEqual(approval.releasePreparation?.verifiedCandidate,{"sourceCommit":"de7e5f6586feeadf5058ac5e12202d56d4003a47","automatedChecksPassed":8,"signedArtifactId":15304299745,"signedArtifactDigest":"sha256:d0bfdfae815206847d5cc866ecae5e785a2117669d4938362b884ecf38d5c782"});
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance']) assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V428 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // V427: explicit one-release owner deferral of only remaining manual acceptance.
  // A deferred or partially verified check is never recorded as a pass.
  if(approval.v427AcceptanceDeferral) {
   const waiver=approval.v427AcceptanceDeferral;
   assert.equal(approval.versionName,'V427','Exception limited to V427');
   assert.equal(approval.versionCode,390);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'5ff3e3755f59f0de4cf8b33bca7634bfb1b4022e');
   assert.equal(approval.signedAcceptanceRun,46240146842);
   assert.equal(approval.verificationRun,46240146872);
   assert.equal(approval.receptionVerificationRun,46240146845);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V426');
   assert.equal(approval.productionBackendChanges,true);
   assert.equal(approval.backendDeploymentRequired,true);
   const prep=approval.releasePreparation;
   assert.equal(prep?.verifiedCandidate?.sourceCommit,approval.sourceCommit);
   assert.equal(prep?.verifiedCandidate?.automatedChecksPassed,8);
   assert.equal(prep?.verifiedCandidate?.signedArtifactId,15300969790);
   assert.equal(prep?.verifiedCandidate?.signedArtifactDigest,'sha256:16446310cf4971d3575af274336af0ed052f9b8da5bda02331358970088ebf69');
   assert.equal(prep?.productionBackendStatus,'WORKSHOP_API_DEPLOYED_READBACK_VERIFIED');
   assert.equal(prep?.productionBackendVerification?.deployedVersion,162);
   assert.equal(prep?.productionBackendVerification?.bundleSha256,'056098df97628f962ebff4472a31c2461da6e61f006a53f90499fc0053619652');
   assert.equal(prep?.productionBackendVerification?.exactRuntimeFiles,62);
   assert.equal(prep?.productionBackendVerification?.serviceRoleOnlyFunctionsVerified,17);
   assert.equal(prep?.productionBackendVerification?.stockReservationExcluded,true);
   assert.equal(prep?.stockReservationDeferral?.excludedFromV427,true);
   assert.equal(prep?.stockReservationDeferral?.pullRequest,165);
   assert.equal(prep?.fullEditTimeoutCorrection?.deployed,true);
   assert.equal(prep?.fullEditTimeoutCorrection?.production?.serviceRoleOnly,true);
   assert.equal(prep?.fullEditTimeoutCorrection?.production?.deltaBodyMd5,'ca2c42ce1e4a87769f0e8d7896561e4e');
   assert.equal(prep?.fullEditTimeoutCorrection?.production?.undoBodyMd5,'b56cc1a57f8b6646c9c2271b3e2172b6');
   assert.equal(prep?.fullEditTimeoutCorrection?.production?.liveSaveRetest,'MANAGER_JC12176_CONFIRMED');
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'REMAINING_ACCEPTANCE_DEFERRED_BY_OWNER');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,"differ that and publish; Publication is still blocked by the existing acceptance rules and the protected workflow, fix it");
   assert.equal(waiver.recordedDate,'2026-11-29');
   assert.equal(approval.physicalAcceptanceStatus,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(approval.freshProductionBackupRestoreStatus,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(approval.productionAuthenticatedAcceptance,'MANAGER_LIVE_SAVE_VERIFIED_OTHER_ROLES_QA_VERIFIED');
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V427 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // V426: explicit owner deferral is limited to the exact signed source.
  if(approval.v426AcceptanceDeferral) {
   const waiver=approval.v426AcceptanceDeferral;
   assert.equal(approval.versionName,'V426','Exception limited to V426');
   assert.equal(approval.versionCode,389);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'e47889c6631f43395ad548fae7d82b7923ac4ef8');
   assert.equal(approval.signedAcceptanceRun,46147572830);
   assert.equal(approval.verificationRun,46147572911);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V425');
   assert.equal(approval.productionBackendChanges,true);
   assert.equal(approval.backendDeploymentRequired,true);
   assert.equal(approval.productionBackend?.project,'pjknotnjkufadqavcmii');
   assert.equal(approval.productionBackend.version,160);
   assert.equal(approval.productionBackend.bundleSha256,'b4cb4a4736c6fdc0bcc5527c4b71c013f4bc56f8bde1674c4ce567c917f818cf');
   assert.equal(approval.productionBackend.readbackVerified,true);
   assert.deepEqual(approval.productionBackend.changedModules,['index.ts','job_edit_rules.js']);
   assert.equal(approval.receptionVerificationRun,46147572934);
   assert.equal(approval.productionBackend.sqlReadback?.legacy,'01faf543a75caced4b9d9e240dc5adf4');
   assert.equal(approval.productionBackend.sqlReadback?.compact,'659fad5f6f95e3974ce03cdba6d462c7');
   assert.equal(approval.productionBackend.sqlReadback?.serviceRoleOnly,true);
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,'bypass and publish');
   assert.equal(waiver.recordedDate,'2026-11-28');
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance'])assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V426 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // V425: explicit owner deferral is limited to the exact signed source.
  if(approval.v425AcceptanceDeferral) {
   const waiver=approval.v425AcceptanceDeferral;
   assert.equal(approval.versionName,'V425','Exception limited to V425');
   assert.equal(approval.versionCode,388);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'3f5373d6977e806070dda9c1445b0f76ba36fa2a');
   assert.equal(approval.signedAcceptanceRun,46140586268);
   assert.equal(approval.verificationRun,46140586290);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V424');
   assert.equal(approval.productionBackendChanges,true);
   assert.equal(approval.backendDeploymentRequired,true);
   assert.equal(approval.productionBackend?.project,'pjknotnjkufadqavcmii');
   assert.equal(approval.productionBackend.version,159);
   assert.equal(approval.productionBackend.bundleSha256,'3f0be9277ff670981372536f28af01d92cca5e35a7b4a43b5fe37da801beaf00');
   assert.equal(approval.productionBackend.readbackVerified,true);
   assert.deepEqual(approval.productionBackend.changedModules,['index.ts']);
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,'deffer all and publish');
   assert.equal(waiver.recordedDate,'2026-11-28');
   for(const field of ['physicalAcceptanceStatus','freshProductionBackupRestoreStatus','productionAuthenticatedAcceptance'])assert.equal(approval[field],waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V425 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  // One-time V424 owner-directed release exception. No deferred check is a pass.
  if(approval.v424AcceptanceDeferral) {
   const waiver=approval.v424AcceptanceDeferral;
   assert.equal(approval.versionName,'V424','Exception limited to V424');
   assert.equal(approval.versionCode,387);
   assert.equal(approval.releaseScope,'standard');
   assert.equal(approval.sourceCommit,'20d8364f4c63897000da4270fc4a322113d85a92');
   assert.equal(approval.signedAcceptanceRun,45633682402);
   assert.equal(approval.verificationRun,45633682330);
   assert.equal(approval.productionBackendChanges,false);
   assert.equal(approval.backendDeploymentRequired,false);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.equal(approval.phase2ActivationApproved,false);
   assert.equal(approval.previousPublishedRelease?.versionName,'V423');
   assert.deepEqual(waiver.checks,required);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.signedAcceptanceRun,approval.signedAcceptanceRun);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,"Defer V424 manual acceptance and backup restore verification, and publish V424 Android and web.");
   assert.equal(waiver.recordedDate,'2026-11-25');
   assert.equal(approval.physicalAcceptanceStatus,waiver.status);
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status);
   assert.equal(approval.productionAuthenticatedAcceptance,waiver.status);
   assert.equal(check?.passed,false,'Deferred check must remain not passed: '+key);
   assert.equal(check?.status,waiver.status);
   assert.deepEqual(check?.ownerWaiver,waiver,'V424 exception records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(['client_https_restart','physical_safari'].includes(key) && approval.ownerBrowserBuildWaiver) {
   const waiver=approval.ownerBrowserBuildWaiver;
   assert.equal(approval.versionName,'V376','Browser waiver is limited to V376');
   assert.equal(approval.versionCode,339,'Browser waiver version code mismatch');
   assert.deepEqual(waiver.checks,['client_https_restart','physical_safari'],'Browser waiver checks mismatch');
   assert.equal(waiver.status,'OWNER_REPORTED_BUILD_UNVERIFIED_DEFERRED','Browser waiver status mismatch');
   assert.equal(waiver.versionName,approval.versionName,'Browser waiver version mismatch');
   assert.equal(waiver.versionCode,approval.versionCode,'Browser waiver version code mismatch');
   assert.equal(waiver.sourceCommit,approval.sourceCommit,'Browser waiver source mismatch');
   assert.equal(waiver.authorizedBy,'Owner in this conversation','Browser waiver owner required');
   assert.equal(waiver.instruction,'Defer browser-build verification and release','Explicit browser deferral required');
   assert.ok(typeof waiver.recordedAt==='string'&&!Number.isNaN(Date.parse(waiver.recordedAt)),'Browser waiver timestamp required');
   assert.equal(check?.passed,false,'Unverified browser build must remain not passed');
   assert.deepEqual(check?.ownerWaiver,waiver,'Browser waiver records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12,'Browser deferral evidence required');
   continue;
  }
  // The owner's V420 physical-device deferral is scoped to the exact signed candidate.
  if(['physical_android','physical_safari'].includes(key) && approval.physicalDeviceDeferral) {
   const waiver=approval.physicalDeviceDeferral;
   assert.equal(approval.versionName,'V420','Physical deferral limited to V420');
   assert.equal(approval.versionCode,383,'V420 physical deferral version code mismatch');
   assert.equal(approval.releaseScope,'purchase-invoice-coordinated','V420 coordinated scope required');
   assert.equal(approval.sourceCommit,'c521ccc89c7a11897cb1d536f9a877e7280856d0','V420 physical deferral source mismatch');
   assert.equal(approval.signedAcceptanceRun,45467177557,'V420 signed acceptance run mismatch');
   assert.equal(approval.ownerPublicationRequested,true,'Owner publication request required');
   assert.deepEqual(waiver.checks,['physical_android','physical_safari'],'Physical deferral checks mismatch');
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED','Physical deferral status mismatch');
   assert.equal(waiver.versionName,approval.versionName,'Physical deferral version mismatch');
   assert.equal(waiver.versionCode,approval.versionCode,'Physical deferral version code mismatch');
   assert.equal(waiver.sourceCommit,approval.sourceCommit,'Physical deferral source mismatch');
   assert.equal(waiver.authorizedBy,'Owner in this conversation','Explicit owner authorization required');
   assert.equal(waiver.instruction,'Bypass and publish','Explicit physical deferral required');
   assert.equal(waiver.recordedDate,'2026-11-24','V420 physical deferral date mismatch');
   assert.equal(approval.physicalAcceptanceStatus,waiver.status,'Physical deferral status must be disclosed');
   assert.equal(check?.passed,false,'Deferred physical test must remain not passed');
   assert.deepEqual(check?.ownerWaiver,waiver,'Physical deferral records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12,'Physical deferral evidence required');
   continue;
  }
  // Explicit owner authorization applies only to the exact signed V420 source.
  if(key==='fresh_backup_restored' && approval.backupRestoreDeferral) {
   const waiver=approval.backupRestoreDeferral;
   assert.equal(approval.versionName,'V420','V420 backup deferral only');
   assert.equal(approval.versionCode,383,'V420 backup deferral version code mismatch');
   assert.equal(approval.releaseScope,'purchase-invoice-coordinated','V420 coordinated scope required');
   assert.equal(approval.sourceCommit,'c521ccc89c7a11897cb1d536f9a877e7280856d0','V420 backup deferral source mismatch');
   assert.equal(approval.signedAcceptanceRun,45467177557,'V420 signed acceptance run mismatch');
   assert.equal(approval.ownerPublicationRequested,true,'Owner publication request required');
   assert.equal(waiver.check,key,'Backup deferral check mismatch');
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED','Backup deferral status mismatch');
   assert.equal(waiver.versionName,approval.versionName,'Backup deferral version mismatch');
   assert.equal(waiver.versionCode,approval.versionCode,'Backup deferral version code mismatch');
   assert.equal(waiver.sourceCommit,approval.sourceCommit,'Backup deferral source mismatch');
   assert.equal(waiver.authorizedBy,'Owner in this conversation','Explicit owner authorization required');
   assert.equal(waiver.instruction,'Defer backup','Explicit backup deferral required');
   assert.equal(waiver.recordedDate,'2026-11-24','V420 deferral date mismatch');
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status,'Backup deferral status must be disclosed');
   assert.equal(check?.passed,false,'Deferred backup must remain not passed');
   assert.deepEqual(check?.ownerWaiver,waiver,'Backup deferral records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12,'Backup deferral evidence required');
   continue;
  }
  // One-release owner exception: never represent a deferred restore as passed.
  if(key==='fresh_backup_restored' && approval.ownerBackupRestoreWaiver) {
   const waiver=approval.ownerBackupRestoreWaiver;
   assert.equal(approval.versionName,'V376','Backup waiver is limited to V376');
   assert.equal(approval.versionCode,339,'Backup waiver version code mismatch');
   assert.equal(waiver.check,key,'Backup waiver check mismatch');
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED','Backup waiver status mismatch');
   assert.equal(waiver.versionName,approval.versionName,'Backup waiver version mismatch');
   assert.equal(waiver.versionCode,approval.versionCode,'Backup waiver version code mismatch');
   assert.equal(waiver.sourceCommit,approval.sourceCommit,'Backup waiver source mismatch');
   assert.equal(waiver.authorizedBy,'Owner in this conversation','Backup waiver owner required');
   assert.equal(waiver.instruction,"I don't want backup test, bypass it and release, we can do backup test later",'Explicit backup deferral required');
   assert.ok(typeof waiver.recordedAt==='string'&&!Number.isNaN(Date.parse(waiver.recordedAt)),'Backup waiver timestamp required');
   assert.equal(approval.freshProductionBackupRestoreStatus,waiver.status,'Backup status must disclose deferral');
   assert.equal(check?.passed,false,'Deferred backup must remain not passed');
   assert.deepEqual(check?.ownerWaiver,waiver,'Backup waiver records must match');
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12,'Backup deferral evidence required');
   continue;
  }
  const remainingV420Checks=['client_https_restart','full_data_preservation','production_backend_smoke'];
  if(remainingV420Checks.includes(key) && approval.remainingAcceptanceDeferral) {
   const waiver=approval.remainingAcceptanceDeferral;
   assert.equal(approval.versionName,'V420');
   assert.equal(approval.versionCode,383);
   assert.equal(approval.releaseScope,'purchase-invoice-coordinated');
   assert.equal(approval.sourceCommit,'c521ccc89c7a11897cb1d536f9a877e7280856d0');
   assert.equal(approval.signedAcceptanceRun,45467177557);
   assert.equal(approval.ownerPublicationRequested,true);
   assert.equal(approval.ownerRequestedImmediateRelease,true);
   assert.deepEqual(waiver.checks,remainingV420Checks);
   assert.equal(waiver.status,'DEFERRED_BY_OWNER_NOT_PERFORMED');
   assert.equal(waiver.versionName,approval.versionName);
   assert.equal(waiver.versionCode,approval.versionCode);
   assert.equal(waiver.sourceCommit,approval.sourceCommit);
   assert.equal(waiver.authorizedBy,'Owner in this conversation');
   assert.equal(waiver.instruction,'bypass all and publish');
   assert.equal(waiver.recordedDate,'2026-11-25');
   assert.equal(check?.passed,false,'Deferred acceptance must remain not passed');
   assert.deepEqual(check?.ownerWaiver,waiver);
   assert.ok(typeof check.evidence==='string'&&check.evidence.trim().length>=12);
   continue;
  }
  if(check?.passed!==true||typeof check.evidence!=='string'||check.evidence.trim().length<12||
     typeof check.verifiedBy!=='string'||check.verifiedBy.trim().length<2||
     !check.verifiedAt||Number.isNaN(Date.parse(check.verifiedAt))) {
   throw Error('V305 release blocked: missing independently verified evidence for '+key);
  }
 }
 return true;
}
if(require.main===module) {
 const approval=JSON.parse(fs.readFileSync('release-request.json','utf8'));
 const record=JSON.parse(fs.readFileSync('docs/INSURANCE_V305_ACCEPTANCE_GATE.json','utf8'));
 validate(approval,record);
 console.log('V305 acceptance requirements satisfied for approved source '+approval.sourceCommit);
 if(approval.v427AcceptanceDeferral) console.log('OWNER-DEFERRED: V427 remaining manual acceptance NOT VERIFIED; all eight exact-source automated checks, signed APK, backend readback and coordinated publication integrity remain mandatory.');
 if(approval.v426AcceptanceDeferral) console.log('OWNER-DEFERRED: V426 seven manual acceptance gates NOT PERFORMED; signed source, server readback and publication integrity remain mandatory.');
 if(approval.v425AcceptanceDeferral) console.log('OWNER-DEFERRED: V425 seven manual acceptance gates NOT PERFORMED; signed source, server readback and publication integrity remain mandatory.');
 if(approval.v424AcceptanceDeferral) console.log('OWNER-DEFERRED: V424 seven manual acceptance gates NOT PERFORMED; signed source and publication integrity checks remain mandatory.');
 if(approval.v423AcceptanceDeferral) console.log('OWNER-DEFERRED: V423 seven manual acceptance gates NOT PERFORMED; signed source and publication integrity checks remain mandatory.');
 if(approval.v421AcceptanceDeferral) console.log('OWNER-DEFERRED: V421 seven manual acceptance gates NOT PERFORMED; signed source and publication integrity checks remain mandatory.');
 if(approval.ownerBrowserBuildWaiver) console.log('OWNER-DEFERRED: exact browser build verification; owner reports V376 browser tests.');
 if(approval.remainingAcceptanceDeferral) console.log('OWNER-DEFERRED: V420 authenticated production smoke, HTTPS restart and complete data preservation NOT VERIFIED.');
 if(approval.physicalDeviceDeferral) console.log('OWNER-DEFERRED: V420 physical Android and Safari tests NOT PERFORMED.');
 if(approval.backupRestoreDeferral) console.log('OWNER-DEFERRED: V420 backup restore NOT PERFORMED.');
 if(approval.ownerBackupRestoreWaiver) console.log('OWNER-DEFERRED: fresh backup restore NOT PERFORMED for V376.');
}
module.exports={validate,required};
