-- NS2 Task 3.3: historical Painting compatibility and legacy guard.
-- Historical allowlist intentionally empty until independently verified.
-- Historical compatibility candidate; install only with legacy guard in Task 3.3.3.
-- Explicit server-maintained allowlist; no automatic trust of receipt-free rows.
CREATE TABLE IF NOT EXISTS public.zukait_painting_historical_issues (
 issue_id text PRIMARY KEY,
 row_snapshot jsonb NOT NULL,
 CHECK (row_snapshot->>'id'=issue_id AND row_snapshot->>'department'='Painting' AND NOT (row_snapshot ? 'stockReceipts'))
);
ALTER TABLE public.zukait_painting_historical_issues ADD COLUMN IF NOT EXISTS original_snapshot jsonb;
CREATE OR REPLACE FUNCTION public.zukait_preserve_historical_painting_baseline() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN NEW.original_snapshot:=NEW.row_snapshot;
 ELSIF NEW.original_snapshot IS DISTINCT FROM OLD.original_snapshot THEN RAISE EXCEPTION 'HISTORICAL_BASELINE_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER preserve_historical_painting_baseline BEFORE INSERT OR UPDATE ON public.zukait_painting_historical_issues FOR EACH ROW EXECUTE FUNCTION public.zukait_preserve_historical_painting_baseline();
