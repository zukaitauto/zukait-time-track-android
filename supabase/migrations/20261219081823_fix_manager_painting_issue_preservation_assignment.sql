-- Source-history reconciliation for the already-applied production correction.
-- This file records the exact intermediate function revision in Supabase migration history.
create or replace function private.preserve_manager_painting_actual_receipts(p_current jsonb,p_candidate jsonb)
returns jsonb language plpgsql immutable security definer set search_path to ''
as $function$
declare
 old_actuals jsonb:=coalesce(p_current#>'{consumables,actuals}','[]'::jsonb);
 new_actuals jsonb:=coalesce(p_candidate#>'{consumables,actuals}','[]'::jsonb);
 old_issues jsonb:=coalesce(p_current#>'{consumables,issues}','[]'::jsonb);
 new_issues jsonb:=coalesce(p_candidate#>'{consumables,issues}','[]'::jsonb);
 old_audit jsonb:=coalesce(p_current#>'{consumables,audit}','[]'::jsonb);
 new_audit jsonb:=coalesce(p_candidate#>'{consumables,audit}','[]'::jsonb);
 item jsonb; ids text[]:=array[]::text[]; protected_ids text[]:=array[]::text[];
 kept_ids text[]:=array[]::text[]; result_rows jsonb:='[]'::jsonb;
 result_issues jsonb:='[]'::jsonb; result_audit jsonb:='[]'::jsonb;
begin
 if jsonb_typeof(p_candidate) is distinct from 'object' then return p_candidate; end if;
 if jsonb_typeof(old_actuals)='array' and jsonb_typeof(new_actuals)='array' then
  select coalesce(array_agg(x->>'id'),'{}'::text[]) into protected_ids
  from jsonb_array_elements(old_actuals) x
  where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array' and nullif(x->>'id','') is not null;
  if cardinality(protected_ids)>0 then
   for item in select value from jsonb_array_elements(new_actuals) loop
    if item->>'id'=any(protected_ids) then
     if not (item->>'id'=any(kept_ids)) then
      select x into item from jsonb_array_elements(old_actuals) x
      where x->>'id'=item->>'id' and x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array' limit 1;
      result_rows:=result_rows||jsonb_build_array(item);
      kept_ids:=array_append(kept_ids,item->>'id');
     end if;
    else result_rows:=result_rows||jsonb_build_array(item); end if;
   end loop;
   for item in select x from jsonb_array_elements(old_actuals) x
    where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array'
     and x->>'id'=any(protected_ids) and not (x->>'id'=any(kept_ids))
   loop result_rows:=result_rows||jsonb_build_array(item); end loop;
   new_actuals:=result_rows;
  end if;
 end if;
 if jsonb_typeof(old_issues)='array' and jsonb_typeof(new_issues)='array' then
  select coalesce(array_agg(distinct x->>'id'),'{}'::text[]) into ids
  from jsonb_array_elements(old_issues||new_issues) x
  where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array' and nullif(x->>'id','') is not null;
  if cardinality(ids)>0 then
   select coalesce(array_agg(x->>'id'),'{}'::text[]) into protected_ids
   from jsonb_array_elements(old_issues) x
   where x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array' and nullif(x->>'id','') is not null;
   select coalesce(jsonb_agg(x),'[]'::jsonb) into result_issues
   from jsonb_array_elements(new_issues) x
   where not (x->>'id'=any(ids)) and not (x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array');
   select coalesce(jsonb_agg(x),'[]'::jsonb) into result_rows
   from jsonb_array_elements(old_issues) x
   where x->>'id'=any(protected_ids) or (x->>'department'='Painting' and jsonb_typeof(x->'stockReceipts')='array');
   result_issues:=result_issues||result_rows;
   new_issues:=result_issues;
   select coalesce(jsonb_agg(x order by n),'[]'::jsonb) into result_audit
   from jsonb_array_elements(old_audit) with ordinality a(x,n)
   where x->>'entityId'=any(ids);
   select coalesce(jsonb_agg(x order by n),'[]'::jsonb) into result_rows
   from jsonb_array_elements(new_audit) with ordinality a(x,n)
   where not (x->>'entityId'=any(ids));
   new_audit:=result_rows||result_audit;
  end if;
 end if;
 if jsonb_typeof(p_candidate->'consumables')='object' then
  return jsonb_set(jsonb_set(jsonb_set(p_candidate,'{consumables,actuals}',new_actuals,true),
   '{consumables,issues}',new_issues,true),'{consumables,audit}',new_audit,true);
 end if;
 return p_candidate;
end;
$function$;
