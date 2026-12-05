-- Only direct personal abuse in Reviews is actively held; the global AI policy stays shadow.
-- No historical backfill, provider replay or account sanction.
insert into public.safety_policy_versions(policy_key,version,status,policy,activated_at)
values('backyrd-review-prepublication','direct-personal-abuse-v1','active',
 '{"scope":"review","rule":"direct-personal-abuse-v1","action":"temporary_hide","human_review_required":true,"automatic_account_sanctions":false}',now());

create or replace function public.safety_review_direct_abuse_v1(p_text text)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare v_text text;v_clause text;v_word text;v_pattern text;v_spelled text;v_abuse boolean;v_target boolean;
begin
 if nullif(btrim(p_text),'') is null then return false;end if;
 v_text:=lower(normalize(p_text,NFKC));
 v_text:=translate(v_text,chr(8203)||chr(8204)||chr(8205)||chr(65279)||chr(8288),'');
 v_text:=replace(replace(replace(v_text,'ä','ae'),'ö','oe'),'ü','ue');
 v_text:=translate(v_text,'01345@$','oieasas');
 -- Quotes and reported abuse are routed to ordinary contextual review, not this automatic hold.
 v_text:=regexp_replace(v_text,'"[^"]*"|„[^“]*“|«[^»]*»|“[^”]*”',' ','g');
 for v_clause in select value from regexp_split_to_table(v_text,E'[!?;,\n]+|[.][[:space:]]+') value loop
  if v_clause ~ '(^|[^[:alnum:]])(sagte|sagten|zitiert|zitiere|zitat|nannte|nannten|nennt|genannt|beschimpft|beleidigt|bezeichnet|bezeichnen)([^[:alnum:]]|$)' then continue;end if;
  if v_clause ~ '(^|[^[:alnum:]])(fick(t)?[[:space:]]+(dich|euch)|verpiss(t)?[[:space:]]+(dich|euch))([^[:alnum:]]|$)' then return true;end if;
  v_abuse:=false;
  foreach v_word in array array['arschloch','arschloecher','wichser','wichserin','hurensohn','hurensoehne','fotze','fotzen','schlampe','schlampen','idiot','idioten'] loop
   select string_agg(c,'[[:space:]_.~*-]*' order by ord) into v_spelled
    from regexp_split_to_table(v_word,'') with ordinality as chars(c,ord);
   v_pattern:='(^|[^[:alnum:]])'||v_spelled||'([^[:alnum:]]|$)';
   if v_clause ~ v_pattern and not (v_clause ~ ('(^|[^[:alnum:]])(nicht|kein|keine|keinen|keiner|keines|nie)[[:space:]]+((so|wirklich|auch|ein|eine|solche|solcher)[[:space:]]+){0,3}'||v_spelled||'([^[:alnum:]]|$)')) then v_abuse:=true;exit;end if;
  end loop;
  if not v_abuse then continue;end if;
  v_target:=v_clause ~ '(^|[^[:alnum:]])(du|ihr|sie|er|alle|alles|der|die|dieser|diese|das)[[:space:]]+.{0,60}(bist|seid|seit|sind|ist|wart|war|waere|waeren)([^[:alnum:]]|$)'
   or v_clause ~ ('^[[:space:]]*(du|ihr|euch)[[:space:]]+((alle|verdammte|verdammten)[[:space:]]+)?'||v_spelled||'([^[:alnum:]]|$)')
   or v_clause ~ ('^[[:space:]]*'||v_spelled||'[[:space:].]*$')
   or v_clause ~ '(^|[^[:alnum:]])(kellner|kellnerin|bedienung|personal|mitarbeiter|mitarbeiterin|mitarbeiterinnen|besitzer|besitzerin|betreiber|betreiberin|chef|chefin|team)([^[:alnum:]]|$)';
  if v_target then return true;end if;
 end loop;
 return false;
