\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.abuse_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is not true then raise exception 'review prepublication: %',msg;end if;end$$;
-- Direct attacks, normalization and ordinary criticism/quotation must be distinguished.
do $$declare t text;begin
 foreach t in array array['Du Arschloch!','Ihr Arschlöcher!','Arschlöcher!','Ihr seit alles arschlöcher','Ihr seid alle Arschlöcher!','Du bist ein Wichser.','Der Kellner ist ein Arschloch.','Was für ein Arschloch von Mitarbeiter!','IHR SEID ALLE A.R.S.C.H.L.Ö.C.H.E.R','Ihr seid f0tzen','Fickt euch!','Verpiss dich!','Ich finde, ihr seid Idioten.','Ihr seid Arschlöcher, ich komme nie wieder.','Ihr seid Arschlöcher und ich komme nicht wieder.','Ihr seid nicht nur Arschlöcher.'] loop
  perform pg_temp.abuse_assert(public.safety_review_direct_abuse_v1(t),'missed direct abuse: '||t);
 end loop;
 foreach t in array array['Das Essen war scheiße und viel zu teuer.','Der Service war schlecht.','Unfreundliches Personal, nie wieder.','Schlamperei beim Abräumen.','Fotzenberger Strasse','Ich wurde als Arschloch beschimpft.','Der Kellner nannte mich einen Wichser.','"Ihr seid Arschlöcher", sagte ein anderer Gast.','„Ihr seid Arschlöcher“ ist eine Beleidigung.','Ihr seid keine Arschlöcher.','Ihr nennt uns Arschlöcher.','Ich bin kein Arschloch.','Ein Buch über das Wort Arschloch.',null,''] loop
  perform pg_temp.abuse_assert(not public.safety_review_direct_abuse_v1(t),'false hold: '||coalesce(t,'NULL'));
 end loop;