ALTER TABLE public.zukait_painting_historical_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zukait_painting_historical_issues FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_correct_atomic(
 p_session_hash text,p_request_id text,p_issue_id text,p_lines jsonb,p_reason text,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; actor_role text; actor_name text; w public.workshop_state%rowtype;
 prior public.zukait_stock_request_receipts%rowtype; fp text;
 c jsonb; old_row jsonb; new_row jsonb; j jsonb; l jsonb; patch jsonb;
 receipt jsonb; stock_result jsonb; res public.zukait_stock_reservations%rowtype;
 new_lines jsonb:='[]'; changes jsonb:='[]'; issues jsonb; audit jsonb;
 committed jsonb; result jsonb; q numeric; n integer:=0; at_ms bigint;
 historical boolean:=false;
 reason text:=trim(coalesce(p_reason,''));
BEGIN
 SELECT sc.user_id,sc.role,sc.display_name INTO a,actor_role,actor_name
 FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active
 AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$'
 OR nullif(trim(p_issue_id),'') IS NULL OR length(reason) NOT BETWEEN 1 AND 240
 OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_ISSUE_CORRECTION'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_ISSUE_CORRECTION'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE
 jsonb_typeof(x) IS DISTINCT FROM 'object' OR nullif(x->>'materialId','') IS NULL
 OR nullif(x->>'brandId','') IS NULL OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number'
 OR (x-'materialId'-'brandId'-'quantity') <> '{}'::jsonb)
 OR (SELECT count(*) FROM jsonb_array_elements(p_lines)) <>
 (SELECT count(DISTINCT jsonb_build_array(x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x)
 THEN RAISE EXCEPTION 'INVALID_CORRECTION_LINES'; END IF;
 -- Match issue/Actual transaction lock order: workshop first, then stock.
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WORKSHOP_NOT_FOUND'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-stock:'||p_request_id,0));
 fp:=md5(jsonb_build_object('action','PAINTING_ISSUE_CORRECT','issue',p_issue_id,'lines',p_lines,'reason',reason)::text);
 SELECT * INTO prior FROM public.zukait_stock_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.actor_id<>a OR prior.action<>'PAINTING_ISSUE_CORRECT' OR prior.fingerprint<>fp
  THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 c:=w.data->'consumables';
 SELECT x INTO STRICT old_row FROM jsonb_array_elements(coalesce(c->'issues','[]')) x WHERE x->>'id'=p_issue_id;
 historical:=NOT (old_row ? 'stockReceipts') AND EXISTS(SELECT 1 FROM public.zukait_painting_historical_issues h WHERE h.issue_id=p_issue_id AND h.row_snapshot=old_row);
 IF old_row->>'department' IS DISTINCT FROM 'Painting' OR coalesce(old_row->>'type','') NOT IN ('issued','additional')
 OR old_row->>'voided'='true' OR old_row->>'locked' IS DISTINCT FROM 'true'
 OR (NOT historical AND jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array')
 THEN RAISE EXCEPTION 'ISSUE_NOT_CORRECTABLE'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]')) x WHERE upper(x->>'no')=upper(old_row->>'jobCard');
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true'
 THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF historical AND EXISTS(SELECT 1 FROM public.zukait_stock_reservations z WHERE z.job_card=upper(old_row->>'jobCard') AND z.status='reserved') THEN
  RAISE EXCEPTION 'HISTORICAL_RESERVATION_RECONCILIATION_REQUIRED';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]')) x
 WHERE upper(x->>'jobCard')=upper(old_row->>'jobCard') AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS'; END IF;
 -- Only existing pairs may be corrected; no new reservation or repricing.
 IF (NOT historical AND jsonb_array_length(old_row->'lines')<>jsonb_array_length(old_row->'stockReceipts'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(old_row->'lines') y WHERE y->>'materialId'=x->>'materialId' AND y->>'brandId'=x->>'brandId'))
 THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
 FOR patch IN SELECT value FROM jsonb_array_elements(p_lines) ORDER BY value->>'materialId',value->>'brandId' LOOP
  SELECT x INTO STRICT l FROM jsonb_array_elements(old_row->'lines') x
  WHERE x->>'materialId'=patch->>'materialId' AND x->>'brandId'=patch->>'brandId';
  IF historical THEN
   q:=(patch->>'quantity')::numeric;
   IF q<=0 OR round(q,4)<>q OR (l->>'unit'='Piece' AND trunc(q)<>q) THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
   IF q IS DISTINCT FROM (l->>'quantity')::numeric THEN n:=n+1; END IF;
   CONTINUE;
  END IF;
  SELECT x INTO STRICT receipt FROM jsonb_array_elements(old_row->'stockReceipts') x
  WHERE x->>'materialId'=patch->>'materialId' AND x->>'brandId'=patch->>'brandId';
  SELECT * INTO STRICT res FROM public.zukait_stock_reservations WHERE id=(receipt->>'reservationId')::uuid FOR UPDATE;
  IF res.job_card IS DISTINCT FROM upper(old_row->>'jobCard') OR res.material_id IS DISTINCT FROM l->>'materialId'
  OR res.brand_id IS DISTINCT FROM l->>'brandId' OR res.status<>'reserved'
  OR res.reserved_qty IS DISTINCT FROM (l->>'quantity')::numeric
  THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
  q:=(patch->>'quantity')::numeric;
  IF q<=0 OR round(q,4)<>q OR (l->>'unit'='Piece' AND trunc(q)<>q)
  THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
  IF q<>res.reserved_qty THEN
   n:=n+1;
   stock_result:=public.zukait_stock_command(p_session_hash,p_request_id||'-correct-'||n,'CHANGE',
    jsonb_build_object('reservationId',res.id,'quantity',q,'reason',reason));
   IF stock_result->>'reservationId' IS DISTINCT FROM res.id::text THEN RAISE EXCEPTION 'STOCK_CHANGE_UNCONFIRMED'; END IF;
   changes:=changes||jsonb_build_array(stock_result);
  END IF;
 END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'NO_QUANTITY_CHANGE'; END IF;
 SELECT jsonb_agg(CASE WHEN p.value IS NULL THEN t.value ELSE t.value||jsonb_build_object('quantity',p.value->'quantity') END ORDER BY t.pos)
 INTO new_lines FROM jsonb_array_elements(old_row->'lines') WITH ORDINALITY t(value,pos)
 LEFT JOIN jsonb_array_elements(p_lines) p(value) ON p.value->>'materialId'=t.value->>'materialId' AND p.value->>'brandId'=t.value->>'brandId';
 at_ms:=floor(extract(epoch from now())*1000);
 new_row:=old_row||jsonb_build_object('lines',new_lines,'correctedAt',at_ms,'correctedBy',a,
 'correctedByName',coalesce(actor_name,a),'correctedByRole',actor_role,'correctionReason',reason);
 SELECT jsonb_agg(CASE WHEN x.value->>'id'=p_issue_id THEN new_row ELSE x.value END ORDER BY x.pos)
 INTO issues FROM jsonb_array_elements(c->'issues') WITH ORDINALITY x(value,pos);
 audit:=jsonb_build_object('id','issue-correction-'||p_request_id,'type','ISSUE_CORRECTED','entityId',p_issue_id,
 'entityType',old_row->>'type','jobCard',old_row->>'jobCard','by',a,'at',at_ms,'reason',reason,
 'before',old_row,'after',new_row,'stockChanges',changes);
 committed:=public.zukait_commit_painting_issue_section(w.revision,a,c||jsonb_build_object('issues',issues,
 'audit',coalesce(c->'audit','[]')||jsonb_build_array(audit)));
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
 SELECT 1 FROM public.workshop_state s WHERE s.id='main' AND s.data->'consumables'->'issues'=issues
 AND s.data->'consumables'->'audit' @> jsonb_build_array(audit))
 THEN RAISE EXCEPTION 'ISSUE_CORRECTION_COMMIT_UNCONFIRMED'; END IF;
 IF historical THEN UPDATE public.zukait_painting_historical_issues SET row_snapshot=new_row WHERE issue_id=p_issue_id AND row_snapshot=old_row; IF NOT FOUND THEN RAISE EXCEPTION 'HISTORICAL_SNAPSHOT_CONFLICT'; END IF; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','stockChanges',changes);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ISSUE_CORRECT',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint) TO service_role;

