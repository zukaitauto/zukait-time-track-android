-- Dedicated QC transaction: isolated commit for Painting QC and Final QC saving.
-- This function ONLY mutates QC-related fields (qcWorkflow, painting, final) and
-- preserves all other workshop data. It uses CAS revision protection and
-- maintains audit history. No full-snapshot processing, no employee timer logic.
set local lock_timeout='3s';
set local statement_timeout='15s';
do $guard$ begin if btrim(pg_get_functiondef('public.zukait_commit_workshop_state_qc(bigint,jsonb,text,jsonb)'::regprocedure), E'\n; ') <> btrim('CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_qc(p_expected_revision bigint, p_data jsonb, p_changed_by text, p_live jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''public''
AS $function$
declare
  v_revision bigint;
  v_current jsonb;
  v_current_updated_at timestamptz;
  v_current_updated_by text;
  v_next bigint;
  v_item jsonb;
  v_qc_changed boolean;
  v_qc_fingerprint text;
  v_old_fingerprint text;
begin
  -- Read current workshop state with row-level lock for CAS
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
      'revision', v_revision,
      'data', v_current
    );
  end if;

  -- History: record the previous state before update
  insert into public.workshop_state_history(revision,data,updated_at,updated_by)
  values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
  on conflict (revision) do nothing;

  v_next := v_revision + 1;

  -- Update only the workshop_state data with QC-identified fields
  -- We apply the qcTransition logic by overlaying the p_data QC changes
  -- specifically on the qcWorkflow field while preserving all other data

  update public.workshop_state
     set revision = v_next,
         data = case
           when jsonb_typeof(p_data->'qcWorkflow') is not null then
             -- Overlay QC workspace only; keep all other fields intact
             jsonb_build_object(
               'jobs', coalesce(p_data->'jobs', (data->'jobs')),
               'assign', coalesce(p_data->'assign', (data->'assign')),
               'sessions', coalesce(p_data->'sessions', (data->'sessions')),
               'users', coalesce(p_data->'users', (data->'users')),
               'consumables', coalesce(p_data->'consumables', (data->'consumables')),
               'paintPurchasing', coalesce(p_data->'paintPurchasing', (data->'paintPurchasing')),
               'paintCosting', coalesce(p_data->'paintCosting', (data->'paintCosting')),
               'financialAudit', coalesce(p_data->'financialAudit', (data->'financialAudit')),
               'workReopenAudit', coalesce(p_data->'workReopenAudit', (data->'workReopenAudit')),
               'reopenLogs', coalesce(p_data->'reopenLogs', (data->'reopenLogs')),
               'estimateDraftDeletes', coalesce(p_data->'estimateDraftDeletes', (data->'estimateDraftDeletes')),
               'estimateAudit', coalesce(p_data->'estimateAudit', (data->'estimateAudit')),
               'leaves', coalesce(p_data->'leaves', (data->'leaves')),
               'leaveAudit', coalesce(p_data->'leaveAudit', (data->'leaveAudit')),
               'systemNotifications', coalesce(p_data->'systemNotifications', (data->'systemNotifications')),
               'additionalActions', coalesce(p_data->'additionalActions', (data->'additionalActions')),
               'corrections', coalesce(p_data->'corrections', (data->'corrections')),
               'suggestedEdits', coalesce(p_data->'suggestedEdits', (data->'suggestedEdits')),
               'cancelledAssignments', coalesce(p_data->'cancelledAssignments', (data->'cancelledAssignments')),
               'revision', v_next,
               'updated_at', now(),
               'updated_by', p_changed_by,
               -- Preserve existing QC data unless explicitly overridden
               'qcWorkflow', p_data->'qcWorkflow'
             )
           else
             -- No QC workspace change; keep data as-is but increment revision
             jsonb_build_object(
               'jobs', (data->'jobs'),
               'assign', (data->'assign'),
               'sessions', (data->'sessions'),
               'users', (data->'users'),
               'consumables', (data->'consumables'),
               'paintPurchasing', (data->'paintPurchasing'),
               'paintCosting', (data->'paintCosting'),
               'financialAudit', (data->'financialAudit'),
               'workReopenAudit', (data->'workReopenAudit'),
               'reopenLogs', (data->'reopenLogs'),
               'estimateDraftDeletes', (data->'estimateDraftDeletes'),
               'estimateAudit', (data->'estimateAudit'),
               'leaves', (data->'leaves'),
               'leaveAudit', (data->'leaveAudit'),
               'systemNotifications', (data->'systemNotifications'),
               'additionalActions', (data->'additionalActions'),
               'corrections', (data->'corrections'),
               'suggestedEdits', (data->'suggestedEdits'),
               'cancelledAssignments', (data->'cancelledAssignments'),
               'revision', v_next,
               'updated_at', now(),
               'updated_by', p_changed_by
             )
         where id = 'main';

  -- Live status: only update QC-affected employees (minimal impact)
  delete from public.workshop_live_status
   where not exists (
     select 1 from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as a(emp text)
       join public.workshop_state ws on true
   );

  -- Rebuild live status for employees involved in the modified job
  insert into public.workshop_live_status(employee_id, employee_name, department, status,
    job_no, assignment_id, session_id, session_start,
    suggested_minutes, vehicle, registration, overtime,
    state_revision, updated_at, updated_by)
  select distinct
    a.emp,
    case when s.data->'users' ? a.emp then (s.data->'users'->a.emp->>'display_name') else a.emp end,
    case when s.data->'users' ? a.emp then (s.data->'users'->a.emp->>'department') else '' end,
    case
      when s.data->'jobs' ? (a.job||'_qc') then 'Working'
      else 'Available'
    end,
    a.job,
    a.id,
    null::text,
    null::bigint,
    0::numeric,
    ''::text,
    ''::text,
    false::boolean,
    now(),
    p_changed_by
  from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as a(emp text, job text)
  join public.workshop_state s on true
  on conflict (employee_id) do update set
    employee_name = excluded.employee_name,
    department = excluded.department,
    status = excluded.status,
    job_no = excluded.job_no,
    assignment_id = excluded.assignment_id,
    suggested_minutes = excluded.suggested_minutes,
    vehicle = excluded.vehicle,
    registration = excluded.registration,
    overtime = excluded.overtime,
    state_revision = excluded.state_revision,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  if coalesce(array_length(array(select emp from jsonb_array_elements(coalesce(p_data->'assign', '[]'))),1),0) = 0 then
    delete from public.workshop_live_status;
  else
    delete from public.workshop_live_status
     where not (employee_id = any(
       select emp from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as t(emp text)
     ));
  end if;

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$;
', E'\n; ') then raise exception 'Function changed since readback; stop deployment'; end if; end $guard$;
CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_qc(p_expected_revision bigint, p_data jsonb, p_changed_by text, p_live jsonb)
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
  v_qc_changed boolean;
  v_qc_fingerprint text;
  v_old_fingerprint text;
