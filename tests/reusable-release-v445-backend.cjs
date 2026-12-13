'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {verifySchemaEvidence,verifyPublisherSource}=require('../scripts/reusable-release-v445-backend.cjs');
const baseline=require('../scripts/reusable-release-v444-production-baseline.json');
const {repositoryExcluded,deployedFiles,qc,...stock}=structuredClone(baseline);
const {sourceVersion,...migration}=qc.migration;
const evidence={...stock,qc:{migrations:[{version:sourceVersion,...migration}],functions:qc.functions,receipt:qc.receipt}};
const bodies={
 zukait_stock_painting_actual_atomic:'81492a5091257160fb7db403f264d1b5',
 zukait_stock_painting_issue_atomic:'515fab4f6de53a7ee8338d9fbeee4bb2',
 zukait_stock_painting_issue_cancel_atomic:'dd9a474306b1135d2c658c93b5bd14b9',
 zukait_stock_painting_issue_correct_atomic:'58f1bd873303c96111a591d02b1819a6'
};
for(const [name,body] of Object.entries(bodies)) evidence.functions[Object.keys(evidence.functions).find(k=>k.startsWith(name+'('))].body=body;
test('accepts reviewed V445 schema fixture',()=>verifySchemaEvidence([evidence]));
test('validates exact signed V445 source',()=>verifyPublisherSource({versionName:'V445',versionCode:408,sourceCommit:'fe26b2dca51e8b9045f77ff2ef230492565b4ca6'}));
for(const name of Object.keys(bodies)){
 const key=Object.keys(evidence.functions).find(k=>k.startsWith(name+'('));
 test('rejects previous body '+name,()=>{const row=structuredClone(evidence);row.functions[key].body=baseline.functions[key].body;assert.throws(()=>verifySchemaEvidence([row]));});
 test('rejects public execution '+name,()=>{const row=structuredClone(evidence);row.functions[key].anon=true;assert.throws(()=>verifySchemaEvidence([row]));});
}
for(const [label,alter] of [['stock freeze',r=>r.frozen=false],['ledger mismatch',r=>r.ledger_mismatches=1],['historical cost drift',r=>r.preserved.locked_painting_lots.digest='0'.repeat(32)],['QC permission drift',r=>r.qc.receipt.authenticated=true]]){
 test('rejects '+label,()=>{const row=structuredClone(evidence);alter(row);assert.throws(()=>verifySchemaEvidence([row]));});
}