-- Painting issue cancel atomic.
-- QA candidate: atomic Painting assignment cancellation.
-- Install only with the NS2 stock command and section commit dependencies.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_cancel_atomic(
 p_session_hash text,p_request_id text,p_issue_id text,p_reason text,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a text; actor_role text; actor_name text; w public.workshop_state%rowtype;
 prior public.zukait_stock_request_receipts%rowtype; fp text;
 c jsonb; old_row jsonb; new_row jsonb; j jsonb; l jsonb; patch jsonb;
 receipt jsonb; stock_result jsonb; res public.zukait_stock_reservations%rowtype;
 new_lines jsonb:='[]'; changes jsonb:='[]'; issues jsonb; audit jsonb;
 committed jsonb; result jsonb; q numeric; n integer:=0; at_ms bigint;
 historical boolean:=false;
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
 historical:=NOT (old_row ? 'stockReceipts') AND EXISTS(SELECT 1 FROM public.zukait_painting_historical_issues h WHERE h.issue_id=p_issue_id AND h.row_snapshot=old_row);
 IF old_row->>'department' IS DISTINCT FROM 'Painting' OR coalesce(old_row->>'type','') NOT IN ('issued','additional')
 OR old_row->>'voided'='true' OR old_row->>'locked' IS DISTINCT FROM 'true'
 OR (NOT historical AND jsonb_typeof(old_row->'stockReceipts') IS DISTINCT FROM 'array')
 THEN RAISE EXCEPTION 'ISSUE_NOT_CANCELLABLE'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]')) x WHERE upper(x->>'no')=upper(old_row->>'jobCard');
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true'
 THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF historical AND EXISTS(SELECT 1 FROM public.zukait_stock_reservations z WHERE z.job_card=upper(old_row->>'jobCard') AND z.status='reserved') THEN
  RAISE EXCEPTION 'HISTORICAL_RESERVATION_RECONCILIATION_REQUIRED';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]')) x
 WHERE upper(x->>'jobCard')=upper(old_row->>'jobCard') AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS'; END IF;
 IF jsonb_typeof(old_row->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(old_row->'lines') NOT BETWEEN 1 AND 100 OR (NOT historical AND jsonb_array_length(old_row->'lines')<>jsonb_array_length(old_row->'stockReceipts')) THEN RAISE EXCEPTION 'RESERVATION_IDENTITY_MISMATCH'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(old_row->'lines') ORDER BY value->>'materialId',value->>'brandId' LOOP
  IF historical THEN CONTINUE; END IF;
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
 committed:=public.zukait_commit_painting_issue_section(w.revision,a,c||jsonb_build_object('issues',issues,
 'audit',coalesce(c->'audit','[]')||jsonb_build_array(audit)));
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
 SELECT 1 FROM public.workshop_state s WHERE s.id='main' AND s.data->'consumables'->'issues'=issues
 AND s.data->'consumables'->'audit' @> jsonb_build_array(audit))
 THEN RAISE EXCEPTION 'ISSUE_CANCELLATION_COMMIT_UNCONFIRMED'; END IF;
 IF historical THEN UPDATE public.zukait_painting_historical_issues SET row_snapshot=new_row WHERE issue_id=p_issue_id AND row_snapshot=old_row; IF NOT FOUND THEN RAISE EXCEPTION 'HISTORICAL_SNAPSHOT_CONFLICT'; END IF; END IF;
 result:=jsonb_build_object('ok',true,'receipt',new_row,'revision',committed->'revision','stockChanges',changes);
 INSERT INTO public.zukait_stock_request_receipts(request_id,actor_id,action,fingerprint,result)
 VALUES(p_request_id,a,'PAINTING_ISSUE_CANCEL',fp,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint) TO service_role;


