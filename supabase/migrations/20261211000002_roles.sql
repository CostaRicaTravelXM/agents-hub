-- TravelXM Agents Hub · roles and permissions.
-- Admins define roles and choose, area by area, what each one may view, create,
-- edit and delete in Admin. Three roles are built in:
--   admin            everything, always. Cannot be changed.
--   content_manager  a starting set an admin can change.
--   agent            the Hub itself, never Admin. Cannot be changed.
-- A custom role is a hub_roles row; an account holding one keeps
-- profiles.role = 'content_manager' (it is on the team, not an agent) and
-- points at the row with profiles.hub_role_id.
--
-- The Agent Portal shares this database. Its rules keep using is_staff(), which
-- from here on means "admin, or the built-in content manager": a custom role
-- gets only what its permissions say, and nothing in the Portal.

-- ---------------------------------------------------------------- roles
create table public.hub_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  description text check (description is null or char_length(description) <= 300),
  -- Set on the three built-in roles only.
  system_key text unique check (system_key in ('admin', 'content_manager', 'agent')),
  -- { "<area>": ["read", "create", "update", "delete"], ... }
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index hub_roles_name_idx on public.hub_roles (lower(btrim(name)));
create trigger hub_roles_touch before update on public.hub_roles
  for each row execute function public.touch_updated_at();

insert into public.hub_roles (name, description, system_key, permissions) values
  (
    'Admin',
    'Everything in Admin, including the team, roles and permissions.',
    'admin',
    '{
      "overview": ["read"],
      "reports": ["read", "create", "update", "delete"],
      "courses": ["read", "create", "update", "delete"],
      "categories": ["read", "create", "update", "delete"],
      "agents": ["read", "create"],
      "groups": ["read", "create", "update", "delete"],
      "fam_trips": ["read", "create", "update", "delete"],
      "offers": ["read", "create", "update", "delete"],
      "books": ["read", "create", "update", "delete"],
      "links": ["read", "create", "update", "delete"]
    }'
  ),
  (
    'Content manager',
    'Looks after the content and sees how agents are progressing.',
    'content_manager',
    '{
      "overview": ["read"],
      "courses": ["read", "create", "update"],
      "categories": ["read", "create", "update", "delete"],
      "agents": ["read"],
      "groups": ["read"],
      "fam_trips": ["read", "create", "update", "delete"],
      "offers": ["read", "create", "update", "delete"],
      "books": ["read", "create", "update", "delete"],
      "links": ["read", "create", "update", "delete"]
    }'
  ),
  ('Travel agent', 'Uses the Hub: courses, FAM trips, offers, books and links. Never sees Admin.', 'agent', '{}');

-- Built-in roles stay: they cannot be removed or renamed, and Admin and Travel
-- agent keep their permissions whoever asks, the service role included.
create or replace function public.hub_roles_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.system_key is not null then
      raise exception 'Built-in roles cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.system_key is distinct from old.system_key then
    raise exception 'A role cannot become or stop being built-in' using errcode = '42501';
  end if;
  if old.system_key is not null then
    new.name := old.name;
  end if;
  if old.system_key in ('admin', 'agent') then
    new.permissions := old.permissions;
  end if;
  return new;
end $$;
create trigger hub_roles_guard before update or delete on public.hub_roles
  for each row execute function public.hub_roles_guard();

alter table public.profiles
  add column hub_role_id uuid references public.hub_roles (id) on delete restrict;
create index profiles_hub_role_idx on public.profiles (hub_role_id) where hub_role_id is not null;

-- ---------------------------------------------------------------- helpers
-- Does the signed-in account's role allow this action in this area?
create or replace function public.has_permission(p_module text, p_action text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case p.role
      when 'admin' then true
      when 'agent' then false
      else coalesce(r.permissions -> p_module, '[]'::jsonb) ? p_action
    end
    from public.profiles p
    left join public.hub_roles r
      on r.id = p.hub_role_id or (p.hub_role_id is null and r.system_key = p.role::text)
    where p.id = auth.uid()
  ), false);
$$;

create or replace function public.has_any_permission(p_module text, variadic p_actions text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case p.role
      when 'admin' then true
      when 'agent' then false
      else coalesce(r.permissions -> p_module, '[]'::jsonb) ?| p_actions
    end
    from public.profiles p
    left join public.hub_roles r
      on r.id = p.hub_role_id or (p.hub_role_id is null and r.system_key = p.role::text)
    where p.id = auth.uid()
  ), false);
$$;

