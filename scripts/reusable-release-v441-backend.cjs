'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const git=args=>execFileSync('git',args,{timeout:30000,maxBuffer:32*1024*1024});
const reviewed='091f82dc9e725a36fc53efa499d978e3a69e0105';
const previousSource='f3e22789f34e27cff133199030c0e30cfa079eb9';
const prefix='supabase/functions/workshop-api/';
const guard='supabase/sql/pending_materials_live_status_guard.sql';
const allowed=[prefix+'extensions/material_nil_policy.js',prefix+'index.ts',guard].sort();
function verifyPublisherSource(candidate,run=git){
 assert.equal(candidate.versionName,'V441');assert.equal(candidate.versionCode,404);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 run(['merge-base','--is-ancestor',reviewed,candidate.sourceCommit]);
 const diff=(a,b)=>run(['diff','--name-only',a,b,'--','supabase']).toString().trim().split('\n').filter(Boolean).sort();
 assert.deepEqual(diff(previousSource,candidate.sourceCommit),allowed,'Unexpected backend change');
 assert.deepEqual(diff(reviewed,candidate.sourceCommit),[],'Backend differs from reviewed source');
 return true;
}
function verifySchemaEvidence(rows,source,run=git){
 assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one guard readback row');
 const r=rows[0];
 for(const k of ['guard_installed','invoker_only','search_path_ok','trigger_enabled'])assert.equal(r[k],true,k);
 const expected=run(['show',source+':'+guard]).toString().split('as $fn$')[1].split('$fn$')[0];
 assert.equal(r.body.trim(),expected.trim(),'Guard body mismatch');
}
function verifyDownloadedProduction(candidate,previous,before,after,directory,schema,run=git){
 verifyPublisherSource(candidate,run);
 assert.equal(previous.versionName,'V440');assert.equal(previous.versionCode,403);assert.equal(previous.sourceCommit,previousSource);
 for(const k of ['slug','version','status','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256'])assert.equal(before[k],after[k]);
 assert.equal(after.slug,'workshop-api');assert.equal(after.status,'ACTIVE');assert.equal(after.version,171);
 assert.equal(after.verify_jwt,false);assert.equal(after.import_map,true);
 assert.equal(after.ezbr_sha256,'7af272f0b73cc529a666e5404f44ac3d17ca31d4b2f162155096e01cfc1dfaa5');
 for(const [key,file] of [['entrypoint_path','index.ts'],['import_map_path','deno.json']])assert.ok(after[key].includes('/user_fn_pjknotnjkufadqavcmii_')&&after[key].endsWith('/source/'+file));
 const expected=run(['ls-tree','-r','--name-only',candidate.sourceCommit,'--',prefix]).toString().trim().split('\n').map(n=>n.slice(prefix.length)).sort();
 assert.equal(expected.length,68,'Unexpected repository inventory');
 const deployedExpected=["accountant/accounts_parts_cost.js","accountant/accounts_reports.js","accountant/api.js","accountant/context_reader.js","accountant/extensions/bill_route.js","accountant/finance_rules.js","accountant/leave_commands.js","accountant/profit_performance.js","accountant/spare_projection.js","database_fetch.js","deno.json","extensions/command_contracts.js","extensions/consumables_stock_api.js","extensions/employee_time_sections.js","extensions/invoice_price_apply_api.js","extensions/invoice_price_core.js","extensions/invoice_price_reconcile_api.js","extensions/material_nil_policy.js","extensions/mechanical_api.js","extensions/mechanical_delivery_api.js","extensions/mechanical_delivery_plan.js","extensions/mechanical_document.js","extensions/mechanical_inspection_api.js","extensions/mechanical_inspection_boundary.js","extensions/mechanical_inspection_contract.js","extensions/mechanical_inspection_read_adapter.js","extensions/mechanical_inspection_save_adapter.js","extensions/mechanical_inspection_session.js","extensions/mechanical_inspection_storage.js","extensions/mechanical_persistence_plan.js","extensions/mechanical_qc_boundary.js","extensions/mechanical_qc_overview.js","extensions/mechanical_qc_rules.js","extensions/mechanical_repeat_rules.js","extensions/mechanical_report.js","extensions/mechanical_report_periods.js","extensions/mechanical_route.js","extensions/mechanical_rules.js","extensions/mechanical_section_api.js","extensions/mechanical_signature.js","extensions/mechanical_signature_correction.js","extensions/mechanical_signed_document.js","extensions/mechanical_time_api.js","extensions/mechanical_time_rules.js","extensions/mechanical_tracking.js","extensions/shared_workshop_sections.js","extensions/stock_master_api.js","extensions/vehicle_index_approval_api.js","extensions/vehicle_index_intake.js","extensions/vehicle_index_intake_queue_api.js","extensions/vehicle_index_read_api.js","index.ts","insurance_management_rules.js","job_edit_rules.js","job_type_authority.js","paint_order_rules.js","qc_delivery_rules.js","reception_dashboard_rules.js","receptionist_delivery_rules.js","sublet_rules.js","time_management_rules.js","vehicle_movement_rules.js","workshop_job_notes_editor.mjs"];
 const excluded=['accountant/extensions/bill_contracts.js','accountant/extensions/payables_rules.js','accountant/extensions/supplier_contracts.js','accountant/extensions/supplier_reads.js','job_number_rules.js'];
 assert.deepEqual(expected,[...deployedExpected,...excluded].sort(),'Repository inventory mismatch');
 const inventory=[];
 function walk(dir,sub=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){assert.match(e.name,/^[\w.-]+$/);const n=sub+e.name,f=path.join(dir,e.name);if(e.isDirectory())walk(f,n+'/');else{assert.ok(e.isFile());assert.deepEqual(fs.readFileSync(f),run(['show',candidate.sourceCommit+':'+prefix+n]),'Backend mismatch: '+n);inventory.push(n);}}}
 walk(directory);inventory.sort();
 // V171 readback: identical pinned bundle digest and all 63 source files independently compared.
 assert.deepEqual(inventory,deployedExpected,'Deployed file inventory mismatch');
 verifySchemaEvidence(schema,candidate.sourceCommit,run);
 return {backendChanged:true,productionVersion:after.version};
}
module.exports={verifyPublisherSource,verifySchemaEvidence,verifyDownloadedProduction};
