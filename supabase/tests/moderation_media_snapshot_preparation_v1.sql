\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
-- Synthetic transactional acceptance only; no HTTP/provider calls or live data.
begin;
create function pg_temp.snap_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'media snapshot preparation: %',msg;end if;end$$;
create function pg_temp.snap_actor(p_id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',p_id::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_id,'role','authenticated','session_id',p_id)::text,true);
end$$;
select vault.update_secret(id,'https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url','Synthetic snapshot origin') from vault.secrets where name='backyrd_project_url';
select vault.create_secret('https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url') where not exists(select 1 from vault.secrets where name='backyrd_project_url');
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select '00000000-0000-0000-0000-000000000000',('a5090000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','snapshot-'||n||'@example.invalid','','{}','{}',now(),now() from generate_series(1,2)n;
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users where id::text like 'a5090000-%';
update public.profiles set is_admin=(id='a5090000-0000-4000-8000-000000000001'),is_private=false where id::text like 'a5090000-%';
insert into public.admin_users(user_id,role) values('a5090000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin) values('a5090000-0000-4000-8000-000000000010','Snapshot fixture',47.55,7.59,'approved','REAL');
select pg_temp.snap_actor('a5090000-0000-4000-8000-000000000002');
update public.profiles set first_name='Aktueller Vorname',avatar_url='avatar_a5090000-0000-4000-8000-000000000002_fixture.jpg' where id='a5090000-0000-4000-8000-000000000002';
insert into public.reviews(id,spot_id,user_id,text,mood_a,photo_path) values('a5090000-0000-4000-8000-000000000020','a5090000-0000-4000-8000-000000000010','a5090000-0000-4000-8000-000000000002','Unveränderter synthetischer Besuch','Gemütlich','a5090000-0000-4000-8000-000000000020/0.jpg');
insert into public.review_photos(review_id,url,uploaded_by) values('a5090000-0000-4000-8000-000000000020','a5090000-0000-4000-8000-000000000020/0.jpg','a5090000-0000-4000-8000-000000000002');
-- Model historical capture formats without altering the current source content.
update public.safety_content_items set text_content='Historischer Profilstand' where entity_type='profile' and entity_id='a5090000-0000-4000-8000-000000000002';
update public.safety_content_items set text_content='Historischer Reviewstand ohne Mood' where entity_type='review' and entity_id='a5090000-0000-4000-8000-000000000020';
select set_config('test.snap.profile_hash',(select content_hash from public.safety_content_items where entity_type='profile' and entity_id='a5090000-0000-4000-8000-000000000002'),true);
select set_config('test.snap.review_hash',(select content_hash from public.safety_content_items where entity_type='review' and entity_id='a5090000-0000-4000-8000-000000000020'),true);
select set_config('test.snap.profile_case',(select c.id::text from public.safety_cases c join public.safety_content_items i on i.id=c.content_item_id where i.entity_type='profile' and i.entity_id='a5090000-0000-4000-8000-000000000002' order by c.created_at desc limit 1),true);
select pg_temp.snap_actor('a5090000-0000-4000-8000-000000000001');
select public.safety_admin_decide_user_content_v2(current_setting('test.snap.profile_case')::uuid,current_setting('test.snap.profile_hash'),'temporary_hide',p_category=>'other',p_public_explanation=>'Synthetischer Beleg bleibt bis zur menschlichen Prüfung zurückgehalten.');
update public.backyrd_embedding_jobs_v1 set status='done',reason='snapshot-preparation-fixture' where spot_id='a5090000-0000-4000-8000-000000000010';
select set_config('test.snap.embedding',(select to_jsonb(j)::text from public.backyrd_embedding_jobs_v1 j where spot_id='a5090000-0000-4000-8000-000000000010'),true);
select set_config('test.snap.jobs',((select count(*) from public.safety_text_evaluation_jobs)+(select count(*) from public.safety_image_evaluation_jobs))::text,true);
select set_config('test.snap.events',(select count(*)::text from public.safety_decision_events),true);
select set_config('test.snap.profile_source',(select to_jsonb(p)-'updated_at' from public.profiles p where id='a5090000-0000-4000-8000-000000000002')::text,true);
select set_config('test.snap.mirror',(select p.id::text from public.social_posts p where p.review_id='a5090000-0000-4000-8000-000000000020' limit 1),true);
select set_config('test.snap.mirror_source',(select (to_jsonb(p)-'updated_at')::text from public.social_posts p where p.id=current_setting('test.snap.mirror')::uuid),true);
-- Real JSON before/after pairs cover the pre-cutover raw -> alias transition.
do $$declare before_row jsonb;after_row jsonb;v_key text;begin
 select to_jsonb(p) into before_row from public.profiles p where id='a5090000-0000-4000-8000-000000000002';
 before_row:=jsonb_set(before_row,'{avatar_url}','"avatar_a5090000-0000-4000-8000-000000000002_fixture.jpg"');
 after_row:=jsonb_set(before_row,'{avatar_url}',to_jsonb(public.safety_protected_media_url_v1(before_row->>'avatar_url','profile-photos')));
 perform pg_temp.snap_assert(public.safety_media_transport_only_update_v1('profiles',before_row,after_row),'raw alias not recognized');
 foreach v_key in array array['first_name','display_name','username','bio','interests','personality','id','is_private'] loop
  perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('profiles',before_row,jsonb_set(after_row,array[v_key],to_jsonb('changed'::text))),'a real profile field was ignored: '||v_key);
 end loop;
 perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('profiles',before_row,after_row||'{"future_source_field":true}'),'future source fields silently ignored');
 perform pg_temp.snap_assert(not public.safety_media_transport_reference_equal_v1(before_row->>'avatar_url',public.safety_protected_media_url_v1(before_row->>'avatar_url','spot-photos'),'profile-photos'),'bucket forgery treated as transport');
 perform pg_temp.snap_assert(not public.safety_media_transport_reference_equal_v1(before_row->>'avatar_url','https://foreign.invalid/photo.jpg','profile-photos'),'foreign media treated as transport');
end$$;
-- Collector precedence and parent/order metadata are semantic, not transport.
do $$declare b jsonb;n jsonb;begin
 b:=jsonb_build_object('id','a5090000-0000-4000-8000-000000000031','post_id','a5090000-0000-4000-8000-000000000030','storage_path','actor/photo.jpg','public_url','https://old.invalid/display.jpg','sort_order',0);
 n:=jsonb_set(b,'{public_url}',to_jsonb('https://new.invalid/display.jpg'::text));
 perform pg_temp.snap_assert(public.safety_media_transport_only_update_v1('social_post_media',b,n),'authoritative storage_path ignored');
 perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('social_post_media',b,jsonb_set(n,'{storage_path}','"actor/changed.jpg"')),'changed source path ignored');
 perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('social_post_media',b,jsonb_set(n,'{sort_order}','1')),'image ordering ignored');
 perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('social_post_media',b,jsonb_set(n,'{post_id}','"different-parent"')),'parent reassignment ignored');
 b:=jsonb_set(jsonb_set(b,'{storage_path}','null'),'{public_url}','"actor/photo.jpg"');
 n:=jsonb_set(b,'{public_url}',to_jsonb(public.safety_protected_media_url_v1('actor/photo.jpg','social-post-media')));
 perform pg_temp.snap_assert(public.safety_media_transport_only_update_v1('social_post_media',b,n),'public_url fallback alias not recognized');
 perform pg_temp.snap_assert(not public.safety_media_transport_only_update_v1('social_post_media',b,jsonb_set(n,'{public_url}','null')),'media removal ignored');
