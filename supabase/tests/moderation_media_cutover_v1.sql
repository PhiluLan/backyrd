\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
-- Transaction-local metadata only: no object bytes, external providers or live users.
begin;
create function pg_temp.cut_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'media cutover: %',msg;end if;end$$;
create function pg_temp.cut_actor(p_id uuid,p_role text default 'authenticated') returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',coalesce(p_id::text,''),true);
 perform set_config('request.jwt.claim.role',p_role,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_id,'role',p_role,'session_id',p_id)::text,true);
end$$;
select vault.update_secret(id,'https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url','Synthetic cutover origin') from vault.secrets where name='backyrd_project_url';
select vault.create_secret('https://hjgcrrzfjchzqoegcywn.supabase.co','backyrd_project_url') where not exists(select 1 from vault.secrets where name='backyrd_project_url');
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select '00000000-0000-0000-0000-000000000000',('a5080000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','cutover-'||n||'@example.invalid','','{}','{}',now(),now() from generate_series(1,4)n;
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users where id::text like 'a5080000-%';
update public.profiles set is_admin=(id='a5080000-0000-4000-8000-000000000001'),is_private=false where id::text like 'a5080000-%';
insert into public.admin_users(user_id,role) values('a5080000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin,owner_id) values
 ('a5080000-0000-4000-8000-000000000010','Cutover first spot',47.55,7.59,'approved','REAL','a5080000-0000-4000-8000-000000000004'),
 ('a5080000-0000-4000-8000-000000000011','Cutover second spot',47.56,7.60,'approved','REAL','a5080000-0000-4000-8000-000000000004');
insert into storage.objects(bucket_id,name,owner,metadata) values
 ('spot-photos','historical-review-cutover.jpg',null,'{"mimetype":"image/jpeg","size":64}'),
 ('spot-photos','header-cutover-shared.jpg','a5080000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg","size":64}'),
 ('spot-photos','header-cutover-delete.jpg','a5080000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg","size":64}'),
 ('profile-photos','avatar_a5080000-0000-4000-8000-000000000002_cutover.jpg','a5080000-0000-4000-8000-000000000002','{"mimetype":"image/jpeg","size":64}');
-- Only a privileged fixture may reproduce the historical, NULL-owner binding.
insert into public.safety_legacy_media_bindings_v1(entity_type,entity_id,bucket_id,object_path) values('review','a5080000-0000-4000-8000-000000000020','spot-photos','historical-review-cutover.jpg');
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000002');
insert into public.reviews(id,spot_id,user_id,text,photo_path) values('a5080000-0000-4000-8000-000000000020','a5080000-0000-4000-8000-000000000010','a5080000-0000-4000-8000-000000000002','Synthetic historical review','historical-review-cutover.jpg');
select set_config('test.cut.item',(select id::text from public.safety_content_items where entity_type='review' and entity_id='a5080000-0000-4000-8000-000000000020'),true);
select set_config('test.cut.hash',(select content_hash from public.safety_content_items where id=current_setting('test.cut.item')::uuid),true);
select set_config('test.cut.case',(select id::text from public.safety_cases where content_item_id=current_setting('test.cut.item')::uuid order by created_at desc limit 1),true);
select set_config('test.cut.jobs',(select count(*)::text from public.safety_image_evaluation_jobs),true);
select pg_temp.cut_assert((select public.safety_original_media_reference_v1(photo_path)='historical-review-cutover.jpg' and public.safety_media_reference_v1(photo_path,'review-photos')->>0='spot-photos' from public.reviews where id='a5080000-0000-4000-8000-000000000020'),'legacy source lost its real bucket or original reference');
update public.reviews set photo_path=public.safety_protected_media_url_v1(photo_path,'spot-photos') where id='a5080000-0000-4000-8000-000000000020';
select pg_temp.cut_assert((select content_hash=current_setting('test.cut.hash') from public.safety_content_items where id=current_setting('test.cut.item')::uuid),'transport changed the model snapshot');
select pg_temp.cut_assert((select count(*)::text=current_setting('test.cut.jobs') from public.safety_image_evaluation_jobs),'transport replayed provider work');
select pg_temp.cut_assert((select bool_and(not public) from storage.buckets where id in ('profile-photos','review-photos','spot-photos','social-post-media')),'protected bucket remains public');
-- A valid alias cannot smuggle a viewer capability into a stored source.
do $$declare v_url text;begin
 v_url:=public.safety_protected_media_url_v1('avatar_a5080000-0000-4000-8000-000000000002_cutover.jpg','profile-photos')||'&cap=synthetic';
 update public.profiles set avatar_url=v_url where id='a5080000-0000-4000-8000-000000000002';
 perform pg_temp.cut_assert((select position('&cap=' in avatar_url)=0 from public.profiles where id='a5080000-0000-4000-8000-000000000002'),'viewer capability persisted');
 update public.profiles set avatar_url=replace(v_url,'https://hjgcrrzfjchzqoegcywn.supabase.co','HTTPS://HJGCRRZFJCHZQOEGCYWN.SUPABASE.CO') where id='a5080000-0000-4000-8000-000000000002';
 perform pg_temp.cut_assert((select position('&cap=' in avatar_url)=0 and avatar_url like 'https://hjgcrrzfjchzqoegcywn.supabase.co/functions/v1/content-media?ref=%' from public.profiles where id='a5080000-0000-4000-8000-000000000002'),'case variant persisted a viewer capability');
 perform pg_temp.cut_assert(public.safety_media_reference_v1(split_part(v_url,'&cap=',1)||'&cap='||repeat('a',8192)) is not null,'bounded private capability rejected');
 perform pg_temp.cut_assert(public.safety_media_reference_v1(split_part(v_url,'&cap=',1)||'&cap='||repeat('a',8193)) is null,'oversized private capability accepted');
 perform pg_temp.cut_assert(public.safety_media_reference_v1(v_url||'&cap=other') is null,'duplicate capability accepted');
 begin update public.profiles set avatar_url=v_url||'&cap=other' where id='a5080000-0000-4000-8000-000000000002';raise exception 'invalid private transport persisted';exception when invalid_parameter_value then perform pg_temp.cut_assert(sqlerrm='protected_media_reference_invalid','wrong malformed-transport denial');end;

end$$;
-- Unqualified keys retain their domain bucket even in an otherwise valid alias.
do $$declare v_payload text;v_url text;begin
 v_payload:=rtrim(translate(replace(encode(convert_to(jsonb_build_array('spot-photos','avatar_a5080000-0000-4000-8000-000000000002_cutover.jpg','avatar_a5080000-0000-4000-8000-000000000002_cutover.jpg')::text,'UTF8'),'base64'),E'\n',''),'+/','-_'),'=');
 v_url:='https://hjgcrrzfjchzqoegcywn.supabase.co/functions/v1/content-media?ref='||v_payload;
 update public.profiles set avatar_url=v_url where id='a5080000-0000-4000-8000-000000000002';
 perform pg_temp.cut_assert((select public.safety_media_reference_v1(avatar_url,'profile-photos')->>0='profile-photos' from public.profiles where id='a5080000-0000-4000-8000-000000000002'),'alias changed the physical bucket without changing its original evidence');
end$$;
select pg_temp.cut_actor(null,'anon');set local role anon;
select pg_temp.cut_assert(public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'public legacy review image unavailable through gateway authorization');
select pg_temp.cut_assert(not has_function_privilege(current_user,'public.safety_legacy_media_evidence_v1(uuid,text)','execute'),'anonymous private evidence RPC');
select pg_temp.cut_assert(not exists(select 1 from storage.objects where bucket_id='spot-photos'),'raw anonymous Storage read remains possible');
reset role;
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000003');set local role authenticated;
do $$begin
 begin perform public.safety_legacy_media_evidence_v1(current_setting('test.cut.item')::uuid,current_setting('test.cut.hash'));raise exception 'ordinary viewer read private evidence';exception when insufficient_privilege then null;end;
 perform pg_temp.cut_assert(not has_table_privilege(current_user,'public.safety_legacy_media_bindings_v1','insert'),'client can invent provenance');
 perform pg_temp.cut_assert(not has_function_privilege(current_user,'public.governance_write_audit_v1(text,uuid,text,text,text,uuid,text,text,jsonb,jsonb,jsonb)','execute'),'client can forge a private deletion record');
end$$;
reset role;
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001');set local role authenticated;
select pg_temp.cut_assert(jsonb_array_length(public.safety_legacy_media_evidence_v1(current_setting('test.cut.item')::uuid,current_setting('test.cut.hash'))->'bindings')=1,'Admin cannot resolve exact legacy evidence');
do $$begin
 begin perform public.safety_legacy_media_evidence_v1(current_setting('test.cut.item')::uuid,repeat('0',64));raise exception 'stale evidence hash accepted';exception when serialization_failure then null;end;
end$$;
-- Exercise the actual human decision path, not a fabricated automatic verdict.
select public.safety_admin_decide_user_content_v2(current_setting('test.cut.case')::uuid,current_setting('test.cut.hash'),'temporary_hide','harassment',1,0.9,'Synthetischer Inhalt wird menschlich geprüft.','Transaction-local acceptance','{HUMAN_REVIEW}');
select pg_temp.cut_assert(public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'Admin lost held evidence');
select set_config('storage.operation','storage.object.sign',true);
select pg_temp.cut_assert(not exists(select 1 from storage.objects where bucket_id in ('profile-photos','review-photos','spot-photos','social-post-media')),'Admin can mint non-revocable client Storage URLs');
reset role;
select pg_temp.cut_actor(null,'anon');set local role anon;
select pg_temp.cut_assert(not public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'held legacy image remains public');
reset role;
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000002');set local role authenticated;
select pg_temp.cut_assert(public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'legacy author lost private appeal evidence');
select set_config('storage.operation','storage.object.upload',true);
insert into storage.objects(bucket_id,name,owner,owner_id,metadata) values('profile-photos','avatar_a5080000-0000-4000-8000-000000000002_second.jpg','a5080000-0000-4000-8000-000000000002','a5080000-0000-4000-8000-000000000002','{"mimetype":"image/jpeg","size":64}') returning name;
select set_config('storage.operation','storage.object.get_authenticated',true);
select pg_temp.cut_assert(exists(select 1 from storage.objects where name='avatar_a5080000-0000-4000-8000-000000000002_second.jpg'),'legitimate authenticated upload/read failed');
select set_config('storage.operation','storage.object.sign',true);
select pg_temp.cut_assert(not exists(select 1 from storage.objects where name='avatar_a5080000-0000-4000-8000-000000000002_second.jpg'),'ordinary owner can mint raw signed URLs');
reset role;
update auth.sessions set not_after=now()-interval '1 second' where user_id='a5080000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.cut_assert(not public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'expired author session can access evidence');
reset role;
update auth.sessions set not_after=null where user_id='a5080000-0000-4000-8000-000000000002';
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000002');set local role authenticated;
select set_config('test.cut.appeal',(public.safety_submit_appeal_v1(current_setting('test.cut.case')::uuid,'context_misunderstood','Bitte den Kontext dieses synthetischen Bildbelegs erneut prüfen.')->>'appeal_id'),true);
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001');
select public.safety_admin_decide_appeal_v2(current_setting('test.cut.appeal')::uuid,current_setting('test.cut.hash'),'overturned','Synthetischer Inhalt wurde nach menschlicher Einspruchsprüfung freigegeben.','allow');
reset role;
select pg_temp.cut_actor(null,'anon');set local role anon;
select pg_temp.cut_assert(public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'human reversal did not restore gateway availability');
reset role;
-- Shared placeholders are compared by immutable object, not URL spelling.
insert into public.spot_photos(spot_id,url,uploaded_by) values('a5080000-0000-4000-8000-000000000010','header-cutover-shared.jpg','a5080000-0000-4000-8000-000000000001');
update public.spots set header_photo_path='https://hjgcrrzfjchzqoegcywn.supabase.co/storage/v1/object/public/spot-photos/header-cutover-shared.jpg' where id='a5080000-0000-4000-8000-000000000011';
select pg_temp.cut_actor(null,'anon');set local role anon;
select pg_temp.cut_assert(exists(select 1 from public.spot_photos where spot_id='a5080000-0000-4000-8000-000000000010'),'public Gallery permission boundary fails before source visibility evaluation');
select pg_temp.cut_assert(not has_function_privilege(current_user,'public.safety_stable_entity_uuid_v1(text,text)','execute'),'Gallery fix exposed the private UUID helper');
reset role;
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001','service_role');set local role service_role;
do $$begin
 begin perform public.backyrd_admin_prepare_spot_photo_delete_v1((select id from public.spot_photos where spot_id='a5080000-0000-4000-8000-000000000010'),'a5080000-0000-4000-8000-000000000010','a5080000-0000-4000-8000-000000000001','a5080000-0000-4000-8000-000000000030','header-cutover-shared.jpg');raise exception 'shared header asset could be deleted';exception when check_violation then perform pg_temp.cut_assert(sqlerrm='photo_storage_object_has_multiple_references','wrong shared-photo denial');end;
end$$;
reset role;
-- Prepare in one source representation, finalize after the alias is normalized.
insert into public.spot_photos(spot_id,url,uploaded_by) values('a5080000-0000-4000-8000-000000000011','header-cutover-delete.jpg','a5080000-0000-4000-8000-000000000001');
update public.spots set header_photo_path='header-cutover-delete.jpg' where id='a5080000-0000-4000-8000-000000000011';
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001','service_role');set local role service_role;
select set_config('test.cut.delete',(public.backyrd_admin_prepare_spot_photo_delete_v1((select id from public.spot_photos where spot_id='a5080000-0000-4000-8000-000000000011'),'a5080000-0000-4000-8000-000000000011','a5080000-0000-4000-8000-000000000001','a5080000-0000-4000-8000-000000000031','header-cutover-delete.jpg')->>'deletionId'),true);
reset role;
do $$begin
 begin update public.spots set header_photo_path='header-cutover-delete.jpg' where id='a5080000-0000-4000-8000-000000000010';raise exception 'new reference attached during pending deletion';exception when check_violation then perform pg_temp.cut_assert(sqlerrm='photo_storage_object_deletion_pending','wrong in-flight deletion guard');end;
end$$;
do $$declare v_payload text;v_url text;begin
 v_payload:=rtrim(translate(replace(encode(convert_to(jsonb_build_array('review-photos','header-cutover-delete.jpg','header-cutover-delete.jpg')::text,'UTF8'),'base64'),E'\n',''),'+/','-_'),'=');
 v_url:='https://hjgcrrzfjchzqoegcywn.supabase.co/functions/v1/content-media?ref='||v_payload;
 begin update public.spots set header_photo_path=v_url where id='a5080000-0000-4000-8000-000000000010';raise exception 'forged alias bypassed pending deletion';exception when check_violation then perform pg_temp.cut_assert(sqlerrm='photo_storage_object_deletion_pending','wrong forged-alias deletion guard');end;
end$$;
update public.spot_photos set url=public.safety_protected_media_url_v1(url,'spot-photos') where spot_id='a5080000-0000-4000-8000-000000000011';
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001','service_role');set local role service_role;
select pg_temp.cut_assert((public.backyrd_admin_finalize_spot_photo_delete_v1(current_setting('test.cut.delete')::uuid,'a5080000-0000-4000-8000-000000000001','DELETED')->>'dbDeleted')::boolean,'alias-safe finalize failed');
reset role;
select pg_temp.cut_assert((select header_photo_path is null from public.spots where id='a5080000-0000-4000-8000-000000000011'),'same-image header was not cleared');
-- Hard source deletion keeps the existing restricted audit, not public provenance.
-- A second genuine source of the same historical image proves that a human
-- image hold cannot be bypassed through the first, still-live Review.
insert into public.safety_legacy_media_bindings_v1(entity_type,entity_id,bucket_id,object_path) values('review','a5080000-0000-4000-8000-000000000021','spot-photos','historical-review-cutover.jpg');
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000002');
insert into public.reviews(id,spot_id,user_id,text,photo_path) values('a5080000-0000-4000-8000-000000000021','a5080000-0000-4000-8000-000000000011','a5080000-0000-4000-8000-000000000002','Synthetic second historical review','historical-review-cutover.jpg');
select set_config('test.cut.item',(select id::text from public.safety_content_items where entity_type='review' and entity_id='a5080000-0000-4000-8000-000000000021'),true);
select set_config('test.cut.hash',(select content_hash from public.safety_content_items where id=current_setting('test.cut.item')::uuid),true);
select set_config('test.cut.case',(select id::text from public.safety_cases where content_item_id=current_setting('test.cut.item')::uuid order by created_at desc limit 1),true);
select pg_temp.cut_actor('a5080000-0000-4000-8000-000000000001');set local role authenticated;
select public.safety_admin_decide_user_content_v2(current_setting('test.cut.case')::uuid,current_setting('test.cut.hash'),'remove','harassment',1,0.9,'Synthetischer Inhalt wird nach menschlicher Prüfung entfernt.','Transaction-local acceptance','{HUMAN_REVIEW}');
select public.admin_remove_community_content_v1('review','a5080000-0000-4000-8000-000000000021','Synthetische Löschprüfung mit erhaltenem privaten Beleg.');
select pg_temp.cut_assert(jsonb_array_length(public.safety_legacy_media_evidence_v1(current_setting('test.cut.item')::uuid,current_setting('test.cut.hash'))->'bindings')=1,'private audited evidence vanished on source deletion');
reset role;
select pg_temp.cut_assert(not exists(select 1 from public.safety_legacy_media_bindings_v1 where entity_type='review' and entity_id='a5080000-0000-4000-8000-000000000021'),'public compatibility binding survived source deletion');
select pg_temp.cut_actor(null,'anon');set local role anon;
select pg_temp.cut_assert(not public.safety_media_is_readable_v1('spot-photos','historical-review-cutover.jpg'),'deleted review image public');
reset role;
rollback;
