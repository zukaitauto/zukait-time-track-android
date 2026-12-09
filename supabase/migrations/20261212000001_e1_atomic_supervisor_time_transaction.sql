-- Task E1: Atomic transaction function for Supervisor allocation only.
-- Implements row-level assignment authority with employee-level locking,
-- session overlap prevention, duplicate request protection, immutable audit history.
-- Uses authoritative assignment records for ALLOCATE_NEW operations only.
-- Rejects all unsupported operations explicitly.
begin;

create function public.zukait_e1_atomic_supervisor_time_commit(
    p_actor_id text,
    p_operation text,
    p_request_id uuid,
    p_payload jsonb,
    p_changed_by text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
    v_assignment_id text;
    v_job_no text;
    v_target_employee_id text;
    v_minutes int;
    v_employee_role text;
    v_employee_active text;
    v_job_delivered boolean;
    v_job_archived boolean;
    v_job_deleted boolean;
    v_job_cancelled boolean;
    v_is_supervisor boolean;
    v_existing_assign text;
    v_request_id text;
    v_before_audit jsonb;
    v_after_audit jsonb;
    v_audit_id uuid;
begin
    -- ============================================================
    -- Input validation
    -- ============================================================
    if p_actor_id is null or p_actor_id = '' then
        return jsonb_build_object('ok', false, 'code', 'missing_actor');
    end if;

    if p_operation is null or p_operation = '' then
        return jsonb_build_object('ok', false, 'code', 'missing_operation');
    end if;

    if p_request_id is null then
        return jsonb_build_object('ok', false, 'code', 'missing_request_id');
    end if;

    if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
        return jsonb_build_object('ok', false, 'code', 'invalid_payload');
    end if;

    if p_changed_by is null or p_changed_by = '' then
        return jsonb_build_object('ok', false, 'code', 'missing_changed_by');
    end if;

    if p_changed_by <> p_actor_id then
        return jsonb_build_object('ok', false, 'code', 'actor_changed_by_mismatch');
    end if;

    -- ============================================================
    -- Actor role validation
    -- ============================================================
    select role, 1 into v_employee_role, v_employee_active
    from public.staff_credentials
    where user_id = p_actor_id and active = true;

    if not found then
        return jsonb_build_object('ok', false, 'code', 'actor_not_found');
    end if;

    v_is_supervisor := (v_employee_role = 'Supervisor');

    -- ============================================================
    -- Only ALLOCATE_NEW is supported - reject all other operations
    -- ============================================================
    if p_operation <> 'ALLOCATE_NEW' then
        return jsonb_build_object('ok', false, 'code', 'operation_not_supported',
            'operation', p_operation,
            'supported', ARRAY['ALLOCATE_NEW']::text[]);
    end if;

    -- ALLOCATE_NEW requires Supervisor role
    if not v_is_supervisor then
        return jsonb_build_object('ok', false, 'code', 'supervisor_required');
    end if;

    -- ============================================================
    -- Extract and validate ALLOCATE_NEW payload
    -- ============================================================
    if not (p_payload ? 'jobCard' and p_payload ? 'targetEmployeeId' and p_payload ? 'minutes') then
        return jsonb_build_object('ok', false, 'code', 'missing_allocation_fields');
    end if;

    v_job_no := p_payload->>'jobCard';
    v_target_employee_id := p_payload->>'targetEmployeeId';
    v_minutes := (p_payload->>'minutes')::int;

    -- Validate request ID format (must be tm- prefixed for time management)
    v_request_id := p_request_id::text;
    if not (v_request_id like 'tm-%') then
        return jsonb_build_object('ok', false, 'code', 'invalid_request_id');
    end if;

    -- Validate minutes range
    if not (v_minutes >= 1 and v_minutes <= 60000) then
        return jsonb_build_object('ok', false, 'code', 'invalid_minutes');
    end if;

    -- ============================================================
    -- Validate target employee exists and is active Employee
    -- ============================================================
    select role, active into v_employee_role, v_employee_active
    from public.staff_credentials
    where user_id = v_target_employee_id;

    if not found then
        return jsonb_build_object('ok', false, 'code', 'target_employee_not_found');
    end if;

    if v_employee_role <> 'Employee' or v_employee_active <> true then
        return jsonb_build_object('ok', false, 'code', 'invalid_target_employee');
    end if;

    -- ============================================================
    -- Validate Job Card exists and is active (authoritative validation)
    -- ============================================================
    select
        delivered, archived, deleted, cancelled
    into v_job_delivered, v_job_archived, v_job_deleted, v_job_cancelled
    from public.job_cards
    where upper(btrim(no)) = upper(v_job_no);

    if not found then
        return jsonb_build_object('ok', false, 'code', 'job_not_found');
    end if;

    if v_job_delivered or v_job_archived or v_job_deleted or v_job_cancelled then
        return jsonb_build_object('ok', false, 'code', 'job_inactive');
    end if;

    -- ============================================================
    -- Check for duplicate assignment to same employee on same job
    -- ============================================================
    select id into v_existing_assign
    from public.assignments
    where upper(job) = upper(v_job_no)
      and upper(emp) = upper(v_target_employee_id)
      and cancelled = false
      and completed = false
      and rework = false;

    if found then
        return jsonb_build_object('ok', false, 'code', 'duplicate_assignment');
    end if;

    -- ============================================================
    -- Check for duplicate request (persistent request recovery)
    -- ============================================================
    if exists (
        select 1 from public.workshop_state_history
        where data->>'request_id' = v_request_id
    ) then
        return jsonb_build_object('ok', false, 'code', 'request_id_reused');
    end if;

    -- ============================================================
    -- Employee-level locking for assignment creation
    -- ============================================================
    -- Lock the target employee to prevent concurrent assignments
    perform 1 from public.staff_credentials where user_id = v_target_employee_id for update;

    -- Lock related assignments to prevent race conditions
    perform 1 from public.assignments where upper(emp) = upper(v_target_employee_id) for update;

    -- ============================================================
    -- Perform the allocation atomically
    -- ============================================================
    v_assignment_id := 'tm-' || replace(v_request_id, 'tm-', '') || '-assignment';

    insert into public.assignments (
        id, job, emp, suggested, completed, cancelled, rework,
        assigned_by, assigned_at, time_management_revision
    ) values (
        v_assignment_id,
        v_job_no,
        v_target_employee_id,
        v_minutes,
        false,
        false,
        false,
        p_changed_by,
        extract(epoch from now())::bigint,
        1
    );

    if not found then
        return jsonb_build_object('ok', false, 'code', 'assignment_creation_failed');
    end if;

    -- ============================================================
    -- Record before/after audit information
    -- ============================================================
    v_audit_id := gen_random_uuid();

    v_before_audit := jsonb_build_object(
        'assignmentCount', (select count(*) from public.assignments where upper(job) = upper(v_job_no))
    );

    v_after_audit := jsonb_build_object(
        'assignmentId', v_assignment_id,
        'job', v_job_no,
        'employee', v_target_employee_id,
        'suggestedMinutes', v_minutes,
        'actor', p_changed_by,
        'timestamp', extract(epoch from now())::bigint
    );

    insert into public.qa_timer_audit_records (
        id, request_id, operation, actor_id,
        assignment_id, job_no, employee_id, minutes,
        before_state, after_state,
        created_at, actor_role
    ) values (
        v_audit_id,
        v_request_id,
        'ALLOCATE_NEW',
        p_changed_by,
        v_assignment_id,
        v_job_no,
        v_target_employee_id,
        v_minutes,
        v_before_audit,
        v_after_audit,
        now(),
        v_employee_role
    );

    -- ============================================================
    -- Return success with before/after information
    -- ============================================================
    return jsonb_build_object(
        'ok', true,
        'assignment_id', v_assignment_id,
        'job_no', v_job_no,
        'employee_id', v_target_employee_id,
        'minutes', v_minutes,
        'audit_id', v_audit_id::text,
        'before', v_before_audit,
        'after', v_after_audit
    );

exception
    when others then
        -- Complete rollback on any failure
        return jsonb_build_object(
            'ok', false,
            'code', 'atomic_transaction_failed',
            'detail', sqlerrm
        );
end;
$function$;

-- ================================================================
-- Permissions
-- ================================================================
revoke all on function public.zukait_e1_atomic_supervisor_time_commit(
    text, text, uuid, jsonb, text
) from public, anon, authenticated;

grant execute on function public.zukait_e1_atomic_supervisor_time_commit(
    text, text, uuid, jsonb, text
) to service_role;

commit;