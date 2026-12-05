-- Authoritative version of actual moderation input, never request metadata/lifecycle.
create or replace function public.safety_content_snapshot_hash_v2(p_item public.safety_content_items)
returns text language sql immutable set search_path=pg_catalog,public as $$
 select encode(sha256(convert_to(jsonb_build_object('contract','safety-content-v2','type',p_item.content_type,'entity_type',p_item.entity_type,
  'entity_id',p_item.entity_id,'actor',p_item.actor_user_id,'spot',p_item.spot_id,'locale',p_item.locale,'text',p_item.text_content,'images',p_item.image_urls)::text,'UTF8')),'hex');
$$;
revoke all on function public.safety_content_snapshot_hash_v2(public.safety_content_items) from public,anon,authenticated;
grant execute on function public.safety_content_snapshot_hash_v2(public.safety_content_items) to service_role;
create or replace function public.safety_stamp_content_hash_v2()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin new.content_hash:=public.safety_content_snapshot_hash_v2(new);return new;end;$$;
revoke all on function public.safety_stamp_content_hash_v2() from public,anon,authenticated,service_role;
-- Runs after the existing BEFORE actor synchronization.
create trigger trg_zz_safety_snapshot_hash_v2 before insert or update on public.safety_content_items
 for each row execute function public.safety_stamp_content_hash_v2();
-- Existing queue triggers do NOT listen to content_hash. Backfill before replacing
-- them, so migration never mass-resubmits historical content to a provider.
do $$declare v_n integer;v_total integer:=0;begin
 for n in 1..20 loop
  with candidates as (select id from public.safety_content_items i where content_hash is distinct from public.safety_content_snapshot_hash_v2(i) order by id for update skip locked limit 500)
  update public.safety_content_items i set content_hash=public.safety_content_snapshot_hash_v2(i) from candidates c where i.id=c.id;
  get diagnostics v_n=row_count;v_total:=v_total+v_n;exit when v_n=0;
 end loop;
 if exists(select 1 from public.safety_content_items i where content_hash is distinct from public.safety_content_snapshot_hash_v2(i)) then raise exception 'safety_snapshot_backfill_incomplete';end if;
 raise notice 'Safety snapshot backfill complete: % rows; no provider jobs submitted',v_total;
end$$;
alter table public.safety_image_evaluation_jobs add column source_content_hash text;
alter table public.safety_signals add column source_content_hash text;
-- Cross-client visibility: UI filtering is not an authorization boundary.
-- Existing permissive policies still apply; these restrictions never grant access.
create or replace function public.safety_content_is_readable_v1(p_entity_type text,p_entity_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select case when coalesce(public.safety_is_admin_v1(),false) then true
  when p_entity_type='review' then p_entity_id=any(public.safety_visible_entity_ids_v1('review',array[p_entity_id]))
  when p_entity_type='social_post' then p_entity_id=any(public.safety_visible_social_post_ids_v1(array[p_entity_id]))
  when p_entity_type='review_comment' then auth.uid() is not null and p_entity_id=any(public.safety_visible_entity_ids_v1('review_comment',array[p_entity_id])) and exists(select 1 from public.review_comments c where c.id=p_entity_id and c.review_id=any(public.safety_visible_entity_ids_v1('review',array[c.review_id])))
  when p_entity_type='social_comment' then auth.uid() is not null and p_entity_id=any(public.safety_visible_entity_ids_v1('social_comment',array[p_entity_id])) and exists(select 1 from public.social_comments c where c.id=p_entity_id and public.social_post_is_visible_v1(c.post_id))
  else false end;
$$;
revoke all on function public.safety_content_is_readable_v1(text,uuid) from public;
grant execute on function public.safety_content_is_readable_v1(text,uuid) to anon,authenticated,service_role;

create policy reviews_safety_visibility_v1 on public.reviews as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('review',id));
create policy review_photos_safety_visibility_v1 on public.review_photos as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('review',review_id));
create policy social_posts_safety_visibility_v1 on public.social_posts as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('social_post',id));
create policy social_media_safety_visibility_v1 on public.social_post_media as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('social_post',post_id));

-- The legacy feed uses this canonical helper; include parent Review eligibility
-- for its Moment mirrors instead of relying on callers to remember a second filter.
create or replace function public.safety_visible_entity_ids_v1(p_entity_type text,p_entity_ids uuid[])
returns uuid[] language sql stable security definer set search_path=pg_catalog,public as $$
 select case when p_entity_type='social_post' then public.safety_visible_social_post_ids_v1(p_entity_ids)
 else (select coalesce(array_agg(candidate_id),'{}'::uuid[])
  from unnest(coalesce(p_entity_ids,'{}'::uuid[])) as candidate_id
  where not exists(select 1 from public.safety_content_items i where i.entity_type=p_entity_type
   and i.entity_id=candidate_id and i.lifecycle_status in ('hidden','removed'))) end;
$$;

-- A terminal technical failure is a human-review task, never a clean verdict.
create or replace function public.safety_escalate_exhausted_evaluation_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_case public.safety_cases%rowtype; v_lifecycle text;v_item public.safety_content_items%rowtype;
begin
 if new.status<>'dead_letter' then return new; end if;
 if tg_op='UPDATE' and old.status='dead_letter' then return new; end if;
 select * into v_case from public.safety_cases where id=new.case_id for update;
 if not found or v_case.case_status in ('appealed','closed') or
  (v_case.decision_source in ('human','human_admin','appeal_human') and v_case.decided_by is not null) then return new; end if;
 select * into v_item from public.safety_content_items where id=v_case.content_item_id;
 v_lifecycle:=v_item.lifecycle_status;
 if tg_table_name='safety_image_evaluation_jobs' then
  if not(new.image_reference=any(v_item.image_urls)) or (new.source_content_hash is not null and new.source_content_hash is distinct from v_item.content_hash) then return new;end if;
 else
  if new.content_hash is distinct from v_item.content_hash and new.content_hash is distinct from public.safety_text_content_hash_v1(v_item.id,v_item.text_content,coalesce(v_item.locale,'de-CH')) then return new;end if;
 end if;
 if v_lifecycle in ('removed','deleted') then return new; end if;
 insert into public.safety_signals(case_id,signal_type,provider,model,flagged,categories,raw_response,error_code)
 values(new.case_id,'evaluation_failure','backyrd_runtime','evaluation-recovery-v1',true,
  jsonb_build_object('technical_failure',true,'requires_human_review',true),
  jsonb_build_object('queue',tg_table_name,'job_id',new.id),'EVALUATION_RETRIES_EXHAUSTED');
 update public.safety_cases set case_status='needs_review',priority=greatest(priority,50),
  explanation_code=case when explanation_code is null or explanation_code='NO_POLICY_VIOLATION' then 'EVALUATION_RETRIES_EXHAUSTED' else explanation_code end,
  updated_at=now() where id=new.case_id;
 return new;
end;
$$;
revoke all on function public.safety_escalate_exhausted_evaluation_v1() from public,anon,authenticated,service_role;
create trigger trg_safety_escalate_exhausted_text after insert or update of status on public.safety_text_evaluation_jobs
 for each row execute function public.safety_escalate_exhausted_evaluation_v1();
create trigger trg_safety_escalate_exhausted_image after insert or update of status on public.safety_image_evaluation_jobs
 for each row execute function public.safety_escalate_exhausted_evaluation_v1();

