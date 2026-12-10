import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../app/src/main/assets/consumables.js');
const elements=new Map(),storage=new Map(),requests=[],alerts=[];
const element=id=>{if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',textContent:'',dataset:{},classList:{add(){},remove(){}}});return elements.get(id)};
const state={jobs:[{no:'JC1',vehicle:'Toyota Camry',reg:'REG1',status:'Open'},{no:'JC2',vehicle:'Lexus',status:'Open'}],assign:[]};
const m=C.addMaterial(state,{name:'Clear coat',unit:'Liter',category:'Consumable',department:'Painting'},{id:'M1',role:'Manager'});
const b=C.addBrand(state,{name:'Brand'},{id:'M1',role:'Manager'});
let token='token1',revision=0,lines=[],timeout=false,last=null,denied=false,publishedAt=null,issuedAt=null;const prompts=[];const lifecycleReceipts=new Map();
const ctx={state,navigator:{onLine:true},users:[],me:{id:'S1',role:'Supervisor'},ZukaitConsumables:C,console,
 ZUKAIT_STOCK_SUGGESTION_DRAFT_QA:true,
 zukaitAuth:{getToken:()=>token},
 localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)},
 zukaitCloud:{async stockRequest(body){
   const request=JSON.parse(JSON.stringify(body));requests.push(request);
   const draft=()=>({draftId:'primary:one',jobCard:body.jobCard,revision,lines,publishedAt,issuedAt});
   if(body.operation==='SUGGESTION_GET')return {ok:true,draft:draft()};
   if(['SUGGESTION_PUBLISH','SUGGESTION_ISSUE','SUGGESTION_RETURN'].includes(body.operation)){
     if(lifecycleReceipts.has(body.requestId))return lifecycleReceipts.get(body.requestId);
     let result;
     if(body.operation==='SUGGESTION_PUBLISH'){
       assert.equal(body.data.expectedRevision,revision);revision++;publishedAt='2026-11-28T12:00:00Z';
       result={ok:true,draft:draft()};
     }else if(body.operation==='SUGGESTION_ISSUE'){
       assert.equal(body.data.expectedRevision,revision);assert.ok(publishedAt);assert.equal(issuedAt,null);
       assert.equal(body.data.colourCode,'040');issuedAt='2026-11-28T12:05:00Z';revision++;
       lines=lines.map((l,i)=>({...l,reservationId:'res-'+(i+1),returnedQuantity:0,remainingIssuedQuantity:l.quantity}));
       result={ok:true,receipt:{issue:{jobCard:body.jobCard,clientRequestId:'suggestion-bridge:'+body.requestId},stock:{issuedAt},serverRevision:20}};
     }else{
       const l=lines.find(x=>x.reservationId===body.data.reservationId);assert.ok(l);
       l.returnedQuantity+=body.data.quantity;l.remainingIssuedQuantity-=body.data.quantity;
       result={ok:true,receipt:{jobCard:body.jobCard,reservationId:l.reservationId}};
     }
     lifecycleReceipts.set(body.requestId,result);
     if(timeout){timeout=false;throw Error('connection lost after lifecycle commit');}
     return result;
   }
   if(denied)return {ok:false,code:'insufficient_stock'};
   if(last?.id===body.requestId)return {ok:true,draft:last.draft};
   if(body.data.expectedRevision!==revision)return {ok:false,code:'suggestion_revision_conflict'};
   revision++;lines=request.data.lines;last={id:body.requestId,draft:draft()};
   if(timeout){timeout=false;throw Error('connection lost after save');}
   return {ok:true,draft:draft()};
 }},
 document:{head:{appendChild(){}},createElement(){return {}},getElementById(id){return ['supervisorView','managerView'].includes(id)?null:element(id)},querySelectorAll(){return []}},
 alert:x=>alerts.push(x),prompt:()=>prompts.shift()??null,confirm:()=>true,setTimeout:fn=>fn(),render(){},save(){throw Error('Legacy save must not run in draft pilot')},closeModal(){},openModal(html){ctx.modal=html}};
