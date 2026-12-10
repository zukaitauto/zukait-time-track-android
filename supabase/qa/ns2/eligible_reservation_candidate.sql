-- NS2 6.3: calculate eligible reservation quantities from existing lots.
-- Unknown dates are excluded, not silently rewritten as December dates.
-- Read-only helper; balance mutations must use eligible deltas in step 6.4/6.5.
CREATE OR REPLACE FUNCTION public.zukait_stock_eligible_reserved(p_reservation_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
 SELECT coalesce(sum(l.quantity),0)
 FROM public.zukait_stock_reservation_lots l
 WHERE l.reservation_id=p_reservation_id
 AND public.zukait_stock_cutoff_eligible(l.assigned_at)
$$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_eligible_reserved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_eligible_reserved(uuid) TO service_role;
