'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const {verifySchemaEvidence}=require('../scripts/reusable-release-v444-backend.cjs');
const baseline=require('../scripts/reusable-release-v444-production-baseline.json');
const stock=require('../scripts/reusable-release-v443-production-baseline.json');

const {repositoryExcluded,deployedFiles,qc,...stockEvidence}=baseline;
const {sourceVersion,...migration}=qc.migration;
const evidence={
 ...stockEvidence,
 qc:{migrations:[{version:sourceVersion,...migration}],functions:qc.functions,receipt:qc.receipt}
};

test('accepts V444 evidence and derives the QC history digest from the reviewed source',()=>{
 const file=path.join(__dirname,'..','supabase','migrations',sourceVersion+'_'+migration.name+'.sql');
 // Git stores LF, while the working tree may translate newlines on Windows.
 const source=readFileSync(file,'utf8').replace(/\r\n/g,'\n');
 assert.equal(migration.chunks,1);
 assert.equal(createHash('md5').update(source).digest('hex'),migration.digest);
 verifySchemaEvidence([evidence]);
});

const reject=(name,alter,error)=>test(name,()=>{
 const row=structuredClone(evidence);
 alter(row);
 assert.throws(()=>verifySchemaEvidence([row]),error);
});
reject('rejects missing migration registration',row=>row.qc.migrations=[],/migration registration/);
reject('rejects duplicate migration registrations',row=>row.qc.migrations.push(row.qc.migrations[0]),/migration registration/);
reject('rejects a wrong migration digest',row=>row.qc.migrations[0].digest='0'.repeat(32),/migration.*digest/);
reject('rejects a wrong migration name',row=>row.qc.migrations[0].name='emergency_task1_workshop_targeted_qc',/migration name/);
reject('rejects migration history older than the reviewed file',row=>row.qc.migrations[0].version='20261212085959',/registration version/);

for(const signature of Object.keys(qc.functions)){
 reject('rejects a modified function body for '+signature,row=>row.qc.functions[signature].body='0'.repeat(32),/function fingerprints/);
}
const authorize='zukait_qc_target_authorized(text,text)';
reject('rejects a modified full function definition',row=>row.qc.functions[authorize].definition='0'.repeat(32),/function fingerprints/);
reject('rejects unexpected QC function ownership',row=>row.qc.functions[authorize].owner='service_role',/ownership/);
reject('rejects anonymous function execution',row=>row.qc.functions[authorize].anon=true,/permissions/);
reject('rejects an unexpected explicit function grant',row=>row.qc.functions[authorize].acl_private=false,/permissions/);
reject('rejects a missing receipt table',row=>row.qc.receipt=null,/receipt table/);
reject('rejects disabled receipt table RLS',row=>row.qc.receipt.rls=false,/RLS/);
reject('rejects an unexpected receipt table grant',row=>row.qc.receipt.authenticated=true,/permissions/);
reject('rejects a missing receipt table policy',row=>row.qc.receipt.policy=false,/policy/);

test('keeps the V443 stock safeguards and historical evidence',()=>{
 for(const key of ['migration','frozen','control_rls','control_private','guards','functions','historical_guards','ledger_mismatches','december']){
  assert.deepEqual(baseline[key],stock[key],key);
 }
 const {qc_receipts,...stockPreserved}=baseline.preserved;
 assert.deepEqual(stockPreserved,stock.preserved);
 assert.equal(baseline.migration.version,'20261211175819');
 assert.equal(baseline.migration.digest,'097b471d1c08d5e8ab9fd59a2eb7e489');
});
reject('still rejects changed stock history with valid QC evidence',row=>row.migration.digest='0'.repeat(32),/Migration components/);
reject('still rejects stock freeze changes with valid QC evidence',row=>row.frozen=false,/stock writes must remain frozen/);
reject('still rejects a stock RPC permission change',row=>row.functions['zukait_purchase_invoice_save(text,text,jsonb)'].authenticated=true,/Stock RPCs/);
test('accepts legitimate new live QC receipts without changing stock evidence',()=>{
 const row=structuredClone(evidence);
 row.preserved.qc_receipts={rows:2,digest:'314a596d5774c6f5ec0d126ff478de8a'};
 verifySchemaEvidence([row]);
 row.preserved.stock_balances.rows++;
 assert.throws(()=>verifySchemaEvidence([row]),/Frozen historical records/);
});
reject('rejects inconsistent live receipt count and empty digest',row=>row.preserved.qc_receipts.rows++,/Invalid live QC receipt evidence/);
reject('rejects malformed receipt digest',row=>row.preserved.qc_receipts.digest='invalid',/Invalid live QC receipt evidence/);
reject('rejects missing receipt evidence',row=>delete row.preserved.qc_receipts,/Invalid live QC receipt evidence/);
