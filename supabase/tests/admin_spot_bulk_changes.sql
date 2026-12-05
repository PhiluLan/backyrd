\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.bulk_image_matches(p_value text,p_path text) returns boolean language sql security definer set search_path=pg_catalog,public as $$
 select public.safety_media_reference_v1(p_value,'spot-photos')->>0='spot-photos' and public.safety_media_reference_v1(p_value,'spot-photos')->>1=p_path
$$;
create function pg_temp.bulk_assert(ok boolean,message text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'bulk: %',message; end if; end $$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','ba612002-0000-4000-8000-000000000001','authenticated','authenticated','bulk-admin@fixture.invalid','','{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','ba612002-0000-4000-8000-000000000002','authenticated','authenticated','bulk-user@fixture.invalid','','{}','{}',now(),now());
update public.profiles set is_admin=true where id='ba612002-0000-4000-8000-000000000001';
insert into public.spots(id,name,city,lat,lng,status,data_origin) values
('ba612002-0000-4000-8000-000000000003','Bulk fixture','Basel',47.55,7.58,'approved','REAL'),
('ba612002-0000-4000-8000-000000000004','Second bulk fixture','Basel',47.55,7.58,'approved','REAL');
select world_knowledge_private.set_product_admin_authoring_control_v1(0,'ON','BULK_TEST');
select pg_temp.bulk_assert(not has_function_privilege('anon','public.admin_apply_spot_bulk_change_v1(uuid,uuid,jsonb,jsonb)','execute'),'anon can write');
select pg_temp.bulk_assert(not has_table_privilege('authenticated','world_knowledge_private.admin_bulk_changes_v1','select'),'audit table exposed');
select pg_temp.bulk_assert((select relrowsecurity from pg_class where oid='world_knowledge_private.admin_bulk_changes_v1'::regclass),'RLS missing');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ba612002-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$ begin
 perform public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),'ba612002-0000-4000-8000-000000000003','{}','{}');raise exception 'ordinary user wrote';
 exception when insufficient_privilege then null;end $$;
do $$ begin
 insert into storage.objects(bucket_id,name,owner) values('spot-photos','bulk-placeholders/ba612002-0000-4000-8000-000000000002/ba612002-0000-4000-8000-000000000009.jpg',auth.uid());
 raise exception 'ordinary user uploaded bulk asset';
 exception when insufficient_privilege then null;end $$;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ba612002-0000-4000-8000-000000000001"}',true);
