-- Receipts are committed in the same transaction as QC state.
CREATE TABLE IF NOT EXISTS public.zukait_qc_request_receipts (
    request_id text PRIMARY KEY,
    actor_id text NOT NULL,
    job_no text NOT NULL,
    request_payload jsonb NOT NULL,
    committed_revision bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zukait_qc_request_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.zukait_qc_request_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.zukait_qc_request_receipts TO service_role;

CREATE OR REPLACE FUNCTION
public.zukait_commit_workshop_state_qc_target(
    p_expected_revision bigint,
    p_job_no text,
    p_qc_workflow jsonb,
    p_qc_passed boolean,
    p_changed_by text,
    p_request_id text DEFAULT NULL,
    p_request_payload jsonb DEFAULT NULL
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
    v_receipt public.zukait_qc_request_receipts%ROWTYPE;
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

    IF p_request_id IS NOT NULL THEN
        IF p_request_id !~ '^qc-[0-9a-fA-F-]{36}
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

    IF p_request_id IS NOT NULL THEN
        INSERT INTO public.zukait_qc_request_receipts
            (request_id, actor_id, job_no, request_payload, committed_revision)
        VALUES (p_request_id, p_changed_by, upper(btrim(p_job_no)),
                p_request_payload, v_next);
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'revision', v_next
    );
END;
$function$;

REVOKE ALL ON FUNCTION
public.zukait_commit_workshop_state_qc_target(
    bigint, text, jsonb, boolean, text, text, jsonb
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.zukait_commit_workshop_state_qc_target(
    bigint, text, jsonb, boolean, text, text, jsonb
)
TO service_role;
           OR p_request_payload IS NULL
           OR jsonb_typeof(p_request_payload) <> 'object' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'invalid_qc_request');
        END IF;
        SELECT * INTO v_receipt
          FROM public.zukait_qc_request_receipts
         WHERE request_id = p_request_id;
        IF FOUND THEN
            IF v_receipt.actor_id IS DISTINCT FROM p_changed_by
               OR v_receipt.job_no IS DISTINCT FROM upper(btrim(p_job_no))
               OR v_receipt.request_payload IS DISTINCT FROM p_request_payload THEN
                RETURN jsonb_build_object('ok', false, 'code', 'qc_request_reused');
            END IF;
            RETURN jsonb_build_object('ok', true, 'duplicate', true,
                'revision', v_receipt.committed_revision);
        END IF;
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
    bigint, text, jsonb, boolean, text, text, jsonb
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.zukait_commit_workshop_state_qc_target(
    bigint, text, jsonb, boolean, text, text, jsonb
)
TO service_role;