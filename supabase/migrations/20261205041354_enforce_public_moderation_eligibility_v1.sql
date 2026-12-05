-- Hard content visibility is independent from distribution ranking/overrides.
create or replace function public.safety_public_entity_visible_v2(p_entity_type text,p_entity_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select case when p_entity_type='social_post' then p_entity_id=any(public.safety_visible_social_post_ids_v1(array[p_entity_id]))
 when p_entity_type in ('review','review_comment','profile','spot','spot_photo') then p_entity_id=any(public.safety_visible_entity_ids_v1(p_entity_type,array[p_entity_id]))
 else false end;
$$;
revoke all on function public.safety_public_entity_visible_v2(text,uuid) from public;
grant execute on function public.safety_public_entity_visible_v2(text,uuid) to anon,authenticated,service_role;

create or replace function public.distribution_trust_filter_entities_v1(p_entity_type text,p_entity_ids uuid[],p_surface text default 'discovery')
returns table(entity_id uuid,eligible boolean,distribution_priority integer)
language plpgsql stable security definer set search_path=public,pg_catalog as $$
begin
 if p_entity_type not in ('spot','review','social_post','moment','profile') then raise exception 'distribution_entity_type_invalid' using errcode='22023'; end if;
 if p_surface not in ('decision','search','discovery','feed','maps','owner','admin','internal') then raise exception 'distribution_surface_invalid' using errcode='22023'; end if;
 return query with requested as (
  select distinct id from unnest(coalesce(p_entity_ids,array[]::uuid[])) id where id is not null
 ), resolved as (
  select r.id,coalesce(st.effective_state,'normal') effective_state,
   case when p_entity_type='spot' then coalesce(sp.data_origin,'LEGACY')
        when p_entity_type='review' then coalesce(rv.data_origin,'LEGACY') else 'REAL' end data_origin
  from requested r left join public.safety_content_items i on i.entity_type=case when p_entity_type='moment' then 'social_post' else p_entity_type end and i.entity_id=r.id
  left join public.distribution_trust_states st on st.content_item_id=i.id
  left join public.spots sp on p_entity_type='spot' and sp.id=r.id
  left join public.reviews rv on p_entity_type='review' and rv.id=r.id
 ) select r.id,case when p_surface in ('owner','admin','internal') then true
      else public.safety_public_entity_visible_v2(case when p_entity_type='moment' then 'social_post' else p_entity_type end,r.id)
       and r.effective_state in ('normal','reduced') and r.data_origin not in ('FIXTURE','TEST') end,
    case when r.data_origin in ('FIXTURE','TEST') and p_surface not in ('owner','admin','internal') then 0
      when r.effective_state='normal' then 100 when r.effective_state='reduced' then 50 when r.effective_state='quarantined' then 10 else 0 end
 from resolved r;
end $$;

-- Use the existing bounded definer predicate: anon cannot execute the private
-- admin-role helper directly, and no broad grant is added for that helper.
create or replace function public.safety_content_is_readable_v1(p_entity_type text,p_entity_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select case when coalesce(public.safety_is_admin_v1(),false) then true
  when p_entity_type='review' then p_entity_id=any(public.safety_visible_entity_ids_v1('review',array[p_entity_id]))
  when p_entity_type='social_post' then p_entity_id=any(public.safety_visible_social_post_ids_v1(array[p_entity_id]))
  when p_entity_type='review_comment' then auth.uid() is not null and p_entity_id=any(public.safety_visible_entity_ids_v1('review_comment',array[p_entity_id])) and exists(select 1 from public.review_comments c where c.id=p_entity_id and c.review_id=any(public.safety_visible_entity_ids_v1('review',array[c.review_id])))
  when p_entity_type='social_comment' then auth.uid() is not null and p_entity_id=any(public.safety_visible_entity_ids_v1('social_comment',array[p_entity_id])) and exists(select 1 from public.social_comments c where c.id=p_entity_id and public.social_post_is_visible_v1(c.post_id))
  when p_entity_type='spot' then exists(select 1 from public.spots s where s.id=p_entity_id
    and (s.owner_id=auth.uid() or s.created_by=auth.uid() or public.safety_public_entity_visible_v2('spot',s.id)))
  when p_entity_type='spot_photo' then exists(select 1 from public.spot_photos sp
    where public.safety_stable_entity_uuid_v1('spot_photo',sp.id::text)=p_entity_id
     and (sp.uploaded_by=auth.uid() or (public.safety_public_entity_visible_v2('spot',sp.spot_id)
      and public.safety_public_entity_visible_v2('spot_photo',p_entity_id))))
  else false end;
$$;
revoke all on function public.safety_content_is_readable_v1(text,uuid) from public;
grant execute on function public.safety_content_is_readable_v1(text,uuid) to anon,authenticated,service_role;

create policy spots_safety_visibility_v1 on public.spots as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('spot',id));
create policy spot_photos_safety_visibility_v1 on public.spot_photos as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('spot_photo',public.safety_stable_entity_uuid_v1('spot_photo',id::text)));

