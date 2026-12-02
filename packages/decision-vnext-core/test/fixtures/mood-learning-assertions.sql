select set_config('request.jwt.claim.role','service_role',true);
select set_config('test.context','{"status":"ACTIVE","consent":{"state":"GRANTED"},"snapshot":{"snapshotId":"base","snapshotHash":"old","nodes":[{"concept":"vibe.cozy"}],"directSpot":[{"state":"EXCLUDED"}]},"worldSnapshots":[{"decisionProjection":{"spotId":"10000000-0000-4000-8000-000000000001"}}]}',true);
insert into public.test_consent values('11111111-1111-4111-a111-111111111111',true);
insert into public.favorites values('11111111-1111-4111-a111-111111111111','10000000-0000-4000-8000-000000000001'),('22222222-2222-4222-a222-222222222222','10000000-0000-4000-8000-000000000002');
insert into public.backyrd_mood_concepts_v1(concept_key,active) values('mood.cozy',true),('mood.quiet',true),('mood.loud',false);
insert into public.backyrd_spot_mood_profile_v1 values
 ('10000000-0000-4000-8000-000000000001','mood.cozy',0.8,4,5,now()),
 ('10000000-0000-4000-8000-000000000001','mood.quiet',1,2,2,now()),
 ('10000000-0000-4000-8000-000000000001','mood.loud',1,4,4,now()),
 ('10000000-0000-4000-8000-000000000002','mood.cozy',1,4,4,now());
