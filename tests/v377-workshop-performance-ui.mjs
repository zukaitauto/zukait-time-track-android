// V377 Workshop Performance static wiring regression checks.
// Run: node tests/v377-workshop-performance-ui.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../app/src/main/assets/offline_test.html',import.meta.url),'utf8');
const start=html.indexOf("const cards=[['Over Allocated'");
assert.ok(start>=0,'Workshop Performance theme script exists');
const section=html.slice(start,html.indexOf('})();',start)+5);
assert.match(section,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,'two-column desktop grid');
for(const [key,order] of [['overallocated',1],['progress',2],['parts',5],['consumables',6],['cash',7],['insurance',8]]){
 const marker='data-perf-key=\\\"'+key+'\\\"]{';
 const pos=section.indexOf(marker);
 assert.ok(pos>=0,key+' card style exists');
 const rule=section.slice(pos,section.indexOf('}',pos));
 assert.ok(rule.includes('order:'+order+';'),key+' card order');
}
// QC and Ready are the original, server-backed queue buttons transplanted
// into the Manager grid, so their queue authority is not copied or reimplemented.
assert.match(section,/\['QC','qc','✅'\]/);
assert.match(section,/\['Ready to Deliver','ready','🚘'\]/);
assert.match(section,/data-qc-queue/);
assert.match(section,/data-qc-ready/);
assert.match(section,/window\.zukaitQCRefreshManagerCards/);

const qcUi=readFileSync(new URL('../app/src/main/assets/qc_delivery.js',import.meta.url),'utf8');
assert.match(qcUi,/managerPerfGrid=me\.role==='Manager'\?root\.querySelector\('\.v123-manager-performance \.v123-grid'\)/,'Manager queues use Workshop Performance destination');
assert.match(qcUi,/queue\.onclick=window\.zukaitOpenQCQueue/,'QC queue click authority unchanged');
assert.match(qcUi,/ready\.onclick=window\.zukaitOpenReadyToDeliver/,'Ready queue click authority unchanged');
assert.match(qcUi,/card\.dataset\.perfKey=key/,'Original live cards receive Performance layout keys');
assert.match(qcUi,/managerPerfGrid\.appendChild\(card\)/,'Original cards move into performance grid, not a duplicate');
assert.match(qcUi,/window\.zukaitQCRefreshManagerCards=apply/,'Live QC cards recover after Performance redraw');
assert.match(qcUi,/me\.role==='Manager'\?\[estimate,consumables,parts,deliveredCard\]/,'Manager Control Center no longer relocates QC or Ready');
assert.match(section,/order:3!important/,'QC is in row two on all screens');
assert.match(section,/order:4!important/,'Ready is in row two on all screens');
assert.match(html,/<script\s+type="module"\s+src="qc_delivery\.js\?v=437-filter-1"\s*>/,'Browser loads the V437 QC dashboard module instead of a cached old file');

assert.match(section,/button\.remove\(\);continue/,'duplicate repeat and efficiency overview tiles removed, features retained elsewhere');
assert.match(section,/window\.v377OpenOverAllocated\(\)/,'over-allocated tile opens overdue list');
assert.match(section,/window\.v123ManagerPerformanceOpen\('eff'\)/,'efficiency tile opens monthly-filtered job detail');
assert.match(section,/event\.stopImmediatePropagation\(\)/,'legacy handler blocked');
assert.match(html,/Completed normal assignments only/,'employee ranking excludes repeat assignments');
const legacy=readFileSync(new URL('../app/src/main/assets/v74_updates.js',import.meta.url),'utf8');
assert.match(legacy,/if\(typeof window\.v377OpenOverAllocated==='function'\)return window\.v377OpenOverAllocated\(\)/,
 'legacy Manager tile must delegate to detailed V377 popup');
assert.match(legacy,/No over-allocated active or paused jobs/,
 'legacy fallback must be safe and describe the active/paused scope');
const report=readFileSync(new URL('../app/src/main/assets/workshop_performance.js',import.meta.url),'utf8');
for(const required of ['v377-overalloc-vehicle','v377-overalloc-kind','v377-overalloc-name','v377-overalloc-exceeded','data-v377-job']){
 assert.ok(report.includes(required),'report must include '+required);
}


