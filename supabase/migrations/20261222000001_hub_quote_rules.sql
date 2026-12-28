-- Quote requests: rules that were missing.
--
--  * A quote past its valid-until date cannot be accepted; the team renews it
--    by setting a new date, without sending a new version.
--  * "Quote ready" needs a quote. Zoho may still say Quoted with none sent:
--    the stage follows Zoho, and the advisor is told the quote is being prepared.
--  * The version the advisor accepted is kept on the request.
--  * "Waiting for us" means the advisor acted last and the team has not
--    answered. Opening a request no longer clears it.
--  * The Zoho job: requests that can never sync, and Bookings deleted in Zoho,
--    no longer hold a place in the queue.
--
-- Additive: new nullable or defaulted columns, functions replaced in place.
-- Safe on a database that already has requests.

-- ---------------------------------------------------------------- columns
alter table public.hub_quote_requests
  add column if not exists accepted_proposal_id bigint references public.hub_quote_proposals (id) on delete set null,
  -- When the advisor started waiting for the team; null while the team has answered.
  add column if not exists waiting_since timestamptz,
  -- The first time the team answered (a reply, a quote or a stage change).
  add column if not exists first_answered_at timestamptz,
  -- Zoho job.
  add column if not exists crm_last_attempt_at timestamptz,
  add column if not exists crm_deal_create_started_at timestamptz,
  add column if not exists stage_push_attempts int not null default 0,
  add column if not exists zoho_missing_checks int not null default 0,
  add column if not exists zoho_gone_at timestamptz;

-- "Today" where the day ends last (UTC-12). A date counts as past only once it
-- is over everywhere on Earth, so nobody is refused their own local today.
create or replace function public.hub_today_anywhere()
returns date language sql stable as $$
  select ((now() at time zone 'UTC') - interval '12 hours')::date;
$$;

-- ---------------------------------------------------------------- existing requests
-- Waiting for the team: the request is open and its last entry came from the advisor.
with last as (
  select distinct on (m.quote_id) m.quote_id, m.from_staff, m.created_at
  from public.hub_quote_messages m
  order by m.quote_id, m.id desc
)
update public.hub_quote_requests q
set staff_unread = (q.status not in ('completed', 'lost', 'cancelled') and not l.from_staff),
    waiting_since = case when q.status not in ('completed', 'lost', 'cancelled') and not l.from_staff then l.created_at end
from last l
where l.quote_id = q.id
  and (q.staff_unread is distinct from (q.status not in ('completed', 'lost', 'cancelled') and not l.from_staff)
       or (q.waiting_since is null and q.status not in ('completed', 'lost', 'cancelled') and not l.from_staff));

update public.hub_quote_requests set waiting_since = last_activity_at where staff_unread and waiting_since is null;

update public.hub_quote_requests q
set first_answered_at = a.first_at
from (select quote_id, min(created_at) as first_at from public.hub_quote_messages where from_staff group by quote_id) a
where a.quote_id = q.id and q.first_answered_at is null;

-- The version that was current when the advisor pressed Accept.
update public.hub_quote_requests q
set accepted_proposal_id = (
  select p.id from public.hub_quote_proposals p
  where p.quote_id = q.id and p.created_at <= e.accepted_at
  order by p.version desc limit 1)
from (
  select quote_id, max(created_at) as accepted_at
  from public.hub_quote_messages
  where kind = 'event' and not from_staff and body = 'Quote accepted.'
  group by quote_id
) e
where e.quote_id = q.id
  and q.accepted_proposal_id is null
  and q.status in ('accepted', 'deposit_paid', 'booked', 'completed');

-- ---------------------------------------------------------------- bookkeeping
create or replace function public.hub_quote_requests_track()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.staff_unread and new.waiting_since is null then new.waiting_since := now(); end if;
    return new;
  end if;
  if new.staff_unread and not old.staff_unread then
    new.waiting_since := now();
  elsif not new.staff_unread then
    new.waiting_since := null;
  end if;
  -- A new stage is a new thing to send to Zoho: it gets its own tries.
  if new.status is distinct from old.status then new.stage_push_attempts := 0; end if;
  return new;
end $$;

drop trigger if exists hub_quote_requests_track on public.hub_quote_requests;
create trigger hub_quote_requests_track before insert or update on public.hub_quote_requests
  for each row execute function public.hub_quote_requests_track();

create index if not exists hub_quote_requests_sync_idx on public.hub_quote_requests (crm_last_attempt_at nulls first, id)
  where zoho_gone_at is null;

