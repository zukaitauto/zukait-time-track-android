import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../app/src/main/assets/consumables.js');
const elements=new Map(),alerts=[],prompts=[];
const element=id=>{if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',textContent:'',dataset:{},classList:{add(){},remove(){}}});return elements.get(id)};
let tile=null;
const parent={classList:{add(){}}};
const available={textContent:'AVAILABLE WORKERS',parentElement:parent,closest(){return this},insertAdjacentElement(position,card){tile=card}};
const host={querySelector(){return tile},querySelectorAll(selector){return selector.startsWith('.cons-launch')?[]:[available]}};
const state={jobs:[{no:'JC1',vehicle:'Toyota Camry',make:'Toyota',model:'Camry',year:2020,reg:'REG1',colorCode:'040',status:'Open'},{no:'JC2',vehicle:'Lexus LX',make:'Lexus',model:'LX',year:2021,reg:'REG2',status:'Open'},{no:'ID001'}],assign:[{job:'JC1',emp:'P1',assignedBy:'S1'}]};
const ctx={state,navigator:{onLine:false},users:[{id:'P1',name:'Painter',department:'Painter'},{id:'S1',name:'Supervisor',role:'Supervisor'}],me:{id:'M1',role:'Manager'},ZukaitConsumables:C,console,
 document:{head:{appendChild(){}},createElement(){return {}},getElementById(id){if(id==='supervisorView')return host;if(id==='managerView')return null;return element(id)},querySelectorAll(selector){if(selector==='.cons-search-tabs button'||selector==='.cons-price-choice button')return [];return element('consActualRows').innerHTML.match(/value="([^"]*)"/g)?.map(x=>({value:x.slice(7,-1)}))||[]}},
 alert:x=>alerts.push(x),prompt:()=>prompts.length?prompts.shift():'Verified correction',confirm:()=>true,setTimeout:fn=>fn(),render(){},save(){ctx.saved=JSON.stringify(state)},closeModal(){},openModal(html){ctx.modal=html}};
ctx.window=ctx;vm.createContext(ctx);
vm.runInContext('let me=window.me; delete window.me;',ctx);
const html=fs.readFileSync('app/src/main/assets/offline_test.html','utf8');
const vehicleFormatter=html.slice(html.indexOf('function formatVehicleName('),html.indexOf('const KEY='));
vm.runInContext(vehicleFormatter,ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_stock_core.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8'),ctx);
const storage=new Map();
ctx.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
ctx.crypto={randomUUID};
ctx.sessionStorage=ctx.localStorage;
let serverRevision=10, confirmedRevision=10;
const masterCalls=[];
ctx.zukaitCloud={
 ready:true,
 get revision(){return confirmedRevision},
 readMaterialRevision:async()=>serverRevision,
 materialMasterCommand:async command=>{
  assert.equal(command.expectedRevision,serverRevision,'Master command must use confirmed server revision');
  const actor=vm.runInContext('me',ctx);
  const draft=structuredClone(state), section=C.ensureState(draft), before=structuredClone(section), auditStart=section.audit.length;
  let receipt;
  switch(command.operation){
   case 'CREATE': receipt=C.addMaterial(draft,command,actor);break;
   case 'BRAND': receipt=C.addBrand(draft,{name:command.name},actor);break;
   case 'PRICE_CREATE': receipt=C.setPrice(draft,command,actor);break;
   case 'PRICE_CORRECT': receipt=C.managerCorrectPrice(draft,command.priceId,command.pricePerUnit,actor,command.reason);break;
   default: throw Error('Unexpected master command '+command.operation);
  }
  masterCalls.push(command.operation);
  serverRevision++;
  return {ok:true,receipt,server_revision:serverRevision,changedActuals:section.actuals.filter(x=>JSON.stringify(x)!==JSON.stringify(before.actuals.find(y=>y.id===x.id))),audit:section.audit.slice(auditStart)};
 },
 consumablesIssueCommand:async command=>({ok:true,receipt:C.issue(state,{...command,colourCode:state.jobs.find(job=>job.no===command.jobCard)?.colorCode},vm.runInContext('me',ctx),command.operation==='ADDITIONAL'?C.TYPES.ADDITIONAL:C.TYPES.ISSUED)}),
 paintingActualCommand:async command=>({ok:true,receipt:C.finishActual(state,command,vm.runInContext('me',ctx))}),
 readLatest:async()=>({data:state,revision:serverRevision}),pull:async()=>{confirmedRevision=serverRevision;return true}
};
const fill=values=>Object.entries(values).forEach(([id,value])=>element(id).value=value);
fill({cmNewMaterial:'Primer',cmNewUnit:'Liter',cmNewCategory:'Consumable',cmNewDepartment:'Painting'});
await ctx.consCreateMaterial();assert.equal(state.consumables.materials.length,1);
fill({cmMaterial:'Primer',cmBrand:'Brand',cmPrice:'3.5',cmDate:'2020-01-01'});
await ctx.zukaitCloud.pull();await ctx.consSaveMaster();assert.deepEqual(masterCalls,['CREATE','BRAND','PRICE_CREATE']);assert.equal(state.consumables.brands.length,1);assert.match(element('cmList').innerHTML,/OMR 3.500/);assert.doesNotMatch(element('cmList').innerHTML,/NaN/);
const m=state.consumables.materials[0],b=state.consumables.brands[0];
assert.equal(m.department,'Painting','New painting Master item must retain selected department');
vm.runInContext("me={id:'S1',role:'Supervisor'}",ctx);ctx.render();assert.equal(tile.className,'cons-supervisor-tile');ctx.render();assert.ok(tile);
ctx.openConsumablesEntry('issued');fill({consJc:'REG1'});ctx.consFindJC('issued');assert.match(element('consJcResults').innerHTML,/JC1/);assert.match(element('consJcResults').innerHTML,/REG1/);ctx.consSelectJC('JC1');assert.match(element('consVehicleDetails').innerHTML,/Toyota Camry/);assert.match(element('consVehicleDetails').innerHTML,/REG1/);assert.match(element('consVehicleDetails').innerHTML,/2020/);
assert.equal(element('consFinishBtn').disabled,true,'FINISH must remain disabled before a material line is added');
ctx.openConsumablesEntry('issued');fill({consJc:'JC1'});ctx.consLoadJC('issued');fill({consMaterial:m.id,consBrand:b.id,consQty:'2',consPainter:'P1',consColour:'040'});ctx.consAddLine();assert.equal(element('consFinishBtn').disabled,false,'FINISH must enable after valid JC, painter and material line');await ctx.consFinishIssue();
assert.equal(state.consumables.issues.length,1);
ctx.openConsumablesEntry('additional');assert.match(ctx.modal,/consAdditionalWorkspace/);assert.doesNotMatch(ctx.modal,/id="consPainter"/);assert.doesNotMatch(ctx.modal,/id="consColour"/);fill({consJc:''});ctx.consFindJC('additional',true);assert.match(element('consJcResults').innerHTML,/JC1/);assert.doesNotMatch(element('consJcResults').innerHTML,/JC2/);ctx.consSelectJC('JC1');assert.match(element('consAdditionalContext').innerHTML,/ADDING EXTRA MATERIALS TO JC JC1/);assert.match(element('consAdditionalContext').innerHTML,/Painter/);fill({consMaterial:m.id,consBrand:b.id,consQty:'0.5'});ctx.consAddLine();assert.equal(element('consFinishBtn').disabled,false,'Additional FINISH must enable without re-entering painter/supervisor/colour');await ctx.consFinishIssue();
assert.equal(state.consumables.issues.length,2);const additional=state.consumables.issues.find(x=>x.type===C.TYPES.ADDITIONAL);assert.ok(additional);assert.equal(additional.mainPainterId,'P1');assert.equal(additional.allottedSupervisorId,'S1');assert.equal(additional.colourCode,'040');
await ctx.openConsumablesActual();fill({consActualJc:'JC1'});ctx.consLoadActual();assert.match(element('consActualRows').innerHTML,/Primer/);assert.doesNotMatch(element('consActualRows').innerHTML,/max="2.5"/,'Actual Qty must not be capped to issued quantity');assert.match(element('consActualRows').innerHTML,/value="2.5"/);
element('consActualRows').innerHTML=element('consActualRows').innerHTML.replace('value="2.5"','value="2.25"');ctx.consFinishActual();assert.equal(state.consumables.actuals.length,0);assert.match(ctx.modal,/FINAL CHECK BEFORE LOCKING/);assert.match(ctx.modal,/OMR 7.875/);await ctx.consConfirmFinishActual();assert.equal(state.consumables.actuals.length,1);assert.equal(state.consumables.actuals[0].totalCost,7.875);assert.equal(state.consumables.actuals[0].createdBy,'S1');
fill({consSearchJc:'JC1'});ctx.consShowSearch();let searchHtml=element('consSearchResult').innerHTML;
assert.match(searchHtml,/SUGGESTED \/ ISSUED/);assert.match(searchHtml,/2 Liter/,'Base Suggested / Issued quantity must remain its own row');assert.match(searchHtml,/0.5 Liter/,'Additional material quantity must appear in the same list');assert.match(searchHtml,/cons-add-badge[^>]*>ADD</,'Additional material row must carry the ADD badge');assert.match(searchHtml,/Price \(OMR\)/);assert.match(searchHtml,/Material Cost \(OMR\)/);assert.match(searchHtml,/8\.750/,'Suggested / Issued total must include base and Additional material costs');assert.match(searchHtml,/Total Material Cost \(OMR\)/);assert.doesNotMatch(searchHtml,/Based on current material price/);assert.doesNotMatch(searchHtml,/Actual Quantity/);assert.doesNotMatch(searchHtml,/Approx\./);
ctx.consSetSearchView('actual');ctx.consShowSearch();searchHtml=element('consSearchResult').innerHTML;
assert.match(searchHtml,/ACTUAL MATERIALS/);assert.match(searchHtml,/Actual Quantity/);assert.match(searchHtml,/Actual Cost \(OMR\)/);assert.match(searchHtml,/2.25 Liter/);assert.match(searchHtml,/7\.875/,'Actual Materials must show finalized actual cost');assert.match(searchHtml,/Total Material Cost \(OMR\)/);assert.doesNotMatch(searchHtml,/Based on current material price/);assert.doesNotMatch(searchHtml,/Approx\./);assert.doesNotMatch(searchHtml,/\[object Object\]|undefined/);
vm.runInContext("me={id:'M1',role:'Manager'}",ctx);ctx.consRunReports();assert.match(element('crResult').innerHTML,/2.25 Liter/);assert.match(element('crResult').innerHTML,/OMR 7.875/);
fill({csmMaterial:m.id});ctx.consMaterialHistory();assert.match(element('csmResult').innerHTML,/OMR 3.500/);assert.doesNotMatch(element('csmResult').innerHTML,/NaN/);
assert.match(element('cmList').innerHTML,/>EDIT<\/button>/);assert.doesNotMatch(element('cmList').innerHTML,/EDIT PRICE|EDIT NAME \/ BRAND/);const currentPrice=state.consumables.prices.find(x=>x.materialId===m.id&&x.brandId===b.id&&!x.voided);prompts.push('4.250','Correct current master price');await ctx.zukaitCloud.pull();await ctx.consEditMasterPrice(currentPrice.id);assert.match(element('cmList').innerHTML,/OMR 4.250/);assert.equal(state.consumables.actuals[0].totalCost,9.563);assert.ok(state.consumables.audit.some(x=>x.type==='PRICE_CORRECTED'&&x.entityId===currentPrice.id));
const before=JSON.stringify(state);prompts.push(null);assert.doesNotThrow(()=>ctx.consHistoryCorrectActual(state.consumables.actuals[0].id));assert.equal(JSON.stringify(state),before);
assert.throws(()=>C.managerCorrectActual(state,state.consumables.actuals[0].id,[{materialId:m.id,brandId:b.id,quantity:1}],vm.runInContext('me',ctx),''),/REASON_REQUIRED/);assert.equal(JSON.stringify(state),before);
// Painting corrections must go through the atomic backend, never the local helper.
assert.throws(()=>C.managerCorrectIssue(state,state.consumables.issues[0].id,{colourCode:'changed'},vm.runInContext('me',ctx),''),/PAINTING_ATOMIC_CORRECTION_REQUIRED/);
assert.equal(JSON.stringify(state),before);
const supervisorActor={id:'S1',name:'Supervisor One',role:'Supervisor'};
for(const actor of [supervisorActor,vm.runInContext('me',ctx)]){
  assert.throws(()=>C.managerCorrectIssue(state,state.consumables.issues[0].id,{colourCode:'SUP-CORRECTED'},actor,'Correct wrong suggested material details'),/PAINTING_ATOMIC_CORRECTION_REQUIRED/);
  assert.equal(JSON.stringify(state),before,'Rejected local correction must preserve rows and audit');
}
fill({consActualJc:'bad'});ctx.consLoadActual();assert.equal(element('consActualVehicle').value,'');
ctx.openConsumablesModule();assert.match(ctx.modal,/<button class="cons-dept disabled" disabled><span class="cons-menu-icon" aria-hidden="true"><svg[\s\S]*?<\/svg><\/span><b>Denting Consumables<\/b><small>Coming soon<\/small><\/button>/,'Denting stays disabled with the new icon');
const hm={id:'legacy-mat',name:'Legacy Reducer',unit:'Liter',category:'Consumable',active:true},hb={id:'legacy-brand',name:'Legacy Brand',active:true},hi={id:'legacy-issue',type:C.TYPES.ISSUED,jobCard:'OLD-JC',voided:false,createdAt:1,lines:[{materialId:hm.id,brandId:hb.id,quantity:1}]};state.consumables.materials.push(hm);state.consumables.brands.push(hb);state.consumables.issues.push(hi);ctx.openConsumablesEntry('issued');fill({consMaterialSearch:'Legacy Reducer'});ctx.consSearchMaterialBrand();assert.match(element('consMaterialResults').innerHTML,/Legacy Reducer/,'historically used material must remain searchable even without a current price row');assert.match(element('consMaterialResults').innerHTML,/Legacy Brand/);state.consumables.issues.pop();state.consumables.brands.pop();state.consumables.materials.pop();
const uiSource=fs.readFileSync('app/src/main/assets/consumables_ui.js','utf8');
assert.match(uiSource,/Price on Print \/ PDF/,'Search Material print area must expose price visibility choice');
assert.match(uiSource,/PDF → WHATSAPP/,'Material detail must expose direct PDF to WhatsApp');
assert.match(uiSource,/const backAction=back\|\|/,'Consumables must derive one shared top Back action');
assert.match(uiSource,/height:26px;min-height:26px;width:auto;flex:0 0 auto/,'Consumables top navigation must stay compact and must not stretch');assert.match(uiSource,/font-size:9px;line-height:1;font-weight:900;padding:4px 8px/,'Consumables top navigation must use the approved small control sizing');
assert.match(uiSource,/replace\(\/<button\[\^>\]\*>\\s\*←\?\\s\*BACK/,'Consumables shared modal must strip duplicate embedded Back controls');
assert.match(uiSource,/const modal=\(title,body,back\)=>/,'Consumables must use one shared modal navigation wrapper');
assert.match(uiSource,/background:#dbeafe;color:#1d4ed8/,'Consumables Back control must use compact light-blue navigation styling');
assert.match(uiSource,/background:#fee2e2;color:#b91c1c/,'Consumables Close control must use distinct compact light-red styling');
assert.match(uiSource,/AndroidBridge\?\.shareHtmlAsPdfWhatsApp/,'Android material PDF must use the native PDF sharing bridge');
assert.match(uiSource,/window\.opener&&!window\.opener\.closed/,'print preview Back must return focus to its opener when available');
assert.match(uiSource,/history\.length>1/,'print preview must retain browser-history fallback');
assert.ok(uiSource.includes('cons-preview-print')&&uiSource.includes('onclick="window.print()"'),'print preview must expose an explicit Print / PDF control');
assert.match(uiSource,/WITH PRICE/);assert.match(uiSource,/WITHOUT PRICE/);
assert.match(uiSource,/consSearchView='issued'/,'Search Material must default to Suggested / Issued view');
assert.match(uiSource,/SUGGESTED \/ ISSUED/);assert.match(uiSource,/ACTUAL MATERIALS/);
assert.match(uiSource,/Price \(OMR\)/);assert.match(uiSource,/Material Cost \(OMR\)/);assert.match(uiSource,/Actual Cost \(OMR\)/);
assert.match(uiSource,/Total Material Cost \(OMR\)/);assert.doesNotMatch(uiSource,/Based on current material price/);assert.match(uiSource,/MATERIAL COST/);
assert.match(uiSource,/consPrintPriceMode==='without'/,'print authority must support without-price mode');
assert.match(uiSource,/\.cons-price-col,\.cons-list-total,\.cons-price-note,\.cons-cost-label/,'WITHOUT PRICE must strip price columns, totals and costing labels');
assert.doesNotMatch(uiSource,/PRINT \/ PDF BOTH/,'combined Suggested + Actual print must not return');
assert.doesNotMatch(uiSource,/Approx\./,'Search Material UI must not use Approx wording');
assert.match(uiSource,/name="viewport" content="width=device-width,initial-scale=1"/,'print preview must be mobile responsive');
assert.match(uiSource,/cons-entry-line-cards/,'Suggested / Issued entry must use responsive material cards');
assert.match(uiSource,/cons-actual-line-cards/,'Actual Materials entry must use responsive cards');
assert.match(uiSource,/SUGGESTED QTY/,'Actual material cards must keep the suggested issued allowance visible');
assert.match(uiSource,/ACTUAL QTY/,'Actual material cards must keep the editable actual quantity');
assert.match(uiSource,/cons-review-cards/,'Actual Materials final locking review must use responsive cards');
assert.doesNotMatch(uiSource,/<th>No\.<\/th><th>Material<\/th><th>Brand<\/th><th>Actual Qty<\/th><th>Price \/ Unit<\/th><th>Cost<\/th>/,'Actual Materials final review must not fall back to the old wide table');
assert.match(uiSource,/Total Actual Material Cost/,'Actual Materials review must retain the final total at the bottom');
assert.match(uiSource,/consStripSearchActions/,'print/share must operate on the selected list only');
assert.match(uiSource,/\.cons-summary\{display:grid/,'print preview must preserve structured summary layout');
assert.ok(masterCalls.includes('PRICE_CORRECT'));assert.ok(!alerts.includes('MANAGER_ONLY'));console.log('Consumables UI integration tests passed: Job Card picker/vehicle details, simplified Additional Materials inheritance, duplicate safeguards, final Actual review, actor audit, search, reports, manager price editing and supervisor tile');


assert.match(uiSource,/Total Consumables/,'Consumables must expose Total Consumables lookup');
assert.match(uiSource,/openTotalConsumables/,'Total Consumables must be wired');
assert.match(uiSource,/\['Supervisor','Manager'\]\.includes\(role\(\)\)/,'Total Consumables must be shared by Supervisor and Manager');
assert.match(uiSource,/ACTUAL QTY/,'Actual Materials must expose actual quantity entry');
assert.match(uiSource,/ADD MATERIAL/,'Actual Materials must allow real materials absent from Suggested list');
assert.match(uiSource,/Actual Materials are not finalized yet/,'Total Consumables must not cost from Suggested quantities');

assert.match(uiSource,/function consRecentMaterialLists\(\)/,'Search Material List must show recent server-backed material lists');
assert.match(uiSource,/JC \| Vehicle \| Registration/,'Recent material list must use compact single-row columns');
assert.match(uiSource,/let d=jcData\(raw\);[\s\S]*if\(!d&&q\)/,'material search must fall back to Consumables records when the local Job Card lookup is missing');
assert.match(uiSource,/consMaterialListData\(hit\.jobCard,hit\)/,'server-backed Consumables records must remain directly openable');

assert.match(uiSource,/function consMaterialListData\(jobCard,row\)/,'Consumables must synthesize display data from a stored material record even when the local Job Card is absent');
assert.match(uiSource,/\[\.\.\.c\.issues,\.\.\.c\.actuals\]/,'Recent Material Lists must be sourced from stored Consumables records, not only state.jobs');
assert.match(uiSource,/String\(x\.jobCard\|\|''\)\.toUpperCase\(\)===jc/,'material detail lookup must normalize stored Job Card numbers');
assert.match(uiSource,/Material list not found\./,'missing local Job Card must not be reported as Job Card not found');
const savedJobs=state.jobs.splice(0,state.jobs.length),orphanIssue={id:'server-restored-11969',type:C.TYPES.ISSUED,department:'Painting',jobCard:'11969',vehicle:'TOY. AURION. 2012',registration:'',locked:true,voided:false,createdAt:Date.now(),lines:[{materialId:m.id,brandId:b.id,unit:'Liter',quantity:1.25}]};state.consumables.issues.push(orphanIssue);await ctx.openConsumablesSearch();assert.match(ctx.modal,/RECENT MATERIAL LISTS/);assert.match(ctx.modal,/11969/,'server-restored Suggested\/Issued record must appear even when local Job Card cache is empty');assert.match(ctx.modal,/TOY\. AURION\. 2012/);fill({consSearchJc:'11969'});ctx.consSetSearchView('issued');ctx.consShowSearch();assert.match(element('consSearchResult').innerHTML,/SUGGESTED \/ ISSUED/);assert.match(element('consSearchResult').innerHTML,/1\.25 Liter/,'orphaned server Suggested\/Issued quantity must remain visible');state.consumables.issues.pop();state.jobs.push(...savedJobs);

// Custom Range groups only filtered finalized actuals, preserving drill-down lines.
vm.runInContext("me={id:'M1',role:'Manager'}",ctx);
const originalActuals=state.consumables.actuals;
const reportLine=(cost,quantity)=>({materialId:m.id,brandId:b.id,actualQuantity:quantity,unitPriceSnapshot:cost/quantity,lineCost:cost});
state.consumables.actuals=[
 {jobCard:'JC1',actualAt:new Date(2026,9,1,12).getTime(),locked:true,lines:[reportLine(3,1),reportLine(5,2)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,15,12).getTime(),locked:true,lines:[reportLine(4,1)]},
 {jobCard:'EXCLUDED',actualAt:new Date(2026,9,16,12).getTime(),locked:true,lines:[reportLine(100,1)]}
];
fill({crMode:'custom',crFrom:'2026-10-01',crTo:'2026-10-15',crJc:'',crMat:'',crBrand:'',crPainter:'',crSupervisor:''});ctx.consRunReports();
let report=element('crResult').innerHTML;
assert.equal((report.match(/<details class="cons-job-report">/g)||[]).length,2);
assert.match(report,/JC JC1/);assert.match(report,/OMR 8\.000/);assert.match(report,/OMR 12\.000/);
assert.match(report,/3 Actual Material Lines/);assert.doesNotMatch(report,/EXCLUDED/);
fill({crJc:'JC2'});ctx.consRunReports();report=element('crResult').innerHTML;
assert.equal((report.match(/<details class="cons-job-report">/g)||[]).length,1);
assert.match(report,/OMR 4\.000/);assert.doesNotMatch(report,/JC JC1/);
state.consumables.actuals=originalActuals;
console.log('Custom Range job totals and expandable material details respect inclusive dates and filters');

// Job summaries use numeric JC order, combine all selected actuals and preserve state.
state.consumables.actuals=[
 {jobCard:'JC10',actualAt:new Date(2026,9,3,12).getTime(),locked:true,lines:[reportLine(6,1)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,2,12).getTime(),locked:true,lines:[reportLine(3,1),reportLine(5,2)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,4,12).getTime(),locked:true,lines:[reportLine(4,1)]},
 {jobCard:'OLD',actualAt:new Date(2026,8,1,12).getTime(),locked:true,lines:[reportLine(2,1)]},
 {jobCard:'VOID',actualAt:new Date(2026,9,4,12).getTime(),locked:true,voided:true,lines:[reportLine(100,1)]},
 {jobCard:'DRAFT',actualAt:new Date(2026,9,4,12).getTime(),locked:false,lines:[reportLine(100,1)]}
];
const snapshot=JSON.stringify(state);
for(const mode of ['monthly','custom','jc']){
 fill({crMode:mode,crFrom:'2026-10-01',crTo:'2026-10-15',crJc:mode==='jc'?'JC2':''});
 ctx.consRunReports();report=element('crResult').innerHTML;
 assert.equal((report.match(/<details class="cons-job-report">/g)||[]).length,mode==='jc'?1:2);
 assert.match(report,/JC JC2 total: OMR 12\.000/);
 assert.doesNotMatch(report,/JC VOID|JC DRAFT|JC OLD/);
 if(mode!=='jc'){assert.ok(report.indexOf('JC JC2</b>')<report.indexOf('JC JC10</b>'));assert.match(report,/Total Actual Expense: OMR 18\.000/);}
 if(mode==='monthly')assert.match(report,/Workshop Month-to-Month Total/,'Monthly comparison must remain available');
 assert.equal(JSON.stringify(state),snapshot,'Reporting must not change stored records');
}
state.consumables.actuals=originalActuals;
console.log('Monthly/custom/job cost summaries: numeric JC order, combined costs, filters, comparison and unchanged records passed');



// Painter totals stay compact, keep distinct staff IDs, and preserve filtered amounts.
const savedIssues=state.consumables.issues,savedUsers=ctx.users;
state.consumables.issues=[
 {jobCard:'JC2',type:C.TYPES.ISSUED,mainPainterId:'P1'},
 {jobCard:'JC10',type:C.TYPES.ISSUED,mainPainterId:'P2'}
];
ctx.users=[...savedUsers,{id:'P2',name:'Painter',department:'Painter'}];
state.consumables.actuals=[
 {jobCard:'JC10',actualAt:new Date(2026,9,3,12).getTime(),locked:true,lines:[reportLine(6,1)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,2,12).getTime(),locked:true,lines:[reportLine(3,1),reportLine(5,2)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,4,12).getTime(),locked:true,lines:[reportLine(4,1)]}
];
const painterSnapshot=JSON.stringify(state);
fill({crMode:'painter',crFrom:'2026-10-01',crTo:'2026-10-15',crJc:'',crMat:'',crBrand:'',crPainter:'',crSupervisor:''});ctx.consRunReports();
report=element('crResult').innerHTML;
assert.equal((report.match(/cons-painter-report/g)||[]).length,2,'Distinct staff with the same name must not merge');
assert.doesNotMatch(report,/<details[^>]*\\sopen/,'Painter lists start collapsed');
assert.match(report,/Total Actual Expense: OMR 18.000/);
assert.match(report,/Painter total: OMR 12.000/);assert.match(report,/Painter total: OMR 6.000/);
assert.match(report,/<th>JC<\/th>/,'Full material details retain Job Card numbers');
fill({crPainter:'P1'});ctx.consRunReports();report=element('crResult').innerHTML;
assert.equal((report.match(/cons-painter-report/g)||[]).length,1);
assert.match(report,/Total Actual Expense: OMR 12.000/);assert.doesNotMatch(report,/>JC10<\/td>/);
assert.equal(JSON.stringify(state),painterSnapshot);
state.consumables.actuals=originalActuals;state.consumables.issues=savedIssues;ctx.users=savedUsers;fill({crPainter:''});
console.log('Painter report: compact totals, same-name staff isolation, drilldown, filters and unchanged records passed');

// One Material Summary combines brands per material and respects the selected range.
state.consumables.actuals=[
 {jobCard:'JC1',actualAt:new Date(2026,9,1,12).getTime(),locked:true,lines:[reportLine(3,1),reportLine(5,2)]},
 {jobCard:'JC2',actualAt:new Date(2026,9,15,12).getTime(),locked:true,lines:[reportLine(4,1)]},
 {jobCard:'EXCLUDED',actualAt:new Date(2026,9,16,12).getTime(),locked:true,lines:[reportLine(100,1)]}
];
fill({crMode:'itemtotals',crJc:'',crFrom:'2026-10-01',crTo:'2026-10-15'});ctx.consRunReports();
report=element('crResult').innerHTML;
assert.match(report,/<h3>Material Summary<\/h3>/);
assert.match(report,/OMR 12\.000/);assert.match(report,/>4<\/td><td>Liter/);
assert.doesNotMatch(report,/Material Consumption Summary|Material \/ Brand Consumption|Price \/ Unit|EXCLUDED/);
assert.equal((report.match(/<table>/g)||[]).length,1);
fill({crJc:'JC2'});ctx.consRunReports();report=element('crResult').innerHTML;
assert.match(report,/OMR 4\.000/);assert.match(report,/>1<\/td><td>Liter/);
fill({crJc:'NO-MATCH'});ctx.consRunReports();assert.match(element('crResult').innerHTML,/No finalized consumption/);
state.consumables.actuals=originalActuals;
ctx.consOpenReports();assert.match(ctx.modal,/<option value="itemtotals">Material Summary<\/option>/);
assert.doesNotMatch(ctx.modal,/<option value="material(?:brand)?">|Period Item Totals/);
console.log('Single Material Summary: combined material totals, inclusive dates, JC filters and empty state passed');

// Issue costing must remain a preview and update on quantity/removal.
ctx.openConsumablesEntry('additional');ctx.consSelectJC('JC1');fill({consMaterial:m.id,consBrand:b.id,consQty:'2'});const recordsBefore=JSON.stringify(state.consumables);ctx.consAddLine();assert.match(element('consDraftRows').innerHTML,/Estimated issue total: OMR 8\.500/);assert.equal(JSON.stringify(state.consumables),recordsBefore);
ctx.consRemoveLine(0);assert.match(element('consDraftRows').innerHTML,/No materials added/);
const oldPrices=state.consumables.prices;state.consumables.prices=[];fill({consMaterial:m.id,consBrand:b.id,consQty:'2'});ctx.consAddLine();assert.match(element('consDraftRows').innerHTML,/Price pending/);assert.match(element('consDraftRows').innerHTML,/Total cost is pending/);assert.doesNotMatch(element('consDraftRows').innerHTML,/Estimated issue total/);state.consumables.prices=oldPrices;ctx.consRenderRows();assert.match(element('consDraftRows').innerHTML,/Estimated issue total: OMR 8\.500/);console.log('PASS issue/additional cost preview uses authoritative prices, recalculates without saving and flags missing prices');

// A locked final Actual must not silently accept late issue quantities.
ctx.openConsumablesEntry('additional');ctx.consSelectJC('JC1');
fill({consMaterial:m.id,consBrand:b.id,consQty:'0.25'});ctx.consAddLine();
assert.equal(element('consFinishBtn').disabled,true,'Additional FINISH stays blocked until Manager reopens final Actual');
assert.match(element('consJcNote').innerHTML,/FIND & REOPEN FINAL ACTUAL/,'Manager should see a direct navigation to the locked Actual record');
const originalFinal=state.consumables.actuals[0],originalFinalId=originalFinal.id,originalActualAt=originalFinal.actualAt,originalFinalQty=originalFinal.lines[0].actualQuantity;
C.managerReopenActual(state,originalFinalId,{id:'M1',role:'Manager'},'Late verified hardener consumption');
ctx.openConsumablesEntry('additional');ctx.consSelectJC('JC1');
fill({consMaterial:m.id,consBrand:b.id,consQty:'0.25'});ctx.consAddLine();
assert.equal(element('consFinishBtn').disabled,false,'Manager-reopened final Actual permits a controlled Additional issue');
await ctx.consFinishIssue();
const lateIssue=state.consumables.issues.at(-1);assert.equal(lateIssue.type,C.TYPES.ADDITIONAL);assert.equal(lateIssue.lines[0].quantity,0.25);
await ctx.openConsumablesActual();fill({consActualJc:'JC1'});ctx.consLoadActual();
assert.match(element('consActualRows').innerHTML,new RegExp('value="'+originalFinalQty+'"'),'Reopened Actual must preload prior actual quantity, not new issued allowance');
assert.equal(element('consFinishActualBtn').disabled,false,'Manager can re-finalize a reopened Actual');
element('consActualRows').innerHTML=element('consActualRows').innerHTML.replace('value="'+originalFinalQty+'"','value="2.5"');
ctx.consFinishActual();await ctx.consConfirmFinishActual();
assert.equal(state.consumables.actuals.length,1,'Reopened Actual must update in place, never double count');
assert.equal(state.consumables.actuals[0].id,originalFinalId);
assert.equal(state.consumables.actuals[0].actualAt,originalActualAt,'Original financial period must remain unchanged');
assert.equal(state.consumables.actuals[0].lines[0].actualQuantity,2.5);
assert.equal(state.consumables.actuals[0].lines[0].issuedQuantity,2.75);
assert.equal(state.consumables.actuals[0].correctedBy,'M1');
assert.ok(state.consumables.audit.some(x=>x.type==='ACTUAL_REFINALIZED'&&x.by==='M1'));
console.log('PASS finalized late additional correction with Manager reopen, quantity prefill, original period and one audited Actual');

// Manager Edit History: JC-first mobile search, tabs and controlled actions.
vm.runInContext("me={id:'M1',role:'Manager'}",ctx);
ctx.consOpenHistory();
assert.match(ctx.modal,/consHistorySearch/,'History must expose immediate Job Card search above the list');
assert.match(ctx.modal,/ACTUAL MATERIALS/,'Actual tab is directly accessible');
assert.match(ctx.modal,/ISSUED \/ EXTRA/);
assert.match(ctx.modal,/AUDIT HISTORY/);
assert.match(element('consHistoryResults').innerHTML,/JC JC1/,'Final Actual record is visible without scrolling the audit log');
assert.match(element('consHistoryResults').innerHTML,/REOPEN ACTUAL/,'Finalized record must have an obvious reopen action');
fill({consHistorySearch:'NOT-A-JOB'});ctx.consHistorySearch();
assert.match(element('consHistoryResults').innerHTML,/No matching records/);
fill({consHistorySearch:'REG1'});ctx.consHistorySearch();
assert.match(element('consHistoryResults').innerHTML,/JC JC1/,'Registration search finds a finalized Actual');
ctx.consHistorySetTab('issued');assert.match(element('consHistoryResults').innerHTML,/CORRECT ISSUE/);
ctx.consHistorySetTab('audit');assert.match(element('consHistoryResults').innerHTML,/VIEW ORIGINAL AND CORRECTED VALUES/);
ctx.consHistoryOpenForJob('JC1');
assert.match(ctx.modal,/value="JC1"/,'Manager jump from Additional must prefill JC');
assert.match(element('consHistoryResults').innerHTML,/JC JC1/);
assert.doesNotMatch(element('consHistoryResults').innerHTML,/JC JC2/);
const historyCountBefore=state.consumables.audit.length;
vm.runInContext("me={id:'S1',role:'Supervisor'}",ctx);
const noAccess=ctx.modal;ctx.consHistoryOpenForJob('JC1');
assert.equal(ctx.modal,noAccess,'Supervisor cannot access manager history through deep link');
assert.equal(state.consumables.audit.length,historyCountBefore,'Navigating history must not mutate data');
console.log('PASS consumables history JC-first mobile navigation, separate tabs, targeted reopen action, registration lookup and Manager-only access');

// Regression: reopened Actual is pending FINAL CONFIRMATION, not a missing/locked record.
vm.runInContext("me={id:'M1',role:'Manager'}",ctx);
const pendingSnapshot=structuredClone(state.consumables),assignSnapshot=structuredClone(state.assign);
state.assign[0].completed=true;
assert.equal(ctx.consFinalMaterialPendingCount(),0,'Locked JC must not appear on Final Material Pending');
const finalized=state.consumables.actuals[0];
C.managerReopenActual(state,finalized.id,{id:'M1',role:'Manager'},'Owner-requested forgotten hardener');
assert.equal(ctx.consFinalMaterialPendingCount(),1,'Reopened JC requires final actual confirmation');
ctx.openFinalMaterialPending();
assert.match(ctx.modal,/REOPENED ACTUAL — Manager to finalize/,'Pending list must explain reopened status');
assert.doesNotMatch(ctx.modal,/ACTUAL NOT ENTERED/,'Reopened record must not be described as never entered');
await ctx.openConsumablesActual();fill({consActualJc:'JC1'});ctx.consLoadActual();
assert.match(element('consActualNote').textContent,/Manager correction/,'Reopened Manager entry remains editable');
assert.doesNotMatch(element('consActualRows').innerHTML,/already finished and locked/);
vm.runInContext("me={id:'S1',role:'Supervisor'}",ctx);
ctx.consLoadActual();
assert.match(element('consActualRows').innerHTML,/Manager must review and re-finalize/,'Supervisor cannot finalize Manager-reopened actuals');
state.consumables=pendingSnapshot;state.assign=assignSnapshot;
console.log('PASS reopened actual pending route shows manager finalization, not a duplicate or wrong locked status');

if(!state.consumables.materials.some(x=>x.id===hm.id))state.consumables.materials.push(hm);
if(!state.consumables.brands.some(x=>x.id===hb.id))state.consumables.brands.push(hb);
state.consumables.prices.push({id:'mechanical-picker-price',materialId:hm.id,brandId:hb.id,pricePerUnit:1});
ctx.zukaitStockPickerEnabled=()=>true;
ctx.zukaitStockPickerPairs=async department=>new Set([JSON.stringify(
  department==='Painting'?[m.id,b.id]:[hm.id,hb.id]
)]);
fill({consMaterialSearch:''});
await ctx.consSearchMaterialBrand(true);
assert.match(element('consMaterialResults').innerHTML,/Primer/);
assert.doesNotMatch(element('consMaterialResults').innerHTML,/Legacy Reducer/);
vm.runInContext(fs.readFileSync('app/src/main/assets/mechanical_consumables_ui.js','utf8'),ctx);
await ctx.openMechanicalConsumablesSection('search');
assert.match(element('mcConsRows').innerHTML,/Legacy Reducer/);
assert.doesNotMatch(element('mcConsRows').innerHTML,/Primer/);
console.log('Job Card department pickers exclude the other department');


 // Manager Brand & Price: exact pair selection and new brand preservation.
 vm.runInContext("me={id:'M1',role:'Manager'}",ctx);
 const masterSnapshot=structuredClone(state.consumables);
 try{
   ctx.consOpenMaster('Painting','price');
   assert.match(ctx.modal,/cmPairSearch/);
   assert.match(ctx.modal,/PRINT \/ PDF PRICE LIST/);
   fill({cmPairSearch:'Primer Brand'});
   ctx.consMasterPairSearch();
   assert.match(element('cmPairResults').innerHTML,/Primer/);
   ctx.consMasterSelectPair(m.id,b.id);
   assert.equal(element('cmMaterial').value,m.name);
   assert.equal(element('cmBrand').value,b.name);
   assert.equal(Number(element('cmPrice').value),C.priceAt(state,m.id,b.id,Date.now()).pricePerUnit);
   const oldPrices=JSON.stringify(state.consumables.prices.filter(p=>p.brandId===b.id));
   const oldActual=JSON.stringify(state.consumables.actuals);
   fill({cmBrand:'New Test Brand'});ctx.consMasterPairChanged();
   assert.equal(element('cmPrice').value,'','New brand must not silently inherit old brand price');
   fill({cmPrice:'5.625',cmDate:'2020-01-02'});await ctx.zukaitCloud.pull();await ctx.consSaveMaster();
   const newBrand=state.consumables.brands.find(x=>x.name==='New Test Brand');
   assert.ok(newBrand);assert.notEqual(newBrand.id,b.id);
   assert.equal(C.priceAt(state,m.id,newBrand.id,Date.now()).pricePerUnit,5.625);
   assert.equal(JSON.stringify(state.consumables.prices.filter(p=>p.brandId===b.id)),oldPrices);
   assert.equal(JSON.stringify(state.consumables.actuals),oldActual);
   assert.match(element('cmList').innerHTML,/New Test Brand/);
   assert.match(element('cmList').innerHTML,/5.625/);
   const n=state.consumables.prices.length;
   await ctx.zukaitCloud.pull();await ctx.consSaveMaster();
   assert.equal(state.consumables.prices.length,n,'Duplicate Oman day must not add a second period');
 }finally{state.consumables=masterSnapshot}
 console.log('PASS Brand & Price exact search, current price prefill, new brand isolation, list and duplicate-date protection');
