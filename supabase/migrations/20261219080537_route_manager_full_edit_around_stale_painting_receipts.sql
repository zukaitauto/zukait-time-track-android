-- Route Manager Full Edit through server-authoritative Painting Actual receipt preservation.
-- Existing compact-save behavior and its explicit legacy fallback remain unchanged.
create or replace function public.zukait_manager_full_job_edit_once(
 p_expected_revision bigint,p_data jsonb,p_actor_id text,p_job_card text,p_reason text,p_live jsonb,p_request_key text
) returns jsonb
language plpgsql
set search_path to ''
as $function$
declare saved jsonb; current_data jsonb;
begin
 if p_request_key is null or p_request_key !~ '^[a-f0-9]{64}$' then
  raise exception 'job_edit_invalid_fields';
 end if;
 if not exists(select from public.staff_credentials where user_id=p_actor_id and active and role='Manager')
 then raise exception 'job_edit_manager_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('manager-number:'||p_actor_id||':'||p_request_key,0));
 saved:=public.zukait_manager_number_receipt(p_actor_id,p_request_key);
 if saved is not null then return saved; end if;
 select data into current_data from public.workshop_state
 where id='main' and revision=p_expected_revision;
 if found then
  p_data:=private.preserve_manager_painting_actual_receipts(current_data,p_data);
 end if;
 begin
  saved:=public.zukait_manager_full_job_edit_compact(
   p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live);
 exception when raise_exception then
  if sqlerrm not in ('manager_job_compact_unsupported','manager_job_compact_trigger_state_changed') then raise; end if;
  saved:=public.zukait_manager_full_job_edit(
   p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live);
 end;
 if saved->>'ok'='true' then
  insert into private.workshop_manager_number_receipts(actor_id,request_key,result)
  values(p_actor_id,p_request_key,saved);
 end if;
 return saved;
end;
$function$;
