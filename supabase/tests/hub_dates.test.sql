-- pgTAP suite for the Hub's Costa Rica calendar: which offers and FAM trips an
-- advisor may read, and saving who can apply for a trip in one step.
-- Counts stay on this file's own fixtures.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-00000000d0b1', 'agent@dates.test', now(), '{"first_name":"Ana","last_name":"Agent","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000d0b2', 'staff@dates.test', now(), '{"first_name":"Sam","last_name":"Staff","hub_signup":true}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000d0b2';

-- ---------------------------------------------------------------- the day
select is(public.hub_today(), (now() at time zone 'America/Costa_Rica')::date, 'the Hub day is the day in Costa Rica');
select is((timestamptz '2026-12-22 01:00+00' at time zone 'America/Costa_Rica')::date, date '2026-12-21', '7pm in Costa Rica is still the same day there, though UTC has moved on');

select ok(public.hub_offer_is_current(null, null, '2026-12-21'), 'no dates: on show');
select ok(public.hub_offer_is_current(null, '2026-12-21', '2026-12-21'), 'on show through its last day');
select ok(not public.hub_offer_is_current(null, '2026-12-20', '2026-12-21'), 'gone the day after its last day');
select ok(public.hub_offer_is_current('2026-12-21', null, '2026-12-21'), 'on show from its first day');
select ok(not public.hub_offer_is_current('2026-12-22', null, '2026-12-21'), 'hidden before its first day');
select ok(not public.hub_offer_is_current('2026-12-22', '2026-12-30', '2026-12-21'), 'both dates: hidden before the first');
select ok(public.hub_offer_is_current('2026-12-01', '2026-12-30', '2026-12-21'), 'both dates: on show in between');

-- ---------------------------------------------------------------- fixtures
insert into public.hub_offers (id, slug, title, status, valid_from, valid_until) values
  ('00000000-0000-0000-0000-00000000d0d1', 'dates-ends-today', 'Ends today', 'published', null, public.hub_today()),
  ('00000000-0000-0000-0000-00000000d0d2', 'dates-ended', 'Ended yesterday', 'published', null, public.hub_today() - 1),
  ('00000000-0000-0000-0000-00000000d0d3', 'dates-future', 'Starts tomorrow', 'published', public.hub_today() + 1, null),
  ('00000000-0000-0000-0000-00000000d0d4', 'dates-starts-today', 'Starts today', 'published', public.hub_today(), null),
  ('00000000-0000-0000-0000-00000000d0d5', 'dates-draft', 'Draft', 'draft', null, null);
insert into public.groups (id, name) values
  ('00000000-0000-0000-0000-00000000d0a1', 'Dates group one'),
  ('00000000-0000-0000-0000-00000000d0a2', 'Dates group two');
insert into public.hub_fam_trips (id, slug, title, nights, summary, audience, status, starts_on) values
  ('00000000-0000-0000-0000-00000000d0c1', 'dates-trip-past', 'Past trip', 5, 'Started yesterday', 'open', 'published', public.hub_today() - 1),
  ('00000000-0000-0000-0000-00000000d0c2', 'dates-trip-today', 'Trip today', 5, 'Starts today', 'open', 'published', public.hub_today()),
  ('00000000-0000-0000-0000-00000000d0c3', 'dates-trip-undated', 'Undated trip', 5, 'No date yet', 'groups', 'published', null);
insert into public.hub_fam_trip_groups (fam_trip_id, group_id) values ('00000000-0000-0000-0000-00000000d0c3', '00000000-0000-0000-0000-00000000d0a1');

-- ---------------------------------------------------------------- an advisor
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d0b1","role":"authenticated"}', true);

select is(
  (select array_agg(slug order by slug) from public.hub_offers where slug like 'dates-%'),
  array['dates-ends-today', 'dates-starts-today'],
  'an advisor reads offers that have started and not ended, in Costa Rica time'
);
select is(
  (select array_agg(slug order by slug) from public.hub_fam_trips where slug like 'dates-trip-%'),
  array['dates-trip-today', 'dates-trip-undated'],
  'an advisor reads trips with no date or a start date from today on'
);
select is((select count(*)::int from public.fam_trip_access('00000000-0000-0000-0000-00000000d0c1')), 0, 'a past trip gives an advisor no access row');
select throws_ok(
  $$ select public.hub_set_fam_trip_audience('00000000-0000-0000-0000-00000000d0c3', 'open', '{}') $$,
  '42501', null, 'an advisor cannot change who may apply'
);
reset role;
select is((select audience from public.hub_fam_trips where id = '00000000-0000-0000-0000-00000000d0c3'), 'groups', 'and nothing changed');

-- ---------------------------------------------------------------- staff
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d0b2","role":"authenticated"}', true);

select is((select count(*)::int from public.hub_offers where slug like 'dates-%'), 5, 'staff read every offer');
select is((select count(*)::int from public.hub_fam_trips where slug like 'dates-trip-%'), 3, 'staff read past trips too');

-- Two groups, one of them unknown: nothing is saved and the old group stays.
select throws_ok(
  $$ select public.hub_set_fam_trip_audience('00000000-0000-0000-0000-00000000d0c3', 'groups',
       array['00000000-0000-0000-0000-00000000d0a2', '00000000-0000-0000-0000-00000000dead']::uuid[]) $$,
  '23503', null, 'an unknown group stops the save'
);
select is(
  (select array_agg(group_id order by group_id) from public.hub_fam_trip_groups where fam_trip_id = '00000000-0000-0000-0000-00000000d0c3'),
  array['00000000-0000-0000-0000-00000000d0a1']::uuid[],
  'the groups the trip had are still there'
);
select throws_ok(
  $$ select public.hub_set_fam_trip_audience('00000000-0000-0000-0000-00000000d0c3', 'groups', '{}') $$,
  '22023', null, 'a group-only trip needs a group'
);
select lives_ok(
  $$ select public.hub_set_fam_trip_audience('00000000-0000-0000-0000-00000000d0c3', 'groups',
       array['00000000-0000-0000-0000-00000000d0a2', '00000000-0000-0000-0000-00000000d0a2']::uuid[]) $$,
  'new groups replace the old ones, a repeated group counted once'
);
select is(
  (select array_agg(group_id order by group_id) from public.hub_fam_trip_groups where fam_trip_id = '00000000-0000-0000-0000-00000000d0c3'),
  array['00000000-0000-0000-0000-00000000d0a2']::uuid[],
  'replaced'
);
select public.hub_set_fam_trip_audience('00000000-0000-0000-0000-00000000d0c3', 'open', '{}');
select is(
  (select audience || ':' || (select count(*) from public.hub_fam_trip_groups where fam_trip_id = t.id) from public.hub_fam_trips t where id = '00000000-0000-0000-0000-00000000d0c3'),
  'open:0',
  'opening the trip to everyone clears its groups'
);
reset role;

select * from finish();
rollback;
