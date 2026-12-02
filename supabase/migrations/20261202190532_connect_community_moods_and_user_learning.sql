-- Complete the existing Product -> canonical Memory -> User snapshot -> ranking
-- loop. No model change, historical replay, new client privilege or new store.
create function public.backyrd_decision_vnext_product_context_v8(
  p_auth_user_id uuid,p_subject_binding_hash text,p_target_city text,p_primary_intent text,
  p_release_hash text,p_artifact_hash text,p_source_set_hash text,p_generation bigint,
  p_include_events boolean default false,p_regional boolean default false
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_context jsonb;v_moods jsonb;v_vocabulary jsonb;v_direct jsonb;v_snapshot jsonb;v_hash text;
begin
  perform decision_vnext_private.assert_service_authority_v1();
  if p_regional and lower(btrim(p_target_city))='basel' then
    v_context:=public.backyrd_decision_vnext_product_context_v7(p_auth_user_id,p_subject_binding_hash,p_target_city,p_primary_intent,p_release_hash,p_artifact_hash,p_source_set_hash,p_generation);
  elsif p_include_events then
    v_context:=public.backyrd_decision_vnext_product_context_v6(p_auth_user_id,p_subject_binding_hash,p_target_city,p_primary_intent,p_release_hash,p_artifact_hash,p_source_set_hash,p_generation);
  else
    v_context:=public.backyrd_decision_vnext_product_context_v5(p_auth_user_id,p_subject_binding_hash,p_target_city,p_primary_intent,p_release_hash,p_artifact_hash,p_source_set_hash,p_generation);
  end if;
  -- Community descriptions are independent of personal consent. Only the
  -- authorized candidate cohort and active governed concepts may enter.
  select coalesce(jsonb_agg(jsonb_build_object(
    'spotId',p.spot_id,'conceptKey',p.concept_key,'communityScore',p.community_score,
    'conceptContributors',p.concept_contributors,'eligibleContributors',p.eligible_contributors,
    'rebuiltAt',to_char(p.rebuilt_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by p.spot_id,p.concept_key),'[]'::jsonb)
    into v_moods
  from public.backyrd_spot_mood_profile_v1 p
  join public.backyrd_mood_concepts_v1 c on c.concept_key=p.concept_key and c.active
  where p.eligible_contributors>=3 and p.concept_contributors>0
    and p.community_score between 0 and 1
    and exists(select 1 from jsonb_array_elements(v_context->'worldSnapshots') w
      where w#>>'{decisionProjection,spotId}'=p.spot_id::text);
  with expressions as (
    select c.concept_key,c.canonical_label expression from public.backyrd_mood_concepts_v1 c where c.active
    union select c.concept_key,c.concept_key from public.backyrd_mood_concepts_v1 c where c.active
    union select c.concept_key,l.value from public.backyrd_mood_concepts_v1 c cross join lateral jsonb_each_text(c.display_labels) l where c.active
    union select a.concept_key,a.normalized_expression from public.backyrd_mood_aliases_v1 a
      join public.backyrd_mood_concepts_v1 c on c.concept_key=a.concept_key and c.active where a.active
  ) select coalesce(jsonb_agg(jsonb_build_object('conceptKey',e.concept_key,'expression',e.expression)
      order by e.concept_key,e.expression),'[]'::jsonb) into v_vocabulary from expressions e
    where not exists(select 1 from public.backyrd_mood_blocked_expressions_v1 b where b.normalized_expression=lower(btrim(e.expression)));
  v_context:=v_context||jsonb_build_object('communityMoods',v_moods,'communityMoodVocabulary',v_vocabulary);
  if v_context->>'status'='NO_CONSENT' then return v_context;end if;
  -- Current favorite state, not a historical save event: removal takes effect
  -- on the next request and is never interpreted as dislike.
  select coalesce(jsonb_agg(jsonb_build_object(
    'relationshipId','favorite-'||spot_id::text,'spotId',spot_id,'state','SAVED','confidence',0.70
  ) order by spot_id),'[]'::jsonb) into v_direct from (
    select distinct f.spot_id from public.favorites f where f.user_id=p_auth_user_id
      and exists(select 1 from jsonb_array_elements(v_context->'worldSnapshots') w
        where w#>>'{decisionProjection,spotId}'=f.spot_id::text)
    order by f.spot_id limit 32
  ) favorites;
  -- Discard the old record-derived EXCLUDED state: contextual mismatch is not
  -- a permanent personal exclusion. Canonical taste remains separately scoped.
  v_snapshot:=coalesce(nullif(v_context->'snapshot','null'::jsonb),'{}'::jsonb)-'snapshotHash'-'snapshotId';
  v_snapshot:=v_snapshot||jsonb_build_object('directSpot',v_direct);
  -- A consented empty snapshot is a cold start, not a denied learning permit.
  -- The adapter keeps ranking neutral but can seal the first learning events.
  v_hash:=encode(extensions.digest(convert_to(v_snapshot::text,'UTF8'),'sha256'),'hex');
  return v_context||jsonb_build_object('status','ACTIVE','snapshot',v_snapshot||jsonb_build_object(
    'snapshotHash',v_hash,'snapshotId','product-snapshot-'||substring(v_hash from 1 for 32)));
end $$;
revoke all on function public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean) from public,anon,authenticated;
grant execute on function public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean) to service_role;

-- Future interactions can use the same current verified World that served
-- discovery. Preserve the old pinned Decision package and frozen Taste space;
-- do not rewrite any historical event or infer subjective features from category.
create function public.backyrd_capture_event_time_evidence_v2(p_spot_id uuid,p_decision_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_base jsonb;v_world jsonb;v_manifest text;v_concepts jsonb;v_moods jsonb;
  v_category text;v_place text;v_concept text;v_hash text;
begin
  v_base:=public.backyrd_capture_event_time_evidence_v1(p_spot_id,p_decision_id);
  if p_decision_id is not null or p_spot_id is null then return v_base;end if;
  begin
  select m.world_snapshot,m.manifest_hash into v_world,v_manifest
  from public.spots s
  join world_knowledge_private.current_projection_pointers ptr on ptr.spot_id=s.id
  join world_knowledge_private.resolution_manifests m on m.id=ptr.manifest_id and m.manifest_hash=ptr.manifest_hash
  where s.id=p_spot_id and s.status='approved' and s.data_origin not in ('FIXTURE','TEST')
    and ((m.registry_version='backyrd.world-knowledge.registry@2.5' and m.policy_version='backyrd.world-knowledge.source-policy@4f.1')
      or (m.registry_version='backyrd.world-knowledge.registry@2.4' and m.policy_version='backyrd.world-knowledge.source-policy@4e.1')
      or (m.registry_version='backyrd.world-knowledge.registry@2.3' and m.policy_version='backyrd.world-knowledge.source-policy@4d.1')
      or (m.registry_version='backyrd.world-knowledge.registry@2.1' and m.policy_version='backyrd.world-knowledge.source-policy@4b.1'))
    and (world_knowledge_private.validate_resolution_manifest_v1(m.id)->>'manifestHash')=m.manifest_hash;
  exception when others then
    -- Optional attribution must not break an actual save/review. Preserve the
    -- previously qualified source; keep an inspectable minimized disposition.
    return v_base||jsonb_build_object('optionalWorldEvidenceUnavailable',true);
  end;
  if v_world is null then return v_base;end if;
  select f->>'value' into v_category from jsonb_array_elements(coalesce(v_world->'facts','[]'::jsonb)) f
    where f->>'key'='classification.primary_category' and f->>'resolution'='KNOWN_VALUE'
      and f->>'trust'='VERIFIED' and f->>'freshness'='CURRENT' limit 1;
  v_place:=case v_category when 'COFFEE_DAYTIME' then 'cafe' when 'EAT' then 'restaurant'
    when 'DRINKS' then 'bar' when 'NIGHTLIFE' then 'nightlife' when 'CULTURE_ARTS' then 'culture'
    when 'OUTDOOR_NATURE' then 'outing' when 'ACTIVITIES_PLAY' then 'activity'
    when 'SPORT_MOVEMENT' then 'activity' when 'STAY' then 'hotel' else null end;
  -- An actual venue type is learnable presence. A category is never proof of
  -- coziness, child suitability, price, opening time or actual satisfaction.
  v_concept:=case v_place when 'cafe' then 'place_type.cafe' when 'restaurant' then 'place_type.restaurant'
    when 'bar' then 'place_type.bar' when 'nightlife' then 'place_type.nightlife'
    when 'culture' then 'place_type.culture' when 'outing' then 'place_type.outing'
    when 'activity' then 'place_type.activity' when 'hotel' then 'place_type.hotel' else null end;
  select coalesce(jsonb_agg(jsonb_build_object('concept',mapping.taste,'confidence',p.community_score,'presence',p.community_score,
      'source',jsonb_build_object('kind','COMMUNITY_MOOD','conceptKey',p.concept_key,
        'contributors',p.concept_contributors,'eligibleContributors',p.eligible_contributors,'rebuiltAt',p.rebuilt_at))
      order by mapping.taste),'[]'::jsonb) into v_moods
  from public.backyrd_spot_mood_profile_v1 p
  join public.backyrd_mood_concepts_v1 c on c.concept_key=p.concept_key and c.active
  join (values ('mood.cozy','vibe.cozy'),('mood.quiet','vibe.quiet'),('mood.relaxed','vibe.relaxed'),
    ('mood.lively','vibe.lively'),('mood.romantic','vibe.romantic'),('mood.urban','vibe.urban'),
    ('mood.elegant','vibe.elegant'),('mood.authentic','character.authentic_character'),('mood.playful','vibe.playful')) mapping(mood,taste)
    on mapping.mood=p.concept_key
  join public.backyrd_taste_concepts_v1 t on t.concept_key=mapping.taste
  where p.spot_id=p_spot_id and p.eligible_contributors>=3 and p.concept_contributors>=3
    and p.community_score between 0.5 and 1;
  select coalesce(jsonb_agg(value order by value->>'concept'),'[]'::jsonb) into v_concepts from (
    select distinct on (value->>'concept') value from jsonb_array_elements(
      coalesce(v_base->'tasteConcepts','[]'::jsonb)||v_moods||case when v_concept is not null
        and exists(select 1 from public.backyrd_taste_concepts_v1 where concept_key=v_concept)
        then jsonb_build_array(jsonb_build_object('concept',v_concept,'confidence',1,'presence',1,
          'source',jsonb_build_object('kind','VERIFIED_WORLD','manifestHash',v_manifest,'attributeKey','classification.primary_category'))) else '[]'::jsonb end) value
    order by value->>'concept',(value->>'confidence')::numeric desc
  ) qualified;
  if v_place is null and nullif(v_base->>'placeType','') is null then return v_base;end if;
  v_hash:=encode(extensions.digest(convert_to(jsonb_build_object('policy','backyrd-product-world-user-evidence-v1',
    'manifest',v_manifest,'legacy',v_base->>'n4SnapshotHash','concepts',v_concepts)::text,'UTF8'),'sha256'),'hex');
  return v_base||jsonb_build_object('sourceKind','EVENT_TIME_SPOT_READ','n4SnapshotHash',v_hash,
    'n4SnapshotIdentity',v_hash,'n4Availability',case when jsonb_array_length(v_concepts)>0 then 'PARTIAL' else 'UNKNOWN' end,
    'placeType',coalesce(v_place,v_base->>'placeType'),'tasteConcepts',v_concepts,
    'attributionDisposition',case when jsonb_array_length(v_concepts)>0 then 'PINNED_EVENT_TIME_N4' else 'NO_TASTE_AUTHORIZED_CONCEPTS' end);
end $$;
revoke all on function public.backyrd_capture_event_time_evidence_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.backyrd_capture_event_time_evidence_v2(uuid,uuid) to service_role;

create or replace function public.backyrd_memory_bridge_enqueue_v1(
  p_source_type text,p_source_id text,p_user_id uuid,p_event_type text,p_occurred_at timestamptz,
  p_session_id text default null,p_decision_id uuid default null,p_spot_id uuid default null,
  p_exposure_rank integer default null,p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path=public,pg_catalog as $$
declare v_metadata jsonb:=coalesce(p_metadata,'{}'::jsonb);
begin
  if not public.backyrd_memory_bridge_enabled_v1() then return;end if;
  if p_source_type not in ('decision_session','decision_impression','analytics_event','product_action','favorite','reservation','smart_review','standard_review') or p_event_type not in ('decision_request','candidate_exposed','spot_opened','saved','save_removed','navigation_intent','reservation_intent','verified_visit','exact_mood_feedback','not_there') or p_source_id is null or p_user_id is null or p_occurred_at is null then raise exception 'memory_bridge_invalid_source' using errcode='22023';end if;
  if not public.user_has_active_consent_v1(p_user_id,'personalized_recommendations') then return;end if;
  if jsonb_typeof(v_metadata)<>'object' or v_metadata ?| array['text','moods','review_text','photo_url','token','secret','key'] then raise exception 'memory_bridge_invalid_metadata' using errcode='22023';end if;
  if p_event_type in ('spot_opened','saved','navigation_intent','reservation_intent','verified_visit','exact_mood_feedback','not_there') and p_spot_id is not null then v_metadata:=v_metadata||jsonb_build_object('evidenceEnvelope',public.backyrd_capture_event_time_evidence_v2(p_spot_id,p_decision_id));end if;
  insert into public.backyrd_memory_bridge_outbox_v1(source_type,source_id,user_id,canonical_event_type,occurred_at,session_id,decision_id,spot_id,exposure_rank,source_metadata)
  values(p_source_type,p_source_id,p_user_id,p_event_type,p_occurred_at,p_session_id,p_decision_id,p_spot_id,p_exposure_rank,v_metadata)
  on conflict(source_type,source_id,semantic_version,canonical_event_type) do nothing;
end $$;

revoke all on function public.backyrd_memory_bridge_enqueue_v1(text,text,uuid,text,timestamptz,text,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.backyrd_memory_bridge_enqueue_v1(text,text,uuid,text,timestamptz,text,uuid,uuid,integer,jsonb) to service_role;

-- Validated, consent-bound Product records are the source of authority. Reuse
-- the canonical outbox and its event-time attribution, retries and purge path.
create function decision_vnext_private.enqueue_product_memory_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text;v_source text;v_spot uuid;v_ledger jsonb;v_interpretation jsonb;
  v_moment jsonb:='{}'::jsonb;v_phase text;v_group jsonb;v_day integer;
begin
  v_type:=case new.event_type when 'decision_requested' then 'decision_request'
    when 'candidate_impression' then 'candidate_exposed' when 'candidate_opened' then 'spot_opened'
    when 'candidate_rejected' then 'not_there' else null end;
  if v_type is null or not public.backyrd_memory_bridge_enabled_v1()
     or not public.user_has_active_consent_v1(new.user_id,'personalized_recommendations') then return new;end if;
  -- The append RPC validates the record. Rebind its context to the sealed
  -- ledger before deriving any personal learning context.
  select r.response_envelope_bytes::jsonb into v_ledger
  from decision_vnext_private.product_idempotency_records_v1 r
  where r.auth_user_id=new.user_id
    and r.subject_digest=new.record->>'subjectBindingHash'
    and r.response_envelope_bytes::jsonb#>>'{response,decisionId}'=new.record->>'decisionId'
    and r.response_envelope_bytes::jsonb#>>'{envelope,bindings,contextHash}'=new.record->>'contextBindingHash'
  order by r.created_at desc limit 1;
  if v_ledger is null then raise exception 'product_memory_decision_binding_invalid' using errcode='42501';end if;
  v_interpretation:=v_ledger#>'{response,interpretation}';
  v_phase:=lower(v_interpretation#>>'{dateTime,dayPhase}');
  if v_phase in ('morning','afternoon','evening') then v_moment:=v_moment||jsonb_build_object('daypart',v_phase);end if;
  if v_interpretation#>>'{dateTime,localDate}' ~ '^\d{4}-\d{2}-\d{2}$' then
    v_day:=extract(isodow from (v_interpretation#>>'{dateTime,localDate}')::date);
    v_moment:=v_moment||jsonb_build_object('calendar',case when v_day>=6 then 'weekend' else 'weekday' end);
  end if;
  v_group:=v_interpretation->'group';
  if lower(v_group->>'companionType') in ('family','friends','work','date','solo') then
    v_moment:=v_moment||jsonb_build_object('audience',lower(v_group->>'companionType'));
  elsif v_group->>'size'='1' then v_moment:=v_moment||jsonb_build_object('audience','solo');end if;
  v_source:='product-vnext:'||new.event_id;
  v_spot:=nullif(new.record->>'spotId','')::uuid;
  -- Product ids are opaque strings, not legacy Decision UUIDs. Keep the real
  -- identity as session/source metadata; never invent a legacy decision row.
  perform public.backyrd_memory_bridge_enqueue_v1('product_action',v_source,new.user_id,v_type,new.occurred_at,
    new.record->>'decisionId',null,v_spot,null,jsonb_build_object('mapping','product_vnext_memory_v1',
      'productDecisionId',new.record->>'decisionId','productRecordHash',new.record_hash));
  -- The existing enqueue has already pinned event-time N4 where applicable.
  -- Add only the minimized, server-sealed context, never raw query/review text.
  update public.backyrd_memory_bridge_outbox_v1 o set source_metadata=jsonb_set(o.source_metadata,'{evidenceEnvelope}',
    coalesce(o.source_metadata->'evidenceEnvelope','{}'::jsonb)||jsonb_build_object('momentSignature',v_moment))
  where o.source_type='product_action' and o.source_id=v_source and o.user_id=new.user_id
    and o.canonical_event_type=v_type and o.state='PENDING';
  return new;
end $$;
revoke all on function decision_vnext_private.enqueue_product_memory_v1() from public,anon,authenticated,service_role;
create trigger product_learning_to_canonical_memory_v1 after insert on decision_vnext_private.product_learning_records_v1
for each row execute function decision_vnext_private.enqueue_product_memory_v1();

notify pgrst, 'reload schema';
