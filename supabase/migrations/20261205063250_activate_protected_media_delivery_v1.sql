-- Stage C: apply only after the compatible clients and gateway are published.
-- Source URLs remain reversible aliases; original objects and owners are retained.
-- PostgreSQL regex repetition bounds stop at 255: validate capability length
-- separately so valid private gateway aliases can be unwrapped and stripped.
create or replace function public.safety_media_reference_for_origin_v1(p_value text,p_default_bucket text,p_origin text,p_allow_alias boolean default true)
returns jsonb language plpgsql immutable security definer set search_path=pg_catalog,public as $$
declare v_value text:=btrim(p_value);v_origin text:=p_origin;v_bucket text:=p_default_bucket;v_path text;v_match text[];v_encoded text;v_payload jsonb;v_original jsonb;
begin
 if v_value is null or length(v_value)=0 or length(v_value)>16000 or v_origin is null then return null;end if;
 if p_allow_alias and left(lower(v_value),length(v_origin||'/functions/v1/content-media?ref='))=lower(v_origin||'/functions/v1/content-media?ref=') then
  v_encoded:=substr(v_value,length(v_origin||'/functions/v1/content-media?ref=')+1);
  if position('&' in v_encoded)>0 then
   if length(substr(v_encoded,position('&' in v_encoded)))>8197 or substr(v_encoded,position('&' in v_encoded))!~'^&cap=[A-Za-z0-9_-]+$' then return null;end if;
   v_encoded:=split_part(v_encoded,'&',1);
  end if;
  if length(v_encoded)>12000 or v_encoded!~'^[A-Za-z0-9_-]+$' then return null;end if;
  v_payload:=convert_from(decode(translate(v_encoded,'-_','+/')||repeat('=',(4-length(v_encoded)%4)%4),'base64'),'UTF8')::jsonb;
  if jsonb_typeof(v_payload)<>'array' or jsonb_array_length(v_payload)<>3 then return null;end if;
  v_original:=public.safety_media_reference_for_origin_v1(v_payload->>2,v_payload->>0,v_origin,false);
  if v_original is null or v_original->>0 is distinct from v_payload->>0 or v_original->>1 is distinct from v_payload->>1 then return null;end if;
  return v_original;
 end if;
 if v_value~*'^https?://' then
  if left(lower(v_value),length(v_origin))<>lower(v_origin) or substr(v_value,length(v_origin)+1,1)<>'/' then return null;end if;
  v_match:=regexp_match(substr(v_value,length(v_origin)+1),'^/storage/v1/object/(public|sign|authenticated)/([^/]+)/([^?#]+)(\?[^#]*)?$');
  if v_match is null then return null;end if;
  v_bucket:=v_match[2];v_path:=public.safety_decode_media_path_v1(v_match[3]);
 else v_path:=v_value;end if;
 if v_bucket not in ('profile-photos','review-photos','spot-photos','social-post-media') or v_bucket is null or v_path is null or length(v_path)=0 or length(v_path)>2048
  or v_path~'[\\:?#[:cntrl:]]' or exists(select 1 from unnest(string_to_array(v_path,'/')) part where part in ('','.','..')) then return null;end if;
 return jsonb_build_array(v_bucket,v_path,v_value);
exception when others then return null;
end;$$;
revoke all on function public.safety_media_reference_for_origin_v1(text,text,text,boolean) from public,anon,authenticated;

-- Source writes never persist viewer capabilities. Unqualified object keys keep
-- their domain bucket; an alias cannot move the same hash to another bucket.
create or replace function public.safety_protected_media_url_v1(p_value text,p_bucket text)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_original text:=public.safety_original_media_reference_v1(p_value);v_ref jsonb;v_encoded text;
begin
 v_ref:=public.safety_media_reference_v1(v_original,p_bucket);
 if v_ref is null then
  if left(lower(p_value),length(public.safety_media_project_origin_v1()||'/functions/v1/content-media?'))=lower(public.safety_media_project_origin_v1()||'/functions/v1/content-media?') then raise exception 'protected_media_reference_invalid' using errcode='22023';end if;
  return p_value;
 end if;
 v_encoded:=rtrim(translate(replace(encode(convert_to(v_ref::text,'UTF8'),'base64'),E'\n',''),'+/','-_'),'=');
 return public.safety_media_project_origin_v1()||'/functions/v1/content-media?ref='||v_encoded;
end;$$;
revoke all on function public.safety_protected_media_url_v1(text,text) from public,anon,authenticated;

-- Compatibility is limited to pre-existing, source-bound legacy Review media.
-- Never infer Storage ownership or accept caller-supplied historical bindings.
-- This one association was observed read-only before rollout. Freeze its source,
-- object, path digest and historical timestamps; later user-created rows cannot
-- acquire a privileged compatibility binding merely by referencing an old key.
insert into public.safety_legacy_media_bindings_v1(entity_type,entity_id,bucket_id,object_path)
select 'review',r.id,'spot-photos',ref->>1
from public.reviews r join public.safety_content_items i on i.entity_type='review' and i.entity_id=r.id
cross join lateral (select public.safety_media_reference_v1(r.photo_path,'spot-photos',false) ref) parsed
join storage.objects o on o.bucket_id='spot-photos' and o.name=ref->>1
where r.id='211f963e-d437-4e91-a24e-65a9b7e61ff7'
 and o.id='66c5657a-e1f1-48e8-9be0-7eee9f9a326e'
 and encode(extensions.digest(o.name,'sha256'),'hex')='d25a83527fdd2ad3d497391981bd765bdc5d5a1d4dc4be2d01f22739e2783153'
 and r.created_at='2025-09-29T08:21:55.142956Z'::timestamptz and o.created_at='2025-09-29T08:21:54.943055Z'::timestamptz
 and r.photo_path!~*'^https?://' and ref->>0='spot-photos' and r.photo_path=any(i.image_urls)
 and not exists(select 1 from storage.objects current_bucket where current_bucket.bucket_id='review-photos' and current_bucket.name=ref->>1)
