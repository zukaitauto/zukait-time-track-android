import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function jobNumberReuseAcceptance({control,race}){
 const epoch=async()=>Number((await control.query('select epoch from private.workshop_job_identity_control')).rows[0].epoch);
 const state=async()=>(await control.query("select revision,data from workshop_state where id='main'")).rows[0];
 const request=number=>({operation:'CREATE_DIRECT_JOB',request_id:randomUUID(),job_card:number,job_type:'CASH',received_confirmed:true,reason:'Isolated identity acceptance',details:{make:'Toyota',model:'QA original',registration:'QA-ID',year:'2015',customer:'Synthetic customer',contact:'',remarks:'Preserve work and history'},cash_amount:'20'});
 const legacy=(await control.query('select zukait_reception_command($1,$2) r',['QA-MGR',request('989930001')])).rows[0].r;
 assert.equal(legacy.job_card,'989930001');
 await control.query('update private.workshop_job_identity_control set enabled=true where singleton');
 const invoke=async(client,command,e=undefined)=>{
  if(e===undefined)e=await epoch();
  return (await client.query('select zukait_job_identity_rpc($1,$2,$3,true) result',['zukait_reception_command',{p_actor_id:'QA-MGR',p_command:command},e])).rows[0].result;
 };
 const original=request('989910001');
 const created=await invoke(control,original),stable=created.job_card;
 assert.match(stable,/^J[A-F0-9]{32}$/);
 assert.notEqual(stable,original.job_card);
 assert.equal(created.number_rows.find(r=>r.stable_job===stable).current_number,original.job_card);
 assert.equal((await invoke(control,original)).duplicate,true,'Exact lost-response retry');
 await assert.rejects(invoke(control,{...original,reason:'Different fingerprint'}),/reception_request_conflict/);
 const before=await state(),data=structuredClone(before.data),job=data.jobs.find(j=>j.no===stable);
 job.editRevision=Number(job.editRevision||0)+1;
 const oldEpoch=await epoch();
 const correction=(await control.query('select zukait_job_identity_rpc($1,$2,$3,true) result',['zukait_manager_numbered_job_edit',{
  p_expected_revision:before.revision,p_data:data,p_actor_id:'QA-MGR',p_job_card:stable,p_reason:'Correct wrong number',p_live:[],p_new_number:'989910002',p_expected_number:'989910001',p_confirmed:true
 },oldEpoch])).rows[0].result;
 assert.equal(correction.ok,true);
 assert.ok(await epoch()>oldEpoch);
 const corrected=await state();
 for(const key of ['assign','sessions','expenses','consumables','sublets','paintPurchasing'])assert.deepEqual(corrected.data[key],before.data[key],key+' preserved');
 const audit=(await control.query('select * from workshop_job_number_audit where stable_job=$1',[stable])).rows;
 assert.equal(audit.length,1);
 assert.equal(audit[0].from_number,'989910001');assert.equal(audit[0].to_number,'989910002');
 assert.equal((await control.query("select zukait_job_number_available('989910001') r")).rows[0].r.available,true);
 await assert.rejects(invoke(control,request('989910001'),oldEpoch),/job_identity_stale/,'Old cached request must fail before allocation');
 const independent=await invoke(control,request('989910001'));
 assert.notEqual(independent.job_card,stable);
 const after=await state();assert.ok(after.data.jobs.some(j=>j.no===stable));assert.ok(after.data.jobs.some(j=>j.no===independent.job_card));
 assert.deepEqual(after.data.jobs.find(j=>j.no===stable),corrected.data.jobs.find(j=>j.no===stable),'Original job stays byte-for-byte unchanged by reuse');
 assert.deepEqual((await control.query('select * from workshop_job_number_audit where stable_job=$1',[stable])).rows,audit,'Audit unchanged by reuse');
 assert.equal((await control.query("select stable_job from workshop_job_number_aliases where number='989910001'")).rows[0].stable_job,stable,'Historical alias owner is preserved');
 const directory=(await control.query("select * from workshop_job_number_directory where number in ('989910001','989910002')")).rows;
 assert.equal(directory.find(r=>r.number==='989910001').stable_job,independent.job_card);
 assert.equal(directory.find(r=>r.number==='989910002').stable_job,stable);
 await assert.rejects(invoke(control,request('989910001')),/job_number_duplicate/);
 await assert.rejects(invoke(control,request('0989910001')),/job_number_duplicate/,'Normalized duplicate prevention');
 const e=await epoch(),one=request('989910003'),two=request('989910003');
 await race('independent UUID creates cannot claim the same current number',c=>invoke(c,one,e),c=>invoke(c,two,e),'job_number_duplicate');
 const retry=request('989910004');
 const r=await race('same identity creation UUID replays one committed result',c=>invoke(c,retry),c=>invoke(c,retry));
 assert.equal(r.first.job_card,r.second.job_card);assert.equal(r.second.duplicate,true);
 // Production's exact collision shape: a numeric stable identity survives its
 // correction, then the SAME numeric display value belongs to a new opaque ID.
 const legacyBefore=await state(),legacyData=structuredClone(legacyBefore.data);
 legacyData.jobs.find(j=>j.no===legacy.job_card).editRevision=1;
 const legacyEpoch=await epoch();
 const editLegacy=client=>client.query('select zukait_job_identity_rpc($1,$2,$3,true) result',['zukait_manager_numbered_job_edit',{
  p_expected_revision:legacyBefore.revision,p_data:legacyData,p_actor_id:'QA-MGR',p_job_card:legacy.job_card,p_reason:'Numeric stable identity correction',p_live:[],p_new_number:'989930002',p_expected_number:'989930001',p_confirmed:true
 },legacyEpoch]).then(r=>r.rows[0].result);
 await race('correction invalidates a waiting creation before reuse',editLegacy,c=>invoke(c,request('989930001'),legacyEpoch),'job_identity_stale');
 const legacyCorrected=(await state()).data.jobs.find(j=>j.no===legacy.job_card);
 const reused=await invoke(control,request('989930001'));
 assert.notEqual(reused.job_card,legacy.job_card);
 assert.deepEqual((await state()).data.jobs.find(j=>j.no===legacy.job_card),legacyCorrected);
 assert.equal((await control.query("select current_number from workshop_job_numbers where stable_job='989930001'")).rows[0].current_number,'989930002');
 assert.equal((await control.query("select stable_job from workshop_job_number_directory where number='989930001'")).rows[0].stable_job,reused.job_card);
 await assert.rejects(control.query("set role anon;select zukait_job_identity_rpc('zukait_job_number_available','{}',1,false)"),/permission denied/);await control.query('reset role');
 console.log('PASS reusable numbers: opaque independent identities, correction/release, unchanged original job and audit, current duplicates, leading zero normalization, stale/offline epoch rejection, concurrent claim and lost-response replay.');
}
