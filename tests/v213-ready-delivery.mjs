import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ready=fs.readFileSync('app/src/main/assets/v74_updates.js','utf8');
const cons=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
const spare=fs.readFileSync('app/src/main/assets/v2/features/spare-parts/main_module.js','utf8');

assert.match(ready,/V213 READY FOR DELIVERY/);
assert.match(ready,/typeof window\.v120ReadyJobs==='function'\?window\.v120ReadyJobs\(\):\[\]/,'V120 remains Ready lifecycle authority');
assert.match(ready,/QC Pending/);
assert.match(ready,/Paint Final Pending/);
assert.match(ready,/Parts Pending/);
assert.match(ready,/Costing Pending/);
assert.match(ready,/Pending paint costing or spare parts do not block delivery/);
assert.match(ready,/j\.delivered=true;j\.deliveredAt=Date\.now\(\);j\.status='Delivered'/);
assert.match(ready,/const current=ready\(\)\.some/,'Delivery must re-check Ready state before mutation');
assert.match(cons,/Final Material Pending/);
assert.match(cons,/c\.actuals\.filter\(x=>x&&!x\.voided&&x\.locked\)/,'Only finalized locked actuals clear paint pending');
assert.match(spare,/const delivered=job\(r\.jobCard\)\?\.delivered===true/,'Delivered pending parts derives from authoritative JC delivery state');
assert.match(spare,/&&items\.some\(isDeliveredVehiclePartPending\)/,'Delivered Pending Parts uses the physical-arrival rule');
assert.match(spare,/function isDeliveredVehiclePartPending\(item\).*?\['RECEIVED','SUPERVISOR_VERIFIED','DENTER_CHECKED','SUPERVISOR_CONFIRMED','FITTED','CUSTOMER_SETTLEMENT'\]/s,'Received parts no longer count as delivered pending');
// The delivered-vehicle bucket uses physical arrival. The general Pending
// bucket can still include arrived parts waiting for supervisor verification.
const readFunction = name => spare.split('\n').find(line => line.startsWith('function '+name+'('));
const bucket = vm.runInNewContext(
  [readFunction('isDeliveredVehiclePartPending'),readFunction('managerListMatches'),'managerListMatches'].join('\n'),
  {job:no=>({delivered:no==='101'})}
);
const delivered = statuses => ({jobCard:'101', items:statuses.map(status=>({status}))});
for (const status of ['RECEIVED','SUPERVISOR_VERIFIED','DENTER_CHECKED','SUPERVISOR_CONFIRMED','FITTED','CUSTOMER_SETTLEMENT','RETURNED']) {
  assert.equal(bucket(delivered([status]),'DELIVERED_PENDING'),false,status);
}
assert.equal(bucket(delivered(['RECEIVED','ORDERED']),'DELIVERED_PENDING'),true);
assert.equal(bucket(delivered([]),'DELIVERED_PENDING'),false);
assert.equal(bucket({jobCard:'102',items:[{status:'ORDERED'}]},'DELIVERED_PENDING'),false);
assert.equal(bucket({jobCard:'102',vehicleDeliveredPartsPending:true,items:[{status:'ORDERED'}]},'DELIVERED_PENDING'),true);
const deliveryStart=ready.indexOf('/* V213 READY FOR DELIVERY');
const deliveryEnd=ready.indexOf('/* V247 IDEAL TIME MONITOR',deliveryStart);
assert.ok(deliveryStart>=0&&deliveryEnd>deliveryStart,'Ready layer boundaries must exist');
assert.doesNotMatch(ready.slice(deliveryStart,deliveryEnd),/state\.assign\.push|state\.sessions\.push/,'Ready layer must not create assignments or sessions');

console.log('V213 Ready for Delivery regression passed');