-- Definer Public Web reads obey the same human moderation decision.
create or replace function public.backyrd_web_spot_detail_v1(p_spot_id uuid)
returns jsonb
language sql
stable
security definer
set search_path=public,pg_catalog
as $$
  with selected_spot as (
    select
      s.id,
      s.name,
      s.address,
      s.city,
      s.country,
      s.header_photo_path,
      s.price_level,
      s.website,
      s.phone,
      c.id as category_id,
      c.name as category_name,
      ec.effective_description,
      ec.description_source
    from public.spots s
    left join public.categories c on c.id=s.category_id
    left join public.spot_effective_content_v1 ec on ec.spot_id=s.id
    where s.id=p_spot_id
      and s.status='approved'
      and coalesce(s.data_origin,'LEGACY') not in ('TEST','FIXTURE')
      and public.distribution_trust_entity_is_eligible_v1('spot',s.id,'discovery')
    limit 1
  ), mood_rows as (
    select nullif(trim(r.mood_a),'') as mood
    from public.reviews r
    where r.id=any(public.safety_visible_entity_ids_v1('review',array[r.id])) and r.spot_id=p_spot_id and nullif(trim(r.mood_a),'') is not null
    union all
    select nullif(trim(r.mood_b),'') as mood
    from public.reviews r
    where r.id=any(public.safety_visible_entity_ids_v1('review',array[r.id])) and r.spot_id=p_spot_id and nullif(trim(r.mood_b),'') is not null
  ), mood_counts as (
    select mood,count(*)::bigint as mood_count
    from mood_rows
    group by mood
  )
  select jsonb_build_object(
    'spot',jsonb_build_object(
      'id',s.id,
      'name',s.name,
      'address',s.address,
      'city',s.city,
      'country',s.country,
      'header_photo_path',s.header_photo_path,
      'price_level',s.price_level,
      'website',s.website,
      'phone',s.phone,
      'email',null,
      'description',s.effective_description,
      'description_source',s.description_source,
      'category',case when s.category_id is null then null else jsonb_build_object(
        'id',s.category_id,'name',s.category_name
      ) end
    ),
    'opening_hours',coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week',h.day_of_week,
        'open_time',h.open_time,
        'close_time',h.close_time,
        'idx',h.idx
      ) order by array_position(array['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag'],h.day_of_week),h.open_time nulls last,h.idx)
      from public.spot_hours h where h.spot_id=s.id
    ),'[]'::jsonb),
    'photos',coalesce((
      select jsonb_agg(jsonb_build_object('id',sp.id,'url',sp.url) order by sp.created_at asc nulls last)
      from public.spot_photos sp
      where sp.spot_id=s.id and nullif(trim(sp.url),'') is not null
    ),'[]'::jsonb),
    'top_moods',coalesce((
      select jsonb_agg(jsonb_build_object(
        'mood_id',mc.mood,'token',mc.mood,'count',mc.mood_count
      ) order by mc.mood_count desc,mc.mood asc)
      from (select mood,mood_count from mood_counts order by mood_count desc,mood asc limit 8) mc
    ),'[]'::jsonb),
    'reviews',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,
        'text',r.text,
        'mood_a',nullif(trim(r.mood_a),''),
        'mood_b',nullif(trim(r.mood_b),''),
        'created_at',r.created_at,
        'user',jsonb_build_object('first_name',case when p.id=any(public.safety_visible_entity_ids_v1('profile',array[p.id])) then p.first_name else 'Mitglied' end),
        'photos',case when nullif(trim(coalesce(r.photo_path,'')),'') is null then '[]'::jsonb
          else jsonb_build_array(jsonb_build_object('url',r.photo_path)) end
      ) order by r.created_at desc)
      from public.reviews r
      left join public.profiles p on p.id=r.user_id
      where r.id=any(public.safety_visible_entity_ids_v1('review',array[r.id])) and r.spot_id=s.id
    ),'[]'::jsonb)
  )
  from selected_spot s;
$$;

