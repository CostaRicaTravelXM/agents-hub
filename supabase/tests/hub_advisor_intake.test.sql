-- pgTAP suite for the sign-up answers (migration 20261224000010): who gets the
-- first-sign-in questions, what an advisor may write, and what the team may read.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- ---------------------------------------------------------------- the pieces exist
select has_table('public', 'hub_advisor_intake', 'the answers table exists');
select has_table('public', 'hub_host_agencies', 'the copy of the verified host agencies exists');
select has_column('public', 'hub_advisor_intake', 'books_through_host', 'host agency answer');
select has_column('public', 'hub_advisor_intake', 'sold_costa_rica', 'sold Costa Rica before');
select has_column('public', 'hub_advisor_intake', 'has_client_now', 'has a client now');
select has_column('public', 'hub_advisor_intake', 'client_alert_at', 'the mark of the alert to the quotes desk');
select has_trigger('public', 'profiles', 'hub_intake_on_signup', 'sign-up writes the answers');
select policies_are('public', 'hub_advisor_intake', array['hub_advisor_intake_read', 'hub_advisor_intake_insert_own', 'hub_advisor_intake_update_own'], 'three policies, no delete');
select policies_are('public', 'hub_host_agencies', array[]::text[], 'the agency list has no policy: server only');

-- Accounts that existed before the migration were given no row.
select is(
  (select count(*)::int from public.hub_advisor_intake i join public.profiles p on p.id = i.user_id where p.created_at < (select min(created_at) from public.hub_advisor_intake)),
  0, 'no account older than the feature has a row');

