import assert from 'node:assert/strict';
import {timeManagementTransition,allocationToken} from '../supabase/functions/workshop-api/time_management_rules.js';
const actor={id:'sup',role:'Supervisor'},at=Date.UTC(2026,11,15,5);
let data={jobs:[{no:'QA1',status:'Open'}],users:[{id:'e1',role:'Employee'},{id:'e2',role:'Employee'}],assign:[{id:'a1',job:'QA1',emp:'e1',suggested:120,assignedAt:at-1000}],sessions:[],additionalActions:[],suggestedEdits:[],cancelledAssignments:[]};
for(const [i,operation,minutes] of [[1,'ADD',30],[2,'REDUCE',10],[3,'SPLIT',20]]){
 const request={operation,minutes,requestId:'tm-qa-regression-000000'+i,reason:'QA regression',assignmentId:'a1',expectedSource:allocationToken(data.assign[0]),targetEmployeeId:'e2',expectedTarget:null};
 const result=timeManagementTransition(data,actor,request,at);assert.equal(result.ok,true,JSON.stringify(result));data=result.data;
 assert.equal(timeManagementTransition(data,actor,request,at).duplicate,true);
 assert.equal(timeManagementTransition(data,actor,{...request,minutes:minutes+1},at).code,'time_request_reused');
}
assert.equal(data.assign[0].suggested,120);assert.equal(data.assign[1].suggested,20);
assert.equal(timeManagementTransition(data,{id:'e1',role:'Employee'},{operation:'ADD'},at).code,'time_permission_denied');
console.log('PASS ADD REDUCE SPLIT replay request reuse permissions');
