-- DATABASE_PR: current Admin projections and repair of the existing analytics bridge.
-- Existing RPC names, grants and authorization remain. No runtime/model changes,
-- historical rewrites, new telemetry collection or consent expansion.
-- Decision counts are measured consent-bound vNext milestones; IQ counts are
-- retained learning references, never claimed as all searches or understanding accuracy.
-- Per-spot impressions/CTR are unknown until a canonical impression source exists.

CREATE OR REPLACE FUNCTION public.admin_spots_intelligence_v1(p_from timestamp with time zone, p_to timestamp with time zone, p_limit integer DEFAULT 500, p_offset integer DEFAULT 0, p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare r jsonb;
begin
  if not coalesce(public.admin_is_admin_v1(),false) then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '370 days' then raise exception 'invalid_date_range' using errcode='22023'; end if;
  with b as(
    select s.id spot_id,s.name,s.city,s.status,(s.owner_id is not null) partner,
      count(distinct e.id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name in('spot_opened','spot_detail_opened','decision_vnext_candidate_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened')) views,
      count(distinct e.user_id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to) users,
      null::bigint decision_impressions,
      count(distinct e.id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name='decision_vnext_candidate_opened') decision_opens,
      count(distinct rv.id) filter(where rv.created_at>=p_from and rv.created_at<p_to) reviews,
      count(distinct f.user_id) favorites,
      count(distinct e.id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name='spot_route_clicked') route_clicks,
      count(distinct e.id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name='spot_website_clicked') website_clicks,
      count(distinct e.id) filter(where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name='spot_phone_clicked') phone_clicks
    from public.spots s
    left join public.analytics_events e on e.spot_id=s.id
    left join public.reviews rv on rv.spot_id=s.id
    left join public.favorites f on f.spot_id=s.id
    where s.data_origin not in ('TEST','FIXTURE')
      and (p_search is null or concat_ws(' ',s.name,s.city) ilike '%'||p_search||'%')
    group by s.id,s.name,s.city,s.status,s.owner_id
  ), page as(
    select *,null::numeric ctr
    from b order by views desc,name,spot_id limit greatest(1,least(p_limit,2000)) offset greatest(p_offset,0)
  )
  select jsonb_build_object('metricsVersion','current-product@1.0','generatedAt',clock_timestamp(),'summary',jsonb_build_object('spots',(select count(*) from b),'viewed',(select count(*) from b where views>0),'partner_spots',(select count(*) from b where partner),'views',(select coalesce(sum(views),0) from b)),'categorySource','WORLD_AUTHORING_CURRENT_V1','spots',coalesce((
    select jsonb_agg(to_jsonb(page) || jsonb_build_object('primary_category',
      case when category.knowledge_state='KNOWN_VALUE'
        and category.visibility='PUBLIC' and category.stance='SUPPORTS'
        and (category.valid_from is null or category.valid_from<=now())
        and (category.valid_until is null or category.valid_until>now())
        and jsonb_typeof(category.value)='string'
        and exists(select 1 from world_knowledge_private.attribute_definitions definition
          where definition.registry_version=category.registry_version
            and definition.attribute_key='classification.primary_category'
            and definition.allowed_values @> jsonb_build_array(category.value#>>'{}'))
      then category.value#>>'{}' else null end)
      order by page.views desc,page.name,page.spot_id)
    from page
    left join lateral (
      -- Inspect the latest answer first. Never fall back to an older category
      -- when its successor is unknown, private, expired or held for review.
      select c.knowledge_state,c.value,c.visibility,c.stance,c.valid_from,c.valid_until,c.registry_version
      from world_knowledge_private.claims c
      where c.spot_id=page.spot_id and page.status='approved'
        and c.attribute_key='classification.primary_category' and c.scope='SPOT'
      order by c.last_changed_at desc,c.id desc limit 1
    ) category on true
  ),'[]'::jsonb)) into r;
  return r;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_users_intelligence_v1(p_from timestamp with time zone, p_to timestamp with time zone, p_limit integer DEFAULT 250, p_offset integer DEFAULT 0, p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare r jsonb;
begin
 if not coalesce(public.admin_is_admin_v1(),false) then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '370 days' then raise exception 'invalid_date_range' using errcode='22023'; end if;
 with base as (
  select u.id user_id,u.email,p.display_name,p.username,p.avatar_url,p.city,u.created_at registered_at,
   greatest((select max(e.occurred_at) from public.analytics_events e where e.user_id=u.id and (e.event_name not like 'decision_%' or e.event_name in ('decision_vnext_completed','decision_vnext_candidate_opened'))),
    (select max(a.last_seen_at) from public.analytics_sessions a where a.user_id=u.id),
    (select max(r.created_at) from public.reviews r where r.user_id=u.id)) last_active_at,
   (select count(*) from public.analytics_sessions a where a.user_id=u.id and a.started_at>=p_from and a.started_at<p_to) sessions,
   (select count(*) from public.analytics_events e where e.user_id=u.id and e.event_name='screen_view' and e.occurred_at>=p_from and e.occurred_at<p_to) screen_views,
   (select count(*) from public.analytics_events e where e.user_id=u.id and e.event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and e.occurred_at>=p_from and e.occurred_at<p_to) spot_opens,
   case when exists(select 1 from public.user_consents c where c.user_id=u.id and c.purpose_key='optional_product_analytics' and c.status='granted') then
    (select count(*) from public.analytics_events e where e.user_id=u.id and e.event_name='decision_vnext_completed' and e.occurred_at>=p_from and e.occurred_at<p_to) else null end decisions,
   (select count(*) from public.reviews r where r.user_id=u.id and r.created_at>=p_from and r.created_at<p_to) reviews,
   (exists(select 1 from public.analytics_events e where e.user_id=u.id and e.occurred_at<u.created_at+interval '7 days' and e.event_name in ('spot_opened','spot_detail_opened','decision_vnext_completed','review_submitted')) or exists(select 1 from public.reviews r where r.user_id=u.id and r.created_at<u.created_at+interval '7 days')) activated,
   (select a.platform from public.analytics_sessions a where a.user_id=u.id order by a.last_seen_at desc,a.id desc limit 1) platform,
   (select a.app_version from public.analytics_sessions a where a.user_id=u.id order by a.last_seen_at desc,a.id desc limit 1) app_version
  from auth.users u left join public.profiles p on p.id=u.id
  where u.deleted_at is null and (p_search is null or concat_ws(' ',u.email,p.display_name,p.username,p.city,u.id::text) ilike '%'||p_search||'%')
 ), page as (select * from base order by coalesce(last_active_at,registered_at) desc limit greatest(1,least(p_limit,1000)) offset greatest(p_offset,0))
 select jsonb_build_object('metricsVersion','current-product@1.0','generatedAt',clock_timestamp(),'summary',jsonb_build_object('registered',(select count(*) from base),'active',(select count(*) from base where last_active_at>=p_from and last_active_at<p_to),'activated',(select count(*) from base where activated),'sessions',(select coalesce(sum(sessions),0) from base)),'total',(select count(*) from base),'users',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb)) into r;
 return r;
end$function$;
CREATE OR REPLACE FUNCTION "public"."admin_user_detail_intelligence_v1"("p_user_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth'
    AS $$
declare r jsonb;
begin
 if not coalesce(public.admin_is_admin_v1(),false) then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '370 days' then raise exception 'invalid_date_range' using errcode='22023'; end if;
 select jsonb_build_object(
 'metricsVersion','current-product@1.0','generatedAt',clock_timestamp(),'user',(select to_jsonb(x) from(select u.id user_id,u.email,p.display_name,p.username,p.avatar_url,p.city,p.country,u.created_at registered_at,(select max(z.t) from(values((select max(e.occurred_at) from public.analytics_events e where e.user_id=u.id)),((select max(s.last_seen_at) from public.analytics_sessions s where s.user_id=u.id)),((select max(rv.created_at) from public.reviews rv where rv.user_id=u.id)))z(t))last_active_at,(select platform from public.analytics_sessions where user_id=u.id order by last_seen_at desc limit 1)platform,(select app_version from public.analytics_sessions where user_id=u.id order by last_seen_at desc limit 1)app_version from auth.users u left join public.profiles p on p.id=u.id where u.id=p_user_id)x),
 'metrics',jsonb_build_object('sessions',(select count(*) from public.analytics_sessions where user_id=p_user_id and started_at>=p_from and started_at<p_to),'screen_views',(select count(*) from public.analytics_events where user_id=p_user_id and event_name='screen_view' and occurred_at>=p_from and occurred_at<p_to),'spot_opens',(select count(*) from public.analytics_events where user_id=p_user_id and event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and occurred_at>=p_from and occurred_at<p_to),'decisions',case when exists(select 1 from public.user_consents c where c.user_id=p_user_id and c.purpose_key='optional_product_analytics' and c.status='granted') then (select count(*) from public.analytics_events where user_id=p_user_id and event_name='decision_vnext_completed' and occurred_at>=p_from and occurred_at<p_to) else null end,'reviews',(select count(*) from public.reviews where user_id=p_user_id and created_at>=p_from and created_at<p_to),'favorites',(select count(*) from public.favorites where user_id=p_user_id)),
 'timeline',coalesce((select jsonb_agg(to_jsonb(t) order by occurred_at desc) from(select 'event'::text kind,e.event_name name,e.screen_name,e.spot_id,s.name spot_name,e.occurred_at,e.properties from public.analytics_events e left join public.spots s on s.id=e.spot_id where e.user_id=p_user_id and (e.event_name not like 'decision_%' or e.event_name in ('decision_vnext_completed','decision_vnext_candidate_opened')) and e.occurred_at>=p_from and e.occurred_at<p_to union all select 'review','review_created',null,r.spot_id,s.name,r.created_at,jsonb_build_object('review_id',r.id) from public.reviews r left join public.spots s on s.id=r.spot_id where r.user_id=p_user_id and r.created_at>=p_from and r.created_at<p_to)t limit 300),'[]'::jsonb)
 ) into r; return r;
end$$;

CREATE OR REPLACE FUNCTION public.admin_partners_intelligence_v1(p_from timestamp with time zone, p_to timestamp with time zone, p_limit integer DEFAULT 100, p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(), false) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '370 days' then raise exception 'invalid_date_range' using errcode='22023'; end if;

  with partner_spots as (
    select
      s.id,
      s.name,
      s.city,
      s.status,
      s.owner_id,
      s.header_photo_path,
      coalesce(
        nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
        nullif(p.display_name, ''),
        case when p.username is not null then '@' || p.username else null end,
        s.owner_id::text
      ) as owner_name,
      p.username as owner_username,
      p.avatar_url as owner_avatar
    from public.spots s
    left join public.profiles p on p.id::text = s.owner_id::text
    where s.owner_id is not null
      and (
        p_search is null or trim(p_search) = '' or
        concat_ws(' ', s.name, s.city, p.first_name, p.last_name, p.display_name, p.username, s.owner_id::text)
          ilike '%' || trim(p_search) || '%'
      )
  ),
  event_rollup as (
    select
      e.spot_id::text as spot_id_text,
      count(*) filter (where e.event_name in (
        'spot_opened','spot_detail_opened','decision_vnext_candidate_opened','map_spot_opened',
        'feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened'
      )) as views,
      count(distinct e.user_id) filter (where e.event_name in (
        'spot_opened','spot_detail_opened','decision_vnext_candidate_opened','map_spot_opened',
        'feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened'
      )) as unique_users,
      null::bigint as decision_impressions,
      count(*) filter (where e.event_name = 'decision_vnext_candidate_opened') as decision_opens,
      count(*) filter (where e.event_name = 'spot_route_clicked') as route_clicks,
      count(*) filter (where e.event_name = 'spot_website_clicked') as website_clicks,
      count(*) filter (where e.event_name = 'spot_phone_clicked') as phone_clicks,
      max(e.occurred_at) as last_activity
    from public.analytics_events e
    where e.occurred_at >= p_from and e.occurred_at < p_to
      and e.spot_id is not null
    group by e.spot_id::text
  ),
  review_rollup as (
    select r.spot_id::text as spot_id_text, count(*) as reviews
    from public.reviews r
    where r.created_at >= p_from and r.created_at < p_to
    group by r.spot_id::text
  ),
  rows_data as (
    select
      ps.id as spot_id,
      ps.name,
      ps.city,
      ps.status,
      ps.owner_id,
      ps.owner_name,
      ps.owner_username,
      ps.owner_avatar,
      ps.header_photo_path,
      coalesce(er.views,0) as views,
      coalesce(er.unique_users,0) as unique_users,
      null::bigint as decision_impressions,
      coalesce(er.decision_opens,0) as decision_opens,
      null::numeric as decision_ctr,
      coalesce(rr.reviews,0) as reviews,
      coalesce(er.route_clicks,0) as route_clicks,
      coalesce(er.website_clicks,0) as website_clicks,
      coalesce(er.phone_clicks,0) as phone_clicks,
      coalesce(er.route_clicks,0)+coalesce(er.website_clicks,0)+coalesce(er.phone_clicks,0) as intent_actions,
      er.last_activity
    from partner_spots ps
    left join event_rollup er on er.spot_id_text = ps.id::text
    left join review_rollup rr on rr.spot_id_text = ps.id::text
  ),
  limited_rows as (
    select * from rows_data
    order by intent_actions desc, views desc, name asc
    limit greatest(1, least(coalesce(p_limit,100),500))
  ),
  owner_rollup as (
    select
      owner_id,
      max(owner_name) as owner_name,
      count(*) as spots,
      sum(views) as views,
      sum(unique_users) as unique_users,
      sum(intent_actions) as intent_actions,
      sum(reviews) as reviews
    from rows_data
    group by owner_id
    order by intent_actions desc, views desc
    limit 50
  ),
  claim_counts as (
    select
      status,
      count(*) as claims
    from public.spot_claims
    where created_at >= p_from and created_at < p_to
    group by status
  )
  select jsonb_build_object(
    'metricsVersion','current-product@1.0','generatedAt',clock_timestamp(),'summary', jsonb_build_object(
      'partner_spots', (select count(*) from partner_spots),
      'active_owners', (select count(distinct owner_id) from partner_spots),
      'views', coalesce((select sum(views) from rows_data),0),
      'unique_users', coalesce((select sum(unique_users) from rows_data),0),
      'reviews', coalesce((select sum(reviews) from rows_data),0),
      'intent_actions', coalesce((select sum(intent_actions) from rows_data),0),
      'route_clicks', coalesce((select sum(route_clicks) from rows_data),0),
      'website_clicks', coalesce((select sum(website_clicks) from rows_data),0),
      'phone_clicks', coalesce((select sum(phone_clicks) from rows_data),0),
      'pending_claims', (select count(*) from public.spot_claims where status='pending'),
      'approved_claims_period', (select count(*) from public.spot_claims where status='approved' and updated_at >= p_from and updated_at < p_to)
    ),
    'partners', coalesce((select jsonb_agg(to_jsonb(x)) from limited_rows x), '[]'::jsonb),
    'owners', coalesce((select jsonb_agg(to_jsonb(x)) from owner_rollup x), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(to_jsonb(x)) from claim_counts x), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_spot_detail_intelligence_v1(p_spot_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare r jsonb;
begin
 if not coalesce(public.admin_is_admin_v1(),false) then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '370 days' then raise exception 'invalid_date_range' using errcode='22023'; end if;
 select jsonb_build_object('metricsVersion','current-product@1.0','generatedAt',clock_timestamp(),'spot',(select to_jsonb(x) from(select id,name,city,status,owner_id,header_photo_path from public.spots where id=p_spot_id)x),'metrics',jsonb_build_object('views',(select count(*) from public.analytics_events where spot_id=p_spot_id and event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and occurred_at>=p_from and occurred_at<p_to and event_name in('spot_opened','spot_detail_opened','decision_vnext_candidate_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened')),'users',(select count(distinct user_id) from public.analytics_events where spot_id=p_spot_id and event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and occurred_at>=p_from and occurred_at<p_to),'decision_impressions',null,'decision_opens',(select count(*) from public.analytics_events where spot_id=p_spot_id and event_name='decision_vnext_candidate_opened' and occurred_at>=p_from and occurred_at<p_to),'ctr',null,'reviews',(select count(*) from public.reviews where spot_id=p_spot_id and created_at>=p_from and created_at<p_to),'favorites',(select count(*) from public.favorites where spot_id=p_spot_id),'route_clicks',(select count(*) from public.analytics_events where spot_id=p_spot_id and event_name='spot_route_clicked' and occurred_at>=p_from and occurred_at<p_to),'website_clicks',(select count(*) from public.analytics_events where spot_id=p_spot_id and event_name='spot_website_clicked' and occurred_at>=p_from and occurred_at<p_to),'phone_clicks',(select count(*) from public.analytics_events where spot_id=p_spot_id and event_name='spot_phone_clicked' and occurred_at>=p_from and occurred_at<p_to)),'sources',coalesce((select jsonb_agg(to_jsonb(x)) from(select coalesce(properties->>'source',screen_name,'direct')source,count(*)views from public.analytics_events where spot_id=p_spot_id and event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and occurred_at>=p_from and occurred_at<p_to group by 1 order by 2 desc)x),'[]'::jsonb),'daily',coalesce((select jsonb_agg(to_jsonb(x) order by x.day) from(select date_trunc('day',occurred_at at time zone 'Europe/Zurich')::date as day,count(*) as views,count(distinct user_id) as users from public.analytics_events where spot_id=p_spot_id and event_name in ('spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened','profile_favorite_spot_opened','nearby_spot_opened','decision_vnext_candidate_opened') and occurred_at>=p_from and occurred_at<p_to group by 1)x),'[]'::jsonb)) into r;return r;
end$function$;
create or replace function public.backyrd_admin_user_intelligence_cockpit_list_v1(
  p_search text default null,
  p_limit integer default 100,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(),false) then
    raise exception 'admin_required' using errcode='42501';
  end if;

  with users as (
    select
      u.id as user_id,
      u.email,
      p.display_name,
      p.username,
      p.avatar_url,
      p.city,
      u.created_at as registered_at,
      c.status as consent_status,
      c.updated_at as consent_updated_at,
      s.snapshot_id,
      s.source_watermark,
      s.updated_at as snapshot_updated_at,
      snap.runtime_version,
      snap.node_count,
      coalesce(snap.card#>>'{content,knowledgeLevel}',snap.card->>'knowledgeLevel','UNKNOWN') as knowledge_level,
      coalesce((select count(*) from public.backyrd_memory_events_v1 m where m.user_id=u.id),0)::int as memory_event_count,
      coalesce((select count(*) from decision_vnext_private.product_learning_records_v1 l where l.user_id=u.id),0)::int as product_learning_count,
      coalesce((select count(distinct l.record->>'decisionId') from decision_vnext_private.product_learning_records_v1 l where l.user_id=u.id),0)::int as decision_count,
      coalesce((select count(*) from public.backyrd_user_intelligence_change_ledger_v1 l where l.user_id=u.id),0)::int as profile_change_count,
      (select max(x.at) from (values
        ((select max(m.occurred_at) from public.backyrd_memory_events_v1 m where m.user_id=u.id)),
        ((select max(l.occurred_at) from decision_vnext_private.product_learning_records_v1 l where l.user_id=u.id)),
        ((select max(l.created_at) from decision_vnext_private.product_learning_records_v1 l where l.user_id=u.id)),
        (s.updated_at)
      ) x(at)) as last_intelligence_activity
    from auth.users u
    left join public.profiles p on p.id=u.id
    left join lateral (
      select status,updated_at from public.user_consents c
      where c.user_id=u.id and c.purpose_key='personalized_recommendations'
      order by c.updated_at desc limit 1
    ) c on true
    left join public.backyrd_user_intelligence_latest_v1 s on s.user_id=u.id
    left join public.backyrd_user_intelligence_snapshots_v2 snap
      on snap.snapshot_id=s.snapshot_id and snap.user_id=u.id
    where u.deleted_at is null
      and (nullif(btrim(p_search),'') is null or concat_ws(' ',u.email,p.display_name,p.username,p.city,u.id::text) ilike '%'||btrim(p_search)||'%')
  ), enriched as (
    select users.*,
      case
        when consent_status is distinct from 'granted' then 'NO_CONSENT'
        when snapshot_id is null and memory_event_count=0 then 'EMPTY'
        when snapshot_id is null or coalesce(node_count,0)=0 then 'BUILDING'
        when knowledge_level='SUFFICIENT' then 'ESTABLISHED'
        else 'LEARNING'
      end as profile_state,
      least(100,
        (case when consent_status='granted' then 15 else 0 end) +
        (case when snapshot_id is not null then 20 else 0 end) +
        least(30,coalesce(node_count,0)*3) +
        least(20,memory_event_count*2) +
        least(15,product_learning_count)
      )::int as coverage_score
    from users
  ), page as (
    select * from enriched
    order by coalesce(last_intelligence_activity,registered_at) desc,user_id
    limit greatest(1,least(coalesce(p_limit,100),500))
    offset greatest(coalesce(p_offset,0),0)
  )
  select jsonb_build_object(
    'metricsVersion','current-product@1.0',
    'contractVersion','backyrd.admin-user-intelligence-cockpit-list@1.0',
    'generatedAt',clock_timestamp(),
    'summary',jsonb_build_object(
      'users',(select count(*) from enriched),
      'consented',(select count(*) from enriched where consent_status='granted'),
      'withProfile',(select count(*) from enriched where snapshot_id is not null),
      'established',(select count(*) from enriched where profile_state='ESTABLISHED'),
      'memoryEvents',(select coalesce(sum(memory_event_count),0) from enriched),
      'profileChanges',(select coalesce(sum(profile_change_count),0) from enriched)
    ),
    'users',coalesce((select jsonb_agg(to_jsonb(page) order by coalesce(last_intelligence_activity,registered_at) desc,user_id) from page),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.backyrd_admin_user_intelligence_cockpit_detail_v1(
  p_user_id uuid,
  p_limit integer default 200
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_result jsonb;v_limit integer:=greatest(20,least(coalesce(p_limit,200),500));
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(),false) then
    raise exception 'admin_required' using errcode='42501';
  end if;
  if p_user_id is null or not exists(select 1 from auth.users u where u.id=p_user_id and u.deleted_at is null) then
    raise exception 'user_not_found' using errcode='22023';
  end if;

  with identity as (
    select u.id user_id,u.email,p.display_name,p.username,p.avatar_url,p.city,p.country,u.created_at registered_at
    from auth.users u left join public.profiles p on p.id=u.id where u.id=p_user_id
  ), consent as (
    select c.status,c.document_id,c.granted_at,c.withdrawn_at,c.source,c.app_version,c.updated_at
    from public.user_consents c where c.user_id=p_user_id and c.purpose_key='personalized_recommendations'
    order by c.updated_at desc limit 1
  ), latest as (
    select l.snapshot_id,l.source_watermark,l.updated_at,s.runtime_version,s.input_contract_version,s.source_hash,s.snapshot_hash,s.card,s.node_count,s.created_at
    from public.backyrd_user_intelligence_latest_v1 l
    join public.backyrd_user_intelligence_snapshots_v2 s on s.snapshot_id=l.snapshot_id and s.user_id=l.user_id
    where l.user_id=p_user_id
  ), nodes as (
    select n.node_key,n.node
    from public.backyrd_user_intelligence_snapshot_nodes_v1 n join latest l on l.snapshot_id=n.snapshot_id
  ), node_metrics as (
    select count(*)::int node_count,
      count(*) filter(where coalesce(node#>>'{knowledgeState}',node->>'knowledgeState','') in ('POSITIVE','NEGATIVE','MIXED'))::int established_count,
      count(*) filter(where coalesce(node#>>'{knowledgeState}',node->>'knowledgeState','') like 'HYPOTHESIS_%')::int hypothesis_count,
      count(*) filter(where coalesce((node->>'confidence')::numeric,0)>=.75)::int high_confidence_count,
      count(*) filter(where jsonb_array_length(coalesce(node->'contradictions','[]'::jsonb))>0)::int contradiction_count
    from nodes
  ), memory as (
    select m.id,m.event_type,m.event_class,m.evidence_family,m.occurred_at,m.ingested_at,m.session_id,m.decision_id,m.spot_id,s.name spot_name,
      m.exposure_rank,m.retention_class,m.expires_at,m.supersedes_event_id
    from public.backyrd_memory_events_v1 m left join public.spots s on s.id=m.spot_id
    where m.user_id=p_user_id order by m.occurred_at desc,m.id desc limit v_limit
  ), changes as (
    select l.id,l.node_key,l.reason_code,l.engine_version,l.occurred_at,l.triggering_chain_ids,l.previous_node,l.next_node
    from public.backyrd_user_intelligence_change_ledger_v1 l where l.user_id=p_user_id
    order by l.occurred_at desc,l.id desc limit v_limit
  ), learning as (
    select l.id,l.event_type,l.event_id,l.occurred_at,l.created_at,l.record->>'decisionId' decision_id,
      l.record->>'sessionId' session_id,l.record->>'spotId' spot_id,s.name spot_name,
      l.record->>'semanticDisposition' semantic_disposition,l.generation
    from decision_vnext_private.product_learning_records_v1 l
    left join public.spots s on s.id=(case when l.record->>'spotId' ~ '^[0-9a-f-]{36}$' then (l.record->>'spotId')::uuid else null end)
    where l.user_id=p_user_id order by l.occurred_at desc,l.id desc limit v_limit
  ), decision_refs as (
    select (l.record->>'decisionId')::uuid id,min(l.occurred_at) created_at,
      max(l.occurred_at) last_event_at,count(*)::int learning_event_count
    from decision_vnext_private.product_learning_records_v1 l
    where l.user_id=p_user_id and l.record->>'decisionId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    group by l.record->>'decisionId' order by max(l.occurred_at) desc limit 100
  ), decisions as (
    -- Learning references do not reconstruct the original request or prove a successful result.
    select d.id,null::text city,d.created_at,
      '{}'::jsonb current_intent,'{}'::jsonb retrieval_funnel,
      jsonb_build_object('source','PRODUCT_LEARNING','lastEventAt',d.last_event_at) final_disposition,
      null::timestamptz completed_at,
      (select count(*)::int from public.backyrd_memory_events_v1 m where m.user_id=p_user_id and m.decision_id=d.id) memory_event_count,
      d.learning_event_count,null::int directly_attributed_changes
    from decision_refs d
  ), work as (
    select state,count(*)::int count,min(created_at) oldest,max(updated_at) latest,
      coalesce(jsonb_object_agg(coalesce(failure_code,'NONE'),failure_count) filter(where failure_code is not null),'{}'::jsonb) failure_codes
    from (
      select w.state,w.created_at,w.updated_at,w.failure_code,count(*) over(partition by w.state,w.failure_code)::int failure_count
      from public.backyrd_user_intelligence_work_v1 w where w.user_id=p_user_id
    ) x group by state
  ), metrics as (
    select
      (select count(*) from memory)::int memory_visible,
      (select count(*) from public.backyrd_memory_events_v1 m where m.user_id=p_user_id)::int memory_total,
      (select count(*) from learning)::int learning_visible,
      (select count(*) from decision_vnext_private.product_learning_records_v1 l where l.user_id=p_user_id)::int learning_total,
      (select count(distinct l.record->>'decisionId') from decision_vnext_private.product_learning_records_v1 l where l.user_id=p_user_id)::int decisions_total,
      (select count(*) from public.backyrd_user_intelligence_change_ledger_v1 l where l.user_id=p_user_id)::int changes_total
  )
  select jsonb_build_object(
    'metricsVersion','current-product@1.0',
    'contractVersion','backyrd.admin-user-intelligence-cockpit-detail@1.0',
    'generatedAt',clock_timestamp(),
    'user',(select to_jsonb(identity) from identity),
    'consent',coalesce((select to_jsonb(consent) from consent),jsonb_build_object('status','missing')),
    'profile',jsonb_build_object(
      'state',case when coalesce((select status from consent),'missing')<>'granted' then 'NO_CONSENT' when not exists(select 1 from latest) then 'EMPTY' when coalesce((select node_count from node_metrics),0)=0 then 'BUILDING' when coalesce((select card#>>'{content,knowledgeLevel}' from latest),(select card->>'knowledgeLevel' from latest),'UNKNOWN')='SUFFICIENT' then 'ESTABLISHED' else 'LEARNING' end,
      'snapshot',coalesce((select jsonb_build_object('snapshotId',snapshot_id,'sourceWatermark',source_watermark,'updatedAt',updated_at,'runtimeVersion',runtime_version,'inputContractVersion',input_contract_version,'sourceHash',source_hash,'snapshotHash',snapshot_hash,'createdAt',created_at,'card',card) from latest),'null'::jsonb),
      'metrics',coalesce((select to_jsonb(node_metrics) from node_metrics),jsonb_build_object('node_count',0,'established_count',0,'hypothesis_count',0,'high_confidence_count',0,'contradiction_count',0)),
      'nodes',coalesce((select jsonb_agg(jsonb_build_object('nodeKey',node_key,'node',node) order by node_key) from nodes),'[]'::jsonb)
    ),
    'gaps',jsonb_strip_nulls(jsonb_build_object(
      'consent',case when coalesce((select status from consent),'missing')<>'granted' then 'Personalisierungs-Consent fehlt; es darf kein Profil aufgebaut werden.' end,
      'snapshot',case when not exists(select 1 from latest) and (select status from consent)='granted' then 'Noch kein kanonischer Snapshot; neue zulässige Evidenz muss verarbeitet werden.' end,
      'taste',case when coalesce((select node_count from node_metrics),0)=0 and exists(select 1 from latest) then 'Noch keine belastbaren Taste-Knoten im aktuellen Snapshot.' end,
      'hypotheses',case when coalesce((select hypothesis_count from node_metrics),0)>0 then (select hypothesis_count from node_metrics)||' Hypothesen benötigen weitere unabhängige, konsistente Evidenz.' end,
      'contradictions',case when coalesce((select contradiction_count from node_metrics),0)>0 then (select contradiction_count from node_metrics)||' Knoten enthalten widersprüchliche Evidenz.' end,
      'directSignals',case when (select learning_total from metrics)=0 then 'Noch keine Product-v1-Learning-Ereignisse aufgezeichnet.' end
    )),
    'totals',(select to_jsonb(metrics) from metrics),
    'decisions',coalesce((select jsonb_agg(to_jsonb(decisions) order by created_at desc) from decisions),'[]'::jsonb),
    'memory',coalesce((select jsonb_agg(to_jsonb(memory) order by occurred_at desc) from memory),'[]'::jsonb),
    'learning',coalesce((select jsonb_agg(to_jsonb(learning) order by occurred_at desc) from learning),'[]'::jsonb),
    'changes',coalesce((select jsonb_agg(to_jsonb(changes) order by occurred_at desc) from changes),'[]'::jsonb),
    'work',coalesce((select jsonb_agg(to_jsonb(work) order by state) from work),'[]'::jsonb),
    'privacy',jsonb_build_object('rawDecisionTextIncluded',false,'rawTokensIncluded',false,'serviceCredentialsIncluded',false,'adminAuthorityRequired',true)
  ) into v_result;
  return v_result;
end;
$$;

-- vNext references must not enter the legacy decision_sessions FK column.
-- The existing consent trigger still gates each insert; no backfill or new event family.
create or replace function decision_vnext_private.capture_product_growth_success_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_envelope jsonb;
  v_decision_id uuid;
begin
  if new.purpose <> 'PRODUCT_DECISION_VNEXT_EVALUATION'
     or new.response_contract_version <> 'backyrd.decision-vnext.product-response@1.0' then
    return new;
  end if;

  begin
    v_envelope := new.response_envelope_bytes::jsonb;
    if v_envelope#>>'{response,status}' <> 'AVAILABLE' then return new; end if;
    v_decision_id := (v_envelope#>>'{response,decisionId}')::uuid;
  exception when others then
    return new;
  end;

  if v_decision_id is null then return new; end if;
  if not exists (
    select 1 from public.analytics_events e
    where e.user_id = new.auth_user_id
      and e.event_name = 'decision_vnext_completed'
      and (e.properties->>'product_decision_id' = v_decision_id::text or e.decision_id = v_decision_id)
  ) then
    insert into public.analytics_events(
      user_id,event_name,screen_name,entity_type,entity_id,decision_id,
      properties,occurred_at
    ) values (
      new.auth_user_id,'decision_vnext_completed','wohin','decision',v_decision_id,null,
      pg_catalog.jsonb_build_object(
        'source','sealed_product_ledger','product_decision_id',v_decision_id,
        'contract_version',new.response_contract_version,
        'generation',new.generation,
        'candidate_count',pg_catalog.jsonb_array_length(coalesce(v_envelope#>'{response,candidates}','[]'::jsonb))
      ),new.created_at
    );
  end if;
  return new;
end;
$$;

-- vNext references must not enter the legacy decision_sessions FK column.
-- The existing consent trigger still gates each insert; no backfill or new event family.
create or replace function decision_vnext_private.capture_product_growth_open_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_decision_id uuid;
  v_spot_id uuid;
begin
  if new.event_type <> 'candidate_opened' then return new; end if;
  begin
    v_decision_id := (new.record->>'decisionId')::uuid;
    v_spot_id := (new.record->>'spotId')::uuid;
  exception when others then
    return new;
  end;

  if v_decision_id is null or v_spot_id is null then return new; end if;
  if not exists (
    select 1 from public.analytics_events e
    where e.user_id = new.user_id
      and e.event_name = 'decision_vnext_candidate_opened'
      and (e.properties->>'product_decision_id' = v_decision_id::text or e.decision_id = v_decision_id)
      and e.spot_id = v_spot_id
  ) then
    insert into public.analytics_events(
      user_id,event_name,screen_name,entity_type,entity_id,spot_id,decision_id,
      properties,occurred_at
    ) values (
      new.user_id,'decision_vnext_candidate_opened','wohin','spot',v_spot_id,v_spot_id,null,
      pg_catalog.jsonb_build_object('source','consent_bound_product_interaction','product_decision_id',v_decision_id),new.occurred_at
    );
  end if;
  return new;
end;
$$;

-- Do not turn the repaired forward path into a promise of complete past telemetry.
create or replace function public.admin_growth_intelligence_v2(
  p_from timestamptz,p_to timestamptz
) returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_live jsonb;
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(),false) then
    raise exception 'admin_required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_from>=p_to or p_to>v_now+interval '5 minutes'
     or p_to-p_from>interval '370 days' then
    raise exception 'invalid_date_range' using errcode='22023';
  end if;

  v_live := public.founder_live_product_overview_v2();

  with
  measured_events as materialized (
    select e.user_id,e.event_name,e.occurred_at,e.properties,e.decision_id,e.spot_id
    from public.analytics_events e
    where e.user_id is not null and e.occurred_at<p_to
      and e.event_name in (
        'app_opened','app_foregrounded','screen_view','spot_opened','spot_detail_opened',
        'map_spot_opened','feed_spot_opened','profile_spot_opened','nearby_spot_opened',
        'decision_vnext_completed','decision_vnext_candidate_opened','review_submitted'
      )
  ),
  consented as materialized (
    select c.user_id
    from public.user_consents c
    where c.purpose_key='optional_product_analytics' and c.status='granted'
  ),
  user_facts as materialized (
    select u.id user_id,u.created_at registered_at,(c.user_id is not null) analytics_enabled,
      min(e.occurred_at) filter(where e.event_name='decision_vnext_completed') first_decision_at,
      min(e.occurred_at) filter(where e.event_name='decision_vnext_candidate_opened') first_open_at,
      min(e.occurred_at) filter(where e.event_name in (
        'spot_opened','spot_detail_opened','map_spot_opened','feed_spot_opened','profile_spot_opened',
        'nearby_spot_opened','decision_vnext_completed','decision_vnext_candidate_opened','review_submitted'
      )) first_value_at
    from auth.users u
    left join consented c on c.user_id=u.id
    left join measured_events e on e.user_id=u.id and e.occurred_at>=u.created_at
    where u.deleted_at is null
    group by u.id,u.created_at,c.user_id
  ),
  cohort as materialized (
    select * from user_facts where registered_at>=p_from and registered_at<p_to
  ),
  active as materialized (
    select distinct e.user_id from measured_events e
    where e.occurred_at>=p_from and e.occurred_at<p_to
      and e.event_name in ('app_opened','app_foregrounded','screen_view','spot_detail_opened','decision_vnext_completed','decision_vnext_candidate_opened','review_submitted')
  ),
  daily_series as (
    select pg_catalog.generate_series(
      pg_catalog.date_trunc('day',p_from),
      pg_catalog.date_trunc('day',p_to-interval '1 millisecond'),interval '1 day'
    )::date metric_date
  ),
  daily as (
    select d.metric_date,
      (select count(*)::integer from auth.users u where u.deleted_at is null and u.created_at>=d.metric_date::timestamptz and u.created_at<(d.metric_date+1)::timestamptz) registrations,
      (select count(distinct e.user_id)::integer from measured_events e where e.occurred_at>=d.metric_date::timestamptz and e.occurred_at<(d.metric_date+1)::timestamptz) measured_active_users,
      (select count(*)::integer from measured_events e where e.event_name='decision_vnext_completed' and e.occurred_at>=d.metric_date::timestamptz and e.occurred_at<(d.metric_date+1)::timestamptz) successful_decisions,
      (select count(*)::integer from measured_events e where e.event_name='decision_vnext_candidate_opened' and e.occurred_at>=d.metric_date::timestamptz and e.occurred_at<(d.metric_date+1)::timestamptz) candidate_opens
    from daily_series d
  ),
  cohorts as (
    select pg_catalog.date_trunc('week',f.registered_at)::date cohort_week,
      count(*)::integer cohort_size,
      count(*) filter(where f.analytics_enabled)::integer measurable_users,
      count(*) filter(where f.first_decision_at<f.registered_at+interval '7 days')::integer activated,
      count(*) filter(where f.registered_at<=v_now-interval '2 days')::integer d1_eligible,
      count(*) filter(where f.registered_at<=v_now-interval '8 days')::integer d7_eligible,
      count(*) filter(where f.registered_at<=v_now-interval '31 days')::integer d30_eligible,
      count(*) filter(where f.registered_at<=v_now-interval '2 days' and exists(
        select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '1 day' and e.occurred_at<f.registered_at+interval '2 days'))::integer d1_retained,
      count(*) filter(where f.registered_at<=v_now-interval '8 days' and exists(
        select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '7 days' and e.occurred_at<f.registered_at+interval '8 days'))::integer d7_retained,
      count(*) filter(where f.registered_at<=v_now-interval '31 days' and exists(
        select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '30 days' and e.occurred_at<f.registered_at+interval '31 days'))::integer d30_retained
    from user_facts f where f.registered_at>=p_from and f.registered_at<p_to
    group by 1 order by 1
  ),
  funnel as (
    select 1 step_order,'Registriert'::text step_name,count(*)::integer users,'ALL_ACCOUNTS'::text coverage from cohort
    union all select 2,'Analytics messbar',count(*)::integer,'OPTIONAL_ANALYTICS_CONSENT' from cohort where analytics_enabled
    union all select 3,'Erste erfolgreiche Decision vNext',count(*)::integer,'OPTIONAL_ANALYTICS_CONSENT' from cohort where analytics_enabled and first_decision_at<registered_at+interval '7 days'
    union all select 4,'Erstes vorgeschlagenes Ziel geöffnet',count(*)::integer,'ANALYTICS_AND_PERSONALIZATION_CONSENT' from cohort where analytics_enabled and first_decision_at is not null and first_open_at is not null
    union all select 5,'Zurückgekehrt an Tag 7',count(*)::integer,'OPTIONAL_ANALYTICS_CONSENT' from cohort f where analytics_enabled and first_decision_at is not null and exists(
      select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '7 days' and e.occurred_at<f.registered_at+interval '8 days')
  ),
  acquisition as (
    select coalesce(nullif(e.properties->>'source',''),nullif(e.properties->>'channel',''),'Direkt / unbekannt') source,
      count(distinct e.user_id)::integer users
    from measured_events e
    where e.occurred_at>=p_from and e.occurred_at<p_to and e.event_name in ('app_opened','screen_view')
    group by 1 order by users desc limit 12
  ),
  summary as (
    select
      (select count(*)::integer from cohort) registrations,
      (select count(*)::integer from cohort where analytics_enabled) measurable_registrations,
      (select count(*)::integer from cohort where analytics_enabled and first_decision_at<registered_at+interval '7 days') activated,
      (select count(*)::integer from active) measured_active_users,
      (select count(*)::integer from active a where exists(select 1 from measured_events e where e.user_id=a.user_id and e.occurred_at<p_from)) returning_users,
      (select count(*)::integer from measured_events e where e.event_name='decision_vnext_completed' and e.occurred_at>=p_from and e.occurred_at<p_to) successful_decisions,
      (select count(distinct e.user_id)::integer from measured_events e where e.event_name='decision_vnext_completed' and e.occurred_at>=p_from and e.occurred_at<p_to) decision_users,
      (select count(*)::integer from measured_events e where e.event_name='decision_vnext_candidate_opened' and e.occurred_at>=p_from and e.occurred_at<p_to) candidate_opens,
      (select count(*)::integer from cohort where registered_at<=v_now-interval '2 days') d1_eligible,
      (select count(*)::integer from cohort f where registered_at<=v_now-interval '2 days' and exists(select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '1 day' and e.occurred_at<f.registered_at+interval '2 days')) d1_retained,
      (select count(*)::integer from cohort where registered_at<=v_now-interval '8 days') d7_eligible,
      (select count(*)::integer from cohort f where registered_at<=v_now-interval '8 days' and exists(select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '7 days' and e.occurred_at<f.registered_at+interval '8 days')) d7_retained,
      (select count(*)::integer from cohort where registered_at<=v_now-interval '31 days') d30_eligible,
      (select count(*)::integer from cohort f where registered_at<=v_now-interval '31 days' and exists(select 1 from measured_events e where e.user_id=f.user_id and e.occurred_at>=f.registered_at+interval '30 days' and e.occurred_at<f.registered_at+interval '31 days')) d30_retained,
      (select pg_catalog.percentile_cont(0.5) within group(order by extract(epoch from(first_decision_at-registered_at))/60.0) from cohort where analytics_enabled and first_decision_at>=registered_at and first_decision_at<registered_at+interval '7 days') median_ttv
  )
  select pg_catalog.jsonb_build_object(
    'contractVersion','backyrd.admin-growth-intelligence@2.0',
    'generatedAt',v_now,'freshForSeconds',75,
    'range',pg_catalog.jsonb_build_object('from',p_from,'to',p_to),
    'product',pg_catalog.jsonb_build_object(
      'effectiveState',v_live#>>'{product,effectiveState}',
      'engine',v_live#>>'{product,engine}',
      'route',v_live#>>'{product,route}',
      'singleRoute',(v_live#>>'{product,singleRoute}')::boolean,
      'legacyFallback',(v_live#>>'{product,legacyFallback}')::boolean,
      'successfulDecisions24h',(v_live#>>'{activity,successfulDecisions24h}')::integer,
      'activeDecisionUsers24h',(v_live#>>'{activity,activeDecisionUsers24h}')::integer,
      'lastSuccessfulDecisionAt',v_live#>>'{activity,lastSuccessfulDecisionAt}',
      'errorTelemetryStatus',v_live#>>'{activity,errorTelemetry,status}'
    ),
    'summary',(select pg_catalog.jsonb_build_object(
      'registrations',registrations,'measurableRegistrations',measurable_registrations,
      'activationRate',case when measurable_registrations=0 then null else pg_catalog.round(100.0*activated/measurable_registrations,1) end,
      'activated',activated,'measuredActiveUsers',measured_active_users,'returningUsers',returning_users,
      'successfulDecisions',successful_decisions,'decisionUsers',decision_users,'candidateOpens',candidate_opens,
      'medianTimeToValueMinutes',case when median_ttv is null then null else pg_catalog.round(median_ttv::numeric,1) end,
      'd1Retention',case when d1_eligible=0 then null else pg_catalog.round(100.0*d1_retained/d1_eligible,1) end,'d1Eligible',d1_eligible,
      'd7Retention',case when d7_eligible=0 then null else pg_catalog.round(100.0*d7_retained/d7_eligible,1) end,'d7Eligible',d7_eligible,
      'd30Retention',case when d30_eligible=0 then null else pg_catalog.round(100.0*d30_retained/d30_eligible,1) end,'d30Eligible',d30_eligible
    ) from summary),
    'coverage',pg_catalog.jsonb_build_object(
      'registeredUsers',(select count(*)::integer from user_facts),
      'analyticsConsentedUsers',(select count(*)::integer from user_facts where analytics_enabled),
      'analyticsConsentPercent',case when (select count(*) from user_facts)=0 then 0 else pg_catalog.round(100.0*(select count(*) from user_facts where analytics_enabled)/(select count(*) from user_facts),1) end,
      'decisionSuccessSource','SEALED_PRODUCT_LEDGER_TO_CONSENTED_ANALYTICS',
      'candidateOpenSource','CONSENT_BOUND_PRODUCT_INTERACTION',
      'historicalCompleteness','FORWARD_ONLY_NO_RETROSPECTIVE_COMPLETENESS'
    ),
    'daily',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(d) order by d.metric_date) from daily d),'[]'::jsonb),
    'funnel',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) order by f.step_order) from funnel f),'[]'::jsonb),
    'cohorts',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) order by c.cohort_week) from cohorts c),'[]'::jsonb),
    'acquisition',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a)) from acquisition a),'[]'::jsonb),
    'definitions',pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('key','activation','label','Aktivierung','definition','Erste erfolgreich versiegelte Decision-vNext-Antwort innerhalb von sieben Tagen nach Registrierung. Nur bei optionaler Analytics-Einwilligung messbar.'),
      pg_catalog.jsonb_build_object('key','timeToValue','label','Time to Value','definition','Zeit zwischen Registrierung und erster erfolgreich versiegelter Decision-vNext-Antwort.'),
      pg_catalog.jsonb_build_object('key','retention','label','Retention','definition','Messbare Produktaktivität im exakten Tagesfenster nach Registrierung. Unreife Kohorten werden nicht als null Prozent ausgegeben.')
    ),
    'limitations',pg_catalog.jsonb_build_array(
      'Optionale Produktanalytik bildet nur Nutzer mit gültiger Einwilligung ab.',
      'Die Messung zählt erlaubte vNext-Meilensteine. Frühere Messlücken werden nicht rückwirkend als vollständig ausgegeben; die aktuelle Brückenkorrektur führt keinen Backfill aus.',
      'Fehlgeschlagene Edge-Anfragen besitzen noch kein kanonisches minimiertes Fehler-Ledger und werden nicht geschätzt.'
    ),
    'privacy',pg_catalog.jsonb_build_object(
      'aggregateOnly',true,'rawDecisionTextIncluded',false,'userIdentityIncluded',false,
      'serviceCredentialsIncluded',false,'adminAuthorityRequired',true
    )
  ) into v_result;
  return v_result;
end;
$$;
