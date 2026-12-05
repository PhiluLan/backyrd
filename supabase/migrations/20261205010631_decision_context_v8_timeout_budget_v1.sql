-- Preserve the existing v7 regional budget at the outer REST entrypoint.
-- Function body, service-only grants, global role limits and model stay intact.
alter function public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)
  set statement_timeout = '15s';
notify pgrst, 'reload schema';