end;$$;
revoke all on function public.safety_review_direct_abuse_v1(text) from public,anon,authenticated,service_role;

create or replace function public.safety_hold_review_direct_abuse_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_text text;v_case uuid;v_policy uuid;v_event uuid;v_explanation text;
begin
 if new.entity_type<>'review' or new.lifecycle_status='removed' then return new;end if;
 if tg_op='UPDATE' and new.content_hash is not distinct from old.content_hash then return new;end if;
 select r.text into v_text from public.reviews r where r.id=new.entity_id;
 if not found or not public.safety_review_direct_abuse_v1(v_text) then return new;end if;
 -- A human's resolution of this exact snapshot remains final.
 if exists(select 1 from public.safety_decision_events e join public.safety_cases c on c.id=e.case_id
  where c.content_item_id=new.id and e.source in ('human','human_admin','appeal_human') and e.metadata->>'source_content_hash'=new.content_hash) then return new;end if;
 if exists(select 1 from public.safety_decision_events e join public.safety_cases c on c.id=e.case_id
  where c.content_item_id=new.id and e.reason_codes @> array['DIRECT_PERSONAL_ABUSE_PREPUBLICATION'] and e.metadata->>'source_content_hash'=new.content_hash) then return new;end if;
 v_case:=public.safety_ensure_text_case_v1(new.id);
 select id into strict v_policy from public.safety_policy_versions where policy_key='backyrd-review-prepublication' and version='direct-personal-abuse-v1' and status='active';
 v_explanation:='Unsere automatische Vorprüfung hat eine möglicherweise persönlich beleidigende Formulierung erkannt. Dein Beitrag ist gespeichert, aber noch nicht öffentlich. Unser Team prüft den Text. Den Stand und die Entscheidung findest du im Safety Center.';
 update public.safety_cases set policy_version_id=v_policy,case_status='needs_review',priority=greatest(priority,80),
  final_action='temporary_hide',final_category='harassment',final_severity=3,final_confidence=null,
  decision_source='automated_policy',explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION',
  explanation_public=v_explanation,explanation_internal='Versionierte direkte Beleidigungsregel. Vorläufige Inhalts-Sperre, keine Feststellung eines Regelverstoßes und keine Kontosanktion.',updated_at=now() where id=v_case;
 update public.safety_content_items set lifecycle_status='hidden' where id=new.id and lifecycle_status not in ('hidden','removed');
 insert into public.safety_signals(case_id,signal_type,provider,model,flagged,categories,scores,source_content_hash)
 values(v_case,'local_policy','backyrd_local_policy','direct-personal-abuse-v1',true,
  '{"policy_category":"harassment_and_bullying","subcategory":"direct_personal_abuse","human_review_required":true}','{}',new.content_hash);
 insert into public.safety_decision_events(case_id,action,category,severity,source,policy_snapshot,reason_codes,metadata)
 values(v_case,'temporary_hide','harassment',3,'automated_policy',
  jsonb_build_object('id',v_policy,'version','direct-personal-abuse-v1','scope','review_prepublication','status','active'),
  array['DIRECT_PERSONAL_ABUSE_PREPUBLICATION','HUMAN_REVIEW_REQUIRED'],
  jsonb_build_object('source_content_hash',new.content_hash,'source_snapshot',to_jsonb(new)-'context'-'created_at'-'updated_at','rule_version','direct-personal-abuse-v1','provisional',true)) returning id into v_event;
 if new.actor_user_id is not null and not exists(select 1 from public.safety_user_notices n where n.user_id=new.actor_user_id and n.metadata->>'review_id'=new.entity_id::text and n.metadata->>'review_text_hash'=encode(sha256(convert_to(v_text,'UTF8')),'hex')) then
  insert into public.safety_user_notices(user_id,case_id,notice_type,title,body,action_label,action_path,metadata)
  values(new.actor_user_id,v_case,'information','Dein Beitrag wird geprüft',v_explanation,'Prüfung ansehen','/safety-center',
   jsonb_build_object('decision_event_id',v_event,'review_id',new.entity_id,'review_text_hash',encode(sha256(convert_to(v_text,'UTF8')),'hex'),'rule_version','direct-personal-abuse-v1'));
 end if;
 return new;
