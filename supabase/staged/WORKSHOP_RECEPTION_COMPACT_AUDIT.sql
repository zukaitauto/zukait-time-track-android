-- Staged integration; install WORKSHOP_CHANGED_FIELD_AUDIT.sql first.
-- Preserve old history and creation rows. Do not change command validation,
-- permissions, approval evidence, request receipts, or financial authority.
BEGIN;
ALTER TABLE public.workshop_reception_audit ADD COLUMN IF NOT EXISTS field_delta jsonb;
ALTER TABLE public.workshop_reception_audit ADD COLUMN IF NOT EXISTS item_delta jsonb;
ALTER TABLE public.workshop_reception_audit ADD COLUMN IF NOT EXISTS nested_delta jsonb;
CREATE OR REPLACE FUNCTION private.workshop_reception_compact_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE b jsonb; a jsonb; d jsonb; k text; nested jsonb:='{}';
BEGIN
 -- Scope to known edit commands. Approval/cancellation/creation evidence stays intact.
 IF NEW.operation NOT IN ('EDIT','SAVE_PARTS','ESTIMATE_SAVE') OR NEW.before_data IS NULL OR NEW.after_data IS NULL THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.before_data)<>'object' OR jsonb_typeof(NEW.after_data)<>'object' THEN RETURN NEW; END IF;
 b:=NEW.before_data; a:=NEW.after_data;
 IF NEW.operation='SAVE_PARTS' AND jsonb_typeof(b->'items')='array' AND jsonb_typeof(a->'items')='array' THEN
  -- Legacy rows without stable unique IDs remain full-list audits.
  IF NOT EXISTS(SELECT 1 FROM (SELECT value FROM jsonb_array_elements(b->'items') UNION ALL SELECT value FROM jsonb_array_elements(a->'items')) x WHERE jsonb_typeof(value->'id') IS DISTINCT FROM 'string' OR coalesce(value->>'id','')='')
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->'items') GROUP BY value->>'id' HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a->'items') GROUP BY value->>'id' HAVING count(*)>1) THEN
   NEW.item_delta:=private.workshop_changed_item_audit(b->'items',a->'items');
   b:=b-'items'; a:=a-'items';
  END IF;
 END IF;
 -- Compact nested details and estimate rows only when both sides have
 -- the expected shape. Retain full values for legacy/unkeyed arrays.
 IF NEW.operation='EDIT' AND jsonb_typeof(b->'details')='object' AND jsonb_typeof(a->'details')='object' THEN
  IF b->'details' IS DISTINCT FROM a->'details' THEN
   nested:=nested||jsonb_build_object('details',jsonb_build_object('kind','object','delta',private.workshop_changed_field_audit(b->'details',a->'details')));
  END IF;
  b:=b-'details'; a:=a-'details';
 END IF;
 IF NEW.operation='ESTIMATE_SAVE' THEN
  FOREACH k IN ARRAY ARRAY['lsRows','labourRows','partRows'] LOOP
   IF jsonb_typeof(b->k)='array' AND jsonb_typeof(a->k)='array' THEN
    IF b->k=a->k THEN b:=b-k; a:=a-k;
    ELSIF NOT EXISTS(SELECT 1 FROM (SELECT value FROM jsonb_array_elements(b->k) UNION ALL SELECT value FROM jsonb_array_elements(a->k)) x WHERE jsonb_typeof(value) IS DISTINCT FROM 'object' OR jsonb_typeof(value->'id') IS DISTINCT FROM 'string' OR coalesce(value->>'id','')='')
     AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->k) GROUP BY value->>'id' HAVING count(*)>1)
     AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a->k) GROUP BY value->>'id' HAVING count(*)>1) THEN
      nested:=nested||jsonb_build_object(k,jsonb_build_object('kind','items','delta',private.workshop_changed_item_audit(b->k,a->k)));
      b:=b-k; a:=a-k;
    END IF;
   END IF;
  END LOOP;
 END IF;
 NEW.nested_delta:=NULLIF(nested,'{}'::jsonb);
 d:=private.workshop_changed_field_audit(b,a);
 -- Store version and keys separately; avoid duplicating before/after values.
 NEW.field_delta:=d-'before'-'after';
 NEW.before_data:=d->'before'; NEW.after_data:=d->'after';
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_reception_compact_audit() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_reception_compact_audit() TO service_role;
DROP TRIGGER IF EXISTS workshop_reception_compact_audit ON public.workshop_reception_audit;
CREATE TRIGGER workshop_reception_compact_audit BEFORE INSERT ON public.workshop_reception_audit FOR EACH ROW EXECUTE FUNCTION private.workshop_reception_compact_audit();
-- Reconstruct an edited record from its adjacent state, in either direction.
CREATE OR REPLACE FUNCTION private.workshop_apply_reception_audit(p_record jsonb,p_audit public.workshop_reception_audit,p_reverse boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE result jsonb; k text; d jsonb; restored jsonb;
BEGIN
 IF p_audit.field_delta IS NULL THEN
  IF p_record IS DISTINCT FROM (CASE WHEN p_reverse THEN p_audit.after_data ELSE p_audit.before_data END) THEN RAISE EXCEPTION 'reception_audit_baseline_mismatch'; END IF;
  RETURN CASE WHEN p_reverse THEN p_audit.before_data ELSE p_audit.after_data END;
 END IF;
 result:=private.workshop_apply_field_audit(p_record,p_audit.field_delta||jsonb_build_object('before',p_audit.before_data,'after',p_audit.after_data),p_reverse);
 IF p_audit.item_delta IS NOT NULL THEN
  restored:=private.workshop_apply_item_audit(result->'items',p_audit.item_delta,p_reverse);
  result:=jsonb_set(result,ARRAY['items'],restored,false);
 END IF;
 FOR k,d IN SELECT key,value FROM jsonb_each(coalesce(p_audit.nested_delta,'{}')) LOOP
  IF d->>'kind'='object' THEN restored:=private.workshop_apply_field_audit(result->k,d->'delta',p_reverse);
  ELSIF d->>'kind'='items' THEN restored:=private.workshop_apply_item_audit(result->k,d->'delta',p_reverse);
  ELSE RAISE EXCEPTION 'invalid_reception_nested_delta'; END IF;
  result:=jsonb_set(result,ARRAY[k],restored,false);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_apply_reception_audit(jsonb,public.workshop_reception_audit,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_apply_reception_audit(jsonb,public.workshop_reception_audit,boolean) TO service_role;
COMMIT;
