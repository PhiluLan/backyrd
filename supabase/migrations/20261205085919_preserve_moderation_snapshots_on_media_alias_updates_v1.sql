-- Preparation only: preserve existing evidence for transport-equivalent writes.
-- Apply this exact forward migration before the still-unapplied media cutover.
-- No source rows, snapshots, cases or provider jobs are backfilled by this DDL.
create or replace function public.safety_media_transport_reference_equal_v1(p_old text,p_new text,p_bucket text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_old jsonb;v_new jsonb;
begin
 if p_old is not distinct from p_new then return true;end if;
 v_old:=public.safety_media_reference_v1(p_old,p_bucket);
 v_new:=public.safety_media_reference_v1(p_new,p_bucket);
 -- Compare bucket, immutable path AND original evidence, not just the label.
 return coalesce(v_old is not null and v_new is not null and v_old=v_new,false);
end;$$;
revoke all on function public.safety_media_transport_reference_equal_v1(text,text,text) from public,anon,authenticated,service_role;

create or replace function public.safety_media_transport_only_update_v1(p_table text,p_old jsonb,p_new jsonb)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_fields text[];v_field text;v_bucket text;v_review uuid;
begin
 if jsonb_typeof(p_old) is distinct from 'object' or jsonb_typeof(p_new) is distinct from 'object' then return false;end if;
 case p_table
 when 'profiles' then v_fields:=array['avatar_url','header_photo_url'];v_bucket:='profile-photos';
 when 'reviews' then v_fields:=array['photo_path'];v_bucket:='review-photos';v_review:=(p_old->>'id')::uuid;
 when 'review_photos' then v_fields:=array['url'];v_bucket:='review-photos';v_review:=(p_old->>'review_id')::uuid;
 when 'spot_photos' then v_fields:=array['url'];v_bucket:='spot-photos';
 when 'social_post_media' then
  if (p_old-array['public_url','updated_at']) is distinct from (p_new-array['public_url','updated_at']) then return false;end if;
  -- The existing collector uses storage_path first, public_url only as fallback.
  if nullif(btrim(p_old->>'storage_path'),'') is not null then return true;end if;
  return public.safety_media_transport_reference_equal_v1(nullif(btrim(p_old->>'public_url'),''),nullif(btrim(p_new->>'public_url'),''),'social-post-media');
 else return false;
 end case;
 if (p_old-(v_fields||array['updated_at'])) is distinct from (p_new-(v_fields||array['updated_at'])) then return false;end if;
 foreach v_field in array v_fields loop
  if v_review is not null and exists(
   select 1 from public.safety_legacy_media_bindings_v1 b
   where b.entity_type='review' and b.entity_id=v_review and b.bucket_id='spot-photos'
    and public.safety_media_reference_v1(p_old->>v_field,'spot-photos')->>0='spot-photos'
    and b.object_path=public.safety_media_reference_v1(p_old->>v_field,'spot-photos')->>1
  ) then v_bucket:='spot-photos';end if;
  if public.safety_media_transport_reference_equal_v1(p_old->>v_field,p_new->>v_field,v_bucket) is not true then return false;end if;
 end loop;
 return true;
end;$$;
revoke all on function public.safety_media_transport_only_update_v1(text,jsonb,jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION "public"."safety_sync_source_to_registry_v2"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
declare
  v_images text[] := '{}'::text[];
  v_text text;
  v_actor uuid;
  v_spot uuid;
  v_content_type text;
  v_entity_type text;
  v_entity_id uuid;
  v_lifecycle text := 'live';
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  if tg_op = 'DELETE' then
    v_entity_id := case
      when tg_table_name = 'spot_photos'
        then public.safety_stable_entity_uuid_v1(
          'spot_photo',
          old.id::text
        )
      else old.id::uuid
    end;

    update public.safety_content_items
    set lifecycle_status = 'removed'
    where entity_type = case tg_table_name
      when 'social_posts' then 'social_post'
      when 'social_comments' then 'social_comment'
      when 'reviews' then 'review'
      when 'review_comments' then 'review_comment'
      when 'profiles' then 'profile'
      when 'spot_photos' then 'spot_photo'
      else tg_table_name
    end
      and entity_id = v_entity_id;

    return old;
  end if;

  if tg_table_name = 'social_posts' then
    v_content_type := 'moment';
    v_entity_type := 'social_post';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_spot := new.spot_id;
    v_text := concat_ws(E'\n',nullif(btrim(new.caption),''),nullif(array_to_string(new.mood_tags,' · '),''));

    select coalesce(
      array_agg(m.storage_path order by m.sort_order)
        filter (
          where nullif(trim(m.storage_path), '') is not null
        ),
      '{}'::text[]
    )
    into v_images
    from public.social_post_media m
    where m.post_id = new.id;

    v_lifecycle := case new.status
      when 'hidden' then 'hidden'
      when 'deleted' then 'removed'
      when 'draft' then 'limited'
      else 'live'
    end;

  elsif tg_table_name = 'social_comments' then
    v_content_type := 'comment';
    v_entity_type := 'social_comment';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_text := new.body;
    v_lifecycle := case new.status
      when 'hidden' then 'hidden'
      when 'deleted' then 'removed'
      else 'live'
    end;

  elsif tg_table_name = 'reviews' then
    v_content_type := 'review';
    v_entity_type := 'review';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_spot := new.spot_id;
    v_text := concat_ws(E'\n',nullif(btrim(new.text),''),nullif(btrim(new.mood_a),''),nullif(btrim(new.mood_b),''));

    select coalesce(array_agg(url order by created_at,id),array_remove(array[nullif(btrim(new.photo_path),'')],null))
    into v_images from public.review_photos where review_id=new.id and nullif(btrim(url),'') is not null;

    if exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'reviews'
        and column_name = 'moderation_status'
    ) then
      v_lifecycle := case
        when to_jsonb(new)->>'moderation_status' = 'hidden'
          then 'hidden'
        when to_jsonb(new)->>'moderation_status' = 'flagged'
          then 'limited'
        else 'live'
      end;
    end if;

  elsif tg_table_name = 'review_comments' then
    v_content_type := 'comment';
    v_entity_type := 'review_comment';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_text := new.text;

    select r.spot_id
    into v_spot
    from public.reviews r
    where r.id = new.review_id;

  elsif tg_table_name = 'profiles' then
    v_content_type := 'profile';
    v_entity_type := 'profile';
    v_entity_id := new.id;
    v_actor := new.id;

    v_text := concat_ws(
      E'\n',
      nullif(trim(coalesce(new.display_name, '')), ''),
      nullif(trim(coalesce(new.first_name, '')), ''),
      nullif(trim(coalesce(new.username, '')), ''),
      nullif(trim(coalesce(new.bio, '')), ''),
      nullif(trim(coalesce(new.interests, '')), ''),
      nullif(trim(coalesce(new.personality, '')), '')
    );

    v_images := array_remove(
      array[
        nullif(trim(coalesce(new.avatar_url, '')), ''),
        nullif(trim(coalesce(new.header_photo_url, '')), '')
      ],
      null
    );

  elsif tg_table_name = 'spot_photos' then
    v_content_type := 'spot';
    v_entity_type := 'spot_photo';
    v_entity_id := public.safety_stable_entity_uuid_v1(
      'spot_photo',
      new.id::text
    );
    v_actor := new.uploaded_by;
    v_spot := new.spot_id;

    if nullif(trim(coalesce(new.url, '')), '') is not null then
      v_images := array[new.url];
    end if;

  else
    return new;
  end if;

  perform public.safety_upsert_registry_item_v2(
    v_content_type,
    v_entity_type,
    v_entity_id,
    v_actor,
    v_spot,
    v_text,
    v_images,
    'de-CH',
    jsonb_build_object(
      'registry_version', 'v2',
      'source_table', tg_table_name,
      'source_operation', tg_op,
      'synced_at', now()
    ),
    v_lifecycle
  );

  return new;
end;
$$;

create or replace function public.safety_refresh_review_registry_media_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_id uuid;v_review public.reviews%rowtype;v_images text[];v_lifecycle text;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
 for v_id in select distinct id from unnest(case tg_op when 'INSERT' then array[new.review_id] when 'DELETE' then array[old.review_id] else array[old.review_id,new.review_id] end) id loop
  select * into v_review from public.reviews where id=v_id;
  if not found then continue;end if;
  select coalesce(array_agg(url order by created_at,id),array_remove(array[nullif(btrim(v_review.photo_path),'')],null)) into v_images
   from public.review_photos where review_id=v_id and nullif(btrim(url),'') is not null;
  select lifecycle_status into v_lifecycle from public.safety_content_items where entity_type='review' and entity_id=v_id;
  perform public.safety_upsert_registry_item_v2('review','review',v_id,v_review.user_id,v_review.spot_id,
   concat_ws(E'\n',nullif(btrim(v_review.text),''),nullif(btrim(v_review.mood_a),''),nullif(btrim(v_review.mood_b),'')),v_images,'de-CH',
   jsonb_build_object('source_table','review_photos','source_operation',tg_op),coalesce(v_lifecycle,'live'));
 end loop;
 return case when tg_op='DELETE' then old else new end;
end;$$;

create or replace function public.safety_refresh_social_post_registry_media_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_id uuid;v_post public.social_posts%rowtype;v_images text[];v_lifecycle text;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
 for v_id in select distinct id from unnest(case tg_op when 'INSERT' then array[new.post_id] when 'DELETE' then array[old.post_id] else array[old.post_id,new.post_id] end) id loop
  select * into v_post from public.social_posts where id=v_id;
  if not found then continue;end if;
  select coalesce(array_agg(coalesce(nullif(btrim(storage_path),''),nullif(btrim(public_url),'')) order by sort_order,id) filter(where coalesce(nullif(btrim(storage_path),''),nullif(btrim(public_url),'')) is not null),'{}'::text[]) into v_images from public.social_post_media where post_id=v_id;
  select lifecycle_status into v_lifecycle from public.safety_content_items where entity_type='social_post' and entity_id=v_id;
  perform public.safety_upsert_registry_item_v2('moment','social_post',v_id,v_post.user_id,v_post.spot_id,
   concat_ws(E'\n',nullif(btrim(v_post.caption),''),nullif(array_to_string(v_post.mood_tags,' · '),'')),v_images,'de-CH',
   jsonb_build_object('source_table','social_post_media','source_operation',tg_op),
   coalesce(v_lifecycle,case v_post.status when 'hidden' then 'hidden' when 'deleted' then 'removed' else 'live' end));
 end loop;
 return case when tg_op='DELETE' then old else new end;
end;$$;

create or replace function public.safety_sync_spot_photo_to_registry_v2()
returns trigger
language plpgsql
security definer
set search_path=public,pg_catalog
as $$
declare
  v_entity_id uuid;
  v_images text[]:='{}'::text[];
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  v_entity_id:=public.safety_stable_entity_uuid_v1(
    'spot_photo',case when tg_op='DELETE' then old.id::text else new.id::text end
  );
  if tg_op='DELETE' then
    update public.safety_content_items
    set lifecycle_status='removed'
    where entity_type='spot_photo' and entity_id=v_entity_id;
    return old;
  end if;
  if nullif(trim(coalesce(new.url,'')),'') is not null then v_images:=array[new.url]; end if;
  perform public.safety_upsert_registry_item_v2(
    'spot','spot_photo',v_entity_id,new.uploaded_by,new.spot_id,null,v_images,'de-CH',
    jsonb_build_object(
      'registry_version','v2','source_table','spot_photos',
      'source_operation',tg_op,'synced_at',now()
    ),
    'live'
  );
  return new;
end $$;

-- A transport-only Review edit must not rewrite its mirror caption or enqueue
-- fresh embeddings. INSERT and actual content changes retain their old paths.
CREATE OR REPLACE FUNCTION "public"."backyrd_review_to_social_moment_trigger_v1"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_review_json jsonb := to_jsonb(new);
  v_review_id uuid;
  v_visibility text;
  v_share_to_social boolean;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  v_review_id := nullif(v_review_json ->> 'id', '')::uuid;

  if v_review_id is null then
    return new;
  end if;

  v_visibility := lower(trim(coalesce(v_review_json ->> 'visibility', 'public')));
  v_share_to_social := coalesce((v_review_json ->> 'share_to_social')::boolean, true);

  if v_share_to_social is false or v_visibility = 'private' then
    return new;
  end if;

  perform public.create_social_moment_from_review_v1(
    p_review_id := v_review_id,
    p_visibility := coalesce(nullif(v_visibility, ''), 'public')
  );

  return new;
exception
  when others then
    raise warning 'review_to_social_moment failed: %', sqlerrm;
    return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."backyrd_review_photo_to_social_moment_trigger_v1"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_photo_json jsonb := to_jsonb(new);
  v_review_id uuid;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  -- If a photo is added after the review row, refresh the social moment media.
  v_review_id := nullif(v_photo_json ->> 'review_id', '')::uuid;

  if v_review_id is null then
    return new;
  end if;

  perform public.create_social_moment_from_review_v1(
    p_review_id := v_review_id,
    p_visibility := 'public'
  );

  return new;
exception
  when others then
    -- Photo->social refresh must never break photo uploads.
    raise warning 'review_photo_to_social_moment failed: %', sqlerrm;
    return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."backyrd_touch_spot_embedding_v13"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_spot_id uuid;
  v_reason text;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  -- Detect affected spot_id depending on table/operation
  if tg_table_name = 'spots' then
    if tg_op = 'DELETE' then
      v_spot_id := old.id;
    else
      v_spot_id := new.id;
    end if;
  else
    if tg_op = 'DELETE' then
      v_spot_id := old.spot_id;
    else
      v_spot_id := new.spot_id;
    end if;
  end if;

  if v_spot_id is null then
    if tg_op = 'DELETE' then
      return old;
    end if;

    return new;
  end if;

  v_reason := 'auto_' || lower(tg_table_name) || '_' || lower(tg_op);

  -- Do not try to refresh deleted spots.
  if exists (
    select 1
    from public.spots s
    where s.id = v_spot_id
  ) then
    perform public.backyrd_refresh_spot_ml_document_v13(v_spot_id);
    perform public.backyrd_enqueue_spot_embedding_v13(v_spot_id, v_reason);
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."backyrd_refresh_and_enqueue_spot_embedding_v13_trigger"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_spot_id uuid;
  v_reason text;
begin
  if tg_op='UPDATE' and public.safety_media_transport_only_update_v1(tg_table_name,to_jsonb(old),to_jsonb(new)) then return new;end if;
  v_spot_id := coalesce(new.spot_id, old.spot_id);

  if v_spot_id is null then
    v_spot_id := coalesce(new.id, old.id);
  end if;

  if v_spot_id is null then
    return coalesce(new, old);
  end if;

  v_reason := tg_table_name || '_' || lower(tg_op);

  perform public.backyrd_enqueue_spot_embedding_v13(v_spot_id, v_reason);

  return coalesce(new, old);
end;
$$;

-- Existing trigger bindings and grants are retained. No trigger is disabled.
notify pgrst,'reload schema';
