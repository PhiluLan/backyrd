\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.inbox_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'moderation inbox: %',msg;end if;end$$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select '00000000-0000-0000-0000-000000000000',('d6080000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','inbox-'||n||'@example.invalid','','{}','{}',now(),now() from generate_series(1,4)n;
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users where id::text like 'd6080000-%';
update public.profiles set display_name='Inbox fixture author',is_admin=(id='d6080000-0000-4000-8000-000000000001') where id::text like 'd6080000-%';
insert into public.admin_users(user_id,role) values('d6080000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin) values('d6080000-0000-4000-8000-000000000010','Inbox fixture venue',47.55,7.59,'approved','REAL');
select set_config('request.jwt.claim.sub','d6080000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"d6080000-0000-4000-8000-000000000002","role":"authenticated","session_id":"d6080000-0000-4000-8000-000000000002"}',true);
select public.finalize_review_without_media_v1('d6080000-0000-4000-8000-000000000020','d6080000-0000-4000-8000-000000000010','Ihr seid Arschlöcher. Inbox fixture.',null,null,false);
select set_config('inbox.case',(select c.id::text from public.safety_cases c join public.safety_content_items i on i.id=c.content_item_id where i.entity_type='review' and i.entity_id='d6080000-0000-4000-8000-000000000020'),true);
select set_config('inbox.hash',(select content_hash from public.safety_content_items where entity_type='review' and entity_id='d6080000-0000-4000-8000-000000000020'),true);
-- Ordinary user and anon cannot read any private moderation tasks or counters.
set local role authenticated;
do $$begin begin perform public.safety_admin_task_inbox_v1();raise exception 'ordinary user read moderation';exception when insufficient_privilege then null;end;end$$;
reset role;
select pg_temp.inbox_assert(not has_function_privilege('anon','public.safety_admin_task_inbox_v1(text,text,text,integer,integer)','execute'),'anon execute granted');
select set_config('request.jwt.claim.sub','d6080000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"d6080000-0000-4000-8000-000000000001","role":"authenticated","session_id":"d6080000-0000-4000-8000-000000000001"}',true);
set local role authenticated;
select pg_temp.inbox_assert(exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','content','Inbox fixture',25,0)->'rows') r where r->>'case_id'=current_setting('inbox.case') and r->>'reason'='DIRECT_PERSONAL_ABUSE_PREPUBLICATION'),'held Review absent from actionable content');
select pg_temp.inbox_assert(jsonb_array_length(public.safety_admin_task_inbox_v1('open','all','',0,0)->'rows')=0,'count-only read leaks previews');
reset role;
-- Harmless automatically allowed profiles never become tasks or history noise.
update public.profiles set bio='Inbox fixture harmless profile' where id='d6080000-0000-4000-8000-000000000004';
update public.safety_cases set case_status='decided',final_action='allow',decision_source='automated_shadow',explanation_code='NO_POLICY_VIOLATION' where content_item_id in(select id from public.safety_content_items where entity_type='profile' and entity_id='d6080000-0000-4000-8000-000000000004');
select pg_temp.inbox_assert(not exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','all','Inbox fixture',100,0)->'rows') r where r->>'content_type'='profile'),'clean profile in tasks');
select pg_temp.inbox_assert(not exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('history','all','Inbox fixture',100,0)->'rows') r where r->>'content_type'='profile'),'clean profile in human decision history');
-- Historical contradictory queue bookkeeping is retained under technical, not
-- silently resolved and not falsely presented as a harmful-content decision.
update public.safety_cases set case_status='needs_review',explanation_code='NO_POLICY_VIOLATION',final_action='allow_log' where content_item_id in(select id from public.safety_content_items where entity_type='spot' and entity_id='d6080000-0000-4000-8000-000000000010');
select pg_temp.inbox_assert(not exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','all','Inbox fixture venue',100,0)->'rows') r where r->>'content_type'='spot'),'technical state mixed into human content tasks');
select pg_temp.inbox_assert(exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','technical','Inbox fixture venue',100,0)->'rows') r where r->>'content_type'='spot'),'technical state lost');
-- Actual reported workflow: hold -> human removal -> author appeal -> one appeal
-- task -> snapshot-bound human approval. No duplicate original-case task.
select public.safety_admin_decide_user_content_v2(current_setting('inbox.case')::uuid,current_setting('inbox.hash'),'remove',p_category=>'harassment',p_public_explanation=>'Der Beitrag enthält eine persönliche Beleidigung.');
select set_config('request.jwt.claim.sub','d6080000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"d6080000-0000-4000-8000-000000000002","role":"authenticated","session_id":"d6080000-0000-4000-8000-000000000002"}',true);
select set_config('inbox.appeal',(public.safety_submit_appeal_v1(current_setting('inbox.case')::uuid,'context_misunderstood','Inbox fixture: Bitte den Zusammenhang erneut menschlich prüfen.')->>'appeal_id'),true);
select set_config('request.jwt.claim.sub','d6080000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"d6080000-0000-4000-8000-000000000001","role":"authenticated","session_id":"d6080000-0000-4000-8000-000000000001"}',true);
set local role authenticated;
select pg_temp.inbox_assert((select count(*)=1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','all','Inbox fixture',100,0)->'rows') r where r->>'case_id'=current_setting('inbox.case')),'appealed case missing or duplicated');
select pg_temp.inbox_assert(exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','appeal','Inbox fixture',100,0)->'rows') r where r->>'appeal_id'=current_setting('inbox.appeal') and r->>'preview' like '%Zusammenhang%'),'appeal statement absent');
select public.safety_admin_decide_appeal_v2(current_setting('inbox.appeal')::uuid,current_setting('inbox.hash'),'overturned','Nach menschlicher Prüfung im Zusammenhang wieder freigegeben.');
select pg_temp.inbox_assert(not exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','all','Inbox fixture',100,0)->'rows') r where r->>'case_id'=current_setting('inbox.case')),'completed appeal remains actionable');
select pg_temp.inbox_assert(exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('history','appeal','Inbox fixture',100,0)->'rows') r where r->>'action'='overturned'),'appeal outcome missing from history');
select pg_temp.inbox_assert((select count(*)=1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('history','all','Inbox fixture',100,0)->'rows') r where r->>'case_id'=current_setting('inbox.case')),'completed appeal duplicated in history');
reset role;
select pg_temp.inbox_assert((select lifecycle_status='live' from public.safety_content_items where entity_type='review' and entity_id='d6080000-0000-4000-8000-000000000020'),'human appeal approval did not restore content');
-- Stable, complete pagination and literal search; counters stay independent of
-- page size. Synthetic registered comments remain local to this transaction.
do $$declare n integer;item uuid;begin for n in 100..111 loop
 insert into public.safety_content_items(content_type,entity_type,entity_id,actor_user_id,text_content) values('comment','social_comment',('d6080000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'d6080000-0000-4000-8000-000000000004','Inbox paging item '||n) returning id into item;
 perform public.safety_ensure_text_case_v1(item);
 update public.safety_cases set case_status='needs_review',explanation_code='PRIMARY_HARASSMENT' where content_item_id=item;
 end loop;end$$;
select pg_temp.inbox_assert((public.safety_admin_task_inbox_v1('open','content','Inbox paging',5,0)->>'total')::int=12,'pagination lost total');
select pg_temp.inbox_assert(jsonb_array_length(public.safety_admin_task_inbox_v1('open','content','Inbox paging',5,5)->'rows')=5,'second page missing');
select pg_temp.inbox_assert(not exists(select 1 from jsonb_array_elements(public.safety_admin_task_inbox_v1('open','content','Inbox paging',5,0)->'rows') a join jsonb_array_elements(public.safety_admin_task_inbox_v1('open','content','Inbox paging',5,5)->'rows') b on a->>'task_id'=b->>'task_id'),'pagination repeats tasks');
-- Multiple reports on the same open case remain one actionable task. Report
-- evidence is read from the canonical case detail, never a parallel decision.
insert into public.safety_user_reports(content_item_id,case_id,reporter_user_id,report_reason,report_details,report_status)
 select i.id,c.id,'d6080000-0000-4000-8000-000000000003','harassment_bullying','Synthetic report evidence','attached_to_case'
 from public.safety_content_items i join public.safety_cases c on c.content_item_id=i.id where i.entity_id='d6080000-0000-4000-8000-000000000100';
select pg_temp.inbox_assert((public.safety_admin_task_inbox_v1('open','report','Inbox paging item 100',25,0)->>'total')::int=1,'reported case duplicated or absent');
select pg_temp.inbox_assert((public.safety_admin_task_inbox_v1('open','content','Inbox paging item 100',25,0)->>'total')::int=0,'reported case classified twice');
do $$begin
 begin perform public.safety_admin_task_inbox_v1(p_limit=>null);raise exception 'unbounded limit accepted';exception when invalid_parameter_value then null;end;
 begin perform public.safety_admin_task_inbox_v1(p_offset=>-1);raise exception 'negative offset accepted';exception when invalid_parameter_value then null;end;
 begin perform public.safety_admin_task_inbox_v1(p_kind=>'unknown');raise exception 'unknown kind accepted';exception when invalid_parameter_value then null;end;
end$$;
rollback;
