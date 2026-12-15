-- Consolidated isolated QA installer; not a production migration.
-- Guard first, then correction, voiding and reopening. Activation remains disabled.
-- Protect existing stock-owned Actual records without blocking price-only corrections.
-- Candidate only: install after the three mutation functions; no automatic deployment.
CREATE OR REPLACE FUNCTION public.zukait_actual_stock_projection(p_row jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object(
 'id',p_row->'id','department',p_row->'department','jobCard',p_row->'jobCard',
 'locked',p_row->'locked','voided',p_row->'voided','nilActual',p_row->'nilActual',
 'managerReopen',p_row->'managerReopen','reopenedAt',p_row->'reopenedAt',
 'stockReceipts',p_row->'stockReceipts','stockReturnReceipts',p_row->'stockReturnReceipts',
 'restoredReservations',p_row->'restoredReservations',
 'lines',COALESCE((SELECT jsonb_agg(x - ARRAY['unitPriceSnapshot','lineCost']::text[] ORDER BY ord)
 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_row->'lines')='array' THEN p_row->'lines' ELSE '[]'::jsonb END) WITH ORDINALITY t(x,ord)),'[]'::jsonb))
$$;
CREATE OR REPLACE FUNCTION public.zukait_guard_painting_actual_state()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o jsonb; n jsonb; ids text[]; old_rows jsonb; new_rows jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN o:=OLD.data->'consumables'; END IF;
 IF TG_OP<>'DELETE' THEN n:=NEW.data->'consumables'; END IF;
 IF o IS DISTINCT FROM n THEN
  IF TG_OP='UPDATE' AND current_setting('zukait.painting_actual_commit',true)=OLD.revision::text||':'||md5(n::text) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT x->>'id') INTO ids FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'actuals')='array' THEN o->'actuals' ELSE '[]'::jsonb END) x
  WHERE x->>'department'='Painting' AND jsonb_typeof(x->'stockReceipts')='array';
  IF ids IS NOT NULL THEN
   SELECT jsonb_agg(public.zukait_actual_stock_projection(x) ORDER BY x->>'id',x) INTO old_rows
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'actuals')='array' THEN o->'actuals' ELSE '[]'::jsonb END) x WHERE x->>'id'=ANY(ids);
   SELECT jsonb_agg(public.zukait_actual_stock_projection(x) ORDER BY x->>'id',x) INTO new_rows
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n->'actuals')='array' THEN n->'actuals' ELSE '[]'::jsonb END) x WHERE x->>'id'=ANY(ids);
   IF old_rows IS DISTINCT FROM new_rows THEN RAISE EXCEPTION 'PAINTING_ACTUAL_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.zukait_commit_painting_actual_section(p_expected_revision bigint,p_changed_by text,p_consumables jsonb,p_restore_issues boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous_scope text:=current_setting('zukait.painting_actual_commit',true); result jsonb;
