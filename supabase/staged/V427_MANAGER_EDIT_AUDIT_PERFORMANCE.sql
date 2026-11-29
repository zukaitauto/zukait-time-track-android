-- V427: preserve exact compact audit semantics, reduce history comparison/copies.
-- Service-only helpers; no workshop data changes. Existing delta format unchanged.
begin;
do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='private.workshop_manager_edit_delta(jsonb,jsonb,text)'::regprocedure)<>'1b086b95ad29f5742ca695f50c2464c0'
 or (select md5(prosrc) from pg_proc where oid='private.undo_workshop_manager_edit(jsonb,jsonb)'::regprocedure)<>'fa87ac3ddafb6ae6d4bdc58cae6ad86c'
 then raise exception 'V427 manager audit helper baseline mismatch';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.workshop_manager_edit_delta(p_before jsonb, p_after jsonb, p_job_no text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  section text;
  old_items jsonb;
  new_items jsonb;
  changes jsonb;
  delta jsonb := '{}'::jsonb;
  old_count integer;
begin
  if (p_before - array['jobs','assign','jobEdits','suggestedEdits'])
     is distinct from (p_after - array['jobs','assign','jobEdits','suggestedEdits']) then
    return null;
  end if;

  foreach section in array array['jobs','assign'] loop
    old_items := coalesce(p_before->section,'[]'::jsonb);
    new_items := coalesce(p_after->section,'[]'::jsonb);
    if jsonb_typeof(old_items)<>'array' or jsonb_typeof(new_items)<>'array'
       or jsonb_array_length(old_items)<>jsonb_array_length(new_items)
       or (p_before ? section) is distinct from (p_after ? section) then
      return null;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'position',o.pos-1,'before',o.item,'after',n.item
    ) order by o.pos),'[]'::jsonb)
    into changes
    from jsonb_array_elements(old_items) with ordinality o(item,pos)
    join jsonb_array_elements(new_items) with ordinality n(item,pos) using(pos)
    where o.item is distinct from n.item;
    if exists (
      select from jsonb_array_elements(changes) c
      where c#>>array['before',case section when 'jobs' then 'no' else 'job' end] is distinct from p_job_no
         or c#>>array['after',case section when 'jobs' then 'no' else 'job' end] is distinct from p_job_no
    ) then return null; end if;
    delta := jsonb_set(delta,array[section],changes);
  end loop;

  foreach section in array array['jobEdits','suggestedEdits'] loop
    old_items := coalesce(p_before->section,'[]'::jsonb);
    new_items := coalesce(p_after->section,'[]'::jsonb);
    if jsonb_typeof(old_items)<>'array' or jsonb_typeof(new_items)<>'array' then return null; end if;
    old_count := jsonb_array_length(old_items);
    if jsonb_array_length(new_items)<old_count then return null; end if;
    if jsonb_array_length(new_items)=old_count then
      if old_items is distinct from new_items then return null; end if;
      changes:='[]'::jsonb;
    else
      -- Compare the complete historical prefix once instead of extracting a
      -- growing JSONB array element repeatedly for every historical row.
      if old_count>0 and old_items is distinct from jsonb_path_query_array(
        new_items,'$[0 to $lastOld]',jsonb_build_object('lastOld',old_count-1)
      ) then return null; end if;
      -- Extract only the appended range without materializing the whole audit array.
      changes:=jsonb_path_query_array(new_items,'$[$first to last]',
        jsonb_build_object('first',old_count));
    end if;
    if exists (select from jsonb_array_elements(changes) c where c->>'job' is distinct from p_job_no)
    then return null; end if;
    delta := jsonb_set(delta,array[section],jsonb_build_object(
      'count',old_count,'was_present',p_before ? section,
      'is_present',p_after ? section,'added',changes));
  end loop;
  return delta;
end;
$function$;
CREATE OR REPLACE FUNCTION private.undo_workshop_manager_edit(p_state jsonb, p_delta jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  section text;
  change jsonb;
  entry jsonb;
  items jsonb;
  old_count integer;
  idx integer;
begin
  foreach section in array array['jobs','assign'] loop
    for change in select value from jsonb_array_elements(p_delta->section) loop
      idx := (change->>'position')::integer;
      if p_state#>array[section,idx::text] is distinct from change->'after' then
        raise exception 'manager_job_delta_does_not_match';
      end if;
      p_state := jsonb_set(p_state,array[section,idx::text],change->'before',false);
    end loop;
  end loop;
  foreach section in array array['jobEdits','suggestedEdits'] loop
    change := p_delta->section;
    items := coalesce(p_state->section,'[]'::jsonb);
    old_count := (change->>'count')::integer;
    if (p_state ? section) is distinct from (change->>'is_present')::boolean
       or jsonb_array_length(items)<>old_count+jsonb_array_length(change->'added') then
      raise exception 'manager_job_delta_does_not_match';
    end if;
    idx := jsonb_array_length(items)-1;
    for entry in select a.value from jsonb_array_elements(change->'added') with ordinality a(value,pos)
                 order by a.pos desc loop
      if items->idx is distinct from entry then raise exception 'manager_job_delta_does_not_match'; end if;
      items := items-idx;
      idx := idx-1;
    end loop;
    if (change->>'was_present')::boolean then
      -- No-op audit sections need no full-state JSONB copy.
      if jsonb_array_length(change->'added')>0 or not (p_state ? section) then
        p_state := jsonb_set(p_state,array[section],items);
      end if;
    elsif p_state ? section then
      p_state := p_state-section;
    end if;
  end loop;
  return p_state;
end;
$function$;
revoke all on function private.workshop_manager_edit_delta(jsonb,jsonb,text) from public,anon,authenticated;
revoke all on function private.undo_workshop_manager_edit(jsonb,jsonb) from public,anon,authenticated;
commit;