-- ---------------------------------------------------------------- who is marked at sign-up
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, aud, role) values
  -- Register form, host agency Yes with a name.
  ('00000000-0000-0000-0000-0000000001a1', 'yes@intake.dev', now(), '{"first_name":"Yara","last_name":"Yes","hub_signup":true,"hub_intake":true,"host_answer":"yes","host_agency":"  Cruise Brothers  "}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- Register form, Not sure; a name sent anyway is dropped.
  ('00000000-0000-0000-0000-0000000001a2', 'unsure@intake.dev', now(), '{"first_name":"Uma","last_name":"Unsure","hub_signup":true,"hub_intake":true,"host_answer":"not_sure","host_agency":"Left over"}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- Google: no form, so no host agency answer yet.
  ('00000000-0000-0000-0000-0000000001a3', 'google@intake.dev', now(), '{"full_name":"Gina Google","iss":"https://accounts.google.com","sub":"1"}', '{"provider":"google","providers":["google"]}', 'authenticated', 'authenticated'),
  -- Created by the team for a quote that arrived by email.
  ('00000000-0000-0000-0000-0000000001a4', 'staffmade@intake.dev', now(), '{"first_name":"Stan","last_name":"Staffmade","hub_signup":true,"staff_created":true}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- Invited by the team.
  ('00000000-0000-0000-0000-0000000001a5', 'invited@intake.dev', now(), '{"first_name":"Ina","last_name":"Invited","hub_signup":true,"staff_invite":true,"hub_intake":true}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- Any other way in (the Portal, the admin API): nothing is known, nothing is asked.
  ('00000000-0000-0000-0000-0000000001a6', 'plain@intake.dev', now(), '{"first_name":"Paul","last_name":"Plain"}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000001a7', 'admin@intake.dev', now(), '{"first_name":"Ada","last_name":"Admin"}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- An answer that is none of the three is not stored.
  ('00000000-0000-0000-0000-0000000001a8', 'odd@intake.dev', now(), '{"first_name":"Otto","last_name":"Odd","hub_signup":true,"hub_intake":true,"host_answer":"maybe"}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  -- A team role that may view agents, and one that may not.
  ('00000000-0000-0000-0000-0000000001a9', 'viewer@intake.dev', now(), '{"first_name":"Vera","last_name":"Viewer"}', '{"provider":"email"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000001aa', 'books@intake.dev', now(), '{"first_name":"Bo","last_name":"Books"}', '{"provider":"email"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000001a7';
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000001b1', 'Agents viewer (test)', '{"agents": ["read"]}'),
  ('00000000-0000-0000-0000-0000000001b2', 'Books only (test)', '{"books": ["read"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000001b1' where id = '00000000-0000-0000-0000-0000000001a9';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000001b2' where id = '00000000-0000-0000-0000-0000000001aa';

select is((select row(first_run, books_through_host, host_agency)::text from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a1'),
  '(t,yes,"Cruise Brothers")', 'the Register form: marked for the questions, with the host agency typed, trimmed');
select is((select row(first_run, books_through_host, host_agency)::text from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a2'),
  '(t,not_sure,)', 'Not sure is stored as such, without an agency');
select is((select row(first_run, books_through_host)::text from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a3'),
  '(t,)', 'Google: marked for the questions, host agency still to ask');
select is((select count(*)::int from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a4'), 0, 'an account the team created is not marked');
select is((select count(*)::int from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a5'), 0, 'an invited account is not marked, even if the marker is sent');
select is((select count(*)::int from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a6'), 0, 'an account from elsewhere is not marked');
select is((select row(first_run, books_through_host)::text from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a8'),
  '(t,)', 'an unknown answer is not stored');
select is((select count(*)::int from public.profiles where id::text like '00000000-0000-0000-0000-0000000001a%'), 10, 'every sign-up got its profile');

-- ---------------------------------------------------------------- the advisor writes their own answers
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000001a1","role":"authenticated"}';

select is((select count(*)::int from public.hub_advisor_intake), 1, 'an advisor sees only their own row');
select lives_ok($$ update public.hub_advisor_intake set sold_costa_rica = 'few' where user_id = '00000000-0000-0000-0000-0000000001a1' $$, 'an advisor can answer the first question');
select is((select questions_answered_at from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a1'), null, 'one answer of two is not "answered"');
select lives_ok($$ update public.hub_advisor_intake set has_client_now = true where user_id = '00000000-0000-0000-0000-0000000001a1' $$, 'and the second');
select isnt((select questions_answered_at from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a1'), null, 'both answered: the database stamps it');
select throws_ok($$ update public.hub_advisor_intake set first_run = false where user_id = '00000000-0000-0000-0000-0000000001a1' $$, '42501', null, 'an advisor cannot take themselves out of the questions');
select throws_ok($$ update public.hub_advisor_intake set client_alert_at = null where user_id = '00000000-0000-0000-0000-0000000001a1' $$, '42501', null, 'nor reset the alert to the quotes desk');
select throws_ok($$ update public.hub_advisor_intake set questions_answered_at = now() where user_id = '00000000-0000-0000-0000-0000000001a1' $$, '42501', null, 'nor stamp the answers by hand');
select throws_ok($$ update public.hub_advisor_intake set sold_costa_rica = 'lots' where user_id = '00000000-0000-0000-0000-0000000001a1' $$, '23514', null, 'an answer outside the three is refused');
with u as (update public.hub_advisor_intake set has_client_now = true where user_id = '00000000-0000-0000-0000-0000000001a2' returning 1) select is((select count(*)::int from u), 0, 'an advisor cannot change another advisor''s answers');
select throws_ok($$ insert into public.hub_advisor_intake (user_id, sold_costa_rica, has_client_now) values ('00000000-0000-0000-0000-0000000001a6', 'never', false) $$, '42501', null, 'nor write a row for someone else');
select throws_ok($$ delete from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a1' $$, '42501', null, 'nor delete their row');
select lives_ok($$ update public.hub_advisor_intake set books_through_host = 'no' where user_id = '00000000-0000-0000-0000-0000000001a1' $$, 'changing the host agency answer to No is allowed');
select is((select host_agency from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a1'), null, 'and drops the agency name');
select throws_ok($$ select * from public.hub_host_agencies $$, '42501', null, 'an advisor cannot read the agency list table');

-- An account that existed before: it can answer on its Profile page, and is never marked for the forced screen.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000001a6","role":"authenticated"}';
select lives_ok($$ insert into public.hub_advisor_intake (user_id, sold_costa_rica, has_client_now) values ('00000000-0000-0000-0000-0000000001a6', 'regularly', false) $$, 'an older account can add its own answers');
select is((select first_run from public.hub_advisor_intake where user_id = '00000000-0000-0000-0000-0000000001a6'), false, 'without being marked for the questions screen');
select throws_ok($$ insert into public.hub_advisor_intake (user_id, first_run) values ('00000000-0000-0000-0000-0000000001a6', true) $$, '42501', null, 'first_run cannot be written by an advisor');

-- ---------------------------------------------------------------- the team reads
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000001a7","role":"authenticated"}';
select is((select count(*)::int from public.hub_advisor_intake where user_id::text like '00000000-0000-0000-0000-0000000001a%'), 5, 'an admin reads every advisor''s answers');
with u as (update public.hub_advisor_intake set has_client_now = false where user_id = '00000000-0000-0000-0000-0000000001a1' returning 1) select is((select count(*)::int from u), 0, 'but does not change them');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000001a9","role":"authenticated"}';
select is((select count(*)::int from public.hub_advisor_intake where user_id::text like '00000000-0000-0000-0000-0000000001a%'), 5, 'a team role that may view agents reads them');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000001aa","role":"authenticated"}';
select is((select count(*)::int from public.hub_advisor_intake where user_id::text like '00000000-0000-0000-0000-0000000001a%'), 0, 'a team role without agents or quotes does not');

select * from finish();
rollback;