-- Task 3.3.3: protect all Painting issue rows, including receipt-free historical rows.
-- Install together with historical compatibility candidate; existing trigger remains attached.
CREATE OR REPLACE FUNCTION public.zukait_guard_painting_issue_state()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 old_section jsonb;
 new_section jsonb;
 old_issues jsonb;
 new_issues jsonb;
 protected_ids text[];
 old_rows jsonb;
 new_rows jsonb;
 old_audit jsonb;
 new_audit jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN old_section:=OLD.data->'consumables'; END IF;
 IF TG_OP<>'DELETE' THEN new_section:=NEW.data->'consumables'; END IF;
 IF old_section IS DISTINCT FROM new_section THEN
  -- The atomic commit helper scopes this authorization to the exact payload and revision.
  IF TG_OP='UPDATE' AND current_setting('zukait.painting_issue_commit',true)
   = OLD.revision::text||':'||md5(new_section::text) THEN
   RETURN NEW;
  END IF;
  old_issues:=CASE WHEN jsonb_typeof(old_section->'issues')='array' THEN old_section->'issues' ELSE '[]'::jsonb END;
  new_issues:=CASE WHEN jsonb_typeof(new_section->'issues')='array' THEN new_section->'issues' ELSE '[]'::jsonb END;
  SELECT array_agg(DISTINCT x->>'id') INTO protected_ids
  FROM jsonb_array_elements(old_issues||new_issues) x
  WHERE x->>'department'='Painting';
  IF protected_ids IS NOT NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(old_issues||new_issues) x WHERE x->>'department'='Painting') THEN
   -- Include every occurrence of an owned ID, even a duplicate stripped of stockReceipts.
   SELECT jsonb_agg(x ORDER BY x) INTO old_rows FROM jsonb_array_elements(old_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting');
   SELECT jsonb_agg(x ORDER BY x) INTO new_rows FROM jsonb_array_elements(new_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting');
   IF old_rows IS DISTINCT FROM new_rows THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
   SELECT jsonb_agg(x ORDER BY n) INTO old_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(old_section->'audit')='array' THEN old_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   SELECT jsonb_agg(x ORDER BY n) INTO new_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(new_section->'audit')='array' THEN new_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   IF old_audit IS DISTINCT FROM new_audit THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.zukait_guard_painting_issue_state() FROM PUBLIC,anon,authenticated;


-- Historical Actual reconciliation candidate: allowlist must contain only verified previously accounted quantities.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_actual_atomic(
 p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_nil boolean,p_row jsonb,p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; existing jsonb; j jsonb; row_data jsonb; stock jsonb; committed jsonb; stock_lines jsonb;
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id
 WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 c:=case when jsonb_typeof(w.data->'consumables')='object' then w.data->'consumables' else '{}'::jsonb end;
 IF jsonb_typeof(c->'actuals') IS DISTINCT FROM 'array' THEN c:=jsonb_set(c,'{actuals}','[]'::jsonb); END IF;
 SELECT x INTO existing FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x WHERE x->>'clientRequestId'=p_request_id;
 IF FOUND THEN
  IF existing->>'createdBy' IS DISTINCT FROM a OR existing->>'jobCard' IS DISTINCT FROM p_job_card
    OR existing->>'requestFingerprint' IS DISTINCT FROM p_row->>'requestFingerprint' THEN
   RAISE EXCEPTION 'REQUEST_ID_CONFLICT' USING errcode='23505';
  END IF;
  RETURN jsonb_build_object('ok',true,'receipt',existing,'revision',w.revision,'replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ACTUAL_REVISION_CONFLICT' USING errcode='40001'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]'::jsonb)) x WHERE x->>'no'=p_job_card;
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
    OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true' THEN
  RAISE EXCEPTION 'JOB_CARD_INELIGIBLE';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x
   WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'voided' IS DISTINCT FROM 'true') THEN
  RAISE EXCEPTION 'ACTUAL_RECORD_EXISTS';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(w.data->'pendingMaterialNil','[]'::jsonb)) x
   WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'kind'='consumables' AND x->>'active'='true') THEN
  RAISE EXCEPTION 'MATERIAL_NIL_ALREADY_MARKED';
 END IF;
 IF jsonb_typeof(p_row) IS DISTINCT FROM 'object' OR nullif(p_row->>'requestFingerprint','') IS NULL
 OR (SELECT coalesce(jsonb_agg(jsonb_build_object('materialId',x->'materialId','brandId',x->'brandId',
   'actualQuantity',x->'actualQuantity') ORDER BY position),'[]'::jsonb)
   FROM jsonb_array_elements(p_row->'lines') WITH ORDINALITY t(x,position)) IS DISTINCT FROM p_lines THEN
  RAISE EXCEPTION 'ACTUAL_LINES_MISMATCH';
 END IF;
 -- Only exact, server-verified historical snapshots qualify for the deduction offset.
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x
 WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'department'='Painting'
 AND x->>'voided' IS DISTINCT FROM 'true'
 AND x->>'type' IN ('issued','additional')
 AND jsonb_typeof(x->'stockReceipts') IS DISTINCT FROM 'array'
 AND NOT EXISTS (SELECT 1 FROM public.zukait_painting_historical_issues h WHERE h.issue_id=x->>'id' AND h.row_snapshot=x)) THEN
  RAISE EXCEPTION 'HISTORICAL_ACTUAL_RECONCILIATION_REQUIRED';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE jsonb_typeof(x->'actualQuantity') IS DISTINCT FROM 'number' OR (x->>'actualQuantity')::numeric<0 OR (p_nil AND (x->>'actualQuantity')::numeric<>0)) THEN RAISE EXCEPTION 'INVALID_ACTUAL_LINE'; END IF;
 SELECT coalesce(jsonb_agg(l.value||jsonb_build_object('actualQuantity',greatest(0,(l.value->>'actualQuantity')::numeric-coalesce((
 SELECT sum((v->>'quantity')::numeric)
 FROM jsonb_array_elements(coalesce(c->'issues','[]')) x
 JOIN public.zukait_painting_historical_issues h ON h.issue_id=x->>'id' AND h.row_snapshot=x
 CROSS JOIN LATERAL jsonb_array_elements(h.original_snapshot->'lines') v
 WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'department'='Painting' AND x->>'voided' IS DISTINCT FROM 'true'
 AND x->>'type' IN ('issued','additional') AND v->>'materialId'=l.value->>'materialId' AND v->>'brandId'=l.value->>'brandId'
 ),0))) ORDER BY l.pos),'[]') INTO stock_lines
 FROM jsonb_array_elements(p_lines) WITH ORDINALITY l(value,pos);
 stock:=public.zukait_stock_painting_actual_batch(p_session_hash,p_request_id,p_job_card,stock_lines,p_nil);
 row_data:=p_row||jsonb_build_object('id','actual-'||p_request_id,'clientRequestId',p_request_id,'jobCard',p_job_card,
  'department','Painting','locked',true,'createdBy',a,'nilActual',p_nil,'stockReceipts',stock);
 committed:=public.zukait_commit_workshop_state_sections(p_expected_revision=>w.revision,p_changed_by=>a,
  p_live=>'[]'::jsonb,p_sections=>jsonb_build_object('consumables',c||jsonb_build_object('actuals',
    coalesce(c->'actuals','[]'::jsonb)||jsonb_build_array(row_data))),p_removed=>ARRAY[]::text[]);
 IF committed->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
  SELECT FROM public.workshop_state saved,
    jsonb_array_elements(saved.data->'consumables'->'actuals') actual
  WHERE saved.id='main' AND actual=row_data
 ) THEN RAISE EXCEPTION 'ACTUAL_COMMIT_UNCONFIRMED'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',row_data,'revision',committed->'revision');
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint) TO service_role;
