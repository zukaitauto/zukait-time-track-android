-- Run only on isolated QA. This subtransaction rolls back all synthetic fixtures.
DO $qa$
DECLARE
  actor text:='ns2-qa-'||gen_random_uuid();
  token text:=gen_random_uuid()::text;
  material text:=actor;
  brand text:=actor;
  job text;
  nil_job text;
  jobs text[];
  request text:=gen_random_uuid()::text;
  fail_request text:=gen_random_uuid()::text;
  nil_request text:=gen_random_uuid()::text;
  w public.workshop_state%rowtype;
  revision bigint;
  lines jsonb;
  row_data jsonb;
  receipt jsonb;
  counts bigint[];
BEGIN
 BEGIN
  SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
  INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
  VALUES(actor,'NS2 rollback QA','Manager','QA','!','!',true,false);
  INSERT INTO public.staff_sessions(user_id,token_hash) VALUES(actor,token);
  INSERT INTO public.zukait_stock_material_keys(material_id,unit,department) VALUES(material,'Liter','Painting');
  INSERT INTO public.zukait_stock_brand_keys(brand_id) VALUES(brand);
  INSERT INTO public.zukait_stock_balances(material_id,brand_id,unit,physical,reserved,stock_value)
  VALUES(material,brand,'Liter',10,0,50);
  SELECT array_agg(candidate.no ORDER BY candidate.no) INTO jobs FROM (
   SELECT j->>'no' no FROM jsonb_array_elements(w.data->'jobs') j
   WHERE (j->>'no' ILIKE 'qa%' OR j->>'vehicle' ILIKE '%synthetic%' OR j->>'vehicle' ILIKE '%QA%')
     AND length(j->>'no') BETWEEN 1 AND 36 AND upper(j->>'no')<>'ID001'
     AND upper(coalesce(j->>'status','')) NOT IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
     AND NOT (j @> '{"deleted":true}' OR j @> '{"archived":true}' OR j @> '{"cancelled":true}' OR j @> '{"delivered":true}')
     AND NOT EXISTS(SELECT FROM jsonb_array_elements(coalesce(w.data->'consumables'->'actuals','[]')) a
       WHERE a->>'jobCard'=j->>'no' AND a->>'department'='Painting' AND a->>'voided' IS DISTINCT FROM 'true')
     AND NOT EXISTS(SELECT FROM jsonb_array_elements(coalesce(w.data->'pendingMaterialNil','[]')) m
       WHERE m->>'jobCard'=j->>'no' AND m->>'kind'='consumables' AND m->>'active'='true')
     AND NOT EXISTS(SELECT FROM public.zukait_stock_reservations r WHERE r.job_card=upper(j->>'no'))
   ORDER BY 1 LIMIT 2
  ) candidate;
  IF coalesce(cardinality(jobs),0)<>2 THEN RAISE EXCEPTION 'two eligible synthetic QA Job Cards required'; END IF;
  job:=jobs[1]; nil_job:=jobs[2]; revision:=w.revision;

  CREATE FUNCTION pg_temp.ns2_fail_after_stock() RETURNS trigger LANGUAGE plpgsql AS $failure$
  BEGIN RAISE EXCEPTION 'NS2_AFTER_STOCK_TEST_FAILURE'; END $failure$;
  CREATE TRIGGER ns2_test_failure AFTER UPDATE ON public.workshop_state
    FOR EACH ROW EXECUTE FUNCTION pg_temp.ns2_fail_after_stock();
  lines:=jsonb_build_array(jsonb_build_object('materialId',material,'brandId',brand,'actualQuantity',2));
  row_data:=jsonb_build_object('requestFingerprint','qa-actual','lines',lines,'totalCost',10,'actualAt',1733000000000);
  BEGIN
   PERFORM public.zukait_stock_painting_actual_atomic(token,fail_request,job,lines,false,row_data,revision);
   RAISE EXCEPTION 'expected forced failure after stock movement';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'NS2_AFTER_STOCK_TEST_FAILURE' THEN RAISE; END IF;
  END;
  DROP TRIGGER ns2_test_failure ON public.workshop_state;
  SELECT ARRAY[
   (SELECT count(*) FROM public.zukait_stock_request_receipts WHERE request_id LIKE fail_request||'%'),
   (SELECT count(*) FROM public.zukait_stock_reservations WHERE job_card=job),
   (SELECT count(*) FROM public.workshop_state s,jsonb_array_elements(coalesce(s.data->'consumables'->'actuals','[]')) a WHERE s.id='main' AND a->>'jobCard'=job)
  ] INTO counts;
  IF counts<>ARRAY[0,0,0]::bigint[] OR NOT EXISTS(SELECT FROM public.zukait_stock_balances
    WHERE material_id=material AND brand_id=brand AND physical=10 AND stock_value=50 AND reserved=0) THEN
   RAISE EXCEPTION 'stock or workshop change survived rollback';
  END IF;
  receipt:=public.zukait_stock_painting_actual_atomic(token,request,job,lines,false,row_data,revision);
  IF receipt->>'ok' IS DISTINCT FROM 'true' OR receipt->'receipt'->>'totalCost' IS DISTINCT FROM '10' OR
     NOT EXISTS(SELECT FROM public.zukait_stock_balances WHERE material_id=material AND brand_id=brand
       AND physical=8 AND stock_value=40 AND reserved=0) THEN RAISE EXCEPTION 'Actual commit or valuation failed'; END IF;
  IF public.zukait_stock_painting_actual_atomic(token,request,job,lines,false,row_data,revision)->>'replayed' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Actual retry failed';
  END IF;
  receipt:=public.zukait_stock_painting_actual_atomic(token,nil_request,nil_job,'[]',true,
    jsonb_build_object('requestFingerprint','qa-nil','lines','[]'::jsonb,'totalCost',0),(receipt->>'revision')::bigint);
  IF receipt->'receipt'->>'nilActual' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'NIL commit failed'; END IF;
  RAISE EXCEPTION USING errcode='QA001',message='Synthetic rollback QA passed';
 EXCEPTION WHEN SQLSTATE 'QA001' THEN NULL;
 END;
END;
$qa$;
