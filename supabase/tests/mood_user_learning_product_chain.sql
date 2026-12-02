\set ON_ERROR_STOP on
begin;
-- backyrd:authorization-positive
-- backyrd:authorization-negative
-- All rows are synthetic and transaction-local in the canonical clean-boot DB.
create function pg_temp.mood_learning_assert(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'mood_learning_acceptance:%',label;end if;end$$;
select pg_temp.mood_learning_assert(
 has_function_privilege('service_role','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','EXECUTE')
 and has_function_privilege('service_role','public.backyrd_capture_event_time_evidence_v2(uuid,uuid)','EXECUTE'), 'server can use the new bounded readers');
select pg_temp.mood_learning_assert(
 not has_function_privilege('anon','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','EXECUTE')
 and not has_function_privilege('authenticated','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','EXECUTE')
 and not has_function_privilege('authenticated','public.backyrd_capture_event_time_evidence_v2(uuid,uuid)','EXECUTE')
 and not has_function_privilege('anon','public.backyrd_capture_event_time_evidence_v2(uuid,uuid)','EXECUTE'), 'clients cannot choose a personal actor or read private attribution');
select pg_temp.mood_learning_assert(
 not has_table_privilege('authenticated','public.backyrd_memory_bridge_outbox_v1','SELECT,INSERT,UPDATE,DELETE')
 and not has_table_privilege('anon','public.backyrd_memory_bridge_outbox_v1','SELECT,INSERT,UPDATE,DELETE')
 and not has_table_privilege('service_role','decision_vnext_private.product_learning_records_v1','INSERT,UPDATE,DELETE'), 'no direct application learning writes');
select pg_temp.mood_learning_assert(exists(select 1 from pg_trigger where tgname='product_learning_to_canonical_memory_v1' and tgenabled='O'), 'canonical Product-to-Memory trigger installed');
set local role authenticated;
do $$begin
 begin perform public.backyrd_capture_event_time_evidence_v2(null,null);raise exception 'client attribution unexpectedly permitted';exception when insufficient_privilege then null;end;
 begin perform public.backyrd_decision_vnext_product_context_v8(null,repeat('a',64),'Basel',null,repeat('b',64),repeat('c',64),repeat('d',64),1,false,false);raise exception 'client context unexpectedly permitted';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
select pg_temp.mood_learning_assert(public.backyrd_capture_event_time_evidence_v2(null,null)->>'attributionDisposition'='SPOT_ID_MISSING','missing optional evidence remains unknown');
reset role;

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('00000000-0000-0000-0000-000000000000','e0100000-0000-4000-8000-000000000001','authenticated','authenticated','mood-learning@fixture.invalid','','{}','{}',now(),now());
insert into public.profiles(id) values('e0100000-0000-4000-8000-000000000001') on conflict do nothing;
insert into public.consent_purposes(key,title_de,description_de,category,legal_basis,requires_consent,is_required,default_enabled,sort_order,is_active)
values('personalized_recommendations','Personalized','fixture','personalization','consent',true,false,false,1,true) on conflict(key) do nothing;
insert into public.user_consents(user_id,purpose_key,status,granted_at,source)
values('e0100000-0000-4000-8000-000000000001','personalized_recommendations','granted',now(),'system_migration');
insert into public.spots(id,name,lat,lng,status,city,data_origin)
values('e0200000-0000-4000-8000-000000000001','Isolated Mood Learning Spot',47.0,7.0,'approved','Basel','REAL');
update public.backyrd_memory_bridge_settings_v1 set enabled=true where singleton;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temporary table mood_learning_ledger as select jsonb_build_object(
 'response',jsonb_build_object('decisionId','decision-mood-opaque','interpretation',jsonb_build_object('dateTime',jsonb_build_object('dayPhase','EVENING','localDate','2026-12-05'),'group',jsonb_build_object('companionType','FAMILY'))),
 'envelope',jsonb_build_object('bindings',jsonb_build_object('contextHash',repeat('4',64))))::text bytes;
insert into decision_vnext_private.product_idempotency_records_v1(
 scope_version,purpose,auth_user_id,subject_digest,idempotency_key_digest,payload_hash,response_contract_version,release_hash,artifact_hash,source_set_hash,generation,response_envelope_bytes,response_hash,expires_at)
select 'backyrd.decision-vnext.product-idempotency-scope@1.0','PRODUCT_DECISION_VNEXT_EVALUATION','e0100000-0000-4000-8000-000000000001',repeat('3',64),repeat('5',64),repeat('6',64),'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,bytes,encode(extensions.digest(convert_to(bytes,'UTF8'),'sha256'),'hex'),clock_timestamp()+interval '1 hour' from mood_learning_ledger;
create temporary table mood_learning_event as select jsonb_build_object('subjectBindingHash',repeat('3',64),'decisionId','decision-mood-opaque','contextBindingHash',repeat('4',64),'spotId','e0200000-0000-4000-8000-000000000001') body;
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation)
select 'e0100000-0000-4000-8000-000000000001','candidate_opened','mood-open-1','mood-open-1',clock_timestamp(),body::text,body,encode(extensions.digest(convert_to(body::text,'UTF8'),'sha256'),'hex'),repeat('a',64),repeat('b',64),repeat('c',64),1 from mood_learning_event;
-- Replays do not trigger another canonical event.
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation)
select user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation from decision_vnext_private.product_learning_records_v1 where event_id='mood-open-1' on conflict(user_id,event_id) do nothing;
select pg_temp.mood_learning_assert((select count(*)=1 from public.backyrd_memory_bridge_outbox_v1 where user_id='e0100000-0000-4000-8000-000000000001' and source_id='product-vnext:mood-open-1'),'actual Product record enters canonical outbox exactly once');
select pg_temp.mood_learning_assert((select decision_id is null and session_id='decision-mood-opaque' and canonical_event_type='spot_opened' and source_metadata#>>'{evidenceEnvelope,momentSignature,daypart}'='evening' and source_metadata#>>'{evidenceEnvelope,momentSignature,audience}'='family' from public.backyrd_memory_bridge_outbox_v1 where source_id='product-vnext:mood-open-1'),'opaque Decision identity and minimized sealed context preserved');
select public.backyrd_memory_bridge_process_v1(10);
select pg_temp.mood_learning_assert((select count(*)=1 from public.backyrd_memory_events_v1 where user_id='e0100000-0000-4000-8000-000000000001' and event_type='spot_opened' and session_id='decision-mood-opaque'),'real canonical processor persists the event');
select pg_temp.mood_learning_assert((select count(*)=1 from public.backyrd_memory_event_evidence_envelopes_v1 where user_id='e0100000-0000-4000-8000-000000000001' and moment_signature->>'audience'='family'),'real canonical processor pins the evidence');
update public.user_consents set status='withdrawn',withdrawn_at=now() where user_id='e0100000-0000-4000-8000-000000000001' and purpose_key='personalized_recommendations';
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation)
select 'e0100000-0000-4000-8000-000000000001','candidate_opened','mood-open-after-withdrawal','mood-open-after-withdrawal',clock_timestamp(),body::text,body,encode(extensions.digest(convert_to(body::text,'UTF8'),'sha256'),'hex'),repeat('a',64),repeat('b',64),repeat('c',64),1 from mood_learning_event;
select pg_temp.mood_learning_assert(not exists(select 1 from public.backyrd_memory_bridge_outbox_v1 where user_id='e0100000-0000-4000-8000-000000000001'),'withdrawal purges and suppresses personal queued learning');
select pg_temp.mood_learning_assert(not exists(select 1 from public.backyrd_memory_events_v1 where user_id='e0100000-0000-4000-8000-000000000001'),'withdrawal removes personal memory');
rollback;
