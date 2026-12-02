begin;

-- backyrd:authorization-positive
set local role service_role;
insert into public.backyrd_nuknuk_request_activity_v1
  (outcome, path, clarification, candidate_count, model_calls, model_ms, librarian_ms, total_ms, failure_stage)
values ('MATCHES','SIMPLE',true,3,1,120,210,550,null),
  ('TIMEOUT','FULL',false,null,1,2000,null,2020,'INTERPRETATION');
insert into public.backyrd_nuknuk_request_activity_v1
  (recorded_at, outcome, path, clarification, model_calls, total_ms)
values (now() - interval '8 days','ERROR','NO_MODEL_CALL',false,0,1);

do $$
declare overview jsonb := public.backyrd_nuknuk_activity_overview_v1();
begin
  if overview->'totals' <> '{"requests":2,"matches":1,"provisional":0,"clarifications":1,"errors":1,"medianMs":550,"p95Ms":2020}'::jsonb
    or jsonb_array_length(overview->'recent') <> 2 then
    raise exception 'NukNuk activity overview did not match expected statistics';
  end if;
end $$;
reset role;

-- backyrd:authorization-negative
set local role authenticated;
do $$
begin
  begin perform public.backyrd_nuknuk_activity_overview_v1(); raise exception 'authenticated can read activity';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.backyrd_nuknuk_request_activity_v1; raise exception 'authenticated can select activity';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$
declare retention text;
begin
  if has_function_privilege('anon', 'public.backyrd_nuknuk_activity_overview_v1()', 'execute')
    or has_table_privilege('anon', 'public.backyrd_nuknuk_request_activity_v1', 'select') then
    raise exception 'anon can read activity';
  end if;
  select command into strict retention from cron.job where jobname = 'backyrd-nuknuk-activity-retention-v1';
  execute retention;
  if (select count(*) from public.backyrd_nuknuk_request_activity_v1) <> 2 then
    raise exception 'NukNuk activity retention did not remove only the expired row';
  end if;
end $$;

-- The same service-only RPC retains a fixed diagnostic and the independent
-- support reference. No query, actor or Product request identifier is needed.
set local role service_role;
do $$
declare diagnostic jsonb := '{"version":1,"category":"CONTRACT","reason":"duplicate_id","referenceId":"11111111-1111-4111-8111-111111111111","providerStatus":null,"code":"DECISION_NUKNUK_OUTPUT_INVALID","model":"nuknuk-9b-r14","profile":"r12","weightsHash":null,"location":"$.facts"}'::jsonb;
  invalid jsonb; overview jsonb;
begin
  insert into public.backyrd_nuknuk_request_activity_v1(outcome,path,clarification,model_calls,total_ms,failure_stage,failure_diagnostic)
    values ('ERROR','FULL',false,1,1250,'INTERPRETATION',diagnostic);
  overview := public.backyrd_nuknuk_activity_overview_v1();
  if not exists (select 1 from jsonb_array_elements(overview->'recent') row where row->'failure_diagnostic' = diagnostic) then
    raise exception 'authorized overview dropped the concrete validator reason';
  end if;
  foreach invalid in array array[
    diagnostic || '{"prompt":"not permitted"}'::jsonb,
    diagnostic || '{"rawResponse":"not permitted"}'::jsonb,
    diagnostic || '{"userId":"not permitted"}'::jsonb,
    diagnostic || '{"requestId":"not permitted"}'::jsonb,
    diagnostic || '{"providerStatus":"401"}'::jsonb,
    diagnostic || '{"referenceId":"user text"}'::jsonb,
    diagnostic || '{"model":"https://private-endpoint/"}'::jsonb,
    diagnostic || '{"category":"USER_MISUNDERSTOOD"}'::jsonb,
    diagnostic - 'reason'
  ] loop
    begin
      insert into public.backyrd_nuknuk_request_activity_v1(outcome,path,clarification,model_calls,total_ms,failure_diagnostic)
        values ('ERROR','FULL',false,1,1,invalid);
      raise exception 'unbounded operational payload accepted';
    exception when check_violation then null; end;
  end loop;
end $$;
reset role;

set local role authenticated;
do $$ begin
  begin
    insert into public.backyrd_nuknuk_request_activity_v1(outcome,path,clarification,model_calls,total_ms)
      values ('ERROR','FULL',false,1,1);
    raise exception 'authenticated can write operational diagnostics';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.backyrd_nuknuk_activity_overview_v1(); raise exception 'anon can read diagnostics';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.backyrd_nuknuk_request_activity_v1(outcome,path,clarification,model_calls,total_ms)
      values ('ERROR','FULL',false,1,1);
    raise exception 'anon can write diagnostics';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

rollback;
