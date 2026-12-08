-- Staged authoritative price lookup for negative stock transactions.
-- Server only; no client-supplied price and no historical cost updates.
CREATE OR REPLACE FUNCTION public.zukait_stock_effective_price(p_material text,p_brand text,p_at timestamptz)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v_price numeric;
BEGIN
 SELECT (p->>'pricePerUnit')::numeric INTO v_price
 FROM public.workshop_state ws
 CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
 CASE WHEN pg_catalog.jsonb_typeof(ws.data->'consumables'->'prices')='array'
 THEN ws.data->'consumables'->'prices' ELSE '[]'::jsonb END) p
 WHERE ws.id='main' AND p->>'materialId'=p_material AND p->>'brandId'=p_brand
 AND p->>'voided' IS DISTINCT FROM 'true'
 AND (p->>'effectiveFrom')::numeric <= extract(epoch from p_at)*1000
 ORDER BY (p->>'effectiveFrom')::numeric DESC,p->>'id' DESC LIMIT 1;
 IF v_price IS NULL OR v_price<0 THEN RAISE EXCEPTION 'STOCK_EFFECTIVE_PRICE_REQUIRED' USING ERRCODE='22023'; END IF;
 RETURN v_price;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_effective_price(text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_effective_price(text,text,timestamptz) TO service_role;
