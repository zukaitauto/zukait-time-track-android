-- Package 2.2A.2: isolated reopening candidate. Retire actual-only/NIL finalisation; fail closed for issued reservations pending link reconciliation. No automatic activation.
-- Reuses the stock RETURN authority, retains original prices and exact JSONB.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_reopen_atomic(
 p_session_hash text,p_request_id text,p_actual_id text,p_expected_revision bigint,
 p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 a text; w public.workshop_state%rowtype; c jsonb; old_row jsonb; next_row jsonb;
 prior public.zukait_stock_request_receipts%rowtype; fp text; idx bigint;
 line jsonb; p_lines jsonb; sr jsonb; rr public.zukait_stock_reservations%rowtype;
 target numeric; remaining numeric; qty numeric; original_qty numeric;
 net_qty numeric; n integer:=0; changed boolean:=false;
 next_lines jsonb:='[]'::jsonb; returns jsonb:='[]'::jsonb;
 total numeric:=0; committed jsonb; result jsonb; at_ms bigint;
 issue_ids uuid[]; receipt_ids uuid[];
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$'
 OR nullif(btrim(p_actual_id),'') IS NULL OR p_expected_revision IS NULL
 OR length(coalesce(btrim(p_reason),'')) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_REOPEN'; END IF;
 fp:=md5(jsonb_build_object('actual',p_actual_id,'reason',btrim(p_reason))::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ACTUAL_REOPEN' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision<>p_expected_revision THEN RAISE EXCEPTION 'ACTUAL_REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x,ord-1 INTO old_row,idx FROM jsonb_array_elements(c->'actuals') WITH ORDINALITY t(x,ord) WHERE x->>'id'=p_actual_id;
 IF old_row IS NULL OR old_row->>'department' IS DISTINCT FROM 'Painting'
 OR old_row->>'locked' IS DISTINCT FROM 'true' OR old_row->>'voided'='true'
 OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 OR jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ACTUAL_NOT_CORRECTABLE'; END IF;
 -- Validate receipts against authoritative reservation rows before any stock mutation.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(old_row->'stockReceipts') x
 LEFT JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
 WHERE r.id IS NULL OR r.job_card IS DISTINCT FROM old_row->>'jobCard'
 OR r.material_id IS DISTINCT FROM x->>'materialId' OR r.brand_id IS DISTINCT FROM x->>'brandId'
 OR r.status<>'finalised')
 OR (SELECT count(DISTINCT x->>'reservationId') FROM jsonb_array_elements(old_row->'stockReceipts') x)<>jsonb_array_length(old_row->'stockReceipts')
 THEN RAISE EXCEPTION 'ACTUAL_RECEIPT_IDENTITY_CONFLICT'; END IF;
 -- Verify the total outstanding consumption of every pair, including zero-quantity receipts.
 IF EXISTS(
 WITH ledger AS (
 SELECT r.material_id m,r.brand_id b,sum(r.actual_qty-r.returned_qty) qty
 FROM jsonb_array_elements(old_row->'stockReceipts') x JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid GROUP BY 1,2
 ), actual AS (
 SELECT x->>'materialId' m,x->>'brandId' b,sum((x->>'actualQuantity')::numeric) qty
 FROM jsonb_array_elements(old_row->'lines') x GROUP BY 1,2
 )
 SELECT 1 FROM ledger FULL JOIN actual USING(m,b) WHERE coalesce(ledger.qty,0)<>coalesce(actual.qty,0)
 ) THEN RAISE EXCEPTION 'ACTUAL_STOCK_BASELINE_CONFLICT'; END IF;
 -- Only original issued reservations are restored. Actual-only excess is not an issue.
 -- Fail closed if any other open reservation exists for this job or if issue ownership is ambiguous.
 SELECT coalesce(array_agg((x->>'reservationId')::uuid),ARRAY[]::uuid[]) INTO receipt_ids
 FROM jsonb_array_elements(old_row->'stockReceipts') x;
 SELECT coalesce(array_agg(DISTINCT (srx->>'reservationId')::uuid),ARRAY[]::uuid[]) INTO issue_ids
 FROM jsonb_array_elements(coalesce(c->'issues','[]')) ix
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ix->'stockReceipts')='array' THEN ix->'stockReceipts' ELSE '[]'::jsonb END) srx
 WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true';
 IF EXISTS(SELECT 1 FROM public.zukait_stock_reservations r WHERE r.job_card=old_row->>'jobCard' AND r.status='reserved')
 OR EXISTS(SELECT 1 FROM unnest(issue_ids) i WHERE NOT (i=ANY(receipt_ids)))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]')) ix WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true' AND jsonb_typeof(ix->'stockReceipts') IS DISTINCT FROM 'array')
 THEN RAISE EXCEPTION 'ACTUAL_REOPEN_RESERVATION_REVIEW_REQUIRED'; END IF;
 -- Existing issue receipts remain immutable. Until issue correction can follow replacement links,
 -- do not reopen records with issued reservations. Actual-only / NIL can be reopened safely.
 IF cardinality(issue_ids)>0 THEN RAISE EXCEPTION 'ACTUAL_REOPEN_ISSUE_LINK_REVIEW_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]')) ix WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_REOPEN_ISSUE_LINK_REVIEW_REQUIRED'; END IF;
 FOR rr IN SELECT r.* FROM jsonb_array_elements(old_row->'stockReceipts') x
 JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
 ORDER BY r.material_id,r.brand_id,r.created_at DESC,r.id DESC FOR UPDATE OF r LOOP
   qty:=rr.actual_qty-rr.returned_qty;
   IF qty>0 THEN
    n:=n+1;
    sr:=public.zukait_stock_command(p_session_hash,p_request_id||'-ret-'||n,'RETURN',
      jsonb_build_object('reservationId',rr.id,'quantity',qty,'reason',btrim(p_reason)));
    returns:=returns||jsonb_build_array(sr);
   END IF;
 END LOOP;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 next_row:=old_row||jsonb_build_object('voided',true,'locked',false,'managerReopen',true,'reopenedAt',at_ms,'reopenedBy',a,'reopenedByRole','Manager',
 'reopenReason',btrim(p_reason),'voidedAt',at_ms,'voidedBy',a,'voidedByRole','Manager','voidReason','Superseded by reopening: '||btrim(p_reason),'stockReturnReceipts',coalesce(old_row->'stockReturnReceipts','[]'::jsonb)||returns);
 c:=jsonb_set(c,ARRAY['actuals',idx::text],next_row,false);
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
 'id','actual-reopen-'||p_request_id,'type','ACTUAL_REOPENED','entityId',p_actual_id,
 'by',a,'role','Manager','at',at_ms,'reason',btrim(p_reason),'before',old_row,'after',next_row)));
 committed:=public.zukait_commit_workshop_state_sections(w.revision,jsonb_build_object('consumables',c),ARRAY[]::text[],a,'[]'::jsonb);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state saved,
 jsonb_array_elements(saved.data->'consumables'->'actuals') x WHERE saved.id='main' AND x=next_row)
 THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',next_row,'revision',committed->'revision');
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ACTUAL_REOPEN',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_reopen_atomic(text,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_reopen_atomic(text,text,text,bigint,text) TO service_role;