-- Names and emails of other accounts: the areas that list people.
create or replace function public.can_view_people()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_permission('agents', 'read')
      or public.has_permission('groups', 'read')
      or public.has_permission('overview', 'read');
$$;

-- Other accounts' enrollments, progress, attempts and certificates.
create or replace function public.can_view_progress()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_permission('agents', 'read')
      or public.has_permission('overview', 'read')
      or public.has_permission('courses', 'read')
      or public.has_permission('groups', 'read');
$$;

revoke all on function public.has_permission(text, text) from public, anon;
revoke all on function public.has_any_permission(text, text[]) from public, anon;
revoke all on function public.can_view_people() from public, anon;
revoke all on function public.can_view_progress() from public, anon;
grant execute on function public.has_permission(text, text) to authenticated, service_role;
grant execute on function public.has_any_permission(text, text[]) to authenticated, service_role;
grant execute on function public.can_view_people() to authenticated, service_role;
grant execute on function public.can_view_progress() to authenticated, service_role;

-- Full staff: admin, or the built-in content manager. Custom roles are not.
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select role = 'admin' or (role = 'content_manager' and hub_role_id is null)
    from public.profiles where id = auth.uid()
  ), false);
$$;

-- Nobody but an admin changes a role, their own included.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role;
    new.email := old.email;
    new.hub_role_id := old.hub_role_id;
  end if;
  return new;
end $$;

-- A custom role only ever sits on a team account, and hub_role_id never points
-- at a built-in role (those are read from profiles.role).
create or replace function public.profiles_role_consistency()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.hub_role_id is not null then
    if new.role <> 'content_manager'
       or exists (select 1 from public.hub_roles r where r.id = new.hub_role_id and r.system_key is not null) then
      new.hub_role_id := null;
    end if;
  end if;
  return new;
end $$;
create trigger profiles_role_consistency before insert or update on public.profiles
  for each row execute function public.profiles_role_consistency();

-- ---------------------------------------------------------------- hub_roles access
alter table public.hub_roles enable row level security;
-- The team reads role names and what they allow; agents do not.
create policy hub_roles_select on public.hub_roles for select to authenticated
  using (public.current_app_role() <> 'agent');
create policy hub_roles_insert on public.hub_roles for insert to authenticated
  with check (public.is_admin() and system_key is null);
create policy hub_roles_update on public.hub_roles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy hub_roles_delete on public.hub_roles for delete to authenticated
  using (public.is_admin());
grant select, insert, update, delete on public.hub_roles to authenticated;
revoke all on public.hub_roles from anon;
grant all on public.hub_roles to service_role;

-- ---------------------------------------------------------------- functions that asked is_staff()
create or replace function public.can_access_course(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.courses c
    where c.id = p_course
      and (
        public.has_permission('courses', 'read')
        or (
          c.status = 'published'
          and (
            c.visibility = 'public'
            or exists (
              select 1
              from public.course_groups cg
              join public.group_members gm on gm.group_id = cg.group_id
              where cg.course_id = c.id and gm.user_id = auth.uid()
            )
          )
        )
      )
  );
$$;

create or replace function public.lesson_available(p_lesson uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.lessons l
    where l.id = p_lesson
      and public.can_access_course(l.course_id)
      and (public.has_permission('courses', 'read') or public.module_unlocked(auth.uid(), l.module_id))
  );
$$;

create or replace function public.assert_lesson_available(p_lesson uuid)
returns public.lessons language plpgsql stable security definer set search_path = public as $$
declare
  l public.lessons;
begin
  if auth.uid() is null then
    raise exception 'You need to sign in first' using errcode = '28000';
  end if;
  select * into l from public.lessons where id = p_lesson;
  if l.id is null or not public.can_access_course(l.course_id) then
    raise exception 'Lesson not found' using errcode = 'P0002';
  end if;
  if not public.has_permission('courses', 'read') and not public.module_unlocked(auth.uid(), l.module_id) then
    raise exception 'This module is locked until its required modules are complete' using errcode = '42501';
  end if;
  return l;
end $$;

-- Guards the numbers behind Overview and the course analytics tab.
create or replace function public.assert_staff()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_permission('overview', 'read') or public.has_permission('courses', 'read') or public.has_permission('agents', 'read')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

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
  where t.id = p_trip and (t.status = 'published' or public.has_permission('fam_trips', 'read'));
$$;

-- ---------------------------------------------------------------- people
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.can_view_people());

drop policy enrollments_select on public.enrollments;
create policy enrollments_select on public.enrollments for select to authenticated
  using (user_id = auth.uid() or public.can_view_progress());
