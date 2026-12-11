CREATE TABLE IF NOT EXISTS public.zukait_ns2_write_control(id boolean PRIMARY KEY CHECK(id), frozen boolean NOT NULL DEFAULT false);
INSERT INTO public.zukait_ns2_write_control(id) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE public.zukait_ns2_write_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zukait_ns2_write_control FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.zukait_ns2_freeze_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f boolean;
BEGIN
 SELECT frozen INTO STRICT f FROM public.zukait_ns2_write_control WHERE id FOR SHARE;
 IF f THEN
 IF TG_TABLE_NAME='workshop_state' AND TG_OP='UPDATE' THEN
 IF OLD.data->'consumables' IS NOT DISTINCT FROM NEW.data->'consumables' THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'NS2_STOCK_WRITES_FROZEN' USING ERRCODE='55000';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.zukait_ns2_freeze_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_balances FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_movements FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_reservations FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_reservation_lots FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_mechanical_issues FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_mechanical_lines FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_mechanical_returns FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_stock_request_receipts FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_purchase_invoices FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_purchase_invoice_audit FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_purchase_invoice_references FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.zukait_painting_historical_issues FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
CREATE OR REPLACE TRIGGER ns2_freeze_guard BEFORE UPDATE OF data ON public.workshop_state FOR EACH ROW EXECUTE FUNCTION public.zukait_ns2_freeze_guard();