end$$;
-- The actual source UPDATE paths must preserve the historical evidence and hold.
select pg_temp.snap_actor('a5090000-0000-4000-8000-000000000002');
update public.profiles set avatar_url=public.safety_original_media_reference_v1(avatar_url) where id='a5090000-0000-4000-8000-000000000002';
update public.reviews set photo_path=public.safety_original_media_reference_v1(photo_path) where id='a5090000-0000-4000-8000-000000000020';
update public.review_photos set url=public.safety_original_media_reference_v1(url) where review_id='a5090000-0000-4000-8000-000000000020';
select pg_temp.snap_assert((select content_hash=current_setting('test.snap.profile_hash') and lifecycle_status='hidden' from public.safety_content_items where entity_type='profile' and entity_id='a5090000-0000-4000-8000-000000000002'),'profile transport changed old evidence or lifted human hold');
select pg_temp.snap_assert((select content_hash=current_setting('test.snap.review_hash') from public.safety_content_items where entity_type='review' and entity_id='a5090000-0000-4000-8000-000000000020'),'review transport refreshed historical content');
select pg_temp.snap_assert((select (to_jsonb(p)-'updated_at')::text=current_setting('test.snap.profile_source') from public.profiles p where id='a5090000-0000-4000-8000-000000000002'),'profile content changed');
select pg_temp.snap_assert((select (to_jsonb(p)-'updated_at')::text=current_setting('test.snap.mirror_source') from public.social_posts p where p.id=current_setting('test.snap.mirror')::uuid),'transport rewrote mirror caption or metadata');
select pg_temp.snap_assert(((select count(*) from public.safety_text_evaluation_jobs)+(select count(*) from public.safety_image_evaluation_jobs))::text=current_setting('test.snap.jobs'),'transport scheduled provider work');
select pg_temp.snap_assert((select count(*)::text=current_setting('test.snap.events') from public.safety_decision_events),'transport replaced a human decision');
select pg_temp.snap_assert((select to_jsonb(j)::text=current_setting('test.snap.embedding') from public.backyrd_embedding_jobs_v1 j where spot_id='a5090000-0000-4000-8000-000000000010'),'transport replayed embedding work');
-- Genuine edits still capture the actual name/Mood, keeping a prior hold sticky.
update public.profiles set first_name='Neuer tatsächlicher Vorname' where id='a5090000-0000-4000-8000-000000000002';
select pg_temp.snap_assert((select content_hash<>current_setting('test.snap.profile_hash') and text_content like '%Neuer tatsächlicher Vorname%' and lifecycle_status='hidden' from public.safety_content_items where entity_type='profile' and entity_id='a5090000-0000-4000-8000-000000000002'),'actual profile edit bypassed capture or lifted hold');
update public.reviews set text='Tatsächlich geänderter synthetischer Besuch' where id='a5090000-0000-4000-8000-000000000020';
select pg_temp.snap_assert((select content_hash<>current_setting('test.snap.review_hash') and text_content like '%Tatsächlich geänderter%' and text_content like '%Gemütlich%' from public.safety_content_items where entity_type='review' and entity_id='a5090000-0000-4000-8000-000000000020'),'real Review edit or Mood was ignored');
select pg_temp.snap_assert((select caption like '%Tatsächlich geänderter%' from public.social_posts where id=current_setting('test.snap.mirror')::uuid),'real Review edit no longer updates its mirror');
-- The comparison cannot be called as a client-side moderation bypass.
select pg_temp.snap_assert(not has_function_privilege('anon','public.safety_media_transport_only_update_v1(text,jsonb,jsonb)','execute') and not has_function_privilege('authenticated','public.safety_media_transport_only_update_v1(text,jsonb,jsonb)','execute'),'private transport helper exposed');
select pg_temp.snap_assert(not has_function_privilege('authenticated','public.safety_media_transport_reference_equal_v1(text,text,text)','execute'),'private reference helper exposed');
rollback;
