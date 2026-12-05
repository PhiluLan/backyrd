-- Backyrd canonical Storage metadata.
-- Apply only after the canonical database migration and Supabase Storage bootstrap.
-- Contains bucket metadata and policies only; never object rows or secret values.
-- Protected media is delivered through content-media; canonical bootstrap must
-- preserve the privacy flags applied by the protected-media forward migration.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('badges', 'badges', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']::text[]),
  ('chat-uploads', 'chat-uploads', false, 12582912, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']::text[]),
  ('data-rights-exports', 'data-rights-exports', false, 20971520, array['application/json']::text[]),
  ('profile-photos', 'profile-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']::text[]),
  ('review-photos', 'review-photos', false, 12582912, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']::text[]),
  ('social-post-media', 'social-post-media', false, 12582912, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']::text[]),
  ('spot-photos', 'spot-photos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']::text[])
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;

-- BASELINE_REVIEW_REQUIRED: badges and data-rights-exports intentionally have no
-- direct storage.objects policy in production; confirm their service-role-only write paths.

drop policy if exists "chat_uploads_delete_own_v1" on storage."objects";
create policy "chat_uploads_delete_own_v1"
on storage."objects"
as permissive
for delete
to "authenticated"
using ((bucket_id = 'chat-uploads'::text) AND (owner_id = (auth.uid())::text));

drop policy if exists "chat_uploads_insert_participant_v1" on storage."objects";
create policy "chat_uploads_insert_participant_v1"
on storage."objects"
as permissive
for insert
to "authenticated"
with check ((bucket_id = 'chat-uploads'::text) AND (split_part(name, '/'::text, 1) = 'chat'::text) AND (owner_id = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM chats c
  WHERE (((c.id)::text = split_part(objects.name, '/'::text, 2)) AND ((c.user_a = auth.uid()) OR (c.user_b = auth.uid())) AND (NOT users_are_blocked_v1(c.user_a, c.user_b))))));

drop policy if exists "chat_uploads_select_participant_v1" on storage."objects";
create policy "chat_uploads_select_participant_v1"
on storage."objects"
as permissive
for select
to "authenticated"
using ((bucket_id = 'chat-uploads'::text) AND (split_part(name, '/'::text, 1) = 'chat'::text) AND (EXISTS ( SELECT 1
   FROM chats c
  WHERE (((c.id)::text = split_part(objects.name, '/'::text, 2)) AND ((c.user_a = auth.uid()) OR (c.user_b = auth.uid()))))));

drop policy if exists "profile_photos_delete_own" on storage."objects";
create policy "profile_photos_delete_own"
on storage."objects"
as permissive
for delete
to "authenticated"
using ((bucket_id = 'profile-photos'::text) AND (owner = auth.uid()));

drop policy if exists "profile_photos_public_read" on storage."objects";
create policy "profile_photos_public_read"
on storage."objects"
as permissive
for select
to public
using (bucket_id = 'profile-photos'::text);

drop policy if exists "profile_photos_update_own" on storage."objects";
create policy "profile_photos_update_own"
on storage."objects"
as permissive
for update
to "authenticated"
using ((bucket_id = 'profile-photos'::text) AND (owner = auth.uid()))
with check ((bucket_id = 'profile-photos'::text) AND (owner = auth.uid()) AND (name ~~ (('avatar_'::text || (auth.uid())::text) || '_%'::text)));

drop policy if exists "profile_photos_upload_own" on storage."objects";
create policy "profile_photos_upload_own"
on storage."objects"
as permissive
for insert
to "authenticated"
with check ((bucket_id = 'profile-photos'::text) AND (owner = auth.uid()) AND (name ~~ (('avatar_'::text || (auth.uid())::text) || '_%'::text)));

drop policy if exists "review_photos_delete_own" on storage."objects";
create policy "review_photos_delete_own"
on storage."objects"
as permissive
for delete
to "authenticated"
using ((bucket_id = 'review-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()));

drop policy if exists "review_photos_public_read" on storage."objects";
create policy "review_photos_public_read"
on storage."objects"
as permissive
for select
to public
using (bucket_id = 'review-photos'::text);

drop policy if exists "review_photos_update_own" on storage."objects";
create policy "review_photos_update_own"
on storage."objects"
as permissive
for update
to "authenticated"
using ((bucket_id = 'review-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()))
with check ((bucket_id = 'review-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()));

drop policy if exists "review_photos_upload_own_review" on storage."objects";
create policy "review_photos_upload_own_review"
on storage."objects"
as permissive
for insert
to "authenticated"
with check (public.review_media_upload_is_reserved_v2(bucket_id, name, owner, metadata, user_metadata));

drop policy if exists "social_post_media_authenticated_visible_read_v1" on storage."objects";
create policy "social_post_media_authenticated_visible_read_v1"
on storage."objects"
as permissive
for select
to "authenticated"
using (bucket_id='social-post-media' and public.social_media_object_is_visible_v1(name));

drop policy if exists "social_post_media_user_delete" on storage."objects";
create policy "social_post_media_user_delete"
on storage."objects"
as permissive
for delete
to "authenticated"
using ((bucket_id = 'social-post-media'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]));

drop policy if exists "social_post_media_user_update" on storage."objects";
create policy "social_post_media_user_update"
on storage."objects"
as permissive
for update
to "authenticated"
using ((bucket_id = 'social-post-media'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]))
with check ((bucket_id = 'social-post-media'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]));

drop policy if exists "social_post_media_user_upload" on storage."objects";
create policy "social_post_media_user_upload"
on storage."objects"
as permissive
for insert
to "authenticated"
with check ((bucket_id = 'social-post-media'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]));

drop policy if exists "spot_photos_delete_owner_or_admin" on storage."objects";
create policy "spot_photos_delete_owner_or_admin"
on storage."objects"
as permissive
for delete
to "authenticated"
using ((bucket_id = 'spot-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()));

drop policy if exists "spot_photos_public_read" on storage."objects";
create policy "spot_photos_public_read"
on storage."objects"
as permissive
for select
to public
using (bucket_id = 'spot-photos'::text);

drop policy if exists "spot_photos_update_owner_or_admin" on storage."objects";
create policy "spot_photos_update_owner_or_admin"
on storage."objects"
as permissive
for update
to "authenticated"
using ((bucket_id = 'spot-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()))
with check ((bucket_id = 'spot-photos'::text) AND ((owner = auth.uid()) OR privacy_is_admin_v1()));

drop policy if exists "spot_photos_upload_authenticated_owner" on storage."objects";
create policy "spot_photos_upload_authenticated_owner"
on storage."objects"
as permissive
for insert
to "authenticated"
with check ((bucket_id = 'spot-photos'::text) AND (owner = auth.uid()) AND ((name ~~ 'header-%'::text) OR (name ~~ 'gallery-%'::text) OR (name ~~ 'spot_%'::text) OR (name ~~ 'review_%'::text)));

-- Common profile images have a dedicated, Admin-only upload namespace.
drop policy if exists spot_bulk_images_admin_insert on storage.objects;
create policy spot_bulk_images_admin_insert on storage.objects for insert to authenticated
with check (bucket_id='spot-photos' and owner=auth.uid() and public.is_admin_v1(auth.uid())
 and name ~ ('^(bulk-placeholders|bulk-images)/'||auth.uid()::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$'));

-- Human moderators inspect hidden UGC using short-lived signed URLs.
-- This SELECT policy grants neither uploads, mutations nor anonymous access.
drop policy if exists safety_admin_media_inspection_v2 on storage.objects;
create policy safety_admin_media_inspection_v2 on storage.objects for select to authenticated
using (bucket_id in ('review-photos','profile-photos','social-post-media') and public.safety_is_admin_v1());

-- UGC publication uses new object keys. Existing app upload flows use upsert:false.
drop policy if exists safety_ugc_media_keys_are_new_v1 on storage.objects;
create policy safety_ugc_media_keys_are_new_v1 on storage.objects as restrictive for insert to authenticated
with check(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media') or public.safety_media_object_key_is_new_v1(bucket_id,name));
drop policy if exists safety_ugc_media_bytes_immutable_v1 on storage.objects;
create policy safety_ugc_media_bytes_immutable_v1 on storage.objects as restrictive for update to authenticated
using(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media'))
with check(bucket_id not in ('review-photos','profile-photos','spot-photos','social-post-media'));