-- ---------------------------------------------------------------- the advisor
-- Accept the quote, ask for changes, or cancel the request.
create or replace function public.hub_quote_advisor_action(p_quote bigint, p_action text, p_message text default null)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_prop public.hub_quote_proposals;
  v_next public.hub_quote_status;
  v_text text := nullif(btrim(coalesce(p_message, '')), '');
  v_event text;
  v_title text;
begin
  if not public.is_verified_agent() then raise exception 'Complete your profile first' using errcode = '42501'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote and agent_id = auth.uid() for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  -- The quote in front of the advisor: the latest version.
  select * into v_prop from public.hub_quote_proposals where quote_id = p_quote order by version desc limit 1;

  if p_action = 'accept' then
    if v_row.status <> 'quoted' or v_prop.id is null then raise exception 'There is no quote to accept right now' using errcode = 'P0001'; end if;
    if v_prop.valid_until is not null and v_prop.valid_until < public.hub_today_anywhere() then
      raise exception 'This quote has expired. Ask us to renew it.' using errcode = 'P0001';
    end if;
    v_next := 'accepted'; v_event := 'Quote accepted (version ' || v_prop.version || ').'; v_title := 'Quote accepted';
  elsif p_action = 'request_changes' then
    if v_row.status <> 'quoted' or v_prop.id is null then raise exception 'There is no quote to change right now' using errcode = 'P0001'; end if;
    if v_text is null then raise exception 'Tell us what to change' using errcode = 'P0001'; end if;
    v_next := 'renegotiating'; v_event := 'Changes requested.'; v_title := 'Changes requested';
  elsif p_action = 'cancel' then
    if v_row.status not in ('request', 'quoted', 'renegotiating') then
      raise exception 'This request can no longer be cancelled here. Send us a message instead.' using errcode = 'P0001';
    end if;
    v_next := 'cancelled'; v_event := 'Request cancelled by the advisor.'; v_title := 'Request cancelled';
  else
    raise exception 'Unknown action %', p_action using errcode = 'P0001';
  end if;

  update public.hub_quote_requests
  set status = v_next, status_changed_at = now(), stage_push_pending = true,
      -- A cancelled request has nothing left to answer; the team still hears about it.
      staff_unread = (p_action <> 'cancel'), agent_unread = false, last_activity_at = now(),
      accepted_proposal_id = case when p_action = 'accept' then v_prop.id else null end
  where id = p_quote returning * into v_row;
  perform public.hub_quote_event(p_quote, v_event, false);
  if v_text is not null then
    insert into public.hub_quote_messages (quote_id, sender_id, from_staff, body) values (p_quote, auth.uid(), false, left(v_text, 4000));
  end if;
  perform public.hub_quote_notify_staff(v_row, v_title, coalesce(left(v_text, 400), v_row.title));
  return v_row;
end $$;

-- ---------------------------------------------------------------- both sides
create or replace function public.hub_quote_post_message(p_quote bigint, p_body text)
returns public.hub_quote_messages language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_msg public.hub_quote_messages;
  v_staff boolean := public.has_permission('quotes', 'update');
  v_text text := btrim(coalesce(p_body, ''));
begin
  if v_text = '' then raise exception 'Write a message first' using errcode = 'P0001'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null or not (v_staff or (v_row.agent_id = auth.uid() and public.is_verified_agent())) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  -- On their own request a team member writes as the advisor.
  if v_row.agent_id = auth.uid() then v_staff := false; end if;

  insert into public.hub_quote_messages (quote_id, sender_id, from_staff, body)
  values (p_quote, auth.uid(), v_staff, left(v_text, 4000)) returning * into v_msg;
  update public.hub_quote_requests
  set last_activity_at = now(),
      agent_unread = case when v_staff then true else false end,
      staff_unread = case when v_staff then false else true end,
      first_answered_at = case when v_staff then coalesce(first_answered_at, now()) else first_answered_at end
  where id = p_quote;

  if v_staff then
    perform public.hub_quote_notify_agent(v_row, 'TravelXM replied to your quote request', left(v_text, 500));
  else
    perform public.hub_quote_notify_staff(v_row, 'New message on a quote', left(v_text, 500));
  end if;
  return v_msg;
end $$;

