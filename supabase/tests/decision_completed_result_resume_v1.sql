\set ON_ERROR_STOP on
-- backyrd:authorization-positive
-- backyrd:authorization-negative
begin;
create function pg_temp.result_assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'completed result: %',label; end if; end $$;
insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('15000000-0000-4000-8000-000000000001','authenticated','authenticated','result-one@fixture.invalid','',now(),now()),
 ('15000000-0000-4000-8000-000000000002','authenticated','authenticated','result-two@fixture.invalid','',now(),now());
select pg_temp.result_assert(
 not has_function_privilege('anon','public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)','execute')
 and not has_function_privilege('authenticated','public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)','execute')
 and has_function_privilege('service_role','public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)','execute'),
 'no new client grant; service only');
select pg_temp.result_assert(not has_table_privilege('service_role','decision_vnext_private.product_idempotency_records_v1','SELECT,INSERT,UPDATE,DELETE'),'ledger remains private');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select public.backyrd_decision_vnext_product_activate_v1(0,repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),clock_timestamp()+interval '1 hour');
do $$
declare actor uuid:='15000000-0000-4000-8000-000000000001'; bytes text; hash text; result jsonb;
begin
 result:=public.backyrd_decision_vnext_product_result_read_v1(actor,repeat('1',64),repeat('2',64),repeat('3',64),repeat('a',64),repeat('b',64),repeat('c',64),1);
 perform pg_temp.result_assert(result->>'status'='PENDING','missing result is pending, never fabricated matches');
 bytes:=jsonb_build_object('response',jsonb_build_object('requestHash',repeat('3',64),'candidates','[]'::jsonb,'personalization',jsonb_build_object('state','NEUTRAL'),'learning',jsonb_build_object('mode','DISABLED_NEUTRAL')),
   'envelope',jsonb_build_object('requestHash',repeat('3',64),'actor',jsonb_build_object('subjectBindingHash',repeat('1',64)),'authority',jsonb_build_object('serverTime',clock_timestamp())))::text;
 hash:=encode(extensions.digest(convert_to(bytes,'UTF8'),'sha256'),'hex');
 perform public.backyrd_decision_vnext_product_idempotency_commit_v1('PRODUCT_DECISION_VNEXT_EVALUATION',actor,repeat('1',64),repeat('2',64),repeat('3',64),'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,bytes,hash,3600);
 result:=public.backyrd_decision_vnext_product_result_read_v1(actor,repeat('1',64),repeat('2',64),repeat('3',64),repeat('a',64),repeat('b',64),repeat('c',64),1);
 perform pg_temp.result_assert(result->>'status'='REPLAYED' and result->>'responseEnvelopeBytes'=bytes and result->>'responseHash'=hash,'own result is returned byte-identically');
 result:=public.backyrd_decision_vnext_product_result_read_v1('15000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),repeat('3',64),repeat('a',64),repeat('b',64),repeat('c',64),1);
 perform pg_temp.result_assert(result='{"status":"CONFLICT"}'::jsonb,'other account never receives stored bytes');
 result:=public.backyrd_decision_vnext_product_result_read_v1(actor,repeat('1',64),repeat('2',64),repeat('4',64),repeat('a',64),repeat('b',64),repeat('c',64),1);
 perform pg_temp.result_assert(result='{"status":"CONFLICT"}'::jsonb,'changed payload never receives old result');
 begin
  perform public.backyrd_decision_vnext_product_result_read_v1(actor,repeat('1',64),repeat('2',64),repeat('3',64),repeat('f',64),repeat('b',64),repeat('c',64),1);
  raise exception 'wrong release allowed';
 exception when sqlstate '55000' then null; end;
end $$;
-- Run the real grant boundary, not just a privilege inventory.
set local role authenticated;
do $$ begin
 perform public.backyrd_decision_vnext_product_result_read_v1('15000000-0000-4000-8000-000000000001',repeat('1',64),repeat('2',64),repeat('3',64),repeat('a',64),repeat('b',64),repeat('c',64),1);
 raise exception 'authenticated caller allowed';
exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.result_assert((select prosecdef and 'search_path=""'=any(proconfig) and 'statement_timeout=3s'=any(proconfig) from pg_proc where oid='public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)'::regprocedure),'fixed security path and bounded read budget');
rollback;
