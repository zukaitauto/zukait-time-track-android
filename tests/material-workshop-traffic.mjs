import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {paintingActualApi} from '../supabase/functions/workshop-api/extensions/painting_actual_api.js';
import {materialWorkshopFields,readMaterialWorkshop} from '../supabase/functions/workshop-api/extensions/material_workshop_read.js';
import {planMaterialNil} from '../supabase/functions/workshop-api/extensions/material_nil_policy.js';

const user={id:'SUP001',role:'Supervisor'};
const state={jobs:[{no:'100',vehicle:'QA fixture'}],consumables:{issues:[],actuals:[]},
  history:'unrelated workshop history',paintPurchasing:{orders:[],audit:[]},
  pendingMaterialNil:[],pendingMaterialNilAudit:[]};
let revision=10,calls=[];
const admin={
  from(table){
    assert.equal(table,'workshop_state');
    return {select(columns){
      const fields=columns.split(',');
      assert.equal(fields.shift(),'revision');
      calls.push({fields});
      return {eq(key,id){
        assert.deepEqual([key,id],['id','main']);
        return {single:async()=>({data:{revision,...Object.fromEntries(fields.map(column=>{
          const [alias,path]=column.split(':');
          assert.equal(path,'data->'+alias);
          return [alias,structuredClone(state[alias]??null)];
        }))}})};
      }};
    }};
  },
  async rpc(name,args){
    calls.push({name,args});
    return {data:{ok:true,revision:revision+1,receipt:args.p_row}};
  }
};
const command={clientRequestId:'qa-traffic-request-01',jobCard:'100',nil:true,lines:[],actualAt:123};
let response=await paintingActualApi(admin,user,command,'session',async()=> 'fingerprint');
assert.equal(response.status,200);
assert.equal(calls.length,2);
assert.deepEqual(calls[0].fields,['jobs:data->jobs','consumables:data->consumables']);
assert.equal(calls[1].name,'zukait_stock_painting_actual_atomic');
assert.equal(calls[1].args.p_expected_revision,10);
assert.equal(calls[1].args.p_nil,true);

state.consumables.actuals.push(response.body.receipt);
revision++;
calls=[];
response=await paintingActualApi(admin,user,command,'session',async()=> 'fingerprint');
assert.equal(response.body.replayed,true);
assert.equal(calls.length,1);
state.consumables.actuals=[];

const source=readFileSync('supabase/functions/workshop-api/index.ts','utf8');
const block=name=>{
  const start=source.indexOf("    if(action==='"+name+"')");
  assert.ok(start>=0);
  const end=source.indexOf('\n    }',start);
  const typed='async function fixture(){\n'+source.slice(start,end+6)+'\n}';
  const stripped=stripTypeScriptTypes(typed);
  return stripped.slice(stripped.indexOf('{')+1,stripped.lastIndexOf('}'));
};
const execute=new (Object.getPrototypeOf(async function(){}).constructor)(
  'action','body','admin','user','reply','Deno','planMaterialNil','readMaterialWorkshop','materialWorkshopFields',
  'sha256Hex','paintOrderRules',block('material_nil_command')+block('paint_po_command'));
const run=(action,command)=>execute(action,{command},admin,user,(body,status=200)=>({body,status}),
  {env:{get:()=> 'true'}},planMaterialNil,readMaterialWorkshop,materialWorkshopFields,
  async()=> 'fingerprint',{primaryOrder:()=>null,validateNewOrders:()=>null,costForJob:()=>({netPaintCost:0})});

calls=[];
response=await run('material_nil_command',{operation:'MARK',jobCard:'100',kind:'consumables',requestId:'qa-nil-traffic-test'});
assert.equal(response.body.ok,true);
assert.equal(calls.length,2);
assert.equal(calls[1].name,'zukait_commit_workshop_state_sections');
assert.deepEqual(Object.keys(calls[1].args.p_sections).sort(),['pendingMaterialNil','pendingMaterialNilAudit']);
assert.equal(calls[1].args.p_expected_revision,11);

calls=[];
response=await run('paint_po_command',{operation:'CREATE',jobCard:'100',orderType:'MAIN',requestId:'qa-paint-traffic-test',vendor:'QA',colorCode:'TEST',lines:[{paintType:'2K Paint',quantity:1}]});
assert.equal(response.body.ok,true);
assert.equal(calls.length,2);
assert.ok(calls[0].fields.includes('jobIdentityAudit:data->jobIdentityAudit'));
assert.ok(!calls[0].fields.includes('paintCosting:data->paintCosting'));
assert.deepEqual(Object.keys(calls[1].args.p_sections).sort(),['jobIdentityAudit','jobs','paintPurchasing']);
assert.equal(calls[1].args.p_sections.jobs[0].colorCode,'TEST');
console.log('PASS scoped Painting Actual, material NIL and paint order reads preserve revision and reuse existing atomic commits');
