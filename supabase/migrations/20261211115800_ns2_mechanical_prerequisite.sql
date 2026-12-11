-- Mechanical stock prerequisites for NS2; install before signed stock commands.
CREATE TABLE IF NOT EXISTS public.zukait_stock_mechanical_issues (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 job_card text NOT NULL CHECK(length(job_card) BETWEEN 1 AND 36),
 issue_kind text NOT NULL CHECK(issue_kind IN ('issued','additional')),
 actor_id text NOT NULL, request_id text NOT NULL UNIQUE,
 issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.zukait_stock_mechanical_lines (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 issue_id bigint NOT NULL REFERENCES public.zukait_stock_mechanical_issues(id),
 material_id text NOT NULL, brand_id text NOT NULL,
 unit text NOT NULL CHECK(unit IN ('Liter','kg','Piece')),
 quantity numeric(18,4) NOT NULL CHECK(quantity>0),
 locked_unit_cost numeric(20,8) NOT NULL CHECK(locked_unit_cost>=0),
 locked_cost numeric(20,8) NOT NULL CHECK(locked_cost>=0),
 returned_qty numeric(18,4) NOT NULL DEFAULT 0,
 return_credit numeric(20,8) NOT NULL DEFAULT 0 CHECK(return_credit>=0),
 CHECK(returned_qty>=0 AND returned_qty<=quantity)
);
CREATE TABLE IF NOT EXISTS public.zukait_stock_mechanical_returns (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 line_id bigint NOT NULL REFERENCES public.zukait_stock_mechanical_lines(id),
 request_id text NOT NULL UNIQUE, actor_id text NOT NULL,
 quantity numeric(18,4) NOT NULL CHECK(quantity>0),
 credit numeric(20,8) NOT NULL CHECK(credit>=0),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 180),
 returned_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['zukait_stock_mechanical_issues','zukait_stock_mechanical_lines','zukait_stock_mechanical_returns'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated',t);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO service_role',t);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated',t||'_id_seq');
  EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO service_role',t||'_id_seq');
 END LOOP;
END $$;
