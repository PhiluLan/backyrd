-- Account-owned transparency history. Separate from anonymous operations telemetry,
-- personalization and the short-lived idempotency ledger. Never a training grant.
create table public.product_decision_feedback_snapshots_v1 (
  id uuid not null unique default gen_random_uuid(),
  decision_id text not null check (length(decision_id) between 1 and 240),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '30 days',
  snapshot jsonb not null check (jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=262144),
  primary key(user_id,decision_id)
);
create index product_decision_feedback_snapshots_owner_v1
  on public.product_decision_feedback_snapshots_v1(user_id,created_at desc,decision_id);
alter table public.product_decision_feedback_snapshots_v1 enable row level security;
revoke all on public.product_decision_feedback_snapshots_v1 from public,anon,authenticated,service_role;
grant select on public.product_decision_feedback_snapshots_v1 to service_role;

-- One transaction and one network round trip; no extra model invocation. v1 is
-- preserved for installed clients. Replays never overwrite the original snapshot.
create function public.backyrd_decision_vnext_product_idempotency_commit_v2(
  p_purpose text,p_auth_user_id uuid,p_subject_digest text,p_idempotency_key_digest text,
  p_payload_hash text,p_response_contract_version text,p_release_hash text,p_artifact_hash text,
  p_source_set_hash text,p_generation bigint,p_response_envelope_bytes text,p_response_hash text,
  p_ttl_seconds integer,p_feedback_snapshot jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_response jsonb; v_candidates jsonb;
begin
  perform decision_vnext_private.assert_service_authority_v1();
  v_result := public.backyrd_decision_vnext_product_idempotency_commit_v1(
    p_purpose,p_auth_user_id,p_subject_digest,p_idempotency_key_digest,p_payload_hash,
    p_response_contract_version,p_release_hash,p_artifact_hash,p_source_set_hash,p_generation,
    p_response_envelope_bytes,p_response_hash,p_ttl_seconds);
  if v_result->>'status'<>'CREATED' or p_purpose<>'PRODUCT_DECISION_VNEXT_EVALUATION'
    or p_feedback_snapshot is null then return v_result; end if;
  perform 1 from public.user_consents where user_id=p_auth_user_id and purpose_key='decision_feedback_history' and status='granted' for share;
  if not found or not public.user_has_active_consent_v1(p_auth_user_id,'decision_feedback_history') then return v_result; end if;
  if jsonb_typeof(p_feedback_snapshot)<>'object'
    or jsonb_typeof(p_feedback_snapshot->'query') is distinct from 'string'
    or jsonb_typeof(p_feedback_snapshot->'visibleCandidateIds') is distinct from 'array'
    or coalesce(p_feedback_snapshot->>'projectionVersion','')<>'backyrd.mobile-feedback-projection@1'
    or length(p_feedback_snapshot->>'query') not between 1 and 8000
    or octet_length(p_feedback_snapshot::text)>65536 then
    raise exception 'feedback_snapshot_invalid' using errcode='22023';
  end if;
  v_response := p_response_envelope_bytes::jsonb->'response';
  if jsonb_array_length(p_feedback_snapshot->'visibleCandidateIds')>5 or exists (
    select 1 from jsonb_array_elements(p_feedback_snapshot->'visibleCandidateIds') id
    where jsonb_typeof(id)<>'string' or not exists (
      select 1 from jsonb_array_elements(v_response->'candidates') c where c->>'spotId'=id#>>'{}'
    )
  ) then raise exception 'feedback_projection_invalid' using errcode='22023'; end if;
  select coalesce(jsonb_agg(c.value order by c.ordinality),'[]'::jsonb) into v_candidates
    from jsonb_array_elements(v_response->'candidates') with ordinality c(value,ordinality)
    where (p_feedback_snapshot->'visibleCandidateIds') ? (c.value->>'spotId');
  insert into public.product_decision_feedback_snapshots_v1(decision_id,user_id,snapshot)
  values (v_response->>'decisionId',p_auth_user_id,jsonb_build_object(
    'version',1,'history_notice_version','beta-feedback-history-v1','query',p_feedback_snapshot->'query','meaning',p_feedback_snapshot->'meaning',
    'reference',p_feedback_snapshot->'reference','interpretation',v_response->'interpretation',
    'candidates',v_candidates,'clarification',v_response->'clarification','projection_version',p_feedback_snapshot->'projectionVersion',
    'release_hash',p_release_hash,'artifact_hash',p_artifact_hash,
    'source_set_hash',p_source_set_hash,'response_hash',p_response_hash,
    'model_identity',p_feedback_snapshot->'model_identity','ranking_version',v_response->'rankingPolicyVersion')) on conflict do nothing;
  return v_result;
end;
$$;
revoke all on function public.backyrd_decision_vnext_product_idempotency_commit_v2(text,uuid,text,text,text,text,text,text,text,bigint,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.backyrd_decision_vnext_product_idempotency_commit_v2(text,uuid,text,text,text,text,text,text,text,bigint,text,text,integer,jsonb) to service_role;

alter table public.product_feedback_v1
  add column feedback_snapshot_id uuid references public.product_decision_feedback_snapshots_v1(id) on delete set null,
  add column user_correction text check (length(user_correction)<=2000),
  add column user_issue_kind text check (user_issue_kind in ('understanding','recommendation','spot_data','changed_intent','unclear','other')),
  add column training_allowed boolean not null default false,
  add column training_permission_at timestamptz,
  add column training_permission_version text check (training_permission_version='beta-model-improvement-v1'),
  add column training_disposition text not null default 'pending' check (training_disposition in ('pending','approved','rejected','ambiguous','changed_intent')),
  add column training_package jsonb check (training_package is null or (jsonb_typeof(training_package)='object' and octet_length(training_package::text)<=65536)),
  add column training_revision integer not null default 0;
create index product_feedback_snapshot_reference_v1 on public.product_feedback_v1(feedback_snapshot_id);

create table public.product_feedback_learning_reviews_v1 (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.product_feedback_v1(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  revision integer not null,
  disposition text not null,
  package_hash text,
  source_hash text,
  note text not null check (length(note)<=2000),
  created_at timestamptz not null default clock_timestamp(),
  unique(feedback_id,revision)
);
alter table public.product_feedback_learning_reviews_v1 enable row level security;
revoke all on public.product_feedback_learning_reviews_v1 from public,anon,authenticated,service_role;
grant select on public.product_feedback_learning_reviews_v1 to service_role;

-- No default grant. The existing consent ledger supplies audit and withdrawal UX.
insert into public.consent_purposes(key,title_de,description_de,category,legal_basis,
  requires_consent,is_required,default_enabled,withdrawal_effect,sort_order,is_active)
values ('model_improvement','NukNuk verbessern',
 'Freigegebene Suchanfragen und Korrekturen dürfen nach menschlicher Prüfung und Entfernung persönlicher Angaben zum Modelltraining verwendet werden. Freiwillig und widerrufbar. Ein Widerruf sperrt künftige Trainings; bereits trainierte Modelle werden dadurch nicht automatisch zurückgesetzt.',
 'model_improvement','consent',true,false,false,'Künftige Trainings sperren und ausstehende Freigaben entfernen.',110,true)
on conflict(key) do nothing;

insert into public.consent_purposes(key,title_de,description_de,category,legal_basis,
  requires_consent,is_required,default_enabled,withdrawal_effect,sort_order,is_active)
values ('decision_feedback_history','Suchverlauf für Beta-Feedback',
 'Freiwillig Suchanfragen, erkanntes Verständnis und bereitgestellte Vorschläge für 30 Tage speichern, um sie im Profil zu prüfen. Bei einer Rückmeldung erhält das Admin-Team den zugehörigen Kontext. Abschalten löscht die Suchprotokolle und offene Trainingsfreigaben. Modelltraining braucht eine zusätzliche Einwilligung und Freigabe.',
 'analytics','consent',true,false,false,'Suchprotokolle löschen und offene Trainingsfreigaben sperren.',109,true)
on conflict(key) do nothing;

create function public.my_product_decision_feedback_history_v1(p_before timestamptz default null,p_before_id text default null,p_decision_id text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_rows jsonb := '[]'::jsonb; v_history boolean; v_model boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if (p_before is null)<>(p_before_id is null) then raise exception 'feedback_cursor_invalid' using errcode='22023'; end if;
  v_history := public.user_has_active_consent_v1(auth.uid(),'decision_feedback_history')
    and exists(select 1 from public.user_consents where user_id=auth.uid() and purpose_key='decision_feedback_history' and status='granted');
  v_model := public.user_has_active_consent_v1(auth.uid(),'model_improvement')
    and exists(select 1 from public.user_consents where user_id=auth.uid() and purpose_key='model_improvement' and status='granted');
  if v_history then
  v_rows := (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.decision_id desc),'[]'::jsonb) from (
    select s.decision_id,s.created_at,s.expires_at,s.snapshot,
      (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'message',f.message,
        'sentiment',f.sentiment,'correction',f.user_correction,'kind',f.user_issue_kind,
        'created_at',f.created_at,'review_status',f.review_status,'training_allowed',f.training_allowed)
        order by f.created_at desc),'[]'::jsonb) from public.product_feedback_v1 f
        where f.user_id=auth.uid() and f.product_decision_id=s.decision_id
          and (f.feedback_snapshot_id=s.id or (f.user_issue_kind is null and f.created_at>=s.created_at))) as feedback
    from public.product_decision_feedback_snapshots_v1 s
    where s.user_id=auth.uid() and s.expires_at>clock_timestamp()
      and (p_decision_id is null or s.decision_id=p_decision_id)
      and (p_before is null or (s.created_at,s.decision_id)<(p_before,p_before_id))
    order by s.created_at desc,s.decision_id desc limit 20
  ) x);
  end if;
  return jsonb_build_object('history_enabled',v_history,'model_improvement_enabled',v_model,'rows',v_rows);
