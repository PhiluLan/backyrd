-- Isolated host contracts for the new migration. No production/user fixtures.
create role anon;create role authenticated;create role service_role;
create schema extensions;create extension pgcrypto with schema extensions;
create schema decision_vnext_private;
create table public.backyrd_mood_concepts_v1(concept_key text primary key,active boolean,canonical_label text,display_labels jsonb default '{}');
create table public.backyrd_mood_aliases_v1(concept_key text,normalized_expression text,active boolean);
create table public.backyrd_mood_blocked_expressions_v1(normalized_expression text);
create table public.backyrd_spot_mood_profile_v1(spot_id uuid,concept_key text,community_score numeric,concept_contributors int,eligible_contributors int,rebuilt_at timestamptz);
create table public.favorites(user_id uuid,spot_id uuid);
create table public.test_consent(user_id uuid primary key,granted boolean);
create table decision_vnext_private.product_idempotency_records_v1(auth_user_id uuid,subject_digest text,response_envelope_bytes text,created_at timestamptz default now());
create table decision_vnext_private.product_learning_records_v1(id uuid default gen_random_uuid(),user_id uuid,event_type text,event_id text unique,record jsonb,record_hash text,occurred_at timestamptz);
create table public.backyrd_memory_bridge_outbox_v1(source_type text,source_id text,user_id uuid,canonical_event_type text,occurred_at timestamptz,session_id text,decision_id uuid,spot_id uuid,exposure_rank integer,source_metadata jsonb,state text default 'PENDING',semantic_version text default 'backyrd-product-memory-bridge-v1',unique(source_type,source_id,semantic_version,canonical_event_type));
alter table public.backyrd_memory_bridge_outbox_v1 enable row level security;
alter table decision_vnext_private.product_learning_records_v1 enable row level security;
revoke all on public.backyrd_memory_bridge_outbox_v1,decision_vnext_private.product_learning_records_v1 from public,anon,authenticated,service_role;
create function decision_vnext_private.assert_service_authority_v1() returns void language plpgsql as $$begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'service_only' using errcode='42501';end if;end$$;
create function public.user_has_active_consent_v1(p_user uuid,p_purpose text) returns boolean language sql as $$select coalesce((select granted from public.test_consent where user_id=p_user),false)$$;
create function public.backyrd_memory_bridge_enabled_v1() returns boolean language sql as $$select true$$;
create function public.backyrd_capture_event_time_evidence_v1(p_spot uuid,p_decision uuid) returns jsonb language sql as $$select jsonb_build_object('sourceKind','EVENT_TIME_SPOT_READ','momentSignature','{}'::jsonb,'n4Availability','UNKNOWN','tasteConcepts','[]'::jsonb,'attributionDisposition','NO_EVENT_TIME_N4')$$;
create function public.backyrd_decision_vnext_product_context_v5(uuid,text,text,text,text,text,text,bigint) returns jsonb language plpgsql as $$begin
 if $1<>'11111111-1111-4111-a111-111111111111'::uuid then raise exception 'wrong_actor' using errcode='42501';end if;
 return current_setting('test.context')::jsonb||jsonb_build_object('testDispatch','v5');end$$;
create function public.backyrd_decision_vnext_product_context_v6(uuid,text,text,text,text,text,text,bigint) returns jsonb language sql as $$select public.backyrd_decision_vnext_product_context_v5($1,$2,$3,$4,$5,$6,$7,$8)||jsonb_build_object('testDispatch','v6')$$;
create function public.backyrd_decision_vnext_product_context_v7(uuid,text,text,text,text,text,text,bigint) returns jsonb language sql as $$select public.backyrd_decision_vnext_product_context_v5($1,$2,$3,$4,$5,$6,$7,$8)||jsonb_build_object('testDispatch','v7')$$;
create function public.test_check(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'test_failed:%',label;end if;end$$;

create schema world_knowledge_private;
create table public.spots(id uuid primary key,status text,data_origin text);
create table public.backyrd_taste_concepts_v1(concept_key text primary key);
insert into public.backyrd_taste_concepts_v1 values('place_type.restaurant'),('vibe.cozy');
create table world_knowledge_private.current_projection_pointers(spot_id uuid,manifest_id uuid,manifest_hash text);
create table world_knowledge_private.resolution_manifests(id uuid,manifest_hash text,world_snapshot jsonb,registry_version text,policy_version text);
create function world_knowledge_private.validate_resolution_manifest_v1(p_id uuid) returns jsonb language plpgsql as $$begin
 if current_setting('test.raise_manifest',true)='true' then raise exception 'bad_manifest' using errcode='22023';end if;
 return (select jsonb_build_object('manifestHash',case when current_setting('test.invalid_manifest',true)='true' then 'invalid' else manifest_hash end) from world_knowledge_private.resolution_manifests where id=p_id);end$$;
