import assert from 'node:assert/strict';
import {mechanicalQcOverview as overview} from '../supabase/functions/workshop-api/extensions/mechanical_qc_overview.js';
import {mechanicalQcReadiness} from '../supabase/functions/workshop-api/extensions/mechanical_qc_boundary.js';
import {MECHANICAL_QC_OWNER_DECISIONS as qc} from '../supabase/functions/workshop-api/extensions/mechanical_qc_rules.js';
import {qcTransition} from '../supabase/functions/workshop-api/qc_delivery_rules.js';
const at=Date.parse('2026-10-23T08:00:00Z'),copy=structuredClone;
const fixture=()=>({actor:{id:'SUP003',role:'Supervisor',active:true},policy:{mechanicalDepartment:'Mechanic',mechanicalStaff:{SUP003:['MECHANICAL_QC']},qc},records:{revision:3,checklists:[{id:'MC1',manualJobCard:{number:'MC_JOB'}}],tasks:[{id:'TASK1',checklistId:'MC1',title:'Brakes'}],links:[{assignmentId:'A1',taskId:'TASK1',employeeId:'M1'}]},snapshot:{revision:8,data:{users:[{id:'M1',department:'Mechanic'},{id:'P1',department:'Painter'}],jobs:[{no:'MC_JOB',vehicle:'<img onerror=bad>',reg:'QA',amount:333,privateCustomer:'secret'},{no:'PAINT_JOB'},{no:'ID001'},{no:'OLD',delivered:true}],assign:[{id:'A1',job:'MC_JOB',emp:'M1',completed:true,completedAt:at,mechanicalChecklistId:'MC1',mechanicalTaskId:'TASK1'},{id:'A2',job:'PAINT_JOB',emp:'P1',completed:true,completedAt:at}],sessions:[{id:'S1',job:'MC_JOB',emp:'M1',start:at-3600000,end:at},{id:'S2',job:'PAINT_JOB',emp:'P1',start:at-3600000,end:at}]}},approvals:[]});
async function approve(c,result='PASS'){const s=await mechanicalQcReadiness(c.records,c.snapshot,'MC_JOB',c.policy);c.approvals=[{checklistId:'MC1',requestId:'QC1',by:'SUP003',result,workFingerprint:s.workToken,at}];}
const row=(r,no='MC_JOB')=>r.rows.find(r=>r.jobCard===no);let c=fixture(),r=await overview(c,at);
assert.equal(r.rows.length,2);assert.equal(row(r).stage,'MECHANICAL_QC');assert.equal(row(r).paintingRequired,false);assert.equal(row(r).canMechanical,true);assert.equal(r.counts.qc,1);assert.equal(r.counts.ready,0);
await approve(c);r=await overview(c,at);assert.equal(row(r).deliveryReady,true);assert.equal(row(r).painting,false);assert.equal(row(r).final,false);assert.equal(r.counts.ready,1);assert.equal(r.counts.qc,0);
for(const privateField of ['workFingerprint','workToken','fingerprint','privateCustomer','amount','sessions','reason','QC1'])assert.equal(JSON.stringify(r).includes(privateField),false,'Only public status, not '+privateField);
await approve(c,'FAIL');r=await overview(c);assert.equal(row(r).deliveryReady,false);assert.equal(row(r).canMechanical,true);
await approve(c);for(const mutate of [x=>x.records.tasks[0].title='Different',x=>x.snapshot.data.sessions[0].end=at-1000,x=>x.snapshot.data.assign[0].completed=false,x=>x.snapshot.data.sessions.push({id:'OPEN',emp:'M1',job:'MC_JOB',start:at}),x=>x.records.tasks.push({id:'TASK2',checklistId:'MC1',title:'Unassigned'})]){const d=copy(c);mutate(d);assert.equal(row(await overview(d)).deliveryReady,false,'Changed/incomplete work invalidates overview');}
for(const [id,role,qcCount] of [['SUP001','Supervisor',1],['SUP002','Supervisor',1],['SUP003','Supervisor',0],['MGR','Manager',1]]){const d=copy(c);d.actor={id,role,active:true};assert.equal((await overview(d)).counts.qc,qcCount);}
// Existing painting/final order remains intact for non-Mechanical jobs.
let paint=qcTransition(c.snapshot.data,{id:'SUP002',role:'Supervisor'},{operation:'PAINTING_QC',jobCard:'PAINT_JOB',expectedQcRevision:0,result:'PASS'},at);assert.equal(paint.ok,true);c.snapshot.data=paint.data;c.actor.id='SUP001';r=await overview(c);assert.equal(row(r,'PAINT_JOB').canFinal,true);assert.equal(row(r,'PAINT_JOB').canPaint,false);
let final=qcTransition(c.snapshot.data,{id:'SUP001',role:'Supervisor'},{operation:'FINAL_QC',jobCard:'PAINT_JOB',expectedQcRevision:1,result:'PASS'},at);c.snapshot.data=final.data;assert.equal((await overview(c)).counts.ready,2);
const legacyJob=c.snapshot.data.jobs.find(j=>j.no==='PAINT_JOB');
legacyJob.delivered=true;legacyJob.deliveredAt=Date.parse('2026-01-15T12:00:00Z');
r=await overview(c);assert.equal(r.counts.ready,1,'Delivered older job leaves Ready regardless of selected reporting month');
assert.equal(r.rows.some(x=>x.jobCard==='PAINT_JOB'),false,'Delivered job must not appear in pending QC/Ready lists');
legacyJob.delivered=false;legacyJob.deliveredAt=null;
r=await overview(c);assert.equal(r.counts.ready,2,'Reopened delivered job returns to Ready after valid QC');

