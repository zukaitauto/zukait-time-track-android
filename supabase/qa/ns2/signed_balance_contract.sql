-- NS2.1 acceptance contract; run against isolated QA after migration.
-- No persistent data changes.
begin;
DO $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.zukait_stock_balances'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'reserved <= physical') then
    raise exception 'NS2: reserved quantity must be allowed to exceed physical stock';
  end if;
  if exists (select 1 from pg_constraint where conrelid = 'public.zukait_stock_balances'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'physical >=') then
    raise exception 'NS2: physical stock must support signed quantities';
  end if;
end $$;
rollback;