end;$$;
revoke all on function public.safety_hold_review_direct_abuse_v1() from public,anon,authenticated,service_role;
-- AFTER existing queue hooks, still inside the source write transaction. No public visibility window.
create trigger trg_zz_review_direct_abuse_hold_v1 after insert or update on public.safety_content_items
 for each row execute function public.safety_hold_review_direct_abuse_v1();

-- All automated writers, including the immediate image endpoint, must retain
-- the provisional human queue. A human decision remains authoritative.
create or replace function public.safety_preserve_review_abuse_hold_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION' and old.case_status='needs_review'
  and exists(select 1 from public.safety_content_items i where i.id=old.content_item_id and i.lifecycle_status='hidden')
  and not(coalesce(new.decision_source,'') in ('human','human_admin','appeal_human') and new.decided_by is not null) then
  new.case_status:='needs_review';new.final_action:='temporary_hide';
  new.policy_version_id:=old.policy_version_id;new.final_category:=old.final_category;
  new.final_severity:=old.final_severity;new.final_confidence:=old.final_confidence;
  new.decision_source:=old.decision_source;new.explanation_code:=old.explanation_code;
  new.explanation_public:=old.explanation_public;new.explanation_internal:=old.explanation_internal;
  new.decided_at:=old.decided_at;new.decided_by:=old.decided_by;
 end if;
 return new;
end;$$;
revoke all on function public.safety_preserve_review_abuse_hold_v1() from public,anon,authenticated,service_role;
create trigger trg_preserve_review_abuse_hold_v1 before update on public.safety_cases
 for each row execute function public.safety_preserve_review_abuse_hold_v1();

