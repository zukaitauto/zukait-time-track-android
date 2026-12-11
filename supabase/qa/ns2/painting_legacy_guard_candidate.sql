-- Task 3.3.3: protect all Painting issue rows, including receipt-free historical rows.
-- Install together with historical compatibility candidate; existing trigger remains attached.
CREATE OR REPLACE FUNCTION public.zukait_guard_painting_issue_state()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 old_section jsonb;
 new_section jsonb;
 old_issues jsonb;
 new_issues jsonb;
 protected_ids text[];
 old_rows jsonb;
 new_rows jsonb;
 old_audit jsonb;
 new_audit jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN old_section:=OLD.data->'consumables'; END IF;
 IF TG_OP<>'DELETE' THEN new_section:=NEW.data->'consumables'; END IF;
 IF old_section IS DISTINCT FROM new_section THEN
  -- The atomic commit helper scopes this authorization to the exact payload and revision.
  IF TG_OP='UPDATE' AND current_setting('zukait.painting_issue_commit',true)
   = OLD.revision::text||':'||md5(new_section::text) THEN
   RETURN NEW;
  END IF;
  old_issues:=CASE WHEN jsonb_typeof(old_section->'issues')='array' THEN old_section->'issues' ELSE '[]'::jsonb END;
  new_issues:=CASE WHEN jsonb_typeof(new_section->'issues')='array' THEN new_section->'issues' ELSE '[]'::jsonb END;
  SELECT array_agg(DISTINCT x->>'id') INTO protected_ids
  FROM jsonb_array_elements(old_issues||new_issues) x
  WHERE x->>'department'='Painting';
  IF protected_ids IS NOT NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(old_issues||new_issues) x WHERE x->>'department'='Painting') THEN
   -- Include every occurrence of an owned ID, even a duplicate stripped of stockReceipts.
   SELECT jsonb_agg(x ORDER BY x) INTO old_rows FROM jsonb_array_elements(old_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting');
   SELECT jsonb_agg(x ORDER BY x) INTO new_rows FROM jsonb_array_elements(new_issues) x
   WHERE x->>'id'=ANY(protected_ids) OR (x->>'department'='Painting');
   IF old_rows IS DISTINCT FROM new_rows THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
   SELECT jsonb_agg(x ORDER BY n) INTO old_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(old_section->'audit')='array' THEN old_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   SELECT jsonb_agg(x ORDER BY n) INTO new_audit
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(new_section->'audit')='array' THEN new_section->'audit' ELSE '[]'::jsonb END) WITH ORDINALITY a(x,n)
   WHERE x->>'entityId'=ANY(protected_ids);
   IF old_audit IS DISTINCT FROM new_audit THEN
    RAISE EXCEPTION 'PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED' USING ERRCODE='42501';
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.zukait_guard_painting_issue_state() FROM PUBLIC,anon,authenticated;
