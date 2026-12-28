-- What an advisor tells the Hub when they sign up and right after their first
-- sign-in: whether they book through a host agency (and which), whether they
-- have sold Costa Rica before, and whether they have a client interested now.
--
-- Additive: two new tables, one new trigger on public.profiles, three new
-- functions. No existing table, column, function or row is changed. Accounts
-- that exist before this migration get no row here, so nothing new is asked of
-- them: the first-sign-in questions are only for rows with first_run = true,
-- and only the sign-up trigger below (or the service role) can set that.

-- ---------------------------------------------------------------- the answers
create table public.hub_advisor_intake (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- True for an account created through the Hub's own sign-up (password, email
  -- link, Google) after this change. Never for an account the team created or invited.
  first_run boolean not null default false,
  -- "Do you book through a host agency?"
  books_through_host text check (books_through_host in ('yes', 'no', 'not_sure')),
  -- The host agency's name as typed. Kept only with the answer "yes".
  host_agency text check (host_agency is null or (books_through_host = 'yes' and char_length(host_agency) between 1 and 200)),
  -- "Have you sold Costa Rica before?"
  sold_costa_rica text check (sold_costa_rica in ('never', 'few', 'regularly')),
  -- "Do you have a client interested in Costa Rica right now?"
  has_client_now boolean,
  -- Stamped by the database when both questions have an answer.
  questions_answered_at timestamptz,
  -- An existing account closed the optional card on its Profile page.
  questions_dismissed_at timestamptz,
  -- The quotes desk was told "this advisor has a client now" (once per advisor). Service role only.
  client_alert_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hub_advisor_intake_client_idx on public.hub_advisor_intake (user_id) where has_client_now;
create index hub_advisor_intake_sold_idx on public.hub_advisor_intake (sold_costa_rica) where sold_costa_rica is not null;

create or replace function public.hub_advisor_intake_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.books_through_host is distinct from 'yes' then new.host_agency := null; end if;
  if new.host_agency is not null then new.host_agency := nullif(btrim(new.host_agency), ''); end if;
  if new.sold_costa_rica is not null and new.has_client_now is not null then
    new.questions_answered_at := coalesce(case when tg_op = 'UPDATE' then old.questions_answered_at end, now());
  else
    new.questions_answered_at := null;
  end if;
  return new;
end $$;

create trigger hub_advisor_intake_stamp before insert or update on public.hub_advisor_intake
  for each row execute function public.hub_advisor_intake_stamp();

alter table public.hub_advisor_intake enable row level security;

-- An advisor reads and writes their own answers. The team reads everyone's.
create policy hub_advisor_intake_read on public.hub_advisor_intake
  for select to authenticated
  using (user_id = auth.uid() or public.is_staff() or public.has_permission('agents', 'read') or public.has_permission('quotes', 'read'));
create policy hub_advisor_intake_insert_own on public.hub_advisor_intake
  for insert to authenticated with check (user_id = auth.uid());
create policy hub_advisor_intake_update_own on public.hub_advisor_intake
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.hub_advisor_intake from anon, authenticated;
grant select on public.hub_advisor_intake to authenticated;
-- Only the answers: first_run, the answered stamp and the alert mark are not theirs to write.
grant insert (user_id, books_through_host, host_agency, sold_costa_rica, has_client_now, questions_dismissed_at) on public.hub_advisor_intake to authenticated;
grant update (user_id, books_through_host, host_agency, sold_costa_rica, has_client_now, questions_dismissed_at) on public.hub_advisor_intake to authenticated;
grant all on public.hub_advisor_intake to service_role;

-- ---------------------------------------------------------------- written at sign-up
-- Sign-up sends the host agency answer in the account's metadata (there is no
-- session yet to write a row with). This copies it when the profile row is
-- created, and marks the account for the two first-sign-in questions.
--   hub_intake = true      the Hub's Register form (password or email link)
--   Google                 the form is skipped; the questions come after sign-in
--   staff_created / staff_invite / team_invite   never asked
-- A separate trigger on public.profiles, so handle_new_user() is left as it is.
-- It can never stop a sign-up: any error is swallowed.
create or replace function public.hub_intake_on_signup()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m jsonb;
  v_provider text;
  v_by_team boolean;
  v_first boolean;
  v_host text;
  v_agency text;
begin
  select coalesce(u.raw_user_meta_data, '{}'::jsonb), u.raw_app_meta_data ->> 'provider'
    into m, v_provider
  from auth.users u where u.id = new.id;
  if m is null then return new; end if;

  v_by_team := coalesce(m ->> 'staff_created', '') = 'true' or coalesce(m ->> 'staff_invite', '') = 'true' or coalesce(m ->> 'team_invite', '') = 'true';
  v_first := not v_by_team and (
    coalesce(m ->> 'hub_intake', '') = 'true'
    or coalesce(v_provider, '') = 'google'
    or coalesce(m ->> 'iss', '') like 'https://accounts.google.com%'
  );
  v_host := case when m ->> 'host_answer' in ('yes', 'no', 'not_sure') then m ->> 'host_answer' end;
  v_agency := case when v_host = 'yes' then nullif(left(btrim(coalesce(m ->> 'host_agency', '')), 200), '') end;
  if not v_first and v_host is null then return new; end if;

  insert into public.hub_advisor_intake (user_id, first_run, books_through_host, host_agency)
  values (new.id, v_first, v_host, v_agency)
  on conflict (user_id) do nothing;
  return new;
exception when others then
  return new;
end $$;

create trigger hub_intake_on_signup after insert on public.profiles
  for each row execute function public.hub_intake_on_signup();

revoke execute on function public.hub_intake_on_signup() from public, anon, authenticated;

-- ---------------------------------------------------------------- the Hub's copy of the verified host agencies
-- The names suggested while an advisor types their host agency come from Zoho
-- CRM (Accounts whose Partner Entity Type is Host Agency, except "Pending
-- Verification"). The Hub keeps the last list it read here, so the suggestions
-- still work when Zoho is slow, down or not connected. Server only.
create table public.hub_host_agencies (
  zoho_account_id text primary key,
  name text not null check (char_length(name) between 1 and 200),
  synced_at timestamptz not null default now()
);
alter table public.hub_host_agencies enable row level security;
revoke all on public.hub_host_agencies from anon, authenticated;
grant all on public.hub_host_agencies to service_role;
