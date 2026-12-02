\set ON_ERROR_STOP on
begin;
create function pg_temp.cm_assert(ok boolean,message text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'current admin metrics: %',message; end if; end $$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','ac612002-0000-4000-8000-000000000001','authenticated','authenticated','cm-admin@fixture.invalid','','{}','{}',now()-interval '1 hour',now()),
('00000000-0000-0000-0000-000000000000','ac612002-0000-4000-8000-000000000002','authenticated','authenticated','cm-user@fixture.invalid','','{}','{}',now()-interval '1 hour',now());
update public.profiles set is_admin=true where id='ac612002-0000-4000-8000-000000000001';
insert into public.consent_purposes(key,title_de,description_de,category,legal_basis,requires_consent,is_required,default_enabled,sort_order,is_active)
values('optional_product_analytics','Optionale Produktanalyse','Synthetic current metrics test','analytics','consent',true,false,false,100,true) on conflict(key) do nothing;
insert into public.user_consents(user_id,purpose_key,status,granted_at,source)
values('ac612002-0000-4000-8000-000000000002','optional_product_analytics','granted',now(),'system_migration');
insert into public.spots(id,name,city,status,owner_id,lat,lng) values('ac612002-0000-4000-8000-000000000003','Current metrics fixture','Basel','approved','ac612002-0000-4000-8000-000000000002',47.56,7.59);
insert into public.decision_sessions(id,user_id,city) values('ac612002-0000-4000-8000-000000000004','ac612002-0000-4000-8000-000000000002','Basel');
-- The vNext UUID deliberately has no legacy session. The existing bridge must
-- still create consent-bound metrics, keeping the legacy FK and privacy guard.
insert into public.analytics_events(user_id,event_name,spot_id,decision_id,occurred_at) values
('ac612002-0000-4000-8000-000000000002','decision_spot_opened','ac612002-0000-4000-8000-000000000003','ac612002-0000-4000-8000-000000000004',now()),
('ac612002-0000-4000-8000-000000000002','spot_phone_clicked','ac612002-0000-4000-8000-000000000003',null,now());
insert into decision_vnext_private.product_idempotency_records_v1(scope_version,purpose,auth_user_id,subject_digest,idempotency_key_digest,payload_hash,response_contract_version,release_hash,artifact_hash,source_set_hash,generation,response_envelope_bytes,response_hash,created_at,expires_at)
select 'backyrd.decision-vnext.product-idempotency-scope@1.0','PRODUCT_DECISION_VNEXT_EVALUATION',actor,repeat(subject,64),repeat(subject,64),repeat('e',64),'backyrd.decision-vnext.product-response@1.0',repeat('b',64),repeat('c',64),repeat('d',64),1,
 jsonb_build_object('response',jsonb_build_object('status','AVAILABLE','decisionId',decision,'candidates',jsonb_build_array(jsonb_build_object('spotId','ac612002-0000-4000-8000-000000000003'))))::text,repeat('f',64),now(),now()+interval '1 hour'
from (values('ac612002-0000-4000-8000-000000000002'::uuid,'a','ac612002-0000-4000-8000-000000000005'),('ac612002-0000-4000-8000-000000000001'::uuid,'f','ac612002-0000-4000-8000-000000000006')) fixture(actor,subject,decision);
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation)
select 'ac612002-0000-4000-8000-000000000002','candidate_opened',name,name,now(),value::text,value,repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),1
from (values('cm-open-1'),('cm-open-2')) fixture(name)
cross join lateral(select '{"decisionId":"ac612002-0000-4000-8000-000000000005","spotId":"ac612002-0000-4000-8000-000000000003"}'::jsonb value) payload;
do $test$ begin
 perform pg_temp.cm_assert((select count(*)=1 from public.analytics_events where user_id='ac612002-0000-4000-8000-000000000002' and event_name='decision_vnext_completed' and decision_id is null and properties->>'product_decision_id'='ac612002-0000-4000-8000-000000000005'),'current completion bridge failed on legacy FK');
 perform pg_temp.cm_assert((select count(*)=1 from public.analytics_events where user_id='ac612002-0000-4000-8000-000000000002' and event_name='decision_vnext_candidate_opened' and decision_id is null),'open bridge lost idempotency');
 perform pg_temp.cm_assert(not exists(select 1 from public.analytics_events where user_id='ac612002-0000-4000-8000-000000000001' and event_name='decision_vnext_completed'),'bridge bypassed analytics consent');
 perform pg_temp.cm_assert(exists(select 1 from pg_constraint where conrelid='public.analytics_events'::regclass and conname='analytics_events_decision_id_fkey'),'legacy reference constraint removed');
end $test$;

