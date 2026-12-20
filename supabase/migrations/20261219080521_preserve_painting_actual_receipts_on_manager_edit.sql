-- Preserve server-authoritative Painting Actual stock-receipt rows during Manager Full Edit.
-- This changes no snapshot fields and does not weaken the Painting Actual atomic guard.
create or replace function private.preserve_manager_painting_actual_receipts(p_current jsonb,p_candidate jsonb)
returns jsonb language plpgsql immutable security definer set search_path to ''
as $function$
declare
 old_actuals jsonb:=coalesce(p_current#>'{consumables,actuals}','[]'::jsonb);
 new_actuals jsonb:=coalesce(p_candidate#>'{consumables,actuals}','[]'::jsonb);
 item jsonb; old_item jsonb;
 protected_ids text[]:=array[]::text[]; kept_ids text[]:=array[]::text[];
 result_rows jsonb:='[]'::jsonb;
begin
 if jsonb_typeof(old_actuals) is distinct from 'array' or jsonb_typeof(new_actuals) is distinct from 'array'
   or jsonb_typeof(p_candidate) is distinct from 'object' then return p_candidate; end if;
 select coalesce(array_agg(x->>'id'),'{}'::text[]) into protected_ids
 from jsonb_array_elements(old_actuals) x
 where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array' and nullif(x->>'id','') is not null;
 if coalesce(cardinality(protected_ids),0)=0 then return p_candidate; end if;
 for item in select value from jsonb_array_elements(new_actuals) loop
  if item->>'id'=any(protected_ids) then
   if not (item->>'id'=any(kept_ids)) then
    select x into old_item from jsonb_array_elements(old_actuals) x
    where x->>'id'=item->>'id' and x->>'department'='Painting'
      and jsonb_typeof(x->'stockReceipts')='array' limit 1;
    result_rows:=result_rows||jsonb_build_array(old_item);
    kept_ids:=array_append(kept_ids,item->>'id');
   end if;
  else result_rows:=result_rows||jsonb_build_array(item); end if;
 end loop;
 for old_item in select x from jsonb_array_elements(old_actuals) x
  where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array'
   and x->>'id'=any(protected_ids) and not (x->>'id'=any(kept_ids))
 loop result_rows:=result_rows||jsonb_build_array(old_item); end loop;
 if jsonb_typeof(p_candidate->'consumables')='object' then
  return jsonb_set(p_candidate,'{consumables,actuals}',result_rows,true);
 end if;
 return jsonb_set(p_candidate,'{consumables}',
  jsonb_set(coalesce(p_candidate->'consumables','{}'::jsonb),'{actuals}',result_rows,true),true);
end;
$function$;