-- Versioned worker contract: reclaim crashed leases, never acknowledge another worker's job.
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
 return query execute format('with candidates as (select j.id from public.%I j join public.safety_content_items i on i.id=j.content_item_id join public.safety_cases c on c.id=j.case_id where j.status in (''pending'',''failed'') and j.available_at<=now() and j.attempt_count<5 and i.lifecycle_status not in (''removed'',''deleted'') and c.case_status not in (''appealed'',''closed'') and not exists(select 1 from public.safety_decision_events he join public.safety_cases hc on hc.id=he.case_id where hc.content_item_id=i.id and he.source in (''human'',''human_admin'',''appeal_human'') and he.metadata->>''source_content_hash''=i.content_hash) and not (coalesce(c.decision_source,'''') in (''human'',''human_admin'',''appeal_human'') and c.decided_by is not null) %s order by j.created_at for update of j skip locked limit $1), claimed as (update public.%I j set status=''processing'',attempt_count=attempt_count+1,locked_at=now(),locked_by=$2,updated_at=now() from candidates where j.id=candidates.id returning j.*) select jsonb_build_object(''job_id'',j.id,''case_id'',j.case_id,''content_item_id'',j.content_item_id,''attempt_count'',j.attempt_count,''content_hash'',i.content_hash %s) from claimed j join public.safety_content_items i on i.id=j.content_item_id',v_table,v_snapshot,v_table,v_extra) using p_limit,p_worker_id;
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

-- One transactional sink for automatic evidence and decisions, shared by both workers.
-- Locks bind the content snapshot and human resolution; a stale model response is discarded.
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

-- A human can correct an automatic clearance, with a reason and an appeal entry point.
CREATE OR REPLACE FUNCTION "public"."safety_admin_decide_user_content_v1"("p_case_id" "uuid", "p_action" "text", "p_category" "text" DEFAULT NULL::"text", "p_severity" integer DEFAULT NULL::integer, "p_confidence" numeric DEFAULT NULL::numeric, "p_public_explanation" "text" DEFAULT NULL::"text", "p_internal_explanation" "text" DEFAULT NULL::"text", "p_reason_codes" "text"[] DEFAULT '{}'::"text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_decision_event_id uuid;
  v_case public.safety_cases%rowtype;
  v_item public.safety_content_items%rowtype;
  v_lifecycle_status text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if public.safety_is_admin_v1() is not true then
    raise exception 'admin_required';
  end if;

  if p_action is null or p_action not in (
    'allow',
    'limit',
    'temporary_hide',
    'remove'
  ) then
    raise exception 'invalid_action';
  end if;

  if p_action in ('limit','temporary_hide','remove') and length(btrim(coalesce(p_public_explanation,''))) not between 10 and 2000 then raise exception 'public_reason_required' using errcode='22023'; end if;

  select *
  into v_case
  from public.safety_cases
  where id = p_case_id
  for update;

  if v_case.id is null then
    raise exception 'case_not_found';
  end if;

  if v_case.case_status in ('decided','closed') and v_case.decision_source in ('human','human_admin','appeal_human') and v_case.decided_by is not null then
    raise exception 'case_already_decided';
  end if;

  select *
  into v_item
  from public.safety_content_items
  where id = v_case.content_item_id
  for update;

  if v_item.id is null then
    raise exception 'content_item_not_found';
  end if;

  if v_item.entity_type = 'spot_owner_change' then
    raise exception 'owner_change_requires_owner_enforcement';
  end if;

  v_lifecycle_status := case p_action
    when 'allow' then 'live'
    when 'limit' then 'limited'
    when 'temporary_hide' then 'hidden'
    when 'remove' then 'removed'
  end;

  update public.safety_content_items
  set lifecycle_status = v_lifecycle_status
  where id = v_item.id;

  update public.safety_cases
  set
    case_status = 'decided',
    final_action = p_action,
    final_category = coalesce(
      p_category,
      final_category
    ),
    final_severity = coalesce(
      p_severity,
      final_severity
    ),
    final_confidence = coalesce(
      p_confidence,
      final_confidence
    ),
    decision_source = 'human',
    explanation_code = concat(
      'HUMAN_USER_CONTENT_',
      upper(p_action)
    ),
    explanation_public = nullif(
      trim(coalesce(p_public_explanation, '')),
      ''
    ),
    explanation_internal = nullif(
      trim(coalesce(p_internal_explanation, '')),
      ''
    ),
    decided_by = auth.uid(),
    decided_at = now(),
    updated_at = now()
  where id = p_case_id;

  insert into public.safety_decision_events(
    case_id,
    actor_user_id,
    action,
    category,
    severity,
    confidence,
    source,
    policy_snapshot,
    reason_codes,
    metadata
  )
  values(
    p_case_id,
    auth.uid(),
    p_action,
    coalesce(p_category, v_case.final_category),
    coalesce(p_severity, v_case.final_severity),
    coalesce(p_confidence, v_case.final_confidence),
    'human',
    '{}'::jsonb,
    case
      when coalesce(array_length(p_reason_codes, 1), 0) = 0
        then array[
          'HUMAN_REVIEW',
          concat(
            'HUMAN_ACTION_',
            upper(p_action)
          )
        ]::text[]
      else p_reason_codes
    end,
    jsonb_build_object(
      'content_item_id', v_item.id,
      'entity_type', v_item.entity_type,
      'entity_id', v_item.entity_id,
      'spot_id', v_item.spot_id,
      'source_content_hash',v_item.content_hash,
      'source_snapshot',to_jsonb(v_item)-'context'-'created_at'-'updated_at',
      'lifecycle_status', v_lifecycle_status
    )
  ) returning id into v_decision_event_id;

  update public.safety_user_reports
  set
    report_status = case
      when p_action = 'allow'
        then 'resolved_no_violation'
      else 'resolved_actioned'
    end,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    resolution_note = nullif(
      trim(coalesce(p_public_explanation, '')),
      ''
    ),
    updated_at = now()
  where case_id = p_case_id
    and report_status in (
      'submitted',
      'attached_to_case',
      'under_review'
    );

  -- Existing safety_decision_notice_trigger creates the author notice transactionally.
  return jsonb_build_object(
    'ok', true,
    'case_id', p_case_id,
    'content_item_id', v_item.id,
    'entity_type', v_item.entity_type,
    'entity_id', v_item.entity_id,
    'final_action', p_action,
    'lifecycle_status', v_lifecycle_status
  );
end;
$$;


-- The single authenticated UGC decision entry point binds what the Admin actually saw.
create or replace function public.safety_admin_decide_user_content_v2(
 p_case_id uuid,p_expected_content_hash text,p_action text,p_category text default null,p_severity integer default null,
 p_confidence numeric default null,p_public_explanation text default null,p_internal_explanation text default null,p_reason_codes text[] default '{}'
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_case public.safety_cases%rowtype;v_item public.safety_content_items%rowtype;
begin
 if auth.uid() is null or public.safety_is_admin_v1() is not true then raise exception 'admin_required' using errcode='42501';end if;
 select * into v_case from public.safety_cases where id=p_case_id for update;
 if not found then raise exception 'case_not_found' using errcode='P0002';end if;
 select * into v_item from public.safety_content_items where id=v_case.content_item_id for update;
 if not found then raise exception 'content_item_not_found' using errcode='P0002';end if;
 if v_case.case_status='appealed' or exists(select 1 from public.safety_appeals where case_id=p_case_id and status in ('submitted','in_review')) then raise exception 'appeal_requires_review' using errcode='22023';end if;
 if nullif(p_expected_content_hash,'') is null or v_item.content_hash is distinct from p_expected_content_hash then raise exception 'content_changed_review_again' using errcode='40001';end if;
 if v_case.case_status='decided' and v_case.decision_source='human' and v_case.decided_by=auth.uid() and v_case.final_action=p_action
  and v_case.explanation_public is not distinct from nullif(btrim(p_public_explanation),'')
  and v_case.explanation_internal is not distinct from nullif(btrim(p_internal_explanation),'')
  and v_case.final_category is not distinct from coalesce(p_category,v_case.final_category)
  and v_case.final_severity is not distinct from coalesce(p_severity,v_case.final_severity)
  and v_case.final_confidence is not distinct from coalesce(p_confidence,v_case.final_confidence)
  and exists(select 1 from public.safety_decision_events e where e.case_id=p_case_id and e.actor_user_id=auth.uid() and e.source='human' and e.action=p_action and e.metadata->>'source_content_hash'=p_expected_content_hash) then
  return jsonb_build_object('ok',true,'case_id',p_case_id,'already_decided',true,'action',p_action);end if;
 if p_action='allow' and v_item.lifecycle_status in ('hidden','removed') and exists(select 1 from public.safety_decision_events e join public.safety_cases hc on hc.id=e.case_id where hc.content_item_id=v_item.id and hc.id<>v_case.id and e.source in ('human','human_admin','appeal_human') and (e.metadata->>'source_content_hash'=p_expected_content_hash or e.metadata->>'source_content_hash' is null)) then raise exception 'existing_decision_use_appeal' using errcode='22023';end if;
 if p_action in ('limit','temporary_hide','remove') and (nullif(btrim(p_category),'') is null or p_category='none') then raise exception 'moderation_category_required' using errcode='22023';end if;
 return public.safety_admin_decide_user_content_v1(p_case_id,p_action,p_category,p_severity,p_confidence,p_public_explanation,p_internal_explanation,p_reason_codes);
end;$$;
revoke all on function public.safety_admin_decide_user_content_v2(uuid,text,text,text,integer,numeric,text,text,text[]) from public,anon;
grant execute on function public.safety_admin_decide_user_content_v2(uuid,text,text,text,integer,numeric,text,text,text[]) to authenticated;
-- Retain one private implementation, not a client bypass around the snapshot check.
revoke all on function public.safety_admin_decide_user_content_v1(uuid,text,text,integer,numeric,text,text,text[]) from public,anon,authenticated;

-- Client input is a notification, never authority over another entity's evidence.
-- Source-table triggers own snapshots and queues. Preserve the existing client RPC shape.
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
  'analysis_required',cardinality(coalesce(v_item.image_urls,'{}'::text[]))>0 and v_case.case_status in ('queued','evaluating','needs_review','failed') and v_item.lifecycle_status not in ('removed','deleted'),
  'media_count',cardinality(coalesce(v_item.image_urls,'{}'::text[])));
end;$$;
revoke all on function public.safety_register_content_snapshot_v1(text,uuid,text,uuid,uuid,text,text[],text,jsonb) from public,anon;
grant execute on function public.safety_register_content_snapshot_v1(text,uuid,text,uuid,uuid,text,text[],text,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION "public"."safety_capture_human_violation_v1"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_user_id uuid;
  v_case_id uuid;
  v_points integer;
  v_event_id uuid;
  v_is_human boolean;
begin
  v_is_human :=
    coalesce(new.source, '') ilike 'human%'
    or coalesce(new.reason_codes, '{}'::text[])
      && array['HUMAN_REVIEW']::text[];

  if not v_is_human then
    return new;
  end if;

  if new.action not in (
    'limit',
    'temporary_hide',
    'remove'
  ) then
    return new;
  end if;

  v_case_id := new.case_id;

  select content.actor_user_id
  into v_user_id
  from public.safety_cases safety_case
  join public.safety_content_items content
    on content.id = safety_case.content_item_id
  where safety_case.id = v_case_id;

  if v_user_id is null then
    return new;
  end if;

  v_points :=
    case new.action
      when 'limit' then 1
      when 'temporary_hide' then 2
      when 'remove' then 3
      else 0
    end
    + case
        when coalesce(new.severity, 0) >= 4 then 1
        else 0
      end;

  insert into public.safety_user_enforcement_events(
    user_id,
    case_id,
    decision_event_id,
    event_type,
    points,
    category,
    severity,
    action,
    reason,
    metadata
  )
  values(
    v_user_id,
    v_case_id,
    new.id,
    'violation_confirmed',
    v_points,
    new.category,
    new.severity,
    new.action,
    'Human content decision; no account measure implied',
    jsonb_build_object(
      'source', new.source,
      'reason_codes', new.reason_codes,
      'policy_snapshot', new.policy_snapshot
    )
  )
  on conflict do nothing
  returning id into v_event_id;

  -- Content decisions are not account decisions. Keep the historical evidence,
  -- but an accountable Admin must issue any account measure separately.

  return new;
end;
$$;


revoke all on function public.safety_apply_repeat_offender_policy_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Every public Review field and attachment is registered from the source.
CREATE OR REPLACE FUNCTION "public"."safety_sync_source_to_registry_v2"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
declare
  v_images text[] := '{}'::text[];
  v_text text;
  v_actor uuid;
  v_spot uuid;
  v_content_type text;
  v_entity_type text;
  v_entity_id uuid;
  v_lifecycle text := 'live';
begin
  if tg_op = 'DELETE' then
    v_entity_id := case
      when tg_table_name = 'spot_photos'
        then public.safety_stable_entity_uuid_v1(
          'spot_photo',
          old.id::text
        )
      else old.id::uuid
    end;

    update public.safety_content_items
    set lifecycle_status = 'removed'
    where entity_type = case tg_table_name
      when 'social_posts' then 'social_post'
      when 'social_comments' then 'social_comment'
      when 'reviews' then 'review'
      when 'review_comments' then 'review_comment'
      when 'profiles' then 'profile'
      when 'spot_photos' then 'spot_photo'
      else tg_table_name
    end
      and entity_id = v_entity_id;

    return old;
  end if;

  if tg_table_name = 'social_posts' then
    v_content_type := 'moment';
    v_entity_type := 'social_post';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_spot := new.spot_id;
    v_text := concat_ws(E'\n',nullif(btrim(new.caption),''),nullif(array_to_string(new.mood_tags,' · '),''));

    select coalesce(
      array_agg(m.storage_path order by m.sort_order)
        filter (
          where nullif(trim(m.storage_path), '') is not null
        ),
      '{}'::text[]
    )
    into v_images
    from public.social_post_media m
    where m.post_id = new.id;

    v_lifecycle := case new.status
      when 'hidden' then 'hidden'
      when 'deleted' then 'removed'
      when 'draft' then 'limited'
      else 'live'
    end;

  elsif tg_table_name = 'social_comments' then
    v_content_type := 'comment';
    v_entity_type := 'social_comment';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_text := new.body;
    v_lifecycle := case new.status
      when 'hidden' then 'hidden'
      when 'deleted' then 'removed'
      else 'live'
    end;

  elsif tg_table_name = 'reviews' then
    v_content_type := 'review';
    v_entity_type := 'review';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_spot := new.spot_id;
    v_text := concat_ws(E'\n',nullif(btrim(new.text),''),nullif(btrim(new.mood_a),''),nullif(btrim(new.mood_b),''));

    select coalesce(array_agg(url order by created_at,id),array_remove(array[nullif(btrim(new.photo_path),'')],null))
    into v_images from public.review_photos where review_id=new.id and nullif(btrim(url),'') is not null;

    if exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'reviews'
        and column_name = 'moderation_status'
    ) then
      v_lifecycle := case
        when to_jsonb(new)->>'moderation_status' = 'hidden'
          then 'hidden'
        when to_jsonb(new)->>'moderation_status' = 'flagged'
          then 'limited'
        else 'live'
      end;
    end if;

  elsif tg_table_name = 'review_comments' then
    v_content_type := 'comment';
    v_entity_type := 'review_comment';
    v_entity_id := new.id;
    v_actor := new.user_id;
    v_text := new.text;

    select r.spot_id
    into v_spot
    from public.reviews r
    where r.id = new.review_id;

  elsif tg_table_name = 'profiles' then
    v_content_type := 'profile';
    v_entity_type := 'profile';
    v_entity_id := new.id;
    v_actor := new.id;

    v_text := concat_ws(
      E'\n',
      nullif(trim(coalesce(new.display_name, '')), ''),
      nullif(trim(coalesce(new.first_name, '')), ''),
      nullif(trim(coalesce(new.username, '')), ''),
      nullif(trim(coalesce(new.bio, '')), ''),
      nullif(trim(coalesce(new.interests, '')), ''),
      nullif(trim(coalesce(new.personality, '')), '')
    );

    v_images := array_remove(
      array[
        nullif(trim(coalesce(new.avatar_url, '')), ''),
        nullif(trim(coalesce(new.header_photo_url, '')), '')
      ],
      null
    );

  elsif tg_table_name = 'spot_photos' then
    v_content_type := 'spot';
    v_entity_type := 'spot_photo';
    v_entity_id := public.safety_stable_entity_uuid_v1(
      'spot_photo',
      new.id::text
    );
    v_actor := new.uploaded_by;
    v_spot := new.spot_id;

    if nullif(trim(coalesce(new.url, '')), '') is not null then
      v_images := array[new.url];
    end if;

  else
    return new;
  end if;

  perform public.safety_upsert_registry_item_v2(
    v_content_type,
    v_entity_type,
    v_entity_id,
    v_actor,
    v_spot,
    v_text,
    v_images,
    'de-CH',
    jsonb_build_object(
      'registry_version', 'v2',
      'source_table', tg_table_name,
      'source_operation', tg_op,
      'synced_at', now()
    ),
    v_lifecycle
  );

  return new;
end;
$$;
create or replace function public.safety_refresh_review_registry_media_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_id uuid;v_review public.reviews%rowtype;v_images text[];v_lifecycle text;
begin
 for v_id in select distinct id from unnest(case tg_op when 'INSERT' then array[new.review_id] when 'DELETE' then array[old.review_id] else array[old.review_id,new.review_id] end) id loop
  select * into v_review from public.reviews where id=v_id;
  if not found then continue;end if;
  select coalesce(array_agg(url order by created_at,id),array_remove(array[nullif(btrim(v_review.photo_path),'')],null)) into v_images
   from public.review_photos where review_id=v_id and nullif(btrim(url),'') is not null;
  select lifecycle_status into v_lifecycle from public.safety_content_items where entity_type='review' and entity_id=v_id;
  perform public.safety_upsert_registry_item_v2('review','review',v_id,v_review.user_id,v_review.spot_id,
   concat_ws(E'\n',nullif(btrim(v_review.text),''),nullif(btrim(v_review.mood_a),''),nullif(btrim(v_review.mood_b),'')),v_images,'de-CH',
   jsonb_build_object('source_table','review_photos','source_operation',tg_op),coalesce(v_lifecycle,'live'));
 end loop;
 return case when tg_op='DELETE' then old else new end;
end;$$;
revoke all on function public.safety_refresh_review_registry_media_v1() from public,anon,authenticated,service_role;
create trigger trg_safety_registry_review_media_v1 after insert or update or delete on public.review_photos
 for each row execute function public.safety_refresh_review_registry_media_v1();


-- Views execute function privilege checks as their caller. Expose only this
-- bounded moderation-visibility predicate, not the legacy generic ID endpoint.
create or replace function public.safety_public_entity_visible_v2(p_entity_type text,p_entity_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select case when p_entity_type in ('review','review_comment','profile','spot_photo')
 then p_entity_id=any(public.safety_visible_entity_ids_v1(p_entity_type,array[p_entity_id])) else false end;
$$;
revoke all on function public.safety_public_entity_visible_v2(text,uuid) from public;
grant execute on function public.safety_public_entity_visible_v2(text,uuid) to anon,authenticated,service_role;

-- Prevent definer views from bypassing moderation or the Admin boundary.
CREATE OR REPLACE VIEW "public"."admin_user_overview_v1" AS
 SELECT "id" AS "user_id",
    "display_name",
    "username",
    "first_name",
    "last_name",
    "avatar_url",
    "city",
    "country",
    "created_at",
    ( SELECT "count"(*) AS "count"
           FROM "public"."spots" "s"
          WHERE ("s"."owner_id" = "p"."id")) AS "owned_spots_count",
    ( SELECT "count"(*) AS "count"
           FROM "public"."reviews" "r"
          WHERE ("r"."user_id" = "p"."id")) AS "reviews_count",
    ( SELECT "count"(*) AS "count"
           FROM "public"."user_taste_concepts_v2" "t"
          WHERE ("t"."user_id" = "p"."id")) AS "taste_concepts_count",
    ( SELECT "max"("t"."updated_at") AS "max"
           FROM "public"."user_taste_concepts_v2" "t"
          WHERE ("t"."user_id" = "p"."id")) AS "taste_updated_at"
   FROM "public"."profiles" "p" WHERE public.safety_is_admin_v1() is true;
CREATE OR REPLACE VIEW "public"."spot_moods_agg_reviews_v1" AS
 WITH "mood_rows" AS (
         SELECT "r"."id" AS "review_id",
            "r"."spot_id",
            "r"."mood_a_id" AS "mood_id"
           FROM "public"."reviews" "r"
          WHERE ("r"."mood_a_id" IS NOT NULL) AND public.safety_public_entity_visible_v2('review',"r"."id")
        UNION ALL
         SELECT "r"."id" AS "review_id",
            "r"."spot_id",
            "r"."mood_b_id" AS "mood_id"
           FROM "public"."reviews" "r"
          WHERE ("r"."mood_b_id" IS NOT NULL) AND public.safety_public_entity_visible_v2('review',"r"."id")
        ), "dedup" AS (
         SELECT DISTINCT "mood_rows"."review_id",
            "mood_rows"."spot_id",
            "mood_rows"."mood_id"
           FROM "mood_rows"
        )
 SELECT "spot_id",
    "mood_id",
    ("count"(*))::integer AS "mood_count"
   FROM "dedup"
  GROUP BY "spot_id", "mood_id";
CREATE OR REPLACE VIEW "public"."review_stats" AS
 SELECT "r"."id" AS "review_id",
    COALESCE("lc"."cnt", (0)::bigint) AS "likes_count",
    COALESCE("cc"."cnt", (0)::bigint) AS "comments_count"
   FROM (("public"."reviews" "r"
     LEFT JOIN LATERAL ( SELECT "count"(*) AS "cnt"
           FROM "public"."review_likes" "rl"
          WHERE ("rl"."review_id" = "r"."id")) "lc" ON (true))
     LEFT JOIN LATERAL ( SELECT "count"(*) AS "cnt"
           FROM "public"."review_comments" "rc"
          WHERE ("rc"."review_id" = "r"."id") AND public.safety_public_entity_visible_v2('review_comment',"rc"."id")) "cc" ON (true)) WHERE public.safety_public_entity_visible_v2('review',"r"."id");
create or replace function public.backyrd_web_top_moments_v1(p_limit integer default 5)
returns table(
  review_id uuid,spot_id uuid,spot_name text,city text,first_name text,text text,
  mood_a text,mood_b text,photo_url text,likes_count bigint,comments_count bigint,created_at timestamptz
)
language sql stable security definer set search_path=public,pg_catalog as $$
  with likes as (select review_id,count(*)::bigint n from public.review_likes group by review_id),
  comments as (select review_id,count(*)::bigint n from public.review_comments where id=any(public.safety_visible_entity_ids_v1('review_comment',array[id])) group by review_id),
  candidates as materialized (
    select r.id review_id,r.spot_id,coalesce(nullif(btrim(s.name),''),'Backyrd Spot') spot_name,
      s.city,case when p.id=any(public.safety_visible_entity_ids_v1('profile',array[p.id])) then p.first_name else 'Mitglied' end first_name,nullif(btrim(coalesce(r.text,'')),'') text,
      nullif(btrim(coalesce(r.mood_a,'')),'') mood_a,nullif(btrim(coalesce(r.mood_b,'')),'') mood_b,
      nullif(btrim(coalesce(r.photo_path,'')),'') photo_url,coalesce(l.n,0)::bigint likes_count,
      coalesce(cm.n,0)::bigint comments_count,r.created_at,
      coalesce(l.n,0)*3+coalesce(cm.n,0)*5+
        case when nullif(btrim(coalesce(r.photo_path,'')),'') is not null then 2 else 0 end score
    from public.reviews r join public.spots s on s.id=r.spot_id
    left join public.profiles p on p.id=r.user_id
    left join likes l on l.review_id=r.id left join comments cm on cm.review_id=r.id
    where r.id=any(public.safety_visible_entity_ids_v1('review',array[r.id])) and r.created_at>=now()-interval '7 days' and s.status='approved'
  ), eligibility as (
    select e.* from public.distribution_trust_filter_entities_v1(
      'review',coalesce((select array_agg(review_id) from candidates),array[]::uuid[]),'feed'
    ) e
  )
  select c.review_id,c.spot_id,c.spot_name,c.city,c.first_name,c.text,c.mood_a,c.mood_b,
    c.photo_url,c.likes_count,c.comments_count,c.created_at
  from candidates c join eligibility e on e.entity_id=c.review_id where e.eligible
    and public.distribution_trust_entity_is_eligible_v1('spot',c.spot_id,'feed')
  order by e.distribution_priority desc,c.score desc,c.created_at desc
  limit greatest(1,least(coalesce(p_limit,5),10));
$$;

-- Bounded recovery of terminal historical failures; do not resubmit images or
-- automatically remove content. Current snapshots and human resolutions win.
with terminal as (
 select j.id job_id,j.case_id,'image'::text queue from public.safety_image_evaluation_jobs j
 join public.safety_content_items i on i.id=j.content_item_id where j.status='dead_letter' and j.image_reference=any(i.image_urls) and (j.source_content_hash is null or j.source_content_hash=i.content_hash)
 union all
 select j.id,j.case_id,'text'::text from public.safety_text_evaluation_jobs j
 join public.safety_content_items i on i.id=j.content_item_id where j.status='dead_letter' and (j.content_hash=i.content_hash or j.content_hash=public.safety_text_content_hash_v1(i.id,i.text_content,coalesce(i.locale,'de-CH')))
), candidates as (
 select distinct on (c.id) t.job_id,t.queue,c.id from terminal t join public.safety_cases c on c.id=t.case_id
 join public.safety_content_items i on i.id=c.content_item_id
 where c.case_status not in ('appealed','closed') and i.lifecycle_status not in ('removed','deleted')
 and not(coalesce(c.decision_source,'') in ('human','human_admin','appeal_human') and c.decided_by is not null)
 and not exists(select 1 from public.safety_signals s where s.case_id=c.id and s.error_code='EVALUATION_RETRIES_EXHAUSTED')
 order by c.id,t.job_id limit 1000
), recorded as (
 insert into public.safety_signals(case_id,signal_type,provider,model,flagged,categories,raw_response,error_code)
 select id,'evaluation_failure','backyrd_runtime','evaluation-recovery-v1',true,
  jsonb_build_object('technical_failure',true,'requires_human_review',true),
  jsonb_build_object('queue',queue,'job_id',job_id,'recovery','moderation-chain-v1'),'EVALUATION_RETRIES_EXHAUSTED' from candidates returning case_id
)
update public.safety_cases set case_status='needs_review',priority=greatest(priority,50),
 explanation_code=case when explanation_code is null or explanation_code='NO_POLICY_VIOLATION' then 'EVALUATION_RETRIES_EXHAUSTED' else explanation_code end,
 updated_at=now() where id in (select case_id from recorded);

-- Queue keys cover full input, including image/text context changes.
create or replace function public.safety_enqueue_text_evaluation_v1(p_content_item_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_item public.safety_content_items%rowtype;v_case_id uuid;v_job_id uuid;
begin
 select * into v_item from public.safety_content_items where id=p_content_item_id;
 if not found then raise exception 'content_item_not_found';end if;
 if v_item.entity_type in ('message','chat_message','chat_upload') then return jsonb_build_object('ok',true,'queued',false,'reason','private_chat_excluded');end if;
 if nullif(btrim(coalesce(v_item.text_content,'')),'') is null or v_item.lifecycle_status in ('removed','deleted') then return jsonb_build_object('ok',true,'queued',false);end if;
 v_case_id:=public.safety_ensure_text_case_v1(v_item.id);
 insert into public.safety_text_evaluation_jobs(content_item_id,case_id,content_hash,status,available_at)
 values(v_item.id,v_case_id,v_item.content_hash,'pending',now())
 on conflict(content_item_id,content_hash) do update set case_id=excluded.case_id,
  status=case when safety_text_evaluation_jobs.status='succeeded' and coalesce(safety_text_evaluation_jobs.result->>'skipped','false')<>'true' then 'succeeded' else 'pending' end,
  available_at=case when safety_text_evaluation_jobs.status='succeeded' then safety_text_evaluation_jobs.available_at else now() end,updated_at=now()
 returning id into v_job_id;
 return jsonb_build_object('ok',true,'queued',true,'job_id',v_job_id,'case_id',v_case_id,'content_hash',v_item.content_hash);
end;$$;
create or replace function public.safety_enqueue_image_evaluations_v1(p_content_item_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_item public.safety_content_items%rowtype;v_case_id uuid;v_ref text;v_index integer;v_count integer:=0;
begin
 select * into v_item from public.safety_content_items where id=p_content_item_id;
 if not found then raise exception 'content_item_not_found';end if;
 if v_item.entity_type in ('message','chat_message','chat_upload') then return jsonb_build_object('ok',true,'queued',0,'reason','private_chat_excluded');end if;
 if v_item.lifecycle_status in ('removed','deleted') or coalesce(cardinality(v_item.image_urls),0)=0 then return jsonb_build_object('ok',true,'queued',0);end if;
 v_case_id:=public.safety_ensure_text_case_v1(v_item.id);
 for v_index in 1..cardinality(v_item.image_urls) loop
  v_ref:=nullif(btrim(v_item.image_urls[v_index]),'');if v_ref is null then continue;end if;
  insert into public.safety_image_evaluation_jobs(content_item_id,case_id,image_index,image_reference,image_hash,source_content_hash,status,available_at)
  values(v_item.id,v_case_id,v_index-1,v_ref,md5(v_item.content_hash||':'||(v_index-1)::text||':'||v_ref),v_item.content_hash,'pending',now())
  on conflict(content_item_id,image_index,image_hash) do update set case_id=excluded.case_id,
   status=case when safety_image_evaluation_jobs.status='succeeded' and coalesce(safety_image_evaluation_jobs.result->>'skipped','false')<>'true' then 'succeeded' else 'pending' end,
   available_at=case when safety_image_evaluation_jobs.status='succeeded' then safety_image_evaluation_jobs.available_at else now() end,updated_at=now();
  v_count:=v_count+1;
 end loop;
 return jsonb_build_object('ok',true,'queued',v_count,'case_id',v_case_id);
end;$$;
create or replace function public.safety_enqueue_registry_text_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin if tg_op='INSERT' or old.content_hash is distinct from new.content_hash then perform public.safety_enqueue_text_evaluation_v1(new.id);end if;return new;end;$$;
create or replace function public.safety_enqueue_registry_images_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin if tg_op='INSERT' or old.content_hash is distinct from new.content_hash then perform public.safety_enqueue_image_evaluations_v1(new.id);end if;return new;end;$$;
create or replace trigger trg_safety_enqueue_registry_text_v1 after insert or update of text_content,image_urls,locale,content_hash on public.safety_content_items
 for each row execute function public.safety_enqueue_registry_text_v1();
create or replace trigger trg_safety_enqueue_registry_images_v1 after insert or update of text_content,image_urls,locale,content_hash on public.safety_content_items
 for each row execute function public.safety_enqueue_registry_images_v1();

notify pgrst, 'reload schema';

-- Appeal outcomes are human decisions bound to the current evidence.
CREATE OR REPLACE FUNCTION "public"."safety_admin_decide_appeal_v1"("p_appeal_id" "uuid", "p_outcome" "text", "p_reviewer_note" "text", "p_replacement_action" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_decision_event_id uuid;
  v_appeal public.safety_appeals%rowtype;
  v_case public.safety_cases%rowtype;
  v_item public.safety_content_items%rowtype;
  v_new_action text;
  v_lifecycle_status text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if public.safety_is_admin_v1() is not true then
    raise exception 'admin_required';
  end if;

  select *
  into v_appeal
  from public.safety_appeals
  where id = p_appeal_id
  for update;

  if v_appeal.id is null then
    raise exception 'appeal_not_found';
  end if;

  if v_appeal.status not in (
    'submitted',
    'in_review'
  ) then
    raise exception 'appeal_already_resolved';
  end if;

  if length(btrim(coalesce(p_reviewer_note,''))) not between 10 and 2000 then raise exception 'public_reason_required' using errcode='22023';end if;

  if p_outcome is null or p_outcome not in (
    'upheld',
    'overturned',
    'modified'
  ) then
    raise exception 'invalid_appeal_outcome';
  end if;

  select *
  into v_case
  from public.safety_cases
  where id = v_appeal.case_id
  for update;

  if v_case.id is null then
    raise exception 'case_not_found';
  end if;

  select *
  into v_item
  from public.safety_content_items
  where id = v_case.content_item_id
  for update;

  if v_item.id is null then
    raise exception 'content_item_not_found';
  end if;

  if v_item.entity_type = 'spot_owner_change' then
    raise exception 'owner_change_appeal_not_supported_v1';
  end if;

  if p_outcome = 'upheld' then
    v_new_action := v_case.final_action;

  elsif p_outcome = 'overturned' then
    v_new_action := 'allow';

  else
    if p_replacement_action is null or p_replacement_action not in (
      'allow',
      'limit',
      'temporary_hide',
      'remove'
    ) then
      raise exception 'replacement_action_required';
    end if;

    v_new_action := p_replacement_action;
  end if;

  v_lifecycle_status := case v_new_action
    when 'allow' then 'live'
    when 'limit' then 'limited'
    when 'temporary_hide' then 'hidden'
    when 'remove' then 'removed'
    else v_item.lifecycle_status
  end;

  if v_new_action='allow' and v_item.entity_type='review' and not exists(select 1 from public.reviews where id=v_item.entity_id) then raise exception 'source_removed_support_required' using errcode='22023';end if;

  update public.safety_appeals
  set
    status = 'decided',
    outcome = p_outcome,
    reviewer_id = auth.uid(),
    reviewer_note = nullif(
      trim(coalesce(p_reviewer_note, '')),
      ''
    ),
    replacement_action = case
      when p_outcome = 'modified'
        then v_new_action
      else null
    end,
    reviewed_at = now(),
    updated_at = now()
  where id = p_appeal_id;

  update public.safety_content_items
  set lifecycle_status = v_lifecycle_status
  where id = v_item.id;

  update public.safety_cases
  set
    case_status = 'decided',
    final_action = v_new_action,
    decision_source = 'appeal_human',
    explanation_code = concat(
      'APPEAL_',
      upper(p_outcome)
    ),
    explanation_public = nullif(
      trim(coalesce(p_reviewer_note, '')),
      ''
    ),
    decided_by = auth.uid(),
    decided_at = now(),
    updated_at = now()
  where id = v_appeal.case_id;

  insert into public.safety_decision_events(
    case_id,
    actor_user_id,
    action,
    category,
    severity,
    confidence,
    source,
    policy_snapshot,
    reason_codes,
    metadata
  )
  values(
    v_appeal.case_id,
    auth.uid(),
    v_new_action,
    v_case.final_category,
    v_case.final_severity,
    v_case.final_confidence,
    'appeal_human',
    '{}'::jsonb,
    array[
      'APPEAL_REVIEWED',
      concat(
        'APPEAL_OUTCOME_',
        upper(p_outcome)
      )
    ]::text[],
    jsonb_build_object(
      'source_content_hash',v_item.content_hash,
      'source_snapshot',to_jsonb(v_item)-'context'-'created_at'-'updated_at',
      'appeal_id', p_appeal_id,
      'outcome', p_outcome,
      'original_action', v_appeal.original_action,
      'new_action', v_new_action,
      'content_item_id', v_item.id,
      'entity_type', v_item.entity_type,
      'entity_id', v_item.entity_id,
      'lifecycle_status', v_lifecycle_status,
      'reviewer_user_id', auth.uid()
    )
  ) returning id into v_decision_event_id;

  -- Existing safety_appeal_notice_trigger delivers the outcome once.
  return jsonb_build_object(
    'ok', true,
    'appeal_id', p_appeal_id,
    'status', 'decided',
    'outcome', p_outcome,
    'case_id', v_appeal.case_id,
    'final_action', v_new_action,
    'lifecycle_status', v_lifecycle_status,
    'content_restoration_pending', false
  );
end;
$$;

revoke all on function public.safety_admin_decide_appeal_v1(uuid,text,text,text) from public,anon,authenticated;
create or replace function public.safety_admin_decide_appeal_v2(p_appeal_id uuid,p_expected_content_hash text,p_outcome text,p_reviewer_note text,p_replacement_action text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_appeal public.safety_appeals%rowtype;v_case public.safety_cases%rowtype;v_item public.safety_content_items%rowtype;
begin
 if auth.uid() is null or public.safety_is_admin_v1() is not true then raise exception 'admin_required' using errcode='42501';end if;
 select * into v_appeal from public.safety_appeals where id=p_appeal_id for update;
 if not found then raise exception 'appeal_not_found' using errcode='P0002';end if;
 select * into v_case from public.safety_cases where id=v_appeal.case_id for update;
 select * into v_item from public.safety_content_items where id=v_case.content_item_id for update;
 if nullif(p_expected_content_hash,'') is null or v_item.content_hash is distinct from p_expected_content_hash then raise exception 'content_changed_review_again' using errcode='40001';end if;
 return public.safety_admin_decide_appeal_v1(p_appeal_id,p_outcome,p_reviewer_note,p_replacement_action);
end;$$;
revoke all on function public.safety_admin_decide_appeal_v2(uuid,text,text,text,text) from public,anon;
grant execute on function public.safety_admin_decide_appeal_v2(uuid,text,text,text,text) to authenticated;
-- Obsolete caller-authored evidence ingress has no active product consumer.
revoke all on function public.safety_submit_content_v1(text,text,uuid,uuid,text,text[],text,jsonb) from public,anon,authenticated;

-- A report never grants access to a source the reporter could not normally see.
create or replace function public.safety_source_is_reportable_v2(p_entity_type text,p_entity_id uuid)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then return false;end if;
 case p_entity_type
 when 'social_post' then return public.social_post_is_visible_v1(p_entity_id);
 when 'review' then return exists(select 1 from public.reviews r where r.id=p_entity_id and not public.users_are_blocked_v1(auth.uid(),r.user_id) and public.safety_content_is_readable_v1('review',r.id));
 when 'social_comment' then return exists(select 1 from public.social_comments c where c.id=p_entity_id and c.status='published' and not public.users_are_blocked_v1(auth.uid(),c.user_id) and public.social_post_is_visible_v1(c.post_id) and c.id=any(public.safety_visible_entity_ids_v1('social_comment',array[c.id])));
 when 'review_comment' then return exists(select 1 from public.review_comments c join public.reviews r on r.id=c.review_id where c.id=p_entity_id and not public.users_are_blocked_v1(auth.uid(),c.user_id) and public.safety_content_is_readable_v1('review',r.id) and c.id=any(public.safety_visible_entity_ids_v1('review_comment',array[c.id])));
 when 'profile' then return exists(select 1 from public.profiles p where p.id=p_entity_id and (p.id=auth.uid() or not p.is_private) and not public.users_are_blocked_v1(auth.uid(),p.id) and p.id=any(public.safety_visible_entity_ids_v1('profile',array[p.id])));
 when 'spot' then return exists(select 1 from public.spots p where p.id=p_entity_id and p.status='approved');
 else return false;
 end case;
end;$$;
revoke all on function public.safety_source_is_reportable_v2(text,uuid) from public,anon;
grant execute on function public.safety_source_is_reportable_v2(text,uuid) to authenticated;
create or replace function public.safety_get_or_create_reportable_content_v1(p_content_type text,p_entity_type text,p_entity_id uuid,p_actor_user_id uuid default null,p_spot_id uuid default null,p_text_content text default null,p_image_urls text[] default '{}',p_locale text default 'de-CH',p_context jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_id uuid;v_spot public.spots%rowtype;
begin
 if public.safety_source_is_reportable_v2(p_entity_type,p_entity_id) is not true then raise exception 'content_not_available' using errcode='42501';end if;
 select id into v_id from public.safety_content_items where entity_type=p_entity_type and entity_id=p_entity_id order by created_at desc limit 1;
 if v_id is null and p_entity_type='spot' then
  select * into v_spot from public.spots where id=p_entity_id;
  v_id:=public.safety_upsert_registry_item_v2('spot','spot',v_spot.id,null,v_spot.id,concat_ws(E'\n',v_spot.name,v_spot.address),array_remove(array[v_spot.header_photo_path],null),'de-CH','{}','live');
 end if;
 if v_id is null then raise exception 'safety_registry_unavailable';end if;
 -- Existing canonical snapshots are never overwritten by report request fields.
 return jsonb_build_object('ok',true,'content_item_id',v_id,'entity_type',p_entity_type,'entity_id',p_entity_id);
end;$$;
revoke all on function public.safety_get_or_create_reportable_content_v1(text,text,uuid,uuid,uuid,text,text[],text,jsonb) from public,anon;
grant execute on function public.safety_get_or_create_reportable_content_v1(text,text,uuid,uuid,uuid,text,text[],text,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION "public"."safety_my_reports_v1"("p_limit" integer DEFAULT 100) RETURNS TABLE("report_id" "uuid", "report_reason" "text", "report_status" "text", "report_details" "text", "source_surface" "text", "created_at" timestamp with time zone, "reviewed_at" timestamp with time zone, "resolution_note" "text", "case_id" "uuid", "content_item_id" "uuid", "content_type" "text", "entity_type" "text", "entity_id" "uuid", "spot_id" "uuid", "text_content" "text", "image_urls" "text"[], "lifecycle_status" "text", "case_status" "text", "final_action" "text", "explanation_public" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select
    r.id,
    r.report_reason,
    r.report_status,
    r.report_details,
    r.source_surface,
    r.created_at,
    r.reviewed_at,
    r.resolution_note,
    r.case_id,
    i.id,
    i.content_type,
    i.entity_type,
    i.entity_id,
    i.spot_id,
    case when public.safety_source_is_reportable_v2(i.entity_type,i.entity_id) then i.text_content else null::text end,
    case when public.safety_source_is_reportable_v2(i.entity_type,i.entity_id) then i.image_urls else '{}'::text[] end,
    i.lifecycle_status,
    c.case_status,
    c.final_action,
    c.explanation_public
  from public.safety_user_reports r
  join public.safety_content_items i
    on i.id = r.content_item_id
  left join public.safety_cases c
    on c.id = r.case_id
  where r.reporter_user_id = auth.uid()
  order by r.created_at desc
  limit greatest(
    1,
    least(coalesce(p_limit, 100), 500)
  );
end;
$$;

notify pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION "public"."safety_submit_report_v1"("p_content_item_id" "uuid", "p_report_reason" "text", "p_report_details" "text" DEFAULT NULL::"text", "p_source_surface" "text" DEFAULT NULL::"text", "p_reporter_locale" "text" DEFAULT NULL::"text", "p_source_context" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_content public.safety_content_items%rowtype;
  v_case_id uuid;
  v_report_id uuid;
  v_existing_report_id uuid;
  v_policy_version_id uuid;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_content
  from public.safety_content_items
  where id = p_content_item_id;

  if v_content.id is null then
    raise exception 'content_item_not_found';
  end if;

  if public.safety_source_is_reportable_v2(v_content.entity_type,v_content.entity_id) is not true then raise exception 'content_not_available' using errcode='42501';end if;
  if length(coalesce(p_report_details,''))>4000 then raise exception 'report_details_too_long' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text||p_content_item_id::text,0));

  select id
  into v_existing_report_id
  from public.safety_user_reports
  where content_item_id = p_content_item_id
    and reporter_user_id = v_user_id
    and report_status in (
      'submitted',
      'attached_to_case',
      'under_review'
    )
  order by created_at desc
  limit 1;

  if v_existing_report_id is not null then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'report_id', v_existing_report_id
    );
  end if;

  select c.id
  into v_case_id
  from public.safety_cases c
  where c.content_item_id = p_content_item_id
    and c.case_status in (
      'queued',
      'evaluating',
      'needs_review'
    )
  order by c.created_at desc
  limit 1;

  if v_case_id is null then
    select id
    into v_policy_version_id
    from public.safety_policy_versions
    where policy_key = 'backyrd-global'
      and status in ('shadow', 'active')
    order by
      activated_at desc nulls last,
      created_at desc
    limit 1;

    insert into public.safety_cases(
      content_item_id,
      policy_version_id,
      case_status,
      priority,
      final_action,
      decision_source,
      explanation_code,
      explanation_internal
    )
    values(
      p_content_item_id,
      v_policy_version_id,
      'needs_review',
      50,
      'allow_log',
      'user_report',
      'USER_REPORT_RECEIVED',
      concat(
        'User report received. reason=',
        p_report_reason
      )
    )
    returning id into v_case_id;
  else
    update public.safety_cases
    set
      case_status = 'needs_review',
      priority = least(
        100,
        coalesce(priority, 0) + 10
      ),
      updated_at = now()
    where id = v_case_id;
  end if;

  insert into public.safety_user_reports(
    content_item_id,
    case_id,
    reporter_user_id,
    report_reason,
    report_details,
    report_status,
    reporter_locale,
    source_surface,
    source_context
  )
  values(
    p_content_item_id,
    v_case_id,
    v_user_id,
    p_report_reason,
    nullif(trim(coalesce(p_report_details, '')), ''),
    'attached_to_case',
    nullif(trim(coalesce(p_reporter_locale, '')), ''),
    nullif(trim(coalesce(p_source_surface, '')), ''),
    coalesce(p_source_context, '{}'::jsonb)
  )
  returning id into v_report_id;

  insert into public.safety_decision_events(
    case_id,
    action,
    category,
    severity,
    confidence,
    source,
    policy_snapshot,
    reason_codes,
    metadata
  )
  values(
    v_case_id,
    'allow_log',
    null,
    null,
    null,
    'user_report',
    '{}'::jsonb,
    array[
      'USER_REPORT_RECEIVED',
      concat(
        'REPORT_REASON_',
        upper(p_report_reason)
      )
    ]::text[],
    jsonb_build_object(
      'report_id', v_report_id,
      'reporter_user_id', v_user_id,
      'source_surface', p_source_surface
    )
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'report_id', v_report_id,
    'case_id', v_case_id
  );
end;
$$;


CREATE OR REPLACE FUNCTION "public"."safety_submit_appeal_v1"("p_case_id" "uuid", "p_appeal_reason" "text", "p_statement" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_case public.safety_cases%rowtype;
  v_content public.safety_content_items%rowtype;
  v_appeal_id uuid;
  v_policy_version text;
  v_existing_appeal_id uuid;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(trim(coalesce(p_statement, ''))) not between 10 and 4000 then
    raise exception 'appeal_statement_too_short';
  end if;

  select *
  into v_case
  from public.safety_cases
  where id = p_case_id for update;

  if v_case.id is null then
    raise exception 'case_not_found';
  end if;

  if v_case.case_status <> 'decided' then
    raise exception 'case_not_decided';
  end if;

  if coalesce(v_case.final_action, 'allow') not in (
    'limit',
    'temporary_hide',
    'remove',
    'block_submit'
  ) then
    raise exception 'case_not_appealable';
  end if;

  select *
  into v_content
  from public.safety_content_items
  where id = v_case.content_item_id;

  if v_content.id is null then
    raise exception 'content_item_not_found';
  end if;

  if v_content.actor_user_id is distinct from v_user_id then
    raise exception 'appeal_not_allowed_for_user';
  end if;

  select id
  into v_existing_appeal_id
  from public.safety_appeals
  where case_id = p_case_id
    and appellant_user_id = v_user_id
    and status in ('submitted', 'in_review')
  order by submitted_at desc
  limit 1;

  if v_existing_appeal_id is not null then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'appeal_id', v_existing_appeal_id,
      'case_id', p_case_id
    );
  end if;

  select version
  into v_policy_version
  from public.safety_policy_versions
  where id = v_case.policy_version_id;

  insert into public.safety_appeals(
    case_id,
    appellant_user_id,
    statement,
    status,
    outcome,
    appeal_reason,
    original_action,
    original_category,
    original_severity,
    original_policy_version,
    submitted_at,
    updated_at
  )
  values(
    p_case_id,
    v_user_id,
    trim(p_statement),
    'submitted',
    null,
    p_appeal_reason,
    v_case.final_action,
    v_case.final_category,
    v_case.final_severity,
    v_policy_version,
    now(),
    now()
  )
  returning id into v_appeal_id;

  insert into public.safety_decision_events(
    case_id,
    actor_user_id,
    action,
    category,
    severity,
    confidence,
    source,
    policy_snapshot,
    reason_codes,
    metadata
  )
  values(
    p_case_id,
    auth.uid(),
    v_case.final_action,
    v_case.final_category,
    v_case.final_severity,
    v_case.final_confidence,
    'appeal',
    '{}'::jsonb,
    array[
      'APPEAL_SUBMITTED',
      concat(
        'APPEAL_REASON_',
        upper(p_appeal_reason)
      )
    ]::text[],
    jsonb_build_object(
      'appeal_id', v_appeal_id,
      'appellant_user_id', v_user_id
    )
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'appeal_id', v_appeal_id,
    'case_id', p_case_id,
    'status', 'submitted'
  );
end;
$$;

notify pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION "public"."safety_admin_case_detail_v1"("p_case_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
declare
  v_result jsonb;
begin
  if auth.uid() is null
     or public.safety_is_admin_v1(auth.uid()) is not true then
    raise exception 'admin_access_required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'case', to_jsonb(c),
    'content', to_jsonb(i)||jsonb_build_object('source_review_id',sp.review_id),
    'source_review_case_id', (select rc.id from public.safety_cases rc join public.safety_content_items ri on ri.id=rc.content_item_id where ri.entity_type='review' and ri.entity_id=sp.review_id order by rc.created_at desc,rc.id desc limit 1),
    'actor', case when p.id is null then null else jsonb_build_object(
      'id', p.id,
      'display_name', coalesce(p.display_name, nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.username, 'Unbekannter Nutzer'),
      'username', p.username,
      'avatar_url', p.avatar_url,
      'is_admin', coalesce(p.is_admin, false)
    ) end,
    'signals', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from public.safety_signals s where s.case_id = c.id), '[]'::jsonb),
    'decision_events', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc) from public.safety_decision_events d where d.case_id = c.id), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from public.safety_user_reports r where r.case_id = c.id), '[]'::jsonb),
    'appeals', coalesce((select jsonb_agg(to_jsonb(a) order by a.submitted_at desc) from public.safety_appeals a where a.case_id = c.id), '[]'::jsonb),
    'text_jobs', coalesce((select jsonb_agg(to_jsonb(j) order by j.created_at desc) from public.safety_text_evaluation_jobs j where j.case_id = c.id), '[]'::jsonb),
    'image_jobs', coalesce((select jsonb_agg(to_jsonb(j) order by j.image_index asc, j.created_at desc) from public.safety_image_evaluation_jobs j where j.case_id = c.id), '[]'::jsonb)
  )
  into v_result
  from public.safety_cases c
  join public.safety_content_items i on i.id = c.content_item_id
  left join public.social_posts sp on i.entity_type='social_post' and sp.id=i.entity_id
  left join public.profiles p on p.id = i.actor_user_id
  where c.id = p_case_id;

  if v_result is null then
    raise exception 'case_not_found' using errcode = 'P0002';
  end if;

  return v_result;
end;
$$;

-- Admins can sign short-lived media URLs to inspect hidden evidence; no public grant.
create policy safety_admin_media_inspection_v2 on storage.objects for select to authenticated
 using(bucket_id in ('review-photos','profile-photos','social-post-media') and public.safety_is_admin_v1());
notify pgrst, 'reload schema';

-- Media rows are written after the post row. Their attachments must be canonical
-- immediately, including callers that never invoke the legacy notification RPC.
create or replace function public.safety_refresh_social_post_registry_media_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_id uuid;v_post public.social_posts%rowtype;v_images text[];v_lifecycle text;
begin
 for v_id in select distinct id from unnest(case tg_op when 'INSERT' then array[new.post_id] when 'DELETE' then array[old.post_id] else array[old.post_id,new.post_id] end) id loop
  select * into v_post from public.social_posts where id=v_id;
  if not found then continue;end if;
  select coalesce(array_agg(coalesce(nullif(btrim(storage_path),''),nullif(btrim(public_url),'')) order by sort_order,id) filter(where coalesce(nullif(btrim(storage_path),''),nullif(btrim(public_url),'')) is not null),'{}'::text[]) into v_images from public.social_post_media where post_id=v_id;
  select lifecycle_status into v_lifecycle from public.safety_content_items where entity_type='social_post' and entity_id=v_id;
  perform public.safety_upsert_registry_item_v2('moment','social_post',v_id,v_post.user_id,v_post.spot_id,
   concat_ws(E'\n',nullif(btrim(v_post.caption),''),nullif(array_to_string(v_post.mood_tags,' · '),'')),v_images,'de-CH',
   jsonb_build_object('source_table','social_post_media','source_operation',tg_op),
   coalesce(v_lifecycle,case v_post.status when 'hidden' then 'hidden' when 'deleted' then 'removed' else 'live' end));
 end loop;
 return case when tg_op='DELETE' then old else new end;
end;$$;
revoke all on function public.safety_refresh_social_post_registry_media_v1() from public,anon,authenticated,service_role;
-- Existing trg_safety_registry_social_media_v1 remains the single attachment hook.
notify pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION "public"."get_social_comments_v1"("p_post_id" "uuid", "p_limit" integer DEFAULT 50) RETURNS TABLE("comment_id" "uuid", "post_id" "uuid", "user_id" "uuid", "display_name" "text", "username" "text", "avatar_url" "text", "body" "text", "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_user_id is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  return query
  select
    c.id as comment_id,
    c.post_id,
    c.user_id,

    case when pr.id=any(public.safety_visible_entity_ids_v1('profile',array[pr.id])) then coalesce(
      nullif(to_jsonb(pr)->>'display_name', ''),
      nullif(to_jsonb(pr)->>'first_name', ''),
      nullif(to_jsonb(pr)->>'username', ''),
      'User'
    ) else 'Mitglied' end as display_name,
    case when pr.id=any(public.safety_visible_entity_ids_v1('profile',array[pr.id])) then nullif(to_jsonb(pr)->>'username','') else null::text end as username,
    case when pr.id=any(public.safety_visible_entity_ids_v1('profile',array[pr.id])) then nullif(to_jsonb(pr)->>'avatar_url','') else null::text end as avatar_url,

    c.body,
    c.created_at
  from public.social_comments c
  left join public.profiles pr on pr.id = c.user_id
  where c.post_id = p_post_id
    and c.status = 'published'
    and public.social_post_is_visible_v1(p_post_id)
    and not public.users_are_blocked_v1(auth.uid(),c.user_id)
    and c.id=any(public.safety_visible_entity_ids_v1('social_comment',array[c.id]))
  order by c.created_at asc
  limit v_limit;
end;
$$;

create policy social_comments_safety_visibility_v2 on public.social_comments as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('social_comment',id));
create policy review_comments_safety_visibility_v2 on public.review_comments as restrictive for select to anon,authenticated
 using(public.safety_content_is_readable_v1('review_comment',id));
notify pgrst, 'reload schema';

-- A source hash names immutable bytes: clients upload new keys, never overwrite
-- approved media or delete-and-reinsert another file under an old approved URL.
-- Only paths are retained; neither image bytes nor provider payloads are copied.
create table public.safety_media_object_keys_v1(
 bucket_id text not null check(bucket_id in ('review-photos','profile-photos','social-post-media')),
 object_name text not null,
 first_seen_at timestamptz not null default now(),
 primary key(bucket_id,object_name)
);
alter table public.safety_media_object_keys_v1 enable row level security;
revoke all on public.safety_media_object_keys_v1 from public,anon,authenticated;
grant select,insert on public.safety_media_object_keys_v1 to service_role;
insert into public.safety_media_object_keys_v1(bucket_id,object_name)
 select bucket_id,name from storage.objects where bucket_id in ('review-photos','profile-photos','social-post-media');
create or replace function public.safety_remember_media_object_key_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_inserted integer;
begin
 if new.bucket_id in ('review-photos','profile-photos','social-post-media') then
  insert into public.safety_media_object_keys_v1(bucket_id,object_name) values(new.bucket_id,new.name) on conflict do nothing;
  get diagnostics v_inserted=row_count;
  -- The unique ledger also closes a concurrent delete/re-upload race after an
  -- earlier RLS statement snapshot. Privileged recovery remains service-only.
  if v_inserted=0 and current_setting('role',true)='authenticated' then raise exception 'media_object_key_already_used' using errcode='23505';end if;
 end if;
 return new;
end;$$;
revoke all on function public.safety_remember_media_object_key_v1() from public,anon,authenticated,service_role;
create trigger trg_safety_media_object_key_v1 after insert on storage.objects
 for each row execute function public.safety_remember_media_object_key_v1();
create or replace function public.safety_media_object_key_is_new_v1(p_bucket text,p_name text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then return false;end if;
 if p_bucket='social-post-media' then
  if split_part(p_name,'/',1)<>auth.uid()::text then return false;end if;
 elsif p_bucket='profile-photos' then
  if left(p_name,length('avatar_'||auth.uid()::text||'_'))<>'avatar_'||auth.uid()::text||'_' then return false;end if;
 elsif p_bucket='review-photos' then
  if not exists(select 1 from public.review_media_upload_reservations_v1 where user_id=auth.uid() and p_name=any(storage_paths) and finalized_at is null and expires_at>now()) then return false;end if;
 else return false;
 end if;
 return not exists(select 1 from public.safety_media_object_keys_v1 where bucket_id=p_bucket and object_name=p_name);
end;$$;
revoke all on function public.safety_media_object_key_is_new_v1(text,text) from public,anon;
grant execute on function public.safety_media_object_key_is_new_v1(text,text) to authenticated;
create policy safety_ugc_media_keys_are_new_v1 on storage.objects as restrictive for insert to authenticated
 with check(bucket_id not in ('review-photos','profile-photos','social-post-media') or public.safety_media_object_key_is_new_v1(bucket_id,name));
create policy safety_ugc_media_bytes_immutable_v1 on storage.objects as restrictive for update to authenticated
 using(bucket_id not in ('review-photos','profile-photos','social-post-media'))
 with check(bucket_id not in ('review-photos','profile-photos','social-post-media'));
notify pgrst, 'reload schema';

-- Public identity remains editable by its owner; hidden identity content is not
-- exposed through raw cross-user joins. Existing privacy policies still apply.
create policy profiles_safety_visibility_v2 on public.profiles as restrictive for select to authenticated
 using(id=auth.uid() or public.safety_is_admin_v1() or id=any(public.safety_visible_entity_ids_v1('profile',array[id])));
