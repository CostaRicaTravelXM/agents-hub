-- Phase C, second part.
--
--  C9. The request form asks what the team ends up asking by email: the kind
--      of trip, nights, arrival airport, the children's ages, who sleeps where,
--      how active the travelers are, and whether the budget includes flights.
--      All optional. Requests that exist keep working with these empty.
--
--  C6. People in copy on a request: up to 5 extra addresses. Each gets the
--      advisor's emails about that request with a link of their own that only
--      reads it. They can stop the emails with one click, without signing in.
--
-- Additive: new columns and one new table, functions replaced in place. No row
-- is rewritten or removed.

-- ================================================================ C9: the new answers
alter table public.hub_quote_requests
  add column if not exists trip_kind text check (trip_kind in ('package', 'tours_transfers', 'villa', 'group', 'unsure')),
  add column if not exists nights int check (nights between 1 and 365),
  add column if not exists arrival_airport text check (arrival_airport in ('SJO', 'LIR', 'not_booked', 'other')),
  add column if not exists arrival_airport_other text check (char_length(arrival_airport_other) <= 120),
  -- One age per child, as far as the advisor knows them. 0 means under one year.
  add column if not exists children_ages int[] check (children_ages is null or (cardinality(children_ages) between 1 and 20 and 0 <= all (children_ages) and 17 >= all (children_ages))),
  add column if not exists rooming text check (char_length(rooming) <= 500),
  add column if not exists activity_level text check (activity_level in ('easy', 'moderate', 'active')),
  add column if not exists budget_includes_flights text check (budget_includes_flights in ('yes', 'no', 'unsure'));

-- Writes the new answers of a request that was just created. p is the form, as
-- the two "create" functions below receive it. Not callable from outside.
create or replace function public.hub_quote_apply_details(p_quote bigint, p jsonb)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_ages int[];
  v_airport text := nullif(btrim(coalesce(p ->> 'arrival_airport', '')), '');
begin
  if jsonb_typeof(p -> 'children_ages') = 'array' and jsonb_array_length(p -> 'children_ages') > 0 then
    select array_agg(a::int order by n) into v_ages from jsonb_array_elements_text(p -> 'children_ages') with ordinality as t (a, n);
  end if;
  update public.hub_quote_requests
  set trip_kind = nullif(btrim(coalesce(p ->> 'trip_kind', '')), ''),
      nights = nullif(p ->> 'nights', '')::int,
      arrival_airport = v_airport,
      arrival_airport_other = case when v_airport = 'other' then nullif(btrim(coalesce(p ->> 'arrival_airport_other', '')), '') end,
      children_ages = v_ages,
      rooming = nullif(btrim(coalesce(p ->> 'rooming', '')), ''),
      activity_level = nullif(btrim(coalesce(p ->> 'activity_level', '')), ''),
      budget_includes_flights = nullif(btrim(coalesce(p ->> 'budget_includes_flights', '')), '')
  where id = p_quote
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.hub_quote_apply_details(bigint, jsonb) from public, anon, authenticated;

