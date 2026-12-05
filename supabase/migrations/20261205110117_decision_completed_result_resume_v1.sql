-- A disconnected native transport must not start another model/context run.
-- Read only the same actor/payload/release-bound durable result, briefly after
-- completion. No new store, raw text, client grant or learning write.
create function public.backyrd_decision_vnext_product_result_read_v1(
  p_auth_user_id uuid,p_subject_digest text,p_idempotency_key_digest text,
  p_payload_hash text,p_release_hash text,p_artifact_hash text,
  p_source_set_hash text,p_generation bigint
) returns jsonb language plpgsql stable security definer
set search_path='' set statement_timeout='3s' as $$
declare
  v_now timestamptz:=clock_timestamp(); v_control jsonb; v_execution jsonb;
  v_row decision_vnext_private.product_idempotency_records_v1%rowtype;
  v_candidate jsonb; v_spot_id uuid; v_event_id uuid; v_occurrence_id uuid;
  v_reference timestamptz;
begin
  perform decision_vnext_private.assert_service_authority_v1();
  v_control:=public.backyrd_decision_vnext_product_control_v1(p_release_hash,p_artifact_hash,p_source_set_hash,p_generation);
  if coalesce((v_control->>'enabled')::boolean,false) is not true then
    raise exception 'decision_vnext_product_runtime_off' using errcode='55000';
  end if;
  if p_auth_user_id is null
    or p_subject_digest is null or p_subject_digest !~ '^[0-9a-f]{64}$'
    or p_idempotency_key_digest is null or p_idempotency_key_digest !~ '^[0-9a-f]{64}$'
    or p_payload_hash is null or p_payload_hash !~ '^[0-9a-f]{64}$'
    or not exists(select 1 from auth.users u where u.id=p_auth_user_id and u.deleted_at is null) then
    raise exception 'decision_vnext_product_result_authority_denied' using errcode='42501';
  end if;
  -- This is the existing unique identity index, not a scan of account history.
  select * into v_row from decision_vnext_private.product_idempotency_records_v1 r
  where r.scope_version='backyrd.decision-vnext.product-idempotency-scope@1.0'
    and r.purpose='PRODUCT_DECISION_VNEXT_EVALUATION'
    and r.subject_digest=p_subject_digest and r.idempotency_key_digest=p_idempotency_key_digest
    and r.response_contract_version='backyrd.decision-vnext.product-response@1.0'
    and r.release_hash=p_release_hash and r.artifact_hash=p_artifact_hash
    and r.source_set_hash=p_source_set_hash and r.generation=p_generation;
  if not found then return jsonb_build_object('status','PENDING'); end if;
  if v_row.auth_user_id is distinct from p_auth_user_id or v_row.payload_hash<>p_payload_hash then
    return jsonb_build_object('status','CONFLICT');
  end if;
  if v_row.expires_at<=v_now or v_row.created_at<v_now-interval '120 seconds' then
    return jsonb_build_object('status','EXPIRED');
  end if;
  if encode(extensions.digest(convert_to(v_row.response_envelope_bytes,'UTF8'),'sha256'),'hex')<>v_row.response_hash then
    raise exception 'decision_vnext_product_result_seal_invalid' using errcode='42501';
  end if;
  v_execution:=v_row.response_envelope_bytes::jsonb;
  if v_execution#>>'{envelope,actor,subjectBindingHash}' is distinct from p_subject_digest
    or v_execution#>>'{envelope,requestHash}' is distinct from p_payload_hash
    or v_execution#>>'{response,requestHash}' is distinct from p_payload_hash then
    raise exception 'decision_vnext_product_result_seal_invalid' using errcode='42501';
  end if;
  if (v_execution#>>'{response,personalization,state}'='ACTIVE'
       or v_execution#>>'{response,learning,mode}'='CONSENT_BOUND_EVENTS')
    and not public.user_has_active_consent_v1(p_auth_user_id,'personalized_recommendations') then
    return jsonb_build_object('status','REQUIRES_RECHECK');
  end if;
  v_reference:=(v_execution#>>'{envelope,authority,serverTime}')::timestamptz;
  if v_reference is null or v_reference>v_now then
    raise exception 'decision_vnext_product_result_seal_invalid' using errcode='42501';
  end if;
  -- The decision seal is committed before its canonical learning receipts.
  -- Do not return an acknowledged result until those original writes committed;
  -- reading never manufactures or repeats a learning event.
  if exists(
    select 1 from jsonb_array_elements(coalesce(v_execution->'learningEvents','[]'::jsonb)) event
    where not exists(
      select 1 from decision_vnext_private.product_learning_records_v1 r
      where r.user_id=p_auth_user_id and r.event_id=event->>'eventId'
        and r.idempotency_key=event->>'idempotencyKey'
        and r.event_type=event->>'eventType'
        and r.release_hash=p_release_hash and r.artifact_hash=p_artifact_hash
        and r.source_set_hash=p_source_set_hash and r.generation=p_generation
        and r.record->>'subjectBindingHash'=p_subject_digest
        and r.record->>'decisionId'=event->>'decisionId'
        and r.record->>'contextBindingHash'=event->>'contextBindingHash'
        and encode(extensions.digest(convert_to(r.record_bytes,'UTF8'),'sha256'),'hex')=r.record_hash
    )
  ) then return jsonb_build_object('status','PENDING'); end if;
  for v_candidate in select value from jsonb_array_elements(v_execution#>'{response,candidates}') loop
    if v_candidate->>'spotId' ~ '^event:[0-9a-fA-F-]{36}$' then
      v_event_id:=(v_candidate#>>'{presentation,event,eventId}')::uuid;
      v_occurrence_id:=(v_candidate#>>'{presentation,event,occurrenceId}')::uuid;
      if not exists(select 1 from public.events_v1 e join public.event_occurrences_v1 o on o.event_id=e.id
        where e.id=v_event_id and o.id=v_occurrence_id
          and ('event:'||o.id::text)=(v_candidate->>'spotId')
          and e.primary_source_id in ('manual_admin','manual_owner')
          and e.status in ('PUBLISHED','SCHEDULED') and o.status='SCHEDULED'
          and o.ticket_status<>'SOLD_OUT' and e.published_at<=v_now and o.published_at<=v_now
          and greatest(e.updated_at,o.updated_at)<=v_reference
          and (o.end_at>v_now or (o.end_at is null and o.start_at>=v_now))) then
        return jsonb_build_object('status','REQUIRES_RECHECK');
      end if;
      v_spot_id:=(v_candidate#>>'{presentation,event,venueSpotId}')::uuid;
    else
      v_spot_id:=(v_candidate->>'spotId')::uuid;
    end if;
    if v_spot_id is not null and not exists(
      select 1 from public.spots s
      join world_knowledge_private.current_projection_pointers p on p.spot_id=s.id
      join world_knowledge_private.resolution_manifests m on m.id=p.manifest_id and m.manifest_hash=p.manifest_hash
      where s.id=v_spot_id and s.status='approved'
        and public.safety_public_entity_visible_v2('spot',s.id)
        and (m.world_snapshot->>'resolvedAt')::timestamptz<=v_reference
    ) then return jsonb_build_object('status','REQUIRES_RECHECK'); end if;
  end loop;
  return jsonb_build_object('status','REPLAYED','responseEnvelopeBytes',v_row.response_envelope_bytes,
    'responseHash',v_row.response_hash);
end;
$$;
revoke all on function public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)
  from public,anon,authenticated;
grant execute on function public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)
  to service_role;
comment on function public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)
  is 'Service-only short-lived result resume; original actor, payload, release and seals, current consent, hard visibility and unchanged World/event sources. Never starts inference or records learning.';
notify pgrst,'reload schema';
