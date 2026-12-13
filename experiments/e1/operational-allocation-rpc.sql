-- E1.3 candidate; not a production migration. Backend service only.
CREATE OR REPLACE FUNCTION public.zukait_e1_allocate_candidate(
 p_expected_revision bigint, p_actor text, p_request text,
 p_employee text, p_job text, p_minutes integer, p_live jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 s public.workshop_state%ROWTYPE;
 a jsonb; receipt jsonb; cmd jsonb; next_data jsonb; saved jsonb;
BEGIN
 IF p_actor IS NULL OR p_employee IS NULL OR p_job IS NULL OR
    p_request IS NULL OR p_request !~ '^tm-[a-zA-Z0-9-]{16,100}$' OR
    p_minutes IS NULL OR p_minutes NOT BETWEEN 1 AND 60000 OR
    upper(p_job) = 'ID001' THEN
   RETURN jsonb_build_object('ok',false,'code','invalid_time_change');
 END IF;
 SELECT * INTO s FROM public.workshop_state WHERE id='main' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
 IF NOT EXISTS (SELECT 1 FROM public.staff_credentials WHERE user_id=p_actor AND active AND role='Supervisor' AND lower(department) IN ('bodyshop','body shop','painting','denting'))
 OR NOT EXISTS (SELECT 1 FROM public.staff_credentials WHERE user_id=p_employee AND active AND role='Employee' AND lower(department) IN ('bodyshop','body shop','painting','denting')) THEN
   RETURN jsonb_build_object('ok',false,'code','time_permission_denied');
 END IF;
 cmd := jsonb_build_object('operation','ALLOCATE_NEW','employee',p_employee,'job',p_job,'minutes',p_minutes);
 SELECT value INTO receipt FROM jsonb_array_elements(coalesce(s.data->'additionalActions','[]'::jsonb)) WHERE value->>'id'=p_request LIMIT 1;
 IF FOUND THEN
   IF receipt->>'by'=p_actor AND receipt->'command'=cmd THEN
     RETURN jsonb_build_object('ok',true,'duplicate',true,'revision',s.revision,'audit',receipt);
   END IF;
   RETURN jsonb_build_object('ok',false,'code','time_request_reused');
 END IF;
 IF s.revision IS DISTINCT FROM p_expected_revision THEN
   RETURN jsonb_build_object('ok',false,'code','conflict','revision',s.revision);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(s.data->'jobs','[]'::jsonb)) j WHERE j->>'no'=p_job AND lower(coalesce(j->>'department','')) IN ('bodyshop','body shop','painting','denting') AND NOT (j @> '{"delivered":true}' OR j @> '{"archived":true}' OR j @> '{"deleted":true}' OR j @> '{"cancelled":true}')) THEN
   RETURN jsonb_build_object('ok',false,'code','time_job_inactive');
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(s.data->'assign','[]'::jsonb)) x WHERE x->>'id'=p_request||'-assignment' OR (x->>'job'=p_job AND x->>'emp'=p_employee AND NOT (x @> '{"completed":true}' OR x @> '{"cancelled":true}'))) THEN
   RETURN jsonb_build_object('ok',false,'code','time_assignment_exists');
 END IF;
 a := jsonb_build_object('id',p_request||'-assignment','job',p_job,'emp',p_employee,'suggested',p_minutes,'completed',false,'rework',false,'assignedBy',p_actor,'assignedAt',floor(extract(epoch from clock_timestamp())*1000)::bigint,'timeManagementRevision',1);
 receipt := jsonb_build_object('id',p_request,'type','ALLOCATE_NEW','command',cmd,'assignmentId',a->>'id','job',p_job,'emp',p_employee,'by',p_actor,'at',a->'assignedAt','before',null,'after',a);
 next_data := s.data || jsonb_build_object('assign',coalesce(s.data->'assign','[]'::jsonb)||jsonb_build_array(a),'additionalActions',coalesce(s.data->'additionalActions','[]'::jsonb)||jsonb_build_array(receipt));
 saved := public.zukait_commit_workshop_state_v2(s.revision,next_data,p_actor,p_live);
 IF saved->>'ok'='true' THEN RETURN saved || jsonb_build_object('audit',receipt,'duplicate',false); END IF;
 RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.zukait_e1_allocate_candidate(bigint,text,text,text,text,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zukait_e1_allocate_candidate(bigint,text,text,text,text,integer,jsonb) TO service_role;
-- Before activation: verify stable job identity/epoch, actual department values,
-- authenticated route and server-derived live projection, and concurrency tests.
