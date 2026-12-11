-- Run in isolated QA after loading the Step 2.6 candidate SQL.
-- Test mutations are rolled back before evidence is returned.
DO $qa$
DECLARE
 fixture text:='ns24-'||gen_random_uuid();
 token text:=gen_random_uuid()::text;
 job text; rev bigint; original_rev bigint; issue text; reservation uuid;
 w public.workshop_state%rowtype;
 line jsonb; response jsonb; evidence jsonb:='[]';
 legacy jsonb; saved jsonb; stale jsonb; candidate jsonb; proposed jsonb; path text; op text; err text; before_stock jsonb; before_res jsonb; before_lots jsonb; before_count bigint; actual_lines jsonb; actual_row jsonb; phase text:='fixtures';
 fixture_request text:=gen_random_uuid()::text;
BEGIN
 BEGIN
  SELECT * INTO STRICT w FROM public.workshop_state WHERE id='main' FOR UPDATE;
 original_rev:=w.revision;
 rev:=original_rev;
 SELECT j->>'no' INTO STRICT job FROM jsonb_array_elements(w.data->'jobs') j
 WHERE (j->>'no' ILIKE 'qa%' OR j->>'vehicle' ILIKE '%synthetic%' OR j->>'vehicle' ILIKE '%QA%')
 AND length(j->>'no') BETWEEN 1 AND 36 AND upper(j->>'no')<>'ID001'
 AND upper(coalesce(j->>'status','')) NOT IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')
 AND NOT (j @> '{"deleted":true}' OR j @> '{"archived":true}' OR j @> '{"cancelled":true}' OR j @> '{"delivered":true}')
 AND NOT EXISTS(SELECT FROM jsonb_array_elements(coalesce(nullif(w.data->'consumables'->'actuals','null'),'[]')) a WHERE upper(a->>'jobCard')=upper(j->>'no') AND a->>'department'='Painting' AND a->>'voided' IS DISTINCT FROM 'true')
 AND NOT EXISTS(SELECT FROM jsonb_array_elements(coalesce(nullif(w.data->'consumables'->'issues','null'),'[]')) a WHERE upper(a->>'jobCard')=upper(j->>'no') AND a->>'department'='Painting' AND a->>'voided' IS DISTINCT FROM 'true')
 AND NOT EXISTS(SELECT FROM public.zukait_stock_reservations r WHERE r.job_card=upper(j->>'no'))
 AND NOT EXISTS(SELECT FROM jsonb_array_elements(coalesce(nullif(w.data->'pendingMaterialNil','null'),'[]')) a WHERE upper(a->>'jobCard')=upper(j->>'no') AND a->>'kind'='consumables' AND a->>'active'='true')
 ORDER BY j->>'no' LIMIT 1;
 INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
 VALUES(fixture,'NS2 Step 2.4 QA','Manager','QA','!','!',true,false);
 INSERT INTO public.staff_sessions(user_id,token_hash) VALUES(fixture,token);
 INSERT INTO public.zukait_stock_material_keys(material_id,unit,department) VALUES(fixture,'Liter','Painting');
 INSERT INTO public.zukait_stock_brand_keys(brand_id) VALUES(fixture);
 line:=jsonb_build_object('materialId',fixture,'brandId',fixture);
 PERFORM public.zukait_stock_command(token,fixture_request||'-opening','OPENING',line||'{"quantity":10,"unitCost":2,"countConfirmed":true,"reason":"Synthetic QA opening"}');
 SELECT data INTO saved FROM public.workshop_state WHERE id='main';
 legacy:=CASE WHEN jsonb_typeof(saved->'consumables')='object' THEN saved->'consumables' ELSE '{}'::jsonb END;
 proposed:=jsonb_build_object('id','issued-'||fixture_request,'department','Painting','type','issued','jobCard',job,'locked',true,'stockReceipts','[]'::jsonb);
 FOR op IN SELECT unnest(ARRAY['create','modify','delete','strip','duplicate','stale_correction','stale_cancel','audit_delete']) LOOP
 IF op='modify' THEN
 response:=public.zukait_stock_painting_issue_atomic(token,fixture_request,job,jsonb_build_array(line||'{"quantity":4,"unit":"Liter"}'),jsonb_build_object('type','issued','requestFingerprint',fixture_request,'lines',jsonb_build_array(line||'{"quantity":4,"unit":"Liter"}')),rev);
 issue:=response->'receipt'->>'id'; reservation:=(response->'receipt'->'stockReceipts'->0->>'reservationId')::uuid;
 rev:=(response->>'revision')::bigint;
 ELSIF op IN ('stale_correction','stale_cancel') THEN
 SELECT data->'consumables' INTO stale FROM public.workshop_state WHERE id='main';
 IF op='stale_correction' THEN
 response:=public.zukait_stock_painting_issue_correct_atomic(token,fixture_request||'-correct',issue,jsonb_build_array(line||'{"quantity":5}'),'QA correction',rev);
 ELSE response:=public.zukait_stock_painting_issue_cancel_atomic(token,fixture_request||'-cancel',issue,'QA cancellation',rev);
 END IF;
 rev:=(response->>'revision')::bigint;
 END IF;
 SELECT data INTO saved FROM public.workshop_state WHERE id='main';
 legacy:=CASE WHEN jsonb_typeof(saved->'consumables')='object' THEN saved->'consumables' ELSE '{}'::jsonb END;
 proposed:=CASE op WHEN 'create' THEN jsonb_set(legacy,'{issues}',coalesce(legacy->'issues','[]')||jsonb_build_array(proposed))
 WHEN 'modify' THEN jsonb_set(legacy,'{issues}',(SELECT jsonb_agg(CASE WHEN x->>'id'=issue THEN x||'{"colourCode":"changed"}' ELSE x END ORDER BY n) FROM jsonb_array_elements(legacy->'issues') WITH ORDINALITY a(x,n)))
 WHEN 'strip' THEN jsonb_set(legacy,'{issues}',(SELECT jsonb_agg(CASE WHEN x->>'id'=issue THEN x-'stockReceipts' ELSE x END ORDER BY n) FROM jsonb_array_elements(legacy->'issues') WITH ORDINALITY a(x,n)))
 WHEN 'duplicate' THEN jsonb_set(legacy,'{issues}',(legacy->'issues')||(SELECT jsonb_build_array(x-'stockReceipts') FROM jsonb_array_elements(legacy->'issues') x WHERE x->>'id'=issue))
 WHEN 'delete' THEN jsonb_set(legacy,'{issues}',(SELECT coalesce(jsonb_agg(x ORDER BY n),'[]') FROM jsonb_array_elements(legacy->'issues') WITH ORDINALITY a(x,n) WHERE x->>'id'<>issue))
 WHEN 'audit_delete' THEN jsonb_set(legacy,'{audit}',(SELECT coalesce(jsonb_agg(x ORDER BY n),'[]') FROM jsonb_array_elements(legacy->'audit') WITH ORDINALITY a(x,n) WHERE x->>'entityId' IS DISTINCT FROM issue))
 ELSE stale END;
 candidate:=jsonb_set(saved,'{consumables}',proposed);
 SELECT to_jsonb(b) INTO before_stock FROM public.zukait_stock_balances b WHERE material_id=fixture;
 SELECT to_jsonb(r) INTO before_res FROM public.zukait_stock_reservations r WHERE id=reservation;
 SELECT jsonb_agg(to_jsonb(l) ORDER BY id) INTO before_lots FROM public.zukait_stock_reservation_lots l WHERE reservation_id=reservation;
 SELECT count(*) INTO before_count FROM public.workshop_state_history WHERE revision>=original_rev;
 FOR path IN SELECT unnest(ARRAY['full','sections','direct']) LOOP
 phase:=op||'/'||path;
 BEGIN
 CASE path WHEN 'full' THEN response:=public.zukait_commit_workshop_state_v2(rev,candidate,fixture,'[]');
 WHEN 'sections' THEN response:=public.zukait_commit_workshop_state_sections(rev,jsonb_build_object('consumables',proposed),ARRAY[]::text[],fixture,'[]');
 ELSE UPDATE public.workshop_state SET data=candidate,revision=rev+1 WHERE id='main'; response:='{"ok":true}'; END CASE;
 RAISE EXCEPTION USING ERRCODE='QA002',MESSAGE=coalesce(response->>'ok','null');
 EXCEPTION WHEN SQLSTATE 'QA002' THEN err:='accepted='||SQLERRM;
 WHEN OTHERS THEN err:=SQLERRM; END;
 IF (SELECT to_jsonb(b) FROM public.zukait_stock_balances b WHERE material_id=fixture) IS DISTINCT FROM before_stock
 OR (SELECT to_jsonb(r) FROM public.zukait_stock_reservations r WHERE id=reservation) IS DISTINCT FROM before_res
 OR (SELECT jsonb_agg(to_jsonb(l) ORDER BY id) FROM public.zukait_stock_reservation_lots l WHERE reservation_id=reservation) IS DISTINCT FROM before_lots
 OR NOT EXISTS(SELECT FROM public.workshop_state WHERE id='main' AND revision=rev AND data=saved)
 OR (SELECT count(*) FROM public.workshop_state_history WHERE revision>=original_rev)<>before_count
 THEN RAISE EXCEPTION 'Rejected path changed database'; END IF;
 IF err<>'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' THEN RAISE EXCEPTION 'Unexpected result: %',err; END IF;
 evidence:=evidence||jsonb_build_array(jsonb_build_array(phase,err));
 END LOOP;
 END LOOP;
 phase:='revision and grants';
 response:=public.zukait_commit_workshop_state_v2(rev-1,jsonb_set(saved,'{consumables}',stale),fixture,'[]');
 IF response->>'code' IS DISTINCT FROM 'conflict'
 OR has_function_privilege('service_role','public.zukait_commit_painting_issue_section(bigint,text,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'Revision or grant check failed'; END IF;
 evidence:=evidence||jsonb_build_array(jsonb_build_array(phase,'passed'));
 phase:='unrelated and Mechanical';
 legacy:=saved->'consumables';
 proposed:=jsonb_set(legacy,'{issues}',(legacy->'issues')||jsonb_build_array(jsonb_build_object('id','mechanical-'||fixture_request,'department','Mechanical','type','issued','jobCard',job,'lines','[]'::jsonb)));
 response:=public.zukait_commit_workshop_state_sections(rev,jsonb_build_object('consumables',proposed,'ns26Unrelated',true),ARRAY[]::text[],fixture,'[]');
 rev:=(response->>'revision')::bigint;
 IF response->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT FROM public.workshop_state WHERE id='main' AND data->>'ns26Unrelated'='true' AND data->'consumables'->'issues'=proposed->'issues') THEN RAISE EXCEPTION 'Unrelated or Mechanical save failed'; END IF;
 evidence:=evidence||jsonb_build_array(jsonb_build_array(phase,'passed'));
 phase:='Actual';
 actual_lines:=jsonb_build_array(line||'{"actualQuantity":2}');
 response:=public.zukait_stock_painting_actual_atomic(token,fixture_request||'-actual',job,actual_lines,false,jsonb_build_object('lines',actual_lines,'requestFingerprint',fixture_request,'totalCost',4),rev);
 IF response->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT FROM public.zukait_stock_balances WHERE material_id=fixture AND physical=8 AND reserved=0) THEN RAISE EXCEPTION 'Actual failed'; END IF;
 evidence:=evidence||jsonb_build_array(jsonb_build_array(phase,'passed',8,0));
 RAISE SQLSTATE 'QA001';
 EXCEPTION WHEN SQLSTATE 'QA001' THEN NULL;
 WHEN OTHERS THEN evidence:=evidence||jsonb_build_array(jsonb_build_object('failed',phase,'error',SQLERRM,'sqlstate',SQLSTATE));
 END;
 PERFORM set_config('ns26.evidence',jsonb_build_object('checks',evidence,'rollback_verified',
 NOT EXISTS(SELECT FROM public.staff_credentials WHERE user_id=fixture)
 AND NOT EXISTS(SELECT FROM public.zukait_stock_balances WHERE material_id=fixture)
 AND (SELECT revision FROM public.workshop_state WHERE id='main')=original_rev)::text,true);
END
$qa$;
SELECT current_setting('ns26.evidence')::jsonb AS step26;
