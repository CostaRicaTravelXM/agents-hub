-- TravelXM Agents Hub · undo, send later, and one email instead of five.
--
--  * hub_quote_held: what the team does on a request waits here for a few
--    minutes, as an instruction that has not been carried out. Until it leaves,
--    nothing has happened: the advisor's pages, Zoho and the emails see the
--    request as it was, so an undo leaves no trace.
--  * hub_quote_hold(): puts one action on hold, after trying it for real and
--    rolling it back, so a mistake is reported at once and not five minutes later.
--  * hub_quote_undo(), hub_quote_send_now(), hub_quote_preview() for the team;
--    hub_quote_release_due() for the cron.
--  * Everything that leaves together for one request is one email per person.
--  * The advisor's bell shows one line per request while it is unread.
--
-- Additive: one table, three columns, and functions. The functions that carry
-- out each action are the ones there were.

-- ================================================================ settings
alter table public.hub_quote_desk_settings
  add column hold_minutes int not null default 5 check (hold_minutes between 0 and 15);

create or replace function public.hub_quote_hold_minutes()
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select hold_minutes from public.hub_quote_desk_settings where id), 5);
$$;

create or replace function public.hub_quote_desk_save_hold(p_minutes int)
returns int language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission('quotes', 'update') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes < 0 or p_minutes > 15 then
    raise exception 'Choose between 0 and 15 minutes.' using errcode = 'P0001';
  end if;
  insert into public.hub_quote_desk_settings (id, hold_minutes, updated_by, updated_at)
  values (true, p_minutes, auth.uid(), now())
  on conflict (id) do update set hold_minutes = excluded.hold_minutes, updated_by = excluded.updated_by, updated_at = now();
  return p_minutes;
end $$;

-- ================================================================ what is waiting
create table public.hub_quote_held (
  id bigint generated always as identity primary key,
  quote_id bigint not null references public.hub_quote_requests (id) on delete cascade,
  -- created: the first notice of a request the team entered. The others are the actions themselves.
  kind text not null check (kind in ('created', 'message', 'proposal', 'options', 'status', 'valid_until', 'after', 'close', 'reopen')),
  args jsonb not null default '{}',
  -- The stage when it was put on hold, and the stage once it has left.
  base_status public.hub_quote_status not null,
  next_status public.hub_quote_status not null,
  -- Will the advisor be told? (closing a request without telling them is also held)
  tells boolean not null default true,
  scheduled boolean not null default false,
  release_at timestamptz not null,
  state text not null default 'held' check (state in ('held', 'released', 'undone', 'failed')),
  problem text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  done_by uuid references public.profiles (id) on delete set null,
  done_at timestamptz
);
create index hub_quote_held_quote_idx on public.hub_quote_held (quote_id, id) where state = 'held';
create index hub_quote_held_due_idx on public.hub_quote_held (release_at) where state = 'held';
create index hub_quote_held_created_by_idx on public.hub_quote_held (created_by);
create index hub_quote_held_done_by_idx on public.hub_quote_held (done_by);

alter table public.hub_quote_held enable row level security;
create policy hub_quote_held_read on public.hub_quote_held for select to authenticated using (public.has_permission('quotes', 'read'));
revoke all on public.hub_quote_held from anon, authenticated;
grant select on public.hub_quote_held to authenticated;
grant all on public.hub_quote_held to service_role;

-- An email that must not leave before a given moment (the introduction of a person in copy).
alter table public.hub_email_outbox add column not_before timestamptz;
-- How many changes one line of the bell stands for.
alter table public.hub_notifications add column updates int not null default 1 check (updates >= 1);

