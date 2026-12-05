-- Read-only, Admin-only work inbox. No content, decision, appeal or signal is changed.
create or replace function public.safety_admin_task_inbox_v1(
 p_view text default 'open',p_kind text default 'all',p_search text default '',p_limit integer default 25,p_offset integer default 0
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public set statement_timeout='3s' as $$
declare v_result jsonb;
begin
 if auth.uid() is null or public.safety_is_admin_v1() is not true then raise exception 'admin_required' using errcode='42501';end if;
 if p_view is null or p_view not in ('open','history') or p_kind is null or p_kind not in ('all','appeal','content','integrity','report','technical')
  or p_search is null or length(p_search)>160 or p_limit is null or p_limit not between 0 and 100 or p_offset is null or p_offset not between 0 and 100000 then
  raise exception 'invalid_moderation_inbox_query' using errcode='22023';end if;
 with active_appeals as materialized (
  select a.case_id from public.safety_appeals a where a.status in ('submitted','in_review')
 ), cases as (
  select c.id::text as task_id,'case'::text as entry_type,c.id as case_id,null::uuid as appeal_id,null::uuid as report_id,
   case when c.explanation_code='REVIEW_INTEGRITY_SIGNAL' or i.entity_type='review_integrity_case' then 'integrity'
    when exists(select 1 from public.safety_user_reports r where r.case_id=c.id and r.report_status in ('submitted','attached_to_case','under_review')) then 'report'
    when c.case_status='failed' or (c.case_status='needs_review' and c.explanation_code in ('TEXT_EVALUATION_QUEUED','IMAGE_ANALYSIS_QUEUED','NO_POLICY_VIOLATION','EVALUATION_RETRIES_EXHAUSTED')) then 'technical' else 'content' end as kind,
   case when c.case_status in ('needs_review','failed') then 'open' else 'history' end as bucket,
   i.content_type,i.entity_type,coalesce(nullif(p.display_name,''),nullif(p.username,''),'Unbekannter Account') as actor_name,
   s.name as spot_name,left(coalesce(i.text_content,''),280) as preview,
   c.explanation_code as reason,c.case_status as status,c.final_action as action,c.priority,
   coalesce(c.decided_at,c.updated_at,c.created_at) as updated_at,c.created_at
  from public.safety_cases c join public.safety_content_items i on i.id=c.content_item_id
  left join public.profiles p on p.id=i.actor_user_id left join public.spots s on s.id=i.spot_id
  where not exists(select 1 from active_appeals a where a.case_id=c.id)
   and not (coalesce(c.decision_source,'')='appeal_human' and exists(select 1 from public.safety_appeals a where a.case_id=c.id and a.status='decided'))
   and ((c.case_status in ('needs_review','failed') and i.lifecycle_status not in ('removed','deleted'))
    or (c.case_status in ('decided','closed') and (c.decision_source in ('human','human_admin','appeal_human') or c.final_action in ('remove','temporary_hide','limit'))))
 ), appeals as (
  select a.id::text,'appeal'::text,a.case_id,a.id,null::uuid,'appeal'::text,
   case when a.status in ('submitted','in_review') then 'open' else 'history' end,
   i.content_type,i.entity_type,coalesce(nullif(p.display_name,''),nullif(p.username,''),'Unbekannter Account'),
   s.name,left(coalesce(a.statement,''),280),a.appeal_reason,a.status,case when a.status='decided' then a.outcome else a.original_action end,100,
   coalesce(a.reviewed_at,a.submitted_at),a.submitted_at
  from public.safety_appeals a join public.safety_cases c on c.id=a.case_id
  join public.safety_content_items i on i.id=c.content_item_id
  left join public.profiles p on p.id=a.appellant_user_id left join public.spots s on s.id=i.spot_id
 ), reports as (
  select r.id::text,'report'::text,r.case_id,null::uuid,r.id,case when r.report_status in ('submitted','attached_to_case','under_review') and (c.id is null or c.case_status in ('decided','closed')) then 'technical' else 'report' end,
   case when r.report_status in ('submitted','attached_to_case','under_review') then 'open' else 'history' end,
   i.content_type,i.entity_type,coalesce(nullif(p.display_name,''),nullif(p.username,''),'Unbekannter Account'),
   s.name,left(coalesce(nullif(r.report_details,''),i.text_content,''),280),case when r.report_status in ('submitted','attached_to_case','under_review') and (c.id is null or c.case_status in ('decided','closed')) then 'REPORT_CASE_LINK_INCOMPLETE' else r.report_reason end,r.report_status,c.final_action,50,
   coalesce(r.reviewed_at,r.created_at),r.created_at
  from public.safety_user_reports r join public.safety_content_items i on i.id=r.content_item_id
  left join public.safety_cases c on c.id=r.case_id
  left join public.profiles p on p.id=r.reporter_user_id left join public.spots s on s.id=i.spot_id
  -- A report attached to an open human case/appeal is evidence, not another task.
  where r.case_id is null or (c.case_status not in ('needs_review','appealed') and not exists(select 1 from active_appeals a where a.case_id=r.case_id))
 ), items as materialized (
  select * from cases union all select * from appeals union all select * from reports
 ), matched as (
  select * from items where bucket=p_view and ((p_kind='all' and kind<>'technical') or kind=p_kind)
   and (btrim(p_search)='' or position(lower(btrim(p_search)) in lower(concat_ws(' ',task_id,actor_name,spot_name,preview)))>0)
 ), page as (
  select * from matched order by
   case when p_view='open' then case kind when 'appeal' then 0 when 'content' then 1 when 'report' then 2 when 'integrity' then 3 else 4 end end,
   case when p_view='open' then priority end desc,
   case when p_view='open' then created_at end asc,
   case when p_view='history' then updated_at end desc,entry_type,task_id limit p_limit offset p_offset
 )
 select jsonb_build_object('version',1,'view',p_view,'kind',p_kind,'total',(select count(*) from matched),'offset',p_offset,'limit',p_limit,
  'counts',jsonb_build_object('open',(select count(*) from items where bucket='open' and kind<>'technical'),
   'appeal',(select count(*) from items where bucket='open' and kind='appeal'),'content',(select count(*) from items where bucket='open' and kind='content'),
   'integrity',(select count(*) from items where bucket='open' and kind='integrity'),'report',(select count(*) from items where bucket='open' and kind='report'),
   'technical',(select count(*) from items where bucket='open' and kind='technical'),'history',(select count(*) from items where bucket='history' and kind<>'technical')),
  'rows',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb),'observed_at',now()) into v_result;
 return v_result;
end;$$;
revoke all on function public.safety_admin_task_inbox_v1(text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.safety_admin_task_inbox_v1(text,text,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
