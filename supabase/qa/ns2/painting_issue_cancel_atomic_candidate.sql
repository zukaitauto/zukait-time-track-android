-- QA candidate: atomic Painting assignment cancellation.
-- Install only with the NS2 stock command and section commit dependencies.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_cancel_atomic(
 p_session_hash text,p_request_id text,p_issue_id text,p_reason text,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 a text; actor_role text; actor_name text; w public.workshop_state%rowtype;
 prior public.zukait_stock_request_receipts%rowtype; fp text;
 c jsonb; old_row jsonb; new_row jsonb; j jsonb; l jsonb; patch jsonb;
 receipt jsonb; stock_result jsonb; res public.zukait_stock_reservations%rowtype;
 new_lines jsonb:='[]'; changes jsonb:='[]'; issues jsonb; audit jsonb;
 committed jsonb; result jsonb; q numeric; n integer:=0; at_ms bigint;
 reason text:=trim(coalesce(p_reason,''));
BEGIN
 SELECT sc.user_id,sc.role,sc.display_name INTO a,actor_role,actor_name
 FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$'
 OR nullif(trim(p_issue_id),'') IS NULL OR length(reason) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'INVALID_ISSUE_CANCELLATION'; END IF;
 -- Match issue/Actual transaction lock order: workshop first, then stock.
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WORKSHOP_NOT_FOUND'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 fp:=md5(jsonb_build_object('action','PAINTING_ISSUE_CANCEL','issue',p_issue_id,'reason',reason)::text);
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ISSUE_CANCEL' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x INTO STRICT old_row FROM jsonb_array_elements(coalesce(c->'issues','[]')) x WHERE x->>'id'=p_issue_id;
 IF old_row->>'department' IS DISTINCT FROM 'Painting' OR coalesce(old_row->>'type','') NOT IN ('issued','additional')
 OR old_row->>'voided'='true' OR old_row->>'locked' IS DISTINCT FROM 'true'
 OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ISSUE_NOT_CANCELLABLE'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]')) x WHERE upper(x->>'no')=upper(old_row->>'jobCard');
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true'
 THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]')) x
 WHERE upper(x->>'jobCard')=upper(old_row->>'jobCard') AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS'; END IF;
 IF jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(old_row->'lines') NOT BETWEEN 1 AND 100 OR jsonb_array_length(old_row->'lines')<>jsonb_array_length(old_row->'stockReceipts') THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(old_row->'lines') ORDER BY value->>'materialId',value->>'brandId' LOOP
  SELECT x INTO STRICT receipt FROM jsonb_array_elements(old_row->'stockReceipts') x
  WHERE x->>'materialId'=l->>'materialId' AND x->>'brandId'=l->>'brandId';
  SELECT * INTO STRICT res FROM public.zukait_stock_reservations WHERE id=(receipt->>'reservationId')::uuid FOR UPDATE;
  IF res.job_card IS DISTINCT FROM upper(old_row->>'jobCard') OR res.material_id IS DISTINCT FROM l->>'materialId'
  OR res.brand_id IS DISTINCT FROM l->>'brandId' OR res.status<>'reserved'
  OR res.reserved_qty IS DISTINCT FROM (l->>'quantity')::numeric
  THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  n:=n+1;
  stock_result:=public.zukait_stock_command(p_session_hash,p_request_id||'-cancel-'||n,'CHANGE',jsonb_build_object('reservationId',res.id,'quantity',0,'reason',reason));
  IF stock_result->>'reservationId' IS DISTINCT FROM res.id::text OR NOT EXISTS(SELECT 1 FROM public.zukait_stock_reservations z WHERE z.id=res.id AND z.reserved_qty=0 AND z.status='cancelled') THEN RAISE EXCEPTION 'STOCK_CANCEL_UNCONFIRMED'; END IF;
  changes:=changes||jsonb_build_array(stock_result);
 END LOOP;
 at_ms:=floor(extract(epoch from now())*1000);
 new_row:=old_row||jsonb_build_object('voided',true,'voidedAt',at_ms,'voidedBy',a,
 'voidedByName',coalesce(actor_name,a),'voidedByRole',actor_role,'voidReason',reason);
 SELECT jsonb_agg(CASE WHEN x.value->>'id'=p_issue_id THEN new_row ELSE x.value END ORDER BY x.pos)
 INTO issues FROM jsonb_array_elements(c->'issues') WITH ORDINALITY x(value,pos);
 audit:=jsonb_build_object('id','issue-cancellation-'||p_request_id,'type','ISSUE_VOIDED','entityId',p_issue_id,
 'entityType',old_row->>'type','jobCard',old_row->>'jobCard','by',a,'at',at_ms,'reason',reason,
 'before',old_row,'after',new_row,'stockChanges',changes);
 committed:=public.zukait_commit_workshop_state_sections(p_expected_revision=>w.revision,p_changed_by=>a,
 p_live=>'[]'::jsonb,p_sections=>jsonb_build_object('consumables',c||jsonb_build_object('issues',issues,
 'audit',coalesce(c->'audit','[]')||jsonb_build_array(audit))),p_removed=>ARRAY[]::text[]);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
 SELECT 1 FROM public.workshop_state s WHERE s.id='main' AND s.data->'consumables'->'issues'=issues
 AND s.data->'consumables'->'audit' @> jsonb_build_array(audit))
 THEN RAISE EXCEPTION 'ISSUE_CANCELLATION_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','stockChanges',changes);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ISSUE_CANCEL',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) TO service_role;
