import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const user={id:'QA-RC',name:'QA Receptionist',role:'Receptionist',department:'Reception'};
const files=new Map(['vehicle_index.js','vehicle_index_autocomplete.js','vehicle_index_bootstrap.js','vehicle_index_loader.js','vehicle_index_qa_sync.js','session_privacy.js','mechanical_release_flags.js','vehicle_identifier_uppercase.js','receptionist.html','vendor/pdf/html2canvas-1.4.1.min.js','vendor/pdf/jspdf-4.2.1.min.js','report_pdf_export.js','receptionist_session.js','v2/features/insurance/reception.js','vin_scan.js','reception_estimate.js','v2/features/estimate/main_module.js','reception_vin.js','insurance_management.js','job_type_filter.js','reception_dashboard.js','job_card_edit.js'].map(path=>['/'+path,fs.readFileSync('app/src/main/assets/'+path,'utf8')]));
const record={rc_no:'RC-QA',revision:1,insurance_company:'QA Insurance',details:{make:'Toyota',model:'Camry',customer:'QA <script>unsafe</script>',registration:'QA123'},location:'VWC',approval_status:'APPROVED',can_edit:true};
for(const engine of ['chromium','webkit']){
 const browser=await playwright[engine].launch({headless:true});
 try{for(const width of [1440,1024,768,390]){
  const context=await browser.newContext({viewport:{width,height:900}}),calls=[],errors=[];
  // Intercept EVERY request. This fixture has no route to any real backend.
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.host==='reception-qa.invalid'&&files.has(url.pathname))return route.fulfill({status:200,contentType:url.pathname.endsWith('.html')?'text/html':'text/javascript',body:files.get(url.pathname)});
   if(!url.hostname.endsWith('.supabase.co'))return route.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST, OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const body=route.request().postDataJSON();calls.push(body);let result;
   if(url.pathname.endsWith('/staff-auth'))result={ok:true,user};
   else if(body.action==='vehicle_index_read')result={ok:true,baseVersion:5,version:5,changes:[]};
   else if(body.action==='receptionist_delivery_list')result={ok:true,rows:[{jobCard:'QA-JC',receptionNo:'RC-QA',vehicle:'Toyota Camry',registration:'QA123',stage:'DELIVERY',deliveryReady:true,expectedQcRevision:2,expectedVehicleIdentity:'QA-VEHICLE'}]};
   else if(body.action==='reception_dashboard')result={ok:true,section:body.section||'checklists',counts:{checklists:1,jobs:1,waiting:0,approved:1,ready:1,delivered:0,followup:1,vwc:1,'vwc-checklists':1,'vwc-jobs':0,no_promise_date:1},rows:[{rc_no:'RC-QA',sequence_no:1,job_card:'',job_type:'INSURANCE',vehicle:'Toyota Camry',registration:'QA123',customer:'QA <script>unsafe</script>',received_date:'2026-10-10',status:'APPROVED',approval_status:'APPROVED',location:'VWC',promise_date:''}],total:1,page:0,page_size:50};
   else if(body.action==='reception'){
    const op=body.command.operation;result=op==='CAPABILITIES'?{ok:true,allowed:true,manager:false}:op==='MASTER'?{ok:true,companies:[{id:1,name:'QA Insurance'}]}:op==='LIST'?{ok:true,rows:[record]}:op==='GET'?{ok:true,record,insurance:{approval_valid:true,can_prepare:false},job_creation:{can_create:true},external_approval:{valid:true,can_record:false},movements:[],audit:[]}:{ok:false,code:'fixture_unexpected_operation'};
   }else{result={ok:false,code:'fixture_forbidden'};}
   return route.fulfill({status:result.ok?200:403,contentType:'application/json',headers,body:JSON.stringify(result)});
  });
  await context.addInitScript(({user})=>localStorage.setItem('zukait_secure_session_v42',JSON.stringify({user,token:'qa-session'})),{user});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto('https://reception-qa.invalid/receptionist.html');await page.locator('[data-rdb=tile]').first().waitFor();
  assert.equal(await page.locator('[data-rdb=tile]').count(),16,'Thirteen existing Reception options plus two Master cards and Vehicle Delivery');
  assert.equal(await page.locator('[data-rdb=tile][data-section=vehicle-delivery]').count(),1,'Vehicle Delivery remains accessible');
  assert.deepEqual(await page.locator('[data-rdb=tile]').evaluateAll(nodes=>nodes.slice(-4).map(n=>n.dataset.section)),['followup','vehicle-master','vehicle-delivery','customer-master']);
  assert.equal(await page.locator('[data-rdb=tile][data-section=insurance]').count(),0,'Manager-only insurance tile remains restricted');
  await page.locator('[data-rdb=tile][data-section=checklists]').click();
  await page.locator('.rdb-row').waitFor();
  assert.equal(await page.locator('.rdb-grid').count(),0,'Checklist List opens without dashboard above');
  assert.equal(await page.locator('#reception-app nav button').count(),0,'Legacy header navigation stays removed');
  assert.equal(await page.locator('#reception-account-toggle').count(),1,'Single account control remains available');
  assert.deepEqual(await page.locator('script').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('src').split('?')[0])),["vehicle_index.js","vehicle_index_autocomplete.js","vehicle_index_bootstrap.js","vehicle_index_loader.js","vehicle_index_qa_sync.js","session_privacy.js","mechanical_release_flags.js","vehicle_identifier_uppercase.js","vendor/pdf/html2canvas-1.4.1.min.js","vendor/pdf/jspdf-4.2.1.min.js","report_pdf_export.js","receptionist_session.js","v2/features/insurance/reception.js","vin_scan.js","reception_estimate.js","v2/features/estimate/main_module.js","reception_vin.js","insurance_management.js","job_type_filter.js","reception_dashboard.js","job_card_edit.js"]);
  assert.equal(await page.locator('[data-rdb=tile]').count(),0,'Dedicated Reception list hides dashboard cards');
  assert.equal(await page.locator('.rdb-row script').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} list overflow`);
  await page.locator('.rdb-row [data-rdb=open]').click();await page.locator('summary',{hasText:'Preparation & Historical Workflows'}).click();await page.locator('[data-rc-action=insurance]').click();await page.locator('#rc-create-job').waitFor();
  assert.equal(await page.locator('#rc-create-job [name=cash_amount]').isVisible(),true);
  assert.equal(await page.locator('#rc-create-job [name=cash_amount]').inputValue(),'');
  assert.equal(await page.locator('#rc-approval,#rc-external-approval,#rc-link-estimate,[data-rc-action=parts],[data-rc-action=cancel-job]').count(),0);
  assert.equal(await page.locator('#rc-external-job').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} Job Card form overflow`);
  await page.evaluate(()=>window.zukaitReceptionDashboard.home());await page.locator('[data-rdb=tile][data-section=new]').click();await page.locator('#rc-form').waitFor();
  assert.equal(await page.evaluate(()=>window.ZUKAIT_VEHICLE_INDEX_READY),true);
  await page.locator('[name=make]').fill('Nis');
  await page.getByRole('button',{name:'Nissan',exact:true}).click();
  await page.locator('[name=model]').fill('Pat');
  await page.getByRole('button',{name:'Patrol',exact:true}).click();
  assert.equal(await page.locator('[name=model]').inputValue(),'Patrol');
  await page.locator('[name=make]').fill('');
  await page.locator('[name=make]').focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.name),'model');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} editor overflow`);
  await page.evaluate(()=>window.zukaitReceptionDashboard.home());await page.locator('[data-rdb=tile][data-section=create-job]').click();await page.locator('#rc-direct-job').waitFor();
  await page.locator('[name=job_type]').selectOption('CREDIT');assert.equal(await page.locator('#rc-credit-account').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} direct credit intake overflow`);
  await page.locator('[name=job_type]').selectOption('CASH');assert.equal(await page.locator('#rc-credit-account').isVisible(),false);
  await page.evaluate(()=>window.zukaitReceptionDashboard.home());
  await page.locator('#reception-account-toggle').click();
  await page.getByRole('button',{name:'About',exact:true}).click();
  assert.equal(await page.locator('#reception-about-info').isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Change Password',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Sign Out',exact:true}).isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#reception-account').getAttribute('open'),null);
  await page.getByRole('button',{name:'Open Vehicle Delivery',exact:true}).click();await page.getByRole('button',{name:'Review vehicle delivery',exact:true}).waitFor();
  assert.equal(await page.locator('#reception-delivery-back').count(),1);
  assert.equal(await page.locator('body.receptionist-workspace').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} delivery overflow`);
  if(width>=1024) {
   const bounds=await page.locator('main').boundingBox();
   assert.ok(bounds.width>=width-2,`${engine} ${width} Receptionist PC workspace not full-width`);
  }
  await page.locator('#reception-delivery-back').click();
  await page.locator('[data-rdb=tile]').first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${engine} ${width} Back return overflow`);
  assert.ok(!calls.some(c=>['load','save','qc_delivery'].includes(c.action)));
  assert.deepEqual(errors,[]);await context.close();console.log(`${engine} ${width}: Receptionist session, restricted checklist/Job Card/editor/delivery, keyboard and overflow checks passed (mock transport; not physical)`);
 }}finally{await browser.close();}
}
