\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
-- Isolated, transaction-local fixtures; no object bytes or provider requests.
begin;
create function pg_temp.media_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'media access: %',msg;end if;end$$;
-- Replace only the disposable CI placeholder inside this rolled-back transaction.
select vault.update_secret(id,'https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url','Synthetic test origin')
from vault.secrets where name='backyrd_project_url';
select vault.create_secret('https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url')
where not exists(select 1 from vault.decrypted_secrets where name='backyrd_project_url');
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select '00000000-0000-0000-0000-000000000000',('a5060000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','media-'||n||'@example.invalid','','{}','{}',now(),now() from generate_series(1,4)n;
insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users where id::text like 'a5060000-%';
update public.profiles set is_admin=(id='a5060000-0000-4000-8000-000000000001'),is_private=false where id::text like 'a5060000-%';
insert into public.admin_users(user_id,role) values('a5060000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin,owner_id) values
 ('a5060000-0000-4000-8000-000000000010','Synthetic media spot',47.55,7.59,'approved','REAL','a5060000-0000-4000-8000-000000000004');
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000002',true);
insert into public.reviews(id,spot_id,user_id,text) values('a5060000-0000-4000-8000-000000000020','a5060000-0000-4000-8000-000000000010','a5060000-0000-4000-8000-000000000002','Synthetic media experience');
insert into storage.objects(bucket_id,name,owner,metadata) values
 ('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg','a5060000-0000-4000-8000-000000000002','{"mimetype":"image/jpeg","size":64}'),
 ('profile-photos','avatar_a5060000-0000-4000-8000-000000000002_test.jpg','a5060000-0000-4000-8000-000000000002','{}'),
 ('spot-photos','a5060000-0000-4000-8000-000000000010/header.jpg','a5060000-0000-4000-8000-000000000001','{}'),
 ('spot-photos','a5060000-0000-4000-8000-000000000010/orphan.jpg','a5060000-0000-4000-8000-000000000004','{}');
update public.spots set header_photo_path='a5060000-0000-4000-8000-000000000010/header.jpg' where id='a5060000-0000-4000-8000-000000000010';
update public.profiles set avatar_url='https://hjgcrrzfjchzqoegcywn.supabase.co/storage/v1/object/public/profile-photos/avatar_a5060000-0000-4000-8000-000000000002_test.jpg' where id='a5060000-0000-4000-8000-000000000002';
insert into public.review_photos(review_id,url,uploaded_by) values('a5060000-0000-4000-8000-000000000020','https://hjgcrrzfjchzqoegcywn.supabase.co/storage/v1/object/public/review-photos/a5060000-0000-4000-8000-000000000020/0.jpg','a5060000-0000-4000-8000-000000000002');
select set_config('test.media_hash',(select content_hash from public.safety_content_items where entity_type='review' and entity_id='a5060000-0000-4000-8000-000000000020'),true);
select set_config('test.media_job_count',(select count(*)::text from public.safety_image_evaluation_jobs),true);
-- Transport-only aliases must preserve the original evidence and queue identity.
update public.review_photos set url=public.safety_protected_media_url_v1(url,'review-photos') where review_id='a5060000-0000-4000-8000-000000000020';
select pg_temp.media_assert((select content_hash=current_setting('test.media_hash') from public.safety_content_items where entity_type='review' and entity_id='a5060000-0000-4000-8000-000000000020'),'transport changed source hash');
select pg_temp.media_assert((select count(*)::text=current_setting('test.media_job_count') from public.safety_image_evaluation_jobs),'transport enqueued a provider replay');
select pg_temp.media_assert(public.safety_media_reference_v1('https://foreign.invalid/storage/v1/object/public/review-photos/x.jpg') is null,'foreign origin accepted');
select pg_temp.media_assert(public.safety_media_reference_v1('x/../other.jpg','review-photos') is null,'traversal accepted');
select pg_temp.media_assert(public.safety_media_reference_v1('https://hjgcrrzfjchzqoegcywn.supabase.co/storage/v1/object/public/review-photos/x/%2e%2e/y.jpg') is null,'encoded traversal accepted');
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select pg_temp.media_assert(public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'public review image denied');
select pg_temp.media_assert(public.safety_media_is_readable_v1('profile-photos','avatar_a5060000-0000-4000-8000-000000000002_test.jpg'),'public avatar denied');
select pg_temp.media_assert(public.safety_media_is_readable_v1('spot-photos','a5060000-0000-4000-8000-000000000010/header.jpg'),'published spot image denied');
select pg_temp.media_assert(not public.safety_media_is_readable_v1('spot-photos','a5060000-0000-4000-8000-000000000010/orphan.jpg'),'orphan image public');
select pg_temp.media_assert(not public.safety_media_is_readable_v1('chat-uploads','anything'),'private unrelated bucket accepted');
reset role;
-- Private Moment media follows the canonical privacy/block contract, not its URL.
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a5060000-0000-4000-8000-000000000002","session_id":"a5060000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
select set_config('test.media_post',(select post_id::text from public.create_social_post_v3(null,'Synthetic private media','followers','{}','{}','[{"storage_path":"a5060000-0000-4000-8000-000000000002/moment.jpg","media_type":"image"}]','a5060000-0000-4000-8000-000000000090','{}')),true);
reset role;
insert into storage.objects(bucket_id,name,owner,metadata) values('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg','a5060000-0000-4000-8000-000000000002','{}');
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a5060000-0000-4000-8000-000000000003","session_id":"a5060000-0000-4000-8000-000000000003"}',true);
set local role authenticated;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'non-follower can read followers-only image');
reset role;
insert into public.follows(follower,following) values('a5060000-0000-4000-8000-000000000003','a5060000-0000-4000-8000-000000000002');
set local role authenticated;
select pg_temp.media_assert(public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'eligible follower denied');
reset role;
update public.profiles set is_private=true where id='a5060000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'private profile visibility bypassed');
reset role;
update public.profiles set is_private=false where id='a5060000-0000-4000-8000-000000000002';
update public.safety_content_items set lifecycle_status='hidden' where entity_type='social_post' and entity_id=current_setting('test.media_post')::uuid;
set local role authenticated;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'hidden Moment still serves bytes');
reset role;
update public.safety_content_items set lifecycle_status='live' where entity_type='social_post' and entity_id=current_setting('test.media_post')::uuid;
set local role authenticated;
select pg_temp.media_assert(public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'restored Moment unavailable');
select public.block_user_v1('a5060000-0000-4000-8000-000000000002');
select pg_temp.media_assert(not public.safety_media_is_readable_v1('social-post-media','a5060000-0000-4000-8000-000000000002/moment.jpg'),'blocked author image accessible');
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
update public.safety_content_items set lifecycle_status='hidden' where entity_type='review' and entity_id='a5060000-0000-4000-8000-000000000020';
set local role anon;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'hidden review image public');
reset role;
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a5060000-0000-4000-8000-000000000002","session_id":"a5060000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
select pg_temp.media_assert(public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'author cannot privately inspect own evidence');
select pg_temp.media_assert(not has_function_privilege(current_user,'public.backyrd_consume_public_spot_photo_rate_limit_v2(text,text,integer,integer,integer)','execute'),'client can reset media quota');
select pg_temp.media_assert(not has_table_privilege(current_user,'public.safety_legacy_media_bindings_v1','select'),'client can read private provenance');
reset role;
update auth.sessions set not_after=now()-interval '1 second' where id='a5060000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'expired session retains private access');
reset role;
update auth.sessions set not_after=null where id='a5060000-0000-4000-8000-000000000002';
delete from auth.sessions where id='a5060000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'revoked session retains private access');
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
update public.safety_content_items set lifecycle_status='live' where entity_type='review' and entity_id='a5060000-0000-4000-8000-000000000020';
set local role anon;
select pg_temp.media_assert(public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'restored review image still denied');
reset role;
-- Publish through the real World authoring contract, then exercise every active
-- outer-context branch. An empty/missing baseline is a failure, not a pass.
select world_knowledge_private.set_product_admin_authoring_control_v1(0,'ON','MODERATION_MEDIA_FIXTURE');
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a5060000-0000-4000-8000-000000000001","session_id":"a5060000-0000-4000-8000-000000000001"}',true);
set local role authenticated;
select public.world_product_save_and_publish_claim_v1('a5060000-0000-4000-8000-000000000010','identity.name','KNOWN_VALUE','"Synthetic media spot"',now(),p_idempotency_key=>'moderation-media-name');
select public.world_product_save_and_publish_claim_v1('a5060000-0000-4000-8000-000000000010','location.locality','KNOWN_VALUE','"Basel"',now(),p_idempotency_key=>'moderation-media-city');
reset role;
create function pg_temp.media_context(events boolean,regional boolean) returns jsonb language sql as $$
 select public.backyrd_decision_vnext_product_context_v8('a5060000-0000-4000-8000-000000000003',repeat('a',64),'Basel',null,repeat('a',64),repeat('b',64),repeat('c',64),1,events,regional);