-- Opening a request reads the caller's own notifications about it. It no longer
-- answers for the team: "waiting for us" ends with a reply, a quote or a stage change.
create or replace function public.hub_quote_mark_read(p_quote bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.hub_quote_requests set agent_unread = false
  where id = p_quote and agent_id = auth.uid() and agent_unread;
  update public.hub_notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and href in ('/quotes/' || p_quote, '/admin/quotes/' || p_quote);
end $$;

-- ---------------------------------------------------------------- the team
create or replace function public.hub_quote_staff_set_status(p_quote bigint, p_status public.hub_quote_status)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status = p_status then return v_row; end if;
  if p_status = 'quoted' and not exists (select 1 from public.hub_quote_proposals where quote_id = p_quote) then
    raise exception 'Send a quote first. The request moves to Quote ready when you send it.' using errcode = 'P0001';
  end if;

  update public.hub_quote_requests
  set status = p_status, status_changed_at = now(), stage_push_pending = true,
      agent_unread = true, staff_unread = false, last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now()),
      -- Back before "Accepted": nothing is accepted any more.
      accepted_proposal_id = case when p_status in ('request', 'quoted', 'renegotiating') then null else accepted_proposal_id end
  where id = p_quote returning * into v_row;
  perform public.hub_quote_event(p_quote, 'TravelXM moved this to ' || public.hub_quote_label(p_status) || '.', true);
  perform public.hub_quote_notify_agent(v_row, 'Your quote request is now: ' || public.hub_quote_label(p_status), v_row.title);
  return v_row;
end $$;

-- Sends the quote as a link (Travefy, or any https page) or as an uploaded PDF.
create or replace function public.hub_quote_send_proposal(
  p_quote bigint,
  p_url text default null,
  p_total_price numeric default null,
  p_valid_until date default null,
  p_note text default null,
  p_provider text default 'link',
  p_external_id text default null,
  p_file_path text default null,
  p_file_name text default null,
  p_file_size bigint default null
)
returns public.hub_quote_proposals language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_prop public.hub_quote_proposals;
  v_version int;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
  v_file text := nullif(btrim(coalesce(p_file_path, '')), '');
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if v_url is null and v_file is null then raise exception 'Add the link to the quote or upload the PDF' using errcode = 'P0001'; end if;
  if p_valid_until is not null and p_valid_until < public.hub_today_anywhere() then
    raise exception 'The valid-until date has already passed. Choose today or a later date.' using errcode = 'P0001';
  end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status in ('cancelled', 'lost', 'completed') then
    raise exception 'This request is closed. Change its stage first.' using errcode = 'P0001';
  end if;

  select coalesce(max(version), 0) + 1 into v_version from public.hub_quote_proposals where quote_id = p_quote;
  insert into public.hub_quote_proposals (quote_id, version, provider, url, external_id, file_path, file_name, file_size, total_price, valid_until, note, created_by)
  values (
    p_quote, v_version,
    case when v_file is not null and v_url is null then 'file' else p_provider end,
    v_url, p_external_id, v_file,
    case when v_file is not null then nullif(btrim(coalesce(p_file_name, '')), '') end,
    case when v_file is not null then p_file_size end,
    p_total_price, p_valid_until, v_note, auth.uid())
  returning * into v_prop;

  update public.hub_quote_requests
  set status = case when status in ('request', 'renegotiating', 'quoted') then 'quoted'::public.hub_quote_status else status end,
      status_changed_at = case when status in ('request', 'renegotiating') then now() else status_changed_at end,
      stage_push_pending = true,
      agent_unread = true, staff_unread = false, last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now())
  where id = p_quote returning * into v_row;
  perform public.hub_quote_event(p_quote, case when v_version = 1 then 'TravelXM sent the quote.' else 'TravelXM sent an updated quote (version ' || v_version || ').' end, true);
  perform public.hub_quote_notify_agent(
    v_row,
    case when v_version = 1 then 'Your quote is ready' else 'Your quote was updated' end,
    coalesce(v_note, 'Open it to see the details, accept it or ask for changes.'));
  return v_prop;
end $$;

