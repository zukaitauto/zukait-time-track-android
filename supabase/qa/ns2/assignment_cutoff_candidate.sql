-- QA candidate: retain unknown historical lot dates as NULL until verified.
ALTER TABLE public.zukait_stock_reservation_lots
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE public.zukait_stock_reservation_lots
  ALTER COLUMN assigned_at SET DEFAULT now();
-- Explicit UTC instant equivalent to 2026-12-01 00:00 Asia/Muscat.
CREATE OR REPLACE FUNCTION public.zukait_stock_cutoff_eligible(p_assigned_at timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT coalesce(p_assigned_at >= timestamptz '2026-11-30 20:00:00+00', false) $$;
REVOKE EXECUTE ON FUNCTION public.zukait_stock_cutoff_eligible(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_cutoff_eligible(timestamptz) TO service_role;