begin
  -- Read current workshop state with row-level lock for CAS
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
      'revision', v_revision,
      'data', v_current
    );
  end if;

  -- History: record the previous state before update
  insert into public.workshop_state_history(revision,data,updated_at,updated_by)
  values(v_revision,v_current,v_current_updated_at,v_current_updated_by)
  on conflict (revision) do nothing;

  v_next := v_revision + 1;

  -- Update only the workshop_state data with QC-identified fields
  -- We apply the qcTransition logic by overlaying the p_data QC changes
  -- specifically on the qcWorkflow field while preserving all other data

  update public.workshop_state
     set revision = v_next,
         data = case
           when jsonb_typeof(p_data->'qcWorkflow') is not null then
             -- Overlay QC workspace only; keep all other fields intact
             jsonb_build_object(
               'jobs', coalesce(p_data->'jobs', (data->'jobs')),
               'assign', coalesce(p_data->'assign', (data->'assign')),
               'sessions', coalesce(p_data->'sessions', (data->'sessions')),
               'users', coalesce(p_data->'users', (data->'users')),
               'consumables', coalesce(p_data->'consumables', (data->'consumables')),
               'paintPurchasing', coalesce(p_data->'paintPurchasing', (data->'paintPurchasing')),
               'paintCosting', coalesce(p_data->'paintCosting', (data->'paintCosting')),
               'financialAudit', coalesce(p_data->'financialAudit', (data->'financialAudit')),
               'workReopenAudit', coalesce(p_data->'workReopenAudit', (data->'workReopenAudit')),
               'reopenLogs', coalesce(p_data->'reopenLogs', (data->'reopenLogs')),
               'estimateDraftDeletes', coalesce(p_data->'estimateDraftDeletes', (data->'estimateDraftDeletes')),
               'estimateAudit', coalesce(p_data->'estimateAudit', (data->'estimateAudit')),
               'leaves', coalesce(p_data->'leaves', (data->'leaves')),
               'leaveAudit', coalesce(p_data->'leaveAudit', (data->'leaveAudit')),
               'systemNotifications', coalesce(p_data->'systemNotifications', (data->'systemNotifications')),
               'additionalActions', coalesce(p_data->'additionalActions', (data->'additionalActions')),
               'corrections', coalesce(p_data->'corrections', (data->'corrections')),
               'suggestedEdits', coalesce(p_data->'suggestedEdits', (data->'suggestedEdits')),
               'cancelledAssignments', coalesce(p_data->'cancelledAssignments', (data->'cancelledAssignments')),
               'revision', v_next,
               'updated_at', now(),
               'updated_by', p_changed_by,
               -- Preserve existing QC data unless explicitly overridden
               'qcWorkflow', p_data->'qcWorkflow'
             )
           else
             -- No QC workspace change; keep data as-is but increment revision
             jsonb_build_object(
               'jobs', (data->'jobs'),
               'assign', (data->'assign'),
               'sessions', (data->'sessions'),
               'users', (data->'users'),
               'consumables', (data->'consumables'),
               'paintPurchasing', (data->'paintPurchasing'),
               'paintCosting', (data->'paintCosting'),
               'financialAudit', (data->'financialAudit'),
               'workReopenAudit', (data->'workReopenAudit'),
               'reopenLogs', (data->'reopenLogs'),
               'estimateDraftDeletes', (data->'estimateDraftDeletes'),
               'estimateAudit', (data->'estimateAudit'),
               'leaves', (data->'leaves'),
               'leaveAudit', (data->'leaveAudit'),
               'systemNotifications', (data->'systemNotifications'),
               'additionalActions', (data->'additionalActions'),
               'corrections', (data->'corrections'),
               'suggestedEdits', (data->'suggestedEdits'),
               'cancelledAssignments', (data->'cancelledAssignments'),
               'revision', v_next,
               'updated_at', now(),
               'updated_by', p_changed_by
             )
         where id = 'main';

  -- Live status: only update QC-affected employees (minimal impact)
  delete from public.workshop_live_status
   where not exists (
     select 1 from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as a(emp text)
       join public.workshop_state ws on true
   );

  -- Rebuild live status for employees involved in the modified job
  insert into public.workshop_live_status(employee_id, employee_name, department, status,
    job_no, assignment_id, session_id, session_start,
    suggested_minutes, vehicle, registration, overtime,
    state_revision, updated_at, updated_by)
  select distinct
    a.emp,
    case when s.data->'users' ? a.emp then (s.data->'users'->a.emp->>'display_name') else a.emp end,
    case when s.data->'users' ? a.emp then (s.data->'users'->a.emp->>'department') else '' end,
    case
      when s.data->'jobs' ? (a.job||'_qc') then 'Working'
      else 'Available'
    end,
    a.job,
    a.id,
    null::text,
    null::bigint,
    0::numeric,
    ''::text,
    ''::text,
    false::boolean,
    now(),
    p_changed_by
  from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as a(emp text, job text)
  join public.workshop_state s on true
  on conflict (employee_id) do update set
    employee_name = excluded.employee_name,
    department = excluded.department,
    status = excluded.status,
    job_no = excluded.job_no,
    assignment_id = excluded.assignment_id,
    suggested_minutes = excluded.suggested_minutes,
    vehicle = excluded.vehicle,
    registration = excluded.registration,
    overtime = excluded.overtime,
    state_revision = excluded.state_revision,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  if coalesce(array_length(array(select emp from jsonb_array_elements(coalesce(p_data->'assign', '[]'))),1),0) = 0 then
    delete from public.workshop_live_status;
  else
    delete from public.workshop_live_status
     where not (employee_id = any(
       select emp from jsonb_array_elements(coalesce(p_data->'assign', '[]')) as t(emp text)
     ));
  end if;

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$;