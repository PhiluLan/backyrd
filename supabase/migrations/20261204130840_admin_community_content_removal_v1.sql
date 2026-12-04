-- Human Admin deletion, without changing client RLS or imposing an account sanction.
-- Reuse the immutable, restricted governance ledger; do not create a parallel audit store.
create or replace function public.admin_remove_community_content_v1(
 p_kind text, p_id uuid, p_reason text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 v_actor uuid:=auth.uid(); v_key text; v_audit bigint; v_before jsonb;
 v_post public.social_posts%rowtype; v_review public.reviews%rowtype; v_link uuid;
begin
 if v_actor is null or public.safety_is_admin_v1() is not true then
  raise exception 'admin_required' using errcode='42501';
 end if;
 if p_kind not in ('moment','review') or p_kind is null or p_id is null then
  raise exception 'invalid_content_identity' using errcode='22023';
 end if;
 if length(btrim(coalesce(p_reason,''))) not between 10 and 2000 then
  raise exception 'removal_reason_required' using errcode='22023';
 end if;
 v_key:='admin_content_delete_v1:'||p_kind||':'||p_id::text;
 -- Serialize retries, including a review whose physical row has already gone.
 perform pg_advisory_xact_lock(hashtextextended(v_key,0));
 select id into v_audit from public.governance_audit_events where event_key=v_key;
 if v_audit is not null then
  return jsonb_build_object('ok',true,'kind',p_kind,'id',p_id,'status','removed','audit_id',v_audit,'already_removed',true);
 end if;
 if p_kind='moment' then
  select * into v_post from public.social_posts where id=p_id for update;
  if not found then raise exception 'content_not_found' using errcode='P0002'; end if;
  v_before:=to_jsonb(v_post);
 else
  select * into v_review from public.reviews where id=p_id for update;
  if not found then raise exception 'content_not_found' using errcode='P0002'; end if;
  v_before:=jsonb_build_object('review',to_jsonb(v_review),'photos',
   coalesce((select jsonb_agg(to_jsonb(rp)) from public.review_photos rp where rp.review_id=p_id),'[]'::jsonb));
 end if;
 v_audit:=public.governance_write_audit_v1(v_key,null,
  case p_kind when 'moment' then 'social_post' else 'review' end,p_id::text,
  'admin_content_delete',v_actor,'human',btrim(p_reason),v_before,
  jsonb_build_object('status','removed'),jsonb_build_object('surface','admin_dashboard','account_sanction',false));
 if p_kind='moment' then
  update public.social_posts set status='deleted',updated_at=now() where id=p_id;
 else
  -- Canonical FK cascades and review aggregate / mood invalidation triggers run normally.
  -- The private audit retains the source/attachment references; Storage is not purged.
  -- A mirrored Moment must not remain visible after its source review is deleted.
  for v_link in select id from public.social_posts where review_id=p_id and source_type in ('review','decision_review') order by id loop
   perform public.admin_remove_community_content_v1('moment',v_link,p_reason);
  end loop;
  delete from public.reviews where id=p_id;
 end if;
 -- A private administrative reason is not disclosed to the author. Provide a
 -- human contact path without inventing a policy violation or issuing a strike.
 -- A Review removal sends one notice, not an additional one for its mirror.
 if (p_kind='review' and v_review.user_id is not null) or
    (p_kind='moment' and v_post.status<>'deleted' and v_post.user_id is not null and not exists(
      select 1 from public.governance_audit_events where event_key='admin_content_delete_v1:review:'||v_post.review_id::text
    )) then
  insert into public.safety_user_notices(user_id,notice_type,title,body,metadata)
  values(case p_kind when 'review' then v_review.user_id else v_post.user_id end,
   'information',case p_kind when 'review' then 'Dein Review wurde entfernt' else 'Dein Moment wurde entfernt' end,
   'Der Inhalt wurde nach einer Admin-Prüfung entfernt. Für Rückfragen oder Widerspruch schreibe uns an hello@backyrd.ch. Referenz: '||p_id::text,
   jsonb_build_object('source','admin_content_delete','kind',p_kind,'entity_id',p_id));
 end if;
 return jsonb_build_object('ok',true,'kind',p_kind,'id',p_id,'status','removed','audit_id',v_audit,'already_removed',false);
end;
$$;
revoke all on function public.admin_remove_community_content_v1(text,uuid,text) from public,anon;
grant execute on function public.admin_remove_community_content_v1(text,uuid,text) to authenticated;

-- Existing own-row UPDATE rights must not allow resurrection of an Admin-removed Moment,
-- including through automatic review-to-Moment synchronization or an ID reassignment.
create or replace function public.guard_admin_removed_moment_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.status<>'deleted' and new.source_type in ('review','decision_review') and new.review_id is not null and (tg_op='INSERT' or new.review_id is distinct from old.review_id) then
  -- Serialize new mirrors with source deletion without taking the review advisory lock
  -- from an AFTER UPDATE review trigger (which would invert the source-row lock order).
  perform 1 from public.reviews where id=new.review_id for key share;
  if not found then raise exception 'review_source_not_available' using errcode='42501'; end if;
 end if;
 if exists(select 1 from public.governance_audit_events where
  event_key='admin_content_delete_v1:moment:'||new.id::text)
  and new.status<>'deleted' then
  raise exception 'content_removed_by_admin' using errcode='42501';
 end if;
 if tg_op='UPDATE' and new.id is distinct from old.id and exists(
  select 1 from public.governance_audit_events where event_key='admin_content_delete_v1:moment:'||old.id::text
 ) then raise exception 'content_removed_by_admin' using errcode='42501'; end if;
 return new;
end;
$$;
revoke all on function public.guard_admin_removed_moment_v1() from public,anon,authenticated,service_role;
create trigger guard_admin_removed_moment before insert or update on public.social_posts
for each row execute function public.guard_admin_removed_moment_v1();

-- A caller cannot reuse a removed Review UUID to defeat idempotent deletion.
create or replace function public.guard_admin_removed_review_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from public.governance_audit_events where event_key='admin_content_delete_v1:review:'||new.id::text) then
  raise exception 'content_removed_by_admin' using errcode='42501'; end if;
 return new;