-- The advisor's own form. Same as before, plus the new answers.
create or replace function public.create_hub_quote(p jsonb, p_client_key uuid)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.hub_quote_requests;
  v_name text;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not public.is_verified_agent() and not public.has_permission('quotes', 'update') then
    raise exception 'Complete your profile before requesting a quote' using errcode = '42501';
  end if;

  insert into public.hub_quote_requests (
    agent_id, client_key, title, destination, start_date, end_date, flexible_dates, adults, children,
    budget_per_person, departure_city, purpose, rooms, interests, notes, source_kind, source_slug, source_title
  ) values (
    v_uid, p_client_key,
    btrim(p ->> 'title'),
    coalesce(nullif(btrim(p ->> 'destination'), ''), 'Costa Rica'),
    nullif(p ->> 'start_date', '')::date,
    nullif(p ->> 'end_date', '')::date,
    coalesce((p ->> 'flexible_dates')::boolean, false),
    (p ->> 'adults')::int,
    coalesce((p ->> 'children')::int, 0),
    nullif(p ->> 'budget_per_person', '')::numeric,
    nullif(btrim(p ->> 'departure_city'), ''),
    nullif(btrim(p ->> 'purpose'), ''),
    nullif(p ->> 'rooms', '')::int,
    nullif(btrim(p ->> 'interests'), ''),
    nullif(btrim(p ->> 'notes'), ''),
    nullif(p ->> 'source_kind', ''),
    nullif(p ->> 'source_slug', ''),
    nullif(btrim(p ->> 'source_title'), '')
  )
  on conflict (agent_id, client_key) do nothing
  returning * into v_row;

  -- Sent twice: the first one stands.
  if v_row.id is null then
    select * into v_row from public.hub_quote_requests where agent_id = v_uid and client_key = p_client_key;
    return v_row;
  end if;
  v_row := public.hub_quote_apply_details(v_row.id, p);

  perform public.hub_quote_event(v_row.id, 'Request sent to TravelXM.', false);
  select coalesce(nullif(btrim(full_name), ''), email) into v_name from public.profiles where id = v_uid;
  perform public.hub_quote_notify_staff(v_row, 'New quote request', v_name || ' asked for a quote: ' || v_row.title || '.');
  perform public.hub_notify(v_uid, 'quote', 'We received your quote request',
    'Our team will answer here and by email. ' || v_row.title || '.', '/quotes/' || v_row.id, true,
    'We received your quote request', jsonb_build_object('cta', 'Open your request', 'quote', v_row.title));
  -- The advisor has just seen it: it is not "new" for them.
  update public.hub_notifications set read_at = now()
  where user_id = v_uid and href = '/quotes/' || v_row.id and read_at is null;
  return v_row;
end $$;

-- The team's "New request for an advisor". Same as before, plus the new answers.
create or replace function public.hub_quote_create_for_advisor(p_agent uuid, p jsonb, p_client_key uuid, p_proposal jsonb default null)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.hub_quote_requests;
  v_has boolean := p_proposal is not null and p_proposal <> 'null'::jsonb;
  v_url text;
  v_file text;
  v_valid date;
  v_note text;
  v_title text;
  v_body text;
