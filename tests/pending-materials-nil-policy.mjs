import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../supabase/functions/workshop-api/extensions/material_nil_policy.js',import.meta.url),'utf8');
const {planMaterialNil:plan,preserveMaterialNilAuthority:guard}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const actor={id:'manager-1',role:'Manager'},supervisor={id:'supervisor-1',role:'Supervisor'};
const initial={jobs:[{no:'12345'},{no:'12346',delivered:true}],consumables:{issues:[],actuals:[]},paintPurchasing:{orders:[]}};
const command={jobCard:'12345',kind:'consumables',operation:'MARK',requestId:'request-000000000001'};
const now=Date.now();
const fail=(fn,code)=>assert.throws(fn,e=>e.message===code);
const first=plan(initial,command,actor,now);
assert.equal(first.sections.pendingMaterialNil[0].active,true);
assert.equal(first.receipt.by,actor.id);
const marked={...initial,...first.sections};
assert.deepEqual(initial.consumables,marked.consumables);
assert.deepEqual(initial.paintPurchasing,marked.paintPurchasing);
assert.equal(plan(marked,command,actor,now+1).replay,true);
fail(()=>plan(marked,command,supervisor,now),'material_nil_request_conflict');
fail(()=>plan(initial,command,{id:'e',role:'Employee'},now),'material_nil_forbidden');
const delivered=plan(initial,{...command,jobCard:'12346'},actor,now);
assert.equal(delivered.sections.pendingMaterialNil[0].active,true);
assert.equal(Object.hasOwn(delivered.sections,'jobs'),false);
for(const job of [{no:'12347',status:'Archived'},{no:'12347',deleted:true},{no:'12347',status:'Cancelled'},{no:'12347',archived:true}]){
 fail(()=>plan({...initial,jobs:[job]},{...command,jobCard:job.no},actor,now),'material_nil_job_ineligible');
}
fail(()=>plan(marked,{...command,requestId:'request-000000000002'},actor,now),'material_nil_conflict');
const paint=plan(marked,{...command,kind:'paint',requestId:'request-000000000003'},supervisor,now);
assert.equal(paint.sections.pendingMaterialNil.length,2);
const both={...marked,...paint.sections};
const reverse=plan(both,{...command,operation:'REVERSE',requestId:'request-000000000004'},supervisor,now+1);
assert.equal(reverse.sections.pendingMaterialNil.find(x=>x.kind==='consumables').active,false);
assert.equal(reverse.sections.pendingMaterialNil.find(x=>x.kind==='paint').active,true);
assert.equal(reverse.sections.pendingMaterialNilAudit.length,3);
const forged={...initial,pendingMaterialNil:[],pendingMaterialNilAudit:[{fake:true}]};
assert.deepEqual(guard(forged,marked).pendingMaterialNilAudit,marked.pendingMaterialNilAudit);
const assigned={...initial,consumables:{issues:[{jobCard:'12345',department:'Painting'}],actuals:[]}};
fail(()=>guard(assigned,marked),'material_nil_assignment_conflict');
fail(()=>plan(assigned,command,actor,now),'material_nil_conflict');
assert.doesNotThrow(()=>guard({...assigned}, {...both,...reverse.sections}));
console.log('NIL policy regression assertions passed (in-memory only)');

// Lost MARK response/refresh, followed by an independently confirmed reversal.
const reversed={...both,...reverse.sections};
const recovered=plan(reversed,command,actor,now+2);
assert.equal(recovered.replay,true);
assert.deepEqual(recovered.receipt,first.receipt);
assert.equal(Object.hasOwn(recovered,'sections'),false);
assert.equal(reversed.pendingMaterialNil.find(x=>x.kind==='consumables').active,false);
assert.equal(reversed.pendingMaterialNilAudit.length,3);
console.log('PASS old MARK replay after reversal cannot reactivate NIL');