-- Renews the quote: a new valid-until date on the latest version, without
-- sending a new one. The advisor is told and can accept again.
create or replace function public.hub_quote_set_valid_until(p_quote bigint, p_valid_until date)
returns public.hub_quote_proposals language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_prop public.hub_quote_proposals;
  v_was_expired boolean;
  v_date text;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if p_valid_until is null then raise exception 'Choose a date' using errcode = 'P0001'; end if;
  if p_valid_until < public.hub_today_anywhere() then
    raise exception 'The valid-until date has already passed. Choose today or a later date.' using errcode = 'P0001';
  end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status in ('cancelled', 'lost', 'completed') then
    raise exception 'This request is closed. Change its stage first.' using errcode = 'P0001';
  end if;
  select * into v_prop from public.hub_quote_proposals where quote_id = p_quote order by version desc limit 1;
  if v_prop.id is null then raise exception 'Send a quote first.' using errcode = 'P0001'; end if;
  if v_prop.valid_until = p_valid_until then return v_prop; end if;

  v_was_expired := v_prop.valid_until is not null and v_prop.valid_until < public.hub_today_anywhere();
  v_date := to_char(p_valid_until, 'FMMonth FMDD, YYYY');
  update public.hub_quote_proposals set valid_until = p_valid_until where id = v_prop.id returning * into v_prop;
  update public.hub_quote_requests
  set agent_unread = true, staff_unread = false, last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now())
  where id = p_quote returning * into v_row;
  perform public.hub_quote_event(p_quote, 'TravelXM set the quote''s valid-until date to ' || v_date || '.', true);
  perform public.hub_quote_notify_agent(
    v_row,
    case when v_was_expired then 'Your quote is valid again until ' else 'Your quote is now valid until ' end || v_date,
    case when v_row.status = 'quoted' then 'Open it to accept it or ask for changes.' else v_row.title end);
  return v_prop;
end $$;

revoke execute on function public.hub_quote_set_valid_until(bigint, date) from public, anon;
grant execute on function public.hub_quote_set_valid_until(bigint, date) to authenticated;

