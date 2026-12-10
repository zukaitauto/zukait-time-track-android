-- QA candidate: atomic Painting issue + stock reservation + existing section commit.
CREATE OR REPLACE FUNCTION public.zukait_stock_painting_issue_atomic(p_session_hash text,p_request_id text,p_job_card text,p_lines jsonb,p_row jsonb,p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a text; w public.workshop_state%rowtype; c jsonb; old jsonb; row_data jsonb; receipts jsonb; result jsonb; j jsonb; k text:=coalesce(p_row->>'type','issued');
BEGIN
 SELECT sc.user_id INTO a FROM public.staff_sessions ss JOIN public.staff_credentials sc ON sc.user_id=ss.user_id WHERE ss.token_hash=p_session_hash AND ss.revoked_at IS NULL AND sc.active AND NOT coalesce(sc.must_change,false) AND sc.role IN ('Manager','Supervisor');
 IF a IS NULL THEN RAISE EXCEPTION 'STOCK_FORBIDDEN' USING errcode='42501'; END IF;
 IF k NOT IN ('issued','additional') THEN RAISE EXCEPTION 'INVALID_ISSUE_TYPE'; END IF;
 IF p_request_id IS NULL OR p_request_id !~ '^[a-zA-Z0-9-]{16,100}$' OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 OR jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_ISSUE'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zukait-painting-issue:'||p_request_id,0));
 SELECT * INTO w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 c:=case when jsonb_typeof(w.data->'consumables')='object' then w.data->'consumables' else '{}'::jsonb end;
 SELECT x INTO old FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x WHERE x->>'clientRequestId'=p_request_id;
 IF FOUND THEN
 IF old->>'createdBy' IS DISTINCT FROM a OR old->>'requestFingerprint' IS DISTINCT FROM p_row->>'requestFingerprint' OR old->>'jobCard' IS DISTINCT FROM p_job_card OR old->>'type' IS DISTINCT FROM k OR old->'lines' IS DISTINCT FROM p_row->'lines' THEN RAISE EXCEPTION 'REQUEST_CONFLICT'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',old,'revision',w.revision,'replayed',true);
 END IF;
 IF w.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'ISSUE_REVISION_CONFLICT' USING errcode='40001'; END IF;
 SELECT x INTO j FROM jsonb_array_elements(coalesce(w.data->'jobs','[]'::jsonb)) x WHERE upper(x->>'no')=upper(p_job_card);
 IF j IS NULL OR upper(coalesce(j->>'status','')) IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED') OR j->>'deleted'='true' OR j->>'archived'='true' OR j->>'cancelled'='true' OR j->>'delivered'='true' THEN RAISE EXCEPTION 'JOB_CARD_INELIGIBLE'; END IF;
 IF (k='issued' AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'issues','[]'::jsonb)) x WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'type'='issued' AND x->>'voided' IS DISTINCT FROM 'true')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c->'actuals','[]'::jsonb)) x WHERE x->>'jobCard'=p_job_card AND x->>'department'='Painting' AND x->>'locked'='true' AND x->>'voided' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'ISSUE_ALREADY_FINISHED'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE x ? 'reservationId' OR NOT EXISTS(SELECT 1 FROM public.zukait_stock_material_keys m WHERE m.material_id=x->>'materialId' AND m.active AND m.department IN ('Painting','Both'))) THEN RAISE EXCEPTION 'INVALID_PAINTING_MATERIAL'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_lines))<>(SELECT count(DISTINCT jsonb_build_array(x->>'materialId',x->>'brandId')) FROM jsonb_array_elements(p_lines) x) THEN RAISE EXCEPTION 'DUPLICATE_MATERIAL_BRAND'; END IF;
 IF p_row->'lines' IS DISTINCT FROM p_lines THEN RAISE EXCEPTION 'ISSUE_LINES_MISMATCH'; END IF;
 receipts:=public.zukait_stock_painting_reserve_batch(p_session_hash,p_request_id,p_job_card,p_lines);
 row_data:=p_row||jsonb_build_object('id',k||'-'||p_request_id,'clientRequestId',p_request_id,'jobCard',p_job_card,'department','Painting','type',k,'locked',true,'createdBy',a,'createdAt',floor(extract(epoch from now())*1000),'stockReceipts',receipts);
 result:=public.zukait_commit_workshop_state_sections(p_expected_revision=>w.revision,p_changed_by=>a,p_live=>'[]'::jsonb,p_sections=>jsonb_build_object('consumables',c||jsonb_build_object('issues',coalesce(c->'issues','[]'::jsonb)||jsonb_build_array(row_data))),p_removed=>ARRAY[]::text[]);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'ISSUE_COMMIT_UNCONFIRMED'; END IF;
 RETURN jsonb_build_object('ok',true,'receipt',row_data,'revision',result->'revision');
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint) TO service_role;