// Mixed policy is unconfirmed: no implied third-approval decision or ready count.
c=fixture();c.snapshot.data.assign.push({id:'A3',job:'MC_JOB',emp:'P1',completed:true});r=await overview(c);assert.equal(row(r).reviewRequired,true);assert.equal(row(r).route,'MIXED');assert.equal(row(r).deliveryReady,false);assert.equal(r.counts.review,1);
for(const required of [true,false]){const d=copy(c);d.policy.qc={...qc,mixedMechanicalRequired:required};const result=row(await overview(d));assert.equal(result.deliveryReady,false);assert.equal(result.reviewRequired,true);assert.equal(result.code,'mechanical_mixed_job_not_allowed');}
c=fixture();c.snapshot.data.users=[];assert.equal(row(await overview(c)).reviewRequired,true);c=fixture();c.records.checklists.push(copy(c.records.checklists[0]));assert.equal((await overview(c)).code,'mechanical_qc_scope_review');c=fixture();c.snapshot.data.jobs.push({no:' mc_job '});assert.equal((await overview(c)).code,'mechanical_qc_scope_review');c=fixture();c.snapshot.data.jobs=Array.from({length:1001},(_,i)=>({no:'QA'+i}));assert.equal((await overview(c)).code,'mechanical_overview_limit');c=fixture();c.actor.role='Receptionist';assert.equal((await overview(c)).code,'mechanical_qc_scope_review');
console.log('PASS QC overview: Mechanical-only approvals, latest FAIL/work invalidation, legacy sequence/role queues, mixed-policy review, limits and private-data exclusion.');

const isolated=fixture();isolated.actor.role='Mechanical Supervisor';const isolatedRows=await overview(isolated,at);assert.equal(isolatedRows.rows.length,1);assert.equal(isolatedRows.rows[0].jobCard,'MC_JOB');assert.equal(isolatedRows.rows[0].canMechanical,true);assert.equal(isolatedRows.rows[0].canPaint,false);assert.equal(isolatedRows.rows[0].canFinal,false);

// Numeric Job Card ordering must not depend on input order or creation dates.
const numericQc=fixture();numericQc.snapshot.data.jobs=[{no:'JC100'},{no:'JC2'},{no:'JC10'}];numericQc.snapshot.data.assign=[];numericQc.snapshot.data.sessions=[];numericQc.records.checklists=[];numericQc.records.tasks=[];numericQc.records.links=[];
const numericRows=await overview(numericQc,at);
assert.equal(numericRows.ok,true);
assert.deepEqual(numericRows.rows.map(x=>x.jobCard),['JC2','JC10','JC100']);
