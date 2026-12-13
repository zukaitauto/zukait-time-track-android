-- Staged: install WORKSHOP_CHANGED_FIELD_AUDIT.sql before this file.
-- Preserve stock commands, locked costs, exact committed-audit check and replay receipts.
BEGIN;
CREATE OR REPLACE FUNCTION private.workshop_paint_issue_audit(p_old jsonb,p_new jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE d jsonb; changes jsonb:='[]'; i integer; b jsonb; a jsonb;
BEGIN
 IF jsonb_typeof(p_old->'lines')='array' AND jsonb_typeof(p_new->'lines')='array'
 AND jsonb_array_length(p_old->'lines')=jsonb_array_length(p_new->'lines')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_old->'lines') WITH ORDINALITY x(v,n)
 JOIN jsonb_array_elements(p_new->'lines') WITH ORDINALITY y(v,n) USING(n)
 WHERE jsonb_build_array(x.v->'materialId',x.v->'brandId') IS DISTINCT FROM jsonb_build_array(y.v->'materialId',y.v->'brandId')) THEN
  FOR i IN 0..jsonb_array_length(p_old->'lines')-1 LOOP
   b:=p_old->'lines'->i; a:=p_new->'lines'->i;
   IF b IS DISTINCT FROM a THEN
    changes:=changes||jsonb_build_array(jsonb_build_object('index',i,'materialId',b->'materialId','brandId',b->'brandId','delta',private.workshop_changed_field_audit(b,a)));
   END IF;
  END LOOP;
  d:=private.workshop_changed_field_audit(p_old-'lines',p_new-'lines');
  RETURN d||jsonb_build_object('lineDelta',changes);
 END IF;
 RETURN private.workshop_changed_field_audit(p_old,p_new);
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_paint_issue_audit(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_paint_issue_audit(jsonb,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION private.workshop_apply_paint_issue_audit(p_record jsonb,p_audit jsonb,p_reverse boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r jsonb; e jsonb; i integer; l jsonb;
BEGIN
 r:=private.workshop_apply_field_audit(p_record,p_audit,p_reverse);
 FOR e IN SELECT value FROM jsonb_array_elements(coalesce(p_audit->'lineDelta','[]')) LOOP
  i:=(e->>'index')::integer;
  l:=r->'lines'->i;
  IF i<0 OR l IS NULL OR l->'materialId' IS DISTINCT FROM e->'materialId' OR l->'brandId' IS DISTINCT FROM e->'brandId' THEN RAISE EXCEPTION 'paint_issue_audit_line_mismatch'; END IF;
  r:=jsonb_set(r,ARRAY['lines',i::text],private.workshop_apply_field_audit(l,e->'delta',p_reverse),false);
 END LOOP;
 RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION private.workshop_apply_paint_issue_audit(jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.workshop_apply_paint_issue_audit(jsonb,jsonb,boolean) TO service_role;
DO $migration$
DECLARE signature text; definition text; needle text:=$old$'before',old_row,'after',new_row,'stockChanges',changes);$old$;
 replacement text:=$new$'stockChanges',changes)||private.workshop_paint_issue_audit(old_row,new_row);$new$;
BEGIN
 FOREACH signature IN ARRAY ARRAY['public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint)','public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint)'] LOOP
  definition:=pg_get_functiondef(signature::regprocedure);
  IF position(replacement in definition)>0 AND position(needle in definition)=0 THEN CONTINUE; END IF;
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'painting_audit_authority_drift: %',signature; END IF;
  EXECUTE replace(definition,needle,replacement);
 END LOOP;
END $migration$;
COMMIT;