drop policy lesson_progress_select on public.lesson_progress;
create policy lesson_progress_select on public.lesson_progress for select to authenticated
  using (user_id = auth.uid() or public.can_view_progress());
drop policy quiz_attempts_select on public.quiz_attempts;
create policy quiz_attempts_select on public.quiz_attempts for select to authenticated
  using (user_id = auth.uid() or public.can_view_progress());
drop policy certificates_select on public.certificates;
create policy certificates_select on public.certificates for select to authenticated
  using (user_id = auth.uid() or public.can_view_progress());
drop policy learning_events_select on public.learning_events;
create policy learning_events_select on public.learning_events for select to authenticated
  using (public.can_view_progress());
drop policy learning_time_select on public.learning_time_daily;
create policy learning_time_select on public.learning_time_daily for select to authenticated
  using (user_id = auth.uid() or public.can_view_progress());

drop policy hub_crm_leads_staff_read on public.hub_crm_leads;
create policy hub_crm_leads_staff_read on public.hub_crm_leads for select to authenticated
  using (public.has_permission('agents', 'read'));
drop policy hub_campaign_claims_staff_read on public.hub_campaign_claims;
create policy hub_campaign_claims_staff_read on public.hub_campaign_claims for select to authenticated
  using (public.has_permission('agents', 'read'));

-- ---------------------------------------------------------------- categories
drop policy categories_write on public.categories;
create policy categories_insert on public.categories for insert to authenticated
  with check (public.has_permission('categories', 'create'));
create policy categories_update on public.categories for update to authenticated
  using (public.has_permission('categories', 'update')) with check (public.has_permission('categories', 'update'));
create policy categories_delete on public.categories for delete to authenticated
  using (public.has_permission('categories', 'delete'));

-- ---------------------------------------------------------------- courses
drop policy courses_write on public.courses;
-- courses_select asks can_access_course(), which looks the course up and so cannot
-- see a row that is still being inserted. This one lets a new course be returned.
create policy courses_select_team on public.courses for select to authenticated
  using (public.has_permission('courses', 'read'));
create policy courses_insert on public.courses for insert to authenticated
  with check (public.has_permission('courses', 'create'));
create policy courses_update on public.courses for update to authenticated
  using (public.has_permission('courses', 'update')) with check (public.has_permission('courses', 'update'));
create policy courses_delete on public.courses for delete to authenticated
  using (public.has_permission('courses', 'delete'));

-- What a course is made of (modules, lessons, files, quizzes) is part of
-- building or editing it: adding, changing and removing them needs create or edit.
drop policy modules_write on public.modules;
create policy modules_write on public.modules for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));
drop policy module_requirements_write on public.module_requirements;
create policy module_requirements_write on public.module_requirements for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));
drop policy lessons_write on public.lessons;
create policy lessons_write on public.lessons for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));
drop policy resources_write on public.resources;
create policy resources_write on public.resources for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));
drop policy quizzes_write on public.quizzes;
create policy quizzes_write on public.quizzes for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));
-- Questions carry the answer key. Agents read them through get_quiz().
drop policy quiz_questions_staff on public.quiz_questions;
create policy quiz_questions_read on public.quiz_questions for select to authenticated
  using (public.has_permission('courses', 'read'));
create policy quiz_questions_write on public.quiz_questions for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update'));

-- ---------------------------------------------------------------- groups
-- Course, FAM trip and agent pages list the groups to pick from.
drop policy groups_select on public.groups;
create policy groups_select on public.groups for select to authenticated
  using (
    public.has_permission('groups', 'read')
    or public.has_permission('courses', 'read')
    or public.has_permission('fam_trips', 'read')
    or public.has_permission('agents', 'read')
  );
drop policy groups_insert on public.groups;
create policy groups_insert on public.groups for insert to authenticated
  with check (public.has_permission('groups', 'create'));
drop policy groups_update on public.groups;
create policy groups_update on public.groups for update to authenticated
  using (public.has_permission('groups', 'update')) with check (public.has_permission('groups', 'update'));
drop policy groups_delete on public.groups;
create policy groups_delete on public.groups for delete to authenticated
  using (public.has_permission('groups', 'delete'));

drop policy group_members_select on public.group_members;
create policy group_members_select on public.group_members for select to authenticated
  using (user_id = auth.uid() or public.has_permission('groups', 'read') or public.has_permission('agents', 'read'));
drop policy group_members_write on public.group_members;
create policy group_members_write on public.group_members for all to authenticated
  using (public.has_any_permission('groups', 'create', 'update'))
  with check (public.has_any_permission('groups', 'create', 'update'));

