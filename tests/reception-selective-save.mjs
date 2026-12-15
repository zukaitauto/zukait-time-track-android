import assert from 'node:assert/strict';
import {receptionPromiseTransition} from '../supabase/functions/workshop-api/reception_dashboard_rules.js';
import {vehicleMovement} from '../supabase/functions/workshop-api/vehicle_movement_rules.js';
import {insuranceLpoTransition} from '../supabase/functions/workshop-api/insurance_management_rules.js';
import {sharedWorkshopSections} from '../supabase/functions/workshop-api/extensions/shared_workshop_sections.js';
const now=Date.parse('2026-12-15T09:00:00+04:00');
const user={id:'QA',role:'Manager',name:'QA'};
const initial={jobs:[{no:'QA1',jobType:'INSURANCE',status:'Open',createdAt:now-86400000}],sessions:[{id:'keep'}],consumables:{keep:true}};
const cases=[
 [receptionPromiseTransition,{action:'reception_promise_date',job_card:'QA1',promise_date:'2026-12-16',expected_promise_date:'',request_id:'11111111-1111-4111-8111-111111111111'},'promiseAudit','promise_date','2026-12-17'],
 [vehicleMovement,{action:'reception_vehicle_movement',job_card:'QA1',location:'VWC',expected_location:'VIW',movement_date:'2026-12-15',reason:'QA',request_id:'22222222-2222-4222-8222-222222222222'},'vehicleMovements','reason','different'],
 [insuranceLpoTransition,{action:'insurance_lpo',job_card:'QA1',amount:'10.500',received_date:'2026-12-15',expected_revision:0,request_id:'33333333-3333-4333-8333-333333333333'},'insuranceLpo','amount','11']
];
for(const [transition,req,audit,field,changed] of cases){
 const before=structuredClone(initial), result=transition(before,user,req,now);
 assert.equal(result.ok,true,JSON.stringify(result));
 const patch=sharedWorkshopSections(before,result.data);
 assert.deepEqual(Object.keys(patch.p_sections),['jobs']);
 assert.deepEqual(patch.p_removed,[]);
 assert.deepEqual({...before,...patch.p_sections},result.data);
 assert.deepEqual(before,initial);
 assert.ok(result.data.jobs[0][audit]);
 assert.equal(transition(result.data,user,req,now).duplicate,true);
 assert.equal(transition(result.data,user,{...req,[field]:changed},now).ok,false);
 assert.equal(transition(before,{...user,role:'Employee'},req,now).ok,false);
 console.log('PASS',req.action);
}