// Cross-panel authority: legacy monthly rings must never include unfinished work
// or ID001, and should reuse the V377 completed-only assignment ranking.
assert.match(legacy,/function v75EffRows\(key\)\{const month=v75MonthBounds\(key\)\.key,ranked=window\.zukaitWorkshopPerformance\?\.completedRanking\?\.\(month\)/);
assert.match(report,/completedRanking:month=>allowed\(\)\?completedRanking\(data\(\),month\):\[\]/);
assert.match(report,/window\.v75ChangeEfficiency\(monthInView\)/,'refresh old rings after manager ranking loads');
assert.match(legacy,/id="v123EfficiencyMonth"/,'legacy performance detail has month filter');
assert.match(legacy,/window\.v123ManagerPerformanceMonth/,'month change handler exists');
assert.match(legacy,/v123ManagerPerformanceStaff\(this\.dataset\.emp,this\.dataset\.month\)/,'ranking provides staff drill-down with selected month');

// Exercise the actual ranking module against mixed normal, ID001,
// repeat, unfinished, after-hours, and cancelled assignments.
const timeSource=readFileSync(new URL('../app/src/main/assets/time_management_rules.js',import.meta.url),'utf8');
const timeUrl='data:text/javascript;base64,'+Buffer.from(timeSource).toString('base64');
const standalone=report.replace("from './time_management_rules.js?v=2026102701'","from '"+timeUrl+"'");
const {completedRanking}=await import('data:text/javascript;base64,'+Buffer.from(standalone).toString('base64'));
const om=(d,h,m=0)=>Date.parse('2026-10-'+String(d).padStart(2,'0')+'T'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00+04:00');
const finished=om(12,11);
const mixed={
 users:[{id:'EMP002',name:'Akhil',role:'Employee',department:'Denter'}],
 jobs:[{no:'JC1'},{no:'JC2'},{no:'JC3'},{no:'ID001'}],
 assign:[
  {id:'A',emp:'EMP002',job:'JC1',suggested:120,completed:true,completedAt:finished},
  {id:'B',emp:'EMP002',job:'JC2',suggested:9000,completed:false},
  {id:'C',emp:'EMP002',job:'JC3',suggested:9000,completed:true,completedAt:finished,rework:true},
  {id:'H',emp:'EMP002',job:'ID001',suggested:0,completed:true,completedAt:finished}
 ],
 sessions:[
  {id:'SA',assignmentId:'A',emp:'EMP002',job:'JC1',start:om(12,9),end:om(12,10)},
  {id:'SB',assignmentId:'B',emp:'EMP002',job:'JC2',start:om(12,10),end:om(12,11)},
  {id:'SC',assignmentId:'C',emp:'EMP002',job:'JC3',start:om(12,8),end:om(12,9)},
  {id:'SH',assignmentId:'H',emp:'EMP002',job:'ID001',start:om(12,15),end:om(12,19)},
  {id:'OT',assignmentId:'A',emp:'EMP002',job:'JC1',start:om(12,19),end:om(12,20)}
 ]
};
const actual=completedRanking(mixed,'2026-10',om(31,19));
assert.equal(actual.length,1);
assert.equal(actual[0].name,'Akhil');
assert.equal(actual[0].jobs,1);
assert.equal(actual[0].suggested,120);
assert.equal(actual[0].actual,60,'ID001, repeat, unfinished and overtime must not change actual productive minutes');
assert.equal(actual[0].efficiency,200);


const employeeHelpers=html.slice(html.indexOf('// Productive reports are per-assignment;'),html.indexOf('function productionReportUI()'));
const exportCode=html.slice(html.indexOf('function exportManagerReport(type)'),html.indexOf('/* V23 Supervisor',html.indexOf('function exportManagerReport(type)')));
assert.ok(employeeHelpers.includes('sessionsForAssignment(a)'),'date filter uses exact assignment sessions');
assert.ok(employeeHelpers.includes("String(a.job).toUpperCase()==='ID001'"),'ID001 excluded from productive rows');
assert.ok(exportCode.includes('reportAssignmentActual(a)'),'employee Excel export uses per-assignment actual');
assert.ok(html.includes('rows=reportRows(from,to)'),'monthly reports use productive assignment filter');

const vm=await import('node:vm');
const seen=[];
const sampleAssign=[
 {id:'J1',job:'12043',emp:'EMP002',suggested:330,completed:true,assignedAt:1},
 {id:'J2',job:'12043',emp:'EMP002',suggested:210,completed:true,assignedAt:2},
 {id:'H1',job:'ID001',emp:'EMP002',suggested:0,completed:true,assignedAt:3},
 {id:'H2',job:'ID001',emp:'EMP002',suggested:0,completed:true,assignedAt:4}
];
const sampleSessions=[
 {id:'S1',assignmentId:'J1',emp:'EMP002',job:'12043',start:100,end:200},
 {id:'S2',assignmentId:'J2',emp:'EMP002',job:'12043',start:150,end:250},
 {id:'S3',assignmentId:'H1',emp:'EMP002',job:'ID001',start:130,end:230}
];
const ctx={
 state:{assign:sampleAssign,sessions:sampleSessions},
 window:{zukaitWorkshopPerformance:{assignmentActual:a=>({J1:400,J2:378}[a.id]??99999)}},
 sessionsForAssignment:a=>sampleSessions.filter(x=>x.assignmentId===a.id),
 document:{getElementById:id=>({empReportPerson:{value:'EMP002'},empReportStatus:{value:'Completed'}}[id]||null)},
 getRange:()=>[0,1000],now:()=>1000,
 fmt:n=>String(Math.round(n))+'m',
 job:no=>({vehicle:'Toyota Land Cruiser',reg:'516.DD'}),
 user:id=>({name:id==='EMP002'?'Akhil':'Manager'}),
 empStatus:()=> 'Finished',
 downloadExcelFile:(filename,headers,rows)=>seen.push({filename,headers,rows}),
 alert:()=>{throw Error('unexpected alert')}
};
vm.runInNewContext(employeeHelpers+'\n'+exportCode+'\nexportManagerReport("employee");',ctx);
assert.equal(seen.length,1,'employee export issued once');
assert.equal(seen[0].rows.length,2,'two assignments, without duplicated ID001');
assert.deepEqual(Array.from(seen[0].rows,x=>x[5]),['400m','378m'],'individual JC12043 durations must differ');
assert.deepEqual(Array.from(seen[0].rows,x=>x[1]),['12043','12043'],'both legitimate assignments retained');



// Permanent consumables card regression: the base Manager render replaces the
// entire performance grid on every refresh, so the cards must be in the base
// HTML and not solely appended later by the V145 enhancement.
const performanceSection=legacy.slice(
 legacy.indexOf('/* V123 MANAGER WORKSHOP PERFORMANCE'),
 legacy.indexOf('/* V',legacy.indexOf('/* V123 MANAGER WORKSHOP PERFORMANCE')+6)
);
assert.match(performanceSection,/class="v123-perf v145-consumables"/);
assert.doesNotMatch(performanceSection,/class="v123-perf v377-materials-consumption"/,'materials included within Consumables Cost');
assert.match(performanceSection,/window\.v145ApplyConsumablesPerformance\?\.\(\)/);
assert.match(performanceSection,/v145OpenConsumablesPerformance\(\)/);
assert.doesNotMatch(performanceSection,/const materialsCard=/,'do not duplicate materials in dashboard');
const view={innerHTML:''};
const managerRoot={querySelector:selector=>selector==='.v123-manager-performance'?view:null};
let enhanced=0;
const screen={
 state:{assign:[],jobs:[],sublets:[],consumables:{actuals:[]},paintPurchasing:{orders:[]}},
 me:{role:'Manager'},
 window:{render:()=>{},v377ConsumablesCostForPeriod:()=>({total:6.123,other:2.345,jobs:1,rows:[]}),v145ApplyConsumablesPerformance:()=>{enhanced++;}},
 document:{getElementById:id=>id==='managerView'?managerRoot:null,createElement:()=>({textContent:''}),head:{appendChild(){}}},
 localStorage:{getItem:()=> '[]'},
 navigator:{onLine:false},
 setTimeout:()=>{},
 Intl,
 console
};
vm.runInNewContext(performanceSection,screen);
for(let redraw=1;redraw<=3;redraw++){
 screen.window.v123ApplyManagerPerformance();
 assert.match(view.innerHTML,/Consumables Cost<\/span><b>OMR 6\.123/,'paint plus materials cost survives repaint');
 assert.doesNotMatch(view.innerHTML,/Total Materials Consumption/,'materials amount belongs in the drilldown, not a second dashboard tile');
 assert.equal((view.innerHTML.match(/class="v123-perf v145-consumables"/g)||[]).length,1,'one consumables tile');
 assert.equal((view.innerHTML.match(/class="v123-perf v377-materials-consumption"/g)||[]).length,0,'no duplicate materials tile');
 assert.equal(enhanced,redraw,'V145 detailed report remains linked after base repaint');
}

console.log('V377 Workshop Performance layout, consumables repaint and unified efficiency ranking: PASS');