begin
  if v_uid is null or not public.has_permission('quotes', 'update') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_agent and role = 'agent') then
    raise exception 'A request can only be created for an advisor account.' using errcode = 'P0001';
  end if;

  if v_has then
    v_url := nullif(btrim(coalesce(p_proposal ->> 'url', '')), '');
    v_file := nullif(btrim(coalesce(p_proposal ->> 'file_path', '')), '');
    v_valid := nullif(p_proposal ->> 'valid_until', '')::date;
    v_note := nullif(btrim(coalesce(p_proposal ->> 'note', '')), '');
    if v_url is null and v_file is null then raise exception 'Add the link to the quote or upload the PDF' using errcode = 'P0001'; end if;
    if v_valid is not null and v_valid < public.hub_today_anywhere() then
      raise exception 'The valid-until date has already passed. Choose today or a later date.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.hub_quote_requests (
    agent_id, client_key, title, destination, start_date, end_date, flexible_dates, adults, children,
    budget_per_person, departure_city, purpose, rooms, interests, notes,
    staff_created, created_by, origin, staff_unread, agent_unread
  ) values (
    p_agent, p_client_key,
    btrim(p ->> 'title'),
    coalesce(nullif(btrim(p ->> 'destination'), ''), 'Costa Rica'),
    nullif(p ->> 'start_date', '')::date,
    nullif(p ->> 'end_date', '')::date,
    coalesce((p ->> 'flexible_dates')::boolean, false),
    (p ->> 'adults')::int,
    coalesce((p ->> 'children')::int, 0),
    nullif(p ->> 'budget_per_person', '')::numeric,
    nullif(btrim(p ->> 'departure_city'), ''),
    nullif(btrim(p ->> 'purpose'), ''),
    nullif(p ->> 'rooms', '')::int,
    nullif(btrim(p ->> 'interests'), ''),
    nullif(btrim(p ->> 'notes'), ''),
    -- No quote yet: the request waits for the team, like one an advisor sent.
    true, v_uid, 'email', not v_has, true
  )
  on conflict (agent_id, client_key) do nothing
  returning * into v_row;

  -- Sent twice (a double click, a retry): the first one stands, and no second email goes out.
  if v_row.id is null then
    select * into v_row from public.hub_quote_requests where agent_id = p_agent and client_key = p_client_key;
    return v_row;
  end if;
  v_row := public.hub_quote_apply_details(v_row.id, p);

  perform public.hub_quote_event(v_row.id, 'TravelXM created this request from your email.', true);

  if v_has then
    insert into public.hub_quote_proposals (quote_id, version, provider, url, file_path, file_name, file_size, total_price, valid_until, note, created_by)
    values (
      v_row.id, 1,
      case when v_file is not null and v_url is null then 'file' else 'link' end,
      v_url, v_file,
      case when v_file is not null then nullif(btrim(coalesce(p_proposal ->> 'file_name', '')), '') end,
      case when v_file is not null then nullif(p_proposal ->> 'file_size', '')::bigint end,
      nullif(p_proposal ->> 'total_price', '')::numeric, v_valid, v_note, v_uid);
    update public.hub_quote_requests
    set status = 'quoted', status_changed_at = now(), stage_push_pending = true,
        first_answered_at = now(), last_activity_at = now()
    where id = v_row.id returning * into v_row;
    perform public.hub_quote_event(v_row.id, 'TravelXM sent the quote.', true);
    v_title := 'Your quote is ready';
    v_body := coalesce(v_note, 'Open it to see the details, accept it or ask for changes.');
  else
    v_title := 'We are working on your quote';
    v_body := 'We received your request by email and our team is preparing your quote. You can follow it here.';
  end if;

  perform public.hub_notify(
    p_agent, 'quote', v_title, v_body, '/quotes/' || v_row.id, true,
    v_title || ' · ' || public.hub_quote_ref(v_row),
    jsonb_build_object('cta', case when v_has then 'Open your quote' else 'Follow your quote' end,
                       'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'quote_access', v_row.id));
  return v_row;
end $$;

-- ================================================================ C6: people in copy
create table public.hub_quote_colleagues (
  id bigint generated by default as identity primary key,
  quote_id bigint not null references public.hub_quote_requests (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  name text check (char_length(name) <= 80),
  added_by uuid references public.profiles (id) on delete set null,
  -- True when someone on the TravelXM team added them, false when the advisor did.
  added_by_staff boolean not null default false,
  -- In the "Stop sending me emails about this quote" link. Only the server reads it.
  stop_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- A person taken out of copy stays as a row: 'self' is never added to this request again.
  removed_at timestamptz,
  removed_by text check (removed_by in ('advisor', 'staff', 'self')),
  check ((removed_at is null) = (removed_by is null))
);
create unique index hub_quote_colleagues_active_key on public.hub_quote_colleagues (quote_id, email) where removed_at is null;
create index hub_quote_colleagues_quote_idx on public.hub_quote_colleagues (quote_id);

alter table public.hub_quote_colleagues enable row level security;
-- Read by the team and by the advisor the request belongs to. Written only by the functions below.
create policy hub_quote_colleagues_read on public.hub_quote_colleagues
  for select to authenticated
  using (
    public.has_permission('quotes', 'read')
    or exists (
      select 1 from public.hub_quote_requests q
      where q.id = quote_id and q.agent_id = auth.uid() and (q.staff_created or public.is_verified_agent()))
  );
revoke all on public.hub_quote_colleagues from anon, authenticated;
-- Every column but stop_token.
grant select (id, quote_id, email, name, added_by, added_by_staff, created_at, removed_at, removed_by) on public.hub_quote_colleagues to authenticated;
grant all on public.hub_quote_colleagues to service_role;

-- A colleague's link is a row of the same table as the advisor's, marked with who it is for.
alter table public.hub_quote_access_tokens
  add column if not exists colleague_id bigint references public.hub_quote_colleagues (id) on delete cascade;
create index if not exists hub_quote_access_tokens_colleague_idx on public.hub_quote_access_tokens (colleague_id) where colleague_id is not null;
alter table public.hub_quote_access_tokens drop constraint if exists hub_quote_access_tokens_revoked_reason_check;
alter table public.hub_quote_access_tokens add constraint hub_quote_access_tokens_revoked_reason_check
  check (revoked_reason in ('replaced', 'staff', 'removed'));

-- The first email to a person put in copy. The words are written when it leaves
-- (lib/hub/quote-colleagues.ts), from who they are and who added them.
create or replace function public.hub_quote_queue_colleague_email(p_colleague bigint, p_key text default 'intro')
returns bigint language plpgsql security definer set search_path = public as $$
declare
  c public.hub_quote_colleagues;
  q public.hub_quote_requests;
  v_id bigint;
begin
  select * into c from public.hub_quote_colleagues where id = p_colleague and removed_at is null;
  if c.id is null then return null; end if;
  select * into q from public.hub_quote_requests where id = c.quote_id;
  if q.id is null or q.status = 'cancelled' then return null; end if;
  insert into public.hub_email_outbox (to_email, kind, subject, payload, dedupe_key)
  values (
    c.email, 'quote', left('You are in copy on a TravelXM quote · ' || public.hub_quote_ref(q), 200),
    jsonb_build_object('heading', 'You are in copy on a TravelXM quote', 'href', '/quotes/' || q.id, 'cta', 'See the quote',
                       'quote', q.title, 'ref', public.hub_quote_ref(q), 'colleague', c.id, 'intro', true),
    'quote:' || q.id || ':colleague:' || c.id || ':' || p_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- Puts a person in copy. The team (quotes: update) and the advisor the request belongs to.
create or replace function public.hub_quote_colleague_add(p_quote bigint, p_email text, p_name text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_staff boolean := public.has_permission('quotes', 'update');
  q public.hub_quote_requests;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_id bigint;
begin
  select * into q from public.hub_quote_requests where id = p_quote for update;
  if q.id is null or not (v_staff or (q.agent_id = v_uid and (q.staff_created or public.is_verified_agent()))) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  -- On their own request a team member acts as the advisor.
  if q.agent_id = v_uid then v_staff := false; end if;
  if q.status in ('completed', 'lost', 'cancelled') then
    raise exception 'This request is closed, so nobody can be added to it.' using errcode = 'P0001';
  end if;
  if v_email !~ '^[^@\s<>()",;]+@[^@\s<>()",;]+\.[a-z0-9-]{2,}$' or char_length(v_email) > 254 then
    raise exception 'That does not look like an email address. Check it and try again.' using errcode = 'P0001';
  end if;
  if char_length(v_name) > 80 then raise exception 'Keep the name under 80 characters.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.profiles p where p.id = q.agent_id and lower(p.email) = v_email)
     or exists (select 1 from public.hub_profile_emails e where e.user_id = q.agent_id and e.email = v_email) then
    raise exception '%', case when v_staff then 'That is the advisor''s own address. They already get every email about this quote.'
                              else 'That is your own address. You already get every email about this quote.' end using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hub_quote_colleagues c where c.quote_id = p_quote and c.email = v_email and c.removed_at is null) then
    raise exception 'That address is already in copy on this quote.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hub_quote_colleagues c where c.quote_id = p_quote and c.email = v_email and c.removed_by = 'self') then
    raise exception 'This person asked us to stop emails about this quote, so they cannot be added again.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.hub_quote_colleagues c where c.quote_id = p_quote and c.removed_at is null) >= 5 then
    raise exception 'Up to 5 people can be in copy on a quote. Remove one first.' using errcode = 'P0001';
  end if;

  insert into public.hub_quote_colleagues (quote_id, email, name, added_by, added_by_staff)
  values (p_quote, v_email, v_name, v_uid, v_staff) returning id into v_id;
  perform public.hub_quote_queue_colleague_email(v_id);
  return v_id;
end $$;

-- Takes a person out of copy: their link stops at once, and emails still waiting for them are not sent.
create or replace function public.hub_quote_colleague_drop(p_id bigint, p_by text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  update public.hub_quote_colleagues set removed_at = now(), removed_by = p_by where id = p_id and removed_at is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then return false; end if;
  update public.hub_quote_access_tokens set revoked_at = now(), revoked_reason = 'removed' where colleague_id = p_id and revoked_at is null;
  update public.hub_email_outbox
  set status = 'skipped', claimed_at = null, last_error = 'Not sent: this person is no longer in copy on the quote.'
  where status = 'pending' and user_id is null and (payload ->> 'colleague')::bigint = p_id;
  return true;
end $$;

create or replace function public.hub_quote_colleague_remove(p_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_staff boolean := public.has_permission('quotes', 'update');
  c public.hub_quote_colleagues;
  q public.hub_quote_requests;
begin
  select * into c from public.hub_quote_colleagues where id = p_id;
  select * into q from public.hub_quote_requests where id = c.quote_id;
  if c.id is null or q.id is null or not (v_staff or (q.agent_id = v_uid and (q.staff_created or public.is_verified_agent()))) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  return public.hub_quote_colleague_drop(p_id, case when q.agent_id = v_uid or not v_staff then 'advisor' else 'staff' end);
end $$;

-- "Stop sending me emails about this quote": the person's own click, by the token in their email. Server only.
create or replace function public.hub_quote_colleague_stop(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
begin
  select id into v_id from public.hub_quote_colleagues where stop_token = p_token;
  if v_id is null then return false; end if;
  perform public.hub_quote_colleague_drop(v_id, 'self');
  -- True also for a second click: they are out of copy either way.
  return true;
end $$;

-- A new link for one person in copy, made when their email leaves. Their earlier
-- link stops working. Null when they are no longer in copy or the request was
-- cancelled or is gone: the email is then not sent.
create or replace function public.hub_quote_issue_colleague_access(p_colleague bigint, p_hash text, p_outbox bigint default null, p_days int default 5)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  c public.hub_quote_colleagues;
  q public.hub_quote_requests;
  v_expires timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_days, 5), 30)));
begin
  select * into c from public.hub_quote_colleagues where id = p_colleague and removed_at is null;
  if c.id is null then return null; end if;
  select * into q from public.hub_quote_requests where id = c.quote_id;
  if q.id is null or q.status = 'cancelled' then return null; end if;
  update public.hub_quote_access_tokens set revoked_at = now(), revoked_reason = 'replaced'
  where colleague_id = p_colleague and revoked_at is null;
  -- user_id is the advisor the request belongs to: the account whose request this link reads.
  insert into public.hub_quote_access_tokens (quote_id, user_id, token_hash, outbox_id, expires_at, colleague_id)
  values (c.quote_id, q.agent_id, p_hash, p_outbox, v_expires, p_colleague);
  return v_expires;
end $$;

-- A person in copy whose link expired asks for a new one. Server only.
create or replace function public.hub_quote_colleague_fresh_access(p_colleague bigint, p_email text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  c public.hub_quote_colleagues;
begin
  select * into c from public.hub_quote_colleagues where id = p_colleague and removed_at is null and email = lower(btrim(coalesce(p_email, '')));
  if c.id is null then return null; end if;
  if exists (select 1 from public.hub_email_outbox o where o.status = 'pending' and o.user_id is null and (o.payload ->> 'colleague')::bigint = c.id) then return null; end if;
  return public.hub_quote_queue_colleague_email(c.id, 'fresh:' || extract(epoch from now())::bigint);
end $$;

-- Every email the advisor gets about a request also goes, as a copy, to the
-- people in copy on it. Done here, on the queue itself, so it holds for every
-- kind of news (a reply, the quote, a stage) without each function knowing.
create or replace function public.hub_email_outbox_copy_colleagues()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_quote bigint;
  q public.hub_quote_requests;
begin
  if new.kind <> 'quote' or new.user_id is null or new.payload ? 'colleague' or (new.payload ->> 'copies') = 'false' then return new; end if;
  if coalesce(new.payload ->> 'href', '') !~ '^/quotes/[0-9]{1,15}$' then return new; end if;
  v_quote := substring(new.payload ->> 'href' from 9)::bigint;
  select * into q from public.hub_quote_requests where id = v_quote;
  -- Only the advisor's own emails are copied, and nothing after a cancellation.
  if q.id is null or q.agent_id <> new.user_id or q.status = 'cancelled' then return new; end if;
  insert into public.hub_email_outbox (to_email, kind, subject, payload, dedupe_key)
  select c.email, 'quote',
         left(regexp_replace(regexp_replace(new.subject, '\mYour\M', 'The', 'g'), '\myour\M', 'the', 'g'), 200),
         (new.payload - 'quote_access') || jsonb_build_object('colleague', c.id),
         'quote:' || q.id || ':colleague:' || c.id || ':copy:' || new.id
  from public.hub_quote_colleagues c
  where c.quote_id = q.id and c.removed_at is null
  on conflict (dedupe_key) do nothing;
  return new;
exception when others then
  -- A copy that cannot be queued never holds back the advisor's own email.
  return new;
end $$;
create trigger hub_email_outbox_copy_colleagues after insert on public.hub_email_outbox
  for each row execute function public.hub_email_outbox_copy_colleagues();

-- ---------------------------------------------------------------- the advisor's link, kept apart from the colleagues' links
-- "Send the email again" and a new link for the advisor are for the advisor
-- alone: the people in copy are not emailed again ('copies': false).
create or replace function public.hub_quote_queue_access_email(q public.hub_quote_requests)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_title text;
  v_body text;
  v_cta text;
  v_id bigint;
begin
  select p.email into v_email from public.profiles p where p.id = q.agent_id;
  if v_email is null then return null; end if;
  if q.status = 'quoted' and exists (select 1 from public.hub_quote_proposals where quote_id = q.id) then
    v_title := 'Your quote is ready'; v_body := 'Open it to see the details, accept it or ask for changes.'; v_cta := 'Open your quote';
  elsif q.status in ('request', 'quoted', 'renegotiating') then
    v_title := 'We are working on your quote'; v_body := 'Our team is preparing it. You can follow it here.'; v_cta := 'Follow your quote';
  else
    v_title := 'Your quote request'; v_body := 'Open it to see where it stands and to write to our team.'; v_cta := 'Open your quote';
  end if;
  insert into public.hub_email_outbox (user_id, to_email, kind, subject, payload)
  values (
    q.agent_id, v_email, 'quote', left(v_title || ' · ' || public.hub_quote_ref(q), 200),
    jsonb_build_object('heading', v_title, 'body', v_body, 'href', '/quotes/' || q.id, 'cta', v_cta,
                       'quote', q.title, 'ref', public.hub_quote_ref(q), 'quote_access', q.id, 'copies', false))
  returning id into v_id;
  return v_id;
end $$;

-- A new link for the advisor replaces the advisor's earlier links, not the colleagues'.
create or replace function public.hub_quote_issue_access(p_quote bigint, p_hash text, p_outbox bigint default null, p_days int default 5)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_expires timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_days, 5), 30)));
begin
  select * into v_row from public.hub_quote_requests where id = p_quote;
  if v_row.id is null or not v_row.staff_created then return null; end if;
  update public.hub_quote_access_tokens set revoked_at = now(), revoked_reason = 'replaced'
  where quote_id = p_quote and colleague_id is null and revoked_at is null;
  insert into public.hub_quote_access_tokens (quote_id, user_id, token_hash, outbox_id, expires_at)
  values (p_quote, v_row.agent_id, p_hash, p_outbox, v_expires);
  return v_expires;
