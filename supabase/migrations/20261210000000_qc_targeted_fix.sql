CREATE OR REPLACE FUNCTION
public.zukait_commit_workshop_state_qc_target(
    p_expected_revision bigint,
    p_job_no text,
    p_qc_workflow jsonb,
    p_qc_passed boolean,
    p_changed_by text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
    v_state public.workshop_state%ROWTYPE;
    v_index integer;
    v_count bigint;
    v_data jsonb;
    v_next bigint;
BEGIN
    IF p_expected_revision IS NULL
       OR nullif(btrim(p_job_no), '') IS NULL
       OR p_qc_workflow IS NULL
       OR jsonb_typeof(p_qc_workflow) <> 'object'
       OR p_qc_passed IS NULL
       OR p_changed_by IS NULL
       OR p_changed_by NOT IN ('SUP001', 'SUP002')
    THEN
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'invalid_qc_input'
        );
    END IF;

    SELECT *
      INTO v_state
      FROM public.workshop_state
     WHERE id = 'main'
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'missing'
        );
    END IF;

    IF v_state.revision <> p_expected_revision THEN
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'conflict',
            'revision', v_state.revision
        );
    END IF;

    SELECT count(*), min(ord - 1)::integer
      INTO v_count, v_index
      FROM jsonb_array_elements(v_state.data->'jobs')
           WITH ORDINALITY AS j(job, ord)
     WHERE upper(btrim(job->>'no')) =
           upper(btrim(p_job_no));

    IF v_count <> 1 THEN
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'invalid_job_identity'
        );
    END IF;

    v_data := jsonb_set(
        jsonb_set(
            v_state.data,
            ARRAY['jobs', v_index::text, 'qcWorkflow'],
            p_qc_workflow,
            true
        ),
        ARRAY['jobs', v_index::text, 'qcPassed'],
        to_jsonb(p_qc_passed),
        true
    );

    v_next := v_state.revision + 1;

    INSERT INTO public.workshop_state_history
        (revision, data, updated_at, updated_by)
    VALUES
        (v_state.revision, v_state.data,
         v_state.updated_at, v_state.updated_by)
    ON CONFLICT (revision) DO NOTHING;

    UPDATE public.workshop_state
       SET data = v_data,
           revision = v_next,
           updated_at = now(),
           updated_by = p_changed_by
     WHERE id = 'main';

    RETURN jsonb_build_object(
        'ok', true,
        'revision', v_next
    );
END;
$function$;

REVOKE ALL ON FUNCTION
public.zukait_commit_workshop_state_qc_target(
    bigint, text, jsonb, boolean, text
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.zukait_commit_workshop_state_qc_target(
    bigint, text, jsonb, boolean, text
)
TO service_role;