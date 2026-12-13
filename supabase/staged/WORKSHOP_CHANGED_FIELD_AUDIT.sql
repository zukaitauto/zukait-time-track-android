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
