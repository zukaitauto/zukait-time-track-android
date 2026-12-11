-- Keep the existing counted-stock implementation where this RPC is already installed.
DO $migration$
BEGIN
 IF to_regprocedure('public.zukait_stock_counted_page(integer,text,text,text)') IS NULL THEN
  CREATE FUNCTION public.zukait_stock_counted_page(
   p_page integer,p_department text,p_material_id text,p_brand_id text
  ) RETURNS TABLE (
   material_id text,brand_id text,unit text,physical numeric,reserved numeric,
   stock_value numeric,minimum numeric,updated_at timestamptz,initialised boolean
  ) LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $counted$
   SELECT b.material_id,b.brand_id,b.unit,b.physical,b.reserved,b.stock_value,b.minimum,b.updated_at,
    EXISTS (
     SELECT FROM public.zukait_stock_movements m
     WHERE m.material_id=b.material_id AND m.brand_id=b.brand_id
       AND (m.action='OPENING' OR (m.action='PURCHASE' AND m.physical_delta>0))
    )
   FROM public.zukait_stock_balances b
   JOIN public.zukait_stock_material_keys k ON k.material_id=b.material_id
   WHERE (p_department IS NULL OR (k.active AND k.department IN (p_department,'Both')))
     AND (p_material_id IS NULL OR b.material_id=p_material_id)
     AND (p_brand_id IS NULL OR b.brand_id=p_brand_id)
   ORDER BY b.material_id,b.brand_id
   OFFSET greatest(0,least(20,coalesce(p_page,0)))*100 LIMIT 101
  $counted$;
 END IF;
END
$migration$;
REVOKE ALL ON FUNCTION public.zukait_stock_counted_page(integer,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_counted_page(integer,text,text,text) TO service_role;
