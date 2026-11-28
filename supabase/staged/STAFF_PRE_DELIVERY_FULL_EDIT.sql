-- Staged, separate pre-delivery staff edit transactions; originals remain Manager-only.
-- Derived from the exact production functions below (hashes recorded for review).
-- zukait_commit_workshop_manager_state: f9274c439eb105fe8d3f0bb4e704d315
-- zukait_manager_full_job_edit: 01faf543a75caced4b9d9e240dc5adf4
-- zukait_manager_full_job_edit_before_location_v1: 147b252ad5a412b2cafedd2998ebadc7
-- zukait_manager_full_job_edit_before_location_v1_compact: 02beaf266dca2369cc04aa2dcd57322b
-- zukait_manager_full_job_edit_compact: 659fad5f6f95e3974ce03cdba6d462c7
-- zukait_manager_linked_full_job_edit: b1917feb9186e95d08539662d8da9c98
-- zukait_manager_linked_full_job_edit_compact: 94f2d9d69e4dcd10536e01cc664203f2
begin;
CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_staff_edit(p_expected_revision bigint, p_data jsonb, p_changed_by text, p_live jsonb, p_job_no text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_revision bigint;
  v_current jsonb;
  v_current_updated_at timestamptz;
  v_current_updated_by text;
  v_next bigint;
  v_item jsonb;
  v_ids text[];
  v_saved jsonb;
  v_delta jsonb;
begin
  if nullif(p_job_no,'') is null or p_expected_revision is null
     or not exists (select from public.staff_credentials where user_id=p_changed_by and active and role in ('Supervisor','Receptionist')) then
    raise exception 'job_edit_manager_required';
  end if;
  select revision, data, updated_at, updated_by
    into v_revision, v_current, v_current_updated_at, v_current_updated_by
    from public.workshop_state
   where id = 'main'
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing', 'revision', 0);
  end if;

  if v_revision <> p_expected_revision then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'revision', v_revision
    );
  end if;

  -- An identical submission is not a new business revision. Keep CAS above this guard.
  v_next := v_revision;
  if v_current is distinct from coalesce(p_data, '{}'::jsonb) then
  v_delta := private.workshop_manager_edit_delta(v_current,p_data,p_job_no);
  if v_delta is null then
    raise exception 'manager_job_compact_unsupported';
  end if;

  v_next := v_revision + 1;

  update public.workshop_state
     set revision = v_next,
         data = coalesce(p_data, '{}'::jsonb),
         updated_at = now(),
         updated_by = p_changed_by
   where id = 'main' returning data into v_saved;
  if v_saved is distinct from p_data then
    v_delta := private.workshop_manager_edit_delta(v_current,v_saved,p_job_no);
  end if;
  if v_delta is null or private.undo_workshop_manager_edit(v_saved,v_delta) is distinct from v_current then
    raise exception 'manager_job_compact_trigger_state_changed';
  end if;
  insert into private.workshop_manager_edit_revision(prior_revision,prior_updated_at,prior_updated_by,delta)
  values (v_revision,v_current_updated_at,v_current_updated_by,v_delta);

  end if;

  v_ids := array[]::text[];

  for v_item in
    select value from jsonb_array_elements(coalesce(p_live, '[]'::jsonb))
  loop
    if nullif(v_item->>'employee_id','') is null then
      continue;
    end if;

    v_ids := array_append(v_ids, v_item->>'employee_id');

    insert into public.workshop_live_status(
      employee_id, employee_name, department, status,
      job_no, assignment_id, session_id, session_start,
      suggested_minutes, vehicle, registration, overtime,
      state_revision, updated_at, updated_by
    ) values (
      v_item->>'employee_id',
      coalesce(v_item->>'employee_name', v_item->>'employee_id'),
      coalesce(v_item->>'department',''),
      case
        when v_item->>'status' in ('Available','Working','Paused','ID001','Overtime')
          then v_item->>'status'
        else 'Available'
      end,
      nullif(v_item->>'job_no',''),
      nullif(v_item->>'assignment_id',''),
      nullif(v_item->>'session_id',''),
      nullif(v_item->>'session_start','')::bigint,
      coalesce(nullif(v_item->>'suggested_minutes','')::numeric,0),
      coalesce(v_item->>'vehicle',''),
      coalesce(v_item->>'registration',''),
      coalesce((v_item->>'overtime')::boolean,false),
      v_next,
      now(),
      p_changed_by
    )
    on conflict (employee_id) do update set
      employee_name = excluded.employee_name,
      department = excluded.department,
      status = excluded.status,
      job_no = excluded.job_no,
      assignment_id = excluded.assignment_id,
      session_id = excluded.session_id,
      session_start = excluded.session_start,
      suggested_minutes = excluded.suggested_minutes,
      vehicle = excluded.vehicle,
      registration = excluded.registration,
      overtime = excluded.overtime,
      state_revision = excluded.state_revision,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
    where row(workshop_live_status.employee_name, workshop_live_status.department, workshop_live_status.status, workshop_live_status.job_no, workshop_live_status.assignment_id, workshop_live_status.session_id, workshop_live_status.session_start, workshop_live_status.suggested_minutes, workshop_live_status.vehicle, workshop_live_status.registration, workshop_live_status.overtime, workshop_live_status.state_revision, workshop_live_status.updated_by)
      is distinct from row(excluded.employee_name, excluded.department, excluded.status, excluded.job_no, excluded.assignment_id, excluded.session_id, excluded.session_start, excluded.suggested_minutes, excluded.vehicle, excluded.registration, excluded.overtime, excluded.state_revision, excluded.updated_by);
  end loop;

  if coalesce(array_length(v_ids,1),0) = 0 then
    delete from public.workshop_live_status;
  else
    delete from public.workshop_live_status
     where not (employee_id = any(v_ids));
  end if;

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_edit_linked(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rc public.workshop_receptions; snapshot public.workshop_state; j jsonb; company bigint; kind text; corrected_details jsonb; result jsonb; account text;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Match the established Reception -> state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 select x into j from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if j is null then raise exception 'reception_job_not_found'; end if;
 if rc.rc_no is not null then
  kind:=upper(j->>'jobType');
  if kind not in ('CASH','CREDIT','INSURANCE') then raise exception 'reception_invalid_job_type'; end if;
  if kind='INSURANCE' then
   select id into company from public.workshop_insurance_companies where name=j->>'insuranceCompany' and (active or id=rc.insurance_id);
   if company is null then raise exception 'reception_insurance_required'; end if;
  end if;
  if kind='CREDIT' then
   account:=coalesce(nullif(rc.credit_account,''),nullif(j->>'customer',''),nullif(j->>'customerName',''));
   if account is null then raise exception 'reception_credit_account_required'; end if;
  end if;
  corrected_details:=rc.details||jsonb_build_object('make',j->>'make','model',j->>'model','year',coalesce(j->>'year',''),'registration',j->>'reg','vin',coalesce(j->>'vin',''),'customer',coalesce(j->>'customer',j->>'customerName',''),'contact',coalesce(j->>'mobile',''),'claim',coalesce(j->>'claimNo',''));
  if corrected_details is distinct from rc.details or kind<>rc.job_type or company is distinct from rc.insurance_id or account is distinct from rc.credit_account then
   insert into public.workshop_reception_audit(rc_no,operation,actor_id,before_data,after_data,reason) values(rc.rc_no,'EDIT',p_actor_id,to_jsonb(rc),jsonb_build_object('details',corrected_details,'job_type',kind,'insurance_id',company,'credit_account',account,'approval_status',case when rc.job_type<>kind and kind='INSURANCE' then 'WAITING' else rc.approval_status end),p_reason);
   update public.workshop_receptions set details=corrected_details,job_type=kind,insurance_id=company,credit_account=account,manager_classification_id=coalesce((select a.id from public.workshop_job_classification_audit a where a.job_card=p_job_card and a.transaction_id=txid_current() order by a.id desc limit 1),rc.manager_classification_id),approval_status=case when rc.job_type<>kind and kind='INSURANCE' then 'WAITING' else rc.approval_status end,updated_by=p_actor_id where rc_no=rc.rc_no;
  end if;
 end if;
 select * into snapshot from public.workshop_state where id='main';
 result:=public.zukait_commit_workshop_state_v2(snapshot.revision,p_data,p_actor_id,p_live);
 if not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 select x into j from public.workshop_state s,jsonb_array_elements(s.data->'jobs') x where s.id='main' and x->>'no'=p_job_card;
 return result||jsonb_build_object('job',j);
end $function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_edit_linked_compact(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rc public.workshop_receptions; snapshot public.workshop_state; before_projection public.workshop_state; j jsonb; company bigint; kind text; corrected_details jsonb; result jsonb; account text;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Match the established Reception -> state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 select x into j from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if j is null then raise exception 'reception_job_not_found'; end if;
 if rc.rc_no is not null then
  kind:=upper(j->>'jobType');
  if kind not in ('CASH','CREDIT','INSURANCE') then raise exception 'reception_invalid_job_type'; end if;
  if kind='INSURANCE' then
   select id into company from public.workshop_insurance_companies where name=j->>'insuranceCompany' and (active or id=rc.insurance_id);
   if company is null then raise exception 'reception_insurance_required'; end if;
  end if;
  if kind='CREDIT' then
   account:=coalesce(nullif(rc.credit_account,''),nullif(j->>'customer',''),nullif(j->>'customerName',''));
   if account is null then raise exception 'reception_credit_account_required'; end if;
  end if;
  corrected_details:=rc.details||jsonb_build_object('make',j->>'make','model',j->>'model','year',coalesce(j->>'year',''),'registration',j->>'reg','vin',coalesce(j->>'vin',''),'customer',coalesce(j->>'customer',j->>'customerName',''),'contact',coalesce(j->>'mobile',''),'claim',coalesce(j->>'claimNo',''));
  if corrected_details is distinct from rc.details or kind<>rc.job_type or company is distinct from rc.insurance_id or account is distinct from rc.credit_account then
   insert into public.workshop_reception_audit(rc_no,operation,actor_id,before_data,after_data,reason) values(rc.rc_no,'EDIT',p_actor_id,to_jsonb(rc),jsonb_build_object('details',corrected_details,'job_type',kind,'insurance_id',company,'credit_account',account,'approval_status',case when rc.job_type<>kind and kind='INSURANCE' then 'WAITING' else rc.approval_status end),p_reason);
   perform set_config('zukait.compact_reception_projection',
     jsonb_build_array(txid_current(),rc.rc_no,p_job_card,p_actor_id)::text,true);
   update public.workshop_receptions set details=corrected_details,job_type=kind,insurance_id=company,credit_account=account,manager_classification_id=coalesce((select a.id from public.workshop_job_classification_audit a where a.job_card=p_job_card and a.transaction_id=txid_current() order by a.id desc limit 1),rc.manager_classification_id),approval_status=case when rc.job_type<>kind and kind='INSURANCE' then 'WAITING' else rc.approval_status end,updated_by=p_actor_id where rc_no=rc.rc_no;
   perform set_config('zukait.compact_reception_projection','',true);
  end if;
 end if;
 before_projection:=snapshot;
 select * into snapshot from public.workshop_state where id='main';
 perform private.capture_manager_job_projection(before_projection,snapshot,p_job_card);
 result:=public.zukait_commit_workshop_staff_edit(snapshot.revision,p_data,p_actor_id,p_live,p_job_card);
 if not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 select x into j from public.workshop_state s,jsonb_array_elements(s.data->'jobs') x where s.id='main' and x->>'no'=p_job_card;
 return result||jsonb_build_object('job',j);
end $function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_edit_identity(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare original public.workshop_direct_job_identity; snapshot public.workshop_state; j jsonb; new_identity jsonb; result jsonb; company bigint; previous_job jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve Reception/direct-identity -> workshop-state lock order.
 perform 1 from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict');end if;
 select x into previous_job from jsonb_array_elements(coalesce(snapshot.data->'jobs','[]')) x where x->>'no'=p_job_card;
 select x into j from jsonb_array_elements(coalesce(p_data->'jobs','[]')) x where x->>'no'=p_job_card;
 if previous_job is null or j is null then raise exception 'reception_job_not_found';end if;
 if upper(trim(coalesce(previous_job->>'jobType',''))) in ('','CASH','CREDIT') and upper(j->>'jobType')='INSURANCE' then
  if not exists(select 1 from public.workshop_insurance_companies where name=j->>'insuranceCompany' and active) then raise exception 'reception_insurance_required';end if;
  insert into public.workshop_job_classification_audit(job_card,actor_id,reason,expected_revision,transaction_id,before_data,after_data,after_identity)
  values(p_job_card,p_actor_id,trim(p_reason),p_expected_revision,txid_current(),previous_job,j,public.zukait_classification_identity(j));
 end if;
 if exists(select 1 from public.workshop_receptions where job_card=p_job_card) then return public.zukait_staff_edit_linked(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live); end if;
 select * into original from public.workshop_direct_job_identity where job_card=p_job_card for update;
 if not found then return public.zukait_staff_edit_linked(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live); end if;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return '{"ok":false,"code":"conflict"}'::jsonb; end if;
 select x into j from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if j is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(upper(j->>'jobType'),'') not in ('CASH','CREDIT','INSURANCE') then raise exception 'reception_invalid_job_type'; end if;
 if upper(j->>'jobType')='INSURANCE' then
  select id into company from public.workshop_insurance_companies where name=j->>'insuranceCompany';
  if company is null then raise exception 'reception_insurance_required'; end if;
  if not exists(select 1 from public.workshop_direct_job_approvals where job_card=p_job_card and job_type='INSURANCE') and upper(coalesce(original.identity->>'jobType',''))<>'INSURANCE' and not public.zukait_manager_classification_valid(p_job_card,previous_job,j,p_expected_revision) then raise exception 'reception_external_approval_required'; end if;
 end if;
 if upper(j->>'jobType')='CREDIT' then j:=j||jsonb_build_object('creditAccount',coalesce(nullif(original.identity->>'creditAccount',''),nullif(j->>'customer','')));if nullif(j->>'creditAccount','') is null then raise exception 'reception_credit_account_required'; end if; else j:=j-'creditAccount'; end if;
 new_identity:=public.zukait_direct_identity(j);
 if new_identity is distinct from original.identity then
  update public.workshop_direct_job_identity set identity=new_identity where job_card=p_job_card;
  insert into public.workshop_direct_job_audit(job_card,actor_id,before_data,after_data,reason) values(p_job_card,p_actor_id,original.identity,new_identity,p_reason);
 end if;
 result:=public.zukait_commit_workshop_state_v2(p_expected_revision,p_data,p_actor_id,p_live);
 if not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 select x into j from public.workshop_state s,jsonb_array_elements(s.data->'jobs') x where s.id='main' and x->>'no'=p_job_card;
 return result||jsonb_build_object('job',j);
end $function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_edit_identity_compact(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare original public.workshop_direct_job_identity; snapshot public.workshop_state; j jsonb; new_identity jsonb; result jsonb; company bigint; previous_job jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve Reception/direct-identity -> workshop-state lock order.
 perform 1 from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict');end if;
 select x into previous_job from jsonb_array_elements(coalesce(snapshot.data->'jobs','[]')) x where x->>'no'=p_job_card;
 select x into j from jsonb_array_elements(coalesce(p_data->'jobs','[]')) x where x->>'no'=p_job_card;
 if previous_job is null or j is null then raise exception 'reception_job_not_found';end if;
 if upper(trim(coalesce(previous_job->>'jobType',''))) in ('','CASH','CREDIT') and upper(j->>'jobType')='INSURANCE' then
  if not exists(select 1 from public.workshop_insurance_companies where name=j->>'insuranceCompany' and active) then raise exception 'reception_insurance_required';end if;
  insert into public.workshop_job_classification_audit(job_card,actor_id,reason,expected_revision,transaction_id,before_data,after_data,after_identity)
  values(p_job_card,p_actor_id,trim(p_reason),p_expected_revision,txid_current(),previous_job,j,public.zukait_classification_identity(j));
 end if;
 if exists(select 1 from public.workshop_receptions where job_card=p_job_card) then return public.zukait_staff_edit_linked_compact(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live); end if;
 select * into original from public.workshop_direct_job_identity where job_card=p_job_card for update;
 if not found then return public.zukait_staff_edit_linked_compact(p_expected_revision,p_data,p_actor_id,p_job_card,p_reason,p_live); end if;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return '{"ok":false,"code":"conflict"}'::jsonb; end if;
 select x into j from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if j is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(upper(j->>'jobType'),'') not in ('CASH','CREDIT','INSURANCE') then raise exception 'reception_invalid_job_type'; end if;
 if upper(j->>'jobType')='INSURANCE' then
  select id into company from public.workshop_insurance_companies where name=j->>'insuranceCompany';
  if company is null then raise exception 'reception_insurance_required'; end if;
  if not exists(select 1 from public.workshop_direct_job_approvals where job_card=p_job_card and job_type='INSURANCE') and upper(coalesce(original.identity->>'jobType',''))<>'INSURANCE' and not public.zukait_manager_classification_valid(p_job_card,previous_job,j,p_expected_revision) then raise exception 'reception_external_approval_required'; end if;
 end if;
 if upper(j->>'jobType')='CREDIT' then j:=j||jsonb_build_object('creditAccount',coalesce(nullif(original.identity->>'creditAccount',''),nullif(j->>'customer','')));if nullif(j->>'creditAccount','') is null then raise exception 'reception_credit_account_required'; end if; else j:=j-'creditAccount'; end if;
 new_identity:=public.zukait_direct_identity(j);
 if new_identity is distinct from original.identity then
  update public.workshop_direct_job_identity set identity=new_identity where job_card=p_job_card;
  insert into public.workshop_direct_job_audit(job_card,actor_id,before_data,after_data,reason) values(p_job_card,p_actor_id,original.identity,new_identity,p_reason);
 end if;
 result:=public.zukait_commit_workshop_staff_edit(p_expected_revision,p_data,p_actor_id,p_live,p_job_card);
 if not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 select x into j from public.workshop_state s,jsonb_array_elements(s.data->'jobs') x where s.id='main' and x->>'no'=p_job_card;
 return result||jsonb_build_object('job',j);
end $function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_full_job_edit(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rc public.workshop_receptions; snapshot public.workshop_state; old_job jsonb; next_job jsonb;
 desired text; prior_location text; movement_date date; movement_at timestamptz; last_movement_at timestamptz; moved boolean:=false; result jsonb; next_live jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve the established Reception -> direct identity -> workshop state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 select x into old_job from jsonb_array_elements(snapshot.data->'jobs') x where x->>'no'=p_job_card;
 select x into next_job from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if old_job is null or next_job is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(old_job->>'delivered','false')='true' or upper(trim(coalesce(old_job->>'status','')))='DELIVERED'
    or nullif(old_job->>'deliveryDate','') is not null or coalesce(old_job->>'deliveredAt','') not in ('','0','false') then raise exception 'job_edit_manager_required';end if;
 if coalesce(old_job->>'cancelled','false')='true' or coalesce(old_job->>'archived','false')='true' or coalesce(old_job->>'deleted','false')='true' or p_job_card='ID001' or upper(coalesce(old_job->>'status','')) in ('CANCELLED','ARCHIVED','DELETED') then raise exception 'job_not_available';end if;
 if (snapshot.data-'jobs'-'jobEdits') is distinct from (p_data-'jobs'-'jobEdits') or
    (select jsonb_agg(x order by ord) from jsonb_array_elements(snapshot.data->'jobs') with ordinality a(x,ord) where x->>'no'<>p_job_card)
     is distinct from (select jsonb_agg(x order by ord) from jsonb_array_elements(p_data->'jobs') with ordinality a(x,ord) where x->>'no'<>p_job_card)
    or (select count(*) from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card)<>1
    or (select count(*) from jsonb_array_elements(snapshot.data->'jobs') x where x->>'no'=p_job_card)<>1
    or (old_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements']) is distinct from (next_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements'])
    or coalesce((next_job->>'editRevision')::bigint,-1)<>coalesce((old_job->>'editRevision')::bigint,0)+1
    or jsonb_array_length(coalesce(p_data->'jobEdits','[]'))<>jsonb_array_length(coalesce(snapshot.data->'jobEdits','[]'))+1
    or coalesce(p_data->'jobEdits','[]')- (jsonb_array_length(p_data->'jobEdits')-1) is distinct from coalesce(snapshot.data->'jobEdits','[]')
    or (p_data->'jobEdits'->-1->>'by') is distinct from p_actor_id
    or (p_data->'jobEdits'->-1->>'job') is distinct from p_job_card
    or (p_data->'jobEdits'->-1->>'reason') is distinct from trim(p_reason)
    or (nullif(old_job->>'finalInvoiceAmount','') is not null and (old_job->'amount' is distinct from next_job->'amount' or old_job->'invoiceDate' is distinct from next_job->'invoiceDate'))
    or (upper(coalesce(old_job->>'jobType',''))<>'INSURANCE' and upper(coalesce(next_job->>'jobType',''))='INSURANCE') then
   raise exception 'job_edit_protected_fields';end if;

 prior_location:=coalesce(rc.location,old_job->>'receptionLocation','VIW');
 desired:=coalesce(next_job->>'receptionLocation',prior_location);
 if desired not in ('VIW','VWC') then raise exception 'reception_vehicle_location_invalid'; end if;
 if desired<>prior_location then
  if coalesce((old_job->>'delivered')::boolean,false) or coalesce((old_job->>'cancelled')::boolean,false)
    or coalesce((old_job->>'archived')::boolean,false) or upper(coalesce(old_job->>'status','')) in ('DELIVERED','CANCELLED','ARCHIVED','DELETED')
    or rc.closed_at is not null or rc.released_date is not null or rc.outcome is not null then raise exception 'reception_vehicle_location_closed'; end if;
  if rc.rc_no is not null then
   if rc.repair_status='CTL' and desired='VWC' then raise exception 'reception_ctl_release_required'; end if;
   -- Effective date is selected in Oman; recorded_at remains the real audit time.
   begin
    movement_date:=coalesce(nullif(next_job->>'receptionLocationDate','')::date,(now() at time zone 'Asia/Muscat')::date);
   exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'reception_vehicle_location_invalid_date';
   end;
   select max(occurred_at) into last_movement_at from public.workshop_reception_movements where rc_no=rc.rc_no;
   if movement_date>(now() at time zone 'Asia/Muscat')::date or
      (last_movement_at is not null and movement_date<(last_movement_at at time zone 'Asia/Muscat')::date) then
     raise exception 'reception_vehicle_location_invalid_date';
   end if;
   movement_at:=case when movement_date=(now() at time zone 'Asia/Muscat')::date then now()
       else (movement_date::timestamp+interval '12 hours') at time zone 'Asia/Muscat' end;
   if last_movement_at is not null and movement_at<last_movement_at then movement_at:=last_movement_at; end if;
   insert into public.workshop_reception_movements(rc_no,from_location,to_location,occurred_at,actor_id,reason)
    values(rc.rc_no,rc.location,desired,movement_at,p_actor_id,trim(p_reason));
   update public.workshop_receptions set location=desired,updated_by=p_actor_id where rc_no=rc.rc_no;
   insert into public.workshop_reception_audit(rc_no,operation,actor_id,before_data,after_data,reason)
    select rc.rc_no,'MOVE',p_actor_id,to_jsonb(rc),to_jsonb(r),trim(p_reason) from public.workshop_receptions r where r.rc_no=rc.rc_no;
   moved:=true;
  end if;
 end if;
 -- Reception's existing projection trigger may have advanced the state revision.
 select * into snapshot from public.workshop_state where id='main';
 select coalesce(jsonb_agg(x||jsonb_build_object('state_revision',snapshot.revision+1)),'[]') into next_live from jsonb_array_elements(coalesce(p_live,'[]')) x;
 result:=public.zukait_staff_edit_identity(snapshot.revision,p_data,p_actor_id,p_job_card,p_reason,next_live);
 -- A failed edit must roll back its location movement and audit as well.
 if moved and not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION public.zukait_staff_full_job_edit_compact(p_expected_revision bigint, p_data jsonb, p_actor_id text, p_job_card text, p_reason text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rc public.workshop_receptions; snapshot public.workshop_state; before_projection public.workshop_state; old_job jsonb; next_job jsonb;
 desired text; prior_location text; movement_date date; movement_at timestamptz; last_movement_at timestamptz; moved boolean:=false; result jsonb; next_live jsonb;
begin
 if not exists(select 1 from public.staff_credentials where user_id=p_actor_id and active and role in ('Supervisor','Receptionist')) then raise exception 'reception_manager_required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'reception_reason_required'; end if;
 -- Preserve the established Reception -> direct identity -> workshop state lock order.
 select * into rc from public.workshop_receptions where job_card=p_job_card for update;
 perform 1 from public.workshop_direct_job_identity where job_card=p_job_card for update;
 select * into snapshot from public.workshop_state where id='main' for update;
 if snapshot.revision is distinct from p_expected_revision then return jsonb_build_object('ok',false,'code','conflict'); end if;
 select x into old_job from jsonb_array_elements(snapshot.data->'jobs') x where x->>'no'=p_job_card;
 select x into next_job from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card;
 if old_job is null or next_job is null then raise exception 'reception_job_not_found'; end if;
 if coalesce(old_job->>'delivered','false')='true' or upper(trim(coalesce(old_job->>'status','')))='DELIVERED'
    or nullif(old_job->>'deliveryDate','') is not null or coalesce(old_job->>'deliveredAt','') not in ('','0','false') then raise exception 'job_edit_manager_required';end if;
 if coalesce(old_job->>'cancelled','false')='true' or coalesce(old_job->>'archived','false')='true' or coalesce(old_job->>'deleted','false')='true' or p_job_card='ID001' or upper(coalesce(old_job->>'status','')) in ('CANCELLED','ARCHIVED','DELETED') then raise exception 'job_not_available';end if;
 if (snapshot.data-'jobs'-'jobEdits') is distinct from (p_data-'jobs'-'jobEdits') or
    (select jsonb_agg(x order by ord) from jsonb_array_elements(snapshot.data->'jobs') with ordinality a(x,ord) where x->>'no'<>p_job_card)
     is distinct from (select jsonb_agg(x order by ord) from jsonb_array_elements(p_data->'jobs') with ordinality a(x,ord) where x->>'no'<>p_job_card)
    or (select count(*) from jsonb_array_elements(p_data->'jobs') x where x->>'no'=p_job_card)<>1
    or (select count(*) from jsonb_array_elements(snapshot.data->'jobs') x where x->>'no'=p_job_card)<>1
    or (old_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements']) is distinct from (next_job-array['make','model','year','reg','vin','customer','mobile','notes','color','colorCode','jobType','insuranceCompany','claimNo','amount','receptionLocation','receptionLocationDate','createdAt','vehicle','brand','insurance','customerName','customerMobile','vinNumber','chassis','claimNumber','promiseDate','email','customerAddress','creditAccount','jobIntakeOdometer','jobIntakeOdometerUnit','invoiceDate','workDescription','odometer','odometerUnit','jobIntakeUnit','jobNotes','remarks','address','work_description','workDescriptions','description','descriptions','workDetails','requestedWork','editRevision','vehicleMovements'])
    or coalesce((next_job->>'editRevision')::bigint,-1)<>coalesce((old_job->>'editRevision')::bigint,0)+1
    or jsonb_array_length(coalesce(p_data->'jobEdits','[]'))<>jsonb_array_length(coalesce(snapshot.data->'jobEdits','[]'))+1
    or coalesce(p_data->'jobEdits','[]')- (jsonb_array_length(p_data->'jobEdits')-1) is distinct from coalesce(snapshot.data->'jobEdits','[]')
    or (p_data->'jobEdits'->-1->>'by') is distinct from p_actor_id
    or (p_data->'jobEdits'->-1->>'job') is distinct from p_job_card
    or (p_data->'jobEdits'->-1->>'reason') is distinct from trim(p_reason)
    or (nullif(old_job->>'finalInvoiceAmount','') is not null and (old_job->'amount' is distinct from next_job->'amount' or old_job->'invoiceDate' is distinct from next_job->'invoiceDate'))
    or (upper(coalesce(old_job->>'jobType',''))<>'INSURANCE' and upper(coalesce(next_job->>'jobType',''))='INSURANCE') then
   raise exception 'job_edit_protected_fields';end if;

 prior_location:=coalesce(rc.location,old_job->>'receptionLocation','VIW');
 desired:=coalesce(next_job->>'receptionLocation',prior_location);
 if desired not in ('VIW','VWC') then raise exception 'reception_vehicle_location_invalid'; end if;
 if desired<>prior_location then
  if coalesce((old_job->>'delivered')::boolean,false) or coalesce((old_job->>'cancelled')::boolean,false)
    or coalesce((old_job->>'archived')::boolean,false) or upper(coalesce(old_job->>'status','')) in ('DELIVERED','CANCELLED','ARCHIVED','DELETED')
    or rc.closed_at is not null or rc.released_date is not null or rc.outcome is not null then raise exception 'reception_vehicle_location_closed'; end if;
  if rc.rc_no is not null then
   if rc.repair_status='CTL' and desired='VWC' then raise exception 'reception_ctl_release_required'; end if;
   -- Effective date is selected in Oman; recorded_at remains the real audit time.
   begin
    movement_date:=coalesce(nullif(next_job->>'receptionLocationDate','')::date,(now() at time zone 'Asia/Muscat')::date);
   exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'reception_vehicle_location_invalid_date';
   end;
   select max(occurred_at) into last_movement_at from public.workshop_reception_movements where rc_no=rc.rc_no;
   if movement_date>(now() at time zone 'Asia/Muscat')::date or
      (last_movement_at is not null and movement_date<(last_movement_at at time zone 'Asia/Muscat')::date) then
     raise exception 'reception_vehicle_location_invalid_date';
   end if;
   movement_at:=case when movement_date=(now() at time zone 'Asia/Muscat')::date then now()
       else (movement_date::timestamp+interval '12 hours') at time zone 'Asia/Muscat' end;
   if last_movement_at is not null and movement_at<last_movement_at then movement_at:=last_movement_at; end if;
   insert into public.workshop_reception_movements(rc_no,from_location,to_location,occurred_at,actor_id,reason)
    values(rc.rc_no,rc.location,desired,movement_at,p_actor_id,trim(p_reason));
   perform set_config('zukait.compact_reception_projection',
     jsonb_build_array(txid_current(),rc.rc_no,p_job_card,p_actor_id)::text,true);
   update public.workshop_receptions set location=desired,updated_by=p_actor_id where rc_no=rc.rc_no;
   perform set_config('zukait.compact_reception_projection','',true);
   insert into public.workshop_reception_audit(rc_no,operation,actor_id,before_data,after_data,reason)
    select rc.rc_no,'MOVE',p_actor_id,to_jsonb(rc),to_jsonb(r),trim(p_reason) from public.workshop_receptions r where r.rc_no=rc.rc_no;
   moved:=true;
  end if;
 end if;
 -- Reception's existing projection trigger may have advanced the state revision.
 before_projection:=snapshot;
 select * into snapshot from public.workshop_state where id='main';
 perform private.capture_manager_job_projection(before_projection,snapshot,p_job_card);
 select coalesce(jsonb_agg(x||jsonb_build_object('state_revision',snapshot.revision+1)),'[]') into next_live from jsonb_array_elements(coalesce(p_live,'[]')) x;
 result:=public.zukait_staff_edit_identity_compact(snapshot.revision,p_data,p_actor_id,p_job_card,p_reason,next_live);
 -- A failed edit must roll back its location movement and audit as well.
 if moved and not coalesce((result->>'ok')::boolean,false) then raise exception 'reception_full_edit_commit_failed'; end if;
 return result;
end $function$;
revoke all on function public.zukait_commit_workshop_staff_edit(bigint,jsonb,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.zukait_commit_workshop_staff_edit(bigint,jsonb,text,jsonb,text) to service_role;
revoke all on function public.zukait_staff_edit_linked(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_edit_linked(bigint,jsonb,text,text,text,jsonb) to service_role;
revoke all on function public.zukait_staff_edit_linked_compact(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_edit_linked_compact(bigint,jsonb,text,text,text,jsonb) to service_role;
revoke all on function public.zukait_staff_edit_identity(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_edit_identity(bigint,jsonb,text,text,text,jsonb) to service_role;
revoke all on function public.zukait_staff_edit_identity_compact(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_edit_identity_compact(bigint,jsonb,text,text,text,jsonb) to service_role;
revoke all on function public.zukait_staff_full_job_edit(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_full_job_edit(bigint,jsonb,text,text,text,jsonb) to service_role;
revoke all on function public.zukait_staff_full_job_edit_compact(bigint,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.zukait_staff_full_job_edit_compact(bigint,jsonb,text,text,text,jsonb) to service_role;
commit;