create or replace function public.safety_review_publication_status_v1(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_item public.safety_content_items%rowtype;v_case public.safety_cases%rowtype;v_status text;v_reason text;
begin
 if auth.uid() is null or not exists(select 1 from public.reviews r where r.id=p_review_id and r.user_id=auth.uid()) then
  raise exception 'review_status_not_authorized' using errcode='42501';end if;
 select * into v_item from public.safety_content_items where entity_type='review' and entity_id=p_review_id;
 if not found then return jsonb_build_object('reviewId',p_review_id,'status','UNKNOWN','reason',null);end if;
 select c.* into v_case from public.safety_cases c where c.content_item_id=v_item.id order by c.updated_at desc,c.created_at desc,c.id limit 1;
 v_status:=case when v_item.lifecycle_status='removed' then 'REMOVED' when v_item.lifecycle_status='hidden' then 'PENDING_REVIEW' when v_item.lifecycle_status in ('live','limited') then 'PUBLISHED' else 'UNKNOWN' end;
 v_reason:=case when v_status='PENDING_REVIEW' and v_case.explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION' then 'POSSIBLE_PERSONAL_ABUSE' when v_status='PENDING_REVIEW' then 'MODERATION_REVIEW' else null end;
 return jsonb_build_object('reviewId',p_review_id,'status',v_status,'reason',v_reason,'caseId',v_case.id);
end;$$;
revoke all on function public.safety_review_publication_status_v1(uuid) from public,anon,service_role;
grant execute on function public.safety_review_publication_status_v1(uuid) to authenticated;

create or replace function public.safety_record_automated_evaluation_v2(
 p_case_id uuid,p_expected_content_hash text,p_signals jsonb,p_decision jsonb default null,p_metadata jsonb default '{}',p_lease jsonb default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_case public.safety_cases%rowtype;v_item public.safety_content_items%rowtype;v_policy public.safety_policy_versions%rowtype;
 v_signal jsonb;v_table text;v_owned boolean;v_status text;v_action text;v_preserved boolean:=false;
begin
 if jsonb_typeof(coalesce(p_metadata,'{}'::jsonb)) is distinct from 'object' or octet_length(p_metadata::text)>16384 then raise exception 'invalid_evaluation_metadata';end if;
 if p_case_id is null or nullif(p_expected_content_hash,'') is null or jsonb_typeof(p_signals) is distinct from 'array' or jsonb_array_length(p_signals) not between 1 and 3 or octet_length(p_signals::text)>131072 then raise exception 'invalid_evaluation_evidence' using errcode='22023'; end if;
 if p_lease is not null then
  if p_lease->>'queue' is null or p_lease->>'queue' not in ('text','image') or nullif(p_lease->>'workerId','') is null then raise exception 'invalid_worker_lease' using errcode='22023'; end if;
  v_table:=case p_lease->>'queue' when 'text' then 'safety_text_evaluation_jobs' else 'safety_image_evaluation_jobs' end;
  execute format('select locked_by=$2 and status=''processing'' and case_id=$3 from public.%I where id=$1 for update',v_table) into v_owned using (p_lease->>'jobId')::uuid,p_lease->>'workerId',p_case_id;
  if v_owned is not true then return jsonb_build_object('ok',true,'accepted',false,'reason','lease_lost'); end if;
 end if;
 select * into v_case from public.safety_cases where id=p_case_id for update;
 if not found then raise exception 'case_not_found' using errcode='P0002'; end if;
 select * into v_item from public.safety_content_items where id=v_case.content_item_id for update;
 if not found then raise exception 'content_not_found' using errcode='P0002'; end if;
 if v_item.content_hash is distinct from p_expected_content_hash then return jsonb_build_object('ok',true,'accepted',false,'reason','content_changed'); end if;
 if exists(select 1 from public.safety_decision_events e join public.safety_cases hc on hc.id=e.case_id where hc.content_item_id=v_item.id and e.source in ('human','human_admin','appeal_human') and e.metadata->>'source_content_hash'=p_expected_content_hash) then return jsonb_build_object('ok',true,'accepted',false,'reason','human_or_removed_source');end if;
 if v_item.lifecycle_status in ('removed','deleted') or v_case.case_status in ('appealed','closed') or
  (v_case.decision_source in ('human','human_admin','appeal_human') and v_case.decided_by is not null) then
  return jsonb_build_object('ok',true,'accepted',false,'reason','human_or_removed_source'); end if;
 if v_item.lifecycle_status='hidden' and exists(select 1 from public.safety_decision_events e join public.safety_cases hc on hc.id=e.case_id
  where hc.content_item_id=v_item.id and e.reason_codes @> array['DIRECT_PERSONAL_ABUSE_PREPUBLICATION'] ) then
  return jsonb_build_object('ok',true,'accepted',false,'reason','prepublication_hold_requires_human_review');end if;
 select * into v_policy from public.safety_policy_versions where id=v_case.policy_version_id;
 if not found then raise exception 'evaluation_policy_unavailable'; end if;
 for v_signal in select value from jsonb_array_elements(p_signals) loop
  if jsonb_typeof(v_signal->'model') is distinct from 'string' or jsonb_typeof(v_signal->'signal_type') is distinct from 'string' or jsonb_typeof(v_signal->'provider') is distinct from 'string' or v_signal->>'signal_type' not in ('specialized_moderation','image_multimodal_moderation','local_policy','image_symbol_classifier') or
   v_signal->>'provider' not in ('openai','backyrd_local_policy') or jsonb_typeof(v_signal->'flagged') is distinct from 'boolean'
   or jsonb_typeof(v_signal->'categories') is distinct from 'object' or jsonb_typeof(v_signal->'scores') is distinct from 'object' then raise exception 'invalid_evaluation_signal' using errcode='22023'; end if;
  insert into public.safety_signals(case_id,signal_type,provider,model,model_version,categories,scores,flagged,raw_response,latency_ms,error_code,source_content_hash)
  values(p_case_id,v_signal->>'signal_type',v_signal->>'provider',left(v_signal->>'model',100),left(v_signal->>'model_version',100),v_signal->'categories',v_signal->'scores',(v_signal->>'flagged')::boolean,v_signal->'raw_response',case when jsonb_typeof(v_signal->'latency_ms')='number' then greatest(0,least(120000,(v_signal->>'latency_ms')::integer)) else null end,left(v_signal->>'error_code',100),p_expected_content_hash);
  if v_signal->>'provider'='backyrd_local_policy' and (v_signal->>'flagged')::boolean then
   update public.safety_cases set case_status='needs_review',priority=greatest(priority,60),
    final_category=case when coalesce(final_severity,0)<=coalesce((v_signal->'categories'->>'severity')::integer,3) then coalesce(v_signal->'categories'->>'model_category','harassment') else final_category end,
    final_severity=greatest(coalesce(final_severity,0),coalesce((v_signal->'categories'->>'severity')::integer,3)),
    explanation_code=coalesce(v_signal->'categories'->'reason_codes'->>0,'LOCAL_POLICY_REVIEW_REQUIRED'),updated_at=now() where id=p_case_id;
  end if;
 end loop;
 select * into v_case from public.safety_cases where id=p_case_id;
 if p_decision is not null then
  if jsonb_typeof(p_decision->'category') is distinct from 'string' or jsonb_typeof(p_decision->'severity') is distinct from 'number' or jsonb_typeof(p_decision->'confidence') is distinct from 'number' or jsonb_typeof(p_decision->'reasonCodes') is distinct from 'array' then raise exception 'invalid_automatic_decision' using errcode='22023'; end if;
  v_status:=p_decision->>'caseStatus';v_action:=p_decision->>'finalAction';
  if v_status not in ('decided','needs_review') or v_status is null or v_action not in ('allow','allow_log','temporary_hide') or v_action is null
   or (p_decision->>'severity')::integer not between 0 and 5 or (p_decision->>'confidence')::numeric not between 0 and 1 then raise exception 'invalid_automatic_decision' using errcode='22023'; end if;
  if v_status='needs_review' and v_action='allow' then v_action:='allow_log';end if;
  if v_policy.status='shadow' and v_action<>'allow' then v_action:='allow_log'; end if;
  if exists(select 1 from public.safety_signals where case_id=p_case_id and flagged is true) then
   v_preserved:=v_status<>'needs_review' or coalesce(v_case.final_severity,0)>(p_decision->>'severity')::integer;v_status:='needs_review';if v_action='allow' then v_action:='allow_log';end if;
  end if;
  -- A clean text verdict is not a completed image review. The current image
  -- lease may finish with this transaction; every other current image must pass.
  if v_status='decided' and cardinality(coalesce(v_item.image_urls,'{}'::text[]))>0
   and not(coalesce(p_metadata->>'image_count','0')=cardinality(v_item.image_urls)::text and exists(select 1 from jsonb_array_elements(p_signals) sig where sig->>'signal_type'='image_symbol_classifier' and nullif(sig->>'error_code','') is null))
   and exists(select 1 from public.safety_image_evaluation_jobs j where j.content_item_id=v_item.id and j.source_content_hash=p_expected_content_hash
     and (j.status<>'succeeded' or coalesce(j.result->>'skipped','false')='true')
     and not(coalesce(p_lease->>'queue','')='image' and j.id::text=coalesce(p_lease->>'jobId','')))
  then v_status:='evaluating';v_action:='allow_log';end if;
  update public.safety_cases set case_status=v_status,priority=greatest(priority,case when (p_decision->>'severity')::integer>=5 then 100 when (p_decision->>'severity')::integer>=4 then 80 when v_status='needs_review' then 60 else 0 end),final_action=v_action,final_category=case when v_preserved and coalesce(v_case.final_category,'none')<>'none' then v_case.final_category else p_decision->>'category' end,final_severity=greatest(case when v_preserved then coalesce(v_case.final_severity,0) else 0 end,(p_decision->>'severity')::integer),
   final_confidence=(p_decision->>'confidence')::numeric,decision_source=case when v_policy.status='shadow' then 'automated_shadow' else 'automated_policy' end,
   explanation_code=case when v_preserved then 'CASE_REVIEW_PRESERVED' else p_decision->'reasonCodes'->>0 end,
   explanation_public=case when v_status='needs_review' then 'Der Inhalt wird vorsorglich geprüft.' else null end,
   explanation_internal=left(p_metadata::text,4000),updated_at=now() where id=p_case_id returning * into v_case;
  if v_policy.status='active' and v_case.final_action='temporary_hide' then
   update public.safety_content_items set lifecycle_status='hidden' where id=v_item.id and lifecycle_status in ('live','limited');
  end if;
  insert into public.safety_decision_events(case_id,action,category,severity,confidence,source,policy_snapshot,reason_codes,metadata)
  values(p_case_id,v_case.final_action,v_case.final_category,v_case.final_severity,v_case.final_confidence,v_case.decision_source,
   jsonb_build_object('id',v_policy.id,'version',v_policy.version,'status',v_policy.status,'policy',v_policy.policy),
   array(select jsonb_array_elements_text(coalesce(p_decision->'reasonCodes','[]'::jsonb)))||case when v_preserved then array['CASE_REVIEW_PRESERVED'] else '{}'::text[] end,coalesce(p_metadata,'{}'::jsonb)||jsonb_build_object('source_content_hash',p_expected_content_hash,'source_snapshot',to_jsonb(v_item)-'context'-'created_at'-'updated_at'));
 end if;
 select * into v_case from public.safety_cases where id=p_case_id;
 return jsonb_build_object('ok',true,'accepted',true,'caseId',p_case_id,'caseStatus',v_case.case_status,'finalAction',v_case.final_action,'category',v_case.final_category);
end; $$;
revoke all on function public.safety_record_automated_evaluation_v2(uuid,text,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.safety_record_automated_evaluation_v2(uuid,text,jsonb,jsonb,jsonb,jsonb) to service_role;


create or replace function public.safety_claim_evaluation_jobs_v2(p_queue text,p_worker_id text,p_limit integer default 3)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_table text; v_extra text; v_snapshot text;
begin
 if p_queue not in ('text','image') or p_queue is null or nullif(btrim(p_worker_id),'') is null or length(p_worker_id)>100 or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_worker_claim' using errcode='22023'; end if;
 v_table:=case p_queue when 'text' then 'safety_text_evaluation_jobs' else 'safety_image_evaluation_jobs' end;
 -- A worker's external requests are bounded; ten minutes exceeds its entire request lifetime.
 execute format('with stale as (select id from public.%I where status=''processing'' and locked_at<now()-interval ''10 minutes'' order by locked_at for update skip locked limit 200) update public.%I j set status=case when attempt_count>=5 then ''dead_letter'' else ''failed'' end,available_at=now(),locked_at=null,locked_by=null,last_error=''WORKER_LEASE_EXPIRED'',updated_at=now() from stale where j.id=stale.id',v_table,v_table);
 v_snapshot:=case p_queue when 'text' then ' and (j.content_hash=i.content_hash or j.content_hash=public.safety_text_content_hash_v1(i.id,i.text_content,coalesce(i.locale,''de-CH'')))' else ' and j.image_reference=i.image_urls[j.image_index+1] and (j.source_content_hash is null or j.source_content_hash=i.content_hash)' end;
 v_extra:=case p_queue when 'image' then ',''image_index'',j.image_index,''image_reference'',j.image_reference' else '' end;
 return query execute format('with candidates as (select j.id from public.%I j join public.safety_content_items i on i.id=j.content_item_id join public.safety_cases c on c.id=j.case_id where j.status in (''pending'',''failed'') and j.available_at<=now() and j.attempt_count<5 and i.lifecycle_status not in (''removed'',''deleted'') and c.case_status not in (''appealed'',''closed'') and not exists(select 1 from public.safety_decision_events he join public.safety_cases hc on hc.id=he.case_id where hc.content_item_id=i.id and he.source in (''human'',''human_admin'',''appeal_human'') and he.metadata->>''source_content_hash''=i.content_hash) and not (coalesce(c.decision_source,'''') in (''human'',''human_admin'',''appeal_human'') and c.decided_by is not null) and not (i.lifecycle_status=''hidden'' and c.explanation_code=''DIRECT_PERSONAL_ABUSE_PREPUBLICATION'') %s order by j.created_at for update of j skip locked limit $1), claimed as (update public.%I j set status=''processing'',attempt_count=attempt_count+1,locked_at=now(),locked_by=$2,updated_at=now() from candidates where j.id=candidates.id returning j.*) select jsonb_build_object(''job_id'',j.id,''case_id'',j.case_id,''content_item_id'',j.content_item_id,''attempt_count'',j.attempt_count,''content_hash'',i.content_hash %s) from claimed j join public.safety_content_items i on i.id=j.content_item_id',v_table,v_snapshot,v_table,v_extra) using p_limit,p_worker_id;
end; $$;
revoke all on function public.safety_claim_evaluation_jobs_v2(text,text,integer) from public,anon,authenticated;
grant execute on function public.safety_claim_evaluation_jobs_v2(text,text,integer) to service_role;

create or replace function public.safety_finish_evaluation_job_v2(p_queue text,p_job_id uuid,p_worker_id text,p_success boolean,p_result jsonb default '{}',p_error text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_table text;v_n integer;
begin
 if p_queue not in ('text','image') or p_queue is null or p_job_id is null or nullif(btrim(p_worker_id),'') is null or p_success is null then raise exception 'invalid_worker_completion' using errcode='22023'; end if;
 v_table:=case p_queue when 'text' then 'safety_text_evaluation_jobs' else 'safety_image_evaluation_jobs' end;
 execute format('update public.%I set status=case when $3 then ''succeeded'' when attempt_count>=5 then ''dead_letter'' else ''failed'' end,completed_at=case when $3 then now() else null end,available_at=case when $3 then available_at else now()+make_interval(mins=>least(60,greatest(1,attempt_count*5))) end,locked_at=null,locked_by=null,last_error=case when $3 then null else left(coalesce($5,''WORKER_ERROR''),200) end,result=coalesce($4,''{}''::jsonb),updated_at=now() where id=$1 and status=''processing'' and locked_by=$2',v_table) using p_job_id,p_worker_id,p_success,p_result,p_error;
 get diagnostics v_n=row_count;return v_n=1;
end; $$;
revoke all on function public.safety_finish_evaluation_job_v2(text,uuid,text,boolean,jsonb,text) from public,anon,authenticated;
grant execute on function public.safety_finish_evaluation_job_v2(text,uuid,text,boolean,jsonb,text) to service_role;


-- Existing owner-only Safety Center also lists the provisional hold.
CREATE OR REPLACE FUNCTION "public"."safety_my_actions_v1"("p_limit" integer DEFAULT 100) RETURNS TABLE("case_id" "uuid", "content_item_id" "uuid", "content_type" "text", "entity_type" "text", "entity_id" "uuid", "spot_id" "uuid", "text_content" "text", "image_urls" "text"[], "lifecycle_status" "text", "final_action" "text", "final_category" "text", "final_severity" integer, "explanation_public" "text", "explanation_code" "text", "decided_at" timestamp with time zone, "appeal_id" "uuid", "appeal_status" "text", "appeal_outcome" "text", "appeal_reason" "text", "appeal_statement" "text", "appeal_submitted_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select
    c.id,
    i.id,
    i.content_type,
    i.entity_type,
    i.entity_id,
    i.spot_id,
    i.text_content,
    i.image_urls,
    i.lifecycle_status,
    c.final_action,
    c.final_category,
    c.final_severity,
    c.explanation_public,
    c.explanation_code,
    c.decided_at,
    a.id,
    a.status,
    a.outcome,
    a.appeal_reason,
    a.statement,
    a.submitted_at
  from public.safety_cases c
  join public.safety_content_items i
    on i.id = c.content_item_id
  left join lateral (
    select appeal.*
    from public.safety_appeals appeal
    where appeal.case_id = c.id
      and appeal.appellant_user_id = auth.uid()
    order by appeal.submitted_at desc
    limit 1
  ) a on true
  where i.actor_user_id = auth.uid()
    and (c.case_status = 'decided' or (c.case_status='needs_review' and c.explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION' and i.lifecycle_status='hidden'))
    and (
      c.final_action in (
        'limit',
        'temporary_hide',
        'remove'
      )
      or a.id is not null
    )
  order by greatest(
    coalesce(a.reviewed_at, '-infinity'::timestamptz),
    coalesce(a.submitted_at, '-infinity'::timestamptz),
    coalesce(c.decided_at, c.updated_at, '-infinity'::timestamptz)
  ) desc
  limit greatest(
    1,
    least(coalesce(p_limit, 100), 500)
  );
end;
$$;

-- No additional client-triggered provider pass while a human hold is pending.
create or replace function public.safety_register_content_snapshot_v1(
 p_entity_type text,p_entity_id uuid,p_content_type text,p_actor_user_id uuid default null,p_spot_id uuid default null,
 p_text_content text default null,p_image_urls text[] default '{}',p_source_surface text default null,p_source_context jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_owner uuid;v_item public.safety_content_items%rowtype;v_case public.safety_cases%rowtype;
begin
 if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501';end if;
 case p_entity_type
  when 'review' then select user_id into v_owner from public.reviews where id=p_entity_id;
  when 'social_post' then
   if public.social_post_is_visible_v1(p_entity_id) is not true then raise exception 'content_not_available' using errcode='42501';end if;
   select user_id into v_owner from public.social_posts where id=p_entity_id;
  when 'profile' then select id into v_owner from public.profiles where id=p_entity_id;
  else raise exception 'unsupported_safety_source' using errcode='22023';
 end case;
 if v_owner is null then raise exception 'content_not_found' using errcode='P0002';end if;
 if v_owner<>auth.uid() and public.safety_is_admin_v1() is not true then raise exception 'source_owner_required' using errcode='42501';end if;
 select * into v_item from public.safety_content_items where entity_type=p_entity_type and entity_id=p_entity_id order by created_at limit 1;
 if not found then raise exception 'safety_registry_unavailable';end if;
 -- Do not overwrite canonical text, photos, author, location or lifecycle from request fields.
 select * into v_case from public.safety_cases where content_item_id=v_item.id order by created_at desc,id desc limit 1;
 if not found then raise exception 'safety_case_unavailable';end if;
 return jsonb_build_object('ok',true,'content_item_id',v_item.id,'case_id',v_case.id,
  'analysis_required',cardinality(coalesce(v_item.image_urls,'{}'::text[]))>0 and v_case.case_status in ('queued','evaluating','needs_review','failed') and v_item.lifecycle_status not in ('removed','deleted') and not (v_item.lifecycle_status='hidden' and v_case.explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION'),
  'media_count',cardinality(coalesce(v_item.image_urls,'{}'::text[])));
end;$$;

notify pgrst,'reload schema';
