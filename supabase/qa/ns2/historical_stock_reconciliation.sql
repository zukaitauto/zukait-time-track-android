-- Read-only diagnostic. Never automatically adjust or exclude fixture balances.
BEGIN TRANSACTION READ ONLY;
WITH movements AS (
 SELECT material_id,brand_id,count(*) AS movement_count,
 count(*) FILTER (WHERE action='OPENING') AS opening_count,
 sum(physical_delta) FILTER (WHERE recorded_at < timestamptz '2026-11-30 20:00:00+00') AS pre_cutoff,
 sum(physical_delta) FILTER (WHERE recorded_at >= timestamptz '2026-11-30 20:00:00+00') AS post_cutoff,
 sum(reserved_delta) AS ledger_reserved,sum(cost_delta) AS ledger_value
 FROM public.zukait_stock_movements GROUP BY 1,2
), lots AS (
 SELECT r.material_id,r.brand_id,
 sum(l.quantity-l.used_qty-l.returned_qty) FILTER (WHERE r.status='reserved' AND l.assigned_at >= timestamptz '2026-11-30 20:00:00+00') AS eligible,
 count(*) FILTER (WHERE l.assigned_at IS NULL) AS unknown_dates
 FROM public.zukait_stock_reservations r JOIN public.zukait_stock_reservation_lots l ON l.reservation_id=r.id GROUP BY 1,2
)
SELECT coalesce(b.material_id,m.material_id,l.material_id) AS material_id,
 coalesce(b.brand_id,m.brand_id,l.brand_id) AS brand_id,
 b.physical,b.reserved,b.stock_value,
 coalesce(m.pre_cutoff,0) AS pre_cutoff,
 coalesce(m.post_cutoff,0) AS post_cutoff,
 b.physical-coalesce(m.pre_cutoff,0)-coalesce(m.post_cutoff,0) AS physical_gap,
 b.physical-coalesce(m.post_cutoff,0) AS zero_baseline_gap,
 b.reserved-coalesce(m.ledger_reserved,0) AS reservation_gap,
 b.reserved-coalesce(l.eligible,0) AS eligible_gap,
 b.stock_value-coalesce(m.ledger_value,0) AS valuation_gap,
 coalesce(m.opening_count,0) AS opening_count,
 coalesce(l.unknown_dates,0) AS unknown_lot_dates,
 CASE WHEN b.material_id IS NULL THEN 'MISSING_BALANCE'
 WHEN b.physical<>coalesce(m.pre_cutoff,0)+coalesce(m.post_cutoff,0)
 OR b.physical<>coalesce(m.post_cutoff,0)
 OR b.reserved<>coalesce(m.ledger_reserved,0)
 OR b.reserved<>coalesce(l.eligible,0)
 OR b.stock_value<>coalesce(m.ledger_value,0)
 OR coalesce(l.unknown_dates,0)>0 THEN 'REVIEW'
 ELSE 'MATCH' END AS reconciliation
FROM public.zukait_stock_balances b FULL JOIN movements m USING(material_id,brand_id)
FULL JOIN lots l USING(material_id,brand_id)
ORDER BY 1,2;
ROLLBACK;
