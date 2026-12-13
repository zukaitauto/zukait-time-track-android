-- Review candidate: common lossless sparse audit format for SQL commands.
-- No existing records, tables or command functions are modified by installation.
-- Call only after authoritative permission, revision and business validation.
CREATE OR REPLACE FUNCTION private.workshop_changed_field_audit(p_before jsonb,p_after jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE b jsonb:=coalesce(p_before,'{}'::jsonb); a jsonb:=coalesce(p_after,'{}'::jsonb); k text; old_values jsonb:='{}'; new_values jsonb:='{}'; changed jsonb:='[]';
BEGIN
 IF jsonb_typeof(b)<>'object' OR jsonb_typeof(a)<>'object' THEN RAISE EXCEPTION 'audit_object_required'; END IF;
 FOR k IN SELECT key FROM (SELECT jsonb_object_keys(b) AS key UNION SELECT jsonb_object_keys(a) AS key) keys ORDER BY key LOOP
  IF b->k IS DISTINCT FROM a->k THEN
   changed:=changed||jsonb_build_array(k);
   IF b?k THEN old_values:=old_values||jsonb_build_object(k,b->k); END IF;
   IF a?k THEN new_values:=new_values||jsonb_build_object(k,a->k); END IF;
  END IF;
 END LOOP;
 RETURN jsonb_build_object('auditVersion',2,'changedFields',changed,'before',old_values,'after',new_values);
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_changed_field_audit(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_changed_field_audit(jsonb,jsonb) TO service_role;

-- Reconstruct either side from the other side and verify changed-field values.
-- Absent keys and explicit JSON null are distinct. No historical values dropped.
CREATE OR REPLACE FUNCTION private.workshop_apply_field_audit(p_record jsonb,p_audit jsonb,p_reverse boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE result jsonb:=p_record; src jsonb; dst jsonb; k text;
BEGIN
 IF jsonb_typeof(p_record) IS DISTINCT FROM 'object' OR p_audit->>'auditVersion' IS DISTINCT FROM '2' OR jsonb_typeof(p_audit->'changedFields') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_field_audit'; END IF;
 src:=p_audit->(CASE WHEN p_reverse THEN 'after' ELSE 'before' END);
 dst:=p_audit->(CASE WHEN p_reverse THEN 'before' ELSE 'after' END);
 IF jsonb_typeof(src) IS DISTINCT FROM 'object' OR jsonb_typeof(dst) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_field_audit'; END IF;
 IF private.workshop_changed_field_audit(src,dst)->'changedFields' IS DISTINCT FROM p_audit->'changedFields' THEN RAISE EXCEPTION 'invalid_field_audit_keys'; END IF;
 FOR k IN SELECT jsonb_array_elements_text(p_audit->'changedFields') LOOP
  IF result->k IS DISTINCT FROM src->k THEN RAISE EXCEPTION 'field_audit_baseline_mismatch'; END IF;
  IF dst?k THEN result:=jsonb_set(result,ARRAY[k],dst->k,true); ELSE result:=result-k; END IF;
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_apply_field_audit(jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_apply_field_audit(jsonb,jsonb,boolean) TO service_role;

-- Item-level list changes keyed by immutable item ID. Order is recorded only
-- when it changes. Fail closed for unkeyed or ambiguous lists.
CREATE OR REPLACE FUNCTION private.workshop_changed_item_audit(p_before jsonb,p_after jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE b jsonb:=coalesce(p_before,'[]'); a jsonb:=coalesce(p_after,'[]'); old_order jsonb; new_order jsonb; old_item jsonb; new_item jsonb; k text; entries jsonb:='[]'; d jsonb;
BEGIN
 IF jsonb_typeof(b)<>'array' OR jsonb_typeof(a)<>'array' THEN RAISE EXCEPTION 'audit_array_required'; END IF;
 IF EXISTS(SELECT 1 FROM (SELECT value FROM jsonb_array_elements(b) UNION ALL SELECT value FROM jsonb_array_elements(a)) e WHERE jsonb_typeof(value) IS DISTINCT FROM 'object' OR jsonb_typeof(value->'id') IS DISTINCT FROM 'string' OR coalesce(value->>'id','')='') THEN RAISE EXCEPTION 'audit_item_id_required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(b) e GROUP BY value->>'id' HAVING count(*)>1) OR EXISTS(SELECT 1 FROM jsonb_array_elements(a) e GROUP BY value->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'audit_duplicate_item_id'; END IF;
 SELECT coalesce(jsonb_agg(value->'id' ORDER BY ordinality),'[]') INTO old_order FROM jsonb_array_elements(b) WITH ORDINALITY;
 SELECT coalesce(jsonb_agg(value->'id' ORDER BY ordinality),'[]') INTO new_order FROM jsonb_array_elements(a) WITH ORDINALITY;
 FOR k IN SELECT id FROM (SELECT value->>'id' AS id FROM jsonb_array_elements(b) UNION SELECT value->>'id' FROM jsonb_array_elements(a)) ids ORDER BY id LOOP
  SELECT value INTO old_item FROM jsonb_array_elements(b) WHERE value->>'id'=k;
  SELECT value INTO new_item FROM jsonb_array_elements(a) WHERE value->>'id'=k;
  IF old_item IS NULL THEN entries:=entries||jsonb_build_array(jsonb_build_object('id',k,'operation','ADD','after',new_item));
  ELSIF new_item IS NULL THEN entries:=entries||jsonb_build_array(jsonb_build_object('id',k,'operation','REMOVE','before',old_item));
  ELSIF old_item IS DISTINCT FROM new_item THEN
   d:=private.workshop_changed_field_audit(old_item,new_item);
   entries:=entries||jsonb_build_array(jsonb_build_object('id',k,'operation','EDIT','delta',d));
  END IF;
 END LOOP;
 RETURN jsonb_build_object('auditVersion',2,'items',entries)||CASE WHEN old_order IS DISTINCT FROM new_order THEN jsonb_build_object('beforeOrder',old_order,'afterOrder',new_order) ELSE '{}'::jsonb END;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_changed_item_audit(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_changed_item_audit(jsonb,jsonb) TO service_role;

-- Reversible keyed-list audit. Validate every source item and final ordering.
CREATE OR REPLACE FUNCTION private.workshop_apply_item_audit(p_list jsonb,p_audit jsonb,p_reverse boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE items jsonb; entry jsonb; k text; op text; src jsonb; dst jsonb; item_map jsonb; order_keys jsonb; expected_order jsonb; result jsonb; original_order jsonb;
BEGIN
 IF jsonb_typeof(p_list) IS DISTINCT FROM 'array' OR p_audit->>'auditVersion' IS DISTINCT FROM '2' OR jsonb_typeof(p_audit->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_item_audit'; END IF;
 PERFORM private.workshop_changed_item_audit(p_list,p_list);
 SELECT coalesce(jsonb_object_agg(value->>'id',value),'{}') INTO item_map FROM jsonb_array_elements(p_list);
 SELECT coalesce(jsonb_agg(value->'id' ORDER BY ordinality),'[]') INTO original_order FROM jsonb_array_elements(p_list) WITH ORDINALITY;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_audit->'items') GROUP BY value->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'audit_duplicate_item_id'; END IF;
 expected_order:=p_audit->(CASE WHEN p_reverse THEN 'afterOrder' ELSE 'beforeOrder' END);
 order_keys:=p_audit->(CASE WHEN p_reverse THEN 'beforeOrder' ELSE 'afterOrder' END);
 IF (expected_order IS NULL)<>(order_keys IS NULL) OR (expected_order IS NOT NULL AND expected_order IS DISTINCT FROM original_order) THEN RAISE EXCEPTION 'item_audit_order_mismatch'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_audit->'items') LOOP
  k:=entry->>'id'; op:=entry->>'operation';
  IF coalesce(k,'')='' THEN RAISE EXCEPTION 'audit_item_id_required'; END IF;
  IF op='EDIT' THEN
   IF NOT item_map?k THEN RAISE EXCEPTION 'item_audit_baseline_mismatch'; END IF;
   dst:=private.workshop_apply_field_audit(item_map->k,entry->'delta',p_reverse);
   IF dst->>'id' IS DISTINCT FROM k THEN RAISE EXCEPTION 'audit_item_id_changed'; END IF;
   item_map:=jsonb_set(item_map,ARRAY[k],dst,true);
  ELSIF op IN ('ADD','REMOVE') THEN
   IF (op='ADD')<>p_reverse THEN
    dst:=entry->(CASE WHEN p_reverse THEN 'before' ELSE 'after' END);
    IF item_map?k OR jsonb_typeof(dst) IS DISTINCT FROM 'object' OR dst->>'id' IS DISTINCT FROM k THEN RAISE EXCEPTION 'item_audit_baseline_mismatch'; END IF;
    item_map:=jsonb_set(item_map,ARRAY[k],dst,true);
   ELSE
    src:=entry->(CASE WHEN p_reverse THEN 'after' ELSE 'before' END);
    IF NOT item_map?k OR item_map->k IS DISTINCT FROM src THEN RAISE EXCEPTION 'item_audit_baseline_mismatch'; END IF;
    item_map:=item_map-k;
   END IF;
  ELSE RAISE EXCEPTION 'invalid_item_audit_operation';
  END IF;
 END LOOP;
 order_keys:=coalesce(order_keys,original_order);
 IF jsonb_typeof(order_keys) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_item_audit_order'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(order_keys) WHERE jsonb_typeof(value)<>'string' OR NOT item_map?(value#>>'{}')) OR jsonb_array_length(order_keys)<>(SELECT count(*) FROM jsonb_object_keys(item_map)) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(order_keys) GROUP BY value HAVING count(*)>1) THEN RAISE EXCEPTION 'invalid_item_audit_order'; END IF;
 SELECT coalesce(jsonb_agg(item_map->value ORDER BY ordinality),'[]') INTO result FROM jsonb_array_elements_text(order_keys) WITH ORDINALITY;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_apply_item_audit(jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_apply_item_audit(jsonb,jsonb,boolean) TO service_role;
