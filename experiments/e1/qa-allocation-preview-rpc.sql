-- QA preview only: deliberately roll back the candidate writes before returning.
begin;
create or replace function public.qa_e1_allocation_preview(p_actor_id text,p_request_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare receipt jsonb;
begin
 begin
  receipt:=private.qa_e1_allocate_operational_candidate(p_actor_id,'ALLOCATE_NEW',p_request_id,p_payload,p_actor_id);
  raise exception using errcode='ZQ001',message='qa_preview_rollback';
 exception when sqlstate 'ZQ001' then
  if sqlerrm<>'qa_preview_rollback' or receipt is null then raise; end if;
 end;
 return jsonb_build_object('ok',true,'preview_only',true,'persisted',false,'receipt',receipt-'confirmed'-'ok');
end $fn$;
revoke all on function public.qa_e1_allocation_preview(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qa_e1_allocation_preview(text,text,jsonb) to service_role;
commit;