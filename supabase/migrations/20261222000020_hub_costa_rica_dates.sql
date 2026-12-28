-- Offers and FAM trips follow the calendar in Costa Rica, not UTC.
--
-- Before: the offers policy compared valid_until with current_date, which is the
-- UTC day, so an offer ending "Dec 21" disappeared at 6pm Costa Rica time that
-- day; valid_from was not checked at all; and a FAM trip's start date did nothing.
--
-- Now: an offer is on show for advisors from the start of its first day to the
-- end of its last day in Costa Rica, and a published FAM trip leaves the
-- advisors' list the day after it starts. Staff with the area's View permission
-- still read every row. Additive: no column or row changes.

-- Today's date in Costa Rica (UTC-6 all year).
create or replace function public.hub_today()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Costa_Rica')::date;
$$;
revoke all on function public.hub_today() from public, anon;
grant execute on function public.hub_today() to authenticated, service_role;

-- The rule for one offer, with the day as a parameter so it can be tested.
create or replace function public.hub_offer_is_current(p_from date, p_until date, p_today date default public.hub_today())
returns boolean language sql stable set search_path = public as $$
  select (p_from is null or p_from <= p_today) and (p_until is null or p_until >= p_today);
$$;
revoke all on function public.hub_offer_is_current(date, date, date) from public, anon;
grant execute on function public.hub_offer_is_current(date, date, date) to authenticated, service_role;

drop policy if exists hub_offers_select on public.hub_offers;
create policy hub_offers_select on public.hub_offers for select to authenticated
  using ((status = 'published' and public.hub_offer_is_current(valid_from, valid_until)) or public.has_permission('offers', 'read'));

-- A trip with no start date stays listed; a dated one is listed through its start day.
drop policy if exists hub_fam_trips_select on public.hub_fam_trips;
create policy hub_fam_trips_select on public.hub_fam_trips for select to authenticated
  using ((status = 'published' and (starts_on is null or starts_on >= public.hub_today())) or public.has_permission('fam_trips', 'read'));

-- Dated trips first, soonest first.
create index if not exists hub_fam_trips_starts_idx on public.hub_fam_trips (starts_on, sort_order);

-- The interest form of a past trip is closed to advisors too.
create or replace function public.fam_trip_access(p_trip uuid)
returns table (group_only boolean, can_apply boolean, group_names text[])
language sql stable security definer set search_path = public as $$
  select
    t.audience = 'groups',
    public.has_permission('fam_trips', 'read')
      or t.audience = 'open'
      or exists (
        select 1
        from public.hub_fam_trip_groups tg
        join public.group_members gm on gm.group_id = tg.group_id
        where tg.fam_trip_id = t.id and gm.user_id = auth.uid()
      ),
    coalesce(
      (select array_agg(g.name order by g.name)
         from public.hub_fam_trip_groups tg
         join public.groups g on g.id = tg.group_id
        where tg.fam_trip_id = t.id),
      '{}'
    )
  from public.hub_fam_trips t
  where t.id = p_trip
    and ((t.status = 'published' and (t.starts_on is null or t.starts_on >= public.hub_today())) or public.has_permission('fam_trips', 'read'));
$$;

-- Who can apply for a trip, saved in one step: the audience and its groups change
-- together or not at all. Before, the app deleted the old group links and then
-- inserted the new ones; a failed insert left a group-only trip with no groups.
-- Runs as the caller, so the table policies apply as well as the check below.
create or replace function public.hub_set_fam_trip_audience(p_trip uuid, p_audience text, p_groups uuid[])
returns void language plpgsql security invoker set search_path = public as $$
declare
  v_groups uuid[] := coalesce(p_groups, '{}');
begin
  if not public.has_any_permission('fam_trips', 'create', 'update') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_audience not in ('open', 'groups') then
    raise exception 'Unknown audience' using errcode = '22023';
  end if;
  if p_audience = 'groups' and cardinality(v_groups) = 0 then
    raise exception 'Choose at least one group, or open the trip to all agents' using errcode = '22023';
  end if;
  if not exists (select 1 from public.hub_fam_trips where id = p_trip) then
    raise exception 'Trip not found' using errcode = 'P0002';
  end if;
  update public.hub_fam_trips set audience = p_audience where id = p_trip and audience is distinct from p_audience;
  -- An open trip keeps no group rows, so switching back to "all agents" leaves nothing stale.
  delete from public.hub_fam_trip_groups where fam_trip_id = p_trip;
  if p_audience = 'groups' then
    insert into public.hub_fam_trip_groups (fam_trip_id, group_id)
    select p_trip, g from unnest(v_groups) as g group by g;
  end if;
end $$;
revoke all on function public.hub_set_fam_trip_audience(uuid, text, uuid[]) from public, anon;
grant execute on function public.hub_set_fam_trip_audience(uuid, text, uuid[]) to authenticated, service_role;