BEGIN
 PERFORM set_config('zukait.painting_actual_commit',p_expected_revision::text||':'||md5(p_consumables::text),true);
 IF p_restore_issues THEN result:=public.zukait_commit_painting_issue_section(p_expected_revision,p_changed_by,p_consumables);
 ELSE result:=public.zukait_commit_workshop_state_sections(p_expected_revision,jsonb_build_object('consumables',p_consumables),ARRAY[]::text[],p_changed_by,'[]'::jsonb); END IF;
 PERFORM set_config('zukait.painting_actual_commit',coalesce(previous_scope,''),true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_commit_painting_actual_section(bigint,text,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE TRIGGER zz_painting_actual_state_guard BEFORE INSERT OR UPDATE OF data OR DELETE ON public.workshop_state FOR EACH ROW EXECUTE FUNCTION public.zukait_guard_painting_actual_state();
-- Existing creation is intentionally unaffected. The API already blocks legacy creation.
-- This candidate guards changes/deletion of existing stock-owned rows at database level.


-- Package 2.2A.1: isolated correction candidate; existing material pairs only. No automatic activation.
-- Reuses the stock RETURN authority, retains original prices and exact JSONB.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_correct_atomic(
 p_session_hash text,p_request_id text,p_actual_id text,p_expected_revision bigint,
 p_lines jsonb,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; w public.workshop_state%rowtype; c jsonb; old_row jsonb; next_row jsonb;
 prior public.zukait_stock_request_receipts%rowtype; fp text; idx bigint;
 line jsonb; req jsonb; sr jsonb; rr public.zukait_stock_reservations%rowtype;
 target numeric; remaining numeric; qty numeric; original_qty numeric;
 net_qty numeric; n integer:=0; changed boolean:=false;
 next_lines jsonb:='[]'::jsonb; returns jsonb:='[]'::jsonb;
 total numeric:=0; committed jsonb; result jsonb; at_ms bigint;
 additions jsonb:='[]'::jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$'
 OR nullif(btrim(p_actual_id),'') IS NULL OR p_expected_revision IS NULL
 OR length(coalesce(btrim(p_reason),'')) NOT BETWEEN 1 AND 240
 OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE
 jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number'
 OR nullif(x->>'materialId','') IS NULL OR nullif(x->>'brandId','') IS NULL)
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE (x->>'quantity')::numeric<0)
 OR (SELECT count(DISTINCT (x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x)<>jsonb_array_length(p_lines)
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_CORRECTION'; END IF;
 fp:=md5(jsonb_build_object('actual',p_actual_id,'lines',p_lines,'reason',btrim(p_reason))::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ACTUAL_CORRECT' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision<>p_expected_revision THEN RAISE EXCEPTION 'ACTUAL_REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x,ord-1 INTO old_row,idx FROM jsonb_array_elements(c->'actuals') WITH ORDINALITY t(x,ord) WHERE x->>'id'=p_actual_id;
 IF old_row IS NULL OR old_row->>'department' IS DISTINCT FROM 'Painting'
 OR old_row->>'locked' IS DISTINCT FROM 'true' OR old_row->>'voided'='true'
 OR old_row->>'nilActual'='true' OR jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array'
 OR jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'ACTUAL_NOT_CORRECTABLE'; END IF;
 IF jsonb_array_length(old_row->'lines')<>jsonb_array_length(p_lines)
 OR (SELECT count(DISTINCT (x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(old_row->'lines') x)<>jsonb_array_length(p_lines)
 THEN RAISE EXCEPTION 'ACTUAL_PAIR_SET_CHANGE_UNSUPPORTED'; END IF;
 -- Validate receipts against authoritative reservation rows before any stock mutation.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(old_row->'stockReceipts') x
 LEFT JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
 WHERE r.id IS NULL OR r.job_card IS DISTINCT FROM old_row->>'jobCard'
 OR r.material_id IS DISTINCT FROM x->>'materialId' OR r.brand_id IS DISTINCT FROM x->>'brandId'
 OR r.status<>'finalised')
 OR (SELECT count(DISTINCT x->>'reservationId') FROM jsonb_array_elements(old_row->'stockReceipts') x)<>jsonb_array_length(old_row->'stockReceipts')
 THEN RAISE EXCEPTION 'ACTUAL_RECEIPT_IDENTITY_CONFLICT'; END IF;
 FOR line IN SELECT x FROM jsonb_array_elements(old_row->'lines') x ORDER BY x->>'materialId',x->>'brandId' LOOP
  SELECT x INTO req FROM jsonb_array_elements(p_lines) x WHERE x->>'materialId'=line->>'materialId' AND x->>'brandId'=line->>'brandId';
  IF NOT FOUND THEN RAISE EXCEPTION 'ACTUAL_PAIR_SET_CHANGE_UNSUPPORTED'; END IF;
  original_qty:=(line->>'actualQuantity')::numeric; target:=(req->>'quantity')::numeric;
  IF original_qty IS NULL OR (line->>'unitPriceSnapshot') IS NULL
  OR (line->>'unit'='Piece' AND trunc(target)<>target) THEN RAISE EXCEPTION 'INVALID_ACTUAL_QUANTITY'; END IF;
  SELECT coalesce(sum(r.actual_qty-r.returned_qty),0) INTO net_qty
  FROM jsonb_array_elements(old_row->'stockReceipts') x JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
  WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId';
  IF net_qty<>original_qty THEN RAISE EXCEPTION 'ACTUAL_STOCK_BASELINE_CONFLICT'; END IF;
  IF target>original_qty THEN
   -- Never turn a historical correction into a new post-cutoff deduction.
   IF NOT public.zukait_stock_cutoff_eligible(to_timestamp((old_row->>'actualAt')::numeric/1000))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_row->'stockReceipts') x
      JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
      JOIN public.zukait_stock_reservation_lots l ON l.reservation_id=r.id
      WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId'
        AND NOT public.zukait_stock_cutoff_eligible(l.assigned_at))
   THEN RAISE EXCEPTION 'HISTORICAL_ACTUAL_INCREASE_REVIEW_REQUIRED'; END IF;
   n:=n+1;
   sr:=public.zukait_stock_painting_actual_only(p_session_hash,p_request_id||'-inc-'||n,
    old_row->>'jobCard',line->>'materialId',line->>'brandId',target-original_qty);
   additions:=additions||jsonb_build_array(sr);
   changed:=true;
  END IF;
  remaining:=greatest(0,original_qty-target);
  IF remaining>0 THEN changed:=true; END IF;
  FOR rr IN SELECT r.* FROM jsonb_array_elements(old_row->'stockReceipts') x
   JOIN public.zukait_stock_reservations r ON r.id=(x->>'reservationId')::uuid
   WHERE r.material_id=line->>'materialId' AND r.brand_id=line->>'brandId'
   ORDER BY r.created_at DESC,r.id DESC FOR UPDATE OF r LOOP
   EXIT WHEN remaining=0;
   qty:=least(remaining,rr.actual_qty-rr.returned_qty);
   IF qty>0 THEN
    n:=n+1;
    sr:=public.zukait_stock_command(p_session_hash,p_request_id||'-ret-'||n,'RETURN',
      jsonb_build_object('reservationId',rr.id,'quantity',qty,'reason',btrim(p_reason)));
    returns:=returns||jsonb_build_array(sr); remaining:=remaining-qty;
   END IF;
  END LOOP;
  IF remaining<>0 THEN RAISE EXCEPTION 'ACTUAL_STOCK_BASELINE_CONFLICT'; END IF;
  line:=line||jsonb_build_object('actualQuantity',target,'lineCost',round(target*(line->>'unitPriceSnapshot')::numeric,3),
   'overIssued',NOT coalesce((line->>'actualOnly')::boolean,false) AND target>coalesce((line->>'issuedQuantity')::numeric,0));
  next_lines:=next_lines||jsonb_build_array(line); total:=total+(line->>'lineCost')::numeric;
 END LOOP;
 IF NOT changed THEN RAISE EXCEPTION 'NO_QUANTITY_CHANGE'; END IF;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 next_row:=old_row||jsonb_build_object('lines',next_lines,'totalCost',total,'correctedAt',at_ms,'correctedBy',a,
 'correctedByRole','Manager','correctionReason',btrim(p_reason),
 'stockReceipts',old_row->'stockReceipts'||additions,
 'stockReturnReceipts',coalesce(old_row->'stockReturnReceipts','[]'::jsonb)||returns);
 c:=jsonb_set(c,ARRAY['actuals',idx::text],next_row,false);
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
 'id','actual-correct-'||p_request_id,'type','ACTUAL_CORRECTED','entityId',p_actual_id,
 'by',a,'role','Manager','at',at_ms,'reason',btrim(p_reason),'before',old_row,'after',next_row)));
 committed:=public.zukait_commit_painting_actual_section(w.revision,a,c,false);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state saved,
 jsonb_array_elements(saved.data->'consumables'->'actuals') x WHERE saved.id='main' AND x=next_row)
 THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',next_row,'revision',committed->'revision');
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ACTUAL_CORRECT',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_correct_atomic(text,text,text,bigint,jsonb,text) TO service_role;


