import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const asset = name => fs.readFileSync('app/src/main/assets/' + name, 'utf8');
function extract(source, start, end) {
 const first = source.indexOf(start);
 const last = source.indexOf(end, first);
 assert.ok(first >= 0 && last > first);
 return source.slice(first, last);
}

const row = {id:'issued-qa', clientRequestId:'created-qa', department:'Painting', lines:[{quantity:4}]};
const pending = new Map(), alerts = [], requests = [];
const state = {unrelatedDraft:{value:'keep me'},consumables:{issues:[row],audit:[]}};
const draft = {type:'issued',jc:{job:{no:'QA-1'}},lines:[{materialId:'m',brandId:'b',quantity:4}]};
let revisionReads=0, fullReads=0;
let saved = row, revision = 22, loseResponse = true, failRefresh = false, renders = 0;
const window = {ZukaitConsumables:{ensureState:s=>s.consumables}};
const context = vm.createContext({
 window,state,draft,me:{id:'qa',role:'Supervisor'},sessionEpoch:1,cloudRevision:17,
 stale:()=>false,clone:structuredClone,console:{warn:()=>{}},
 alert:message=>alerts.push(message),confirm:()=>true,
 C:()=>({TYPES:{ISSUED:'issued',ADDITIONAL:'additional'}}),
 consRecentDuplicate:()=>false,consRefreshIssueFinishState:()=>{},
 openPaintingConsumables:()=>renders++,
 document:{getElementById:()=>null},
 sessionStorage:{getItem:k=>pending.get(k),setItem:(k,v)=>pending.set(k,v),removeItem:k=>pending.delete(k)},
 crypto:{randomUUID:()=> '8120e899-ac93-4d41-a178-6a6bb1827b64'},
 readLatest:async()=>{
  fullReads++;
  if(failRefresh)throw Error('NETWORK');
  return {revision,data:{unrelatedDraft:{value:'server'},consumables:{issues:[saved],audit:[{id:'audit-qa',entityId:saved.id}]}}};
 },
 api:async ({action,command})=>{
  if(action==="revision"){revisionReads++;return {ok:true,revision};}
  const replayed = requests.some(request=>request.clientRequestId===command.clientRequestId);
  requests.push(command);
  if(!replayed){
   revision++;
   if(command.operation==='ISSUE')saved={...row,clientRequestId:command.clientRequestId};
   else saved={...row,lines:command.lines};
  }
  if(loseResponse){loseResponse=false;throw Error('NETWORK');}
  return {ok:true,receipt:saved,server_revision:revision,replayed};
 }
});
const cloud = asset('cloud_sync.js'), ui = asset('consumables_ui.js');
vm.runInContext(extract(cloud,'  async function readMaterialRevision','  async function paintingActualCommand'),context);
window.zukaitCloud = {
 dirty:true,ready:true,revision:17,readMaterialRevision:context.readMaterialRevision,
 consumablesIssueCommand:context.consumablesIssueCommand,
 consumablesIssueMutationCommand:context.consumablesIssueMutationCommand
};
vm.runInContext(extract(ui,'window.consFinishIssue=','window.openConsumablesActual=')+
 extract(ui,'const consIssueMutationPending=','window.consManagerEditSuggested=')+
 '\nwindow.qaMutation=consAtomicIssueMutation;',context);
await window.consFinishIssue();
assert.equal(draft.lines[0].quantity,4);
assert.equal(renders,0);
assert.match(alerts.at(-1),/Save not confirmed/);
await window.consFinishIssue();
assert.deepEqual(requests[0],requests[1]);
assert.equal(renders,1);
assert.equal(state.consumables.issues[0].clientRequestId,requests[0].clientRequestId);
assert.equal(state.unrelatedDraft.value,'keep me');

const readsBeforeCorrection=fullReads;
loseResponse = true;
const correction = [{materialId:'m',brandId:'b',quantity:6}];
await assert.rejects(window.qaMutation(saved,'CORRECT','QA correction',correction),/NETWORK/);
assert.equal(pending.size,1);
assert.equal(revisionReads,1);
assert.equal(fullReads,readsBeforeCorrection,"The correction preflight reads revision metadata only");
assert.equal(requests.at(-1).expectedRevision,23,'Use the server read revision while local edits are pending');
assert.equal(state.consumables.issues[0].lines[0].quantity,4);
await window.qaMutation(saved,'CORRECT','QA correction',correction);
assert.deepEqual(requests[2],requests[3]);
assert.equal(revisionReads,1,"A retry must reuse the original revision and request ID");
assert.equal(state.consumables.issues[0].lines[0].quantity,6);
assert.equal(state.consumables.audit.length,1);
assert.equal(pending.size,0);
assert.equal(window.zukaitCloud.dirty,true);

failRefresh=true;
await context.consumablesIssueMutationCommand({operation:'CORRECT',issueId:saved.id,clientRequestId:'refresh-failure',lines:correction});
assert.equal(state.consumables.issues[0].lines[0].quantity,6);
console.log('PASS Painting client keeps form and command on lost response, refreshes saved rows, and preserves unrelated pending edits');
