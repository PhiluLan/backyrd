\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.beta_assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'beta feedback: %',label; end if; end $$;
create function pg_temp.beta_actor(actor uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
end $$;
insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('13000000-0000-4000-8000-000000000001','authenticated','authenticated','beta-feedback-admin@invalid','',now(),now()),
 ('13000000-0000-4000-8000-000000000002','authenticated','authenticated','beta-feedback-user@invalid','',now(),now()),
 ('13000000-0000-4000-8000-000000000003','authenticated','authenticated','beta-feedback-other@invalid','',now(),now());
update public.profiles set is_admin=true where id='13000000-0000-4000-8000-000000000001';
insert into public.admin_users(user_id,role) values('13000000-0000-4000-8000-000000000001','super_admin');
insert into public.user_consents(user_id,purpose_key,status,granted_at) values
 ('13000000-0000-4000-8000-000000000002','decision_feedback_history','granted',now()),
 ('13000000-0000-4000-8000-000000000003','decision_feedback_history','granted',now());
insert into public.product_decision_feedback_snapshots_v1(decision_id,user_id,snapshot,expires_at) values
 ('beta-own','13000000-0000-4000-8000-000000000002','{"version":1,"query":"Mit em Zug nach Zug","meaning":{},"reference":{},"interpretation":{"targetCity":"Zug"},"candidates":[]}',now()+interval '1 day'),
 ('beta-other','13000000-0000-4000-8000-000000000003','{"version":1,"query":"Private other request","candidates":[]}',now()+interval '1 day'),
 ('beta-expired','13000000-0000-4000-8000-000000000002','{"version":1,"query":"Expired","candidates":[]}',now()-interval '1 day');
select pg_temp.beta_assert(not has_table_privilege('authenticated','public.product_decision_feedback_snapshots_v1','SELECT,INSERT,UPDATE,DELETE'),'snapshot direct access denied');
select pg_temp.beta_assert(not has_table_privilege('authenticated','public.product_feedback_learning_reviews_v1','SELECT,INSERT,UPDATE,DELETE'),'review audit direct access denied');
select pg_temp.beta_assert(not has_table_privilege('service_role','public.product_feedback_learning_reviews_v1','INSERT,UPDATE,DELETE'),'service cannot forge review audit directly');
select pg_temp.beta_assert(not has_table_privilege('service_role','public.product_decision_feedback_snapshots_v1','INSERT,UPDATE,DELETE'),'service captures only through controlled commit RPC');
select pg_temp.beta_assert(not has_function_privilege('authenticated','public.export_product_feedback_learning_v1(uuid[])','EXECUTE'),'client export denied');
select pg_temp.beta_assert(not has_function_privilege('authenticated','public.export_product_feedback_account_data_v1(uuid)','EXECUTE'),'client cannot impersonate account export worker');
select pg_temp.beta_assert(not has_function_privilege('anon','public.my_product_decision_feedback_history_v1(timestamptz,text,text)','EXECUTE'),'anonymous history denied');
select pg_temp.beta_assert(not has_function_privilege('authenticated','public.backyrd_decision_vnext_product_idempotency_commit_v2(text,uuid,text,text,text,text,text,text,text,bigint,text,text,integer,jsonb)','EXECUTE'),'client capture denied');
-- Exercise the real server commit, including a visible unranked provisional
-- candidate and a replay with a different proposed snapshot. All local/rolled back.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select public.backyrd_decision_vnext_product_activate_v1(0,repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),clock_timestamp()+interval '1 hour');
do $$ declare v_bytes text; v_hash text; v_result jsonb; v_snapshot jsonb;
begin
  v_bytes := '{"response":{"contractVersion":"backyrd.decision-vnext.product-response@1.0","status":"AVAILABLE","decisionId":"beta-capture","candidates":[{"spotId":"provisional","rank":null,"presentation":{"name":"Possible café"}},{"spotId":"hidden","rank":null,"presentation":{"name":"Hidden candidate"}}]}}';
  v_hash := encode(extensions.digest(convert_to(v_bytes,'UTF8'),'sha256'),'hex');
  v_snapshot := '{"query":"Café in Zug","meaning":{},"reference":{"now":"2026-11-30T10:00:00Z","timezone":"Europe/Zurich"},"visibleCandidateIds":["provisional"],"projectionVersion":"backyrd.mobile-feedback-projection@1"}';
  v_result := public.backyrd_decision_vnext_product_idempotency_commit_v2('PRODUCT_DECISION_VNEXT_EVALUATION',
    '13000000-0000-4000-8000-000000000003',repeat('1',64),repeat('2',64),repeat('3',64),
    'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,v_bytes,v_hash,3600,v_snapshot);
  perform pg_temp.beta_assert(v_result->>'status'='CREATED','v2 commits atomically');
  perform public.backyrd_decision_vnext_product_idempotency_commit_v2('PRODUCT_DECISION_VNEXT_EVALUATION',
    '13000000-0000-4000-8000-000000000001',repeat('5',64),repeat('6',64),repeat('3',64),
    'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,v_bytes,v_hash,3600,v_snapshot);
  perform pg_temp.beta_assert(not exists(select 1 from public.product_decision_feedback_snapshots_v1 where user_id='13000000-0000-4000-8000-000000000001'),'ordinary Decision succeeds without raw history capture before opt-in');

  perform pg_temp.beta_assert((select snapshot#>>'{candidates,0,spotId}'='provisional' and jsonb_array_length(snapshot->'candidates')=1
    from public.product_decision_feedback_snapshots_v1 where decision_id='beta-capture'),'visible provisional captured, hidden retrieval excluded');
  v_result := public.backyrd_decision_vnext_product_idempotency_commit_v2('PRODUCT_DECISION_VNEXT_EVALUATION',
    '13000000-0000-4000-8000-000000000003',repeat('1',64),repeat('2',64),repeat('3',64),
    'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,v_bytes,v_hash,3600,
    jsonb_set(v_snapshot,'{query}','"Changed on replay"'));
  perform pg_temp.beta_assert(v_result->>'status'='REPLAYED','v2 replay remains compatible');
  perform pg_temp.beta_assert((select snapshot->>'query'='Café in Zug' from public.product_decision_feedback_snapshots_v1 where decision_id='beta-capture'),'replay preserves original query');
  begin
    perform public.backyrd_decision_vnext_product_idempotency_commit_v2('PRODUCT_DECISION_VNEXT_EVALUATION',
      '13000000-0000-4000-8000-000000000003',repeat('1',64),repeat('4',64),repeat('3',64),
      'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,v_bytes,v_hash,3600,
      jsonb_set(v_snapshot,'{visibleCandidateIds}','["invented"]'));
    raise exception 'invented projection accepted';
  exception when invalid_parameter_value then null; end;
end $$;
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000002');
select pg_temp.beta_assert(jsonb_array_length(public.my_product_decision_feedback_history_v1()->'rows')=1,'own unexpired history only');
select pg_temp.beta_assert(public.my_product_decision_feedback_history_v1()->'rows'->0->>'decision_id'='beta-own','no cross-account history');
select public.submit_product_decision_correction_v1('beta-own','almost','understanding','Zug ist der Ort','Ort Zug, keine Fahrt',false);
do $$ begin
 begin perform public.submit_product_decision_correction_v1('beta-other','almost','understanding','','',false); raise exception 'other accepted'; exception when insufficient_privilege then null; end;
 begin perform public.submit_product_decision_correction_v1('beta-expired','almost','understanding','','',false); raise exception 'expired accepted'; exception when insufficient_privilege then null; end;
 begin perform public.submit_product_decision_correction_v1('beta-own','almost','understanding','','',true); raise exception 'no consent accepted'; exception when insufficient_privilege then null; end;
 begin perform public.admin_product_feedback_learning_detail_v1(gen_random_uuid()); raise exception 'ordinary admin accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into public.user_consents(user_id,purpose_key,status,granted_at) values('13000000-0000-4000-8000-000000000002','model_improvement','granted',now());
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000002');
select public.submit_product_decision_correction_v1('beta-own','almost','understanding','Bitte Ort korrigieren','Zug',true) as beta_id \gset
reset role;
-- Fixed ID keeps assertions independent of psql variable interpolation in DO blocks.
update public.product_feedback_v1 set id='23000000-0000-4000-8000-000000000001' where id=:'beta_id';
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000001');
select pg_temp.beta_assert((public.admin_product_feedback_learning_detail_v1('23000000-0000-4000-8000-000000000001')->>'consent_active')::boolean,'admin sees active consent');
select public.admin_review_product_feedback_learning_v1('23000000-0000-4000-8000-000000000001',0,'approved',
 '{"query":"Restaurant in Zug","reference":{"now":"2026-11-30T10:00:00Z","timezone":"Europe/Zurich"},"target":{},"scenario_group":"zug-place","semantics_reviewed":true,"privacy_reviewed":true}','Reviewed fixture; final exporter must still validate the model schema.');
do $$ begin
 begin perform public.admin_review_product_feedback_learning_v1('23000000-0000-4000-8000-000000000001',0,'rejected',null,'stale'); raise exception 'stale review accepted'; exception when serialization_failure then null; end;
end $$;
select pg_temp.beta_assert(public.admin_product_feedback_detail_v1('23000000-0000-4000-8000-000000000001')#>>'{feedback,message}'='Bitte Ort korrigieren','original user input preserved');
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_temp.beta_assert(jsonb_array_length(public.export_product_feedback_learning_v1(array['23000000-0000-4000-8000-000000000001'::uuid]))=1,'service eligible export');
select pg_temp.beta_assert(jsonb_array_length(public.export_product_feedback_account_data_v1('13000000-0000-4000-8000-000000000002')->'snapshots')=1,'account export includes only own unexpired snapshots');
select pg_temp.beta_assert(public.export_product_feedback_account_data_v1('13000000-0000-4000-8000-000000000002')::text not like '%Private other request%','account export excludes other account');
select pg_temp.beta_assert(public.export_product_feedback_account_data_v1('13000000-0000-4000-8000-000000000002')::text !~ '"(internal_note|training_package|actor_id|issue_ref)"','account export excludes privileged review fields');
update public.product_feedback_v1 set training_package=jsonb_set(training_package,'{query}','"Unreviewed edit"') where id='23000000-0000-4000-8000-000000000001';
select pg_temp.beta_assert(public.export_product_feedback_learning_v1(array['23000000-0000-4000-8000-000000000001'::uuid])='[]','unreviewed target mutation cannot reuse old approval');
update public.product_feedback_v1 set training_package=jsonb_set(training_package,'{query}','"Restaurant in Zug"') where id='23000000-0000-4000-8000-000000000001';
reset role;
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000003');
do $$ begin
 begin perform public.withdraw_product_feedback_training_v1('23000000-0000-4000-8000-000000000001'); raise exception 'other withdrawal accepted'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000002');
select public.withdraw_product_feedback_training_v1('23000000-0000-4000-8000-000000000001');
reset role;
select pg_temp.beta_assert((select training_package is null and not training_allowed and training_revision=2 from public.product_feedback_v1 where id='23000000-0000-4000-8000-000000000001'),'individual withdrawal purges pending package');
-- A later grant cannot resurrect the old permission. Global changes also purge.
update public.product_feedback_v1 set training_allowed=true,training_package='{}',training_disposition='approved' where id='23000000-0000-4000-8000-000000000001';
update public.user_consents set status='withdrawn',withdrawn_at=now() where user_id='13000000-0000-4000-8000-000000000002' and purpose_key='model_improvement';
select pg_temp.beta_assert((select training_package is null and not training_allowed from public.product_feedback_v1 where id='23000000-0000-4000-8000-000000000001'),'global withdrawal clears packages');
update public.user_consents set status='granted',withdrawn_at=null,granted_at=now() where user_id='13000000-0000-4000-8000-000000000002' and purpose_key='model_improvement';
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_temp.beta_assert(public.export_product_feedback_learning_v1(array['23000000-0000-4000-8000-000000000001'::uuid])='[]','withdrawn cases never resurrect on regrant');
reset role;
-- Idempotency records have a shorter lifetime than history. Reusing the text
-- decision ID after snapshot deletion must not rebind old feedback to new data.
delete from public.product_decision_feedback_snapshots_v1 where decision_id='beta-own' and user_id='13000000-0000-4000-8000-000000000002';
insert into public.product_decision_feedback_snapshots_v1(decision_id,user_id,snapshot) values
 ('beta-own','13000000-0000-4000-8000-000000000002','{"version":1,"query":"A different new request","candidates":[]}');
update public.product_feedback_v1 set training_allowed=true,training_disposition='approved',training_package='{}' where id='23000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000002');
select pg_temp.beta_assert(public.my_product_decision_feedback_history_v1()->'rows'->0->'feedback'='[]','new snapshot never displays old feedback');
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_temp.beta_assert(public.export_product_feedback_learning_v1(array['23000000-0000-4000-8000-000000000001'::uuid])='[]','old approval cannot bind to a replacement snapshot');
reset role;
set local role authenticated;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000002');
select public.set_my_consent_v1('decision_feedback_history',false,null,'mobile','beta-test','de-CH');
select pg_temp.beta_assert(public.my_product_decision_feedback_history_v1()->>'history_enabled'='false','history withdrawal is reflected by the server');
select public.set_my_consent_v1('decision_feedback_history',true,null,'mobile','beta-test','de-CH');
select pg_temp.beta_assert(public.my_product_decision_feedback_history_v1()->'rows'='[]','history regrant cannot resurrect deleted searches');
reset role;
select pg_temp.beta_assert(not exists(select 1 from public.product_decision_feedback_snapshots_v1 where user_id='13000000-0000-4000-8000-000000000002'),'history withdrawal physically removes raw snapshots');
select pg_temp.beta_assert((select not training_allowed and training_package is null from public.product_feedback_v1 where id='23000000-0000-4000-8000-000000000001'),'history withdrawal clears outstanding training packages');
-- Real consent writes produced immutable audit events. They can be erased only
-- through the existing due, uncancelled Privacy Admin account-erasure flow.
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000001');
do $$ begin
  begin delete from public.consent_events where user_id='13000000-0000-4000-8000-000000000002'; raise exception 'ordinary audit deletion accepted'; exception when insufficient_privilege then null; end;
  begin update public.consent_events set source='web' where user_id='13000000-0000-4000-8000-000000000002'; raise exception 'audit mutation accepted'; exception when insufficient_privilege then null; end;
end $$;
insert into public.data_rights_requests(id,user_id,request_type,status,scheduled_for)
 values('33000000-0000-4000-8000-000000000001','13000000-0000-4000-8000-000000000002','account_deletion','scheduled',clock_timestamp()+interval '1 day');
do $$ begin
  begin perform public.admin_erase_account_data_v1('33000000-0000-4000-8000-000000000001'); raise exception 'early erasure accepted'; exception when insufficient_privilege then null; end;
end $$;
update public.data_rights_requests set scheduled_for=clock_timestamp()-interval '1 hour' where id='33000000-0000-4000-8000-000000000001';
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000003');
do $$ begin
  begin perform public.admin_erase_account_data_v1('33000000-0000-4000-8000-000000000001'); raise exception 'ordinary user erasure accepted'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.beta_actor('13000000-0000-4000-8000-000000000001');
update public.data_rights_requests set status='cancelled',cancelled_at=clock_timestamp() where id='33000000-0000-4000-8000-000000000001';
do $$ begin
  begin perform public.admin_erase_account_data_v1('33000000-0000-4000-8000-000000000001'); raise exception 'cancelled erasure accepted'; exception when insufficient_privilege then null; end;
end $$;
update public.data_rights_requests set status='scheduled',cancelled_at=null where id='33000000-0000-4000-8000-000000000001';
select public.admin_erase_account_data_v1('33000000-0000-4000-8000-000000000001');
select pg_temp.beta_assert(not exists(select 1 from public.consent_events where user_id='13000000-0000-4000-8000-000000000002'),'canonical account erasure removes own consent audit');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select set_config('request.jwt.claim.role','service_role',true);
delete from auth.users where id='13000000-0000-4000-8000-000000000002';
select pg_temp.beta_assert(not exists(select 1 from public.product_decision_feedback_snapshots_v1 where user_id='13000000-0000-4000-8000-000000000002'),'account deletion clears snapshots');
select pg_temp.beta_assert(not exists(select 1 from public.product_feedback_learning_reviews_v1 where feedback_id='23000000-0000-4000-8000-000000000001'),'account deletion clears audit linkage');
rollback;
