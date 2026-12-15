-- Protect existing stock-owned Actual records without blocking price-only corrections.
-- Candidate only: install after the three mutation functions; no automatic deployment.
CREATE OR REPLACE FUNCTION public.zukait_actual_stock_projection(p_row jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object(
 'id',p_row->'id','department',p_row->'department','jobCard',p_row->'jobCard',
 'locked',p_row->'locked','voided',p_row->'voided','nilActual',p_row->'nilActual',
 'managerReopen',p_row->'managerReopen','reopenedAt',p_row->'reopenedAt',
 'stockReceipts',p_row->'stockReceipts','stockReturnReceipts',p_row->'stockReturnReceipts',
 'restoredReservations',p_row->'restoredReservations',
 'lines',COALESCE((SELECT jsonb_agg(x - ARRAY['priceId','unitPriceSnapshot','lineCost']::text[] ORDER BY ord)
 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_row->'lines')='array' THEN p_row->'lines' ELSE '[]'::jsonb END) WITH ORDINALITY t(x,ord)),'[]'::jsonb))
$$;
CREATE OR REPLACE FUNCTION public.zukait_guard_painting_actual_state()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o jsonb; n jsonb; ids text[]; old_rows jsonb; new_rows jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN o:=OLD.data->'consumables'; END IF;
 IF TG_OP<>'DELETE' THEN n:=NEW.data->'consumables'; END IF;
 IF o IS DISTINCT FROM n THEN
  IF TG_OP='UPDATE' AND current_setting('zukait.painting_actual_commit',true)=OLD.revision::text||':'||md5(n::text) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT x->>'id') INTO ids FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'actuals')='array' THEN o->'actuals' ELSE '[]'::jsonb END) x
  WHERE x->>'department'='Painting' AND jsonb_typeof(x->'stockReceipts')='array';
  IF ids IS NOT NULL THEN
   SELECT jsonb_agg(public.zukait_actual_stock_projection(x) ORDER BY x->>'id',x) INTO old_rows
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'actuals')='array' THEN o->'actuals' ELSE '[]'::jsonb END) x WHERE x->>'id'=ANY(ids);
   SELECT jsonb_agg(public.zukait_actual_stock_projection(x) ORDER BY x->>'id',x) INTO new_rows
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n->'actuals')='array' THEN n->'actuals' ELSE '[]'::jsonb END) x WHERE x->>'id'=ANY(ids);
   IF old_rows IS DISTINCT FROM new_rows THEN RAISE EXCEPTION 'PAINTING_ACTUAL_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.zukait_commit_painting_actual_section(p_expected_revision bigint,p_changed_by text,p_consumables jsonb,p_restore_issues boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous_scope text:=current_setting('zukait.painting_actual_commit',true); result jsonb;
BEGIN
 PERFORM set_config('zukait.painting_actual_commit',p_expected_revision::text||':'||md5(p_consumables::text),true);
 IF p_restore_issues THEN result:=public.zukait_commit_painting_issue_section(p_expected_revision,p_changed_by,p_consumables);
 ELSE result:=public.zukait_commit_workshop_state_sections(p_expected_revision,jsonb_build_object('consumables',p_consumables),ARRAY[]::text[],p_changed_by,'[]'::jsonb); END IF;
 PERFORM set_config('zukait.painting_actual_commit',coalesce(previous_scope,''),true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.zukait_commit_painting_actual_section(bigint,text,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE TRIGGER zz_painting_actual_state_guard BEFORE INSERT OR UPDATE OF data OR DELETE ON public.workshop_state FOR EACH ROW EXECUTE FUNCTION public.zukait_guard_painting_actual_state();
-- Existing creation is intentionally unaffected. The API already blocks legacy creation.
-- This candidate guards changes/deletion of existing stock-owned rows at database level.
