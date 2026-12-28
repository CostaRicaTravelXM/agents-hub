-- pgTAP suite for Phase B, the selling pieces: the new columns of offers, FAM
-- trips, quote requests and Home settings, the record of who opened a trip's
-- interest form, and who may read or change each.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-00000000e0b1', 'ana@selling.test', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0b2', 'sam@selling.test', now(), '{"first_name":"Sam","last_name":"Staff"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0b3', 'ben@selling.test', now(), '{"first_name":"Ben","last_name":"Other"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0b4', 'lib@selling.test', now(), '{"first_name":"Lib","last_name":"Librarian"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000e0b2';
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-00000000e0f1', 'Selling test: books only', '{"books": ["read"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-00000000e0f1' where id = '00000000-0000-0000-0000-00000000e0b4';
select public.complete_agent_profile('00000000-0000-0000-0000-00000000e0b1', '{}'::jsonb, 'crm');

insert into public.courses (id, slug, title, status, visibility) values
  ('00000000-0000-0000-0000-00000000e0c1', 'selling-open-course', 'Selling: open course', 'published', 'public'),
  ('00000000-0000-0000-0000-00000000e0c2', 'selling-draft-course', 'Selling: draft course', 'draft', 'public');
insert into public.groups (id, name) values ('00000000-0000-0000-0000-00000000e0a1', 'Selling group');

-- ---------------------------------------------------------------- the columns
select has_column('public', 'hub_home_settings', 'commission_note', 'Home settings carry the commission sentence');
select has_column('public', 'hub_offers', 'nights', 'offers: nights');
select col_type_is('public', 'hub_offers', 'places', 'text[]', 'offers: places is a list');
select has_column('public', 'hub_offers', 'ideal_client', 'offers: who it suits');
select col_type_is('public', 'hub_offers', 'included', 'text[]', 'offers: what is included is a list');
select col_type_is('public', 'hub_offers', 'not_included', 'text[]', 'offers: what is not included is a list');
select fk_ok('public', 'hub_offers', 'course_id', 'public', 'courses', 'id', 'an offer can follow a masterclass');
select fk_ok('public', 'hub_quote_requests', 'course_id', 'public', 'courses', 'id', 'a request can name the masterclass it started from');
select has_column('public', 'hub_fam_trips', 'advisor_cost', 'FAM trips: cost to the advisor');
select has_column('public', 'hub_fam_trips', 'apply_note', 'FAM trips: who can apply, in words');
select col_type_is('public', 'hub_fam_trips', 'apply_deadline', 'date', 'FAM trips: the last day to apply is a date');
select has_column('public', 'hub_fam_trips', 'spots', 'FAM trips: spots');
select has_column('public', 'hub_fam_trips', 'spots_left_note', 'FAM trips: spots left, as staff type it');

-- ---------------------------------------------------------------- offers
insert into public.hub_offers (id, slug, title, status) values ('00000000-0000-0000-0000-00000000e0d1', 'selling-plain-offer', 'Plain offer', 'published');
select is(
  (select nights is null and places = '{}' and ideal_client is null and included = '{}' and not_included = '{}' and course_id is null from public.hub_offers where slug = 'selling-plain-offer'),
  true, 'an offer saved without the new facts has them empty');
select lives_ok(
  $$ insert into public.hub_offers (id, slug, title, status, nights, places, ideal_client, included, not_included, course_id)
     values ('00000000-0000-0000-0000-00000000e0d2', 'selling-full-offer', 'Full offer', 'published', 4, '{Arenal,"Manuel Antonio"}', 'Couples.', '{Hotels,Transfers}', '{Flights}', '00000000-0000-0000-0000-00000000e0c1') $$,
  'an offer takes all of them');
select throws_ok($$ update public.hub_offers set nights = 0 where slug = 'selling-full-offer' $$, '23514', null, 'nights start at 1');
select throws_ok($$ update public.hub_offers set nights = 61 where slug = 'selling-full-offer' $$, '23514', null, 'and stop at 60');
select throws_ok(
  $$ update public.hub_offers set places = array_fill('x'::text, array[13]) where slug = 'selling-full-offer' $$, '23514', null, 'places takes up to 12 names');

-- ---------------------------------------------------------------- FAM trips and the deadline
select ok(public.hub_fam_applications_open(null, '2026-12-21'), 'no deadline: applications are open');
select ok(public.hub_fam_applications_open('2026-12-21', '2026-12-21'), 'open through the deadline day');
select ok(not public.hub_fam_applications_open('2026-12-20', '2026-12-21'), 'closed the day after');
select throws_ok(
  $$ insert into public.hub_fam_trips (slug, title, nights, summary, spots) values ('selling-bad-trip', 'Bad', 4, 'Too many spots', 0) $$, '23514', null, 'spots start at 1');
insert into public.hub_fam_trips (id, slug, title, nights, summary, audience, status, starts_on, apply_deadline, advisor_cost, apply_note, spots, spots_left_note) values
  ('00000000-0000-0000-0000-00000000e0e1', 'selling-trip-open', 'Open trip', 5, 'Deadline ahead', 'open', 'published', public.hub_today() + 30, public.hub_today(), '$1,200 per person, land only', 'Active advisors.', 12, '3 left'),
  ('00000000-0000-0000-0000-00000000e0e2', 'selling-trip-closed', 'Closed trip', 5, 'Deadline passed', 'open', 'published', public.hub_today() + 30, public.hub_today() - 1, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e0e3', 'selling-trip-group', 'Group trip', 5, 'For one group', 'groups', 'published', null, null, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e0e4', 'selling-trip-draft', 'Draft trip', 5, 'Not published', 'open', 'draft', null, null, null, null, null, null);
insert into public.hub_fam_trip_groups (fam_trip_id, group_id) values ('00000000-0000-0000-0000-00000000e0e3', '00000000-0000-0000-0000-00000000e0a1');

-- ---------------------------------------------------------------- nobody signed in
set local role anon;
select throws_ok($$ select count(*) from public.hub_fam_interest_opens $$, '42501', null, 'a visitor cannot read who opened a form');
select throws_ok(
  $$ select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e1') $$, '42501', null, 'nor record an open');
reset role;

-- ---------------------------------------------------------------- an advisor
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e0b1","role":"authenticated"}', true);

select is(
  (select advisor_cost || ' / ' || spots || ' / ' || spots_left_note from public.hub_fam_trips where slug = 'selling-trip-open'),
  '$1,200 per person, land only / 12 / 3 left', 'an advisor reads the new facts of a trip');
select is(
  (select array_agg(slug order by slug) from public.hub_fam_trips where slug like 'selling-trip-%'),
  array['selling-trip-closed', 'selling-trip-group', 'selling-trip-open'],
  'a trip whose deadline has passed stays listed until it starts');
select is((select nights || ' / ' || array_to_string(places, ', ') from public.hub_offers where slug = 'selling-full-offer'), '4 / Arenal, Manuel Antonio', 'and the new facts of an offer');
update public.hub_offers set nights = 9 where slug = 'selling-full-offer';
update public.hub_fam_trips set spots = 99 where slug = 'selling-trip-open';
update public.hub_home_settings set commission_note = 'You earn 90%.';

select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e1');
select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e1');
select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e2');
select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e3');
select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e4');
select is((select count(*)::int from public.hub_fam_interest_opens), 0, 'an advisor cannot read the record, not even their own line');
select throws_ok(
  $$ insert into public.hub_fam_interest_opens (fam_trip_id, user_id) values ('00000000-0000-0000-0000-00000000e0e1', '00000000-0000-0000-0000-00000000e0b3') $$,
  '42501', null, 'nor write a line for somebody else');
select throws_ok(
  $$ select * from public.hub_fam_interest_list('00000000-0000-0000-0000-00000000e0e1') $$, '42501', null, 'nor ask for the list');

-- A request that says it started from a masterclass.
select lives_ok(
  $$ select public.create_hub_quote('{"title":"From a masterclass","adults":2,"source_kind":"course","source_slug":"selling-open-course","source_title":"Whatever the browser sent"}'::jsonb, '00000000-0000-0000-0000-00000000eaa1') $$,
  'an advisor requests a quote from a finished masterclass');
select lives_ok(
  $$ select public.create_hub_quote('{"title":"From a hidden course","adults":2,"source_kind":"course","source_slug":"selling-draft-course","source_title":"Draft"}'::jsonb, '00000000-0000-0000-0000-00000000eaa2') $$,
  'naming a course the advisor cannot open does not stop the request');
select lives_ok(
  $$ select public.create_hub_quote('{"title":"From an offer","adults":2,"source_kind":"offer","source_slug":"selling-full-offer","source_title":"Full offer"}'::jsonb, '00000000-0000-0000-0000-00000000eaa3') $$,
  'a request from an offer works as before');
reset role;

select is((select nights from public.hub_offers where slug = 'selling-full-offer'), 4, 'an advisor cannot change an offer');
select is((select spots from public.hub_fam_trips where slug = 'selling-trip-open'), 12, 'nor a trip');
select is(
  (select array_agg(t.slug order by t.slug) from public.hub_fam_interest_opens o join public.hub_fam_trips t on t.id = o.fam_trip_id where t.slug like 'selling-trip-%'),
  array['selling-trip-open'],
  'one line per advisor, trip and day; nothing for a closed, group-only or draft trip');
select is(
  (select course_id::text || ' / ' || source_title from public.hub_quote_requests where title = 'From a masterclass'),
  '00000000-0000-0000-0000-00000000e0c1 / Selling: open course',
  'the request keeps the course and its real title, not what the browser sent');
select is(
  (select coalesce(course_id::text, 'none') || ' / ' || coalesce(source_kind, 'none') || ' / ' || coalesce(source_title, 'none') from public.hub_quote_requests where title = 'From a hidden course'),
  'none / none / none', 'a course the advisor cannot open leaves no source');
select is(
  (select source_kind || ' / ' || source_title || ' / ' || coalesce(course_id::text, 'none') from public.hub_quote_requests where title = 'From an offer'),
  'offer / Full offer / none', 'an offer is recorded as it always was');

-- ---------------------------------------------------------------- the team
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e0b2","role":"authenticated"}', true);
select public.hub_fam_interest_opened('00000000-0000-0000-0000-00000000e0e1');
select is(
  (select full_name || ' / ' || email || ' / ' || days from public.hub_fam_interest_list('00000000-0000-0000-0000-00000000e0e1')),
  'Ana Advisor / ana@selling.test / 1', 'the team reads who opened the form, and its own visit is not counted');

-- A staff role without the FAM Trips area.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e0b4","role":"authenticated"}', true);
select is((select count(*)::int from public.hub_fam_interest_opens), 0, 'a role without FAM Trips reads nothing');
reset role;

select * from finish();
rollback;