create function public.test_context(events boolean default false,regional boolean default false) returns jsonb language sql as $$select public.backyrd_decision_vnext_product_context_v8('11111111-1111-4111-a111-111111111111','subject','Basel',null,'release','artifact','source',1,events,regional)$$;
update public.backyrd_mood_concepts_v1 set canonical_label=concept_key;
insert into public.backyrd_mood_aliases_v1 values('mood.cozy','heimelig',true),('mood.cozy','gesperrt',true);
insert into public.backyrd_mood_blocked_expressions_v1 values('gesperrt');
select public.test_check(exists(select 1 from jsonb_array_elements(public.test_context()->'communityMoodVocabulary') v where v->>'expression'='heimelig'),'approved dialect alias reaches the current matcher');
select public.test_check(not exists(select 1 from jsonb_array_elements(public.test_context()->'communityMoodVocabulary') v where v->>'expression'='gesperrt'),'blocked alias never reaches matcher');
select public.test_check(jsonb_array_length(public.test_context()->'communityMoods')=1,'only eligible governed moods in authorized cohort');
select public.test_check(public.test_context()#>>'{snapshot,directSpot,0,state}'='SAVED','current favorite projected');
select public.test_check(public.test_context()#>>'{snapshot,snapshotHash}'<>'old','snapshot hash recomputed');
select public.test_check(public.test_context()->>'testDispatch'='v5','normal catalog');
select public.test_check(public.test_context(true)->>'testDispatch'='v6','events preserved');
select public.test_check(public.test_context(false,true)->>'testDispatch'='v7','region preserved');
delete from public.favorites where user_id='11111111-1111-4111-a111-111111111111';
select public.test_check(public.test_context()#>'{snapshot,directSpot}'='[]'::jsonb,'unsave removes relationship, never dislike');
select set_config('test.context',(current_setting('test.context')::jsonb||'{"status":"MISSING_SNAPSHOT","snapshot":null}'::jsonb)::text,true);
select public.test_check(public.test_context()->>'status'='ACTIVE' and public.test_context()->'snapshot'<>'null'::jsonb,'consented cold start has an empty authoritative snapshot');
select set_config('test.context',(current_setting('test.context')::jsonb||'{"status":"NO_CONSENT","consent":null,"snapshot":null}'::jsonb)::text,true);
select public.test_check(public.test_context()->>'status'='NO_CONSENT' and public.test_context()->'snapshot'='null'::jsonb,'neutral without consent');
update public.backyrd_mood_concepts_v1 set canonical_label=concept_key;
insert into public.backyrd_mood_aliases_v1 values('mood.cozy','heimelig',true),('mood.cozy','gesperrt',true);
insert into public.backyrd_mood_blocked_expressions_v1 values('gesperrt');
select public.test_check(exists(select 1 from jsonb_array_elements(public.test_context()->'communityMoodVocabulary') v where v->>'expression'='heimelig'),'approved dialect alias reaches the current matcher');
select public.test_check(not exists(select 1 from jsonb_array_elements(public.test_context()->'communityMoodVocabulary') v where v->>'expression'='gesperrt'),'blocked alias never reaches matcher');
select public.test_check(jsonb_array_length(public.test_context()->'communityMoods')=1,'community independent of personal consent');
select public.test_check(not has_function_privilege('anon','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','execute'),'anon cannot call context');
select public.test_check(not has_function_privilege('authenticated','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','execute'),'authenticated cannot choose profile actor');
select public.test_check(has_function_privilege('service_role','public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)','execute'),'service context access');
select public.test_check(not has_table_privilege('authenticated','public.backyrd_memory_bridge_outbox_v1','select'),'no client access to personal outbox');
do $$begin
 perform set_config('request.jwt.claim.role','authenticated',true);
 begin perform public.test_context();raise exception 'missing authority check';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.role','service_role',true);
end$$;
insert into decision_vnext_private.product_idempotency_records_v1(auth_user_id,subject_digest,response_envelope_bytes) values
('11111111-1111-4111-a111-111111111111','subject','{"response":{"decisionId":"decision-opaque","interpretation":{"dateTime":{"dayPhase":"EVENING","localDate":"2026-12-05"},"group":{"companionType":"FAMILY"}}},"envelope":{"bindings":{"contextHash":"context"}}}');
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) values
('11111111-1111-4111-a111-111111111111','candidate_opened','open-1','{"subjectBindingHash":"subject","decisionId":"decision-opaque","contextBindingHash":"context","spotId":"10000000-0000-4000-8000-000000000001"}','hash',now());
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) select user_id,event_type,event_id,record,record_hash,occurred_at from decision_vnext_private.product_learning_records_v1 where event_id='open-1' on conflict(event_id) do nothing;
select public.test_check((select count(*)=1 from public.backyrd_memory_bridge_outbox_v1),'product open enters canonical queue once');
select public.test_check((select canonical_event_type='spot_opened' and decision_id is null and session_id='decision-opaque' from public.backyrd_memory_bridge_outbox_v1),'opaque identity retained without fake legacy decision');
select public.test_check((select source_metadata#>>'{evidenceEnvelope,momentSignature,daypart}'='evening' and source_metadata#>>'{evidenceEnvelope,momentSignature,calendar}'='weekend' and source_metadata#>>'{evidenceEnvelope,momentSignature,audience}'='family' from public.backyrd_memory_bridge_outbox_v1),'minimized sealed context pinned');
select public.test_check((select source_metadata#>>'{evidenceEnvelope,n4Availability}'='UNKNOWN' and source_metadata#>'{evidenceEnvelope,tasteConcepts}'='[]'::jsonb from public.backyrd_memory_bridge_outbox_v1),'no invented taste when N4 unknown');
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) values
('11111111-1111-4111-a111-111111111111','decision_requested','request-1','{"subjectBindingHash":"subject","decisionId":"decision-opaque","contextBindingHash":"context"}','hash',now());
select public.test_check((select count(*)=1 from public.backyrd_memory_bridge_outbox_v1 where canonical_event_type='decision_request' and spot_id is null),'request remains context only');
do $$begin
 begin
  insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) values
  ('11111111-1111-4111-a111-111111111111','candidate_opened','tampered','{"subjectBindingHash":"subject","decisionId":"decision-opaque","contextBindingHash":"forged"}','hash',now());
  raise exception 'missing context binding';
 exception when insufficient_privilege then null;end;
end$$;
update public.test_consent set granted=false;
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) values
('11111111-1111-4111-a111-111111111111','candidate_opened','open-withdrawn','{"subjectBindingHash":"subject","decisionId":"decision-opaque","contextBindingHash":"context"}','hash',now());
select public.test_check((select count(*)=2 from public.backyrd_memory_bridge_outbox_v1),'no new learning after withdrawal');

select public.test_check(public.test_context()#>>'{communityMoods,0,rebuiltAt}' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$', 'Postgres producer emits canonical UTC for strict runtime intake');
insert into public.spots values('10000000-0000-4000-8000-000000000002','approved','REAL');
insert into world_knowledge_private.resolution_manifests values('30000000-0000-4000-8000-000000000001','verified-hash','{"facts":[{"key":"classification.primary_category","value":"EAT","resolution":"KNOWN_VALUE","trust":"VERIFIED","freshness":"CURRENT"}]}','backyrd.world-knowledge.registry@2.5','backyrd.world-knowledge.source-policy@4f.1');
insert into world_knowledge_private.current_projection_pointers values('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','verified-hash');
select public.test_check(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->>'placeType'='restaurant','current verified World provides scope without legacy N4');
select public.test_check(exists(select 1 from jsonb_array_elements(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->'tasteConcepts') c where c->>'concept'='place_type.restaurant'),'known venue type can enter bounded interest learning');
select public.test_check(exists(select 1 from jsonb_array_elements(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->'tasteConcepts') c where c->>'concept'='vibe.cozy' and c#>>'{source,kind}'='COMMUNITY_MOOD'),'community description carries separate provenance, no user liking claim');
update public.test_consent set granted=true;
insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,record,record_hash,occurred_at) values
('11111111-1111-4111-a111-111111111111','candidate_opened','open-world','{"subjectBindingHash":"subject","decisionId":"decision-opaque","contextBindingHash":"context","spotId":"10000000-0000-4000-8000-000000000002"}','hash',now());
select jsonb_build_object('traceEnvelope',source_metadata->'evidenceEnvelope') from public.backyrd_memory_bridge_outbox_v1 where source_id='product-vnext:open-world';
select set_config('test.invalid_manifest','true',true);
select public.test_check(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->>'n4Availability'='UNKNOWN','unverified manifest never qualifies');
select set_config('test.invalid_manifest','false',true);
select set_config('test.raise_manifest','true',true);
select public.test_check(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->>'optionalWorldEvidenceUnavailable'='true','broken optional evidence degrades instead of blocking a save/review');
select set_config('test.raise_manifest','false',true);
update public.spots set data_origin='FIXTURE';
select public.test_check(public.backyrd_capture_event_time_evidence_v2('10000000-0000-4000-8000-000000000002')->>'n4Availability'='UNKNOWN','test and fixture spots never teach taste');
select public.test_check(not has_function_privilege('authenticated','public.backyrd_capture_event_time_evidence_v2(uuid,uuid)','execute'),'event-time envelope is server only');
select 'mood_learning_sql_pass' as outcome;