-- Package 2.2A.2: atomic void candidate; reverse net eligible consumption, retain original record and costs.
-- Reuses the stock RETURN authority, retains original prices and exact JSONB.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_void_atomic(
 p_session_hash text,p_request_id text,p_actual_id text,p_expected_revision bigint,
 p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; w public.workshop_state%rowtype; c jsonb; old_row jsonb; next_row jsonb;
 prior public.zukait_stock_request_receipts%rowtype; fp text; idx bigint;
 line jsonb; p_lines jsonb; sr jsonb; rr public.zukait_stock_reservations%rowtype;
 target numeric; remaining numeric; qty numeric; original_qty numeric;
 net_qty numeric; n integer:=0; changed boolean:=false;
 next_lines jsonb:='[]'::jsonb; returns jsonb:='[]'::jsonb;
 total numeric:=0; committed jsonb; result jsonb; at_ms bigint;
 additions jsonb:='[]'::jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role='Manager';
 IF a IS NULL THEN RAISE EXCEPTION 'MANAGER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,80}$'
 OR nullif(btrim(p_actual_id),'') IS NULL OR p_expected_revision IS NULL
 OR length(coalesce(btrim(p_reason),'')) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'INVALID_ACTUAL_VOID'; END IF;
 fp:=md5(jsonb_build_object('actual',p_actual_id,'reason',btrim(p_reason))::text);
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('zukait-stock:'||p_request_id,0));
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ACTUAL_VOID' OR prior.fingerprint<>fp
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
 next_row:=old_row||jsonb_build_object('voided',true,'voidedAt',at_ms,'voidedBy',a,'voidedByRole','Manager',
 'voidReason',btrim(p_reason),'stockReturnReceipts',coalesce(old_row->'stockReturnReceipts','[]'::jsonb)||returns);
 c:=jsonb_set(c,ARRAY['actuals',idx::text],next_row,false);
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
 'id','actual-void-'||p_request_id,'type','ACTUAL_VOIDED','entityId',p_actual_id,
 'by',a,'role','Manager','at',at_ms,'reason',btrim(p_reason),'before',old_row,'after',next_row)));
 committed:=public.zukait_commit_painting_actual_section(w.revision,a,c,false);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.workshop_state saved,
 jsonb_array_elements(saved.data->'consumables'->'actuals') x WHERE saved.id='main' AND x=next_row)
 THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 result:=jsonb_build_object('ok',true,'receipt',next_row,'revision',committed->'revision');
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ACTUAL_VOID',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_void_atomic(text,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_void_atomic(text,text,text,bigint,text) TO service_role;


