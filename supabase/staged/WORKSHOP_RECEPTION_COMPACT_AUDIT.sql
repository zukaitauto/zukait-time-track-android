-- Staged integration; install WORKSHOP_CHANGED_FIELD_AUDIT.sql first.
-- Preserve old history and creation rows. Do not change command validation,
-- permissions, approval evidence, request receipts, or financial authority.
BEGIN;
ALTER TABLE public.workshop_reception_audit ADD COLUMN IF NOT EXISTS field_delta jsonb;
ALTER TABLE public.workshop_reception_audit ADD COLUMN IF NOT EXISTS item_delta jsonb;
CREATE OR REPLACE FUNCTION private.workshop_reception_compact_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE b jsonb; a jsonb; d jsonb;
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
COMMIT;
