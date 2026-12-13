-- Forward patch of existing authority only. No schema or data additions.
BEGIN;
DO $patch$
DECLARE sig text; d text; n text; replacement text;
BEGIN
 FOREACH sig IN ARRAY ARRAY[
 'public.zukait_stock_painting_actual_atomic(text,text,text,jsonb,boolean,jsonb,bigint)',
 'public.zukait_stock_painting_issue_atomic(text,text,text,jsonb,jsonb,bigint)',
 'public.zukait_stock_painting_issue_correct_atomic(text,text,text,jsonb,text,bigint)',
 'public.zukait_stock_painting_issue_cancel_atomic(text,text,text,text,bigint)'] LOOP
 d:=pg_get_functiondef(sig::regprocedure);
 n:=$old$IN ('CANCELLED','ARCHIVED','DELETED','DELIVERED')$old$;
 replacement:=$new$IN ('CANCELLED','ARCHIVED','DELETED')$new$;
 IF position(n in d)>0 THEN
 IF (length(d)-length(replace(d,n,'')))/length(n)<>1 THEN RAISE EXCEPTION 'material_eligibility_drift %',sig; END IF;
 d:=replace(d,n,replacement);
 ELSIF position(replacement in d)=0 THEN RAISE EXCEPTION 'material_eligibility_drift %',sig; END IF;
 d:=replace(d,$old$ OR j->>'delivered'='true'$old$,'');
 -- ID001 is never a material Job Card.
 d:=replace(d,$old$IF j IS NULL OR upper(coalesce(j->>'status',''))$old$,$new$IF j IS NULL OR upper(coalesce(j->>'no',''))='ID001' OR upper(coalesce(j->>'status',''))$new$);
 -- An explicit consumables NIL receipt must prevent a later issue too.
 IF sig LIKE 'public.zukait_stock_painting_issue_atomic%' AND position('MATERIAL_NIL_ALREADY_MARKED' in d)=0 THEN
 n:=$old$ IF (k='issued' AND EXISTS$old$;
 replacement:=$new$ IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(w.data->'pendingMaterialNil','[]'::jsonb)) x WHERE upper(x->>'jobCard')=upper(p_job_card) AND x->>'kind'='consumables' AND x->>'active'='true') THEN RAISE EXCEPTION 'MATERIAL_NIL_ALREADY_MARKED'; END IF;
 IF (k='issued' AND EXISTS$new$;
 IF position(n in d)=0 THEN RAISE EXCEPTION 'material_nil_guard_anchor_missing'; END IF;
 d:=replace(d,n,replacement);
 END IF;
 EXECUTE d;
 END LOOP;
END $patch$;
COMMIT;
