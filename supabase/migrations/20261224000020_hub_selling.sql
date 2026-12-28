-- TravelXM Agents Hub · Phase B, the selling pieces.
--
--  B1. One sentence about commission that staff can reword in Admin > Home.
--  B5. Offers carry what an advisor needs to pitch: nights, places, who it
--      suits, what is included and what is not. An offer can also be the
--      next step after a masterclass.
--  B6. A quote request remembers the masterclass it was started from.
--  B7. FAM trips say what they cost the advisor, who can apply, until when
--      and how many spots there are. The Hub records when an advisor opens a
--      trip's interest form, so the team can follow up.
--
-- Additive: new columns (empty on every existing row), one new table, one
-- check widened. No row is rewritten or removed.

-- ================================================================ B1: the commission sentence
-- Empty: Home, offers and the quote form show the standard sentence (lib/hub/commission.ts).
alter table public.hub_home_settings
  add column if not exists commission_note text check (commission_note is null or char_length(commission_note) <= 200);

-- ================================================================ B5: offers
alter table public.hub_offers
  add column if not exists nights int check (nights between 1 and 60),
  add column if not exists places text[] not null default '{}' check (cardinality(places) <= 12),
  add column if not exists ideal_client text check (char_length(ideal_client) <= 400),
  add column if not exists included text[] not null default '{}' check (cardinality(included) <= 12),
  add column if not exists not_included text[] not null default '{}' check (cardinality(not_included) <= 12),
  -- B6: advisors who finish this masterclass are shown this offer as their next step.
  add column if not exists course_id uuid references public.courses (id) on delete set null;
create index if not exists hub_offers_course_idx on public.hub_offers (course_id) where course_id is not null;

-- ================================================================ B6: a request started from a masterclass
alter table public.hub_quote_requests
  add column if not exists course_id uuid references public.courses (id) on delete set null;
create index if not exists hub_quote_requests_course_idx on public.hub_quote_requests (course_id) where course_id is not null;

alter table public.hub_quote_requests drop constraint if exists hub_quote_requests_source_kind_check;
alter table public.hub_quote_requests
  add constraint hub_quote_requests_source_kind_check check (source_kind in ('offer', 'fam_trip', 'course'));

-- The form sends the course's slug, as it does for an offer or a FAM trip. The
-- course itself and its real title are looked up here, so what the team reads
-- is never whatever the browser sent. A course the advisor cannot open, or one
-- that does not exist, leaves the request with no source at all.
create or replace function public.hub_quote_set_course()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_title text;
begin
  if new.source_kind is distinct from 'course' then
    return new;
  end if;
  select c.id, c.title into v_id, v_title
  from public.courses c
  where c.slug = new.source_slug and public.can_access_course(c.id);
  if v_id is null then
    new.source_kind := null;
    new.source_slug := null;
    new.source_title := null;
  else
    new.course_id := v_id;
    new.source_title := v_title;
  end if;
  return new;
end $$;
revoke execute on function public.hub_quote_set_course() from public, anon, authenticated;
drop trigger if exists hub_quote_requests_course on public.hub_quote_requests;
create trigger hub_quote_requests_course before insert on public.hub_quote_requests
  for each row execute function public.hub_quote_set_course();

-- ================================================================ B7: FAM trips
alter table public.hub_fam_trips
  add column if not exists advisor_cost text check (char_length(advisor_cost) <= 160),
  add column if not exists apply_note text check (char_length(apply_note) <= 300),
  -- The last day to apply, in Costa Rica. The trip stays listed until it starts.
  add column if not exists apply_deadline date,
  add column if not exists spots int check (spots between 1 and 500),
  -- Typed by staff ("3 spots left"). The Hub does not count places.
  add column if not exists spots_left_note text check (char_length(spots_left_note) <= 80);

-- Applications are open through the deadline day in Costa Rica. No deadline: open.
create or replace function public.hub_fam_applications_open(p_deadline date, p_today date default public.hub_today())
returns boolean language sql stable set search_path = public as $$
  select p_deadline is null or p_deadline >= p_today;
$$;
revoke all on function public.hub_fam_applications_open(date, date) from public, anon;
grant execute on function public.hub_fam_applications_open(date, date) to authenticated, service_role;

-- Who opened a trip's interest form, and on which day (Costa Rica). One row per
-- advisor, trip and day. The form itself is Zoho's: the Hub cannot know whether
-- it was sent, only that it was opened.
create table if not exists public.hub_fam_interest_opens (
  id bigint generated by default as identity primary key,
  fam_trip_id uuid not null references public.hub_fam_trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  opened_on date not null default public.hub_today(),
  opened_at timestamptz not null default now(),
  unique (fam_trip_id, user_id, opened_on)
);
create index if not exists hub_fam_interest_opens_trip_idx on public.hub_fam_interest_opens (fam_trip_id, opened_at desc);

alter table public.hub_fam_interest_opens enable row level security;
-- Only the team that looks after FAM trips reads it. Rows are written by the function below, never directly.
drop policy if exists hub_fam_interest_opens_select on public.hub_fam_interest_opens;
create policy hub_fam_interest_opens_select on public.hub_fam_interest_opens for select to authenticated
  using (public.has_permission('fam_trips', 'read'));
revoke all on public.hub_fam_interest_opens from anon, authenticated;
grant select on public.hub_fam_interest_opens to authenticated;
grant all on public.hub_fam_interest_opens to service_role;

-- Called when the interest page is shown to an advisor. Quietly does nothing
-- for the team (a preview is not interest), for a trip the advisor cannot apply
-- to, for a past or unpublished trip, and after the deadline.
create or replace function public.hub_fam_interest_opened(p_trip uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or public.has_permission('fam_trips', 'read') then
    return;
  end if;
  if not exists (
    select 1 from public.hub_fam_trips t
    where t.id = p_trip and t.status = 'published'
      and (t.starts_on is null or t.starts_on >= public.hub_today())
      and public.hub_fam_applications_open(t.apply_deadline)
  ) then
    return;
  end if;
  if not coalesce((select a.can_apply from public.fam_trip_access(p_trip) a), false) then
    return;
  end if;
  insert into public.hub_fam_interest_opens (fam_trip_id, user_id)
  values (p_trip, v_uid)
  on conflict (fam_trip_id, user_id, opened_on) do nothing;
end $$;
revoke all on function public.hub_fam_interest_opened(uuid) from public, anon;
grant execute on function public.hub_fam_interest_opened(uuid) to authenticated, service_role;

-- The list on the trip's Admin page: one line per advisor, newest first.
create or replace function public.hub_fam_interest_list(p_trip uuid)
returns table (user_id uuid, full_name text, email text, company text, days int, last_opened_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission('fam_trips', 'read') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  return query
    select o.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), p.email, p.company, count(*)::int, max(o.opened_at)
    from public.hub_fam_interest_opens o
    join public.profiles p on p.id = o.user_id
    where o.fam_trip_id = p_trip
    group by o.user_id, p.full_name, p.email, p.company
    order by max(o.opened_at) desc;
end $$;
revoke all on function public.hub_fam_interest_list(uuid) from public, anon;
grant execute on function public.hub_fam_interest_list(uuid) to authenticated, service_role;