$$;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select public.backyrd_decision_vnext_product_activate_v1(0,repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),clock_timestamp()+interval '1 hour');
set local role service_role;
do $$declare branch record;begin
 for branch in select * from (values(false,false),(true,false),(false,true),(true,true)) v(events,regional) loop
  perform pg_temp.media_assert(exists(select 1 from jsonb_array_elements(pg_temp.media_context(branch.events,branch.regional)->'worldSnapshots') w where w#>>'{decisionProjection,spotId}'='a5060000-0000-4000-8000-000000000010'),'context positive candidate missing');
 end loop;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
-- A held venue cannot retain a public Review image through a different source.
update public.safety_content_items set lifecycle_status='hidden' where entity_type='spot' and entity_id='a5060000-0000-4000-8000-000000000010';
set local role anon;
select pg_temp.media_assert(not public.safety_media_is_readable_v1('review-photos','a5060000-0000-4000-8000-000000000020/0.jpg'),'held parent spot leaks review image');
select pg_temp.media_assert(not public.safety_media_is_readable_v1('spot-photos','a5060000-0000-4000-8000-000000000010/header.jpg'),'held spot image public');
select pg_temp.media_assert(not exists(select 1 from public.spots where id='a5060000-0000-4000-8000-000000000010'),'held spot directly readable');
select pg_temp.media_assert(not (select eligible from public.distribution_trust_filter_entities_v1('spot',array['a5060000-0000-4000-8000-000000000010'::uuid],'decision')),'normal ranking bypasses moderation');
reset role;
select set_config('request.jwt.claim.sub','a5060000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a5060000-0000-4000-8000-000000000004","session_id":"a5060000-0000-4000-8000-000000000004"}',true);
set local role authenticated;
select pg_temp.media_assert(exists(select 1 from public.spots where id='a5060000-0000-4000-8000-000000000010'),'owner cannot manage held source');
select pg_temp.media_assert(public.safety_media_is_readable_v1('spot-photos','a5060000-0000-4000-8000-000000000010/header.jpg'),'Spot owner cannot inspect Admin-uploaded held cover');
do $$begin
 begin perform public.spot_detail_product_profile_v1('a5060000-0000-4000-8000-000000000010','MOBILE');raise exception 'owner bypassed public detail hold';exception when no_data_found then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','',true);

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare branch record;begin
 for branch in select * from (values(false,false),(true,false),(false,true),(true,true)) v(events,regional) loop
  perform pg_temp.media_assert(not exists(select 1 from jsonb_array_elements(pg_temp.media_context(branch.events,branch.regional)->'worldSnapshots') w where w#>>'{decisionProjection,spotId}'='a5060000-0000-4000-8000-000000000010'),'context leaks held spot');
 end loop;
end$$;
reset role;
select pg_temp.media_assert((select 'statement_timeout=15s'=any(proconfig) from pg_proc where oid='public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)'::regprocedure),'context timeout changed');
-- Weighted quotas are atomic, cannot be reset by a denial, and preserve old callers.
set local role service_role;
select pg_temp.media_assert(public.backyrd_consume_public_spot_photo_rate_limit_v2('media-fixture','weighted',60,5,3),'first weighted request denied');
select pg_temp.media_assert(not public.backyrd_consume_public_spot_photo_rate_limit_v2('media-fixture','weighted',60,5,3),'weighted overrun allowed');
select pg_temp.media_assert(public.backyrd_consume_public_spot_photo_rate_limit_v1('media-fixture','weighted',60,5),'legacy unit four denied');
select pg_temp.media_assert(public.backyrd_consume_public_spot_photo_rate_limit_v1('media-fixture','weighted',60,5),'legacy unit five denied');
select pg_temp.media_assert(not public.backyrd_consume_public_spot_photo_rate_limit_v1('media-fixture','weighted',60,5),'legacy overrun allowed');
reset role;
rollback;