end;
$$;
revoke all on function public.guard_admin_removed_review_v1() from public,anon,authenticated,service_role;
create trigger guard_admin_removed_review before insert or update on public.reviews
for each row execute function public.guard_admin_removed_review_v1();

-- Admin-only bounded content browsing, independent of analytics' Top Moments subset.
create or replace function public.admin_moment_content_list_v1(
 p_query text default '',p_status text default 'active',p_offset integer default 0,p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_result jsonb;
begin
 if auth.uid() is null or public.safety_is_admin_v1() is not true then
  raise exception 'admin_required' using errcode='42501'; end if;
 if p_status not in ('active','published','hidden','deleted','all') or p_status is null
  or p_offset is null or p_offset<0 or p_offset>100000 or p_limit is null or p_limit not between 1 and 50
  or length(coalesce(p_query,''))>120 then
  raise exception 'invalid_content_filter' using errcode='22023'; end if;
 with filtered as materialized (
  select p.id,p.caption,p.status,p.visibility,p.created_at,p.source_type,p.spot_id,
   coalesce(nullif(pr.display_name,''),nullif(pr.first_name,''),'Backyrd Nutzer') creator_name,s.name spot_name
  from public.social_posts p left join public.profiles pr on pr.id=p.user_id left join public.spots s on s.id=p.spot_id
  where p.status in ('published','hidden','deleted')
   and (p_status='all' or (p_status='active' and p.status in ('published','hidden')) or p.status=p_status)
   and (btrim(coalesce(p_query,''))='' or strpos(lower(concat_ws(' ',p.caption,pr.display_name,pr.first_name,s.name)),lower(btrim(p_query)))>0)
 ), page as (
  select f.*,coalesce((select jsonb_agg(jsonb_build_object('url',m.public_url,'type',m.media_type))
   from (select public_url,media_type from public.social_post_media where post_id=f.id order by sort_order,id limit 1) m),'[]'::jsonb) media
  from filtered f order by f.created_at desc,f.id desc offset p_offset limit p_limit
 ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb),
  'total',(select count(*) from filtered)) into v_result;
 return v_result;
end;
$$;
revoke all on function public.admin_moment_content_list_v1(text,text,integer,integer) from public,anon;
grant execute on function public.admin_moment_content_list_v1(text,text,integer,integer) to authenticated;