-- Lets the Zoho job try again after it gave up: creating the Booking, sending a
-- stage, or looking for a Booking it could no longer find.
create or replace function public.hub_quote_retry_crm(p_quote bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  update public.hub_quote_requests
  set crm_attempts = 0, crm_claimed_at = null, crm_sync_error = null,
      stage_push_attempts = 0, zoho_missing_checks = 0, zoho_gone_at = null, zoho_checked_at = null
  where id = p_quote;
end $$;

-- ---------------------------------------------------------------- Zoho job (server only)
-- A 3-minute lease on the Zoho work of one request. Creating the Booking gives
-- up after 8 tries until someone presses "Try again" in Admin.
create or replace function public.claim_hub_quote_sync(p_quote bigint)
returns setof public.hub_quote_requests
language sql security definer set search_path = public as $$
  update public.hub_quote_requests
  set crm_claimed_at = now(),
      crm_last_attempt_at = now(),
      crm_attempts = crm_attempts + case when zoho_deal_id is null then 1 else 0 end
  where id = p_quote
    and (crm_claimed_at is null or crm_claimed_at < now() - interval '3 minutes')
    and (zoho_deal_id is not null or crm_attempts < 8)
    and zoho_gone_at is null
  returning *;
$$;

-- The requests the job should work on now: only ones it can actually take
-- (not given up, not gone from Zoho, not being worked on), least recently
-- tried first, so one that keeps failing never holds back newer ones.
create or replace function public.hub_quote_sync_queue(p_limit int default 25)
returns setof bigint
language sql stable security definer set search_path = public as $$
  select q.id
  from public.hub_quote_requests q
  where q.zoho_gone_at is null
    and (q.zoho_deal_id is not null or q.crm_attempts < 8)
    and (q.crm_claimed_at is null or q.crm_claimed_at < now() - interval '3 minutes')
    and (
      q.zoho_deal_id is null
      or (q.stage_push_pending and q.stage_push_attempts < 8)
      or exists (select 1 from public.hub_quote_messages m where m.quote_id = q.id and m.kind = 'message' and not m.crm_note_added)
    )
  order by q.crm_last_attempt_at asc nulls first, q.id
  limit greatest(1, least(coalesce(p_limit, 25), 200));
$$;

-- Bookings Zoho did not return. After three checks in a row the request is
-- marked as gone from Zoho, the team is told, and the job stops asking.
create or replace function public.hub_quote_mark_crm_missing(p_quotes bigint[])
returns int language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_gone int := 0;
begin
  for v_row in
    update public.hub_quote_requests
    set zoho_checked_at = now(),
        zoho_missing_checks = zoho_missing_checks + 1,
        zoho_gone_at = case when zoho_missing_checks + 1 >= 3 then now() else null end
    where id = any (p_quotes) and zoho_deal_id is not null and zoho_gone_at is null
    returning *
  loop
    if v_row.zoho_gone_at is not null then
      v_gone := v_gone + 1;
      perform public.hub_quote_notify_staff(v_row, 'A Booking no longer exists in Zoho', v_row.title);
    end if;
  end loop;
  return v_gone;
end $$;

-- A stage changed by hand in Zoho. Ignored while a change made here is still
-- on its way to Zoho, so the newest Hub change is never undone.
create or replace function public.hub_quote_apply_crm_stage(p_quote bigint, p_status public.hub_quote_status)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_no_quote boolean;
begin
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null or v_row.stage_push_pending or v_row.status = p_status then return false; end if;
  -- Zoho says Quoted, but no quote was sent from the Hub: the stage follows
  -- Zoho, and the advisor is not told a quote is ready when there is none to open.
  v_no_quote := p_status = 'quoted' and not exists (select 1 from public.hub_quote_proposals where quote_id = p_quote);
  update public.hub_quote_requests
  set status = p_status, status_changed_at = now(), last_activity_at = now(),
      agent_unread = case when v_no_quote then agent_unread else true end,
      staff_unread = false,
      first_answered_at = coalesce(first_answered_at, now()),
      accepted_proposal_id = case when p_status in ('request', 'quoted', 'renegotiating') then null else accepted_proposal_id end
  where id = p_quote returning * into v_row;
  if v_no_quote then
    insert into public.hub_quote_messages (quote_id, from_staff, kind, body)
    values (p_quote, true, 'event', 'TravelXM is preparing your quote.');
  else
    insert into public.hub_quote_messages (quote_id, from_staff, kind, body)
    values (p_quote, true, 'event', 'TravelXM moved this to ' || public.hub_quote_label(p_status) || '.');
    perform public.hub_quote_notify_agent(v_row, 'Your quote request is now: ' || public.hub_quote_label(p_status), v_row.title);
  end if;
  return true;
end $$;

-- ---------------------------------------------------------------- the daily summary for the team
-- What a daily email to the team would list (the email itself is not built yet):
--   first_answer     the advisor is still waiting for the team's first answer
--   advisor_replied  the advisor wrote, asked for changes or accepted, and nobody answered
--   expiring         a quote the advisor can still accept whose valid-until date is close
-- `since` is when the wait began (or when the quote was sent).
create or replace function public.hub_quote_staff_digest(p_expiring_days int default 3)
returns table (
  section text, quote_id bigint, title text, ref text, advisor_name text, advisor_email text,
  status public.hub_quote_status, since timestamptz, valid_until date
)
language sql stable security definer set search_path = public as $$
  select
    case when q.first_answered_at is null then 'first_answer' else 'advisor_replied' end,
    q.id, q.title, public.hub_quote_ref(q), p.full_name, p.email, q.status,
    coalesce(q.waiting_since, q.last_activity_at), null::date
  from public.hub_quote_requests q
  left join public.profiles p on p.id = q.agent_id
  where q.staff_unread and q.status not in ('completed', 'lost', 'cancelled')
  union all
  select 'expiring', q.id, q.title, public.hub_quote_ref(q), p.full_name, p.email, q.status, lp.created_at, lp.valid_until
  from public.hub_quote_requests q
  join lateral (select * from public.hub_quote_proposals x where x.quote_id = q.id order by x.version desc limit 1) lp on true
  left join public.profiles p on p.id = q.agent_id
  where q.status = 'quoted'
    and lp.valid_until between public.hub_today_anywhere() and public.hub_today_anywhere() + greatest(0, coalesce(p_expiring_days, 3))
  order by 1, 8;
$$;

revoke execute on function public.hub_quote_sync_queue(int) from public, anon, authenticated;
revoke execute on function public.hub_quote_mark_crm_missing(bigint[]) from public, anon, authenticated;
revoke execute on function public.hub_quote_staff_digest(int) from public, anon, authenticated;
grant execute on function public.hub_quote_sync_queue(int) to service_role;
grant execute on function public.hub_quote_mark_crm_missing(bigint[]) to service_role;
grant execute on function public.hub_quote_staff_digest(int) to service_role;

-- ---------------------------------------------------------------- the list
-- The view was made with q.*, which is fixed when the view is created: made
-- again so it carries the new columns. Same name, same access.
drop view if exists public.hub_quote_list;
create view public.hub_quote_list with (security_invoker = true) as
select
  q.*,
  p.full_name as advisor_name,
  p.email as advisor_email,
  p.company as advisor_company
from public.hub_quote_requests q
left join public.profiles p on p.id = q.agent_id;

grant select on public.hub_quote_list to authenticated;
