-- TravelXM Agents Hub · guided first use.
--
--  * hub_tours: what each person has seen of the short tours (lib/hub/tours.ts),
--    kept on the account so a tour that was finished or skipped never comes back
--    on another device. One row per tour ("hub.quotes" for advisors,
--    "admin.quote" for the team). "hub.all" and "admin.all" mean "Skip all
--    tours"; "card.getting-started" means the card on Home was hidden.
--  * admin_tour_results(): counts only, for Admin > Overview > First steps.
--
-- Additive: one new table and one function.

create table public.hub_tours (
  user_id uuid not null references public.profiles (id) on delete cascade,
  tour text not null check (tour ~ '^(hub|admin|card)\.[a-z-]{1,40}$'),
  -- Someone who leaves halfway stays "started", and is shown the tour again.
  status text not null default 'started' check (status in ('started', 'finished', 'skipped')),
  -- The tour's version they saw. A higher one in the file brings its "what is new" note, once.
  version int not null default 1 check (version between 1 and 1000),
  -- The last step on screen, by the name of the element it points at.
  last_step text check (last_step ~ '^[a-z-]{1,40}$'),
  primary key (user_id, tour)
);

alter table public.hub_tours enable row level security;

-- Each person reads and changes only their own rows.
create policy hub_tours_select on public.hub_tours for select to authenticated using (user_id = auth.uid());
create policy hub_tours_insert on public.hub_tours for insert to authenticated with check (user_id = auth.uid());
create policy hub_tours_update on public.hub_tours for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy hub_tours_delete on public.hub_tours for delete to authenticated using (user_id = auth.uid());

revoke all on public.hub_tours from public, anon, authenticated;
grant select, insert, update, delete on public.hub_tours to authenticated;
grant all on public.hub_tours to service_role;

/**
 * How far people got, in counts, for whoever may open the learning overview.
 * Advisors' tours count advisors and Admin's count the team. Test accounts are
 * in neither: addresses that cannot receive mail (.test, example.com) and
 * advisor accounts the team opened with its own address.
 */
create function public.admin_tour_results()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission('overview', 'read') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return (
    with people as (
      select id, case when role = 'agent' then 'hub' else 'admin' end as side, hub_onboarded_at
      from public.profiles
      where email !~* '(\.test|@example\.(com|net|org))$'
        and (role <> 'agent' or email !~* '@(travelxm|blocktxm)\.com$')
    ),
    seen as (
      select t.tour, t.status, t.last_step
      from public.hub_tours t join people p on p.id = t.user_id and p.side = split_part(t.tour, '.', 1)
    ),
    -- Where the ones who did not finish stopped, most people first.
    stops as (
      select distinct on (tour) tour, last_step, count(*) as n
      from seen where status <> 'finished' and last_step is not null
      group by tour, last_step
      order by tour, count(*) desc, last_step
    ),
    tours as (
      select s.tour, count(*) as started,
             count(*) filter (where s.status = 'finished') as finished,
             count(*) filter (where s.status = 'skipped') as skipped,
             count(*) filter (where s.status = 'started') as unfinished
      from seen s group by s.tour
    ),
    -- Advisors who came in at least once and went through the welcome.
    advisors as (select id from people where side = 'hub' and hub_onboarded_at is not null)
    select jsonb_build_object(
      'tours', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'tour', t.tour, 'started', t.started, 'finished', t.finished, 'skipped', t.skipped, 'unfinished', t.unfinished,
          'stop', s.last_step, 'stop_count', coalesce(s.n, 0))), '[]'::jsonb)
        from tours t left join stops s on s.tour = t.tour
      ),
      -- The three ticks of the "Getting started" card (lib/hub/getting-started.ts), whether or not they saw it.
      'first_steps', (
        select jsonb_build_object(
          'advisors', count(*),
          'profile', count(*) filter (where exists (
            select 1 from public.agent_verifications v where v.user_id = a.id and v.status = 'approved' and v.completed_via is distinct from 'staff')),
          'masterclass', count(*) filter (where exists (select 1 from public.enrollments e where e.user_id = a.id)),
          'quote', count(*) filter (where exists (select 1 from public.hub_quote_requests q where q.agent_id = a.id))
        ) from advisors a
      )
    )
  );
end $$;

revoke all on function public.admin_tour_results() from public, anon;
grant execute on function public.admin_tour_results() to authenticated, service_role;