on conflict do nothing;

create or replace function public.safety_legacy_review_media_bucket_v1(p_review_id uuid,p_value text)
returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select case when exists(select 1 from public.safety_legacy_media_bindings_v1 b
  where b.entity_type='review' and b.entity_id=p_review_id and b.bucket_id='spot-photos'
   and b.object_path=public.safety_media_reference_v1(p_value,'spot-photos')->>1
   and public.safety_media_reference_v1(p_value,'spot-photos')->>0='spot-photos')
 or exists(select 1 from public.governance_audit_events a cross join lateral (
   select a.old_value#>>'{review,photo_path}' as value
   union all select photo->>'url' from jsonb_array_elements(case when jsonb_typeof(a.old_value->'photos')='array' then a.old_value->'photos' else '[]'::jsonb end) photo
  ) refs cross join lateral (select public.safety_media_reference_v1(refs.value,'review-photos') ref) parsed
  where a.event_key='admin_content_delete_v1:review:'||p_review_id::text and a.object_type='review' and a.object_id=p_review_id::text
   and a.action='admin_content_delete' and a.source='human'
   and ref->>0='spot-photos' and ref->>2=p_value)
 then 'spot-photos' else 'review-photos' end;
$$;
revoke all on function public.safety_legacy_review_media_bucket_v1(uuid,text) from public,anon,authenticated,service_role;

create or replace function public.safety_active_media_viewer_v1()
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_uid uuid:=auth.uid();v_session text:=auth.jwt()->>'session_id';
begin
 if v_uid is null or v_session is null or v_session!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false;end if;
 return exists(select 1 from auth.users u where u.id=v_uid and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
  and exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>now()));
end;$$;
revoke all on function public.safety_active_media_viewer_v1() from public,anon,authenticated,service_role;
-- No arguments: this reveals only the current caller's own session status.
grant execute on function public.safety_active_media_viewer_v1() to authenticated;