-- backyrd:authorization-negative
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ac612002-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $test$ declare call text; denied boolean; begin
 foreach call in array array[
 $call$public.admin_growth_intelligence_v2(now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.admin_spots_intelligence_v1(now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.admin_users_intelligence_v1(now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.admin_user_detail_intelligence_v1('ac612002-0000-4000-8000-000000000002',now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.admin_partners_intelligence_v1(now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.admin_spot_detail_intelligence_v1('ac612002-0000-4000-8000-000000000003',now()-interval '1 day',now()+interval '1 minute')$call$,
 $call$public.backyrd_admin_user_intelligence_cockpit_list_v1()$call$,
 $call$public.backyrd_admin_user_intelligence_cockpit_detail_v1('ac612002-0000-4000-8000-000000000002')$call$
 ] loop
   denied:=false;
   begin execute 'select '||call; exception when insufficient_privilege then denied:=true; end;
   if not denied then raise exception 'ordinary user read admin metrics: %',call; end if;
 end loop;
end $test$;
reset role;

-- backyrd:authorization-positive
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ac612002-0000-4000-8000-000000000001"}',true);
set local role authenticated;
do $test$ declare r jsonb; begin
 r:=public.admin_growth_intelligence_v2(now()-interval '1 day',now()+interval '1 minute');
 perform pg_temp.cm_assert(r#>>'{coverage,historicalCompleteness}'='FORWARD_ONLY_NO_RETROSPECTIVE_COMPLETENESS','repaired measurement claims complete history');
 r:=public.admin_spots_intelligence_v1(now()-interval '1 day',now()+interval '1 minute',10,0,'Current metrics fixture');
 perform pg_temp.cm_assert((r#>>'{spots,0,views}')::int=1 and (r#>>'{spots,0,decision_opens}')::int=1,'spot list mixes legacy counts');
 r:=public.admin_users_intelligence_v1(now()-interval '1 day',now()+interval '1 minute',10,0,'cm-user@fixture.invalid');
 perform pg_temp.cm_assert(r->>'metricsVersion'='current-product@1.0','missing current source marker');
 perform pg_temp.cm_assert((r#>>'{users,0,decisions}')::int=1,'user count includes legacy decisions or loses vNext');
 r:=public.admin_users_intelligence_v1(now()-interval '1 day',now()+interval '1 minute',10,0,'cm-admin@fixture.invalid');
 perform pg_temp.cm_assert(r#>'{users,0,decisions}'='null'::jsonb,'missing consent became zero usage');
 r:=public.admin_user_detail_intelligence_v1('ac612002-0000-4000-8000-000000000002',now()-interval '1 day',now()+interval '1 minute');
 perform pg_temp.cm_assert((r#>>'{metrics,decisions}')::int=1,'detail decision count wrong');
 perform pg_temp.cm_assert((r#>>'{metrics,spot_opens}')::int=1,'contact clicks/legacy opens counted as current views');
 perform pg_temp.cm_assert(not exists(select 1 from jsonb_array_elements(r->'timeline') e where e->>'name'='decision_spot_opened'),'legacy timeline silently mixed with current');
 r:=public.admin_spot_detail_intelligence_v1('ac612002-0000-4000-8000-000000000003',now()-interval '1 day',now()+interval '1 minute');
 perform pg_temp.cm_assert((r#>>'{metrics,views}')::int=1 and (r#>>'{metrics,decision_opens}')::int=1,'spot views/open source wrong');
 perform pg_temp.cm_assert(r#>'{metrics,ctr}'='null'::jsonb and r#>'{metrics,decision_impressions}'='null'::jsonb,'unknown denominator became zero CTR');
 perform pg_temp.cm_assert((r#>>'{daily,0,views}')::int=1 and r#>>'{daily,0,day}' is not null,'daily chart counts all events or lacks day');
 r:=public.admin_partners_intelligence_v1(now()-interval '1 day',now()+interval '1 minute',10,'Current metrics fixture');
 perform pg_temp.cm_assert((r#>>'{partners,0,decision_opens}')::int=1 and r#>'{partners,0,decision_ctr}'='null'::jsonb,'partner metrics still legacy');
 r:=public.backyrd_admin_user_intelligence_cockpit_list_v1('cm-user@fixture.invalid',10,0);
 perform pg_temp.cm_assert((r#>>'{users,0,decision_count}')::int=1,'IQ list not bound to retained learning references');
 r:=public.backyrd_admin_user_intelligence_cockpit_detail_v1('ac612002-0000-4000-8000-000000000002');
 perform pg_temp.cm_assert((r#>>'{totals,decisions_total}')::int=1 and r#>>'{decisions,0,final_disposition,source}'='PRODUCT_LEARNING','IQ detail contains old sessions');
 perform pg_temp.cm_assert(r#>'{decisions,0,current_intent}'='{}'::jsonb and r#>'{decisions,0,completed_at}'='null'::jsonb and r#>'{decisions,0,directly_attributed_changes}'='null'::jsonb,'learning reference invents interpretation, success or attribution');
 begin
  perform public.admin_users_intelligence_v1(now()-interval '371 days',now());
  raise exception 'unbounded report accepted';
 exception when invalid_parameter_value then null; end;
end $test$;
reset role;
do $test$ declare f record; begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('admin_growth_intelligence_v2','admin_spots_intelligence_v1','admin_users_intelligence_v1','admin_user_detail_intelligence_v1','admin_partners_intelligence_v1','admin_spot_detail_intelligence_v1','backyrd_admin_user_intelligence_cockpit_list_v1','backyrd_admin_user_intelligence_cockpit_detail_v1') loop
  perform pg_temp.cm_assert(not has_function_privilege('anon',f.oid,'EXECUTE'),'anonymous admin RPC permission');
  perform pg_temp.cm_assert(position('public.decision_sessions' in pg_get_functiondef(f.oid))=0,'current report reads legacy sessions');
 end loop;
end $test$;
rollback;
