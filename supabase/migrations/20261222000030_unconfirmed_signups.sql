-- Sign-ups that never confirmed their email (mostly bots typing other people's
-- addresses) are kept out of Admin → Agents unless asked for. An account the team
-- invited is not one of them: it is unconfirmed too, but someone here vouched for it.

-- auth.users is closed to the app roles, so the view asks through this function.
-- Only people who may list accounts (or the service role) get a real answer.
create or replace function public.hub_signup_unconfirmed(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.can_view_people() or auth.role() = 'service_role')
     and exists (
       select 1 from auth.users u
       where u.id = p_user
         and u.email_confirmed_at is null
         and coalesce(u.raw_user_meta_data ->> 'staff_invite', '') <> 'true'
         and coalesce(u.raw_user_meta_data ->> 'team_invite', '') <> 'true'
     );
$$;

revoke execute on function public.hub_signup_unconfirmed(uuid) from public, anon;
grant execute on function public.hub_signup_unconfirmed(uuid) to authenticated, service_role;

-- Same columns as before, with the new one last (a view can only grow at the end).
create or replace view public.agent_summary with (security_invoker = true) as
select
  p.id, p.email, p.full_name, p.company, p.country, p.role, p.created_at, p.last_seen_at, p.onboarded_at,
  (select count(*) from public.enrollments e where e.user_id = p.id) as enrollments,
  (select count(*) from public.enrollments e where e.user_id = p.id and e.completed_at is not null) as completed_courses,
  (select count(*) from public.certificates c where c.user_id = p.id) as certificates,
  (select coalesce(sum(t.seconds), 0) from public.learning_time_daily t where t.user_id = p.id) as learning_seconds,
  (select coalesce(round(avg(e.progress_pct), 1), 0) from public.enrollments e where e.user_id = p.id) as avg_progress,
  (select max(e.last_activity_at) from public.enrollments e where e.user_id = p.id) as last_activity_at,
  public.hub_signup_unconfirmed(p.id) as unconfirmed_signup
from public.profiles p;

grant select on public.agent_summary to authenticated;
