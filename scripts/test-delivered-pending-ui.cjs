'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||path.resolve(__dirname,'..','app','src','main','assets');
const projection=fs.readFileSync(path.join(root,'pending_materials_status.js'),'utf8');
const full=fs.readFileSync(path.join(root,'consumables_ui.js'),'utf8');
const api=require(path.join(root,'pending_materials_status.js'));
assert.ok(full.startsWith(projection),'Standalone and embedded material projections must match');
const job=(no,vehicle,reg,deliveredAt,extra={})=>({no,vehicle,reg,delivered:true,status:'Delivered',deliveredAt,...extra});
const jobs=[
 job('91039','Toyota Land Cruiser Prado','TEST-01','2026-12-15T10:00:00Z'),
 job('91024','Lexus LX570','TEST-02','2026-12-17T08:00:00Z'),
 job('91023','Toyota Avalon','TEST-03','2026-12-16T09:00:00Z'),
 job('91016','Lexus IS 200','TEST-04','2026-12-14T09:00:00Z'),
 job('91099','Nissan Sunny','EX-01',null,{deliveryDate:'13/12/2026'}),
 job('91100','Toyota Camry','EX-02',null),
 job('91020','Nissan X-Trail','EX-03','2026-12-18T09:00:00Z',{delivered:false,status:'Open'}),
 job('91021','Toyota Yaris','EX-04','2026-12-18T09:00:00Z',{archived:true})
];
const s={jobs,consumables:{actuals:['91039','91016'].map(jobCard=>({jobCard,locked:true,department:'Painting'})),issues:[{jobCard:'91099',type:'issued',locked:true,department:'Painting'}]},paintPurchasing:{orders:[{jobCard:'91024',lines:[{}],receivedAt:1},{jobCard:'91016',lines:[{}],receivedAt:1},{jobCard:'91099',lines:[{}],receivedAt:null}]},pendingMaterialNil:[{jobCard:'91100',kind:'consumables',active:true,confirmedBy:'M',confirmedAt:1}]};
const rows=api.deliveredPending(s,jobs);
assert.deepEqual(rows.map(x=>x.job.no),['91024','91023','91039','91099','91100']);
assert.equal(api.deliveryTimestamp({deliveredAt:1765970000000}),1765970000000);
assert.equal(api.deliveryTimestamp({deliveredAt:0,deliveryDate:'2026-12-17'}),Date.UTC(2026,11,17));
assert.equal(api.deliveryTimestamp({deliveryDate:'31/02/2026'}),0);
assert.equal(api.deliveryTimestamp({promiseDate:'2026-12-25'}),0);
const out={innerHTML:''};
const ctx=vm.createContext({document:{getElementById:()=>out},window:{ZukaitPendingMaterials:api},pendingMaterialsProjection:()=>api.project(s,s.jobs),pendingMaterialsConfirmedState:()=>s,pendingMaterialsView:'delivered',pendingMaterialsFilter:'ALL',pendingMaterialsQuery:'',esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))});
const start=full.indexOf('function renderPendingMaterials(){'),end=full.indexOf('window.pendingMaterialsReviewDelivered=',start);
assert.ok(start>=0&&end>start);
vm.runInContext(full.slice(start,end)+'\nrenderPendingMaterials();',ctx);
const article=no=>out.innerHTML.split('<article class="pm-del-row">').slice(1).find(x=>x.startsWith('<div class="pm-del-header"><div class="pm-del-ident"><b>'+no+' ·'))||'';
assert.ok(article('91024').includes('pm-del-consumables'));assert.ok(!article('91024').split('</article>')[0].includes('pm-del-paint'));
assert.ok(article('91039').includes('pm-del-paint'));assert.ok(!article('91039').split('</article>')[0].includes('pm-del-consumables'));
assert.ok(article('91023').split('</article>')[0].includes('pm-del-consumables')&&article('91023').split('</article>')[0].includes('pm-del-paint'));
assert.ok(!article('91016'));
assert.ok(article('91099').includes('SUGGESTED')&&article('91099').includes('ASSIGNED'));
assert.ok(!article('91099').split('</article>')[0].includes('MARK NIL'));
assert.ok(article('91100').includes('Date unavailable'));
assert.ok(article('91024').includes('Delivered: 17 Dec 2026'));
assert.ok(out.innerHTML.indexOf('91024 ·')<out.innerHTML.indexOf('91023 ·')&&out.innerHTML.indexOf('91023 ·')<out.innerHTML.indexOf('91039 ·'));
assert.ok(article('91024').includes("pendingMaterialsNil(this.dataset.jc,this.dataset.kind,'MARK')"));
ctx.pendingMaterialsQuery='Lexus';vm.runInContext('renderPendingMaterials()',ctx);assert.ok(article('91024'));assert.ok(!article('91023'));
ctx.pendingMaterialsQuery='';vm.runInContext('renderPendingMaterials()',ctx);
console.log('PASS: actual delivery order, status visibility, NIL, both pending, search, actions, unknown date, standalone/embedded parity');