-- This returns compatibility metadata only for the current, hash-bound source.
-- It cannot be used to manufacture an image reference or reassign ownership.
create or replace function public.safety_legacy_media_evidence_v1(p_content_item_id uuid,p_expected_hash text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_item public.safety_content_items%rowtype;v_value text;v_ref jsonb;v_bindings jsonb:='[]'::jsonb;
begin
 if coalesce(auth.role(),'')<>'service_role' and (public.safety_is_admin_v1() and public.safety_active_media_viewer_v1()) is not true then raise exception 'private_media_evidence_forbidden' using errcode='42501';end if;
 select * into v_item from public.safety_content_items where id=p_content_item_id;
 if not found or p_expected_hash is null or p_expected_hash!~'^[a-f0-9]{64}$' or v_item.content_hash is distinct from p_expected_hash then raise exception 'media_evidence_snapshot_changed' using errcode='40001';end if;
 if v_item.entity_type='review' then
  for v_value in select unnest(v_item.image_urls) loop
   v_ref:=public.safety_media_reference_v1(v_value,public.safety_legacy_review_media_bucket_v1(v_item.entity_id,v_value));
   if v_ref->>0='spot-photos'
    and public.safety_legacy_review_media_bucket_v1(v_item.entity_id,v_value)='spot-photos'
    and (exists(select 1 from public.reviews r where r.id=v_item.entity_id and (public.safety_original_media_reference_v1(r.photo_path)=v_value or exists(select 1 from public.review_photos rp where rp.review_id=r.id and public.safety_original_media_reference_v1(rp.url)=v_value))) or (v_item.lifecycle_status='removed' and not exists(select 1 from public.reviews r where r.id=v_item.entity_id)))
    and exists(select 1 from storage.objects o where o.bucket_id=v_ref->>0 and o.name=v_ref->>1)
   then v_bindings:=v_bindings||jsonb_build_array(jsonb_build_object('original',v_value,'bucket',v_ref->>0,'path',v_ref->>1));end if;
  end loop;
 end if;
 return jsonb_build_object('entityType',v_item.entity_type,'entityId',v_item.entity_id,'contentHash',v_item.content_hash,'bindings',v_bindings);
end;$$;
revoke all on function public.safety_legacy_media_evidence_v1(uuid,text) from public,anon;
grant execute on function public.safety_legacy_media_evidence_v1(uuid,text) to authenticated,service_role;

create or replace function public.safety_media_is_readable_v1(p_bucket text,p_path text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_uid uuid:=auth.uid();v_owner uuid;v_origin text:=public.safety_media_project_origin_v1();
begin
 if p_bucket not in ('profile-photos','review-photos','spot-photos','social-post-media') or p_bucket is null
  or p_path is null or length(p_path)=0 or length(p_path)>2048 or p_path~'[\\:?#[:cntrl:]]'
  or exists(select 1 from unnest(string_to_array(p_path,'/')) part where part in ('','.','..')) then return false;end if;
 select owner into v_owner from storage.objects where bucket_id=p_bucket and name=p_path;
 if not found then return false;end if;
 if v_uid is not null and not public.safety_active_media_viewer_v1() then return false;end if;
 if public.safety_is_admin_v1() then return true;end if;
 if v_uid is not null and v_owner=v_uid then return true;end if;
 -- Historical author evidence is source-bound even when old Storage metadata
 -- has no owner. It grants no public access and never reassigns the object.
 if v_uid is not null and p_bucket='spot-photos' and exists(
  select 1 from public.reviews r join public.safety_legacy_media_bindings_v1 b on b.entity_type='review' and b.entity_id=r.id
  where r.user_id=v_uid and b.bucket_id=p_bucket and b.object_path=p_path
   and exists(select 1 from (select r.photo_path value union all select rp.url from public.review_photos rp where rp.review_id=r.id) refs
    where public.safety_media_reference_v1(refs.value,public.safety_legacy_review_media_bucket_v1(r.id,refs.value))->>0=p_bucket
     and public.safety_media_reference_v1(refs.value,public.safety_legacy_review_media_bucket_v1(r.id,refs.value))->>1=p_path)
 ) then return true;end if;
 if v_uid is not null and p_bucket='spot-photos' and exists(
  select 1 from public.safety_content_items i cross join lateral unnest(i.image_urls) u
  where i.entity_type='review' and i.actor_user_id=v_uid and i.lifecycle_status='removed'
   and public.safety_legacy_review_media_bucket_v1(i.entity_id,u)='spot-photos'
   and public.safety_media_reference_v1(u,'spot-photos')->>0=p_bucket and public.safety_media_reference_v1(u,'spot-photos')->>1=p_path
 ) then return true;end if;

 -- Verified Spot managers retain private editing/evidence access, including
 -- Admin-uploaded covers. Source/object provenance is checked as for public reads.
 if p_bucket='spot-photos' and v_uid is not null then
  if exists(select 1 from public.spots s where (s.owner_id=v_uid or s.created_by=v_uid or exists(select 1 from public.spot_claims managed where managed.spot_id=s.id and managed.user_id=v_uid and managed.status='approved'))
   and public.safety_media_reference_for_origin_v1(s.header_photo_path,'spot-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(s.header_photo_path,'spot-photos',v_origin)->>1=p_path
   and (v_owner=s.owner_id or v_owner=s.created_by or public.safety_is_admin_v1(v_owner)
    or exists(select 1 from public.spot_claims c where c.spot_id=s.id and c.user_id=v_owner and c.status='approved')
    or exists(select 1 from public.safety_legacy_media_bindings_v1 l where l.entity_type='spot' and l.entity_id=s.id and l.bucket_id=p_bucket and l.object_path=p_path))) then return true;end if;
  if exists(select 1 from public.spot_photos sp join public.spots s on s.id=sp.spot_id
   where (s.owner_id=v_uid or s.created_by=v_uid or exists(select 1 from public.spot_claims managed where managed.spot_id=s.id and managed.user_id=v_uid and managed.status='approved'))
    and public.safety_media_reference_for_origin_v1(sp.url,'spot-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(sp.url,'spot-photos',v_origin)->>1=p_path
    and (v_owner=sp.uploaded_by or public.safety_is_admin_v1(v_owner) or exists(select 1 from public.safety_legacy_media_bindings_v1 l where l.entity_type='spot_photo' and l.entity_id=public.safety_stable_entity_uuid_v1('spot_photo',sp.id::text) and l.bucket_id=p_bucket and l.object_path=p_path))) then return true;end if;
 end if;
 -- A held asset cannot be republished merely by referencing the same key elsewhere.
 if exists(select 1 from public.safety_content_items i join public.safety_cases c on c.content_item_id=i.id
  cross join lateral unnest(i.image_urls) u
  where i.lifecycle_status in ('hidden','removed') and c.final_action in ('temporary_hide','remove')
   and (public.safety_media_reference_for_origin_v1(u,case i.entity_type when 'profile' then 'profile-photos' when 'review' then public.safety_legacy_review_media_bucket_v1(i.entity_id,u) when 'social_post' then 'social-post-media' else 'spot-photos' end,v_origin)->>0=p_bucket
   and public.safety_media_reference_for_origin_v1(u,case i.entity_type when 'profile' then 'profile-photos' when 'review' then public.safety_legacy_review_media_bucket_v1(i.entity_id,u) when 'social_post' then 'social-post-media' else 'spot-photos' end,v_origin)->>1=p_path or (i.entity_type='review' and exists(select 1 from public.safety_legacy_media_bindings_v1 b where b.entity_type='review' and b.entity_id=i.entity_id and b.bucket_id=p_bucket and b.object_path=p_path and public.safety_media_reference_for_origin_v1(u,b.bucket_id,v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(u,b.bucket_id,v_origin)->>1=p_path)))
 ) then return false;end if;
 if p_bucket='profile-photos' then
  return exists(select 1 from public.profiles p
   where exists(select 1 from auth.users a where a.id=p.id and a.deleted_at is null)
    and p.id=any(public.safety_visible_entity_ids_v1('profile',array[p.id]))
    and (left(p_path,length('avatar_'||p.id::text||'_'))='avatar_'||p.id::text||'_' or split_part(p_path,'/',1)=p.id::text)
    and exists(select 1 from unnest(array[p.avatar_url,p.header_photo_url]) u
     where public.safety_media_reference_for_origin_v1(u,'profile-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(u,'profile-photos',v_origin)->>1=p_path));
 elsif p_bucket in ('review-photos','spot-photos') and exists(
  select 1 from public.reviews r join public.spots s on s.id=r.spot_id
  where s.status='approved' and public.safety_public_entity_visible_v2('spot',s.id)
   and exists(select 1 from auth.users a where a.id=r.user_id and a.deleted_at is null) and r.id=any(public.safety_visible_entity_ids_v1('review',array[r.id]))
   and (p_bucket='review-photos' and split_part(p_path,'/',1)=r.id::text or exists(select 1 from public.safety_legacy_media_bindings_v1 l where l.entity_type='review' and l.entity_id=r.id and l.bucket_id=p_bucket and l.object_path=p_path))
   and exists(select 1 from (select r.photo_path as value union all select rp.url from public.review_photos rp where rp.review_id=r.id) refs
    where public.safety_media_reference_for_origin_v1(refs.value,public.safety_legacy_review_media_bucket_v1(r.id,refs.value),v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(refs.value,public.safety_legacy_review_media_bucket_v1(r.id,refs.value),v_origin)->>1=p_path)
 ) then return true;
 end if;
 if p_bucket='spot-photos' then
  if exists(select 1 from public.spots s where s.status='approved'
   and s.id=any(public.safety_visible_entity_ids_v1('spot',array[s.id]))
   and public.safety_media_reference_for_origin_v1(s.header_photo_path,'spot-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(s.header_photo_path,'spot-photos',v_origin)->>1=p_path
   and (v_owner=s.owner_id or v_owner=s.created_by or public.safety_is_admin_v1(v_owner)
    or exists(select 1 from public.spot_claims c where c.spot_id=s.id and c.user_id=v_owner and c.status='approved')
    or exists(select 1 from public.safety_legacy_media_bindings_v1 l where l.entity_type='spot' and l.entity_id=s.id and l.bucket_id=p_bucket and l.object_path=p_path))) then return true;end if;
  return exists(select 1 from public.spot_photos sp join public.spots s on s.id=sp.spot_id
   where s.status='approved' and s.id=any(public.safety_visible_entity_ids_v1('spot',array[s.id]))
    and public.safety_stable_entity_uuid_v1('spot_photo',sp.id::text)=any(public.safety_visible_entity_ids_v1('spot_photo',array[public.safety_stable_entity_uuid_v1('spot_photo',sp.id::text)]))
    and public.safety_media_reference_for_origin_v1(sp.url,'spot-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(sp.url,'spot-photos',v_origin)->>1=p_path
    and (v_owner=sp.uploaded_by or public.safety_is_admin_v1(v_owner) or exists(select 1 from public.safety_legacy_media_bindings_v1 l where l.entity_type='spot_photo' and l.entity_id=public.safety_stable_entity_uuid_v1('spot_photo',sp.id::text) and l.bucket_id=p_bucket and l.object_path=p_path)));
 elsif p_bucket='social-post-media' and v_uid is not null then
  return exists(select 1 from public.social_post_media m join public.social_posts p on p.id=m.post_id
   where exists(select 1 from auth.users a where a.id=p.user_id and a.deleted_at is null)
    and public.social_post_is_visible_v1(p.id) and split_part(p_path,'/',1)=p.user_id::text
    and public.safety_media_reference_for_origin_v1(m.storage_path,'social-post-media',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(m.storage_path,'social-post-media',v_origin)->>1=p_path);
 end if;
 return false;
end;$$;
revoke all on function public.safety_media_is_readable_v1(text,text) from public;
grant execute on function public.safety_media_is_readable_v1(text,text) to anon,authenticated,service_role;


-- The restrictive Gallery policy must not invoke a private UUID helper as the
-- client role. Expose only the existing source-visibility Boolean, not its data.
create or replace function public.safety_spot_photo_is_readable_v1(p_photo_id bigint)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select public.safety_content_is_readable_v1('spot_photo',public.safety_stable_entity_uuid_v1('spot_photo',p_photo_id::text))
$$;
revoke all on function public.safety_spot_photo_is_readable_v1(bigint) from public;
grant execute on function public.safety_spot_photo_is_readable_v1(bigint) to anon,authenticated,service_role;
alter policy spot_photos_safety_visibility_v1 on public.spot_photos using(public.safety_spot_photo_is_readable_v1(id));

-- Serialize shared Spot references with the existing two-phase deletion job.
-- Parent row before asset lock is also the order used by the deletion RPC.
create or replace function public.safety_assert_spot_media_not_deleting_v1(p_spot_id uuid,p_value text,p_previous text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_ref jsonb:=public.safety_media_reference_v1(p_value,'spot-photos');v_previous jsonb:=public.safety_media_reference_v1(p_previous,'spot-photos');
begin
 if v_ref is null or v_ref->>0<>'spot-photos' then return;end if;
 if v_previous->>0=v_ref->>0 and v_previous->>1=v_ref->>1 then return;end if;
 perform 1 from public.spots where id=p_spot_id for key share;
 perform pg_advisory_xact_lock(hashtextextended('backyrd:spot-media:'||(v_ref->>1),0));
 if exists(select 1 from public.backyrd_admin_spot_photo_deletions_v1 where state='PENDING' and storage_path=v_ref->>1) then raise exception 'photo_storage_object_deletion_pending' using errcode='23514';end if;
 if exists(select 1 from public.backyrd_admin_spot_photo_deletions_v1 where state='COMPLETED' and storage_path=v_ref->>1) and not exists(select 1 from storage.objects where bucket_id='spot-photos' and name=v_ref->>1) then raise exception 'photo_storage_object_unavailable' using errcode='23514';end if;
end;$$;
revoke all on function public.safety_assert_spot_media_not_deleting_v1(uuid,text,text) from public,anon,authenticated,service_role;

create or replace function public.safety_assert_spot_photo_delete_reference_v1(p_photo_id bigint,p_spot_id uuid,p_storage_path text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_photo public.spot_photos%rowtype;v_ref jsonb;
begin
 perform 1 from public.spots where id=p_spot_id for update;
 select * into v_photo from public.spot_photos where id=p_photo_id and spot_id=p_spot_id for update;
 if not found then raise exception 'photo_not_found' using errcode='22023';end if;
 v_ref:=public.safety_media_reference_v1(v_photo.url,'spot-photos');
 if v_ref is null or v_ref->>0<>'spot-photos' or v_ref->>1 is distinct from p_storage_path then raise exception 'photo_delete_identity_changed' using errcode='23514';end if;
 perform pg_advisory_xact_lock(hashtextextended('backyrd:spot-media:'||p_storage_path,0));
 if exists(select 1 from public.spot_photos p where p.id<>p_photo_id
   and public.safety_media_reference_v1(p.url,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(p.url,'spot-photos')->>1=p_storage_path)
  or exists(select 1 from public.spots s where s.id<>p_spot_id
   and public.safety_media_reference_v1(s.header_photo_path,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(s.header_photo_path,'spot-photos')->>1=p_storage_path)
 then raise exception 'photo_storage_object_has_multiple_references' using errcode='23514';end if;
end;$$;
revoke all on function public.safety_assert_spot_photo_delete_reference_v1(bigint,uuid,text) from public,anon,authenticated,service_role;

create or replace function public.safety_protect_source_media_transport_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 case tg_table_name
 when 'profiles' then
  new.avatar_url:=public.safety_protected_media_url_v1(new.avatar_url,'profile-photos');
  new.header_photo_url:=public.safety_protected_media_url_v1(new.header_photo_url,'profile-photos');
 when 'reviews' then new.photo_path:=public.safety_protected_media_url_v1(new.photo_path,public.safety_legacy_review_media_bucket_v1(new.id,public.safety_original_media_reference_v1(new.photo_path)));
 when 'review_photos' then new.url:=public.safety_protected_media_url_v1(new.url,public.safety_legacy_review_media_bucket_v1(new.review_id,public.safety_original_media_reference_v1(new.url)));
 when 'spot_photos' then
  new.url:=public.safety_protected_media_url_v1(new.url,'spot-photos');
  perform public.safety_assert_spot_media_not_deleting_v1(new.spot_id,new.url,case when tg_op='UPDATE' then old.url else null end);
 when 'spots' then
  new.header_photo_path:=public.safety_protected_media_url_v1(new.header_photo_path,'spot-photos');
  perform public.safety_assert_spot_media_not_deleting_v1(new.id,new.header_photo_path,case when tg_op='UPDATE' then old.header_photo_path else null end);
 when 'social_post_media' then new.public_url:=public.safety_protected_media_url_v1(coalesce(nullif(new.storage_path,''),new.public_url),'social-post-media');
 else raise exception 'unsupported_media_transport_source';
 end case;
 return new;
end;$$;
revoke all on function public.safety_protect_source_media_transport_v1() from public,anon,authenticated,service_role;
create trigger trg_aa_protected_media_transport_v1 before insert or update of avatar_url,header_photo_url on public.profiles for each row execute function public.safety_protect_source_media_transport_v1();
create trigger trg_aa_protected_media_transport_v1 before insert or update of photo_path on public.reviews for each row execute function public.safety_protect_source_media_transport_v1();
create trigger trg_aa_protected_media_transport_v1 before insert or update of url on public.review_photos for each row execute function public.safety_protect_source_media_transport_v1();
create trigger trg_aa_protected_media_transport_v1 before insert or update of url on public.spot_photos for each row execute function public.safety_protect_source_media_transport_v1();
create trigger trg_aa_protected_media_transport_v1 before insert or update of header_photo_path on public.spots for each row execute function public.safety_protect_source_media_transport_v1();
create trigger trg_aa_protected_media_transport_v1 before insert or update of public_url,storage_path on public.social_post_media for each row execute function public.safety_protect_source_media_transport_v1();


create or replace function public.backyrd_admin_prepare_spot_photo_delete_v1(
  p_photo_id bigint,
  p_spot_id uuid,
  p_actor_id uuid,
  p_request_id uuid,
  p_storage_path text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  v_photo public.spot_photos%rowtype;
  v_spot public.spots%rowtype;
  v_job public.backyrd_admin_spot_photo_deletions_v1%rowtype;
begin
  perform public.backyrd_admin_photo_delete_actor_v1(p_actor_id);
  if p_photo_id is null or p_spot_id is null or p_request_id is null then
    raise exception 'photo_delete_identity_required' using errcode='22023';
  end if;
  if p_storage_path is null or btrim(p_storage_path)='' or length(p_storage_path)>1024
     or p_storage_path like '/%' or p_storage_path like '%..%'
     or p_storage_path like E'%\\%' then
    raise exception 'photo_storage_path_invalid' using errcode='22023';
  end if;

  select * into v_job
  from public.backyrd_admin_spot_photo_deletions_v1
  where request_id=p_request_id;
  if found then
    if v_job.photo_id<>p_photo_id or v_job.spot_id<>p_spot_id or v_job.actor_id<>p_actor_id then
      raise exception 'photo_delete_request_identity_mismatch' using errcode='23514';
    end if;
    if v_job.state='PENDING' then
      if v_job.storage_path is distinct from p_storage_path then raise exception 'photo_delete_identity_changed' using errcode='23514';end if;
      perform public.safety_assert_spot_photo_delete_reference_v1(p_photo_id,p_spot_id,p_storage_path);
    end if;
    return jsonb_build_object(
      'deletionId',v_job.id,'photoId',v_job.photo_id,'spotId',v_job.spot_id,
      'url',v_job.source_url,'storagePath',v_job.storage_path,
      'state',v_job.state,'replayed',true
    );
  end if;

  select * into v_spot from public.spots where id=p_spot_id for update;
  if not found then raise exception 'spot_not_found' using errcode='22023'; end if;
  select * into v_photo from public.spot_photos
  where id=p_photo_id and spot_id=p_spot_id for update;
  if not found then
    select * into v_job
    from public.backyrd_admin_spot_photo_deletions_v1
    where photo_id=p_photo_id and spot_id=p_spot_id and state='COMPLETED'
    order by completed_at desc limit 1;
    if found then
      return jsonb_build_object(
        'deletionId',v_job.id,'photoId',v_job.photo_id,'spotId',v_job.spot_id,
        'url',v_job.source_url,'storagePath',v_job.storage_path,
        'state',v_job.state,'replayed',true
      );
    end if;
    raise exception 'photo_not_found' using errcode='22023';
  end if;
  perform public.safety_assert_spot_photo_delete_reference_v1(p_photo_id,p_spot_id,p_storage_path);

  insert into public.backyrd_admin_spot_photo_deletions_v1(
    request_id,photo_id,spot_id,actor_id,source_url,storage_path,header_was_reference
  ) values(
    p_request_id,p_photo_id,p_spot_id,p_actor_id,v_photo.url,p_storage_path,
    (public.safety_media_reference_v1(v_spot.header_photo_path,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(v_spot.header_photo_path,'spot-photos')->>1=p_storage_path)
  ) returning * into v_job;

  return jsonb_build_object(
    'deletionId',v_job.id,'photoId',v_job.photo_id,'spotId',v_job.spot_id,
    'url',v_job.source_url,'storagePath',v_job.storage_path,
    'state',v_job.state,'headerWasReference',v_job.header_was_reference,
    'replayed',false
  );
end $$;

create or replace function public.backyrd_admin_finalize_spot_photo_delete_v1(
  p_deletion_id uuid,
  p_actor_id uuid,
  p_storage_disposition text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  v_job public.backyrd_admin_spot_photo_deletions_v1%rowtype;
  v_deleted integer:=0;
  v_header_cleared boolean:=false;
begin
  perform public.backyrd_admin_photo_delete_actor_v1(p_actor_id);
  if p_storage_disposition not in ('DELETED','MISSING') then
    raise exception 'photo_storage_disposition_invalid' using errcode='22023';
  end if;
  select * into v_job from public.backyrd_admin_spot_photo_deletions_v1
  where id=p_deletion_id for update;
  if not found then raise exception 'photo_delete_job_not_found' using errcode='22023'; end if;
  if v_job.actor_id<>p_actor_id then
    raise exception 'photo_delete_actor_mismatch' using errcode='42501';
  end if;
  if v_job.state='COMPLETED' then
    return jsonb_build_object(
      'deletedPhotoId',v_job.photo_id,'spotId',v_job.spot_id,
      'dbDeleted',true,'storageDisposition',v_job.storage_disposition,
      'headerCleared',v_job.header_was_reference,'replayed',true
    );
  end if;

  if v_job.state<>'PENDING' then raise exception 'photo_delete_job_not_pending' using errcode='23514';end if;
  delete from public.spot_photos
  where id=v_job.photo_id and spot_id=v_job.spot_id
    and public.safety_media_reference_v1(url,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(url,'spot-photos')->>1=v_job.storage_path;
  get diagnostics v_deleted=row_count;
  if v_deleted=0 and exists(select 1 from public.spot_photos where id=v_job.photo_id) then
    raise exception 'photo_delete_identity_changed' using errcode='23514';
  end if;

  if v_job.header_was_reference then
    update public.spots set header_photo_path=null
    where id=v_job.spot_id and public.safety_media_reference_v1(header_photo_path,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(header_photo_path,'spot-photos')->>1=v_job.storage_path;
    get diagnostics v_deleted=row_count;
    v_header_cleared:=v_deleted=1;
  end if;

  update public.backyrd_admin_spot_photo_deletions_v1
  set state='COMPLETED',storage_disposition=p_storage_disposition,
      failure_code=null,completed_at=now()
  where id=v_job.id;

  return jsonb_build_object(
    'deletedPhotoId',v_job.photo_id,'spotId',v_job.spot_id,
    'dbDeleted',true,'storageDisposition',p_storage_disposition,
    'headerCleared',v_header_cleared,'replayed',false
  );
end $$;


-- Existing bulk writes verify physical identity after transport normalization.
create or replace function public.admin_apply_spot_bulk_change_v1(p_operation_id uuid,p_spot_id uuid,p_change jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_detail jsonb; v_answer jsonb; v_current jsonb; v_after jsonb; v_result jsonb;
 v_payload jsonb:=jsonb_build_object('change',p_change,'expected',p_expected);
 v_saved world_knowledge_private.admin_bulk_changes_v1%rowtype;
 v_header text; v_path text; v_key text; v_claim jsonb;
begin
 if auth.uid() is null or public.is_admin_v1(auth.uid()) is not true then
   raise exception 'admin_required' using errcode='42501';
 end if;
 if p_operation_id is null or p_spot_id is null or jsonb_typeof(p_change)<>'object' or jsonb_typeof(p_expected)<>'object'
    or not (p_expected ?& array['claimId','categoryClaimId','manifestHash','header'])
    or p_change->>'kind' is null or p_change->>'kind' not in ('FIELD','IMAGE')
    or p_change->>'mode' is null or p_change->>'mode' not in ('MISSING','REPLACE') then
   raise exception 'bulk_change_invalid' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('world-search-publish:'||p_spot_id::text,0));
 select * into v_saved from world_knowledge_private.admin_bulk_changes_v1 where operation_id=p_operation_id and spot_id=p_spot_id;
 if found then
   if v_saved.actor_id<>auth.uid() or v_saved.payload<>v_payload then raise exception 'bulk_operation_payload_changed' using errcode='22023'; end if;
   return v_saved.result||jsonb_build_object('replayed',true);
 end if;
 select header_photo_path into v_header from public.spots where id=p_spot_id and status='approved' for update;
 if not found then raise exception 'bulk_spot_unavailable' using errcode='22023'; end if;
 v_detail:=public.world_product_authoring_detail_v1(p_spot_id);
 if v_detail#>>'{actor,role}'<>'ADMIN' then raise exception 'admin_required' using errcode='42501'; end if;
 if coalesce(v_detail#>'{answers,classification.primary_category,claimId}','null'::jsonb) is distinct from p_expected->'categoryClaimId'
   or coalesce(v_detail#>'{manifest,manifestHash}','null'::jsonb) is distinct from p_expected->'manifestHash'
   or to_jsonb(coalesce(v_header,'')) is distinct from to_jsonb(coalesce(p_expected->>'header','')) then
   return jsonb_build_object('status','CONFLICT','message','Das Profil hat sich seit der Vorschau verändert. Bitte neu prüfen.');
 end if;
 if p_change->>'kind'='FIELD' then
   v_key:=p_change->>'attributeKey';
   -- Shared factual attributes only. Identity, classification, narrative and
   -- complete offer documents are intentionally outside this bulk API.
   if v_key is null or not (v_key like 'hours.%' or v_key like 'capacity.%' or v_key like 'accessibility.%'
     or v_key like 'amenity.%' or v_key like 'rule.%' or v_key='purpose.primary_visit'
     or v_key like 'contact.%' or v_key like 'payment.%' or v_key like 'operation.%'
     or v_key like 'offering.%' or v_key like 'context.%' or v_key='state.current')
     or not (v_detail#>'{actor,allowedAttributeKeys}' ? v_key) then
     raise exception 'bulk_field_not_allowed' using errcode='22023';
   end if;
   v_answer:=v_detail->'answers'->v_key;
   if coalesce(v_answer->'claimId','null'::jsonb) is distinct from p_expected->'claimId' then
     return jsonb_build_object('status','CONFLICT','message','Die Angabe hat sich seit der Vorschau verändert.');
   end if;
   if v_answer is not null and v_answer->>'visibility'<>'PUBLIC' then
     raise exception 'bulk_held_value_protected' using errcode='22023';
   end if;
   if p_change->>'mode'='MISSING' and v_answer->>'knowledgeState' in ('KNOWN_VALUE','KNOWN_TRUE','KNOWN_FALSE')
     and (v_answer->>'validUntil' is null or (v_answer->>'validUntil')::timestamptz>now()) then
     return jsonb_build_object('status','SKIPPED','message','Vorhandene Angabe bleibt erhalten.');
   end if;
   v_claim:=public.world_product_save_and_publish_claim_v1(p_spot_id,v_key,p_change->>'knowledgeState',p_change->'value',
     now(),null,(p_change->>'validUntil')::timestamptz,'PUBLIC',(v_answer->>'claimId')::uuid,
     'admin-bulk:'||p_operation_id::text||':'||p_spot_id::text);
   v_after:=public.world_product_authoring_detail_v1(p_spot_id);
   v_current:=v_after->'answers'->v_key;
   v_result:=jsonb_build_object('status',case when v_claim->>'visibility'='PUBLIC' and v_current->>'claimId'=v_claim->>'claimId' and v_current->>'visibility'='PUBLIC'
       and v_current->'value'=p_change->'value' and v_current->>'knowledgeState'=p_change->>'knowledgeState'
       then 'APPLIED' else 'HELD' end,'claim',v_claim,'before',v_answer,'after',v_current);
 else
   v_path:=p_change->>'path';
   if v_path is null or v_path !~ ('^(bulk-placeholders|bulk-images)/'||auth.uid()::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$')
     or not exists(select 1 from storage.objects where bucket_id='spot-photos' and name=v_path)
 then
     raise exception 'bulk_image_invalid' using errcode='22023';
   end if;
   if p_change->>'mode'='MISSING' and nullif(btrim(v_header),'') is not null then
     return jsonb_build_object('status','SKIPPED','message','Vorhandenes Titelbild bleibt erhalten.');
   end if;
   perform public.backyrd_admin_save_spot_basics_v1(p_spot_id,jsonb_build_object('header_photo_path',v_path),p_operation_id);
   select header_photo_path into v_header from public.spots where id=p_spot_id;
   if public.safety_media_reference_v1(v_header,'spot-photos')->>0 is distinct from 'spot-photos' or public.safety_media_reference_v1(v_header,'spot-photos')->>1 is distinct from v_path then raise exception 'bulk_image_readback_failed'; end if;
   v_result:=jsonb_build_object('status','APPLIED','before',p_expected->'header','after',v_header);
 end if;
 insert into world_knowledge_private.admin_bulk_changes_v1(operation_id,spot_id,actor_id,payload,result)
 values(p_operation_id,p_spot_id,auth.uid(),v_payload,v_result);
 return v_result||jsonb_build_object('replayed',false);
end $$;
revoke all on function public.admin_apply_spot_bulk_change_v1(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_apply_spot_bulk_change_v1(uuid,uuid,jsonb,jsonb) to authenticated;


-- Keep the normal Storage API upload/delete paths, but clients cannot mint
-- arbitrarily long-lived bearer URLs. The exact operation is supplied by Storage.
create policy safety_protected_media_anon_read_v1 on storage.objects as restrictive for select to anon
 using(bucket_id not in ('profile-photos','review-photos','spot-photos','social-post-media'));
create policy safety_protected_media_read_operation_v1 on storage.objects as restrictive for select to authenticated
 using(bucket_id not in ('profile-photos','review-photos','spot-photos','social-post-media') or (
  public.safety_active_media_viewer_v1() and (
   (replace(coalesce(current_setting('storage.operation',true),''),'storage.','') in ('object.upload','object.delete','object.delete_many') and owner=auth.uid())
   or (replace(coalesce(current_setting('storage.operation',true),''),'storage.','') in ('object.get_authenticated','object.get_authenticated_info','object.head_authenticated_info','object.info_authenticated') and public.safety_media_is_readable_v1(bucket_id,name))
  )
 ));


-- Bounded, transport-only source backfill. Canonical registry aliases preserve
-- existing evidence hashes; no blanket verdict reset/provider replay is allowed.
do $$
declare v_table text;v_column text;v_bucket text;v_count integer;v_expression text;v_bucket_expression text;v_baseline jsonb;v_whitespace boolean;
begin
 select coalesce(jsonb_object_agg(id::text,content_hash),'{}'::jsonb) into v_baseline from public.safety_content_items;
 for v_table,v_column,v_bucket in values ('profiles','avatar_url','profile-photos'),('profiles','header_photo_url','profile-photos'),('reviews','photo_path','review-photos'),('review_photos','url','review-photos'),('spot_photos','url','spot-photos'),('spots','header_photo_path','spot-photos'),('social_post_media','public_url','social-post-media') loop
  v_expression:=case when v_table='social_post_media' then 'coalesce(nullif(storage_path,''''),public_url)' else format('%I',v_column) end;
  v_bucket_expression:=case when v_table='reviews' then 'public.safety_legacy_review_media_bucket_v1(id,public.safety_original_media_reference_v1(photo_path))' when v_table='review_photos' then 'public.safety_legacy_review_media_bucket_v1(review_id,public.safety_original_media_reference_v1(url))' else '$1' end;
  execute format('select exists(select 1 from public.%I where public.safety_media_reference_v1(%s,$1) is not null and %s is distinct from btrim(%s))',v_table,v_expression,v_expression,v_expression) into v_whitespace using v_bucket;
  if v_whitespace then raise exception 'protected_media_source_whitespace_requires_review';end if;
  for n in 1..20 loop
   execute format('with targets as (select ctid from public.%I where %I is distinct from public.safety_protected_media_url_v1(%s,%s) order by ctid for update skip locked limit 250) update public.%I t set %I=public.safety_protected_media_url_v1(%s,%s) from targets where t.ctid=targets.ctid',v_table,v_column,v_expression,v_bucket_expression,v_table,v_column,v_expression,v_bucket_expression) using v_bucket;
   get diagnostics v_count=row_count;exit when v_count=0;
  end loop;
  execute format('select count(*) from public.%I where %I is distinct from public.safety_protected_media_url_v1(%s,%s)',v_table,v_column,v_expression,v_bucket_expression) into v_count using v_bucket;
  if v_count<>0 then raise exception 'protected_media_backfill_incomplete';end if;
 end loop;
 if exists(select 1 from public.safety_content_items i where v_baseline ? i.id::text and i.content_hash is distinct from v_baseline->>i.id::text) then raise exception 'protected_media_backfill_changed_snapshot';end if;
end;$$;


-- No byte deletion/copy or new bucket is required; account-erasure ownership and
-- author appeal evidence keep their original objects and keys.
update storage.buckets set public=false where id in ('profile-photos','review-photos','spot-photos','social-post-media');
notify pgrst,'reload schema';
