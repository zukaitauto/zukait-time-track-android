-- Quantity-only acceptance test; does not exercise the authenticated RPC.
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES (0,7,7,4,-4),(10,7,7,4,6),(0,7,7,0,0),(-2,9,7,4,-8),(0,7,7,7,-7)) AS t(physical,reserved,assigned,actual,expected) LOOP
 IF (r.physical-r.actual)-(r.reserved-r.assigned) <> r.expected THEN RAISE EXCEPTION 'NS2 unused reservation reconciliation failed'; END IF;
 END LOOP;
END $$;