-- Package 2.2A.2: isolated reopening candidate. Restore linked issue reservations with original locked lots; preserve superseded finalisation and audited links. No automatic activation.
-- Reuses the stock RETURN authority, retains original prices and exact JSONB.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_reopen_atomic(
 p_session_hash text,p_request_id text,p_actual_id text,p_expected_revision bigint,
 p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; w public.workshop_state%rowtype; c jsonb; old_row jsonb; next_row jsonb;
 prior public.zukait_stock_request_receipts%rowtype; fp text; idx bigint;
 line jsonb; p_lines jsonb; sr jsonb; rr public.zukait_stock_reservations%rowtype;
 target numeric; remaining numeric; qty numeric; original_qty numeric;
 net_qty numeric; n integer:=0; changed boolean:=false;
 next_lines jsonb:='[]'::jsonb; returns jsonb:='[]'::jsonb;
 total numeric:=0; committed jsonb; result jsonb; at_ms bigint;
 issue_ids uuid[]; receipt_ids uuid[]; ir record; lot record; new_res uuid; left_qty numeric; take_qty numeric; eligible_qty numeric; issue_qty numeric; replacement jsonb; links jsonb:='[]'::jsonb; issue_before jsonb; issue_after jsonb; issue_idx bigint; issue_receipts jsonb; actor_name text; issue_audit jsonb:='[]'::jsonb;
BEGIN
 SELECT sc.user_id,sc.display_name INTO a,actor_name FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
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
 -- Every linked issue must have exactly one matching receipt per line.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]')) ix
 WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true'
 AND (jsonb_typeof(ix->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(ix->'lines')<>jsonb_array_length(ix->'stockReceipts')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(ix->'stockReceipts') rx WHERE
 (SELECT count(*) FROM jsonb_array_elements(ix->'lines') lx WHERE lx->>'materialId'=rx->>'materialId' AND lx->>'brandId'=rx->>'brandId')<>1)))
 THEN RAISE EXCEPTION 'ACTUAL_REOPEN_ISSUE_LINK_REVIEW_REQUIRED'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(coalesce(c->'issues','[]')) ix
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ix->'stockReceipts')='array' THEN ix->'stockReceipts' ELSE '[]'::jsonb END) rx
 WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true')<>cardinality(issue_ids)
 THEN RAISE EXCEPTION 'ACTUAL_REOPEN_DUPLICATE_ISSUE_LINK'; END IF;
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
 -- Create fresh reservation rows from the original issue quantities and original FIFO lots.
 -- Historical finalized rows and movements stay immutable except for standard RETURN credits.
 FOR ir IN SELECT ix, ord-1 AS idx FROM jsonb_array_elements(coalesce(c->'issues','[]')) WITH ORDINALITY t(ix,ord)
 WHERE ix->>'department'='Painting' AND ix->>'jobCard'=old_row->>'jobCard' AND ix->>'voided' IS DISTINCT FROM 'true'
 ORDER BY ix->>'id' LOOP
  issue_before:=ir.ix; issue_receipts:='[]'::jsonb;
  FOR replacement IN SELECT x FROM jsonb_array_elements(issue_before->'stockReceipts') x ORDER BY x->>'materialId',x->>'brandId' LOOP
   SELECT * INTO STRICT rr FROM public.zukait_stock_reservations WHERE id=(replacement->>'reservationId')::uuid FOR UPDATE;
   SELECT (x->>'quantity')::numeric INTO STRICT issue_qty FROM jsonb_array_elements(issue_before->'lines') x
   WHERE x->>'materialId'=rr.material_id AND x->>'brandId'=rr.brand_id;
   IF issue_qty IS NULL OR issue_qty<=0 OR round(issue_qty,4)<>issue_qty OR rr.job_card IS DISTINCT FROM old_row->>'jobCard'
   OR rr.status<>'finalised' OR rr.actual_qty<>rr.returned_qty THEN RAISE EXCEPTION 'ACTUAL_REOPEN_ISSUE_BASELINE_CONFLICT'; END IF;
   PERFORM 1 FROM public.zukait_stock_balances WHERE material_id=rr.material_id AND brand_id=rr.brand_id FOR UPDATE;
   INSERT INTO public.zukait_stock_reservations(material_id,brand_id,job_card,reserved_qty,created_by)
   VALUES(rr.material_id,rr.brand_id,rr.job_card,issue_qty,a) RETURNING id INTO new_res;
   left_qty:=issue_qty; eligible_qty:=0;
   FOR lot IN SELECT * FROM public.zukait_stock_reservation_lots WHERE reservation_id=rr.id ORDER BY assigned_at ASC NULLS FIRST,id LOOP
    EXIT WHEN left_qty=0;
    take_qty:=least(left_qty,lot.quantity);
    INSERT INTO public.zukait_stock_reservation_lots(reservation_id,quantity,unit_cost,assigned_at)
    VALUES(new_res,take_qty,lot.unit_cost,lot.assigned_at);
    IF public.zukait_stock_cutoff_eligible(lot.assigned_at) THEN eligible_qty:=eligible_qty+take_qty; END IF;
    left_qty:=left_qty-take_qty;
   END LOOP;
   IF left_qty<>0 THEN RAISE EXCEPTION 'ACTUAL_REOPEN_LOT_BALANCE_MISMATCH'; END IF;
   UPDATE public.zukait_stock_balances SET reserved=reserved+eligible_qty,updated_at=now()
   WHERE material_id=rr.material_id AND brand_id=rr.brand_id;
   n:=n+1;
   INSERT INTO public.zukait_stock_movements(material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,job_card,reservation_id,actor_id,request_id,note)
   VALUES(rr.material_id,rr.brand_id,'RESERVE',0,eligible_qty,0,rr.job_card,new_res,a,p_request_id||'-restore-'||n,'Restore original issue reservation on Actual reopening');
   issue_receipts:=issue_receipts||jsonb_build_array(replacement||jsonb_build_object('reservationId',new_res,'restoredFromReservationId',rr.id));
   links:=links||jsonb_build_array(jsonb_build_object('issueId',issue_before->>'id','oldReservationId',rr.id,'newReservationId',new_res,'quantity',issue_qty,'eligibleQuantity',eligible_qty));
  END LOOP;
  issue_after:=issue_before||jsonb_build_object('stockReceipts',issue_receipts);
  c:=jsonb_set(c,ARRAY['issues',ir.idx::text],issue_after,false);
  issue_audit:=issue_audit||jsonb_build_array(jsonb_build_object('id','actual-reopen-issue-'||p_request_id||'-'||ir.idx,'type','ISSUE_RESERVATION_RESTORED','entityId',issue_before->>'id','jobCard',old_row->>'jobCard','by',a,'at',floor(extract(epoch from clock_timestamp())*1000)::bigint,'reason',btrim(p_reason),'before',issue_before,'after',issue_after));
 END LOOP;
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 next_row:=old_row||jsonb_build_object('voided',true,'locked',false,'managerReopen',true,'reopenedAt',at_ms,'reopenedBy',a,'reopenedByRole','Manager',
 'reopenReason',btrim(p_reason),'voidedAt',at_ms,'voidedBy',a,'voidedByRole','Manager','voidReason','Superseded by reopening: '||btrim(p_reason),'stockReturnReceipts',coalesce(old_row->'stockReturnReceipts','[]'::jsonb)||returns,'restoredReservations',links);
 c:=jsonb_set(c,ARRAY['actuals',idx::text],next_row,false);
 c:=jsonb_set(c,'{audit}',coalesce(c->'audit','[]'::jsonb)||issue_audit||jsonb_build_array(jsonb_build_object(
 'id','actual-reopen-'||p_request_id,'type','ACTUAL_REOPENED','entityId',p_actual_id,
 'by',a,'role','Manager','at',at_ms,'reason',btrim(p_reason),'before',old_row,'after',next_row)));
 committed:=public.zukait_commit_painting_actual_section(w.revision,a,c,true);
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
