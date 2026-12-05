-- Stage A: prepare the media gateway before any client or bucket cutover.
-- Transport aliases never change the source evidence or an existing human verdict.
create or replace function public.safety_media_project_origin_v1()
returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select rtrim(decrypted_secret,'/') from vault.decrypted_secrets where name='backyrd_project_url' limit 1;
$$;
revoke all on function public.safety_media_project_origin_v1() from public,anon,authenticated;

create or replace function public.safety_decode_media_path_v1(p_value text)
returns text language plpgsql immutable set search_path=pg_catalog as $$
declare v_bytes bytea:=''::bytea;v_i integer:=1;v_char text;
begin
 if p_value is null or length(p_value)>8192 then return null;end if;
 while v_i<=length(p_value) loop
  v_char:=substr(p_value,v_i,1);
  if v_char='%' then
   if substr(p_value,v_i+1,2)!~'^[0-9a-fA-F]{2}$' then return null;end if;
   v_bytes:=v_bytes||decode(substr(p_value,v_i+1,2),'hex');v_i:=v_i+3;
  else v_bytes:=v_bytes||convert_to(v_char,'UTF8');v_i:=v_i+1;end if;
 end loop;
 return convert_from(v_bytes,'UTF8');
exception when others then return null;
end;$$;
revoke all on function public.safety_decode_media_path_v1(text) from public,anon,authenticated;

-- Same contract as packages/shared/src/protected-media.ts; decoding is bounded.
create or replace function public.safety_media_reference_for_origin_v1(p_value text,p_default_bucket text,p_origin text,p_allow_alias boolean default true)
returns jsonb language plpgsql immutable security definer set search_path=pg_catalog,public as $$
declare v_value text:=btrim(p_value);v_origin text:=p_origin;v_bucket text:=p_default_bucket;v_path text;v_match text[];v_encoded text;v_payload jsonb;v_original jsonb;
begin
 if v_value is null or length(v_value)=0 or length(v_value)>16000 or v_origin is null then return null;end if;
 if p_allow_alias and left(v_value,length(v_origin||'/functions/v1/content-media?ref='))=v_origin||'/functions/v1/content-media?ref=' then
  v_encoded:=substr(v_value,length(v_origin||'/functions/v1/content-media?ref=')+1);
  if position('&' in v_encoded)>0 then
   if substr(v_encoded,position('&' in v_encoded))!~'^&cap=[A-Za-z0-9_-]{1,8192}$' then return null;end if;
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

create or replace function public.safety_media_reference_v1(p_value text,p_default_bucket text default null,p_allow_alias boolean default true)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select public.safety_media_reference_for_origin_v1(p_value,p_default_bucket,public.safety_media_project_origin_v1(),p_allow_alias);
$$;
revoke all on function public.safety_media_reference_v1(text,text,boolean) from public,anon,authenticated;

create or replace function public.safety_protected_media_url_v1(p_value text,p_bucket text)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_ref jsonb:=public.safety_media_reference_v1(p_value,p_bucket);v_encoded text;
begin
 if v_ref is null then return p_value;end if;
 v_encoded:=rtrim(translate(replace(encode(convert_to(v_ref::text,'UTF8'),'base64'),E'\n',''),'+/','-_'),'=');
 return public.safety_media_project_origin_v1()||'/functions/v1/content-media?ref='||v_encoded;
end;$$;
revoke all on function public.safety_protected_media_url_v1(text,text) from public,anon,authenticated;
create or replace function public.safety_original_media_reference_v1(p_value text)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_ref jsonb;
begin
 if p_value is null then return null;end if;
 v_ref:=public.safety_media_reference_v1(p_value,null,true);
 return coalesce(v_ref->>2,p_value);
end;$$;
revoke all on function public.safety_original_media_reference_v1(text) from public,anon,authenticated;

do $$begin
 if public.safety_media_project_origin_v1() is null and exists(select 1 from storage.objects where bucket_id in ('profile-photos','review-photos','spot-photos','social-post-media')) then raise exception 'protected_media_project_origin_missing';end if;