end $$;

create or replace function public.hub_quote_resend_access(p_quote bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if not v_row.staff_created then
    raise exception 'This request was sent by the advisor from the Hub, so there is no email link to send.' using errcode = 'P0001';
  end if;
  update public.hub_quote_access_tokens set revoked_at = now(), revoked_reason = 'replaced'
  where quote_id = p_quote and colleague_id is null and revoked_at is null;
  return public.hub_quote_queue_access_email(v_row);
end $$;

-- "Switch the link off" is about the advisor's email. A person in copy is removed by name instead.
create or replace function public.hub_quote_revoke_access(p_quote bigint)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  update public.hub_quote_access_tokens set revoked_at = now(), revoked_reason = 'staff'
  where quote_id = p_quote and colleague_id is null and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- The 6-digit code is the advisor's alone: a colleague's link can never ask for one, and never passes a check.
create or replace function public.hub_quote_access_code_new(p_token bigint, p_hash text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.hub_quote_access_tokens where id = p_token and colleague_id is not null) then
    raise exception 'Only the advisor can answer this quote.' using errcode = '42501';
  end if;
  delete from public.hub_quote_access_codes where token_id = p_token;
  insert into public.hub_quote_access_codes (token_id, code_hash, expires_at) values (p_token, p_hash, now() + interval '10 minutes');
end $$;

create or replace function public.hub_quote_access_code_check(p_token bigint, p_hash text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v public.hub_quote_access_codes;
begin
  if exists (select 1 from public.hub_quote_access_tokens where id = p_token and colleague_id is not null) then return 'expired'; end if;
  select * into v from public.hub_quote_access_codes where token_id = p_token and used_at is null order by id desc limit 1 for update;
  if v.id is null or v.expires_at <= now() then return 'expired'; end if;
  if v.attempts >= 5 then return 'locked'; end if;
  if v.code_hash = p_hash then
    update public.hub_quote_access_codes set used_at = now() where id = v.id;
    return 'ok';
  end if;
  update public.hub_quote_access_codes set attempts = attempts + 1 where id = v.id;
  return case when v.attempts + 1 >= 5 then 'locked' else 'wrong' end;
end $$;
-- A code can never be stored for a colleague's link, whoever writes the row.
create or replace function public.hub_quote_access_codes_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.hub_quote_access_tokens where id = new.token_id and colleague_id is not null) then
    raise exception 'Only the advisor can answer this quote.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger hub_quote_access_codes_guard before insert or update of token_id on public.hub_quote_access_codes
  for each row execute function public.hub_quote_access_codes_guard();

revoke execute on function public.hub_quote_queue_colleague_email(bigint, text) from public, anon, authenticated;
revoke execute on function public.hub_quote_colleague_drop(bigint, text) from public, anon, authenticated;
revoke execute on function public.hub_quote_colleague_stop(uuid) from public, anon, authenticated;
revoke execute on function public.hub_quote_issue_colleague_access(bigint, text, bigint, int) from public, anon, authenticated;
revoke execute on function public.hub_quote_colleague_fresh_access(bigint, text) from public, anon, authenticated;
revoke execute on function public.hub_email_outbox_copy_colleagues() from public, anon, authenticated;
revoke execute on function public.hub_quote_access_codes_guard() from public, anon, authenticated;
grant execute on function public.hub_quote_colleague_stop(uuid) to service_role;
grant execute on function public.hub_quote_issue_colleague_access(bigint, text, bigint, int) to service_role;
grant execute on function public.hub_quote_colleague_fresh_access(bigint, text) to service_role;

revoke execute on function public.hub_quote_colleague_add(bigint, text, text) from public, anon;
revoke execute on function public.hub_quote_colleague_remove(bigint) from public, anon;
grant execute on function public.hub_quote_colleague_add(bigint, text, text) to authenticated;
grant execute on function public.hub_quote_colleague_remove(bigint) to authenticated;
