-- Install before activating the targeted Edge QC route. Retain existing QA receipts.
CREATE TABLE IF NOT EXISTS public.zukait_qc_request_receipts (
 request_id text PRIMARY KEY, actor_id text NOT NULL, job_no text NOT NULL,
 request_payload jsonb NOT NULL, committed_revision bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zukait_qc_request_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zukait_qc_request_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.zukait_qc_request_receipts TO service_role;
DROP POLICY IF EXISTS qc_receipts_service ON public.zukait_qc_request_receipts;
CREATE POLICY qc_receipts_service ON public.zukait_qc_request_receipts TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.zukait_qc_target_authorized(p_actor text,p_operation text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(
  SELECT FROM public.staff_credentials
  WHERE user_id=p_actor AND active AND p_operation IN ('PAINTING_QC','FINAL_QC')
    AND (role='Manager' OR (role='Supervisor' AND
      ((p_operation='PAINTING_QC' AND user_id='SUP002') OR (p_operation='FINAL_QC' AND user_id='SUP001'))))
 )
$$;

CREATE OR REPLACE FUNCTION public.zukait_read_workshop_qc_target(
 p_job_no text,p_changed_by text,p_request_id text,p_request_payload jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE state public.workshop_state%ROWTYPE; j jsonb; receipt public.zukait_qc_request_receipts%ROWTYPE;
 no text:=upper(btrim(p_job_no));
BEGIN
 IF NOT public.zukait_qc_target_authorized(p_changed_by,p_request_payload->>'operation') THEN
  RETURN jsonb_build_object('ok',false,'code','qc_permission_denied');
 END IF;
 SELECT * INTO state FROM public.workshop_state WHERE id='main';
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
 SELECT value INTO j FROM jsonb_array_elements(state.data->'jobs') WHERE upper(btrim(value->>'no'))=no;
 SELECT * INTO receipt FROM public.zukait_qc_request_receipts WHERE request_id=p_request_id;
 IF FOUND THEN
  IF receipt.actor_id IS DISTINCT FROM p_changed_by OR receipt.job_no IS DISTINCT FROM no
    OR receipt.request_payload IS DISTINCT FROM p_request_payload THEN
   RETURN jsonb_build_object('ok',false,'code','qc_request_reused');
  END IF;
  RETURN jsonb_build_object('ok',true,'duplicate',true,'job',j,'revision',state.revision);
 END IF;
 IF j IS NULL THEN RETURN jsonb_build_object('ok',false,'code','job_not_available'); END IF;
 RETURN jsonb_build_object('ok',true,'revision',state.revision,'data',jsonb_build_object(
  'jobs',jsonb_build_array(j),
  'assign',(SELECT coalesce(jsonb_agg(value ORDER BY ord),'[]') FROM jsonb_array_elements(coalesce(nullif(state.data->'assign','null'),'[]'))
   WITH ORDINALITY t(value,ord) WHERE upper(btrim(value->>'job'))=no),
  'sessions',(SELECT coalesce(jsonb_agg(value ORDER BY ord),'[]') FROM jsonb_array_elements(coalesce(nullif(state.data->'sessions','null'),'[]'))
   WITH ORDINALITY t(value,ord) WHERE upper(btrim(value->>'job'))=no)
 ));
END $$;

-- Retain the installed live-status implementation and its other skip rules.
DO $migration$
DECLARE definition text; updated text;
BEGIN
 SELECT pg_get_functiondef('public.zukait_workshop_state_live_status_trigger()'::regprocedure) INTO definition;
 IF position('zukait.qc_target_live_skip' in definition)>0 THEN RETURN; END IF;
 updated:=regexp_replace(definition,'^[[:blank:]]*begin[[:blank:]]*$',$guard$BEGIN
 IF TG_OP='UPDATE' AND current_setting('zukait.qc_target_live_skip',true)
    =format('%s:%s:%s',OLD.revision,NEW.revision,NEW.updated_by) THEN
  RETURN NEW;
 END IF;$guard$,'in');
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected workshop live status trigger definition'; END IF;
 EXECUTE updated;
END
$migration$;

CREATE OR REPLACE FUNCTION public.zukait_commit_workshop_state_qc_target(p_expected_revision bigint, p_job_no text, p_qc_workflow jsonb, p_qc_passed boolean, p_changed_by text, p_request_id text DEFAULT NULL::text, p_request_payload jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_state public.workshop_state%ROWTYPE;
    v_index integer;
    v_count bigint;
    v_data jsonb;
    v_next bigint;
    v_receipt public.zukait_qc_request_receipts%ROWTYPE;
    v_previous_scope text;
    v_job jsonb;
BEGIN
    IF p_expected_revision IS NULL
       OR nullif(btrim(p_job_no), '') IS NULL
       OR p_qc_workflow IS NULL
       OR jsonb_typeof(p_qc_workflow) <> 'object'
       OR p_qc_passed IS NULL
       OR p_changed_by IS NULL
       OR p_request_id IS NULL
       OR p_request_payload IS NULL
       OR coalesce(p_request_payload->>'operation','') NOT IN ('PAINTING_QC','FINAL_QC')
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

    -- Resolve the active role while holding the revision lock.
    PERFORM 1 FROM public.staff_credentials WHERE user_id=p_changed_by FOR SHARE;
    IF NOT public.zukait_qc_target_authorized(p_changed_by,p_request_payload->>'operation') THEN
        RETURN jsonb_build_object('ok',false,'code','qc_permission_denied');
    END IF;

    IF p_request_id IS NOT NULL THEN
        IF p_request_id !~ '^qc-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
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
                'revision', v_state.revision, 'job',
                (SELECT job FROM jsonb_array_elements(v_state.data->'jobs') job
                  WHERE upper(btrim(job->>'no'))=upper(btrim(p_job_no)) LIMIT 1));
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

    -- QC changes no employee assignment, session, or live projection input.
    v_previous_scope := current_setting('zukait.qc_target_live_skip', true);
    PERFORM set_config('zukait.qc_target_live_skip',
      format('%s:%s:%s',v_state.revision,v_next,p_changed_by),true);
    UPDATE public.workshop_state
       SET data = v_data,
           revision = v_next,
           updated_at = now(),
           updated_by = p_changed_by
     WHERE id = 'main'
     RETURNING data->'jobs'->v_index INTO v_job;
    PERFORM set_config('zukait.qc_target_live_skip',coalesce(v_previous_scope,''),true);

    IF p_request_id IS NOT NULL THEN
        INSERT INTO public.zukait_qc_request_receipts
            (request_id, actor_id, job_no, request_payload, committed_revision)
        VALUES (p_request_id, p_changed_by, upper(btrim(p_job_no)),
                p_request_payload, v_next);
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'revision', v_next,
        'job', v_job
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.zukait_qc_target_authorized(text,text),
 public.zukait_read_workshop_qc_target(text,text,text,jsonb),
 public.zukait_commit_workshop_state_qc_target(bigint,text,jsonb,boolean,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_qc_target_authorized(text,text),
 public.zukait_read_workshop_qc_target(text,text,text,jsonb),
 public.zukait_commit_workshop_state_qc_target(bigint,text,jsonb,boolean,text,text,jsonb) TO service_role;
