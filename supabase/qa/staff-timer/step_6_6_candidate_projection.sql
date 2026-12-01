-- QA-only projection; does not persist or change workshop state.
-- Caller supplies the exact baseline state and only validated, committed timer deltas.
-- Synthetic-only by design. Existing non-synthetic fields are preserved.
BEGIN;
CREATE FUNCTION private.qa_timer_candidate_projection(p_state jsonb,p_audit jsonb,p_job_projection jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog AS $f$
DECLARE emp text; job text; event text; at_ms bigint; msg text; j jsonb; jobs jsonb; actions jsonb; status text;
BEGIN
 emp:=p_audit->>'emp'; job:=p_audit->>'job'; event:=p_audit->>'type'; at_ms:=(p_audit->>'serverAt')::bigint;
 IF emp IS NULL OR emp NOT LIKE 'qa66-emp-%' OR job IS NULL OR (job NOT LIKE 'qa66-job-%' AND job<>'ID001') OR p_audit->>'id' IS NULL OR p_audit->>'id' NOT LIKE 'qa66-request-%' OR at_ms IS NULL OR p_audit->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'qa66_fixture_only'; END IF;
 IF jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR jsonb_typeof(p_state->'jobs') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_projection_state'; END IF;
 IF event='START' THEN msg:='Started ';
 ELSIF event='PAUSE' THEN msg:='Paused ';
 ELSIF event IN ('FINISH','STOP_ID001') THEN msg:=CASE WHEN job='ID001' THEN 'Stopped ' ELSE 'Finished ' END;
 ELSE RAISE EXCEPTION 'invalid_event'; END IF;
 actions:=coalesce(p_state->'lastActions','{}'::jsonb);
 IF jsonb_typeof(actions) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_last_actions'; END IF;
 -- Caller must not invoke for duplicate or already-closed no-op transitions.
 IF coalesce((actions->emp->>'at')::bigint,0)<=at_ms THEN
 actions:=jsonb_set(actions,ARRAY[emp],jsonb_build_object('text',msg||job,'at',at_ms),true);
 END IF;
 jobs:=p_state->'jobs';
 IF p_job_projection IS NOT NULL AND p_job_projection<>'null'::jsonb THEN
 IF event<>'FINISH' OR job='ID001' THEN RAISE EXCEPTION 'invalid_job_projection'; END IF;
 status:=p_job_projection->>'status';
 IF status IS NULL OR status NOT IN ('Open','Completed') OR (status='Completed' AND p_job_projection->>'completedAt' IS NULL) THEN RAISE EXCEPTION 'invalid_job_projection'; END IF;
 SELECT coalesce(jsonb_agg(CASE WHEN v->>'no'=job THEN
 CASE WHEN status='Completed' THEN v||jsonb_build_object('status',status,'completedAt',(p_job_projection->>'completedAt')::bigint)
 ELSE (v-'completedAt')||jsonb_build_object('status',status) END ELSE v END ORDER BY ord),'[]'::jsonb)
 INTO jobs FROM jsonb_array_elements(jobs) WITH ORDINALITY AS t(v,ord);
 END IF;
 RETURN p_state||jsonb_build_object('jobs',jobs,'lastActions',actions);
END $f$;
REVOKE ALL ON FUNCTION private.qa_timer_candidate_projection(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
