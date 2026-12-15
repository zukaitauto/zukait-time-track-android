-- Preserve existing report authority and pagination; enforce the requested Spare Parts list filter.
CREATE OR REPLACE FUNCTION public.zukait_v2_report_page(p_report text, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 100, p_filters jsonb DEFAULT '{}'::jsonb, p_before_id text DEFAULT NULL::text)
 RETURNS TABLE(event_id text, entity_id text, event_type text, actor_id text, sort_time timestamp with time zone, revision bigint, payload jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 with q as (select upper(coalesce(p_report,'')) report, nullif(trim(coalesce(p_filters->>'query','')),'') query),
 mapped as (
 select e.* from public.workshop_v2_events e,q
 where (p_before is null or e.server_time<p_before or (e.server_time=p_before and p_before_id is not null and e.event_id<p_before_id)) and (
  q.report='AUDIT' or
  (q.report='REPEAT' and e.event_type like 'REPEAT%') or
  (q.report='ID001' and e.event_type like 'ID001%') or
  (q.report='OVERTIME' and e.event_type like 'OVERTIME%') or
  (q.report='PARTS_DELAY' and (e.event_type like 'SPARE_PART%' or e.event_type='PARTS_DELAY')) or
  (q.report='SPARE_PARTS' and e.event_type like 'SPARE_PART%' and (nullif(trim(coalesce(p_filters->>'listNo','')),'') is null or e.payload->>'listNo'=trim(p_filters->>'listNo'))) or
  (q.report='CONSUMABLES_VARIANCE' and e.event_type like 'CONSUMABLE%') or
  (q.report='JOB_COST' and (e.event_type like 'JOB%' or e.event_type like 'WORK%')) or
  (q.report in ('WIP','CYCLE_TIME','EFFICIENCY','COMPLETION_TARGET') and e.event_type like 'JOB%') or
  (q.report='JOB_SEARCH' and q.query is not null and (e.entity_id ilike '%'||q.query||'%' or coalesce(e.payload->>'jobCard','') ilike '%'||q.query||'%' or coalesce(e.payload->>'registration','') ilike '%'||q.query||'%'))
 ))
 select e.event_id,e.entity_id,e.event_type,e.actor_id,e.server_time,e.revision,e.payload from mapped e order by e.server_time desc, e.event_id desc limit greatest(1,least(coalesce(p_limit,100),500));
$function$
;
