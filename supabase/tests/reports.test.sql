-- pgTAP suite for scheduled email reports: only admins manage them, and a period is sent once.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'agent@reports.test', now(), '{"first_name":"Ana","last_name":"Agent","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'editor@reports.test', now(), '{"first_name":"Eva","last_name":"Editor","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'admin@reports.test', now(), '{"first_name":"Ada","last_name":"Admin","hub_signup":true}', 'authenticated', 'authenticated');
update public.profiles set role = 'content_manager' where id = '00000000-0000-0000-0000-0000000000d2';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000d3';

insert into public.hub_report_schedules (id, name, recipients) values
  ('00000000-0000-0000-0000-0000000000e1', 'pgTAP report', '{boss@reports.test}');

-- ---------------------------------------------------------------- constraints
select throws_ok(
  $$ insert into public.hub_report_schedules (name, recipients) values ('No one to send to', '{}') $$,
  '23514', null, 'a report needs at least one recipient');
select throws_ok(
  $$ insert into public.hub_report_schedules (name, recipients, frequency) values ('Daily', '{a@reports.test}', 'daily') $$,
  '23514', null, 'only weekly, twice a month and monthly exist');
select throws_ok(
  $$ insert into public.hub_report_schedules (name, recipients, sections) values ('Odd', '{a@reports.test}', '{salaries}') $$,
  '23514', null, 'only known sections are accepted');

-- ---------------------------------------------------------------- one send per period
insert into public.hub_report_runs (schedule_id, trigger, period_start, period_end, recipients) values
  ('00000000-0000-0000-0000-0000000000e1', 'schedule', '2026-12-01T00:00:00Z', '2026-12-16T00:00:00Z', '{boss@reports.test}');
select throws_ok(
  $$ insert into public.hub_report_runs (schedule_id, trigger, period_start, period_end, recipients) values
     ('00000000-0000-0000-0000-0000000000e1', 'schedule', '2026-12-01T00:00:00Z', '2026-12-16T00:00:00Z', '{boss@reports.test}') $$,
  '23505', null, 'the same period is never claimed twice by the job');
select lives_ok(
  $$ insert into public.hub_report_runs (schedule_id, trigger, period_start, period_end, recipients) values
     ('00000000-0000-0000-0000-0000000000e1', 'manual', '2026-12-01T00:00:00Z', '2026-12-16T00:00:00Z', '{boss@reports.test}') $$,
  'a send by hand for that period is still allowed');

-- ---------------------------------------------------------------- access
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((select count(*)::int from public.hub_report_schedules), 0, 'an agent cannot read reports');
select is((select count(*)::int from public.hub_report_runs), 0, 'nor their history');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select is((select count(*)::int from public.hub_report_schedules), 0, 'a content manager cannot read reports');
select throws_ok(
  $$ insert into public.hub_report_schedules (name, recipients) values ('Sneaky', '{me@reports.test}') $$,
  '42501', null, 'or create one');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d3","role":"authenticated"}';
select is((select count(*)::int from public.hub_report_schedules where name = 'pgTAP report'), 1, 'an admin reads reports');
select lives_ok(
  $$ update public.hub_report_schedules set recipients = '{boss@reports.test,second@reports.test}' where id = '00000000-0000-0000-0000-0000000000e1' $$,
  'and changes who receives one');
create function pg_temp.since() returns timestamptz language sql as $$ select active_since from public.hub_report_schedules where id = '00000000-0000-0000-0000-0000000000e1' $$;
select is(pg_temp.since(), null, 'which does not start the report over');
update public.hub_report_schedules set frequency = 'weekly' where id = '00000000-0000-0000-0000-0000000000e1';
select is(pg_temp.since(), now(), 'how often it goes out does');
update public.hub_report_schedules set active_since = null where id = '00000000-0000-0000-0000-0000000000e1';
update public.hub_report_schedules set weekday = 1 where id = '00000000-0000-0000-0000-0000000000e1';
select is(pg_temp.since(), now(), 'and so does its day');
update public.hub_report_schedules set active_since = null, enabled = false where id = '00000000-0000-0000-0000-0000000000e1';
select is(pg_temp.since(), null, 'switching it off changes nothing');
update public.hub_report_schedules set enabled = true where id = '00000000-0000-0000-0000-0000000000e1';
select is(pg_temp.since(), now(), 'switching it back on starts it from that moment');
select throws_ok(
  $$ insert into public.hub_report_runs (schedule_id, trigger, period_start, period_end, recipients) values
     ('00000000-0000-0000-0000-0000000000e1', 'manual', now(), now(), '{x@reports.test}') $$,
  '42501', null, 'but the send history is written by the server only');

select * from finish();
rollback;