end;
$$;

create function public.submit_product_decision_correction_v1(
  p_decision_id text,p_sentiment text,p_kind text,p_message text,p_correction text,p_training_allowed boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_snapshot jsonb; v_snapshot_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  perform 1 from public.user_consents where user_id=auth.uid() and purpose_key='decision_feedback_history' and status='granted' for share;
  if not found or not public.user_has_active_consent_v1(auth.uid(),'decision_feedback_history') then
    raise exception 'feedback_history_consent_required' using errcode='42501'; end if;
  select s.snapshot,s.id into v_snapshot,v_snapshot_id from public.product_decision_feedback_snapshots_v1 s
    where s.decision_id=p_decision_id and s.user_id=auth.uid() and s.expires_at>clock_timestamp();
  if v_snapshot is null then raise exception 'feedback_decision_not_owned_or_expired' using errcode='42501'; end if;
  if p_sentiment is null or p_sentiment not in ('helpful','almost','not_helpful')
    or p_kind is null or p_kind not in ('understanding','recommendation','spot_data','changed_intent','unclear','other')
    or length(coalesce(p_message,''))>1000 or length(coalesce(p_correction,''))>2000
    or p_training_allowed is null then raise exception 'feedback_invalid' using errcode='22023'; end if;
  if p_training_allowed then
    -- Serialize a grant against withdrawal/regrant, not against a stale client cache.
    perform 1 from public.user_consents where user_id=auth.uid() and purpose_key='model_improvement' and status='granted' for share;
    if not found or not public.user_has_active_consent_v1(auth.uid(),'model_improvement') then
      raise exception 'training_consent_required' using errcode='42501'; end if;
  end if;
  -- Serialize the per-account rate check, including concurrent submissions.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,961));
  if (select count(*) from public.product_feedback_v1 where user_id=auth.uid() and created_at>now()-interval '24 hours')>=30 then
    raise exception 'feedback_rate_limited' using errcode='22023'; end if;
  insert into public.product_feedback_v1(user_id,surface,sentiment,message,product_decision_id,
    user_correction,user_issue_kind,training_allowed,training_permission_at,training_permission_version,feedback_snapshot_id)
  values(auth.uid(),'profile',p_sentiment,nullif(btrim(p_message),''),p_decision_id,
    nullif(btrim(p_correction),''),p_kind,p_training_allowed,case when p_training_allowed then clock_timestamp() end,
    case when p_training_allowed then 'beta-model-improvement-v1' end,v_snapshot_id)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.withdraw_product_feedback_training_v1(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_feedback public.product_feedback_v1%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  select * into v_feedback from public.product_feedback_v1 where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'feedback_not_owned' using errcode='42501'; end if;
  if not v_feedback.training_allowed then return; end if;
  insert into public.product_feedback_learning_reviews_v1(feedback_id,actor_id,revision,disposition,note)
  values(p_id,auth.uid(),v_feedback.training_revision+1,'withdrawn','User withdrew this feedback training permission.');
  update public.product_feedback_v1 set training_allowed=false,training_package=null,
    training_disposition='pending',training_revision=training_revision+1
    where id=p_id and user_id=auth.uid();
end;
$$;

create function decision_vnext_private.revoke_feedback_training_consent_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.purpose_key in ('model_improvement','decision_feedback_history') then
    if old.purpose_key='decision_feedback_history' and tg_op='UPDATE' then
      if new.status='granted' then return null; end if;
    end if;
    perform id from public.product_feedback_v1 where user_id=old.user_id and training_allowed order by id for update;
    insert into public.product_feedback_learning_reviews_v1(feedback_id,actor_id,revision,disposition,note)
    select id,auth.uid(),training_revision+1,'consent_withdrawn','Feedback-history or model-improvement consent changed; previous per-case grant invalidated.'
    from public.product_feedback_v1 where user_id=old.user_id and training_allowed;
    update public.product_feedback_v1 set training_allowed=false,training_package=null,
      training_disposition='pending',training_revision=training_revision+1 where user_id=old.user_id and training_allowed;
    if old.purpose_key='decision_feedback_history' then
      delete from public.product_decision_feedback_snapshots_v1 where user_id=old.user_id;
    end if;
  end if;
  return null;
end;
$$;
create trigger feedback_training_consent_withdrawal_v1 after update or delete on public.user_consents
  for each row execute function decision_vnext_private.revoke_feedback_training_consent_v1();
revoke all on function decision_vnext_private.revoke_feedback_training_consent_v1() from public,anon,authenticated,service_role;

create function public.admin_product_feedback_learning_detail_v1(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(),false) then raise exception 'admin_required' using errcode='42501'; end if;
  return (select jsonb_build_object('snapshot',s.snapshot,'correction',f.user_correction,
    'kind',f.user_issue_kind,'training_allowed',f.training_allowed,
    'consent_active',public.user_has_active_consent_v1(f.user_id,'model_improvement'),
    'disposition',f.training_disposition,'package',f.training_package,'revision',f.training_revision,
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.revision desc),'[]'::jsonb)
      from (select revision,disposition,package_hash,note,created_at from public.product_feedback_learning_reviews_v1
        where feedback_id=f.id order by revision desc limit 50) h))
    from public.product_feedback_v1 f left join public.product_decision_feedback_snapshots_v1 s
      on s.decision_id=f.product_decision_id and s.user_id=f.user_id and s.expires_at>clock_timestamp()
        and (s.id=f.feedback_snapshot_id or (f.user_issue_kind is null and f.created_at>=s.created_at))
    where f.id=p_id);
