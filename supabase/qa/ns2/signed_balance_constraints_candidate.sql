-- Candidate schema change: integrate with stock command changes before deployment.
-- Preserve all rows and valuation constraints; no data rewrite.
BEGIN;
ALTER TABLE public.zukait_stock_balances
  DROP CONSTRAINT IF EXISTS zukait_stock_balances_physical_check,
  DROP CONSTRAINT IF EXISTS zukait_stock_balances_reserved_check,
  DROP CONSTRAINT IF EXISTS zukait_stock_balances_check;
ALTER TABLE public.zukait_stock_balances
  ADD CONSTRAINT zukait_stock_balances_reserved_nonnegative CHECK (reserved >= 0);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.zukait_stock_balances'::regclass AND contype='c' AND (pg_get_constraintdef(oid) ~ 'reserved <= physical' OR pg_get_constraintdef(oid) ~ 'physical >= ')) THEN
    RAISE EXCEPTION 'Unexpected legacy stock constraint remains';
  END IF;
END $$;
COMMIT;