-- ================================================================ carrying out one held action
-- Runs as the team member who did it, through the same function as always.
create or replace function public.hub_quote_held_run(h public.hub_quote_held)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
begin
  if h.created_by is null then raise exception 'The team account that sent this no longer exists.' using errcode = 'P0001'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', h.created_by, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', h.created_by::text, true);
  case h.kind
    when 'message' then
      perform public.hub_quote_post_message(h.quote_id, h.args ->> 'body');
    when 'proposal' then
      perform public.hub_quote_send_proposal(
        p_quote => h.quote_id, p_url => h.args ->> 'url', p_total_price => nullif(h.args ->> 'total_price', '')::numeric,
        p_valid_until => nullif(h.args ->> 'valid_until', '')::date, p_note => h.args ->> 'note',
        p_file_path => h.args ->> 'file_path', p_file_name => h.args ->> 'file_name', p_file_size => nullif(h.args ->> 'file_size', '')::bigint);
    when 'options' then
      perform public.hub_quote_send_options(
        p_quote => h.quote_id, p_options => h.args -> 'options', p_valid_until => nullif(h.args ->> 'valid_until', '')::date,
        p_note => h.args ->> 'note', p_shared => nullif(h.args -> 'shared', 'null'::jsonb));
    when 'status' then
      perform public.hub_quote_staff_set_status(h.quote_id, (h.args ->> 'status')::public.hub_quote_status);
    when 'valid_until' then
      perform public.hub_quote_set_valid_until(h.quote_id, (h.args ->> 'valid_until')::date);
    when 'after' then
      perform public.hub_quote_set_after(h.quote_id, h.args -> 'details');
    when 'close' then
      perform public.hub_quote_staff_close(
        p_quote => h.quote_id, p_kind => h.args ->> 'kind', p_reason => h.args ->> 'reason', p_note => h.args ->> 'note',
        p_follow_up => nullif(h.args ->> 'follow_up', '')::date, p_tell => coalesce((h.args ->> 'tell')::boolean, false));
    when 'reopen' then
      perform public.hub_quote_reopen(h.quote_id, h.args ->> 'message');
    when 'created' then
      -- With the quote in the same email, "we are working on it" is old news.
      if not exists (select 1 from public.hub_quote_proposals where quote_id = h.quote_id) then
        select * into v_row from public.hub_quote_requests where id = h.quote_id;
        perform public.hub_notify(
          v_row.agent_id, 'quote', 'We are working on your quote',
          'We received your request by email and our team is preparing your quote. You can follow it here.',
          '/quotes/' || v_row.id, true, 'We are working on your quote · ' || public.hub_quote_ref(v_row),
          jsonb_build_object('cta', 'Follow your quote', 'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'quote_access', v_row.id));
      end if;
  end case;
end $$;

-- ================================================================ one email per person
-- Joins the emails this transaction queued for one request: one for the advisor,
-- one for each person in copy, with everything in the order it was done. The
-- introduction of someone just added is joined to their copy.
create or replace function public.hub_quote_merge_emails(p_quote bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  g record;
  v_main public.hub_email_outbox;
  v_intro bigint;
  v_items jsonb;
  v_details jsonb;
  v_messages int;
  v_heading text;
begin
  for g in
    select coalesce(o.payload ->> 'colleague', '') as who, array_agg(o.id order by (o.payload ->> 'heading' = 'We are working on your quote') desc, o.id) as ids
    from public.hub_email_outbox o
    where o.created_at = now() and o.kind = 'quote' and o.status = 'pending' and o.claimed_at is null
      and o.payload ->> 'href' = '/quotes/' || p_quote and coalesce(o.payload ->> 'intro', '') <> 'true'
    group by 1
  loop
    v_intro := null;
    if g.who <> '' then
      select o.id into v_intro from public.hub_email_outbox o
      where o.status = 'pending' and o.claimed_at is null and o.payload ->> 'colleague' = g.who and o.payload ->> 'intro' = 'true'
      order by o.id limit 1 for update skip locked;
    end if;
    if cardinality(g.ids) = 1 and v_intro is null then continue; end if;

    -- The most important thing gives the email its title.
    select o.* into v_main from public.hub_email_outbox o where o.id = any (g.ids)
    order by case
      when o.payload ->> 'heading' in ('Your quote is ready', 'Your quote was updated') then 1
      when o.payload ->> 'heading' in ('Your booking was cancelled', 'We have closed your quote request', 'Your quote request was reopened') then 2
      when o.payload ->> 'heading' like 'Your quote request is now:%' then 3
      when o.payload ->> 'heading' like 'Payment and booking%' then 4
      when o.payload ->> 'heading' like 'Your quote is %valid%' then 5
      when o.payload ->> 'heading' = 'TravelXM replied to your quote request' then 6
      else 7 end, o.id desc
    limit 1;

    if cardinality(g.ids) > 1 then
      select jsonb_agg(jsonb_build_object(
               'title', case when o.payload ->> 'heading' = 'TravelXM replied to your quote request' then 'Message from TravelXM' else o.payload ->> 'heading' end,
               'body', case when o.payload ->> 'heading' like 'Your quote request is now:%' then null else o.payload ->> 'body' end) order by array_position(g.ids, o.id)),
             count(*) filter (where o.payload ->> 'heading' = 'TravelXM replied to your quote request')
        into v_items, v_messages
      from public.hub_email_outbox o where o.id = any (g.ids);
      select o.payload -> 'details' into v_details from public.hub_email_outbox o where o.id = any (g.ids) and o.payload ? 'details' order by o.id desc limit 1;
      v_heading := case when v_messages = cardinality(g.ids) then 'TravelXM sent you ' || v_messages || ' messages' else v_main.payload ->> 'heading' end;
      update public.hub_email_outbox o
      set payload = (o.payload - 'body') || jsonb_build_object('heading', v_heading, 'items', v_items)
                    || case when v_details is not null then jsonb_build_object('details', v_details) else '{}'::jsonb end,
          subject = case when v_heading = v_main.payload ->> 'heading' then o.subject else left(v_heading || coalesce(' · ' || (o.payload ->> 'ref'), ''), 200) end
      where o.id = v_main.id;
    end if;
    if v_intro is not null then
      update public.hub_email_outbox o
      set payload = o.payload || '{"intro": true}'::jsonb,
          subject = left('You are in copy on a TravelXM quote' || coalesce(' · ' || (o.payload ->> 'ref'), ''), 200)
      where o.id = v_main.id;
      delete from public.hub_email_outbox where id = v_intro;
    end if;
    delete from public.hub_email_outbox where id = any (g.ids) and id <> v_main.id;
  end loop;
end $$;

-- ================================================================ trying it without doing it
-- Carries the held actions out in order, notes where the request would stand,
-- and rolls everything back. A rule that says no is raised as it is.
create or replace function public.hub_quote_held_try(p_quote bigint, p_ids bigint[], out o_status public.hub_quote_status, out o_tells boolean)
language plpgsql security definer set search_path = public as $$
declare
  h public.hub_quote_held;
begin
  begin
    for h in select * from public.hub_quote_held where id = any (p_ids) order by (kind = 'created'), id loop
      perform public.hub_quote_held_run(h);
    end loop;
    select status into o_status from public.hub_quote_requests where id = p_quote;
    o_tells := exists (select 1 from public.hub_email_outbox o where o.created_at = now() and o.payload ->> 'href' = '/quotes/' || p_quote and o.user_id is not null);
    raise exception 'only a try' using errcode = 'HB001';
  exception when sqlstate 'HB001' then null;
  end;
end $$;

-- ================================================================ letting it leave
-- Carries out what is due on one request (or the given ones), then joins the
-- emails. An action the request no longer allows is not carried out: it is
-- marked, and the person who did it is told. Returns how many left.
create or replace function public.hub_quote_release_held(p_quote bigint, p_ids bigint[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_by uuid := auth.uid();
  v_start public.hub_quote_status;
  v_now public.hub_quote_status;
  h public.hub_quote_held;
  v_problem text;
  v_code text;
  v_done int := 0;
begin
  select status into v_start from public.hub_quote_requests where id = p_quote for update;
  if not found then return 0; end if;
  for h in
    select * from public.hub_quote_held
    where quote_id = p_quote and state = 'held' and case when p_ids is null then release_at <= now() else id = any (p_ids) end
    order by (kind = 'created'), id
  loop
    v_problem := null;
    if h.kind not in ('created', 'message') and h.base_status <> v_start then
      v_problem := 'The request changed to "' || public.hub_quote_label(v_start) || '" while this was waiting, so it was not sent. Look at it and send it again if it still fits.';
    else
      begin
        perform public.hub_quote_held_run(h);
      exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_problem = message_text;
        if v_code not in ('P0001', 'P0002', '42501') then
          raise warning 'hub_quote_release_held %: % %', h.id, v_code, v_problem;
          v_problem := 'Something went wrong and this was not sent. Please send it again.';
        end if;
      end;
    end if;
    update public.hub_quote_held
    set state = case when v_problem is null then 'released' else 'failed' end, problem = left(v_problem, 500), done_at = now(), done_by = v_by
    where id = h.id;
    if v_problem is null then
      v_done := v_done + 1;
    elsif h.created_by is not null then
      perform public.hub_notify(h.created_by, 'quote', 'Something you sent did not leave', v_problem, '/admin/quotes/' || p_quote, false);
    end if;
  end loop;
  perform public.hub_quote_merge_emails(p_quote);
  -- What still waits (a quote for tomorrow morning) is measured against the request as the team left it.
  select status into v_now from public.hub_quote_requests where id = p_quote;
  if v_now <> v_start then
    update public.hub_quote_held set base_status = v_now where quote_id = p_quote and state = 'held' and base_status = v_start;
  end if;
  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);
  return v_done;
end $$;

-- For the cron: every request with something due. Returns the requests, so Zoho and the emails follow.
create or replace function public.hub_quote_release_due(p_limit int default 50)
returns setof bigint language plpgsql security definer set search_path = public as $$
declare
  v_quote bigint;
begin
  for v_quote in
    select h.quote_id from public.hub_quote_held h where h.state = 'held' and h.release_at <= now()
    group by h.quote_id order by min(h.release_at) limit greatest(1, least(coalesce(p_limit, 50), 500))
  loop
    begin
      perform public.hub_quote_release_held(v_quote);
      return next v_quote;
    exception when others then
      raise warning 'hub_quote_release_due %: %', v_quote, sqlerrm;
    end;
  end loop;
end $$;

-- ================================================================ what the team can do
-- Puts one action on hold. Each new one restarts the wait of what is already
-- waiting on the request, up to 15 minutes from the first. `p_send_at`: leave
-- at that moment instead, on its own.
create or replace function public.hub_quote_hold(p_quote bigint, p_kind text, p_args jsonb default '{}', p_send_at timestamptz default null)
returns public.hub_quote_held language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.hub_quote_requests;
  v_held public.hub_quote_held;
  v_minutes int := public.hub_quote_hold_minutes();
  v_release timestamptz;
  v_try record;
begin
  if v_uid is null or not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if p_kind is null or p_kind = 'created' then raise exception 'Unknown action' using errcode = 'P0001'; end if;
  if p_send_at is not null then
    if p_send_at <= now() then raise exception 'That time has already passed. Choose a later one.' using errcode = 'P0001'; end if;
    if p_send_at > now() + interval '60 days' then raise exception 'Choose a time within the next 60 days.' using errcode = 'P0001'; end if;
    if nullif(p_args ->> 'valid_until', '')::date < (p_send_at at time zone 'America/Costa_Rica')::date then
      raise exception 'The quote would no longer be valid when it is sent. Choose a later valid-until date.' using errcode = 'P0001';
    end if;
  end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;

  insert into public.hub_quote_held (quote_id, kind, args, base_status, next_status, scheduled, release_at, created_by)
  values (p_quote, p_kind, coalesce(p_args, '{}'), v_row.status, v_row.status, p_send_at is not null, coalesce(p_send_at, now()), v_uid)
  returning * into v_held;

  -- Tried now, after what is already waiting, so a mistake is said now.
  select * into v_try from public.hub_quote_held_try(p_quote, array(
    select id from public.hub_quote_held where quote_id = p_quote and state = 'held' and (id = v_held.id or not scheduled)));
  update public.hub_quote_held set next_status = v_try.o_status, tells = v_try.o_tells where id = v_held.id returning * into v_held;

  if p_send_at is null then
    -- On their own request a team member writes as the advisor, and what advisors do never waits.
    if v_minutes = 0 or v_row.agent_id = v_uid then
      perform public.hub_quote_release_held(p_quote, array(select id from public.hub_quote_held where quote_id = p_quote and state = 'held' and not scheduled));
    else
      select least(now() + make_interval(mins => v_minutes), min(created_at) + interval '15 minutes') into v_release
      from public.hub_quote_held where quote_id = p_quote and state = 'held' and not scheduled;
      update public.hub_quote_held set release_at = v_release where quote_id = p_quote and state = 'held' and not scheduled;
      update public.hub_email_outbox set not_before = v_release + interval '2 minutes'
      where status = 'pending' and claimed_at is null and not_before is not null and payload ->> 'href' = '/quotes/' || p_quote;
    end if;
    select * into v_held from public.hub_quote_held where id = v_held.id;
  end if;
  return v_held;
end $$;

-- Takes one held action back. Returns it, so the form can be filled in again.
create or replace function public.hub_quote_undo(p_held bigint)
returns public.hub_quote_held language plpgsql security definer set search_path = public as $$
declare
  v_quote bigint;
  v_held public.hub_quote_held;
  v_other record;
  v_try record;
begin
  if auth.uid() is null or not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  select quote_id into v_quote from public.hub_quote_held where id = p_held;
  if v_quote is null then raise exception 'Nothing to undo.' using errcode = 'P0002'; end if;
  perform 1 from public.hub_quote_requests where id = v_quote for update;
  select * into v_held from public.hub_quote_held where id = p_held;
  if v_held.state = 'undone' then return v_held; end if;
  if v_held.state <> 'held' or v_held.kind = 'created' then
    raise exception 'This has already been sent, so it can no longer be undone.' using errcode = 'P0001';
  end if;
  update public.hub_quote_held set state = 'undone', done_at = now(), done_by = auth.uid() where id = p_held returning * into v_held;
  -- What was done after it must still make sense without it.
  for v_other in select id, scheduled from public.hub_quote_held where quote_id = v_quote and state = 'held' and kind <> 'created' order by id loop
    begin
      select * into v_try from public.hub_quote_held_try(v_quote, array(
        select id from public.hub_quote_held where quote_id = v_quote and state = 'held' and id <= v_other.id and (id = v_other.id or not scheduled)));
    exception when sqlstate 'P0001' then
      raise exception 'Something newer depends on this. Undo the newer one first.' using errcode = 'P0001';
    end;
    update public.hub_quote_held set next_status = v_try.o_status, tells = v_try.o_tells where id = v_other.id;
  end loop;
  return v_held;
end $$;

-- "Send now": everything waiting its few minutes, or one action planned for later.
create or replace function public.hub_quote_send_now(p_quote bigint, p_held bigint default null)
returns int language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  return public.hub_quote_release_held(p_quote, array(
    select id from public.hub_quote_held
    where quote_id = p_quote and state = 'held' and case when p_held is null then not scheduled else id = p_held end));
end $$;

-- The request as the advisor will find it, and the email they will get, with
-- everything held carried out. Nothing is kept. `p_scheduled`: also what is planned for later.
create or replace function public.hub_quote_preview(p_quote bigint, p_scheduled boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h public.hub_quote_held;
  v_out jsonb;
begin
  if auth.uid() is null or not public.has_permission('quotes', 'read') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  perform 1 from public.hub_quote_requests where id = p_quote for update;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  begin
    for h in select * from public.hub_quote_held where quote_id = p_quote and state = 'held' and (p_scheduled or not scheduled) order by (kind = 'created'), id loop
      perform public.hub_quote_held_run(h);
    end loop;
    perform public.hub_quote_merge_emails(p_quote);
    select jsonb_build_object(
      'quote', (select to_jsonb(q) from public.hub_quote_requests q where q.id = p_quote),
      'messages', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('sender', jsonb_build_object('full_name', p.full_name)) order by m.created_at, m.id)
                            from public.hub_quote_messages m left join public.profiles p on p.id = m.sender_id where m.quote_id = p_quote), '[]'),
      'proposals', coalesce((select jsonb_agg(to_jsonb(x) order by x.version desc) from public.hub_quote_proposals x where x.quote_id = p_quote), '[]'),
      'options', coalesce((select jsonb_agg(to_jsonb(o) order by o.proposal_id, o.position) from public.hub_quote_proposal_options o
                           join public.hub_quote_proposals x on x.id = o.proposal_id where x.quote_id = p_quote), '[]'),
      'after', (select to_jsonb(a) from public.hub_quote_after a where a.quote_id = p_quote),
      'email', (select jsonb_build_object('subject', o.subject, 'payload', o.payload) from public.hub_email_outbox o
                where o.created_at = now() and o.user_id is not null and o.payload ->> 'href' = '/quotes/' || p_quote order by o.id desc limit 1),
      'problem', null) into v_out;
    raise exception 'only a look' using errcode = 'HB001';
  exception
    when sqlstate 'HB001' then null;
    when sqlstate 'P0001' then v_out := jsonb_build_object('problem', sqlerrm);
  end;
  return v_out;
end $$;

-- A request entered for an advisor, whose first notice waits with the quote that may follow.
create or replace function public.hub_quote_create_held(p_agent uuid, p jsonb, p_client_key uuid, p_kind text default null, p_args jsonb default null, p_send_at timestamptz default null)
returns public.hub_quote_requests language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_before boolean := exists (select 1 from public.hub_quote_requests where agent_id = p_agent and client_key = p_client_key);
begin
  perform set_config('hub.hold_notice', 'on', true);
  v_row := public.hub_quote_create_for_advisor(p_agent, p, p_client_key, null);
  perform set_config('hub.hold_notice', '', true);
  -- Pressed twice: the first one stands.
  if v_before then return v_row; end if;
  if p_kind is not null then
    if p_kind not in ('proposal', 'options') then raise exception 'Unknown action' using errcode = 'P0001'; end if;
    perform public.hub_quote_hold(v_row.id, p_kind, p_args, p_send_at);
  elsif public.hub_quote_hold_minutes() = 0 then
    perform public.hub_quote_release_held(v_row.id);
  end if;
  -- A quote planned for tomorrow does not hold back "we are working on it".
  select * into v_row from public.hub_quote_requests where id = v_row.id;
  return v_row;
end $$;

-- ================================================================ the functions that change with it
-- One line per request in the advisor's bell.
CREATE OR REPLACE FUNCTION public.hub_notify(p_user uuid, p_kind text, p_title text, p_body text, p_href text, p_email boolean DEFAULT false, p_subject text DEFAULT NULL::text, p_payload jsonb DEFAULT '{}'::jsonb, p_broadcast uuid DEFAULT NULL::uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id bigint;
  v_email text;
  v_updates int := 1;
begin
  -- Several changes on one request are one line in the advisor's bell while it is unread.
  if p_kind = 'quote' and p_href ~ '^/quotes/[0-9]{1,15}$' then
    with gone as (
      delete from public.hub_notifications
      where user_id = p_user and kind = 'quote' and href = p_href and read_at is null
      returning updates
    )
    select coalesce(sum(updates), 0)::int + 1 into v_updates from gone;
  end if;
  insert into public.hub_notifications (user_id, kind, title, body, href, broadcast_id, updates)
  values (p_user, p_kind, left(p_title, 160), left(p_body, 600), p_href, p_broadcast, v_updates)
  returning id into v_id;

  if p_email then
    select p.email into v_email from public.profiles p where p.id = p_user;
    if v_email is not null and (
      p_kind <> 'announcement'
      or coalesce((select announcement_emails from public.hub_notification_prefs where user_id = p_user), true)
    ) then
      insert into public.hub_email_outbox (user_id, to_email, kind, subject, payload, broadcast_id)
      values (
        p_user, v_email, p_kind, left(coalesce(p_subject, p_title), 200),
        jsonb_build_object('heading', p_title, 'body', p_body, 'href', p_href) || coalesce(p_payload, '{}'::jsonb),
        p_broadcast
      );
    end if;
  end if;
  return v_id;
end $function$;

-- Payment details saved again after their email has left are told again.
CREATE OR REPLACE FUNCTION public.hub_quote_set_after(p_quote bigint, p jsonb)
 RETURNS hub_quote_after
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_old public.hub_quote_after;
  v_new public.hub_quote_after;
  v_details jsonb;
  v_title constant text := 'Payment and booking details for this trip';
  v_body constant text := 'We updated the details below. Nothing is paid in the Hub: our team sends the payment details by email.';
  v_key text;
  v_tomorrow date := public.hub_today() + 1;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status not in ('accepted', 'deposit_paid', 'booked', 'completed') then
    raise exception 'These details can be added once the quote is accepted.' using errcode = 'P0001';
  end if;

  select * into v_old from public.hub_quote_after where quote_id = p_quote;
  v_new.quote_id := p_quote;
  v_new.deposit_amount := nullif(p ->> 'deposit_amount', '')::numeric;
  v_new.deposit_due := nullif(p ->> 'deposit_due', '')::date;
  v_new.deposit_received_on := nullif(p ->> 'deposit_received_on', '')::date;
  v_new.balance_amount := nullif(p ->> 'balance_amount', '')::numeric;
  v_new.balance_due := nullif(p ->> 'balance_due', '')::date;
  v_new.balance_received_on := nullif(p ->> 'balance_received_on', '')::date;
  v_new.booking_number := nullif(left(btrim(coalesce(p ->> 'booking_number', '')), 60), '');
  v_new.note := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), '');
  if coalesce(v_new.deposit_amount, 0) < 0 or coalesce(v_new.balance_amount, 0) < 0
     or coalesce(v_new.deposit_amount, 0) > 100000000 or coalesce(v_new.balance_amount, 0) > 100000000 then
    raise exception 'Enter the amount in US dollars, digits only.' using errcode = 'P0001';
  end if;
  if v_new.deposit_received_on > v_tomorrow or v_new.balance_received_on > v_tomorrow then
    raise exception 'A payment cannot be received on a date still to come. Check the date.' using errcode = 'P0001';
  end if;

  -- Nothing changed (a double click, or Save pressed again): nobody is told twice.
  if v_old.quote_id is not null
     and (v_old.deposit_amount, v_old.deposit_due, v_old.deposit_received_on, v_old.balance_amount, v_old.balance_due, v_old.balance_received_on, v_old.booking_number, v_old.note)
         is not distinct from
         (v_new.deposit_amount, v_new.deposit_due, v_new.deposit_received_on, v_new.balance_amount, v_new.balance_due, v_new.balance_received_on, v_new.booking_number, v_new.note) then
    return v_old;
  end if;
  if v_old.quote_id is null and public.hub_quote_after_details(v_new) = '[]'::jsonb then
    raise exception 'Fill in at least one of the details.' using errcode = 'P0001';
  end if;

  insert into public.hub_quote_after as a (quote_id, deposit_amount, deposit_due, deposit_received_on, balance_amount, balance_due, balance_received_on, booking_number, note, updated_by)
  values (p_quote, v_new.deposit_amount, v_new.deposit_due, v_new.deposit_received_on, v_new.balance_amount, v_new.balance_due, v_new.balance_received_on, v_new.booking_number, v_new.note, auth.uid())
  on conflict (quote_id) do update
  set deposit_amount = excluded.deposit_amount, deposit_due = excluded.deposit_due, deposit_received_on = excluded.deposit_received_on,
      balance_amount = excluded.balance_amount, balance_due = excluded.balance_due, balance_received_on = excluded.balance_received_on,
      booking_number = excluded.booking_number, note = excluded.note, updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;

  -- Recording the deposit as received is the stage "Deposit received": one entry, not two.
  update public.hub_quote_requests
  set status = case when status = 'accepted' and v_new.deposit_received_on is not null then 'deposit_paid'::public.hub_quote_status else status end,
      status_changed_at = case when status = 'accepted' and v_new.deposit_received_on is not null then now() else status_changed_at end,
      stage_push_pending = stage_push_pending or (status = 'accepted' and v_new.deposit_received_on is not null),
      agent_unread = true, staff_unread = false, last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now())
  where id = p_quote;
  if v_row.status = 'accepted' and v_new.deposit_received_on is not null then
    perform public.hub_quote_event(p_quote, 'TravelXM moved this to ' || public.hub_quote_label('deposit_paid') || '.', true);
  end if;
  select * into v_row from public.hub_quote_requests where id = p_quote;

  v_details := public.hub_quote_after_details(v_new);
  perform public.hub_quote_crm_note(
    p_quote, 'Payment and booking details (Agents Hub)',
    coalesce((select string_agg((d ->> 0) || ': ' || (d ->> 1), E'\n') from jsonb_array_elements(v_details) d), 'All details were removed.'),
    'after');

  if v_new.notified_at is not null and v_new.notified_at > now() - interval '10 minutes' then
    -- Part of a notice still in the queue: that email is brought up to date. Once it has left, this is news again.
    update public.hub_email_outbox set payload = payload || jsonb_build_object('details', v_details)
    where dedupe_key = 'quote:' || p_quote || ':after:' || extract(epoch from v_new.notified_at)::bigint and status = 'pending' and claimed_at is null;
    if found then return v_new; end if;
  end if;

  update public.hub_quote_after set notified_at = now() where quote_id = p_quote returning * into v_new;
  v_key := 'quote:' || p_quote || ':after:' || extract(epoch from v_new.notified_at)::bigint;
  perform public.hub_quote_event(p_quote, 'TravelXM updated the payment and booking details.', true);
  perform public.hub_notify(v_row.agent_id, 'quote', v_title, v_body, '/quotes/' || p_quote, false);
  insert into public.hub_email_outbox (user_id, to_email, kind, subject, payload, dedupe_key)
  select v_row.agent_id, pr.email, 'quote', left(v_title || ' · ' || public.hub_quote_ref(v_row), 200),
         jsonb_build_object('heading', v_title, 'body', v_body, 'href', '/quotes/' || p_quote, 'cta', 'Open your quote',
                            'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'details', v_details)
           || case when v_row.staff_created then jsonb_build_object('quote_access', p_quote) else '{}'::jsonb end,
         v_key
  from public.profiles pr where pr.id = v_row.agent_id and pr.email is not null
  on conflict (dedupe_key) do nothing;
  return v_new;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_create_for_advisor(p_agent uuid, p jsonb, p_client_key uuid, p_proposal jsonb DEFAULT NULL::jsonb)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Entered with the hold on: the first notice waits with the quote, and both leave as one email.
  if coalesce(current_setting('hub.hold_notice', true), '') = 'on' then
    insert into public.hub_quote_held (quote_id, kind, base_status, next_status, release_at, created_by)
    values (v_row.id, 'created', v_row.status, v_row.status, now() + make_interval(mins => public.hub_quote_hold_minutes()), v_uid);
    return v_row;
  end if;

  perform public.hub_notify(
    p_agent, 'quote', v_title, v_body, '/quotes/' || v_row.id, true,
    v_title || ' · ' || public.hub_quote_ref(v_row),
    jsonb_build_object('cta', case when v_has then 'Open your quote' else 'Follow your quote' end,
                       'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'quote_access', v_row.id));
  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_queue_colleague_email(p_colleague bigint, p_key text DEFAULT 'intro'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c public.hub_quote_colleagues;
  q public.hub_quote_requests;
  v_id bigint;
begin
  select * into c from public.hub_quote_colleagues where id = p_colleague and removed_at is null;
  if c.id is null then return null; end if;
  select * into q from public.hub_quote_requests where id = c.quote_id;
  if q.id is null or q.status = 'cancelled' then return null; end if;
  insert into public.hub_email_outbox (to_email, kind, subject, payload, not_before, dedupe_key)
  values (
    c.email, 'quote', left('You are in copy on a TravelXM quote · ' || public.hub_quote_ref(q), 200),
    jsonb_build_object('heading', 'You are in copy on a TravelXM quote', 'href', '/quotes/' || q.id, 'cta', 'See the quote',
                       'quote', q.title, 'ref', public.hub_quote_ref(q), 'colleague', c.id, 'intro', true),
    -- Something is about to leave for this request: it and this introduction become one email.
    (select max(h.release_at) + interval '2 minutes' from public.hub_quote_held h where h.quote_id = q.id and h.state = 'held' and not h.scheduled),
    'quote:' || q.id || ':colleague:' || c.id || ':' || p_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end $function$;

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
          and (c.claimed_at is null or c.claimed_at < now() - interval '10 minutes')
        order by c.created_at, c.id
        limit v_room
        for update skip locked
      )
      returning o.*;
    end if;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_desk_lines(p_days integer DEFAULT 3)
 RETURNS TABLE(section text, quote_id bigint, title text, ref text, advisor_name text, advisor_email text, status hub_quote_status, since timestamp with time zone, due_on date, amount numeric, owner_id uuid, owner_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lines as (
    select
      case when q.first_answered_at is null then 'first_answer' else 'advisor_replied' end as section,
      q.id as quote_id, coalesce(q.waiting_since, q.last_activity_at) as since, null::date as due_on, null::numeric as amount
    from public.hub_quote_requests q
    where q.staff_unread and q.status not in ('completed', 'lost', 'cancelled')
      -- Answered already: the answer is only waiting to leave.
      and not exists (select 1 from public.hub_quote_held h where h.quote_id = q.id and h.state = 'held' and h.kind <> 'created')
    union all
    select case when lp.valid_until < public.hub_today_anywhere() then 'expired' else 'expiring' end,
           q.id, lp.created_at, lp.valid_until, lp.total_price
    from public.hub_quote_requests q
    join lateral (select * from public.hub_quote_proposals x where x.quote_id = q.id order by x.version desc limit 1) lp on true
    where q.status = 'quoted'
      and lp.valid_until <= public.hub_today_anywhere() + greatest(0, coalesce(p_days, 3))
    union all
    select 'deposit_due', q.id, null::timestamptz, a.deposit_due, a.deposit_amount
    from public.hub_quote_requests q
    join public.hub_quote_after a on a.quote_id = q.id
    where q.status in ('accepted', 'deposit_paid', 'booked')
      and a.deposit_due is not null and a.deposit_received_on is null
      and a.deposit_due <= public.hub_today() + greatest(0, coalesce(p_days, 3))
    union all
    select 'balance_due', q.id, null::timestamptz, a.balance_due, a.balance_amount
    from public.hub_quote_requests q
    join public.hub_quote_after a on a.quote_id = q.id
    where q.status in ('accepted', 'deposit_paid', 'booked')
      and a.balance_due is not null and a.balance_received_on is null
      and a.balance_due <= public.hub_today() + greatest(0, coalesce(p_days, 3))
    union all
    select 'follow_up', q.id, null::timestamptz, q.follow_up_on, null::numeric
    from public.hub_quote_requests q
    where q.status = 'lost' and q.close_kind = 'not_now' and q.follow_up_on <= public.hub_today()
  )
  select l.section, q.id, q.title, public.hub_quote_ref(q), p.full_name, p.email, q.status, l.since, l.due_on, l.amount,
         o.owner_id, case when o.owner_id is null then null else public.hub_first_name(o.owner_id) end
  from lines l
  join public.hub_quote_requests q on q.id = l.quote_id
  left join public.profiles p on p.id = q.agent_id
  left join public.hub_quote_owners o on o.quote_id = q.id
  order by l.section, l.since nulls last, l.due_on nulls last, q.id;
$function$;

-- The list knows what is waiting to leave.
create or replace view public.hub_quote_list with (security_invoker = true) as
 SELECT q.id,
    q.agent_id,
    q.client_key,
    q.title,
    q.destination,
    q.start_date,
    q.end_date,
    q.flexible_dates,
    q.adults,
    q.children,
    q.budget_per_person,
    q.departure_city,
    q.purpose,
    q.rooms,
    q.interests,
    q.notes,
    q.source_kind,
    q.source_slug,
    q.source_title,
    q.status,
    q.status_changed_at,
    q.agent_unread,
    q.staff_unread,
    q.last_activity_at,
    q.zoho_deal_id,
    q.zoho_deal_number,
    q.zoho_deal_name,
    q.crm_synced_at,
    q.crm_sync_error,
    q.crm_notice,
    q.crm_attempts,
    q.crm_claimed_at,
    q.crm_tagged,
    q.crm_request_note_added,
    q.stage_push_pending,
    q.zoho_checked_at,
    q.created_at,
    q.updated_at,
    q.accepted_proposal_id,
    q.waiting_since,
    q.first_answered_at,
    q.crm_last_attempt_at,
    q.crm_deal_create_started_at,
    q.stage_push_attempts,
    q.zoho_missing_checks,
    q.zoho_gone_at,
    q.staff_created,
    q.created_by,
    q.origin,
    q.trip_kind,
    q.nights,
    q.arrival_airport,
    q.arrival_airport_other,
    q.children_ages,
    q.rooming,
    q.activity_level,
    q.budget_includes_flights,
    q.accepted_option_id,
    q.close_kind,
    q.close_reason,
    q.close_note,
    q.follow_up_on,
    q.closed_at,
    q.closed_by,
    q.closed_from_status,
    p.full_name AS advisor_name,
    p.email AS advisor_email,
    p.company AS advisor_company,
    o.owner_id,
    hub_quote_staff_name(o.owner_id) AS owner_name,
    lp.valid_until AS quote_valid_until,
        CASE
            WHEN q.status = ANY (ARRAY['accepted'::hub_quote_status, 'deposit_paid'::hub_quote_status, 'booked'::hub_quote_status]) THEN LEAST(
            CASE
                WHEN a.deposit_received_on IS NULL THEN a.deposit_due
                ELSE NULL::date
            END,
            CASE
                WHEN a.balance_received_on IS NULL THEN a.balance_due
                ELSE NULL::date
            END)
            ELSE NULL::date
        END AS payment_due_on,
    hq.held_count,
    hq.held_status,
    hq.held_until,
    hq.scheduled_for
   FROM hub_quote_requests q
     LEFT JOIN profiles p ON p.id = q.agent_id
     LEFT JOIN hub_quote_owners o ON o.quote_id = q.id
     LEFT JOIN hub_quote_after a ON a.quote_id = q.id
     LEFT JOIN LATERAL ( SELECT x.valid_until
           FROM hub_quote_proposals x
          WHERE x.quote_id = q.id
          ORDER BY x.version DESC
         LIMIT 1) lp ON true
     LEFT JOIN LATERAL ( SELECT count(*) FILTER (WHERE h.kind <> 'created'::text)::integer AS held_count,
            (array_agg(h.next_status ORDER BY h.id DESC) FILTER (WHERE NOT h.scheduled))[1] AS held_status,
            max(h.release_at) FILTER (WHERE NOT h.scheduled) AS held_until,
            min(h.release_at) FILTER (WHERE h.scheduled) AS scheduled_for
           FROM hub_quote_held h
          WHERE h.quote_id = q.id AND h.state = 'held'::text) hq ON true;

-- ================================================================ who may call what
revoke all on function public.hub_quote_hold_minutes() from public, anon;
grant execute on function public.hub_quote_hold_minutes() to authenticated, service_role;
revoke all on function public.hub_quote_desk_save_hold(int) from public, anon;
grant execute on function public.hub_quote_desk_save_hold(int) to authenticated, service_role;
revoke all on function public.hub_quote_held_run(public.hub_quote_held) from public, anon, authenticated;
revoke all on function public.hub_quote_merge_emails(bigint) from public, anon, authenticated;
revoke all on function public.hub_quote_held_try(bigint, bigint[]) from public, anon, authenticated;
revoke all on function public.hub_quote_release_held(bigint, bigint[]) from public, anon, authenticated;
revoke all on function public.hub_quote_release_due(int) from public, anon, authenticated;
grant execute on function public.hub_quote_release_held(bigint, bigint[]), public.hub_quote_release_due(int) to service_role;
revoke all on function public.hub_quote_hold(bigint, text, jsonb, timestamptz) from public, anon;
revoke all on function public.hub_quote_undo(bigint) from public, anon;
revoke all on function public.hub_quote_send_now(bigint, bigint) from public, anon;
revoke all on function public.hub_quote_preview(bigint, boolean) from public, anon;
revoke all on function public.hub_quote_create_held(uuid, jsonb, uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.hub_quote_hold(bigint, text, jsonb, timestamptz), public.hub_quote_undo(bigint), public.hub_quote_send_now(bigint, bigint),
  public.hub_quote_preview(bigint, boolean), public.hub_quote_create_held(uuid, jsonb, uuid, text, jsonb, timestamptz) to authenticated, service_role;
