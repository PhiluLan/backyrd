-- One explicit change per selected Spot, through the existing canonical writers.
-- The preview is optimistic: a changed profile fails closed, without overwriting it.
-- Audit identifiers survive a later legitimate Spot/account deletion; no new
-- foreign key may block the existing deletion/privacy workflows.
create table world_knowledge_private.admin_bulk_changes_v1 (
 operation_id uuid not null, spot_id uuid not null,
 actor_id uuid not null, payload jsonb not null,
 result jsonb not null, created_at timestamptz not null default now(),
 primary key(operation_id,spot_id)
);
alter table world_knowledge_private.admin_bulk_changes_v1 enable row level security;
revoke all on world_knowledge_private.admin_bulk_changes_v1 from public,anon,authenticated,service_role;

create function public.admin_apply_spot_bulk_change_v1(p_operation_id uuid,p_spot_id uuid,p_change jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_detail jsonb; v_answer jsonb; v_current jsonb; v_after jsonb; v_result jsonb;
 v_payload jsonb:=jsonb_build_object('change',p_change,'expected',p_expected);
 v_saved world_knowledge_private.admin_bulk_changes_v1%rowtype;
 v_header text; v_path text; v_key text; v_claim jsonb;
begin
 if auth.uid() is null or public.is_admin_v1(auth.uid()) is not true then
   raise exception 'admin_required' using errcode='42501';
 end if;
 if p_operation_id is null or p_spot_id is null or jsonb_typeof(p_change)<>'object' or jsonb_typeof(p_expected)<>'object'
    or not (p_expected ?& array['claimId','categoryClaimId','manifestHash','header'])
    or p_change->>'kind' is null or p_change->>'kind' not in ('FIELD','IMAGE')
    or p_change->>'mode' is null or p_change->>'mode' not in ('MISSING','REPLACE') then
   raise exception 'bulk_change_invalid' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('world-search-publish:'||p_spot_id::text,0));
 select * into v_saved from world_knowledge_private.admin_bulk_changes_v1 where operation_id=p_operation_id and spot_id=p_spot_id;
 if found then
   if v_saved.actor_id<>auth.uid() or v_saved.payload<>v_payload then raise exception 'bulk_operation_payload_changed' using errcode='22023'; end if;
   return v_saved.result||jsonb_build_object('replayed',true);
 end if;
 select header_photo_path into v_header from public.spots where id=p_spot_id and status='approved' for update;
 if not found then raise exception 'bulk_spot_unavailable' using errcode='22023'; end if;
 v_detail:=public.world_product_authoring_detail_v1(p_spot_id);
 if v_detail#>>'{actor,role}'<>'ADMIN' then raise exception 'admin_required' using errcode='42501'; end if;
 if coalesce(v_detail#>'{answers,classification.primary_category,claimId}','null'::jsonb) is distinct from p_expected->'categoryClaimId'
   or coalesce(v_detail#>'{manifest,manifestHash}','null'::jsonb) is distinct from p_expected->'manifestHash'
   or to_jsonb(coalesce(v_header,'')) is distinct from to_jsonb(coalesce(p_expected->>'header','')) then
   return jsonb_build_object('status','CONFLICT','message','Das Profil hat sich seit der Vorschau verändert. Bitte neu prüfen.');
 end if;
 if p_change->>'kind'='FIELD' then
   v_key:=p_change->>'attributeKey';
   -- Shared factual attributes only. Identity, classification, narrative and
   -- complete offer documents are intentionally outside this bulk API.
   if v_key is null or not (v_key like 'hours.%' or v_key like 'capacity.%' or v_key like 'accessibility.%'
     or v_key like 'amenity.%' or v_key like 'rule.%' or v_key='purpose.primary_visit'
     or v_key like 'contact.%' or v_key like 'payment.%' or v_key like 'operation.%'
     or v_key like 'offering.%' or v_key like 'context.%' or v_key='state.current')
     or not (v_detail#>'{actor,allowedAttributeKeys}' ? v_key) then
     raise exception 'bulk_field_not_allowed' using errcode='22023';
   end if;
   v_answer:=v_detail->'answers'->v_key;
   if coalesce(v_answer->'claimId','null'::jsonb) is distinct from p_expected->'claimId' then
     return jsonb_build_object('status','CONFLICT','message','Die Angabe hat sich seit der Vorschau verändert.');
   end if;
   if v_answer is not null and v_answer->>'visibility'<>'PUBLIC' then
     raise exception 'bulk_held_value_protected' using errcode='22023';
   end if;
   if p_change->>'mode'='MISSING' and v_answer->>'knowledgeState' in ('KNOWN_VALUE','KNOWN_TRUE','KNOWN_FALSE')
     and (v_answer->>'validUntil' is null or (v_answer->>'validUntil')::timestamptz>now()) then
     return jsonb_build_object('status','SKIPPED','message','Vorhandene Angabe bleibt erhalten.');
   end if;
   v_claim:=public.world_product_save_and_publish_claim_v1(p_spot_id,v_key,p_change->>'knowledgeState',p_change->'value',
     now(),null,(p_change->>'validUntil')::timestamptz,'PUBLIC',(v_answer->>'claimId')::uuid,
     'admin-bulk:'||p_operation_id::text||':'||p_spot_id::text);
   v_after:=public.world_product_authoring_detail_v1(p_spot_id);
   v_current:=v_after->'answers'->v_key;
   v_result:=jsonb_build_object('status',case when v_claim->>'visibility'='PUBLIC' and v_current->>'claimId'=v_claim->>'claimId' and v_current->>'visibility'='PUBLIC'
       and v_current->'value'=p_change->'value' and v_current->>'knowledgeState'=p_change->>'knowledgeState'
       then 'APPLIED' else 'HELD' end,'claim',v_claim,'before',v_answer,'after',v_current);
 else
   v_path:=p_change->>'path';
   if v_path is null or v_path !~ ('^(bulk-placeholders|bulk-images)/'||auth.uid()::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$')
     or not exists(select 1 from storage.objects where bucket_id='spot-photos' and name=v_path)
 then
     raise exception 'bulk_image_invalid' using errcode='22023';
   end if;
   if p_change->>'mode'='MISSING' and nullif(btrim(v_header),'') is not null then
     return jsonb_build_object('status','SKIPPED','message','Vorhandenes Titelbild bleibt erhalten.');
   end if;
   perform public.backyrd_admin_save_spot_basics_v1(p_spot_id,jsonb_build_object('header_photo_path',v_path),p_operation_id);
   select header_photo_path into v_header from public.spots where id=p_spot_id;
   if v_header is distinct from v_path then raise exception 'bulk_image_readback_failed'; end if;
   v_result:=jsonb_build_object('status','APPLIED','before',p_expected->'header','after',v_header);
 end if;
 insert into world_knowledge_private.admin_bulk_changes_v1(operation_id,spot_id,actor_id,payload,result)
 values(p_operation_id,p_spot_id,auth.uid(),v_payload,v_result);
 return v_result||jsonb_build_object('replayed',false);
end $$;
revoke all on function public.admin_apply_spot_bulk_change_v1(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_apply_spot_bulk_change_v1(uuid,uuid,jsonb,jsonb) to authenticated;

-- Dedicated asset namespace: upload rights remain Admin-only and actor-bound.
create policy spot_bulk_images_admin_insert on storage.objects for insert to authenticated
with check (bucket_id='spot-photos' and owner=auth.uid() and public.is_admin_v1(auth.uid())
 and name ~ ('^(bulk-placeholders|bulk-images)/'||auth.uid()::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$'));
