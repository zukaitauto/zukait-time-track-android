-- Isolated candidate: assignment compare-and-set primitive.
-- Not an API endpoint. Caller must hold the shared employee transaction lock,
-- validate the complete business transition and commit audit/projection together.
create or replace function private.qa_e1_assignment_cas(
 p_id text, p_expected jsonb, p_value jsonb
) returns void language plpgsql security invoker set search_path = pg_catalog
as $fn$
declare current_record jsonb;
begin
 if p_id is null or btrim(p_id)='' or jsonb_typeof(p_expected) is distinct from 'object'
 or jsonb_typeof(p_value) is distinct from 'object'
 or p_expected->>'id' is distinct from p_id or p_value->>'id' is distinct from p_id
 or nullif(p_expected->>'emp','') is null
 or p_expected->>'emp' is distinct from p_value->>'emp'
 or p_expected->>'job' is distinct from p_value->>'job' then
 raise exception 'time_assignment_invalid';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('qa_timer_employee:'||(p_expected->>'emp'),0));
 select record into current_record from private.qa_timer_assignment_records where id=p_id for update;
 if not found or current_record is distinct from p_expected then
 raise exception 'time_allocation_changed';
 end if;
 update private.qa_timer_assignment_records set record=p_value,record_revision=record_revision+1 where id=p_id;
end;
$fn$;
revoke all on function private.qa_e1_assignment_cas(text,jsonb,jsonb) from public,anon,authenticated,service_role;