end;
$$;

create function public.admin_review_product_feedback_learning_v1(
  p_id uuid,p_expected_revision integer,p_disposition text,p_package jsonb,p_note text
) returns integer language plpgsql security definer set search_path='' as $$
declare v_f public.product_feedback_v1%rowtype;
begin
  if auth.uid() is null or not coalesce(public.admin_is_admin_v1(),false) then raise exception 'admin_required' using errcode='42501'; end if;
  select * into v_f from public.product_feedback_v1 where id=p_id for update;
  if not found then raise exception 'feedback_not_found' using errcode='P0002'; end if;
  if p_expected_revision is null or v_f.training_revision<>p_expected_revision then raise exception 'feedback_revision_conflict' using errcode='40001'; end if;
  if p_disposition is null or p_disposition not in ('pending','approved','rejected','ambiguous','changed_intent')
    or nullif(btrim(p_note),'') is null or length(p_note)>2000 then raise exception 'feedback_review_invalid' using errcode='22023'; end if;
  if p_disposition='approved' and (
    not v_f.training_allowed or not public.user_has_active_consent_v1(v_f.user_id,'model_improvement')
    or not public.user_has_active_consent_v1(v_f.user_id,'decision_feedback_history')
    or not exists(select 1 from public.user_consents where user_id=v_f.user_id and purpose_key='model_improvement' and status='granted')
    or v_f.user_issue_kind in ('changed_intent','unclear')
    or not exists(select 1 from public.product_decision_feedback_snapshots_v1 s where s.id=v_f.feedback_snapshot_id and s.decision_id=v_f.product_decision_id and s.user_id=v_f.user_id and s.expires_at>clock_timestamp())
    or p_package is null or jsonb_typeof(p_package)<>'object'
    or coalesce(p_package->>'semantics_reviewed','false')<>'true'
    or coalesce(p_package->>'privacy_reviewed','false')<>'true'
    or nullif(p_package->>'query','') is null or length(p_package->>'query')>8000
    or jsonb_typeof(p_package->'target') is distinct from 'object'
    or jsonb_typeof(p_package->'reference') is distinct from 'object'
    or coalesce(p_package->>'scenario_group','') !~ '^[A-Za-z][A-Za-z0-9_.:-]{0,99}$'
  ) then raise exception 'feedback_training_not_eligible' using errcode='22023'; end if;
  update public.product_feedback_v1 set training_disposition=p_disposition,
    training_package=case when p_disposition in ('approved','pending') then p_package else null end,
    training_revision=training_revision+1 where id=p_id;
  insert into public.product_feedback_learning_reviews_v1(feedback_id,actor_id,revision,disposition,package_hash,source_hash,note)
  values(p_id,auth.uid(),v_f.training_revision+1,p_disposition,
    case when p_package is not null and p_disposition in ('approved','pending') then encode(extensions.digest(convert_to(p_package::text,'UTF8'),'sha256'),'hex') end,
    (select encode(extensions.digest(convert_to(s.snapshot::text,'UTF8'),'sha256'),'hex')
      from public.product_decision_feedback_snapshots_v1 s where s.id=v_f.feedback_snapshot_id and s.user_id=v_f.user_id),p_note);
  return v_f.training_revision+1;
