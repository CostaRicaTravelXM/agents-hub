-- The email queue: rules that were missing.
--
--  * An email whose worker died on its last try stayed "pending" for ever: it
--    is now marked failed.
--  * An announcement queued before the advisor unsubscribed is skipped when
--    its turn comes.
--  * A daily limit: once the Hub has sent p_daily_cap emails in a UTC day,
--    announcements wait for the next day. Emails about quotes and system
--    emails are always sent.
--  * A queued email can carry a key that makes it unique, so the same notice
--    is never queued twice.
--
-- Additive, and safe on a queue that already has rows.

alter table public.hub_email_outbox add column if not exists dedupe_key text;
-- Not a partial index: the server's "insert unless it exists" needs a plain one. Rows without a key never clash.
create unique index if not exists hub_email_outbox_dedupe_idx on public.hub_email_outbox (dedupe_key);
create index if not exists hub_email_outbox_sent_idx on public.hub_email_outbox (sent_at) where status = 'sent';

-- Emails actually sent since midnight UTC.
create or replace function public.hub_emails_sent_today()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.hub_email_outbox
  where status = 'sent' and sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
$$;

-- For Admin → Notifications: today's count, and how many announcement emails still wait.
create or replace function public.hub_email_day_stats()
returns table (sent_today int, announcements_waiting int)
language sql stable security definer set search_path = public as $$
  select
    case when public.has_permission('notifications', 'read') then public.hub_emails_sent_today() else 0 end,
    case when public.has_permission('notifications', 'read')
      then (select count(*)::int from public.hub_email_outbox where status = 'pending' and kind = 'announcement')
      else 0 end;
$$;

drop function if exists public.claim_hub_email_outbox(int, text);

-- Takes a 10-minute lease on emails waiting to go out. Gives up after 5 tries.
-- Quote and system emails first and always; announcements only while the day
-- has room under p_daily_cap (null: no limit).
create or replace function public.claim_hub_email_outbox(p_limit int, p_kind text default null, p_daily_cap int default null)
returns setof public.hub_email_outbox
language plpgsql security definer set search_path = public as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 25), 500));
  v_taken int := 0;
  v_room int;
begin
  -- Out of tries and nobody is working on it: the worker died on the last one.
  update public.hub_email_outbox
  set status = 'failed', claimed_at = null,
      last_error = coalesce(last_error, 'Stopped after 5 tries: the last one never finished.')
  where status = 'pending' and attempts >= 5
    and (claimed_at is null or claimed_at < now() - interval '10 minutes');

  -- The advisor stopped announcement emails after this one was queued.
  update public.hub_email_outbox o
  set status = 'skipped', claimed_at = null,
      last_error = 'Not sent: the advisor stopped announcement emails before its turn came.'
  where o.status = 'pending' and o.kind = 'announcement'
    and (o.claimed_at is null or o.claimed_at < now() - interval '10 minutes')
    and exists (select 1 from public.hub_notification_prefs p where p.user_id = o.user_id and not p.announcement_emails);

  if p_kind is distinct from 'announcement' then
    return query
    update public.hub_email_outbox o
    set claimed_at = now(), attempts = o.attempts + 1
    where o.id in (
      select c.id from public.hub_email_outbox c
      where c.status = 'pending' and c.attempts < 5 and c.kind <> 'announcement'
        and (c.claimed_at is null or c.claimed_at < now() - interval '10 minutes')
        and (p_kind is null or c.kind = p_kind)
      order by c.created_at, c.id
      limit v_limit
      for update skip locked
    )
    returning o.*;
    get diagnostics v_taken = row_count;
  end if;

  if p_kind is null or p_kind = 'announcement' then
    v_room := v_limit - v_taken;
    if p_daily_cap is not null then
      -- Announcements another run is sending right now count too, so two runs cannot pass the limit together.
      v_room := least(v_room, p_daily_cap - public.hub_emails_sent_today() - (
        select count(*)::int from public.hub_email_outbox
        where status = 'pending' and kind = 'announcement' and claimed_at >= now() - interval '10 minutes'));
    end if;
    if v_room > 0 then
      return query
      update public.hub_email_outbox o
      set claimed_at = now(), attempts = o.attempts + 1
      where o.id in (
        select c.id from public.hub_email_outbox c
        where c.status = 'pending' and c.attempts < 5 and c.kind = 'announcement'
          and (c.claimed_at is null or c.claimed_at < now() - interval '10 minutes')
        order by c.created_at, c.id
        limit v_room
        for update skip locked
      )
      returning o.*;
    end if;
  end if;
end $$;

revoke execute on function public.claim_hub_email_outbox(int, text, int) from public, anon, authenticated;
grant execute on function public.claim_hub_email_outbox(int, text, int) to service_role;
revoke execute on function public.hub_emails_sent_today() from public, anon, authenticated;
grant execute on function public.hub_emails_sent_today() to service_role;
revoke execute on function public.hub_email_day_stats() from public, anon;
grant execute on function public.hub_email_day_stats() to authenticated;
