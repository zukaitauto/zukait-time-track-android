import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../supabase/functions/workshop-api/time_management_rules.js',import.meta.url),'utf8');
const {timeManagementTransition:run}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const actor={id:'sup',role:'Supervisor'}, request={operation:'ALLOCATE_NEW',requestId:'tm-1234567890123456',jobCard:'123',targetEmployeeId:'emp',minutes:120};
const fixture=()=>({jobs:[{no:'123'}],users:[{id:'emp',role:'Employee',name:'Tech'}],assign:[],sessions:[{id:'old',emp:'other',job:'456',start:100,end:200}],additionalActions:[]});
const initial=fixture(),before=JSON.stringify(initial),r=run(initial,actor,request,1000);
assert.equal(r.ok,true);assert.equal(r.data.assign.length,1);assert.equal(r.data.assign[0].suggested,120);assert.equal(JSON.stringify(initial),before);
assert.deepEqual(r.data.sessions,initial.sessions);assert.deepEqual(r.data.jobs,initial.jobs);assert.equal(r.data.lastActions.sup.text,'Assigned 123 to Tech');
assert.equal(run(r.data,actor,request,2000).duplicate,true);
assert.equal(run(r.data,actor,{...request,minutes:121},2000).ok,false);
assert.equal(run(r.data,actor,{...request,requestId:'tm-1234567890123457'},2000).ok,false);
for(const role of ['Employee','Manager','Receptionist'])assert.equal(run(fixture(),{...actor,role},request).ok,false);
for(const change of [{jobCard:'ID001'},{jobCard:'missing'},{minutes:0},{minutes:1.5},{targetEmployeeId:'missing'}])assert.equal(run(fixture(),actor,{...request,...change}).ok,false);
for(const flag of ['delivered','archived','deleted','cancelled']){const f=fixture();f.jobs[0][flag]=true;assert.equal(run(f,actor,request).ok,false)}
console.log('New allocation regression assertions passed');