end$$;
-- Existing Spot upload namespaces/ownership remain; all four buckets use new keys.
alter table public.safety_media_object_keys_v1 drop constraint safety_media_object_keys_v1_bucket_id_check;
alter table public.safety_media_object_keys_v1 add constraint safety_media_object_keys_v1_bucket_id_check check(bucket_id in ('profile-photos','review-photos','spot-photos','social-post-media'));
insert into public.safety_media_object_keys_v1(bucket_id,object_name) select bucket_id,name from storage.objects where bucket_id='spot-photos' on conflict do nothing;
create or replace function public.safety_remember_media_object_key_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_inserted integer;
begin
 if new.bucket_id in ('review-photos','profile-photos','spot-photos','social-post-media') then
  insert into public.safety_media_object_keys_v1(bucket_id,object_name) values(new.bucket_id,new.name) on conflict do nothing;
  get diagnostics v_inserted=row_count;
  -- The unique ledger also closes a concurrent delete/re-upload race after an
  -- earlier RLS statement snapshot. Privileged recovery remains service-only.
  if v_inserted=0 and current_setting('role',true)='authenticated' then raise exception 'media_object_key_already_used' using errcode='23505';end if;
 end if;
 return new;
end;$$;
revoke all on function public.safety_remember_media_object_key_v1() from public,anon,authenticated,service_role;
create or replace function public.safety_media_object_key_is_new_v1(p_bucket text,p_name text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then return false;end if;
 if p_bucket='social-post-media' then
  if split_part(p_name,'/',1)<>auth.uid()::text then return false;end if;
 elsif p_bucket='profile-photos' then
  if left(p_name,length('avatar_'||auth.uid()::text||'_'))<>'avatar_'||auth.uid()::text||'_' then return false;end if;
 elsif p_bucket='review-photos' then
  if not exists(select 1 from public.review_media_upload_reservations_v1 where user_id=auth.uid() and p_name=any(storage_paths) and finalized_at is null and expires_at>now()) then return false;end if;
 elsif p_bucket='spot-photos' then
  -- Existing permissive upload policies enforce owner, namespace and Admin rights.
  null;
 else return false;
 end if;
 return not exists(select 1 from public.safety_media_object_keys_v1 where bucket_id=p_bucket and object_name=p_name);
end;$$;
revoke all on function public.safety_media_object_key_is_new_v1(text,text) from public,anon;
grant execute on function public.safety_media_object_key_is_new_v1(text,text) to authenticated;
drop policy safety_ugc_media_keys_are_new_v1 on storage.objects;
create policy safety_ugc_media_keys_are_new_v1 on storage.objects as restrictive for insert to authenticated
 with check(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media') or public.safety_media_object_key_is_new_v1(bucket_id,name));
drop policy safety_ugc_media_bytes_immutable_v1 on storage.objects;
create policy safety_ugc_media_bytes_immutable_v1 on storage.objects as restrictive for update to authenticated
 using(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media'))
 with check(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media'));

-- Retain only source-bound compatibility for files publicly referenced before cutover.
-- This is not a public asset allowlist and grants nothing without a current source.
create table public.safety_legacy_media_bindings_v1(
 entity_type text not null,entity_id uuid not null,bucket_id text not null,object_path text not null,
 primary key(entity_type,entity_id,bucket_id,object_path)
);
alter table public.safety_legacy_media_bindings_v1 enable row level security;
revoke all on public.safety_legacy_media_bindings_v1 from public,anon,authenticated;
grant select,delete on public.safety_legacy_media_bindings_v1 to service_role;
insert into public.safety_legacy_media_bindings_v1(entity_type,entity_id,bucket_id,object_path)
select distinct i.entity_type,i.entity_id,ref->>0,ref->>1
from public.safety_content_items i cross join lateral unnest(i.image_urls) u
cross join lateral (select public.safety_media_reference_v1(u,case i.entity_type when 'profile' then 'profile-photos' when 'review' then 'review-photos' when 'spot' then 'spot-photos' when 'spot_photo' then 'spot-photos' else null end) ref) r
where i.entity_type in ('profile','review','spot','spot_photo') and ref is not null
on conflict do nothing;

create or replace function public.safety_canonicalize_registry_media_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 select coalesce(array_agg(public.safety_original_media_reference_v1(u) order by ord),'{}'::text[]) into new.image_urls
 from unnest(new.image_urls) with ordinality a(u,ord);
 return new;
end;$$;
revoke all on function public.safety_canonicalize_registry_media_v1() from public,anon,authenticated,service_role;
-- Keep the existing hash function and queued/human snapshots byte-identical.
create trigger trg_zy_safety_canonical_media_v1 before insert or update on public.safety_content_items
 for each row execute function public.safety_canonicalize_registry_media_v1();

-- No caller can turn an orphan or another author's hidden file into a public image.
create or replace function public.safety_media_is_readable_v1(p_bucket text,p_path text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_uid uuid:=auth.uid();v_owner uuid;v_origin text:=public.safety_media_project_origin_v1();
begin
 if p_bucket not in ('profile-photos','review-photos','spot-photos','social-post-media') or p_bucket is null
  or p_path is null or length(p_path)=0 or length(p_path)>2048 or p_path~'[\\:?#[:cntrl:]]'
  or exists(select 1 from unnest(string_to_array(p_path,'/')) part where part in ('','.','..')) then return false;end if;
 select owner into v_owner from storage.objects where bucket_id=p_bucket and name=p_path;
 if not found then return false;end if;
 if v_uid is not null then
  if not exists(select 1 from auth.users a where a.id=v_uid and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now())) then return false;end if;
  if coalesce(auth.jwt()->>'session_id','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false;end if;
  if not exists(select 1 from auth.sessions a where a.id=(auth.jwt()->>'session_id')::uuid and a.user_id=v_uid and (a.not_after is null or a.not_after>now())) then return false;end if;
 end if;
 if public.safety_is_admin_v1() then return true;end if;
 if v_uid is not null and v_owner=v_uid then return true;end if;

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
   and public.safety_media_reference_for_origin_v1(u,case i.entity_type when 'profile' then 'profile-photos' when 'review' then 'review-photos' when 'social_post' then 'social-post-media' else 'spot-photos' end,v_origin)->>0=p_bucket
   and public.safety_media_reference_for_origin_v1(u,case i.entity_type when 'profile' then 'profile-photos' when 'review' then 'review-photos' when 'social_post' then 'social-post-media' else 'spot-photos' end,v_origin)->>1=p_path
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
    where public.safety_media_reference_for_origin_v1(refs.value,'review-photos',v_origin)->>0=p_bucket and public.safety_media_reference_for_origin_v1(refs.value,'review-photos',v_origin)->>1=p_path)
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

-- Preserve atomic/retry capture checks against the original own-project reference.
create or replace function public.finalize_review_with_media_v1(
  p_review_id uuid,
  p_spot_id uuid,
  p_text text,
  p_mood_a text,
  p_mood_b text,
  p_storage_paths text[],
  p_public_urls text[],
  p_smart_review boolean default false
) returns uuid
language plpgsql
security definer
set search_path = public, storage, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_reservation public.review_media_upload_reservations_v1%rowtype;
  v_index integer;
  v_path text;
  v_url text;
begin
  if v_uid is null then
    raise exception 'REVIEW_MEDIA_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_review_id is null or p_spot_id is null
     or coalesce(cardinality(p_storage_paths), 0) not between 1 and 3
     or cardinality(p_storage_paths) <> cardinality(p_public_urls) then
    raise exception 'REVIEW_MEDIA_SET_INVALID' using errcode = '22023';
  end if;

  -- Transport aliases refer to the same immutable object and do not alter capture evidence.
  select array_agg(public.safety_original_media_reference_v1(u) order by ord) into p_public_urls
  from unnest(p_public_urls) with ordinality a(u,ord);

  -- An exact successful retry returns the original identity. It never creates
  -- another Review, media row, trigger event, or Smart Review evidence signal.
  if exists (
    select 1 from public.reviews r
    where r.id = p_review_id and r.user_id = v_uid and r.spot_id = p_spot_id
      and r.review_origin = case when p_smart_review then 'SMART_REVIEW' else 'STANDARD_REVIEW' end
      and r.text is not distinct from nullif(trim(p_text), '')
      and r.mood_a is not distinct from nullif(trim(p_mood_a), '')
      and r.mood_b is not distinct from nullif(trim(p_mood_b), '')
  ) then
    if (select count(*) from public.review_photos rp
        where rp.review_id = p_review_id and rp.uploaded_by = v_uid
          and public.safety_original_media_reference_v1(rp.url) = any(p_public_urls)) = cardinality(p_public_urls)
       and (select count(*) from public.review_photos rp where rp.review_id = p_review_id) = cardinality(p_public_urls) then
      return p_review_id;
    end if;
    raise exception 'REVIEW_MEDIA_FINALIZATION_CONFLICT' using errcode = '42501';
  end if;

  select * into v_reservation
  from public.review_media_upload_reservations_v1 rr
  where rr.review_id = p_review_id
  for update;

  if not found
     or v_reservation.user_id <> v_uid
     or v_reservation.spot_id <> p_spot_id
     or v_reservation.smart_review <> p_smart_review
     or v_reservation.media_count <> cardinality(p_storage_paths)
     or v_reservation.storage_paths <> p_storage_paths
     or v_reservation.finalized_at is not null
     or v_reservation.expires_at <= now() then
    raise exception 'REVIEW_MEDIA_RESERVATION_INVALID' using errcode = '42501';
  end if;

  for v_index in 1..cardinality(p_storage_paths) loop
    v_path := p_storage_paths[v_index];
    v_url := p_public_urls[v_index];
    if v_path !~ ('^' || p_review_id::text || '/[0-2]\.(jpg|jpeg|png|webp|heic|heif|avif)$')
       or public.safety_media_project_origin_v1() is null
       or v_url is distinct from public.safety_media_project_origin_v1()||'/storage/v1/object/public/review-photos/'||v_path
       or not exists (
         select 1 from storage.objects o
         where o.bucket_id = v_reservation.bucket_id
           and o.name = v_path
           and o.owner = v_uid
           and lower(coalesce(o.metadata ->> 'mimetype', '')) = lower(v_reservation.content_types[v_index])
           and coalesce((o.metadata ->> 'size')::bigint, 0) between 1 and v_reservation.max_sizes_bytes[v_index]
       ) then
      raise exception 'REVIEW_MEDIA_OBJECT_INVALID' using errcode = '42501';
    end if;
  end loop;

  insert into public.reviews(
    id, spot_id, user_id, data_origin, review_origin,
    product_evidence_origin, text, mood_a, mood_b, mood_a_id, mood_b_id
  ) values (
    p_review_id, p_spot_id, v_uid, 'REAL',
    case when p_smart_review then 'SMART_REVIEW' else 'STANDARD_REVIEW' end,
    case when p_smart_review then 'smart_review_v1' else null end,
    nullif(trim(p_text), ''), nullif(trim(p_mood_a), ''),
    nullif(trim(p_mood_b), ''), null, null
  );

  for v_index in 1..cardinality(p_storage_paths) loop
    insert into public.review_photos(review_id, url, uploaded_by)
    values (p_review_id, p_public_urls[v_index], v_uid);
  end loop;

  update public.review_media_upload_reservations_v1
  set finalized_at = now()
  where review_id = p_review_id;

  return p_review_id;
end
$$;

-- Preserve the existing V1 authorization for compatible older clients and its
-- atomic contract tests. Active Mobile/Web capture continues to use V2.
revoke all on function public.finalize_review_with_media_v1(uuid,uuid,text,text,text,text[],text[],boolean) from public,anon;

-- Compatibility rows contain no additional copy of a user's media and are erased
-- when the actual source goes away. Existing private case retention stays separate.
create or replace function public.safety_cleanup_legacy_media_binding_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_type text;v_id uuid;
begin
 v_type:=case tg_table_name when 'profiles' then 'profile' when 'reviews' then 'review' when 'spots' then 'spot' when 'spot_photos' then 'spot_photo' end;
 v_id:=case when tg_table_name='spot_photos' then public.safety_stable_entity_uuid_v1('spot_photo',old.id::text) else old.id::text::uuid end;
 delete from public.safety_legacy_media_bindings_v1 where entity_type=v_type and entity_id=v_id;
 return old;
end;$$;
revoke all on function public.safety_cleanup_legacy_media_binding_v1() from public,anon,authenticated,service_role;
create trigger trg_safety_cleanup_legacy_media_v1 after delete on public.profiles for each row execute function public.safety_cleanup_legacy_media_binding_v1();
create trigger trg_safety_cleanup_legacy_media_v1 after delete on public.reviews for each row execute function public.safety_cleanup_legacy_media_binding_v1();
create trigger trg_safety_cleanup_legacy_media_v1 after delete on public.spots for each row execute function public.safety_cleanup_legacy_media_binding_v1();
create trigger trg_safety_cleanup_legacy_media_v1 after delete on public.spot_photos for each row execute function public.safety_cleanup_legacy_media_binding_v1();

-- Preparation only: no public-bucket change or long-URL revocation yet.
notify pgrst,'reload schema';

-- Reuse the existing operational counter, now with bounded weighted units.
-- Preserve the old Google-photo RPC as a weight-one wrapper. Capture the
-- admission result before cleanup so housekeeping cannot turn a denial into success.
create or replace function public.backyrd_consume_public_spot_photo_rate_limit_v2(
 p_scope text,p_bucket_key text,p_window_seconds integer,p_limit integer,p_weight integer
) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_now timestamptz:=now();v_count integer;
begin
 if p_scope is null or length(btrim(p_scope)) not between 1 and 64 or p_bucket_key is null or length(btrim(p_bucket_key)) not between 1 and 128
  or p_window_seconds is null or p_window_seconds not between 1 and 86400 or p_limit is null or p_limit not between 1 and 100000
  or p_weight is null or p_weight not between 1 and 100000 or p_weight>p_limit then raise exception 'invalid_public_spot_photo_rate_limit_input' using errcode='22023';end if;
 insert into public.backyrd_public_spot_photo_rate_limits_v1(scope,bucket_key,window_started_at,request_count,updated_at)
 values(p_scope,p_bucket_key,v_now,p_weight,v_now)
 on conflict(scope,bucket_key) do update set
  window_started_at=case when backyrd_public_spot_photo_rate_limits_v1.window_started_at<=v_now-make_interval(secs=>p_window_seconds) then v_now else backyrd_public_spot_photo_rate_limits_v1.window_started_at end,
  request_count=case when backyrd_public_spot_photo_rate_limits_v1.window_started_at<=v_now-make_interval(secs=>p_window_seconds) then p_weight else backyrd_public_spot_photo_rate_limits_v1.request_count+p_weight end,
  updated_at=v_now
 where backyrd_public_spot_photo_rate_limits_v1.window_started_at<=v_now-make_interval(secs=>p_window_seconds)
  or backyrd_public_spot_photo_rate_limits_v1.request_count<=p_limit-p_weight;
 get diagnostics v_count=row_count;
 if random()<0.01 then delete from public.backyrd_public_spot_photo_rate_limits_v1 where updated_at<v_now-interval '48 hours';end if;
 return v_count=1;
end;$$;
revoke all on function public.backyrd_consume_public_spot_photo_rate_limit_v2(text,text,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.backyrd_consume_public_spot_photo_rate_limit_v2(text,text,integer,integer,integer) to service_role;
create or replace function public.backyrd_consume_public_spot_photo_rate_limit_v1(p_scope text,p_bucket_key text,p_window_seconds integer,p_limit integer)
returns boolean language sql security definer set search_path=pg_catalog,public as $$
 select public.backyrd_consume_public_spot_photo_rate_limit_v2(p_scope,p_bucket_key,p_window_seconds,p_limit,1);
$$;
revoke all on function public.backyrd_consume_public_spot_photo_rate_limit_v1(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.backyrd_consume_public_spot_photo_rate_limit_v1(text,text,integer,integer) to service_role;
notify pgrst,'reload schema';