create or replace function public.backyrd_decision_vnext_product_context_v8(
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
  -- Authoritative holds are hard eligibility, never a ranking override. Filter
  -- the one active outer context after every authorized v5/v6/v7 branch, before
  -- community/personal context is restricted to that cohort. Preserve order.
  v_context:=v_context||jsonb_build_object('worldSnapshots',(
    select coalesce(jsonb_agg(w.value order by w.ord),'[]'::jsonb)
    from jsonb_array_elements(coalesce(v_context->'worldSnapshots','[]'::jsonb)) with ordinality w(value,ord)
    where case when w.value#>>'{decisionProjection,spotId}'~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then public.safety_public_entity_visible_v2('spot',(w.value#>>'{decisionProjection,spotId}')::uuid) else false end
  ));
  if v_context?'eventOccurrences' then
    v_context:=v_context||jsonb_build_object('eventOccurrences',(
      select coalesce(jsonb_agg(e.value order by e.ord),'[]'::jsonb)
      from jsonb_array_elements(coalesce(v_context->'eventOccurrences','[]'::jsonb)) with ordinality e(value,ord)
      where case when nullif(e.value->>'matchedSpotId','') is null then true
        when e.value->>'matchedSpotId'~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then public.safety_public_entity_visible_v2('spot',(e.value->>'matchedSpotId')::uuid) else false end
    ));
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
-- The delegated bodies and their budgets remain unchanged; retain the outer budget.
alter function public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean) set statement_timeout='15s';

