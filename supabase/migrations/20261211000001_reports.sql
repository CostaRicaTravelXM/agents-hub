-- Scheduled email reports (Admin → Reports).
-- An admin sets up a report: what it covers, how often it goes out and who gets
-- it. A daily job (/api/cron/reports) sends each one when its period closes and
-- records the send here, so a report is never emailed twice for the same period.
-- Additive only.

-- ---------------------------------------------------------------- schedules
create table public.hub_report_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  -- weekly: every `weekday`. semimonthly: the 15th and the last day of the month.
  -- monthly: the last day of the month.
  frequency text not null default 'semimonthly' check (frequency in ('weekly', 'semimonthly', 'monthly')),
  -- 0 = Sunday … 6 = Saturday. Only read when frequency is weekly.
  weekday smallint not null default 5 check (weekday between 0 and 6),
  -- The courses the report covers: one category, or every published course when null.
  category_id uuid references public.categories (id) on delete set null,
  sections text[] not null default '{graduates,completions,courses}'
    check (sections <@ array['graduates', 'completions', 'courses', 'new_agents']::text[]),
  recipients text[] not null check (cardinality(recipients) between 1 and 20),
  -- A line of the admin's own at the top of the email.
  note text check (length(note) <= 500),
  enabled boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger hub_report_schedules_touch before update on public.hub_report_schedules
  for each row execute function public.touch_updated_at();

alter table public.hub_report_schedules enable row level security;
create policy hub_report_schedules_admin on public.hub_report_schedules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.hub_report_schedules from anon;
grant select, insert, update, delete on public.hub_report_schedules to authenticated;
grant all on public.hub_report_schedules to service_role;

-- ---------------------------------------------------------------- sends
create table public.hub_report_runs (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.hub_report_schedules (id) on delete cascade,
  -- schedule: the daily job. manual: an admin pressed "Send now". test: sent to that admin only.
  trigger text not null check (trigger in ('schedule', 'manual', 'test')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts int not null default 1,
  recipients text[] not null,
  subject text,
  -- The headline numbers of what was sent, for the history table.
  stats jsonb not null default '{}'::jsonb,
  error text,
  sent_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
-- One scheduled send per report and period. The job inserts this row before it
-- emails anyone; a second job that hits the same period is refused here.
create unique index hub_report_runs_once_idx on public.hub_report_runs (schedule_id, period_end)
  where trigger = 'schedule';
create index hub_report_runs_recent_idx on public.hub_report_runs (created_at desc);

alter table public.hub_report_runs enable row level security;
create policy hub_report_runs_admin_read on public.hub_report_runs
  for select to authenticated using (public.is_admin());
revoke all on public.hub_report_runs from anon, authenticated;
grant select on public.hub_report_runs to authenticated;
grant all on public.hub_report_runs to service_role;
