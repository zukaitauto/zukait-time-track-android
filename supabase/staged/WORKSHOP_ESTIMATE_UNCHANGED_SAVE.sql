-- Staged alongside the compatible reception_estimate.js client.
-- Install only after older clients requiring a revision increment are retired.
BEGIN;
DO $migration$
DECLARE definition text; needle text:=$old$  select coalesce(jsonb_agg(x),'[]') into item from jsonb_array_elements(coalesce(snapshot.data->'estimates','[]')) x where x->>'id'<>p_command->>'client_key';$old$;
 replacement text:=$new$  -- All authorization, normalization and expected-revision checks have run.
  IF old_estimate IS NOT NULL AND (estimate-ARRAY['updatedAt','updatedBy','revision'])=(old_estimate-ARRAY['updatedAt','updatedBy','revision']) THEN
   result:=jsonb_build_object('ok',true,'unchanged',true,'estimate',old_estimate,'server_revision',snapshot.revision);
   INSERT INTO public.workshop_reception_commands(request_id,actor_id,command,result) VALUES(request,p_actor_id,p_command,result);
   RETURN result;
  END IF;
  select coalesce(jsonb_agg(x),'[]') into item from jsonb_array_elements(coalesce(snapshot.data->'estimates','[]')) x where x->>'id'<>p_command->>'client_key';$new$;
BEGIN
 definition:=pg_get_functiondef('public.zukait_reception_estimate_command(text,jsonb)'::regprocedure);
 IF position(replacement in definition)>0 THEN RETURN; END IF;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'reception_estimate_authority_drift'; END IF;
 EXECUTE replace(definition,needle,replacement);
END $migration$;
COMMIT;