drop policy course_groups_select on public.course_groups;
create policy course_groups_select on public.course_groups for select to authenticated
  using (public.has_permission('courses', 'read') or public.has_permission('groups', 'read'));
drop policy course_groups_write on public.course_groups;
create policy course_groups_write on public.course_groups for all to authenticated
  using (public.has_any_permission('courses', 'create', 'update') or public.has_permission('groups', 'update'))
  with check (public.has_any_permission('courses', 'create', 'update') or public.has_permission('groups', 'update'));

-- ---------------------------------------------------------------- hub content
drop policy hub_fam_trips_select on public.hub_fam_trips;
create policy hub_fam_trips_select on public.hub_fam_trips for select to authenticated
  using (status = 'published' or public.has_permission('fam_trips', 'read'));
drop policy hub_fam_trips_write on public.hub_fam_trips;
create policy hub_fam_trips_insert on public.hub_fam_trips for insert to authenticated
  with check (public.has_permission('fam_trips', 'create'));
create policy hub_fam_trips_update on public.hub_fam_trips for update to authenticated
  using (public.has_permission('fam_trips', 'update')) with check (public.has_permission('fam_trips', 'update'));
create policy hub_fam_trips_delete on public.hub_fam_trips for delete to authenticated
  using (public.has_permission('fam_trips', 'delete'));

drop policy hub_fam_trip_groups_select on public.hub_fam_trip_groups;
create policy hub_fam_trip_groups_select on public.hub_fam_trip_groups for select to authenticated
  using (public.has_permission('fam_trips', 'read') or public.has_permission('groups', 'read'));
drop policy hub_fam_trip_groups_write on public.hub_fam_trip_groups;
create policy hub_fam_trip_groups_write on public.hub_fam_trip_groups for all to authenticated
  using (public.has_any_permission('fam_trips', 'create', 'update'))
  with check (public.has_any_permission('fam_trips', 'create', 'update'));

drop policy hub_offers_select on public.hub_offers;
create policy hub_offers_select on public.hub_offers for select to authenticated
  using ((status = 'published' and (valid_until is null or valid_until >= current_date)) or public.has_permission('offers', 'read'));
drop policy hub_offers_write on public.hub_offers;
create policy hub_offers_insert on public.hub_offers for insert to authenticated
  with check (public.has_permission('offers', 'create'));
create policy hub_offers_update on public.hub_offers for update to authenticated
  using (public.has_permission('offers', 'update')) with check (public.has_permission('offers', 'update'));
create policy hub_offers_delete on public.hub_offers for delete to authenticated
  using (public.has_permission('offers', 'delete'));

drop policy hub_books_select on public.hub_books;
create policy hub_books_select on public.hub_books for select to authenticated
  using (status = 'published' or public.has_permission('books', 'read'));
drop policy hub_books_write on public.hub_books;
create policy hub_books_insert on public.hub_books for insert to authenticated
  with check (public.has_permission('books', 'create'));
create policy hub_books_update on public.hub_books for update to authenticated
  using (public.has_permission('books', 'update')) with check (public.has_permission('books', 'update'));
create policy hub_books_delete on public.hub_books for delete to authenticated
  using (public.has_permission('books', 'delete'));

drop policy hub_links_write on public.hub_links;
create policy hub_links_insert on public.hub_links for insert to authenticated
  with check (public.has_permission('links', 'create'));
create policy hub_links_update on public.hub_links for update to authenticated
  using (public.has_permission('links', 'update')) with check (public.has_permission('links', 'update'));
create policy hub_links_delete on public.hub_links for delete to authenticated
  using (public.has_permission('links', 'delete'));

-- ---------------------------------------------------------------- reports
drop policy hub_report_schedules_admin on public.hub_report_schedules;
create policy hub_report_schedules_select on public.hub_report_schedules for select to authenticated
  using (public.has_permission('reports', 'read'));
create policy hub_report_schedules_insert on public.hub_report_schedules for insert to authenticated
  with check (public.has_permission('reports', 'create'));
create policy hub_report_schedules_update on public.hub_report_schedules for update to authenticated
  using (public.has_permission('reports', 'update')) with check (public.has_permission('reports', 'update'));
create policy hub_report_schedules_delete on public.hub_report_schedules for delete to authenticated
  using (public.has_permission('reports', 'delete'));

drop policy hub_report_runs_admin_read on public.hub_report_runs;
create policy hub_report_runs_read on public.hub_report_runs for select to authenticated
  using (public.has_permission('reports', 'read'));