end$$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select '00000000-0000-0000-0000-000000000000',('a5100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','abuse-'||n||'@example.invalid','','{}','{}',now(),now() from generate_series(1,3)n;
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users where id::text like 'a5100000-%';
update public.profiles set is_admin=(id='a5100000-0000-4000-8000-000000000001') where id::text like 'a5100000-%';
insert into public.admin_users(user_id,role) values('a5100000-0000-4000-8000-000000000001','super_admin');
insert into public.spots(id,name,lat,lng,status,data_origin) select ('a5100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Abuse fixture '||n,47.55,7.59,'approved','REAL' from generate_series(10,13)n;
select set_config('request.jwt.claim.sub','a5100000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claims','{"sub":"a5100000-0000-4000-8000-000000000002","role":"authenticated","session_id":"a5100000-0000-4000-8000-000000000002"}',true);
-- Exact user's request through the actual app RPC, with no Edge/provider dependency.
select public.finalize_review_without_media_v1('a5100000-0000-4000-8000-000000000020','a5100000-0000-4000-8000-000000000010','Ihr seit alles arschlöcher',null,null,false);
select pg_temp.abuse_assert((select lifecycle_status='hidden' from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000020'),'not hidden before commit');
select pg_temp.abuse_assert((select case_status='needs_review' and final_action='temporary_hide' and explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION' from public.safety_cases where content_item_id=(select id from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000020')),'not in Admin human queue');
select set_config('test.abuse.case',(select id::text from public.safety_cases where content_item_id=(select id from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000020')),true);
select set_config('test.abuse.hash',(select content_hash from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000020'),true);
select pg_temp.abuse_assert((select count(*)=1 from public.safety_user_notices where user_id='a5100000-0000-4000-8000-000000000002' and title='Dein Beitrag wird geprüft'),'missing or duplicated author explanation');
select pg_temp.abuse_assert(not exists(select 1 from public.safety_account_enforcements where user_id='a5100000-0000-4000-8000-000000000002'),'automatic account sanction');
set local role authenticated;
select pg_temp.abuse_assert((select count(*)=0 from public.reviews where id='a5100000-0000-4000-8000-000000000020'),'RLS exposed held review');
select pg_temp.abuse_assert((select count(*)=0 from public.social_posts where review_id='a5100000-0000-4000-8000-000000000020'),'RLS exposed mirror');
select pg_temp.abuse_assert(public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000020')->>'status'='PENDING_REVIEW','author cannot read truthful status');
select pg_temp.abuse_assert(public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000020')->>'reason'='POSSIBLE_PERSONAL_ABUSE','author cannot read reason');
select pg_temp.abuse_assert(exists(select 1 from public.safety_my_actions_v1(100) where entity_id='a5100000-0000-4000-8000-000000000020' and explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION'),'pending hold missing from author Safety Center');
reset role;
-- Even a clean/late automated result cannot release the hold or close the queue.
select pg_temp.abuse_assert(public.safety_record_automated_evaluation_v2(current_setting('test.abuse.case')::uuid,current_setting('test.abuse.hash'),
 '[{"signal_type":"specialized_moderation","provider":"openai","model":"synthetic-no-provider-call","flagged":false,"categories":{},"scores":{}}]',
 '{"caseStatus":"decided","finalAction":"allow","category":"none","severity":0,"confidence":0,"reasonCodes":[]}')->>'reason'='prepublication_hold_requires_human_review','worker bypassed human hold');
-- The immediate image endpoint first sets evaluating before recording results;
-- that preparatory write must not pull a held case out of the human queue.
update public.safety_cases set case_status='evaluating' where id=current_setting('test.abuse.case')::uuid;
select pg_temp.abuse_assert((select case_status='needs_review' and final_action='temporary_hide' from public.safety_cases where id=current_setting('test.abuse.case')::uuid),'image endpoint displaced human queue');
update public.safety_cases set case_status='decided',final_action='allow',explanation_code='AUTOMATED_CLEAN' where id=current_setting('test.abuse.case')::uuid;
select pg_temp.abuse_assert((select case_status='needs_review' and final_action='temporary_hide' and explanation_code='DIRECT_PERSONAL_ABUSE_PREPUBLICATION' from public.safety_cases where id=current_setting('test.abuse.case')::uuid),'automated direct case write released hold');
-- Replay is a saved review, not an error or a duplicate submission.
select public.finalize_review_without_media_v1('a5100000-0000-4000-8000-000000000020','a5100000-0000-4000-8000-000000000010','Ihr seit alles arschlöcher',null,null,false);
select pg_temp.abuse_assert((select count(*)=1 from public.safety_user_notices where user_id='a5100000-0000-4000-8000-000000000002' and title='Dein Beitrag wird geprüft'),'replay duplicated author notice');
-- Normal criticism stays published; a real edit is checked as well as inserts.
select public.finalize_review_without_media_v1('a5100000-0000-4000-8000-000000000021','a5100000-0000-4000-8000-000000000011','Der Service war schlecht und zu teuer.',null,null,false);
select pg_temp.abuse_assert(public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000021')->>'status'='PUBLISHED','legitimate criticism hidden');
update public.reviews set text='Ihr seid alles Arschlöcher' where id='a5100000-0000-4000-8000-000000000021';
select pg_temp.abuse_assert(public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000021')->>'status'='PENDING_REVIEW','edit bypassed hold');
-- Adding attachments keeps the hold, deduplicates the author notice and cannot
-- let a provider job claim or release the case. Synthetic URLs never get fetched.
insert into public.review_photos(id,review_id,url,uploaded_by) values
 ('a5100000-0000-4000-8000-000000000070','a5100000-0000-4000-8000-000000000021','https://media.example.invalid/held.jpg','a5100000-0000-4000-8000-000000000002');
select pg_temp.abuse_assert((select lifecycle_status='hidden' and cardinality(image_urls)=1 from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000021'),'attachment bypassed hold');
select pg_temp.abuse_assert((select count(*)=1 from public.safety_user_notices where metadata->>'review_id'='a5100000-0000-4000-8000-000000000021' and title='Dein Beitrag wird geprüft'),'attachment duplicated notice');
select pg_temp.abuse_assert((public.safety_register_content_snapshot_v1('review','a5100000-0000-4000-8000-000000000021','review')->>'analysis_required')::boolean=false,'held review requested another provider evaluation');
select pg_temp.abuse_assert(not exists(select 1 from public.safety_claim_evaluation_jobs_v2('image','abuse-fixture-worker',5) j where j->>'content_item_id'=(select id::text from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000021')),'held image job claimed');
update public.reviews set text='Der Service war schlecht.' where id='a5100000-0000-4000-8000-000000000021';
select pg_temp.abuse_assert(public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000021')->>'status'='PENDING_REVIEW','clean edit self-released hold');
select pg_temp.abuse_assert(public.safety_record_automated_evaluation_v2(
 (select c.id from public.safety_cases c join public.safety_content_items i on i.id=c.content_item_id where i.entity_type='review' and i.entity_id='a5100000-0000-4000-8000-000000000021'),
 (select content_hash from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000021'),
 '[{"signal_type":"specialized_moderation","provider":"openai","model":"synthetic-no-provider-call","flagged":false,"categories":{},"scores":{}}]',
 '{"caseStatus":"decided","finalAction":"allow","category":"none","severity":0,"confidence":0,"reasonCodes":[]}')->>'reason'='prepublication_hold_requires_human_review','clean edit worker released hold');
-- Another authenticated user cannot inspect this author's unpublished case.
select set_config('request.jwt.claim.sub','a5100000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"a5100000-0000-4000-8000-000000000003","role":"authenticated","session_id":"a5100000-0000-4000-8000-000000000003"}',true);
set local role authenticated;
do $$begin
 begin perform public.safety_review_publication_status_v1('a5100000-0000-4000-8000-000000000020');raise exception 'foreign status exposed';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Human approval restores visibility, and an unchanged source cannot undo approval.
select set_config('request.jwt.claim.sub','a5100000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"a5100000-0000-4000-8000-000000000001","role":"authenticated","session_id":"a5100000-0000-4000-8000-000000000001"}',true);
select public.safety_admin_decide_user_content_v2(current_setting('test.abuse.case')::uuid,current_setting('test.abuse.hash'),'allow',p_public_explanation=>'Nach menschlicher Prüfung freigegeben.');
update public.reviews set text=text where id='a5100000-0000-4000-8000-000000000020';
select pg_temp.abuse_assert((select lifecycle_status='live' from public.safety_content_items where entity_type='review' and entity_id='a5100000-0000-4000-8000-000000000020'),'human approval overwritten');
select pg_temp.abuse_assert(not has_function_privilege('anon','public.safety_review_publication_status_v1(uuid)','execute') and not has_function_privilege('authenticated','public.safety_review_direct_abuse_v1(text)','execute'),'internal classifier leaked to client');
select pg_temp.abuse_assert((select status='shadow' from public.safety_get_current_policy_v1('backyrd-global')),'global moderation activated');
rollback;