end;
$$;

-- Service-side, bounded export only. Live consent is rechecked on every export;
-- no durable job can promote a withdrawn or expired case from an old queue.
create function public.export_product_feedback_learning_v1(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform decision_vnext_private.assert_service_authority_v1();
  if coalesce(cardinality(p_ids),0) not between 1 and 200 then raise exception 'feedback_export_limit' using errcode='22023'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'revision',f.training_revision,
    'package',f.training_package,'review',(select jsonb_build_object(
      'reviewer_hash',encode(extensions.digest(convert_to(h.actor_id::text,'UTF8'),'sha256'),'hex'),
      'reviewed_at',h.created_at) from public.product_feedback_learning_reviews_v1 h
      where h.feedback_id=f.id and h.revision=f.training_revision and h.disposition='approved'),
    'source_hash',encode(extensions.digest(convert_to(s.snapshot::text,'UTF8'),'sha256'),'hex')) order by f.id),'[]'::jsonb)
    from public.product_feedback_v1 f join public.product_decision_feedback_snapshots_v1 s
      on s.id=f.feedback_snapshot_id and s.decision_id=f.product_decision_id and s.user_id=f.user_id and s.expires_at>clock_timestamp()
    where f.id=any(p_ids) and f.training_allowed and f.training_permission_version='beta-model-improvement-v1' and f.training_disposition='approved'
      and public.user_has_active_consent_v1(f.user_id,'model_improvement')
      and public.user_has_active_consent_v1(f.user_id,'decision_feedback_history')
      and exists(select 1 from public.user_consents c where c.user_id=f.user_id and c.purpose_key='model_improvement' and c.status='granted')
      and exists(select 1 from public.product_feedback_learning_reviews_v1 h where h.feedback_id=f.id
        and h.revision=f.training_revision and h.disposition='approved'
        and h.package_hash=encode(extensions.digest(convert_to(f.training_package::text,'UTF8'),'sha256'),'hex')
        and h.source_hash=encode(extensions.digest(convert_to(s.snapshot::text,'UTF8'),'sha256'),'hex')));
