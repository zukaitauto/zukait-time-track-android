-- QA rollback-tested: skip live refresh only when NIL fields alone change.
create or replace function public.zukait_workshop_state_live_status_trigger()
returns trigger language plpgsql set search_path to 'public' as $fn$
begin
 if tg_op='UPDATE' then
  if (new.data - array['pendingMaterialNil','pendingMaterialNilAudit']) is not distinct from (old.data - array['pendingMaterialNil','pendingMaterialNilAudit'])
     and (new.data->'pendingMaterialNil' is distinct from old.data->'pendingMaterialNil' or new.data->'pendingMaterialNilAudit' is distinct from old.data->'pendingMaterialNilAudit') then
   return new;
  end if;
 end if;
 perform public.zukait_refresh_live_status_from_state(new.data,new.revision,coalesce(new.updated_by,'SYSTEM'));
 return new;
end;$fn$;
