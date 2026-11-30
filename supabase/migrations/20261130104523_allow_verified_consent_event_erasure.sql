-- The canonical Admin erasure transaction already deletes consent_events during
-- content_erasure, but the unconditional audit trigger prevented it from completing.
-- Keep ordinary DELETE and every UPDATE immutable; allow only that due, uncancelled
-- account-erasure transaction under the existing Privacy Admin authority.
create or replace function public.consent_events_immutable_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' and auth.uid() is not null and public.consent_is_admin_v1()
    and exists (
      select 1 from public.data_rights_requests r
      where r.user_id=old.user_id and r.request_type='account_deletion'
        and r.status='processing' and r.deletion_phase='content_erasure'
        and r.deletion_started_at is not null and r.cancelled_at is null
        and r.scheduled_for is not null and r.scheduled_for<=clock_timestamp()
    ) then return old; end if;
  raise exception 'consent_events_are_immutable' using errcode='42501';
end;
$$;
