'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const v=require('./reusable-release-v448-backend.cjs');
const {validateManifest}=require('./reusable-release-manifest.cjs');
const {manualChecks}=require('./reusable-release-approval.cjs');
const {workflowsFor}=require('./reusable-release-evidence.cjs');
const fixture={
  "migrations": [
    {
      "version": "20261215140735",
      "name": "package_2_actual_material_master",
      "digest": "a7fc91b44df64b6a2d0e4d9895945ed1",
      "chunks": 1
    }
  ],
  "new_functions": {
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
  "prior_functions": {
    "zukait_commit_painting_issue_section(bigint,text,jsonb)": "c11f03c1ce856d31247d99a8cf1b8ee7",
    "zukait_commit_workshop_state_sections(bigint,jsonb,text[],text,jsonb)": "8621200ea23b83eeb57a15cb45644b02",
    "zukait_invoice_price_apply_commit(text,uuid,integer,text,jsonb,bigint,jsonb,jsonb,jsonb)": "089394143c8cb8ef009ebef0b78156bb",
    "zukait_invoice_price_reconcile_commit(text,uuid,integer,text,text,text,jsonb,jsonb,bigint,jsonb,jsonb,jsonb)": "8223cffd5d1d5cd025d1b8fe92198eb6",
    "zukait_invoice_price_reconciliation_guard()": "36f718236604c41ce822480b0810e788",
    "zukait_stock_command(text,text,text,jsonb)": "78d35b94835fcd8f95a957b9aed061fe",
    "zukait_stock_cutoff_eligible(timestamp with time zone)": "af2b1e59894162a1a7a689eff789c22d",
    "zukait_stock_painting_actual_only(text,text,text,text,text,numeric)": "bffa0b942d19198596c6aae7ccb7b128"
  },
  "preserved_triggers": {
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
  "actual_guard": true,
  "invoice_guard": true,
  "freeze_guards": 13,
  "stock_frozen": false
};
const pin={migrationVersion:'20261215140735',migrationDigest:'a7fc91b44df64b6a2d0e4d9895945ed1',stockFrozen:false};
const digest=crypto.createHash('sha256').update('true').digest('hex');
const flags=[{name:'ZUKAIT_MATERIAL_MASTER_ENABLED',digest},{name:'ZUKAIT_PAINTING_ACTUAL_MUTATION_ENABLED',digest}];
const current=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const candidate={versionName:'V448',versionCode:411,sourceCommit:current,signedAcceptanceRun:1,signedArtifactId:2,signedArtifactDigest:'sha256:'+'a'.repeat(64),workflowRuns:Object.fromEntries(workflowsFor('V448').map((name,i)=>[name,name==='build-signed-acceptance.yml'?1:i+10]))};
const manifest={schemaVersion:1,candidate,previous:{"versionName":"V447","versionCode":410,"sourceCommit":"e1c8d798d853b8820d6c6c3f59e5cd8e6959579b","releaseTag":"release-V447-architecture-v2","apkSha256":"305993c9007f484bb2fcbd0217c92087e32ecb747ebfe26b31d366f277b10bcd"},approval:{approvedForStaff:false,ownerPublicationRequested:false,releaseHeldByOwner:true,releaseScope:'standard',authorizedBy:null,approvedAt:null,publishNonce:null,productionBackendChanges:true,backendDeploymentRequired:true,phase2ActivationApproved:false,manualDeferral:null},acceptance:Object.fromEntries(manualChecks.map(k=>[k,{status:'PENDING',passed:false,evidence:null,verifiedBy:null,verifiedAt:null}]))};
test('reviewed V448 source and held manifest',()=>{assert.equal(v.verifyPublisherSource(candidate),true);assert.equal(validateManifest(manifest),manifest);});
test('V448 cannot take client-only publication path',()=>{const m=structuredClone(manifest);m.approval.productionBackendChanges=false;m.approval.backendDeploymentRequired=false;assert.throws(()=>validateManifest(m));});
test('exact schema and preserved production authority',()=>v.verifySchemaEvidence([fixture],pin));
for(const k of ['actual_guard','invoice_guard','freeze_guards','stock_frozen','migrations','prior_functions','preserved_triggers','new_functions'])test('reject schema drift: '+k,()=>{const row=structuredClone(fixture);row[k]=null;assert.throws(()=>v.verifySchemaEvidence([row],pin));});
test('reject unauthorized atomic grant',()=>{const row=structuredClone(fixture);row.new_functions['zukait_material_master_atomic(text,text,bigint,jsonb)'].anon_execute=true;assert.throws(()=>v.verifySchemaEvidence([row],pin));});
test('reject missing, disabled, duplicate or unknown gate',()=>{for(const bad of [[],flags.slice(0,1),[flags[0],flags[0]],[flags[0],{...flags[1],digest:crypto.createHash('sha256').update('false').digest('hex')}],[flags[0],{...flags[1],digest:'0'.repeat(64)}]])assert.throws(()=>v.verifyActivation(bad));});
test('both explicitly enabled gates required',()=>v.verifyActivation(flags));
test('release evidence remains architecture-v2 only and NS2 required',()=>{assert.ok(workflowsFor('V448').includes('ns2-consolidated-regression.yml'));assert.ok(workflowsFor('V447').includes('ns2-consolidated-regression.yml'));assert.ok(!workflowsFor('V446').includes('ns2-consolidated-regression.yml'));});

test('V448 secret activation preserves exact verified deployed source root',()=>{
 const digest='8fc601d388dd432b3a946dda6b26abb0b9890126d0d9b0ab8c93609f11755e46';
 const pin={version:184,digest};
 const root=version=>'/tmp/user_fn_pjknotnjkufadqavcmii_a9ef7c0d-bc5e-4ed0-bcdc-5d0b9453f7a4_'+version+'/source/';
 const metadata=(a,b)=>({entrypoint_path:root(a)+'index.ts',import_map_path:'file://'+root(b)+'deno.json'});
 for(const version of [182,184])v.verifyDeploymentPaths(metadata(version,version),pin);
 for(const pair of [[181,181],[183,183],[185,185],[182,184]])assert.throws(()=>v.verifyDeploymentPaths(metadata(...pair),pin));
 assert.throws(()=>v.verifyDeploymentPaths(metadata(182,182),{...pin,digest:'0'.repeat(64)}));
 assert.throws(()=>v.verifyDeploymentPaths(metadata(182,182),{...pin,version:185}));
 assert.throws(()=>v.verifyDeploymentPaths({...metadata(182,182),entrypoint_path:root(182)+'../index.ts'},pin));
});