do $$ declare
 spot constant uuid:='ba612002-0000-4000-8000-000000000003';op uuid:=gen_random_uuid();d jsonb;e jsonb;r jsonb;c jsonb;old jsonb;
 begin
 d:=public.world_product_authoring_detail_v1(spot);
 e:=jsonb_build_object('claimId',null,'categoryClaimId',d#>'{answers,classification.primary_category,claimId}','manifestHash',d#>'{manifest,manifestHash}','header',null);
 c:='{"kind":"FIELD","attributeKey":"capacity.seats_indoor","knowledgeState":"KNOWN_VALUE","value":0,"validUntil":null,"mode":"MISSING"}';
 r:=public.admin_apply_spot_bulk_change_v1(op,spot,c,e);
 perform pg_temp.bulk_assert(r->>'status'='APPLIED','canonical save not applied');
 r:=public.admin_apply_spot_bulk_change_v1(op,spot,c,e);
 perform pg_temp.bulk_assert((r->>'replayed')::boolean,'retry was not idempotent');
 begin
  perform public.admin_apply_spot_bulk_change_v1(op,spot,c||'{"value":10}',e);raise exception 'changed payload accepted';
 exception when invalid_parameter_value then null;end;
 d:=public.world_product_authoring_detail_v1(spot);old:=e;
 e:=jsonb_build_object('claimId',d#>'{answers,capacity.seats_indoor,claimId}','categoryClaimId',d#>'{answers,classification.primary_category,claimId}','manifestHash',d#>'{manifest,manifestHash}','header',null);
 r:=public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c||'{"value":10}',e);
 perform pg_temp.bulk_assert(r->>'status'='SKIPPED','zero was overwritten in missing mode');
 r:=public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c||'{"value":12,"mode":"REPLACE"}',old);
 perform pg_temp.bulk_assert(r->>'status'='CONFLICT','stale preview wrote');
 begin
  perform public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c||'{"attributeKey":"identity.name","value":"Mass renamed"}',e);raise exception 'identity bulk write accepted';
 exception when invalid_parameter_value then null;end;
 r:=public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c||'{"value":12,"mode":"REPLACE"}',e);
 perform pg_temp.bulk_assert(r->>'status'='APPLIED','explicit replace failed');
 d:=public.world_product_authoring_detail_v1(spot);
 perform pg_temp.bulk_assert(d#>'{answers,capacity.seats_indoor,value}'='12'::jsonb,'readback mismatch');
 perform pg_temp.bulk_assert(d#>>'{manifest,manifestHash}' is not null,'no search publication');
 end $$;
reset role;
select pg_temp.bulk_assert((select count(*)=2 from world_knowledge_private.admin_bulk_changes_v1 where spot_id='ba612002-0000-4000-8000-000000000003'),'audit/retry count mismatch');
-- False is a concrete answer, never a missing boolean.
set local role authenticated;
do $$ declare spot constant uuid:='ba612002-0000-4000-8000-000000000003';d jsonb;e jsonb;r jsonb;begin
 perform public.world_product_save_and_publish_claim_v1(spot,'accessibility.step_free_entrance','KNOWN_FALSE','false',now(),p_idempotency_key=>'bulk-false-fixture');
 d:=public.world_product_authoring_detail_v1(spot);
 e:=jsonb_build_object('claimId',d#>'{answers,accessibility.step_free_entrance,claimId}','categoryClaimId',d#>'{answers,classification.primary_category,claimId}','manifestHash',d#>'{manifest,manifestHash}','header',null);
 r:=public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,'{"kind":"FIELD","attributeKey":"accessibility.step_free_entrance","knowledgeState":"KNOWN_TRUE","value":true,"validUntil":null,"mode":"MISSING"}',e);
 perform pg_temp.bulk_assert(r->>'status'='SKIPPED','false answer was overwritten');
end $$;
reset role;
-- A shared asset is selected without manufacturing gallery photos.
set local role authenticated;
insert into storage.objects(bucket_id,name,owner) values('spot-photos','bulk-placeholders/ba612002-0000-4000-8000-000000000001/ba612002-0000-4000-8000-000000000009.jpg',auth.uid());
do $$ declare spot uuid; d jsonb;e jsonb;r jsonb;c jsonb;begin
 foreach spot in array array['ba612002-0000-4000-8000-000000000003'::uuid,'ba612002-0000-4000-8000-000000000004'::uuid] loop
 d:=public.world_product_authoring_detail_v1(spot);
 e:=jsonb_build_object('claimId',null,'categoryClaimId',d#>'{answers,classification.primary_category,claimId}','manifestHash',d#>'{manifest,manifestHash}','header',null);
 c:='{"kind":"IMAGE","path":"bulk-placeholders/ba612002-0000-4000-8000-000000000001/ba612002-0000-4000-8000-000000000009.jpg","url":"https://untrusted.invalid/ignored","placeholder":true,"mode":"MISSING"}';
 begin
  perform public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c||'{"path":"bulk-placeholders/ba612002-0000-4000-8000-000000000002/ba612002-0000-4000-8000-000000000009.jpg"}',e);raise exception 'other actor asset accepted';
 exception when invalid_parameter_value then null;end;
 r:=public.admin_apply_spot_bulk_change_v1(gen_random_uuid(),spot,c,e);
 perform pg_temp.bulk_assert(r->>'status'='APPLIED','shared cover failed');
 perform pg_temp.bulk_assert((select pg_temp.bulk_image_matches(header_photo_path,c->>'path') from public.spots where id=spot),'untrusted URL was used or cover missing');
 end loop;
 end $$;
reset role;
select pg_temp.bulk_assert((select count(*)=2 from public.spots where pg_temp.bulk_image_matches(header_photo_path,'bulk-placeholders/ba612002-0000-4000-8000-000000000001/ba612002-0000-4000-8000-000000000009.jpg')),'shared asset was not applied to both selected Spots');
select pg_temp.bulk_assert(not exists(select 1 from public.spot_photos where spot_id='ba612002-0000-4000-8000-000000000003'),'placeholder manufactured gallery records');
rollback;
