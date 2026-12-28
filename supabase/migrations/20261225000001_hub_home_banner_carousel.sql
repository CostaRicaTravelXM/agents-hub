-- TravelXM Agents Hub · Home banners: a carousel across the top, and click counts.
--
-- 1. The top banner becomes a list of slides. top_banner changes shape from
--      { "image_key", "alt", "link", "focal", "enabled" }
--    to
--      { "seconds": 6, "slides": [{ "image_key", "link", "until" }] }
--    "until" is the last day a slide is shown (YYYY-MM-DD, Costa Rica time), or null.
-- 2. The right banner is a picture and an optional link: { "image_key", "link" }.
--    The focal point, the description and the on/off switch are gone: a banner
--    that is stored is a banner that shows.
-- 3. hub_home_banner_clicks counts the clicks advisors make on a banner that is a link.
--
-- lib/hub/home.ts reads both the old and the new shape, so Home never breaks.

-- ---------------------------------------------------------------- the stored row
-- A banner that was on, with a picture, is kept: the top one becomes the first
-- slide. A banner that was off becomes "no banner". Who last changed Home, and
-- when, stays as it was (the stamp trigger is paused for this one statement).
alter table public.hub_home_settings disable trigger hub_home_settings_stamp;

update public.hub_home_settings
set
  top_banner = case
    when top_banner ? 'slides' then top_banner
    when coalesce(top_banner ->> 'image_key', '') <> '' and top_banner -> 'enabled' = 'true'::jsonb then
      jsonb_build_object(
        'seconds', 6,
        'slides', jsonb_build_array(jsonb_build_object(
          'image_key', top_banner ->> 'image_key',
          'link', nullif(top_banner ->> 'link', ''),
          'until', null)))
    else jsonb_build_object('seconds', 6, 'slides', '[]'::jsonb)
  end,
  right_banner = case
    when not (right_banner ? 'enabled') then right_banner
    when coalesce(right_banner ->> 'image_key', '') <> '' and right_banner -> 'enabled' = 'true'::jsonb then
      jsonb_build_object('image_key', right_banner ->> 'image_key', 'link', nullif(right_banner ->> 'link', ''))
    else '{}'::jsonb
  end;

alter table public.hub_home_settings enable trigger hub_home_settings_stamp;

comment on column public.hub_home_settings.top_banner is
  '{ "seconds": 3-30, "slides": [{ "image_key", "link", "until" }] }, at most 8 slides. See lib/hub/home.ts.';
comment on column public.hub_home_settings.right_banner is
  '{ "image_key", "link" }. No picture: no banner. See lib/hub/home.ts.';

-- ---------------------------------------------------------------- clicks
-- One row for each click. Rows are only ever written by record_home_banner_click():
-- nobody inserts, changes or deletes them from the app.
create table public.hub_home_banner_clicks (
  id bigint generated always as identity primary key,
  slot text not null check (slot in ('top', 'right')),
  image_key text not null,
  -- Where the banner led when it was clicked, read from the settings, not from the request.
  link text not null,
  user_id uuid references public.profiles (id) on delete set null,
  clicked_at timestamptz not null default now()
);
create index hub_home_banner_clicks_banner_idx on public.hub_home_banner_clicks (slot, image_key);
create index hub_home_banner_clicks_user_idx on public.hub_home_banner_clicks (user_id, clicked_at desc);

alter table public.hub_home_banner_clicks enable row level security;

-- The team reads the counts in Admin > Home. Advisors read nothing.
create policy hub_home_banner_clicks_select on public.hub_home_banner_clicks for select to authenticated
  using (public.has_permission('home', 'read'));

revoke all on public.hub_home_banner_clicks from anon, authenticated;
grant select on public.hub_home_banner_clicks to authenticated;
grant all on public.hub_home_banner_clicks to service_role;

-- Counts one click by the signed-in advisor. True when it was counted.
--   * The click is always recorded for auth.uid(): nobody clicks for someone else.
--   * Only a banner that is on Home right now, and is a link, can be counted.
--   * The team looking at Home is not counted.
--   * A double click counts once (same advisor, same banner, within 3 seconds).
create or replace function public.record_home_banner_click(p_slot text, p_image_key text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_top jsonb;
  v_right jsonb;
  v_link text;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if p_slot is null or p_image_key is null or p_slot not in ('top', 'right') then
    return false;
  end if;
  -- Anyone on the team, whatever their role in Admin allows (is_staff() leaves custom roles out).
  if exists (select 1 from public.profiles where id = v_user and role <> 'agent') then
    return false;
  end if;

  select top_banner, right_banner into v_top, v_right from public.hub_home_settings;
  if not found then
    return false;
  end if;

  if p_slot = 'top' then
    if jsonb_typeof(v_top -> 'slides') = 'array' then
      select nullif(s ->> 'link', '') into v_link
      from jsonb_array_elements(v_top -> 'slides') s
      where jsonb_typeof(s) = 'object' and s ->> 'image_key' = p_image_key and nullif(s ->> 'link', '') is not null
      limit 1;
    end if;
  elsif v_right ->> 'image_key' = p_image_key then
    v_link := nullif(v_right ->> 'link', '');
  end if;
  if v_link is null then
    return false;
  end if;

  if exists (
    select 1 from public.hub_home_banner_clicks
    where user_id = v_user and slot = p_slot and image_key = p_image_key and clicked_at > now() - interval '3 seconds'
  ) then
    return false;
  end if;

  insert into public.hub_home_banner_clicks (slot, image_key, link, user_id) values (p_slot, p_image_key, v_link, v_user);
  return true;
end $$;
revoke all on function public.record_home_banner_click(text, text) from public, anon;
grant execute on function public.record_home_banner_click(text, text) to authenticated, service_role;

-- Clicks for each banner picture, all time, for Admin > Home. Runs as the caller,
-- so the policy above decides: an advisor gets no rows.
create or replace function public.hub_home_banner_click_counts()
returns table (slot text, image_key text, clicks bigint) language sql stable set search_path = public as $$
  select c.slot, c.image_key, count(*) from public.hub_home_banner_clicks c group by c.slot, c.image_key;
$$;
revoke all on function public.hub_home_banner_click_counts() from public, anon;
grant execute on function public.hub_home_banner_click_counts() to authenticated, service_role;
