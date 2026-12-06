-- Install in rehearsal databases only. A cutover transaction must attach this
-- trigger under an exclusive table lock after backfill and reconciliation.
-- While attached, no legacy path may alter the row-authoritative sections,
-- even when its expected snapshot revision is current.
CREATE FUNCTION qa_b1.fence_legacy_workshop_state() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE section text;
BEGIN
 IF TG_OP <> 'UPDATE' THEN
  RAISE EXCEPTION 'row_authority_snapshot_replacement_forbidden' USING ERRCODE='55000';
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR jsonb_typeof(NEW.data) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'row_authority_snapshot_replacement_forbidden' USING ERRCODE='55000';
 END IF;
 FOREACH section IN ARRAY ARRAY[
   'jobs','assign','sessions','employeeTimeActionAudit','lastActions',
   'jobEdits','suggestedEdits','corrections','reworkLogs','reopenLogs','reworks'
 ] LOOP
  IF NEW.data->section IS DISTINCT FROM OLD.data->section THEN
   RAISE EXCEPTION 'row_authority_legacy_write_blocked: %', section USING ERRCODE='55000';
  END IF;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION qa_b1.fence_legacy_workshop_state() FROM PUBLIC,anon,authenticated,service_role;
