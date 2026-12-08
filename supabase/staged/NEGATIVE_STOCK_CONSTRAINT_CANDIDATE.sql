-- Candidate only: do not deploy independently of corrected stock RPCs and cutoff reconciliation.
-- Preserve nonnegative reservations and existing valuation constraints.
BEGIN;
ALTER TABLE public.zukait_stock_balances
  DROP CONSTRAINT zukait_stock_balances_physical_check,
  DROP CONSTRAINT zukait_stock_balances_check,
  ADD CONSTRAINT zukait_stock_balances_reserved_nonnegative_check CHECK (reserved >= 0);
-- Signed physical and available quantities are permitted by this candidate.
-- Existing historical movements, prices and locked costs are not modified.
COMMIT;
