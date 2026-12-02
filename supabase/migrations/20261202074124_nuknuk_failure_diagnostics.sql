-- Additive, service-only operational diagnostics. Existing readers/retention remain canonical.
alter table public.backyrd_nuknuk_request_activity_v1
  add column failure_diagnostic jsonb,
  add constraint nuknuk_failure_diagnostic_shape check (
    failure_diagnostic is null or coalesce((
      jsonb_typeof(failure_diagnostic) = 'object'
      and failure_diagnostic ?& array['version','category','reason','referenceId','providerStatus','code','model','profile','weightsHash']
      and failure_diagnostic - array['location','version','category','reason','referenceId','providerStatus','code','model','profile','weightsHash'] = '{}'::jsonb
      and failure_diagnostic->'version' = '1'::jsonb
      and failure_diagnostic->>'category' in ('TRANSPORT','MODEL_OUTPUT','CONTRACT','SEMANTIC','UNSUPPORTED','OVERLOAD','TIMEOUT','SEARCH_DATA','INTERNAL')
      and failure_diagnostic->>'reason' ~ '^[a-z][a-z0-9_]{0,95}$'
      and failure_diagnostic->>'referenceId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and (failure_diagnostic->'providerStatus' = 'null'::jsonb or
        (jsonb_typeof(failure_diagnostic->'providerStatus') = 'number' and failure_diagnostic->>'providerStatus' ~ '^[45][0-9]{2}$'))
      and (not (failure_diagnostic ? 'location') or failure_diagnostic->'location' = 'null'::jsonb or (jsonb_typeof(failure_diagnostic->'location') = 'string' and length(failure_diagnostic->>'location') <= 300 and failure_diagnostic->>'location' ~ '^[$][.a-zA-Z0-9_\[\]]*$'))
      and failure_diagnostic->>'code' in ('DECISION_UNAVAILABLE','DECISION_NUKNUK_UNRESOLVED','DECISION_NUKNUK_BUSY','DECISION_NUKNUK_OUTPUT_INVALID','DECISION_NUKNUK_MEANING_INVALID','DECISION_UNSUPPORTED_CAPABILITY','REQUEST_TIMEOUT','RATE_LIMITED','IDEMPOTENCY_CONFLICT')
      and (failure_diagnostic->'model' = 'null'::jsonb or (jsonb_typeof(failure_diagnostic->'model') = 'string' and failure_diagnostic->>'model' ~ '^[A-Za-z0-9_.:-]{1,128}$'))
      and failure_diagnostic->>'profile' in ('r10','r12')
      and (failure_diagnostic->'weightsHash' = 'null'::jsonb or failure_diagnostic->>'weightsHash' ~ '^[a-f0-9]{64}$')
    ), false)
  );
comment on column public.backyrd_nuknuk_request_activity_v1.failure_diagnostic is
  'Fixed operational codes, server-generated support reference and configured model identity only. No actor/product-request identifiers, text, payload, exception message, stack, token or credential. Same service-only access and seven-day retention as the activity row. Historical null means cause not recorded.';
