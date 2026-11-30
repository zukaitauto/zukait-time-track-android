'use strict';
// Pure recovery decision model. No deployment or database mutation.
const assert=require('node:assert/strict');
function recovery({previousVerified,backendCompatible,android,web,updater,installedCandidate=false}){
 const states=['previous','candidate','unknown'];
 for(const s of [android,web,updater])assert.ok(states.includes(s));
 assert.equal(typeof previousVerified,'boolean');
 assert.equal(typeof backendCompatible,'boolean');
 assert.equal(typeof installedCandidate,'boolean');
 if(android==='candidate'&&web==='candidate'&&updater==='candidate')
 return {action:'verify-public-parity',hold:true};
 if([android,web,updater].includes('unknown'))return {action:'inspect-public-state',hold:true};
 if(!previousVerified||!backendCompatible||installedCandidate)return {action:'manual-forward-recovery',hold:true};
 if(android==='previous'&&web==='previous'&&updater==='previous')return {action:'verify-previous-parity',hold:true};
 return {action:'restore-verified-previous',hold:true,targets:['updater','web','android'].filter(k=>({android,web,updater})[k]==='candidate')};
}
module.exports={recovery};
if(require.main===module){
 const base={previousVerified:true,backendCompatible:true,android:'previous',web:'previous',updater:'previous'};
 const run=x=>recovery({...base,...x});
 assert.equal(run({}).action,'verify-previous-parity');
 assert.deepEqual(run({android:'candidate'}).targets,['android']);
 assert.deepEqual(run({web:'candidate'}).targets,['web']);
 assert.deepEqual(run({updater:'candidate',web:'candidate'}).targets,['updater','web']);
 assert.equal(run({android:'candidate',web:'candidate',updater:'candidate'}).action,'verify-public-parity');
 for(const k of ['android','web','updater'])assert.equal(run({[k]:'unknown'}).action,'inspect-public-state');
 for(const k of ['previousVerified','backendCompatible'])assert.equal(run({[k]:false,web:'candidate'}).action,'manual-forward-recovery');
 assert.equal(run({android:'candidate',installedCandidate:true}).action,'manual-forward-recovery');
 assert.throws(()=>run({web:'invalid'}));
 for(const android of ['previous','candidate','unknown'])for(const web of ['previous','candidate','unknown'])for(const updater of ['previous','candidate','unknown'])assert.equal(run({android,web,updater}).hold,true);
 console.log('PASS: simulated recovery decisions; publication remains held pending independent verification');
}
