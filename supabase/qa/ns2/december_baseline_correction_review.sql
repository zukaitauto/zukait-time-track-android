-- Explicitly approved maintenance only. Not an automatic migration.
-- Execute in a single transaction as database administrator, after stock writes are frozen.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.zukait_stock_balances, public.zukait_stock_movements IN SHARE ROW EXCLUSIVE MODE;
-- Transactional trigger suspension on these two exclusively write-locked tables only.
DO $freeze_check$ BEGIN IF NOT EXISTS (SELECT 1 FROM public.zukait_ns2_write_control WHERE id AND frozen FOR SHARE) THEN RAISE EXCEPTION 'Stock freeze required'; END IF; END $freeze_check$;
ALTER TABLE public.zukait_stock_balances DISABLE TRIGGER ns2_freeze_guard;
ALTER TABLE public.zukait_stock_movements DISABLE TRIGGER ns2_freeze_guard;
DO $baseline$
DECLARE x record; b record; m record; rid text; existing record;
BEGIN
 FOR x IN SELECT * FROM (VALUES
 ('mat-2db32c28-c47f-4e6c-b5f7-54e12db4dc6b','brand-e94ecd0b-e49c-4de0-a59f-0f0392afab2d',6.4::numeric,9::numeric),
 ('mat-6b7f9082-6a1b-4b5f-b725-3d30eb96c655','brand-8ab2074b-17f3-4777-9635-42c516d964c2',2,11),
 ('mat-6b7f9082-6a1b-4b5f-b725-3d30eb96c655','brand-b522a7ac-5e25-4478-8baa-d1218cd1465a',1,5.3),
 ('mat-bb11a6ab-c44f-45c0-b909-de94ea534f94','brand-9603cb15-39d4-4eef-8145-999ae11ef2ea',2,13)
 ) AS v(material_id,brand_id,qty,val) ORDER BY 1,2 LOOP
  rid:='ns2-dec-baseline:'||md5(x.material_id||':'||x.brand_id);
  SELECT * INTO b FROM public.zukait_stock_balances WHERE material_id=x.material_id AND brand_id=x.brand_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing balance'; END IF;
  SELECT * INTO existing FROM public.zukait_stock_movements WHERE request_id=rid;
  IF FOUND THEN
   IF existing.material_id IS DISTINCT FROM x.material_id OR existing.brand_id IS DISTINCT FROM x.brand_id OR existing.physical_delta IS DISTINCT FROM -x.qty OR existing.cost_delta IS DISTINCT FROM -x.val OR existing.action IS DISTINCT FROM 'ADJUST' THEN RAISE EXCEPTION 'Baseline receipt conflict'; END IF;
   CONTINUE;
  END IF;
  SELECT coalesce(sum(physical_delta) FILTER (WHERE recorded_at < timestamptz '2026-11-30 20:00+00'),0) pre_qty,
   coalesce(sum(cost_delta) FILTER (WHERE recorded_at < timestamptz '2026-11-30 20:00+00'),0) pre_val,
   coalesce(sum(physical_delta),0) total_qty,coalesce(sum(cost_delta),0) total_val
   INTO m FROM public.zukait_stock_movements WHERE material_id=x.material_id AND brand_id=x.brand_id;
  IF b.physical IS DISTINCT FROM x.qty OR b.stock_value IS DISTINCT FROM x.val OR b.reserved IS DISTINCT FROM 0::numeric
   OR m.pre_qty IS DISTINCT FROM x.qty OR m.pre_val IS DISTINCT FROM x.val OR m.total_qty IS DISTINCT FROM x.qty OR m.total_val IS DISTINCT FROM x.val THEN
   RAISE EXCEPTION 'Baseline changed; review required';
  END IF;
  UPDATE public.zukait_stock_balances SET physical=0,stock_value=0,updated_at=now() WHERE material_id=x.material_id AND brand_id=x.brand_id;
  INSERT INTO public.zukait_stock_movements(material_id,brand_id,action,physical_delta,reserved_delta,cost_delta,actor_id,request_id,note)
  VALUES(x.material_id,x.brand_id,'ADJUST',-x.qty,0,-x.val,'ns2-approved-maintenance',rid,'December 1 zero baseline; remove verified November carry-forward');
 END LOOP;
END
$baseline$;
ALTER TABLE public.zukait_stock_balances ENABLE TRIGGER ns2_freeze_guard;
ALTER TABLE public.zukait_stock_movements ENABLE TRIGGER ns2_freeze_guard;
-- Deliberately rollback by default. A separately approved execution must replace this with COMMIT.
ROLLBACK;
