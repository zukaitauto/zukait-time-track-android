import stockSuggestionCore from './invoice_price_core.js';
// ZUKAIT Consumables Stock read/write gateway.
// Feature flags default OFF; never accept staff identities/roles from request JSON.
// Uses small, paginated tables and one transactional RPC per write.
const roles = new Set(['Manager','Supervisor','Mechanical Supervisor','Accountant']);
const managerActions = new Set(['OPENING','ADJUST','MINIMUM']);
const allowedCommands = new Set(['OPENING','PURCHASE','RESERVE','CHANGE','CANCEL','FINALISE','RETURN','ADJUST','MINIMUM','MECHANICAL_ISSUE','MECHANICAL_RETURN']);
const allowedKeys = new Set(['action','operation','command','requestId','data','materialId','brandId','jobCard','cursor','page','origin','department']);
const bad = (code,status=400) => ({status,body:{ok:false,code}});
const good = data => ({status:200,body:{ok:true,...data}});
function safeId(value, limit=120) {
  const s=String(value||'').trim();
  return s.length<=limit&&/^[a-zA-Z0-9_.:-]*$/.test(s)?s:'';
}
export async function consumablesStockApi(admin,user,body,{enabled=false,writesEnabled=false,mechanicalWritesEnabled=false,masterLinkEnabled=false,invoiceEnabled=false,countedReads=false,suggestionDraftsEnabled=false,suggestionLifecycleEnabled=false,suggestionIssueEnabled=false,suggestionActualEnabled=false,computeLiveStatus,sessionHash=''}={}) {
  if(!roles.has(user?.role))return bad('stock_forbidden',403);
  if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).some(k=>!allowedKeys.has(k)))return bad('stock_invalid_request');
  const operation=String(body.operation||'LIST').trim().toUpperCase();
  // An authenticated, bounded readiness check is safe before the Stock schema
  // exists. Do not claim that a staged catalog or Master prices are stock balances.
  if(operation==='STATUS') {
    if(!enabled)return good({live:false,ready:false,writes:false,masterLink:false});
    // Verify ALL required compact tables, atomic RPCs, role gates and RLS.
    // Missing readiness RPC also fails closed; this is a single small catalog
    // query, not a scan of workshop_state, transactions or stock balances.
    const {data,error}=await admin.rpc('zukait_stock_installation_ready');
    const ready=!error&&data?.ready===true;
    return good({live:ready,ready,writes:ready&&writesEnabled,
      masterLink:ready&&masterLinkEnabled});
  }
  if(!enabled)return bad('stock_not_enabled',503);
  // Draft-only rollout boundary. Publish/issue must not be exposed before
  // atomic integration with the existing material list and costing workflow.
  if(['SUGGESTION_GET','SUGGESTION_SAVE'].includes(operation)){
    if(!['Manager','Supervisor'].includes(user.role))return bad('stock_forbidden',403);
    if(!suggestionDraftsEnabled)return bad('stock_suggestion_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    const writing=operation==='SUGGESTION_SAVE';
    if(writing&&!writesEnabled)return bad('stock_write_not_enabled',423);
    const allowed=writing?['action','operation','jobCard','requestId','data']:['action','operation','jobCard'];
    if(Object.keys(body).some(k=>!allowed.includes(k)))return bad('stock_invalid_request');
    const jobCard=typeof body.jobCard==='string'?safeId(body.jobCard,36).toUpperCase():'';
    if(!jobCard||jobCard==='ID001')return bad('stock_job_card_required');
    const data=body.data;
    let requestId=null,revision=null,lines=null;
    if(writing){
      requestId=typeof body.requestId==='string'?safeId(body.requestId,100):'';
      if(!requestId||!data||typeof data!=='object'||Array.isArray(data)||
         Object.keys(data).some(k=>!['expectedRevision','lines'].includes(k))||
         !Number.isSafeInteger(data.expectedRevision)||data.expectedRevision<0||data.expectedRevision>2147483647||
         !Array.isArray(data.lines)||data.lines.length>50||JSON.stringify(data).length>16384)
        return bad('stock_invalid_suggestion');
      revision=data.expectedRevision;
      lines=data.lines;
      const pairs=new Set();
      for(const line of lines){
        if(!line||typeof line!=='object'||Array.isArray(line)||
           Object.keys(line).some(k=>!['materialId','brandId','quantity'].includes(k))||
           typeof line.materialId!=='string'||typeof line.brandId!=='string'||
           !safeId(line.materialId,120)||!safeId(line.brandId,120)||
           line.materialId!==line.materialId.trim()||line.brandId!==line.brandId.trim()||
           typeof line.quantity!=='number'||!Number.isFinite(line.quantity)||line.quantity<=0||
           line.quantity>=100000000000000)
          return bad('stock_invalid_suggestion');
        const pair=JSON.stringify([line.materialId,line.brandId]);
        if(pairs.has(pair))return bad('stock_invalid_suggestion');
        pairs.add(pair);
      }
    }
    try{
      const {data:draft,error}=await admin.rpc('zukait_stock_primary_suggestion',{
        p_session_hash:sessionHash,p_operation:writing?'SAVE':'GET',p_job_card:jobCard,
        p_request_id:requestId,p_expected_revision:revision,p_lines:lines
      });
      if(error){
        const message=String(error.message||'');
        if(message==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
        if(message==='SUGGESTION_JOB_UNAVAILABLE')return bad('suggestion_job_unavailable',404);
        const known=['INVALID_SUGGESTION_DRAFT','INVALID_SUGGESTION_LINE','INVALID_SUGGESTION_STOCK_PAIR',
          'SUGGESTION_LEGACY_REVIEW_REQUIRED','SUGGESTION_REVISION_CONFLICT','SUGGESTION_DRAFT_PUBLISHED',
          'SUGGESTION_RESERVATION_CONFLICT','REQUEST_ID_CONFLICT','INSUFFICIENT_STOCK','OPENING_STOCK_REQUIRED'];
        return known.includes(message)?bad(message.toLowerCase(),409):bad('stock_suggestion_unavailable',503);
      }
      if(!draft||typeof draft.draftId!=='string'||draft.jobCard!==jobCard||
         !Number.isSafeInteger(draft.revision)||!Array.isArray(draft.lines))return bad('stock_suggestion_unconfirmed',503);
      return good({draft});
    }catch{return bad('stock_suggestion_unavailable',503);}
  }
  // Finalize the stock-linked actual using server-owned quantities and price
  // snapshots. Receipt lookup is independent of mutable workshop revisions.
  if(operation==='SUGGESTION_ACTUAL'){
    if(!['Manager','Supervisor'].includes(user.role))return bad('stock_forbidden',403);
    if(!suggestionDraftsEnabled||!suggestionLifecycleEnabled||!suggestionIssueEnabled||!suggestionActualEnabled)
      return bad('stock_suggestion_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    if(!writesEnabled)return bad('stock_write_not_enabled',423);
    if(Object.keys(body).some(k=>!['action','operation','jobCard','requestId','data'].includes(k)))return bad('stock_invalid_request');
    const jobCard=typeof body.jobCard==='string'?safeId(body.jobCard,36).toUpperCase():'';
    const requestId=typeof body.requestId==='string'?safeId(body.requestId,100):'';
    const input=body.data;
    if(!jobCard||jobCard==='ID001'||!requestId||!input||typeof input!=='object'||Array.isArray(input)||
       Object.keys(input).some(k=>!['actualAt','lines'].includes(k))||
       !Number.isSafeInteger(input.actualAt)||input.actualAt<=0||input.actualAt>Date.now()+300000||
       !Array.isArray(input.lines)||!input.lines.length||input.lines.length>50)
      return bad('stock_invalid_suggestion_actual');
    const pairs=new Set(),lines=[];
    for(const l of input.lines){
      if(!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).some(k=>!['materialId','brandId','quantity'].includes(k))||
        typeof l.materialId!=='string'||!safeId(l.materialId,120)||safeId(l.materialId,120)!==l.materialId||
        typeof l.brandId!=='string'||!safeId(l.brandId,120)||safeId(l.brandId,120)!==l.brandId||
        typeof l.quantity!=='number'||!Number.isFinite(l.quantity)||l.quantity<0||
        !Number.isSafeInteger(Math.round(l.quantity*10000))||Math.abs(l.quantity*10000-Math.round(l.quantity*10000))>0.000001)
        return bad('stock_invalid_suggestion_actual');
      const key=JSON.stringify([l.materialId,l.brandId]);if(pairs.has(key))return bad('stock_invalid_suggestion_actual');
      pairs.add(key);lines.push({materialId:l.materialId,brandId:l.brandId,quantity:l.quantity});
    }
    const receiptArgs={p_session_hash:sessionHash,p_request_id:requestId,p_job_card:jobCard,
      p_actual_at:input.actualAt,p_lines:lines};
    const confirmed=r=>r&&r.actual?.jobCard===jobCard&&r.actual?.clientRequestId==='suggestion-actual:'+requestId&&Number.isSafeInteger(r.serverRevision);
    async function prior(){
      const {data,error}=await admin.rpc('zukait_stock_primary_actual_receipt',receiptArgs);
      if(error)throw error;return data;
    }
    function errorResult(e){
      const msg=String(e?.message||'');
      if(msg==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
      if(msg==='SUGGESTION_JOB_UNAVAILABLE')return bad('suggestion_job_unavailable',404);
      const known=['INVALID_SUGGESTION_ACTUAL','SUGGESTION_ACTUAL_QUANTITY_MISMATCH','SUGGESTION_ACTUAL_REVIEW_REQUIRED',
        'SUGGESTION_RESERVATION_CONFLICT','SUGGESTION_WORKSHOP_REVISION_CONFLICT','SUGGESTION_WORKSHOP_COMMIT_FAILED',
        'SUGGESTION_LEGACY_REVIEW_REQUIRED','REQUEST_ID_CONFLICT','PRICE_NOT_FOUND','ACTUAL_RECORD_EXISTS','NO_ISSUED_MATERIALS',
        'MATERIAL_NOT_FOUND','BRAND_NOT_FOUND','MATERIAL_DEPARTMENT_FORBIDDEN','INVALID_ACTUAL_QUANTITY'];
      return known.includes(msg)?bad(msg.toLowerCase(),409):bad('stock_suggestion_unavailable',503);
    }
    try{
      const previous=await prior();if(previous)return confirmed(previous)?good({receipt:previous}):bad('stock_suggestion_unconfirmed',503);
      const {data:remote,error:draftError}=await admin.rpc('zukait_stock_primary_suggestion',{
        p_session_hash:sessionHash,p_operation:'GET',p_job_card:jobCard,p_request_id:null,p_expected_revision:null,p_lines:null});
      if(draftError)throw draftError;
      if(!remote||!remote.issuedAt||!/^primary:[a-f0-9]{32}$/.test(remote.draftId)||!Array.isArray(remote.lines))
        return bad('suggestion_reservation_conflict',409);
      const quantities=new Map(remote.lines.map(l=>[JSON.stringify([l.materialId,l.brandId]),Number(l.remainingIssuedQuantity)]));
      if(lines.length!==quantities.size||lines.some(l=>quantities.get(JSON.stringify([l.materialId,l.brandId]))!==l.quantity))
        return bad('suggestion_actual_quantity_mismatch',409);
      const {data:workshop,error:stateError}=await admin.from('workshop_state').select('revision,data').eq('id','main').single();
      if(stateError)throw stateError;
      if(!workshop?.data||!Number.isSafeInteger(workshop.revision)||typeof computeLiveStatus!=='function')return bad('stock_suggestion_unavailable',503);
      const candidate=JSON.parse(JSON.stringify(workshop.data));
      if((candidate.consumables?.actuals||[]).some(a=>String(a.jobCard||'').trim().toUpperCase()===jobCard))
        return bad('suggestion_actual_review_required',409);
      const row=stockSuggestionCore.finishActual(candidate,{clientRequestId:'suggestion-actual:'+requestId,jobCard,actualAt:input.actualAt,lines},
        {id:user.id,name:user.name||user.id,role:user.role});
      row.id=remote.draftId.replace(/^primary:/,'stock-actual:');
      const index=candidate.consumables.actuals.findIndex(a=>a.clientRequestId===row.clientRequestId);
      if(index<0)return bad('stock_suggestion_unconfirmed',503);
      candidate.consumables.actuals[index]=row;
      const live=computeLiveStatus(candidate,workshop.revision+1,user.id);
      if(!Array.isArray(live))return bad('stock_suggestion_unavailable',503);
      const {data:receipt,error}=await admin.rpc('zukait_stock_commit_primary_actual',{
        p_session_hash:sessionHash,p_request_id:requestId,p_job_card:jobCard,p_expected_workshop_revision:workshop.revision,p_actual:row,p_live:live});
      if(error)throw error;
      return confirmed(receipt)?good({receipt}):bad('stock_suggestion_unconfirmed',503);
    }catch(e){
      try{const previous=await prior();if(previous)return confirmed(previous)?good({receipt:previous}):bad('stock_suggestion_unconfirmed',503);}
      catch(recovery){return errorResult(recovery);}
      return errorResult(e);
    }
  }
  // Physical issue must post stock and legacy material allowance atomically.
  // No generic ledger call, user-supplied issue object, or client state save.
  if(operation==='SUGGESTION_ISSUE'){
    if(!['Manager','Supervisor'].includes(user.role))return bad('stock_forbidden',403);
    if(!suggestionDraftsEnabled||!suggestionLifecycleEnabled||!suggestionIssueEnabled)return bad('stock_suggestion_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    if(!writesEnabled)return bad('stock_write_not_enabled',423);
    if(Object.keys(body).some(k=>!['action','operation','jobCard','requestId','data'].includes(k)))return bad('stock_invalid_request');
    const jobCard=typeof body.jobCard==='string'?safeId(body.jobCard,36).toUpperCase():'';
    const requestId=typeof body.requestId==='string'?safeId(body.requestId,100):'';
    const input=body.data;
    if(!jobCard||jobCard==='ID001'||!requestId||!input||typeof input!=='object'||Array.isArray(input)||
       Object.keys(input).some(k=>!['expectedRevision','colourCode','mainPainterId'].includes(k))||
       !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||input.expectedRevision>=2147483647||
       typeof input.colourCode!=='string'||input.colourCode.length>120||
       typeof input.mainPainterId!=='string'||(input.mainPainterId!==''&&safeId(input.mainPainterId,120)!==input.mainPainterId))
      return bad('stock_invalid_suggestion');
    const colourCode=input.colourCode,mainPainterId=input.mainPainterId;
    const receiptArgs={p_session_hash:sessionHash,p_request_id:requestId,p_job_card:jobCard,p_expected_revision:input.expectedRevision,
      p_colour_code:colourCode,p_main_painter_id:mainPainterId};
    const confirmed=r=>r&&r.issue?.jobCard===jobCard&&r.issue?.clientRequestId==='suggestion-bridge:'+requestId&&
      r.stock?.jobCard===jobCard&&r.stock?.issuedAt&&Number.isSafeInteger(r.serverRevision);
    const errorResult=e=>{
      const msg=String(e?.message||'');
      if(msg==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
      if(msg==='SUGGESTION_JOB_UNAVAILABLE')return bad('suggestion_job_unavailable',404);
      const known=['INVALID_SUGGESTION_ISSUE','SUGGESTION_REVISION_CONFLICT','SUGGESTION_RESERVATION_CONFLICT','SUGGESTION_LEGACY_REVIEW_REQUIRED',
        'SUGGESTION_WORKSHOP_REVISION_CONFLICT','SUGGESTION_ISSUE_LINES_MISMATCH','SUGGESTION_WORKSHOP_COMMIT_FAILED',
        'SUGGESTION_DRAFT_NOT_PUBLISHED','SUGGESTION_DRAFT_ISSUED','REQUEST_ID_CONFLICT','INSUFFICIENT_STOCK','MATERIAL_NOT_FOUND',
        'BRAND_NOT_FOUND','ISSUED_ALREADY_FINISHED','ACTUAL_ALREADY_FINISHED','MATERIAL_DEPARTMENT_FORBIDDEN','INVALID_QUANTITY'];
      return known.includes(msg)?bad(msg.toLowerCase(),409):bad('stock_suggestion_unavailable',503);
    };
    async function prior(){
      const result=await admin.rpc('zukait_stock_primary_issue_receipt',receiptArgs);
      if(result.error)throw result.error;
      return result.data;
    }
    try{
      const previous=await prior();
      if(previous)return confirmed(previous)?good({receipt:previous}):bad('stock_suggestion_unconfirmed',503);
      const {data:remote,error:draftError}=await admin.rpc('zukait_stock_primary_suggestion',{
        p_session_hash:sessionHash,p_operation:'GET',p_job_card:jobCard,p_request_id:null,p_expected_revision:null,p_lines:null});
      if(draftError)throw draftError;
      if(!remote||remote.jobCard!==jobCard||!/^primary:[a-f0-9]{32}$/.test(remote.draftId)||
         remote.revision!==input.expectedRevision||!remote.publishedAt||remote.issuedAt||!Array.isArray(remote.lines)||!remote.lines.length)
        return bad('suggestion_reservation_conflict',409);
      if(typeof computeLiveStatus!=='function')return bad('stock_suggestion_unavailable',503);
      const {data:workshop,error:stateError}=await admin.from('workshop_state').select('revision,data').eq('id','main').single();
      if(stateError)throw stateError;
      if(!workshop||!Number.isSafeInteger(workshop.revision)||!workshop.data)return bad('stock_suggestion_unavailable',503);
      const state=workshop.data,job=(state.jobs||[]).find(j=>String(j.no||'').trim().toUpperCase()===jobCard);
      if(!job)return bad('suggestion_job_unavailable',404);
      const assignments=(state.assign||[]).filter(a=>a&&!a.cancelled&&a.job===job.no);
      const painterAssignments=assignments.filter(a=>(state.users||[]).some(u=>u.id===a.emp&&/^paint(?:er|ing)?$/i.test(String(u.department||'').trim())))
        .sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0));
      if(mainPainterId&&!painterAssignments.some(a=>a.emp===mainPainterId))return bad('invalid_main_painter',409);
      // Reuse the existing material-list rules on server-owned state, then
      // override only the generated ID with the canonical draft linkage.
      const candidate=JSON.parse(JSON.stringify(state));
      const row=stockSuggestionCore.issue(candidate,{clientRequestId:'suggestion-bridge:'+requestId,
        jobCard,vehicle:job.vehicle||[job.make,job.model].filter(Boolean).join(' '),colourCode,mainPainterId,
        allottedSupervisorId:painterAssignments.find(a=>a.assignedBy)?.assignedBy||assignments.slice().sort((a,b)=>(b.assignedAt||0)-(a.assignedAt||0)).find(a=>a.assignedBy)?.assignedBy||user.id,
        lines:remote.lines.map(l=>({materialId:l.materialId,brandId:l.brandId,quantity:Number(l.quantity)}))},
        {id:user.id,name:user.name||user.id,role:user.role},stockSuggestionCore.TYPES.ISSUED);
      row.id=remote.draftId.replace(/^primary:/,'stock-issued:');
      const index=candidate.consumables.issues.findIndex(i=>i.clientRequestId===row.clientRequestId);
      if(index<0)return bad('stock_suggestion_unconfirmed',503);
      candidate.consumables.issues[index]=row;
      const live=computeLiveStatus(candidate,workshop.revision+1,user.id);
      if(!Array.isArray(live))return bad('stock_suggestion_unavailable',503);
      const {data:receipt,error}=await admin.rpc('zukait_stock_commit_primary_issue',{
        p_session_hash:sessionHash,p_request_id:requestId,p_job_card:jobCard,p_expected_draft_revision:input.expectedRevision,
        p_expected_workshop_revision:workshop.revision,p_issue:row,p_live:live});
      if(error)throw error;
      return confirmed(receipt)?good({receipt}):bad('stock_suggestion_unconfirmed',503);
    }catch(e){
      // A timeout or concurrent identical request may already have committed.
      // Resolve only the exact authenticated receipt, not a regenerated issue.
      try{const previous=await prior();if(previous)return confirmed(previous)?good({receipt:previous}):bad('stock_suggestion_unconfirmed',503);}
      catch(recovery){return errorResult(recovery);}
      return errorResult(e);
    }
  }
  // Publication and returns are independently gated until the full issue
  // bridge and actual-material reconciliation are ready for QA.
  if(operation==='SUGGESTION_CANCEL'){
    if(!['Manager','Supervisor'].includes(user.role))return bad('stock_forbidden',403);
    if(!suggestionDraftsEnabled||!suggestionLifecycleEnabled)return bad('stock_suggestion_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    if(!writesEnabled)return bad('stock_write_not_enabled',423);
    if(Object.keys(body).some(k=>!['action','operation','jobCard','requestId','data'].includes(k)))return bad('stock_invalid_request');
    const jobCard=typeof body.jobCard==='string'?safeId(body.jobCard,36).toUpperCase():'';
    const requestId=typeof body.requestId==='string'?safeId(body.requestId,100):'';
    const d=body.data;
    if(!jobCard||jobCard==='ID001'||!requestId||!d||typeof d!=='object'||Array.isArray(d)||
       Object.keys(d).some(k=>!['expectedRevision','reason'].includes(k))||
       !Number.isSafeInteger(d.expectedRevision)||d.expectedRevision<1||d.expectedRevision>2147483647||
       typeof d.reason!=='string'||d.reason.trim().length<5||d.reason.trim().length>240)return bad('stock_invalid_suggestion');
    try{
      const {data:receipt,error}=await admin.rpc('zukait_stock_cancel_primary_suggestion',{p_session_hash:sessionHash,
        p_request_id:requestId,p_job_card:jobCard,p_expected_revision:d.expectedRevision,p_reason:d.reason.trim()});
      if(error){
        const msg=String(error.message||'');
        if(msg==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
        return ['INVALID_SUGGESTION_CANCEL','SUGGESTION_RESERVATION_CONFLICT','SUGGESTION_DRAFT_ISSUED','SUGGESTION_REVISION_CONFLICT','REQUEST_ID_CONFLICT'].includes(msg)
          ?bad(msg.toLowerCase(),409):bad('stock_suggestion_unavailable',503);
      }
      if(!receipt||receipt.jobCard!==jobCard||!receipt.cancelledAt||!Number.isSafeInteger(receipt.revision)||!Array.isArray(receipt.lines)||receipt.lines.length)
        return bad('stock_suggestion_unconfirmed',503);
      return good({draft:receipt});
    }catch{return bad('stock_suggestion_unavailable',503);}
  }
  if(['SUGGESTION_PUBLISH','SUGGESTION_RETURN'].includes(operation)){
    if(!['Manager','Supervisor'].includes(user.role))return bad('stock_forbidden',403);
    if(!suggestionDraftsEnabled||!suggestionLifecycleEnabled)return bad('stock_suggestion_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    if(!writesEnabled)return bad('stock_write_not_enabled',423);
    if(Object.keys(body).some(k=>!['action','operation','jobCard','requestId','data'].includes(k)))
      return bad('stock_invalid_request');
    const jobCard=typeof body.jobCard==='string'?safeId(body.jobCard,36).toUpperCase():'';
    const requestId=typeof body.requestId==='string'?safeId(body.requestId,100):'';
    if(!jobCard||jobCard==='ID001'||!requestId)return bad('stock_invalid_suggestion');
    const data=body.data,publish=operation==='SUGGESTION_PUBLISH';
    if(!data||typeof data!=='object'||Array.isArray(data))return bad('stock_invalid_suggestion');
    let rpc,args;
    if(publish){
      if(Object.keys(data).some(k=>k!=='expectedRevision')||
         !Number.isSafeInteger(data.expectedRevision)||data.expectedRevision<1||data.expectedRevision>2147483647)
        return bad('stock_invalid_suggestion');
      rpc='zukait_stock_primary_suggestion';
      args={p_session_hash:sessionHash,p_operation:'PUBLISH',p_job_card:jobCard,
        p_request_id:requestId,p_expected_revision:data.expectedRevision,p_lines:null};
    }else{
      if(Object.keys(data).some(k=>!['reservationId','quantity','reason'].includes(k))||
         typeof data.reservationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.reservationId)||
         typeof data.quantity!=='number'||!Number.isFinite(data.quantity)||data.quantity<=0||data.quantity>=100000000000000||
         typeof data.reason!=='string'||data.reason.trim().length<5||data.reason.trim().length>240)
        return bad('stock_invalid_suggestion_return');
      rpc='zukait_stock_return_primary_issue';
      args={p_session_hash:sessionHash,p_request_id:requestId,p_job_card:jobCard,
        p_reservation_id:data.reservationId,p_quantity:data.quantity,p_reason:data.reason.trim()};
    }
    try{
      const {data:receipt,error}=await admin.rpc(rpc,args);
      if(error){
        const message=String(error.message||'');
        if(message==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
        if(message==='SUGGESTION_JOB_UNAVAILABLE')return bad('suggestion_job_unavailable',404);
        const known=['INVALID_SUGGESTION_DRAFT','INVALID_SUGGESTION_RETURN','SUGGESTION_LEGACY_REVIEW_REQUIRED',
          'SUGGESTION_REVISION_CONFLICT','SUGGESTION_DRAFT_PUBLISHED','SUGGESTION_RESERVATION_CONFLICT',
          'SUGGESTION_ACTUAL_REVIEW_REQUIRED','REQUEST_ID_CONFLICT','RETURN_EXCEEDS_ACTUAL','PIECE_WHOLE_REQUIRED',
          'OPENING_STOCK_REQUIRED','INSUFFICIENT_STOCK'];
        return known.includes(message)?bad(message.toLowerCase(),409):bad('stock_suggestion_unavailable',503);
      }
      if(!receipt||receipt.jobCard!==jobCard)return bad('stock_suggestion_unconfirmed',503);
      if(publish){
        if(typeof receipt.draftId!=='string'||!Number.isSafeInteger(receipt.revision)||
           !receipt.publishedAt||!Array.isArray(receipt.lines))return bad('stock_suggestion_unconfirmed',503);
        return good({draft:receipt});
      }
      if(typeof receipt.reservationId!=='string'||receipt.reservationId.toLowerCase()!==data.reservationId.toLowerCase()||
         !Number.isFinite(Number(receipt.remainingIssuedQuantity)))return bad('stock_suggestion_unconfirmed',503);
      return good({receipt});
    }catch{return bad('stock_suggestion_unavailable',503);}
  }
  // Accountant Stock administration: scoped reads, opening counts, adjustments, minimums and invoice lifecycle. Job issue/return and master price actions remain separate.
  if(user.role==='Accountant'&&!['LIST','BALANCE','HISTORY','REPORTS','ENTRY_CATALOG','LEGACY_PREVIEW','MASTER_LINK','INVOICE_STATUS','INVOICE_SAVE','INVOICE_LIST','INVOICE_CORRECT_HEADER','INVOICE_CORRECT_LINES','INVOICE_CANCEL','INVOICE_AUDIT','WRITE'].includes(operation))return bad('stock_forbidden',403);
  if(user.role==='Accountant'&&operation==='WRITE'&&!['OPENING','ADJUST','MINIMUM'].includes(String(body.command||'').toUpperCase()))return bad('stock_forbidden',403);
  const department=body.department;
  if(department!==undefined&&!['Painting','Mechanical'].includes(department))
    return bad('stock_invalid_department');

  // Mechanical Supervisors may only see the scoped Mechanical catalog and issue to it.
  // LIST/HISTORY/BALANCE/RESERVATIONS could otherwise disclose Bodyshop-only stock.
  if(user.role==='Mechanical Supervisor'&&!['CATALOG','WRITE','MECHANICAL_RETURNABLE','MECHANICAL_TOTALS'].includes(operation))
    return bad('mechanical_stock_forbidden',403);
  // Separate activation flag: incomplete Purchase Entry cannot use live Stock write permission.
  if(['INVOICE_STATUS','INVOICE_SAVE','INVOICE_LIST','INVOICE_CORRECT_HEADER','INVOICE_CORRECT_LINES','INVOICE_CANCEL','INVOICE_AUDIT'].includes(operation)){
    if(!['Manager','Supervisor','Accountant'].includes(user.role))return bad('stock_forbidden',403);
    if(!sessionHash)return bad('stock_session_required',401);
    if(operation==='INVOICE_STATUS')return good({ready:invoiceEnabled&&writesEnabled,history:invoiceEnabled});
    if(!invoiceEnabled)return bad('stock_invoice_not_enabled',423);
    if(operation==='INVOICE_SAVE'){
      if(!writesEnabled)return bad('stock_write_not_enabled',423);
      const requestId=safeId(body.requestId,128),data=body.data;
      if(!requestId||!data||typeof data!=='object'||Array.isArray(data)||JSON.stringify(data).length>65536)
        return bad('invalid_invoice');
      const {data:invoice,error}=await admin.rpc('zukait_purchase_invoice_save',{p_session_hash:sessionHash,p_request_id:requestId,p_data:data});
      if(error){
        const msg=String(error.message||'');
        const allowed=['STOCK_FORBIDDEN','REQUEST_ID_CONFLICT','INVALID_INVOICE','INVOICE_REFERENCE_REQUIRED','INVALID_INVOICE_DATE','INVALID_INVOICE_LINES','INVALID_INVOICE_LINE','DUPLICATE_MATERIAL_BRAND','INVALID_STOCK_IDENTITY','STOCK_PAIR_NOT_LINKED','STOCK_UNIT_CONFLICT','PIECE_WHOLE_REQUIRED','INVALID_LINE_TOTAL','INVALID_INVOICE_TOTAL'];
        if(msg==='STOCK_FORBIDDEN')return bad('stock_forbidden',403);
        if(error.code==='23505')return bad(msg==='REQUEST_ID_CONFLICT'?'request_id_conflict':'duplicate_invoice',409);
        return bad(allowed.includes(msg)?msg.toLowerCase():'invoice_save_failed',allowed.includes(msg)?409:503);
      }
      if(!invoice?.id)return bad('invoice_save_unconfirmed',503);
      return good({invoice});
    }
    if(operation==='INVOICE_AUDIT'){
      if(!['Manager','Accountant'].includes(user.role))return bad('manager_only',403);
      const page=body.page??0,id=String(body.data?.invoiceId||'');
      if(!Number.isInteger(page)||page<0||page>100||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return bad('invalid_invoice_filter');
      const {data,error}=await admin.rpc('zukait_purchase_invoice_audit_list',{p_session_hash:sessionHash,p_invoice_id:id,p_page:page});
      if(error||!Array.isArray(data))return bad('invoice_audit_failed',503);
      return good({audit:data.slice(0,50),page,hasMore:data.length>50});
    }
    if(['INVOICE_CORRECT_HEADER','INVOICE_CORRECT_LINES','INVOICE_CANCEL'].includes(operation)){
      if(!['Manager','Accountant'].includes(user.role))return bad('manager_only',403);
      if(!writesEnabled)return bad('stock_write_not_enabled',423);
      const requestId=safeId(body.requestId,128),data=body.data;
      if(!requestId||!data||typeof data!=='object'||Array.isArray(data)||JSON.stringify(data).length>65536)return bad('invalid_invoice_correction');
      const rpc=operation==='INVOICE_CANCEL'?'zukait_purchase_invoice_cancel':operation==='INVOICE_CORRECT_HEADER'?'zukait_purchase_invoice_correct_header':'zukait_purchase_invoice_correct_lines';
      const {data:invoice,error}=await admin.rpc(rpc,{p_session_hash:sessionHash,p_request_id:requestId,p_data:data});
      if(error){
        const msg=String(error.message||'');
        if(msg==='MANAGER_ONLY')return bad('manager_only',403);
        if(error.code==='23505')return bad(msg==='REQUEST_ID_CONFLICT'?'request_id_conflict':'duplicate_invoice',409);
        const allowed=['INVALID_INVOICE_CORRECTION','INVALID_INVOICE_DATE','INVOICE_NOT_FOUND','INVOICE_CANCELLED','INVOICE_REVISION_CONFLICT','NO_INVOICE_CHANGE','INVOICE_LINE_CORRECTION_REQUIRES_REVIEW','INVOICE_PAIR_SET_CHANGE_REQUIRES_REVIEW','DUPLICATE_MATERIAL_BRAND','INVALID_INVOICE_LINE','PIECE_WHOLE_REQUIRED','INVALID_LINE_TOTAL','INVALID_INVOICE_TOTAL','STOCK_UNIT_CONFLICT','INVOICE_STOCK_USED_OR_CHANGED','INVOICE_STOCK_CORRECTION_UNSAFE','INVOICE_PRICE_RECONCILIATION_REQUIRED'];
        return bad(allowed.includes(msg)?msg.toLowerCase():'invoice_correction_failed',allowed.includes(msg)?409:503);
      }
      if(!invoice?.id)return bad('invoice_correction_unconfirmed',503);
      return good({invoice});
    }
    const page=body.page??0,filters=body.data||{};
    if(!Number.isInteger(page)||page<0||page>100||typeof filters!=='object'||Array.isArray(filters)||Object.keys(filters).some(k=>!['query','from','to'].includes(k)))return bad('invalid_invoice_filter');
    const query=String(filters.query||'').trim(),from=filters.from||null,to=filters.to||null;
    const validDate=x=>x===null||(typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x);
    if(query.length>160||!validDate(from)||!validDate(to)||(from&&to&&from>to))return bad('invalid_invoice_filter');
    const {data,error}=await admin.rpc('zukait_purchase_invoice_list',{p_session_hash:sessionHash,p_page:page,p_query:query,p_from:from,p_to:to});
    if(error||!Array.isArray(data))return bad('invoice_history_failed',503);
    return good({invoices:data.slice(0,50),page,hasMore:data.length>50});
  }
  if(operation==='LEGACY_PREVIEW') {
    // Scoped Stock administrator review of the CURRENT saved master; at most 20 pairs.
    // No write to Stock or workshop_state, no automatic department inference.
    if(!['Manager','Accountant'].includes(user.role))return bad('manager_only',403);
    if(!masterLinkEnabled)return bad('stock_master_link_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    if(!Number.isInteger(body.page)||body.page<0||body.page>49)
      return bad('invalid_preview_page');
    const {data,error}=await admin.rpc('zukait_stock_legacy_preview',{
      p_session_hash:sessionHash,p_page:body.page
    });
    if(error)return bad('legacy_preview_failed',503);
    return good({preview:data});
  }
  if(operation==='MASTER_LINK') {
    // Scoped projection of one material+brand that is ALREADY committed
    // to the existing workshop Master; SQL rechecks saved IDs, price, scope and role.
    if(!['Manager','Accountant'].includes(user.role))return bad('manager_only',403);
    if(!masterLinkEnabled)return bad('stock_master_link_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    const materialId=safeId(body.materialId);
    const brandId=safeId(body.brandId);
    const origin=body.origin;
    if(!materialId||!brandId||!['Mechanical','Painting','Both'].includes(origin))
      return bad('invalid_master_link');
    const {data,error}=await admin.rpc('zukait_stock_link_master',{
      p_session_hash:sessionHash,p_material_id:materialId,p_brand_id:brandId,
      p_origin:origin
    });
    if(error){
      const code=String(error.message||'');
      const allowed=['MANAGER_ONLY','STOCK_FORBIDDEN','MASTER_NOT_SAVED',
        'STOCK_UNIT_CONFLICT','PAINT_ONLY_MASTER','INVALID_MASTER','MASTER_SCOPE_MISMATCH'];
      const mapped=allowed.includes(code)?code.toLowerCase():'stock_master_link_failed';
      return bad(mapped,mapped==='manager_only'||mapped==='stock_forbidden'?403:
        mapped==='stock_master_link_failed'?503:409);
    }
    return good({linked:data});
  }
  if(operation==='MECHANICAL_TOTALS') {
    if(!['Manager','Mechanical Supervisor'].includes(user.role))
      return bad('mechanical_stock_forbidden',403);
    // Off by default until the same isolated Mechanical stock release.
    if(!mechanicalWritesEnabled)return bad('mechanical_stock_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    const jc=String(body.jobCard||'').trim().toUpperCase();
    if(!/^[A-Z0-9_. -]{1,36}$/.test(jc))return bad('invalid_mechanical_job');
    if(!Number.isInteger(body.page)||body.page<0||body.page>49)
      return bad('invalid_totals_page');
    const {data,error}=await admin.rpc('zukait_stock_mechanical_job_totals',{
      p_session_hash:sessionHash,p_job_card:jc,p_page:body.page
    });
    if(error)return bad('mechanical_totals_read_failed',503);
    return good({totals:data});
  }
  if(operation==='MECHANICAL_RETURNABLE') {
    if(!['Manager','Mechanical Supervisor'].includes(user.role))
      return bad('mechanical_stock_forbidden',403);
    if(!mechanicalWritesEnabled)return bad('mechanical_stock_not_enabled',423);
    if(!sessionHash)return bad('stock_session_required',401);
    const jc=String(body.jobCard||'').trim().toUpperCase();
    if(!/^[A-Z0-9_. -]{1,36}$/.test(jc))return bad('invalid_mechanical_job');
    if(!Number.isInteger(body.page)||body.page<0||body.page>49)
      return bad('invalid_return_page');
    const {data,error}=await admin.rpc('zukait_stock_mechanical_returnable',{
      p_session_hash:sessionHash,p_job_card:jc,p_page:body.page
    });
    if(error)return bad('returnable_read_failed',503);
    return good({returnable:data});
  }
  if(operation==='ENTRY_CATALOG') {
    if(!['Manager','Accountant'].includes(user.role))return bad('stock_forbidden',403);
    if(!sessionHash)return bad('stock_session_required',401);
    const page=body.page??0;
    if(!Number.isInteger(page)||page<0||page>20)return bad('invalid_catalog_page');
    let q=admin.from('zukait_stock_balances').select('material_id,brand_id,unit,material:zukait_stock_material_keys!inner(display_name,department,active),brand:zukait_stock_brand_keys!inner(display_name,active)').eq('material.active',true).eq('brand.active',true);
    if(department)q=q.in('material.department',[department,'Both']);
    const {data,error}=await q.order('material_id',{ascending:true}).order('brand_id',{ascending:true}).range(page*100,(page+1)*100);
    if(error||!Array.isArray(data))return bad('stock_catalog_failed',503);
    const items=data.slice(0,100).map(x=>({materialId:x.material_id,brandId:x.brand_id,unit:x.unit,material:x.material?.display_name,brand:x.brand?.display_name,department:x.material?.department}));
    return good({items,page,hasMore:data.length>100});
  }
  if(operation==='CATALOG') {
    // One bounded indexed read; only stock catalog keys, never workshop_state.
    const page=Math.max(0,Math.min(20,Number.isInteger(body.page)?body.page:0));
    const {data,error}=await admin.from('zukait_stock_balances')
      .select('material_id,brand_id,unit,physical,reserved,material:zukait_stock_material_keys(display_name,department,active),brand:zukait_stock_brand_keys(display_name,active)')
      .order('material_id',{ascending:true}).order('brand_id',{ascending:true})
      .range(page*100,(page+1)*100);
    if(error)return bad('stock_catalog_failed',503);
    const raw=Array.isArray(data)?data:[];
    const items=raw.slice(0,100).filter(x=>{
      const m=Array.isArray(x.material)?x.material[0]:x.material;
      const b=Array.isArray(x.brand)?x.brand[0]:x.brand;
      return m?.active!==false&&b?.active!==false&&
        ['Mechanical','Both'].includes(m?.department)&&
        String(m?.display_name||'').length>0&&String(b?.display_name||'').length>0;
    }).map(x=>({
      materialId:x.material_id,brandId:x.brand_id,unit:x.unit,
      name:(Array.isArray(x.material)?x.material[0]:x.material).display_name,
      brand:(Array.isArray(x.brand)?x.brand[0]:x.brand).display_name,
      physical:x.physical,reserved:x.reserved
    }));
    return good({items,page,hasMore:raw.length>100});
  }
  if(operation==='BALANCE') {
    const materialId=safeId(body.materialId);
    const brandId=safeId(body.brandId);
    if(!materialId||!brandId)return bad('stock_item_required');
    if(countedReads){
      const {data,error}=await admin.rpc('zukait_stock_counted_page',{
        p_page:0,p_department:department||null,p_material_id:materialId,p_brand_id:brandId
      });
      if(error||!Array.isArray(data)||data.some(row=>typeof row.initialised!=='boolean'))return bad('stock_read_failed',503);
      return good({item:data[0]||null});
    }
    const {data,error}=await admin.from('zukait_stock_balances')
      .select('material_id,brand_id,unit,physical,reserved,stock_value,minimum,updated_at')
      .eq('material_id',materialId).eq('brand_id',brandId).maybeSingle();
    if(error)return bad('stock_read_failed',503);
    return good({item:data||null});
  }
  if(operation==='REPORTS') {
    const {data,error}=department
      ? await admin.rpc('zukait_stock_department_report',{p_department:department})
      : await admin.rpc('zukait_stock_balance_report');
    if(error||!data)return bad('stock_report_failed',503);
    return good({report:data});
  }
  if(operation==='LIST') {
    const page=Math.max(0,Math.min(20,Number.isInteger(body.page)?body.page:0));
    if(countedReads){
      const {data,error}=await admin.rpc('zukait_stock_counted_page',{
        p_page:page,p_department:department||null,p_material_id:null,p_brand_id:null
      });
      if(error||!Array.isArray(data)||data.some(row=>typeof row.initialised!=='boolean'))return bad('stock_read_failed',503);
      return good({items:data.slice(0,100),page,hasMore:data.length>100});
    }
    const fields='material_id,brand_id,unit,physical,reserved,stock_value,minimum,updated_at';
    let query=admin.from('zukait_stock_balances').select(department
      ? fields+',material:zukait_stock_material_keys!inner(department,active)' : fields);
    if(department)query=query.in('material.department',[department,'Both']).eq('material.active',true);
    const {data,error}=await query.order('material_id',{ascending:true}).order('brand_id',{ascending:true})
      .range(page*100,(page+1)*100);
    if(error)return bad('stock_read_failed',503);
    const rows=Array.isArray(data)?data:[];
    return good({items:rows.slice(0,100),page,hasMore:rows.length>100});
  }
  if(operation==='HISTORY') {
    const materialId=safeId(body.materialId);
    const brandId=safeId(body.brandId);
    if(body.materialId&&!materialId||body.brandId&&!brandId)return bad('stock_invalid_filter');
    const cursor=body.cursor==null?'':String(body.cursor);
    if(cursor&&!/^[1-9]\d{0,17}$/.test(cursor))return bad('stock_invalid_cursor');
    if(department){
      const {data,error}=await admin.rpc('zukait_stock_department_history',{
        p_department:department,p_material_id:materialId||null,p_brand_id:brandId||null,p_cursor:cursor||null
      });
      if(error)return bad('stock_history_failed',503);
      const rows=Array.isArray(data)?data:[];
      return good({history:rows.slice(0,50),hasMore:rows.length>50});
    }
    let query=admin.from('zukait_stock_movements')
      .select('id,material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,job_card,actor_id,note,recorded_at')
      .order('id',{ascending:false}).limit(51);
    if(materialId)query=query.eq('material_id',materialId);
    if(brandId)query=query.eq('brand_id',brandId);
    if(cursor)query=query.lt('id',cursor);
    const {data,error}=await query;
    if(error)return bad('stock_history_failed',503);
    const rows=Array.isArray(data)?data:[];
    return good({history:rows.slice(0,50),hasMore:rows.length>50});
  }
  if(operation==='RESERVATIONS') {
    const jobCard=safeId(body.jobCard,36);
    if(!jobCard)return bad('stock_job_card_required');
    const {data,error}=await admin.from('zukait_stock_reservations')
      .select('id,job_card,material_id,brand_id,status,reserved_qty,actual_qty,final_cost,returned_qty,return_credit')
      .eq('job_card',jobCard.toUpperCase()).limit(100);
    if(error)return bad('stock_reservations_failed',503);
    return good({reservations:data||[]});
  }
  if(operation==='WRITE') {
    if(!writesEnabled)return bad('stock_write_not_enabled',423);
    const command=String(body.command||'').toUpperCase();
    if(invoiceEnabled&&command==='PURCHASE')return bad('purchase_invoice_required',409);
    if(!allowedCommands.has(command))return bad('stock_unknown_command');
    // While the isolated draft pilot owns painting reservations, prevent generic
    // client commands from modifying or bypassing its reservation lifecycle.
    // The internal, session-validated draft RPC still uses the ledger primitive.
    if(suggestionDraftsEnabled&&['RESERVE','CHANGE','CANCEL','FINALISE','RETURN'].includes(command))
      return bad('stock_suggestion_workflow_required',409);
    if(managerActions.has(command)&&!['Manager','Accountant'].includes(user.role))return bad('manager_only',403);
    if(command==='MECHANICAL_ISSUE'||command==='MECHANICAL_RETURN') {
      if(!['Manager','Mechanical Supervisor'].includes(user.role))return bad('mechanical_stock_forbidden',403);
      if(!mechanicalWritesEnabled)return bad('mechanical_stock_not_enabled',423);
    }else if(!['Manager','Supervisor','Accountant'].includes(user.role))return bad('stock_forbidden',403);
    const requestId=safeId(body.requestId,128);
    if(!requestId)return bad('stock_request_id_required');
    if(!sessionHash)return bad('stock_session_required',401);
    const data=body.data;
    if(!data||typeof data!=='object'||Array.isArray(data)||
       JSON.stringify(data).length>2048)return bad('stock_invalid_payload');
    const mechanical=command==='MECHANICAL_ISSUE'||command==='MECHANICAL_RETURN';
    const mechanicalRpc=command==='MECHANICAL_RETURN'?'zukait_stock_mechanical_return':'zukait_stock_mechanical_issue';
    const {data:receipt,error}=await admin.rpc(mechanical?mechanicalRpc:'zukait_stock_command',
      mechanical?{p_session_hash:sessionHash,p_request_id:requestId,p_data:data}:
        {p_session_hash:sessionHash,p_request_id:requestId,p_action:command,p_data:data});
    if(error) {
      const message=String(error.message||'').trim();
      const codes=new Set(['STOCK_FORBIDDEN','MANAGER_ONLY','INSUFFICIENT_STOCK',
        'OPENING_STOCK_REQUIRED','STOCK_MASTER_KEY_NOT_FOUND','OPENING_ALREADY_RECORDED',
        'RESERVATION_CLOSED','RESERVATION_NOT_FOUND','FINALISATION_REQUIRED',
        'RETURN_EXCEEDS_ACTUAL','COUNT_BELOW_RESERVED','INVALID_MINIMUM','INVALID_ACTUAL_QUANTITY',
        'REQUEST_ID_CONFLICT','STOCK_VALUATION_CONFLICT','REASON_REQUIRED',
        'MECHANICAL_STOCK_FORBIDDEN','MECHANICAL_JOB_NOT_FOUND','INVALID_MECHANICAL_JOB',
        'INVALID_ISSUE_LINES','INVALID_ISSUE_LINE','INVALID_ISSUE_KIND',
        'DUPLICATE_MATERIAL_BRAND','PIECE_WHOLE_REQUIRED',
        'MECHANICAL_LINE_NOT_FOUND','RETURN_EXCEEDS_ISSUED',
        'RETURN_REASON_REQUIRED','INVALID_RETURN_LINE','INVALID_RETURN_QUANTITY',
        'STOCK_UNIT_CONFLICT']);
      const code=codes.has(message)?message.toLowerCase():'stock_write_failed';
      return bad(code,code==='stock_forbidden'||code==='manager_only'||code==='mechanical_stock_forbidden'?403:
        code==='stock_write_failed'?503:409);
    }
    return good({receipt});
  }
  return bad('stock_unknown_operation');
}
