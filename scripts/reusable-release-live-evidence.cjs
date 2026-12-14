'use strict';
// Read-only live evidence collection; no credentials or publication privileges required
// beyond the authenticated GitHub CLI's actions:read permission.
const {execFileSync}=require('node:child_process');
const {validateEvidence,workflowsFor}=require('./reusable-release-evidence.cjs');
const assert=require('node:assert/strict');
function collect(candidate,repository,api){
 assert.match(repository,/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
 assert.match(candidate.sourceCommit,/^[a-f0-9]{40}$/);
 assert.ok(Number.isSafeInteger(candidate.signedArtifactId)&&candidate.signedArtifactId>0);
 const runs=workflowsFor(candidate.versionName).map(name=>{
  const id=candidate.workflowRuns?.[name];
  assert.ok(Number.isSafeInteger(id)&&id>0,'Missing selected run: '+name);
  const run=api('repos/'+repository+'/actions/runs/'+id);
  assert.equal(run.id,id);
  return run;
 });
 const artifact=api('repos/'+repository+'/actions/artifacts/'+candidate.signedArtifactId);
 validateEvidence({candidate,runs,artifact});
 return {candidate,runs,artifact};
}
function collectManifest(manifest,repository,api){
 const {validateManifest}=require('./reusable-release-manifest.cjs');
 validateManifest(manifest);
 return collect(manifest.candidate,repository,api);
}
function githubApi(endpoint){
 return JSON.parse(execFileSync('gh',['api',endpoint],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024}));
}
if(require.main===module){
 const fs=require('node:fs');
 const manifest=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const evidence=collectManifest(manifest,process.env.GITHUB_REPOSITORY,githubApi);
 const candidate=evidence.candidate;
 console.log(JSON.stringify({verified:true,sourceCommit:candidate.sourceCommit,workflowIds:evidence.runs.map(r=>r.id),artifactId:evidence.artifact.id}));
}
module.exports={collect,collectManifest};
