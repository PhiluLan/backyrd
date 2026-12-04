\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.removal_assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'admin content removal: %',message; end if; end $$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','a4040000-0000-4000-8000-000000000001','authenticated','authenticated','removal-admin@example.invalid','','{}','{}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a4040000-0000-4000-8000-000000000002','authenticated','authenticated','removal-user@example.invalid','','{}','{}',now(),now());
update public.profiles set is_admin=true where id='a4040000-0000-4000-8000-000000000001';
insert into public.admin_users(user_id,role) values('a4040000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin) values('a4040000-0000-4000-8000-000000000010','Removal fixture',47.55,7.59,'approved','REAL');
select set_config('request.jwt.claim.sub','a4040000-0000-4000-8000-000000000002',true);
insert into public.reviews(id,spot_id,user_id,text) values('a4040000-0000-4000-8000-000000000020','a4040000-0000-4000-8000-000000000010','a4040000-0000-4000-8000-000000000002','Original experience');
-- Use the canonical auto-created mirror, plus an independent Moment.
insert into public.social_posts(id,user_id,spot_id,caption,status,visibility) values
 ('a4040000-0000-4000-8000-000000000030','a4040000-0000-4000-8000-000000000002','a4040000-0000-4000-8000-000000000010','Independent moment','published','public');
select pg_temp.removal_assert(exists(select 1 from public.social_posts where review_id='a4040000-0000-4000-8000-000000000020'),'review fixture has no mirror');

set local role anon;
do $$begin
 begin perform public.admin_remove_community_content_v1('review','a4040000-0000-4000-8000-000000000020','Administrative cleanup'); raise exception 'anonymous removal accepted'; exception when insufficient_privilege then null; end;
 begin perform public.admin_moment_content_list_v1(); raise exception 'anonymous content listing accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','a4040000-0000-4000-8000-000000000002',true);
do $$begin
 begin perform public.admin_remove_community_content_v1('moment','a4040000-0000-4000-8000-000000000030','Administrative cleanup'); raise exception 'ordinary user removal accepted'; exception when insufficient_privilege then null; end;
 begin perform public.admin_moment_content_list_v1(); raise exception 'ordinary user admin listing accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','a4040000-0000-4000-8000-000000000001',true);
do $$declare result jsonb;again jsonb;begin
 begin perform public.admin_remove_community_content_v1('review','a4040000-0000-4000-8000-000000000020','short'); raise exception 'missing reason accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.admin_remove_community_content_v1('profile','a4040000-0000-4000-8000-000000000002','Administrative cleanup'); raise exception 'unsupported entity accepted'; exception when invalid_parameter_value then null; end;
 result:=public.admin_moment_content_list_v1('Independent','published',0,20);
 perform pg_temp.removal_assert(jsonb_array_length(result->'items')=1 and (result->>'total')::int=1,'content search is not exhaustive and filtered');
 result:=public.admin_remove_community_content_v1('review','a4040000-0000-4000-8000-000000000020','Duplicate test experience');
 again:=public.admin_remove_community_content_v1('review','a4040000-0000-4000-8000-000000000020','Duplicate test experience');
 perform pg_temp.removal_assert(result->>'id'='a4040000-0000-4000-8000-000000000020' and result->>'status'='removed','wrong response identity');
 perform pg_temp.removal_assert(result->>'audit_id'=again->>'audit_id' and (again->>'already_removed')::boolean,'retry is not idempotent');
 perform public.admin_remove_community_content_v1('moment','a4040000-0000-4000-8000-000000000030','Administrative test cleanup');
end $$;
reset role;
select pg_temp.removal_assert(not exists(select 1 from public.reviews where id='a4040000-0000-4000-8000-000000000020'),'review remains readable');
select pg_temp.removal_assert(not exists(select 1 from public.social_posts where review_id='a4040000-0000-4000-8000-000000000020' and status<>'deleted'),'mirrored moment remains visible');
select pg_temp.removal_assert((select status='deleted' from public.social_posts where id='a4040000-0000-4000-8000-000000000030'),'independent moment remains visible');
select pg_temp.removal_assert((select count(*)=1 from public.governance_audit_events where event_key='admin_content_delete_v1:review:a4040000-0000-4000-8000-000000000020' and actor_user_id='a4040000-0000-4000-8000-000000000001' and reason='Duplicate test experience' and old_value->'review'->>'text'='Original experience'),'missing immutable human audit / recovery evidence');
select pg_temp.removal_assert((select count(*)=1 from public.safety_user_notices where user_id='a4040000-0000-4000-8000-000000000002' and metadata->>'source'='admin_content_delete' and metadata->>'kind'='review' and metadata->>'entity_id'='a4040000-0000-4000-8000-000000000020' and body like '%hello@backyrd.ch%' and body not like '%Duplicate test experience%'),'missing private author contact / duplicate Review notice');
select pg_temp.removal_assert((select count(*)=2 from public.safety_user_notices where user_id='a4040000-0000-4000-8000-000000000002' and metadata->>'source'='admin_content_delete'),'mirror removal sent a redundant notification');
select pg_temp.removal_assert(not exists(select 1 from public.safety_account_enforcements where user_id='a4040000-0000-4000-8000-000000000002'),'deletion automatically sanctioned the author');
-- The author's existing own-row permission and mirror endpoints cannot resurrect removal.
set local role authenticated;
select set_config('request.jwt.claim.sub','a4040000-0000-4000-8000-000000000002',true);
do $$begin
 begin update public.social_posts set status='published' where id='a4040000-0000-4000-8000-000000000030'; exception when insufficient_privilege then null; end;
 begin insert into public.reviews(id,spot_id,user_id,text) values('a4040000-0000-4000-8000-000000000020','a4040000-0000-4000-8000-000000000010','a4040000-0000-4000-8000-000000000002','Reused removed identity'); raise exception 'review UUID reuse resurrected content'; exception when insufficient_privilege then null; end;
 perform pg_temp.removal_assert(public.get_social_post_v1('a4040000-0000-4000-8000-000000000030') is null,'deleted moment still returned by consumer detail');
end $$;
reset role;
rollback;
