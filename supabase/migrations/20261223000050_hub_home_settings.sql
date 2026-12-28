-- TravelXM Agents Hub · Home settings.
-- One row that says how Home looks: the banner across the top, the banner down
-- the right edge, and which sections show and in what order. The team changes
-- it in Admin > Home. The shapes of the three jsonb values are in lib/hub/home.ts,
-- which also reads them tolerantly: a missing row or an odd value never breaks Home.
--
-- Additive. The row itself is created the first time someone saves in Admin.

create table public.hub_home_settings (
  -- Always true: there is one Home, so there is one row.
  id boolean primary key default true check (id),
  -- { "sections": [{ "id": "lead", "visible": true }, ...] }
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object'),
  -- { "image_key", "alt", "link", "focal", "enabled" }
  top_banner jsonb not null default '{}'::jsonb check (jsonb_typeof(top_banner) = 'object'),
  right_banner jsonb not null default '{}'::jsonb check (jsonb_typeof(right_banner) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Who changed Home and when is recorded here, not taken from the request.
create or replace function public.hub_home_settings_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.id := true;
  new.updated_at := now();
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;
create trigger hub_home_settings_stamp before insert or update on public.hub_home_settings
  for each row execute function public.hub_home_settings_stamp();

-- ---------------------------------------------------------------- access
alter table public.hub_home_settings enable row level security;

-- Everyone signed in reads it (Home needs it). Changing it needs "Edit" in the
-- "home" area. Nobody deletes it from the app.
create policy hub_home_settings_select on public.hub_home_settings for select to authenticated
  using (true);
create policy hub_home_settings_insert on public.hub_home_settings for insert to authenticated
  with check (public.has_permission('home', 'update'));
create policy hub_home_settings_update on public.hub_home_settings for update to authenticated
  using (public.has_permission('home', 'update')) with check (public.has_permission('home', 'update'));

grant select, insert, update on public.hub_home_settings to authenticated;
revoke all on public.hub_home_settings from anon;
grant all on public.hub_home_settings to service_role;

-- The content team looks after Home out of the box, like the rest of the Hub's
-- content; an admin can change that in Roles. Admins always can. A role that
-- already has a "home" entry keeps it.
update public.hub_roles
set permissions = permissions || '{"home": ["read", "update"]}'::jsonb
where system_key = 'content_manager' and not (permissions ? 'home');
