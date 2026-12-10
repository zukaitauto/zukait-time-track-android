-- Read the existing approved effective-dated master only when inventory valuation is unavailable.
CREATE OR REPLACE FUNCTION public.zukait_stock_assignment_price(p_material text,p_brand text,p_unit text)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v_price numeric;
BEGIN
 SELECT (p->>'pricePerUnit')::numeric INTO v_price
 FROM public.workshop_state w CROSS JOIN LATERAL jsonb_array_elements(w.data->'consumables'->'prices') p
 WHERE w.id='main' AND p->>'materialId'=p_material AND p->>'brandId'=p_brand AND p->>'unit'=p_unit
 AND p->>'voided' IS DISTINCT FROM 'true'
 AND (p->>'effectiveFrom')::numeric <= extract(epoch from now())*1000
 ORDER BY (p->>'effectiveFrom')::numeric DESC,(p->>'createdAt')::numeric DESC NULLS LAST,p->>'id' DESC LIMIT 1;
 IF v_price IS NULL OR v_price<0 OR v_price::text IN ('NaN','Infinity','-Infinity') THEN
 RAISE EXCEPTION 'APPROVED_MATERIAL_PRICE_REQUIRED' USING errcode='22023'; END IF;
 RETURN v_price;
END $$;
REVOKE ALL ON FUNCTION public.zukait_stock_assignment_price(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_stock_assignment_price(text,text,text) TO service_role;
