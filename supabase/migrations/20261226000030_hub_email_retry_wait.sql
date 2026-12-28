-- After a failed send the app writes when to try again (10 minutes, then 4 times longer
-- each time, in not_before), so five tries last most of a day instead of half an hour.
-- Emails about quotes already waited for not_before; announcements now do too.
CREATE OR REPLACE FUNCTION public.claim_hub_email_outbox(p_limit integer, p_kind text DEFAULT NULL::text, p_daily_cap integer DEFAULT NULL::integer)
 RETURNS SETOF hub_email_outbox
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        and (c.not_before is null or c.not_before <= now())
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
          and (c.not_before is null or c.not_before <= now())
          and (c.claimed_at is null or c.claimed_at < now() - interval '10 minutes')
        order by c.created_at, c.id
        limit v_room
        for update skip locked
      )
      returning o.*;
    end if;
  end if;
end $function$;
