\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.mod_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'moderation chain: %',msg;end if;end;$$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','a5050000-0000-4000-8000-000000000001','authenticated','authenticated','moderation-admin@example.invalid','','{}','{}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a5050000-0000-4000-8000-000000000002','authenticated','authenticated','moderation-author@example.invalid','','{}','{}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a5050000-0000-4000-8000-000000000003','authenticated','authenticated','moderation-viewer@example.invalid','','{}','{}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a5050000-0000-4000-8000-000000000004','authenticated','authenticated','moderation-author-two@example.invalid','','{}','{}',now(),now());
update public.profiles set is_admin=(id='a5050000-0000-4000-8000-000000000001'),is_private=false where id in ('a5050000-0000-4000-8000-000000000001','a5050000-0000-4000-8000-000000000002','a5050000-0000-4000-8000-000000000003');
insert into public.admin_users(user_id,role) values('a5050000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin) values('a5050000-0000-4000-8000-000000000010','Moderation fixture',47.55,7.59,'approved','REAL');
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000002',true);
insert into public.reviews(id,spot_id,user_id,text) values('a5050000-0000-4000-8000-000000000020','a5050000-0000-4000-8000-000000000010','a5050000-0000-4000-8000-000000000002','A synthetic experience');
insert into public.review_photos(id,review_id,url,uploaded_by) values
 ('a5050000-0000-4000-8000-000000000070','a5050000-0000-4000-8000-000000000020','https://media.example.invalid/one.jpg','a5050000-0000-4000-8000-000000000002'),
 ('a5050000-0000-4000-8000-000000000071','a5050000-0000-4000-8000-000000000020','https://media.example.invalid/two.jpg','a5050000-0000-4000-8000-000000000002');
select pg_temp.mod_assert((select cardinality(image_urls)=2 from public.safety_content_items where entity_type='review' and entity_id='a5050000-0000-4000-8000-000000000020'),'canonical Review attachments missing');
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000004',true);
insert into public.reviews(id,spot_id,user_id,text) values('a5050000-0000-4000-8000-000000000021','a5050000-0000-4000-8000-000000000010','a5050000-0000-4000-8000-000000000004','Second synthetic experience');
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000002',true);
select set_config('test.mod_item',(select id::text from public.safety_content_items where entity_type='review' and entity_id='a5050000-0000-4000-8000-000000000020'),true);
select set_config('test.mod_mirror',(select id::text from public.social_posts where review_id='a5050000-0000-4000-8000-000000000020' limit 1),true);
select pg_temp.mod_assert(nullif(current_setting('test.mod_mirror'),'') is not null,'canonical mirror missing');
insert into public.social_comments(id,post_id,user_id,body) values('a5050000-0000-4000-8000-000000000080',current_setting('test.mod_mirror')::uuid,'a5050000-0000-4000-8000-000000000002','Synthetic comment');
insert into public.review_comments(id,review_id,user_id,text) values('a5050000-0000-4000-8000-000000000081','a5050000-0000-4000-8000-000000000020','a5050000-0000-4000-8000-000000000002','Synthetic review comment');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000003',true);
select pg_temp.mod_assert(exists(select 1 from public.get_social_comments_v1(current_setting('test.mod_mirror')::uuid) where comment_id='a5050000-0000-4000-8000-000000000080'),'visible comment not readable');
reset role;
update public.safety_content_items set lifecycle_status='hidden' where entity_type in ('social_comment','review_comment') and entity_id in ('a5050000-0000-4000-8000-000000000080','a5050000-0000-4000-8000-000000000081');
set local role authenticated;
select pg_temp.mod_assert(not exists(select 1 from public.get_social_comments_v1(current_setting('test.mod_mirror')::uuid) where comment_id='a5050000-0000-4000-8000-000000000080'),'definer comments leaks moderated comment');
select pg_temp.mod_assert(not exists(select 1 from public.review_comments where id='a5050000-0000-4000-8000-000000000081'),'raw review comments leaks moderated comment');
reset role;
update public.safety_content_items set lifecycle_status='live' where entity_type in ('social_comment','review_comment') and entity_id in ('a5050000-0000-4000-8000-000000000080','a5050000-0000-4000-8000-000000000081');
-- Metadata-only Storage fixture; no real object or signed URL is created.
insert into storage.objects(bucket_id,name,owner) values('social-post-media','a5050000-0000-4000-8000-000000000002/moderation-hidden.jpg','a5050000-0000-4000-8000-000000000002');
set local role authenticated;
select pg_temp.mod_assert(not exists(select 1 from storage.objects where bucket_id='social-post-media' and name='a5050000-0000-4000-8000-000000000002/moderation-hidden.jpg'),'ordinary user can read unrelated private media');
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000001',true);
select pg_temp.mod_assert(exists(select 1 from storage.objects where bucket_id='social-post-media' and name='a5050000-0000-4000-8000-000000000002/moderation-hidden.jpg'),'Admin cannot inspect private media evidence');
reset role;
-- Immutable bytes use an actual source-owned private path. No real upload occurs.
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000002',true);
select set_config('test.media_post',(select post_id::text from public.create_social_post_v3(null,'Synthetic immutable photo','public','{}','{}','[{"storage_path":"a5050000-0000-4000-8000-000000000002/immutable.jpg","media_type":"image"}]','a5050000-0000-4000-8000-000000000090','{}')),true);
set local role authenticated;
insert into storage.objects(bucket_id,name,owner) values('social-post-media','a5050000-0000-4000-8000-000000000002/immutable.jpg','a5050000-0000-4000-8000-000000000002');
do $$declare n integer;begin
 update storage.objects set metadata='{"mimetype":"image/jpeg","size":999}' where bucket_id='social-post-media' and name='a5050000-0000-4000-8000-000000000002/immutable.jpg';
 get diagnostics n=row_count;perform pg_temp.mod_assert(n=0,'author replaced approved image bytes/metadata');
 -- Simulate the Storage API's metadata transaction on this synthetic-only key.
 -- Keep the actual RLS role and every policy enabled; never change this in production.
 perform set_config('storage.operation','storage.object.delete_many',true);
 begin delete from storage.objects where bucket_id='social-post-media' and name='a5050000-0000-4000-8000-000000000002/immutable.jpg';raise exception 'Storage direct-delete guard missing';exception when insufficient_privilege then null;end;
 perform set_config('storage.allow_delete_query','true',true);
 delete from storage.objects where bucket_id='social-post-media' and name='a5050000-0000-4000-8000-000000000002/immutable.jpg';
 get diagnostics n=row_count;perform set_config('storage.allow_delete_query','false',true);perform pg_temp.mod_assert(n=1,'author cannot delete own stored image');
 perform set_config('storage.operation','',true);
 begin insert into storage.objects(bucket_id,name,owner) values('social-post-media','a5050000-0000-4000-8000-000000000002/immutable.jpg','a5050000-0000-4000-8000-000000000002');raise exception 'old URL accepted new image bytes';exception when insufficient_privilege then null;end;
 begin perform public.safety_media_object_key_is_new_v1('social-post-media','a5050000-0000-4000-8000-000000000004/foreign.jpg');exception when others then raise exception 'key probe failed unexpectedly';end;
 perform pg_temp.mod_assert(not public.safety_media_object_key_is_new_v1('social-post-media','a5050000-0000-4000-8000-000000000004/foreign.jpg'),'key probe exposes another author namespace');
end$$;
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
select pg_temp.mod_assert(exists(select 1 from public.reviews where id='a5050000-0000-4000-8000-000000000020'),'visible review denied');
select pg_temp.mod_assert(public.backyrd_web_spot_detail_v1('a5050000-0000-4000-8000-000000000010')->'reviews' @> '[{"id":"a5050000-0000-4000-8000-000000000020"}]','Public Web positive fixture is not eligible');
reset role;
update public.profiles set first_name='Public synthetic name' where id='a5050000-0000-4000-8000-000000000004';
select pg_temp.mod_assert(exists(select 1 from public.safety_content_items where entity_type='profile' and entity_id='a5050000-0000-4000-8000-000000000004' and text_content like '%Public synthetic name%'),'public first name omitted from source evidence');
update public.safety_content_items set lifecycle_status='hidden' where entity_type='profile' and entity_id='a5050000-0000-4000-8000-000000000004';
set local role anon;
select pg_temp.mod_assert(public.backyrd_web_spot_detail_v1('a5050000-0000-4000-8000-000000000010')->'reviews' @> '[{"id":"a5050000-0000-4000-8000-000000000021","user":{"first_name":"Mitglied"}}]','definer Web leaks moderated profile identity');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000004',true);
select pg_temp.mod_assert(exists(select 1 from public.profiles where id=auth.uid()),'moderated profile owner cannot edit or appeal');
reset role;
update public.safety_content_items set lifecycle_status='live' where entity_type='profile' and entity_id='a5050000-0000-4000-8000-000000000004';
select set_config('request.jwt.claim.sub','',true);
set local role anon;
select pg_temp.mod_assert(public.backyrd_web_spot_detail_v1('a5050000-0000-4000-8000-000000000010')->'reviews' @> '[{"id":"a5050000-0000-4000-8000-000000000021","user":{"first_name":"Public synthetic name"}}]','restored public identity unavailable');

do $$begin
 begin perform public.safety_claim_evaluation_jobs_v2('text','unauthorized',1);raise exception 'anon claimed a job';exception when insufficient_privilege then null;end;
 begin perform public.safety_record_automated_evaluation_v2('a5050000-0000-4000-8000-000000000040','x','[]');raise exception 'anon recorded a verdict';exception when insufficient_privilege then null;end;
end$$;
reset role;
update public.safety_content_items set lifecycle_status='hidden' where id=current_setting('test.mod_item')::uuid;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
select pg_temp.mod_assert(not exists(select 1 from public.reviews where id='a5050000-0000-4000-8000-000000000020'),'hidden review leaks through direct REST');
select pg_temp.mod_assert(not exists(select 1 from public.review_photos where review_id='a5050000-0000-4000-8000-000000000020'),'hidden Review photo metadata leaks');
select pg_temp.mod_assert(not exists(select 1 from public.review_stats where review_id='a5050000-0000-4000-8000-000000000020'),'definer stats leaks hidden Review');
select pg_temp.mod_assert(not coalesce(public.backyrd_web_spot_detail_v1('a5050000-0000-4000-8000-000000000010')->'reviews' @> '[{"id":"a5050000-0000-4000-8000-000000000020"}]',false),'definer Public Web leaks hidden review');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000002',true);
select pg_temp.mod_assert(not ('a5050000-0000-4000-8000-000000000020'::uuid=any(public.safety_visible_entity_ids_v1('review',array['a5050000-0000-4000-8000-000000000020'::uuid]))),'hidden review eligible');
select pg_temp.mod_assert(not (current_setting('test.mod_mirror')::uuid=any(public.safety_visible_entity_ids_v1('social_post',array[current_setting('test.mod_mirror')::uuid]))),'legacy visibility loses parent Review moderation');
select pg_temp.mod_assert(not exists(select 1 from public.reviews where id='a5050000-0000-4000-8000-000000000020'),'author bypasses public moderation');
select pg_temp.mod_assert(not exists(select 1 from public.admin_user_overview_v1),'ordinary user can read Admin user overview');
select pg_temp.mod_assert(not exists(select 1 from public.social_posts where id=current_setting('test.mod_mirror')::uuid),'mirror bypasses parent moderation');
select pg_temp.mod_assert(not exists(select 1 from public.get_social_comments_v1(current_setting('test.mod_mirror')::uuid)),'comments RPC exposes hidden parent');
do $$begin
 begin perform public.safety_admin_decide_user_content_v2(current_setting('test.mod_case',true)::uuid,'hash','remove');raise exception 'ordinary user moderated';exception when insufficient_privilege then null;end;
 begin perform public.safety_admin_decide_user_content_v1('a5050000-0000-4000-8000-000000000040','remove');raise exception 'legacy client bypasses snapshot';exception when insufficient_privilege then null;end;
 begin perform public.safety_claim_evaluation_jobs_v2('image','unauthorized',1);raise exception 'ordinary user claimed a job';exception when insufficient_privilege then null;end;
end$$;
-- Even a signed-in user cannot replace someone else's moderation snapshot.
do $$begin
 begin perform public.safety_register_content_snapshot_v1('review','a5050000-0000-4000-8000-000000000020','review',p_text_content=>'forged clean text',p_image_urls=>array['http://169.254.169.254/metadata']);
 -- The author may notify, but all client supplied evidence must be ignored.
 exception when insufficient_privilege then raise exception 'author registration unexpectedly denied';end;
end$$;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000003',true);
do $$begin
 begin perform public.safety_register_content_snapshot_v1('review','a5050000-0000-4000-8000-000000000020','review');raise exception 'foreign source registration accepted';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000001',true);
select pg_temp.mod_assert(exists(select 1 from public.reviews where id='a5050000-0000-4000-8000-000000000020'),'admin cannot inspect hidden evidence');
reset role;
select pg_temp.mod_assert((select text_content not like '%forged clean text%' from public.safety_content_items where id=current_setting('test.mod_item')::uuid),'client replaced canonical moderation evidence');
update public.safety_content_items set lifecycle_status='live' where id=current_setting('test.mod_item')::uuid;
select set_config('test.mod_case',(select id::text from public.safety_cases where content_item_id=current_setting('test.mod_item')::uuid order by created_at desc limit 1),true);
select pg_temp.mod_assert(nullif(current_setting('test.mod_case'),'') is not null,'fixture case missing');
select set_config('test.mod_hash',(select content_hash from public.safety_content_items where id=current_setting('test.mod_item')::uuid),true);
set local role service_role;
do $$declare r jsonb;begin
 r:=public.safety_record_automated_evaluation_v2(current_setting('test.mod_case')::uuid,current_setting('test.mod_hash'),
  '[{"signal_type":"specialized_moderation","provider":"openai","model":"fixture","flagged":false,"categories":{"harassment":false},"scores":{"harassment":0.01}}]',
  '{"caseStatus":"decided","finalAction":"allow","category":"none","severity":0,"confidence":0.01,"reasonCodes":["NO_POLICY_VIOLATION"]}');
 perform pg_temp.mod_assert((r->>'accepted')::boolean,'bound automatic result rejected');
 perform pg_temp.mod_assert(r->>'caseStatus'='evaluating','clean text incorrectly completed pending image review');
 r:=public.safety_record_automated_evaluation_v2(current_setting('test.mod_case')::uuid,'stale-hash',
  '[{"signal_type":"local_policy","provider":"backyrd_local_policy","model":"fixture","flagged":true,"categories":{},"scores":{}}]');
 perform pg_temp.mod_assert(r->>'accepted'='false' and r->>'reason'='content_changed','stale model response accepted');
 begin perform public.safety_record_automated_evaluation_v2(current_setting('test.mod_case')::uuid,current_setting('test.mod_hash'),null);raise exception 'null evidence was accepted';exception when invalid_parameter_value then null;end;
end$$;
reset role;
insert into public.safety_cases(id,content_item_id,policy_version_id,case_status,final_action,decision_source)
 select 'a5050000-0000-4000-8000-000000000051',content_item_id,policy_version_id,'queued','allow_log','automated_shadow'
 from public.safety_cases where id=current_setting('test.mod_case')::uuid;
set local role service_role;
select public.safety_record_automated_evaluation_v2('a5050000-0000-4000-8000-000000000051',current_setting('test.mod_hash'),
 '[{"signal_type":"local_policy","provider":"backyrd_local_policy","model":"fixture","flagged":true,"categories":{"model_category":"harassment","severity":3,"reason_codes":["GERMAN_ABUSIVE_LANGUAGE"]},"scores":{}}]');
update public.safety_cases set case_status='failed' where id='a5050000-0000-4000-8000-000000000051';
select pg_temp.mod_assert((select case_status='needs_review' and final_category='harassment' and priority>=60 from public.safety_cases where id='a5050000-0000-4000-8000-000000000051'),'provider failure lost local abuse signal');
reset role;
insert into public.safety_policy_versions(id,policy_key,version,status,policy) values('a5050000-0000-4000-8000-000000000060','moderation-fixture','1','active','{}');
insert into public.safety_cases(id,content_item_id,policy_version_id,case_status,final_action,decision_source)
 values('a5050000-0000-4000-8000-000000000052',current_setting('test.mod_item')::uuid,'a5050000-0000-4000-8000-000000000060','queued','allow_log','automated_policy');
set local role service_role;
select public.safety_record_automated_evaluation_v2('a5050000-0000-4000-8000-000000000052',current_setting('test.mod_hash'),
 '[{"signal_type":"specialized_moderation","provider":"openai","model":"fixture","flagged":true,"categories":{"harassment":true},"scores":{"harassment":0.99}}]',
 '{"caseStatus":"needs_review","finalAction":"temporary_hide","category":"harassment","severity":4,"confidence":0.99,"reasonCodes":["SYNTHETIC_REVIEW_REQUIRED"]}');
reset role;
select pg_temp.mod_assert((select lifecycle_status='hidden' from public.safety_content_items where id=current_setting('test.mod_item')::uuid),'active reversible hold did not change public visibility');
update public.safety_content_items set lifecycle_status='live' where id=current_setting('test.mod_item')::uuid;
-- Simulate a crashed worker on this isolated fixture. Make no other job due.
update public.safety_text_evaluation_jobs set available_at=now()+interval '1 day';
update public.safety_text_evaluation_jobs set status='processing',locked_by='crashed-worker',locked_at=now()-interval '11 minutes',attempt_count=1,available_at=now()
 where content_item_id=current_setting('test.mod_item')::uuid and content_hash=current_setting('test.mod_hash');
select set_config('test.mod_job',(select id::text from public.safety_text_evaluation_jobs where content_item_id=current_setting('test.mod_item')::uuid and content_hash=current_setting('test.mod_hash') limit 1),true);
set local role service_role;
do $$declare r jsonb;begin
 begin perform public.safety_claim_evaluation_jobs_v2('text','worker',null);raise exception 'unbounded NULL limit accepted';exception when invalid_parameter_value then null;end;
 select value into r from public.safety_claim_evaluation_jobs_v2('text','replacement-worker',3) value where value->>'job_id'=current_setting('test.mod_job');
 perform pg_temp.mod_assert(r is not null,'crashed worker lease was not recovered');
 perform pg_temp.mod_assert(not public.safety_finish_evaluation_job_v2('text',current_setting('test.mod_job')::uuid,'crashed-worker',true),'old worker acknowledged a stolen lease');
 perform pg_temp.mod_assert(public.safety_finish_evaluation_job_v2('text',current_setting('test.mod_job')::uuid,'replacement-worker',true),'current worker could not complete its lease');
end$$;
reset role;
update public.safety_text_evaluation_jobs set status='dead_letter',attempt_count=5 where id=current_setting('test.mod_job')::uuid;
select pg_temp.mod_assert((select case_status='needs_review' from public.safety_cases where id=current_setting('test.mod_case')::uuid),'exhausted job did not reach human queue');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000001',true);
select public.safety_admin_decide_user_content_v2(current_setting('test.mod_case')::uuid,current_setting('test.mod_hash'),'remove',p_category=>'other',p_public_explanation=>'Dieser synthetische Inhalt wird überprüft.',p_internal_explanation=>'PRIVATE MODERATION NOTE');
select pg_temp.mod_assert((public.safety_admin_decide_user_content_v2(current_setting('test.mod_case')::uuid,current_setting('test.mod_hash'),'remove',p_category=>'other',p_public_explanation=>'Dieser synthetische Inhalt wird überprüft.',p_internal_explanation=>'PRIVATE MODERATION NOTE')->>'already_decided')::boolean,'human retry is not idempotent');
reset role;
select pg_temp.mod_assert(exists(select 1 from public.safety_user_notices where case_id=current_setting('test.mod_case')::uuid and notice_type='moderation_decision' and action_path='/safety-center' and body not like '%PRIVATE MODERATION NOTE%'),'no safe author notice / appeal entry point');
set local role service_role;
do $$declare r jsonb;begin
 r:=public.safety_record_automated_evaluation_v2(current_setting('test.mod_case')::uuid,current_setting('test.mod_hash'),
  '[{"signal_type":"specialized_moderation","provider":"openai","model":"fixture","flagged":false,"categories":{},"scores":{}}]',
  '{"caseStatus":"decided","finalAction":"allow","category":"none","severity":0,"confidence":0.01,"reasonCodes":["NO_POLICY_VIOLATION"]}');
 perform pg_temp.mod_assert(r->>'accepted'='false' and r->>'reason'='human_or_removed_source','late model overwrote a human decision');
end$$;
reset role;
select pg_temp.mod_assert((select lifecycle_status='removed' from public.safety_content_items where id=current_setting('test.mod_item')::uuid),'late worker restored a hidden review');
select pg_temp.mod_assert(not exists(select 1 from public.safety_account_measures where user_id='a5050000-0000-4000-8000-000000000002'),'content decisions automatically issued an account measure');
select pg_temp.mod_assert(not exists(select 1 from public.safety_account_enforcements where user_id='a5050000-0000-4000-8000-000000000002'),'content evaluation issued an account sanction');
-- A separate actual source proves correction of a false automatic decided/allow.
insert into public.safety_cases(id,content_item_id,policy_version_id,case_status,final_action,decision_source)
 select 'a5050000-0000-4000-8000-000000000050',i.id,c.policy_version_id,'decided','allow','automated_shadow'
 from public.safety_content_items i cross join public.safety_cases c
 where i.entity_type='review' and i.entity_id='a5050000-0000-4000-8000-000000000021' and c.id=current_setting('test.mod_case')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000001',true);
do $$declare hash text;begin
 -- Registry is private: obtain the hash through the same guarded Admin detail contract.
 hash:=public.safety_admin_case_detail_v1('a5050000-0000-4000-8000-000000000050')->'content'->>'content_hash';
 begin perform public.safety_admin_decide_user_content_v2('a5050000-0000-4000-8000-000000000050','stale','remove',p_category=>'harassment',p_public_explanation=>'Dieser synthetische Inhalt enthält Beschimpfungen.');raise exception 'human stale snapshot accepted';exception when serialization_failure then null;end;
 perform public.safety_admin_decide_user_content_v2('a5050000-0000-4000-8000-000000000050',hash,'temporary_hide',p_category=>'harassment',p_public_explanation=>'Dieser synthetische Inhalt enthält Beschimpfungen.');
end$$;
reset role;
select pg_temp.mod_assert((select decision_source='human' from public.safety_cases where id='a5050000-0000-4000-8000-000000000050'),'human could not correct automatic decided/allow');
-- Only the actual author may appeal; a human appeal can restore the first source.
set local role authenticated;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000003',true);
do $$begin
 begin perform public.safety_submit_appeal_v1(current_setting('test.mod_case')::uuid,'context_misunderstood','Synthetic statement');raise exception 'foreign appeal accepted';exception when raise_exception then perform pg_temp.mod_assert(sqlerrm='appeal_not_allowed_for_user','foreign appeal failed for an unrelated reason');end;
end$$;
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000002',true);
select set_config('test.mod_appeal',(public.safety_submit_appeal_v1(current_setting('test.mod_case')::uuid,'context_misunderstood','Bitte den Kontext dieser synthetischen Aussage erneut prüfen.')->>'appeal_id'),true);
select set_config('request.jwt.claim.sub','a5050000-0000-4000-8000-000000000001',true);
select public.safety_admin_decide_appeal_v2(current_setting('test.mod_appeal')::uuid,current_setting('test.mod_hash'),'overturned','Die synthetische Aussage ist nach erneuter Prüfung zulässig.','allow');
reset role;
select pg_temp.mod_assert((select lifecycle_status='live' from public.safety_content_items where id=current_setting('test.mod_item')::uuid),'human appeal did not restore the source');
select set_config('request.jwt.claim.sub','',true);
set local role anon;
select pg_temp.mod_assert(exists(select 1 from public.reviews where id='a5050000-0000-4000-8000-000000000020'),'restored review still hidden');
reset role;
rollback;