ctx.window=ctx;vm.createContext(ctx);
vm.runInContext('let me=window.me; delete window.me;',ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_stock_core.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8'),ctx);
const fill=values=>Object.entries(values).forEach(([id,value])=>element(id).value=value);
const open=async()=>{ctx.openConsumablesEntry('issued');fill({consJc:'JC1'});await ctx.consLoadJC('issued');};
await open();
assert.match(ctx.modal,/SAVE DRAFT & RESERVE/);
assert.doesNotMatch(ctx.modal,/onclick="consFinishIssue\(\)"/);
assert.equal(element('consDraftSaveBtn').disabled,true);
fill({consMaterial:m.id,consBrand:b.id,consQty:'5'});ctx.consAddLine();
assert.equal(element('consDraftSaveBtn').disabled,false);
assert.equal(requests.filter(x=>x.operation==='SUGGESTION_SAVE').length,0);
ctx.consFinishIssue();
assert.match(alerts.at(-1),/Publishing is not enabled/);
timeout=true;
await ctx.consSaveSuggestionDraft();
assert.equal(revision,1);
assert.equal(lines[0].quantity,5);
assert.equal(storage.size,1);
assert.match(element('consDraftSaveStatus').textContent,/Unconfirmed save/);
const original=requests.at(-1);
await open();
assert.match(element('consDraftSaveBtn').textContent,/RETRY EXACT SAVE/);
ctx.consRemoveLine(0);
await ctx.consSaveSuggestionDraft();
const replay=requests.filter(x=>x.operation==='SUGGESTION_SAVE').at(-1);
assert.deepEqual(replay,original);
assert.equal(revision,1);
assert.equal(storage.size,0);
assert.match(element('consDraftSaveStatus').textContent,/Draft saved/);
await open();
assert.match(element('consDraftRows').innerHTML,/5 Liter/);
fill({consMaterial:m.id,consBrand:b.id,consQty:'2'});ctx.consAddLine();
denied=true;
await ctx.consSaveSuggestionDraft();
assert.equal(revision,1);
assert.equal(storage.size,0);
assert.match(element('consDraftSaveStatus').textContent,/insufficient_stock/);
denied=false;
await ctx.consReloadSuggestionDraft();
ctx.consRemoveLine(0);
await ctx.consSaveSuggestionDraft();
assert.equal(revision,2);
assert.deepEqual(lines,[]);
assert.equal(storage.size,0);
assert.equal(state.consumables.issues.length,0);
assert.equal(state.consumables.actuals.length,0);
console.log('Supervisor draft UI: recover, retry exact payload, rejection, cancellation, legacy preservation PASS');

ctx.ZUKAIT_STOCK_SUGGESTION_LIFECYCLE_QA=true;
ctx.ZUKAIT_STOCK_SUGGESTION_ISSUE_QA=true;
await open();
fill({consMaterial:m.id,consBrand:b.id,consQty:'4'});ctx.consAddLine();
assert.equal(element('consDraftPublishBtn').disabled,true,'cannot publish unsaved edits');
await ctx.consSaveSuggestionDraft();
assert.equal(revision,3);
assert.equal(element('consDraftPublishBtn').disabled,false);
timeout=true;
await ctx.consPublishSuggestionDraft();
assert.equal(revision,4);
assert.equal(storage.size,1);
const publishRequest=requests.at(-1);
await open();
assert.match(element('consDraftPublishBtn').textContent,/RETRY PUBLICATION/);
await ctx.consPublishSuggestionDraft();
assert.deepEqual(requests.filter(x=>x.operation==='SUGGESTION_PUBLISH').at(-1),publishRequest);
assert.equal(revision,4);
assert.equal(storage.size,0);
assert.equal(element('consDraftPublishBtn').disabled,true);
assert.equal(element('consDraftIssueBtn').disabled,false);
fill({consColour:'040'});
timeout=true;
await ctx.consIssueSuggestionDraft();
assert.equal(revision,5);
assert.equal(storage.size,1);
const issueRequest=requests.at(-1);
await open();
assert.match(element('consDraftIssueBtn').textContent,/RETRY ISSUING/);
fill({consColour:'changed after timeout'});
await ctx.consIssueSuggestionDraft();
assert.deepEqual(requests.filter(x=>x.operation==='SUGGESTION_ISSUE').at(-1),issueRequest);
assert.equal(revision,5);
assert.equal(storage.size,0);
assert.equal(element('consDraftIssueBtn').disabled,true);
await open();
assert.match(element('consDraftReturnActions').innerHTML,/Remaining: 4/);
prompts.push('1.5','Unused material');
timeout=true;
await ctx.consReturnSuggestionLine(0);
assert.equal(lines[0].remainingIssuedQuantity,2.5);
assert.equal(storage.size,1);
const returnRequest=requests.at(-1);
await open();
assert.match(element('consDraftReturnActions').innerHTML,/RETRY RETURN/);
await ctx.consRetrySuggestionLifecycle();
assert.deepEqual(requests.filter(x=>x.operation==='SUGGESTION_RETURN').at(-1),returnRequest);
assert.equal(lines[0].remainingIssuedQuantity,2.5);
assert.equal(storage.size,0);
assert.match(element('consDraftReturnActions').innerHTML,/Remaining: 2.5/);
assert.equal(state.consumables.issues.length,0,'test return controls never write legacy state');
console.log('Supervisor lifecycle UI: publish and return reconnect and exact replay PASS');