end;
$$;

revoke all on function public.my_product_decision_feedback_history_v1(timestamptz,text,text),
  public.submit_product_decision_correction_v1(text,text,text,text,text,boolean),
  public.withdraw_product_feedback_training_v1(uuid),
  public.admin_product_feedback_learning_detail_v1(uuid),
  public.admin_review_product_feedback_learning_v1(uuid,integer,text,jsonb,text),
  public.export_product_feedback_learning_v1(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.my_product_decision_feedback_history_v1(timestamptz,text,text),
  public.submit_product_decision_correction_v1(text,text,text,text,text,boolean),
  public.withdraw_product_feedback_training_v1(uuid),
  public.admin_product_feedback_learning_detail_v1(uuid),
  public.admin_review_product_feedback_learning_v1(uuid,integer,text,jsonb,text) to authenticated;
grant execute on function public.export_product_feedback_learning_v1(uuid[]) to service_role;

-- The existing authenticated account-export Edge Function supplies its verified
-- auth user ID. Never include internal Admin notes, targets or reviewer identities.
create function public.export_product_feedback_account_data_v1(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform decision_vnext_private.assert_service_authority_v1();
  if p_user_id is null then raise exception 'account_export_user_required' using errcode='22023'; end if;
  return jsonb_build_object(
    'snapshots',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at,x.decision_id),'[]'::jsonb) from (
      select decision_id,created_at,expires_at,snapshot from public.product_decision_feedback_snapshots_v1
      where user_id=p_user_id and expires_at>clock_timestamp()
    ) x),
    'feedback',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at,x.id),'[]'::jsonb) from (
      select id,surface,sentiment,message,decision_id,product_decision_id,created_at,
        user_correction,user_issue_kind,review_status,training_allowed,training_permission_at,training_permission_version
      from public.product_feedback_v1 where user_id=p_user_id
    ) x)
  );
end;
$$;
revoke all on function public.export_product_feedback_account_data_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.export_product_feedback_account_data_v1(uuid) to service_role;

select cron.schedule('backyrd-feedback-history-retention-v1','47 * * * *',$cron$
  delete from public.product_decision_feedback_snapshots_v1 where expires_at<=now();
  update public.product_feedback_v1 set training_package=null,training_allowed=false,
    training_disposition='pending',training_revision=training_revision+1
    where (training_package is not null or training_allowed) and created_at<now()-interval '30 days';
  update public.product_feedback_v1 set user_correction=null where user_correction is not null and created_at<now()-interval '30 days';
$cron$);
notify pgrst,'reload schema';
