-- Admin > Notifications: how many emails were given up after five tries, and "Try again".
-- An old email is counted but not sent again: its news is out of date. Neither is the
-- morning summary, which is only good for its day.
create function public.hub_email_failed_stats()
returns table (failed integer, can_retry integer)
language sql stable security definer set search_path = public as $$
  select count(*)::int, (count(*) filter (where o.created_at > now() - interval '7 days' and not o.payload ? 'desk_digest'))::int
  from public.hub_email_outbox o
  where o.status = 'failed' and o.created_at > now() - interval '30 days'
    and (select public.has_permission('notifications', 'read'));
$$;
revoke execute on function public.hub_email_failed_stats() from public, anon;
grant execute on function public.hub_email_failed_stats() to authenticated, service_role;

create function public.hub_email_retry_failed()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if not public.has_permission('notifications', 'create') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  update public.hub_email_outbox o
  set status = 'pending', attempts = 0, claimed_at = null, not_before = null
  where o.status = 'failed' and o.created_at > now() - interval '7 days' and not o.payload ? 'desk_digest';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.hub_email_retry_failed() from public, anon;
grant execute on function public.hub_email_retry_failed() to authenticated, service_role;
