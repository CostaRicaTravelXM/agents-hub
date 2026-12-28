-- Everything that makes the Hub email an outside address is counted in the database,
-- so a direct call cannot skip the limit the form has.
--   * hub_quote_colleague_add: 15 people an hour for each advisor (it was in the app).
--   * create_hub_quote: 30 requests a day for each advisor.
-- A refused call raises, so nothing it did stays; only allowed calls are counted.

-- One count at a time per key, so calls sent together cannot pass the limit. Old rows of
-- the same limit go too, whoever they belong to: a key that never comes back left its rows for ever.
CREATE OR REPLACE FUNCTION public.hub_rate_allow(p_bucket text, p_key text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_bucket || ':' || p_key, 0));
  delete from public.hub_rate_hits
   where bucket = p_bucket and at < now() - make_interval(secs => p_window_seconds);
  select count(*) into v_count from public.hub_rate_hits where bucket = p_bucket and key = p_key;
  if v_count >= p_max then
    return false;
  end if;
  insert into public.hub_rate_hits (bucket, key) values (p_bucket, p_key);
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_colleague_add(p_quote bigint, p_email text, p_name text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Each person added gets an email: an account cannot be used to write to many strangers.
  if not public.has_permission('quotes', 'update') and not public.hub_rate_allow('quote-colleague-add', v_uid::text, 15, 3600) then
    raise exception 'You added several people in a short time. Wait a while, then try again.' using errcode = 'P0001';
  end if;
  insert into public.hub_quote_colleagues (quote_id, email, name, added_by, added_by_staff)
  values (p_quote, v_email, v_name, v_uid, v_staff) returning id into v_id;
  perform public.hub_quote_queue_colleague_email(v_id);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_hub_quote(p jsonb, p_client_key uuid)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if not public.has_permission('quotes', 'update') and not public.hub_rate_allow('quote-create', v_uid::text, 30, 86400) then
    raise exception 'You sent many requests today. Try again tomorrow, or write to us on one of your open requests.' using errcode = 'P0001';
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
end $function$;
