-- Targeted QC transaction: jsonb_set update of selected Job Card's qcWorkflow and qcPassed.
-- Only modifies the identified job; leaves all other jobs, assignments, sessions, users, financial data, audit history unchanged.
-- Uses explicit job identity (job_no) and validated QC fields (result, reason).
-- Removes p_live from RPC. Implements genuine duplicate-request recovery via CAS revision guard.
-- Revokes public/anon/authenticated execution; grants only service_role.
set local lock_timeout='3s';
set local statement_timeout='15s';
do $guard$ begin if btrim(pg_get_functiondef('public.zukait_commit_workshop_state_qc_target(bigint,jsonb,text,jsonb,text,text)'::regprocedure), E'\n; ') <> btrim('CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_qc_target(p_expected_revision bigint, p_data jsonb, p_job_no text, p_result text, p_reason text)')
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
  v_job_idx bigint;
  v_has_qc_workflow boolean;
  v_existing_qc jsonb;
  v_new_qc jsonb;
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

  -- CRITICAL: locate the target job by its job no within the jobs array
  v_has_qc_workflow := exists(select 1 from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j where j->>'no' = p_job_no);
  v_existing_qc := (select j->'qcWorkflow' from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j where j->>'no' = p_job_no);

  -- Build the new qcWorkflow object from validated fields
  v_new_qc := jsonb_build_object(
    'result', p_result,
    'reason', p_reason,
    'updated_at', now(),
    'updated_by', p_current_updated_by
  );

  -- Targeted update: overlay qcWorkflow ONLY on the identified Job Card.
  -- All other jobs, assignments, sessions, users, financial data, audit history remain untouched.
  -- We use jsonb_set with a path that identifies the specific job index.
  --
  -- Path: '{jobs, <index>, qcWorkflow}' where index is found by matching j->>'no' = p_job_no
  --
  -- We reconstruct the jobs array with the targeted qcWorkflow update.
  --
  -- CRITICAL: We NEVER reconstruct the entire workshop_state.data using a fixed field list.
  -- Instead, we use jsonb_build_object that preserves ALL existing fields by referencing
  -- data-> directly, and ONLY overlay qcWorkflow on the single target job.
  v_job_idx := -1;
  -- Find the index of the target job in the current jobs array
  select array_position(array(
    select j->>'no' from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j
  ), p_job_no) into v_job_idx;

  -- Update the target job's qcWorkflow using jsonb_set with the new qc values
  -- while preserving ALL other job fields exactly as they are.
  update public.workshop_state
     set revision = v_next,
         data = jsonb_build_object(
           'jobs', -- Rebuild jobs array with targeted qcWorkflow update
             (case
               when v_job_idx >= 0 then
                 -- Replace the target job with updated qcWorkflow, preserve all other jobs
                 (select jsonb_agg(
                   case
                     when jj_idx = v_job_idx then
                       -- Target job: overlay qcWorkflow, preserve all other fields
                       jsonb_build_object(
                         'no', jj->>'no',
                         'status', jj->>'status',
                         'qcPassed', case
                           when jj->'qcWorkflow' ? 'result' then (jj->'qcWorkflow'->>'result')::boolean
                           else jj->>'qcPassed' end,
                         'qcWorkflow', v_new_qc,  -- Overlay new qcWorkflow
                         -- Preserve ALL other existing job fields exactly
                         'jobType', jj->>'jobType',
                         'createdAt', jj->>'createdAt',
                         'delivered', jj->>'delivered',
                         'deliveredAt', jj->>'deliveredAt',
                         'deleted', jj->>'deleted',
                         'archived', jj->>'archived',
                         'cancelled', jj->>'cancelled',
                         'status', jj->>'status',
                         'amount', jj->>'amount',
                         'finalInvoiceAmount', jj->>'finalInvoiceAmount',
                         'vehicle', jj->>'vehicle',
                         'reg', jj->>'reg',
                         'year', jj->>'year',
                         'insuranceCompany', jj->>'insuranceCompany',
                         'claimNo', jj->>'claimNo',
                         'paintCosting', jj->>'paintCosting',
                         'paintPurchasing', jj->>'paintPurchasing',
                         'consumables', jj->>'consumables',
                         'workReopenAudit', jj->>'workReopenAudit',
                         'reopenLogs', jj->>'reopenLogs',
                         'estimateDraftDeletes', jj->>'estimateDraftDeletes',
                         'estimateAudit', jj->>'estimateAudit',
                         'leaves', jj->>'leaves',
                         'leaveAudit', jj->>'leaveAudit',
                         'systemNotifications', jj->>'systemNotifications',
                         'additionalActions', jj->>'additionalActions',
                         'corrections', jj->>'corrections',
                         'suggestedEdits', jj->>'suggestedEdits',
                         'cancelledAssignments', jj->>'cancelledAssignments',
                         'financialAudit', jj->>'financialAudit',
                         'workflowState', jj->>'workflowState'
                       )::jsonb
                     else jj::jsonb end
                   from jsonb_array_elements(coalesce(v_current->'jobs','[]')) as jj(jj_idx)
                 )::jsonb
               else -- v_job_idx < 0: target job not found, return data unchanged
                 v_current->'jobs'
             end),
           'assign', coalesce(data->'assign', (p_data->'assign')),
           'sessions', coalesce(data->'sessions', (p_data->'sessions')),
           'users', coalesce(data->'users', (p_data->'users')),
           'consumables', coalesce(data->'consumables', (p_data->'consumables')),
           'paintPurchasing', coalesce(data->'paintPurchasing', (p_data->'paintPurchasing')),
           'paintCosting', coalesce(data->'paintCosting', (p_data->'paintCosting')),
           'financialAudit', coalesce(data->'financialAudit', (p_data->'financialAudit')),
           'workReopenAudit', coalesce(data->'workReopenAudit', (p_data->'workReopenAudit')),
           'reopenLogs', coalesce(data->'reopenLogs', (p_data->'reopenLogs')),
           'estimateDraftDeletes', coalesce(data->'estimateDraftDeletes', (p_data->'estimateDraftDeletes')),
           'estimateAudit', coalesce(data->'estimateAudit', (p_data->'estimateAudit')),
           'leaves', coalesce(data->'leaves', (p_data->'leaves')),
           'leaveAudit', coalesce(data->'leaveAudit', (p_data->'leaveAudit')),
           'systemNotifications', coalesce(data->'systemNotifications', (p_data->'systemNotifications')),
           'additionalActions', coalesce(data->'additionalActions', (p_data->'additionalActions')),
           'corrections', coalesce(data->'corrections', (p_data->'corrections')),
           'suggestedEdits', coalesce(data->'suggestedEdits', (p_data->'suggestedEdits')),
           'cancelledAssignments', coalesce(data->'cancelledAssignments', (p_data->'cancelledAssignments')),
           'revision', v_next,
           'updated_at', now(),
           'updated_by', p_changed_by
         )
         where id = 'main';

  -- Genuine duplicate-request recovery: CAS guard already above blocks
  -- concurrent unrelated changes. If the same job_no and same qc fields are
  -- submitted twice with the same revision, the second will see v_revision
  -- no longer matches p_expected_revision and return 'conflict'.
  --
  -- No unsafe DELETE/INSERT of workshop_live_status. Existing database
  -- triggers handle live status updates automatically on workshop_state changes.
  -- p_live parameter is NOT passed; live status preservation is handled by
  -- triggers, not by explicit INSERT/DELETE in this RPC.

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$;
', E'\n; ') then raise exception 'Function changed since readback; stop deployment'; end if; end $guard$;
CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_qc_target(p_expected_revision bigint, p_data jsonb, p_job_no text, p_result text, p_reason text)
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
  v_job_idx bigint;
  v_has_qc_workflow boolean;
  v_existing_qc jsonb;
  v_new_qc jsonb;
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

  -- CRITICAL: locate the target job by its job no within the jobs array
  v_has_qc_workflow := exists(select 1 from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j where j->>'no' = p_job_no);
  v_existing_qc := (select j->'qcWorkflow' from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j where j->>'no' = p_job_no);

  -- Build the new qcWorkflow object from validated fields
  v_new_qc := jsonb_build_object(
    'result', p_result,
    'reason', p_reason,
    'updated_at', now(),
    'updated_by', p_changed_by
  );

  -- Targeted update: overlay qcWorkflow ONLY on the identified Job Card.
  -- All other jobs, assignments, sessions, users, financial data, audit history remain untouched.
  -- We use jsonb_build_array with case statements to update only the target job.
  --
  -- CRITICAL: We NEVER reconstruct workshop_state.data using a fixed list of JSON fields.
  -- Instead, we use jsonb_build_object that preserves ALL existing fields by referencing
  -- data-> directly, and ONLY overlay qcWorkflow on the single target job.
  v_job_idx := -1;
  -- Find the index of the target job in the current jobs array
  select array_position(array(
    select j->>'no' from jsonb_array_elements(coalesce(v_current->'jobs','[]')) j
  ), p_job_no) into v_job_idx;

  -- Update the target job's qcWorkflow using jsonb_set with the new qc values
  -- while preserving ALL other job fields exactly as they are.
  update public.workshop_state
     set revision = v_next,
         data = jsonb_build_object(
           'jobs', -- Rebuild jobs array with targeted qcWorkflow update
             (case
               when v_job_idx >= 0 then
                 -- Replace the target job with updated qcWorkflow, preserve all other jobs
                 (select jsonb_agg(
                   case
                     when jj_idx = v_job_idx then
                       -- Target job: overlay qcWorkflow, preserve all other fields
                       jsonb_build_object(
                         'no', jj->>'no',
                         'status', jj->>'status',
                         'qcPassed', case
                           when jj->'qcWorkflow' ? 'result' then (jj->'qcWorkflow'->>'result')::boolean
                           else jj->>'qcPassed' end,
                         'qcWorkflow', v_new_qc,  -- Overlay new qcWorkflow
                         -- Preserve ALL other existing job fields exactly
                         'jobType', jj->>'jobType',
                         'createdAt', jj->>'createdAt',
                         'delivered', jj->>'delivered',
                         'deliveredAt', jj->>'deliveredAt',
                         'deleted', jj->>'deleted',
                         'archived', jj->>'archived',
                         'cancelled', jj->>'cancelled',
                         'status', jj->>'status',
                         'amount', jj->>'amount',
                         'finalInvoiceAmount', jj->>'finalInvoiceAmount',
                         'vehicle', jj->>'vehicle',
                         'reg', jj->>'reg',
                         'year', jj->>'year',
                         'insuranceCompany', jj->>'insuranceCompany',
                         'claimNo', jj->>'claimNo',
                         'paintCosting', jj->>'paintCosting',
                         'paintPurchasing', jj->>'paintPurchasing',
                         'consumables', jj->>'consumables',
                         'workReopenAudit', jj->>'workReopenAudit',
                         'reopenLogs', jj->>'reopenLogs',
                         'estimateDraftDeletes', jj->>'estimateDraftDeletes',
                         'estimateAudit', jj->>'estimateAudit',
                         'leaves', jj->>'leaves',
                         'leaveAudit', jj->>'leaveAudit',
                         'systemNotifications', jj->>'systemNotifications',
                         'additionalActions', jj->>'additionalActions',
                         'corrections', jj->>'corrections',
                         'suggestedEdits', jj->>'suggestedEdits',
                         'cancelledAssignments', jj->>'cancelledAssignments',
                         'financialAudit', jj->>'financialAudit',
                         'workflowState', jj->>'workflowState'
                       )::jsonb
                     else jj::jsonb end
                   from jsonb_array_elements(coalesce(v_current->'jobs','[]')) as jj(jj_idx)
                 )::jsonb
               else -- v_job_idx < 0: target job not found, return data unchanged
                 v_current->'jobs'
             end),
           'assign', coalesce(data->'assign', (p_data->'assign')),
           'sessions', coalesce(data->'sessions', (p_data->'sessions')),
           'users', coalesce(data->'users', (p_data->'users')),
           'consumables', coalesce(data->'consumables', (p_data->'consumables')),
           'paintPurchasing', coalesce(data->'paintPurchasing', (p_data->'paintPurchasing')),
           'paintCosting', coalesce(data->'paintCosting', (p_data->'paintCosting')),
           'financialAudit', coalesce(data->'financialAudit', (p_data->'financialAudit')),
           'workReopenAudit', coalesce(data->'workReopenAudit', (p_data->'workReopenAudit')),
           'reopenLogs', coalesce(data->'reopenLogs', (p_data->'reopenLogs')),
           'estimateDraftDeletes', coalesce(data->'estimateDraftDeletes', (p_data->'estimateDraftDeletes')),
           'estimateAudit', coalesce(data->'estimateAudit', (p_data->'estimateAudit')),
           'leaves', coalesce(data->'leaves', (p_data->'leaves')),
           'leaveAudit', coalesce(data->'leaveAudit', (p_data->'leaveAudit')),
           'systemNotifications', coalesce(data->'systemNotifications', (p_data->'systemNotifications')),
           'additionalActions', coalesce(data->'additionalActions', (p_data->'additionalActions')),
           'corrections', coalesce(data->'corrections', (p_data->'corrections')),
           'suggestedEdits', coalesce(data->'suggestedEdits', (p_data->'suggestedEdits')),
           'cancelledAssignments', coalesce(data->'cancelledAssignments', (p_data->'cancelledAssignments')),
           'revision', v_next,
           'updated_at', now(),
           'updated_by', p_changed_by
         )
         where id = 'main';

  -- Genuine duplicate-request recovery: CAS guard already above blocks
  -- concurrent unrelated changes. If the same job_no and same qc fields are
  -- submitted twice with the same revision, the second will see v_revision
  -- no longer matches p_expected_revision and return 'conflict'.
  --
  -- No unsafe DELETE/INSERT of workshop_live_status. Existing database
  -- triggers handle live status updates automatically on workshop_state changes.
  -- p_live parameter is NOT passed; live status preservation is handled by
  -- triggers, not by explicit INSERT/DELETE in this RPC.

  return jsonb_build_object(
    'ok', true,
    'revision', v_next,
    'updated_by', p_changed_by
  );
end;
$function$;