create or replace function public.spot_detail_product_profile_v1(
  p_spot_id uuid,
  p_surface text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_legacy public.spots%rowtype;
  v_pointer world_knowledge_private.current_projection_pointers%rowtype;
  v_values jsonb := '{}'::jsonb;
  v_spot jsonb;
  v_fields jsonb;
  v_description jsonb;
  v_scoped jsonb;
begin
  if p_spot_id is null or p_surface not in ('MOBILE','WEB') then
    raise exception 'spot_detail_profile_input_invalid' using errcode = '22023';
  end if;

  select * into v_legacy
  from public.spots spot
  where spot.id = p_spot_id and spot.status = 'approved'
    and public.safety_public_entity_visible_v2('spot',spot.id);
  if not found then
    raise exception 'spot_detail_profile_not_found' using errcode = 'P0002';
  end if;

  select * into v_pointer
  from world_knowledge_private.current_projection_pointers pointer
  where pointer.spot_id = p_spot_id;

  if found then
    select coalesce(jsonb_object_agg(entry.attribute_key, entry.value), '{}'::jsonb)
    into v_values
    from world_knowledge_private.resolution_entries entry
    where entry.manifest_id = v_pointer.manifest_id
      and entry.scope = 'SPOT'
      and entry.resolution in ('KNOWN_TRUE','KNOWN_FALSE','KNOWN_VALUE')
      and entry.freshness = 'CURRENT'
      and entry.attribute_key in (
        'identity.name','location.address_line1','location.locality',
        'location.country_code','location.latitude','location.longitude',
        'hours.regular'
      );

    if nullif(pg_catalog.btrim(v_values->>'identity.name'), '') is null then
      raise exception 'spot_detail_world_identity_invalid' using errcode = '23514';
    end if;
  end if;

  v_spot := jsonb_build_object(
    'spotId', v_legacy.id,
    'name', case when v_pointer.manifest_id is null
      then v_legacy.name else v_values->>'identity.name' end,
    'addressLine1', case when v_pointer.manifest_id is null
      then v_legacy.address else v_values->>'location.address_line1' end,
    'locality', case when v_pointer.manifest_id is null
      then v_legacy.city else v_values->>'location.locality' end,
    'countryCode', case when v_pointer.manifest_id is null
      then null else v_values->>'location.country_code' end,
    'latitude', case when v_pointer.manifest_id is null
      then to_jsonb(v_legacy.lat) else v_values->'location.latitude' end,
    'longitude', case when v_pointer.manifest_id is null
      then to_jsonb(v_legacy.lng) else v_values->'location.longitude' end,
    'regularHours', case when v_pointer.manifest_id is null
      then null else v_values->'hours.regular' end,
    'source', case when v_pointer.manifest_id is null
      then 'LEGACY_COMPATIBILITY' else 'WORLD_KNOWLEDGE' end,
    'headerPhotoPath', v_legacy.header_photo_path
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'attributeKey',entry.attribute_key,'sectionKey',policy.section_key,
    'sortOrder',policy.sort_order,'scope',entry.scope,'knowledgeState',entry.resolution,
    'value',case when entry.resolution in ('KNOWN_TRUE','KNOWN_FALSE','KNOWN_VALUE') then entry.value else null end,
    'trust',entry.trust,'freshness',entry.freshness
  ) order by policy.sort_order, entry.attribute_key), '[]'::jsonb)
  into v_fields
  from world_knowledge_private.current_projection_pointers pointer
  join world_knowledge_private.resolution_entries entry
    on entry.manifest_id = pointer.manifest_id
  join world_knowledge_private.spot_detail_presentation_policy_v1 policy
    on policy.registry_version = pointer.registry_version
   and policy.attribute_key = entry.attribute_key
  where pointer.spot_id = p_spot_id
    and policy.public_allowed
    and entry.attribute_key not in ('experience.profile','discovery.profile','description.discovery_source')
    and case when p_surface = 'MOBILE' then policy.mobile_visible else policy.web_visible end
    -- Existing Admin controls remain authoritative for shared legacy fields.
    and not exists (
      select 1 from world_knowledge_private.spot_detail_presentation_policy_v1 inherited
      where inherited.registry_version='backyrd.world-knowledge.registry@2.1'
        and inherited.attribute_key=policy.attribute_key
        and (not inherited.public_allowed
          or not case when p_surface='MOBILE' then inherited.mobile_visible else inherited.web_visible end)
    )
    and (entry.resolution in ('KNOWN_TRUE','KNOWN_FALSE','KNOWN_VALUE')
      or (entry.resolution = 'UNKNOWN' and policy.unknown_behavior = 'SHOW_UNKNOWN'));

  -- A verified explanation-only claim is not a Decision fact. Resolve it in
  -- this same public reader, independently of the Decision manifest. Never
  -- expose hidden, unverified, superseded, conflicted or future claims.
  if v_pointer.manifest_id is not null and not exists (
    select 1 from world_knowledge_private.resolution_entries entry
    where entry.manifest_id = v_pointer.manifest_id
      and entry.attribute_key = 'description.highlight' and entry.scope = 'SPOT'
  ) then
    with eligible_pre as (
      select claim.*
      from world_knowledge_private.claims claim
      join world_knowledge_private.source_policy_attribute_rules source_policy
        on source_policy.policy_version = claim.policy_version
       and source_policy.attribute_key = claim.attribute_key
      where claim.spot_id = p_spot_id
        and claim.registry_version = v_pointer.registry_version
        and claim.policy_version = v_pointer.policy_version
        and claim.attribute_key = 'description.highlight'
        and claim.scope = 'SPOT'
        and claim.visibility = 'PUBLIC'
        and claim.stance = 'SUPPORTS'
        and claim.source_type = any(source_policy.allowed_source_types)
        and claim.actor_type = any(source_policy.allowed_actor_types)
        and 'EXPLANATION' = any(source_policy.allowed_use_cases)
        and claim.source_reference_id is not null
        and claim.observed_at <= pg_catalog.clock_timestamp()
        and (claim.valid_from is null or claim.valid_from <= pg_catalog.clock_timestamp())
        and (claim.valid_until is null or claim.valid_until > pg_catalog.clock_timestamp())
        and exists (
          select 1 from world_knowledge_private.verification_records verification
          where verification.claim_id = claim.id
            and verification.claim_hash = claim.content_hash
            and verification.result = 'VERIFIED'
            and verification.checked_at <= pg_catalog.clock_timestamp()
            and ((verification.verification_method = 'OWNER_CONFIRMED'
                and 'process:owner-confirmed' = any(source_policy.verification_process_ids))
              or (verification.verification_method = 'ADMIN_CONFIRMED'
                and 'process:admin-confirmed' = any(source_policy.verification_process_ids)))
        )
    ), eligible as (
      select claim.* from eligible_pre claim
      where not exists (
        select 1 from eligible_pre successor
        where successor.supersedes_claim_id = claim.id
      )
    ), consistent as (
      select count(distinct knowledge_state || ':' || coalesce(value::text, 'null')) = 1 as agreed
      from eligible
    )
    select jsonb_build_object(
      'attributeKey',claim.attribute_key,'sectionKey',policy.section_key,
      'sortOrder',policy.sort_order,'scope',claim.scope,
      'knowledgeState',claim.knowledge_state,'value',claim.value,
      'trust','VERIFIED','freshness','CURRENT'
    ) into v_description
    from eligible claim
    join world_knowledge_private.spot_detail_presentation_policy_v1 policy
      on policy.registry_version = v_pointer.registry_version
     and policy.attribute_key = claim.attribute_key
    cross join consistent
    where consistent.agreed
      and claim.knowledge_state = 'KNOWN_VALUE'
      and policy.public_allowed
      and case when p_surface = 'MOBILE' then policy.mobile_visible else policy.web_visible end
    -- Existing Admin controls remain authoritative for shared legacy fields.
    and not exists (
      select 1 from world_knowledge_private.spot_detail_presentation_policy_v1 inherited
      where inherited.registry_version='backyrd.world-knowledge.registry@2.1'
        and inherited.attribute_key=policy.attribute_key
        and (not inherited.public_allowed
          or not case when p_surface='MOBILE' then inherited.mobile_visible else inherited.web_visible end)
    )
    order by claim.last_changed_at desc, claim.id desc
    limit 1;

    if v_description is not null then
      v_fields := v_fields || jsonb_build_array(v_description);
    end if;
  end if;

  -- Same manifest and visibility policy as ordinary public fields; additionally
  -- require confirmed/current profiles and keep raw source claims private here.
  select coalesce(jsonb_object_agg(entry.attribute_key,entry.value),'{}'::jsonb)
  into v_scoped
  from world_knowledge_private.resolution_entries entry
  join world_knowledge_private.spot_detail_presentation_policy_v1 policy
   on policy.registry_version=v_pointer.registry_version and policy.attribute_key=entry.attribute_key
  where entry.manifest_id=v_pointer.manifest_id and entry.scope='SPOT'
   and entry.attribute_key in ('experience.profile','discovery.profile')
   and entry.resolution='KNOWN_VALUE' and entry.trust='VERIFIED' and entry.freshness='CURRENT'
   and entry.value->>'reviewed'='true' and policy.public_allowed
   and case when p_surface='MOBILE' then policy.mobile_visible else policy.web_visible end;

  return jsonb_build_object(
    'contractVersion','backyrd.spot-detail-product-profile@1.0',
    'surface',p_surface,
    'spot',v_spot,
    'worldManifestHash',v_pointer.manifest_hash,
    'fields',v_fields,
    'experienceProfile',v_scoped->'experience.profile',
    'publicDescription',v_scoped->'discovery.profile'->>'description'
  );
end;
$$;

revoke all on function public.spot_detail_product_profile_v1(uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.spot_detail_product_profile_v1(uuid,text)
  to anon, authenticated, service_role;

comment on function public.spot_detail_product_profile_v1(uuid,text) is
  'Public Spot detail reader: manifest-bound World facts plus verified, public, policy-visible explanation-only description from the same World claim ledger. Description never changes the Decision projection.';

notify pgrst,'reload schema';
