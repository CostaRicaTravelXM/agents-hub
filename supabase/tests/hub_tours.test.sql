-- pgTAP suite for the guided tours: what a person has seen is theirs alone, and the results in Admin are counts of real people.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000007a1', 't-ana@tours.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a2', 't-bea@tours.dev', now(), '{"first_name":"Bea","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a3', 't-test@tours.test', now(), '{"first_name":"Tea","last_name":"Test"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a4', 't-own@travelxm.com', now(), '{"first_name":"Own","last_name":"Address"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a5', 't-lea@tours.dev', now(), '{"first_name":"Lea","last_name":"Learning"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a6', 't-sam@tours.dev', now(), '{"first_name":"Sam","last_name":"Quotes"}', 'authenticated', 'authenticated');
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000007b1', 'Tours test: overview', '{"overview": ["read"]}'),
  ('00000000-0000-0000-0000-0000000007b2', 'Tours test: quotes', '{"quotes": ["read"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000007b1' where id = '00000000-0000-0000-0000-0000000007a5';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000007b2' where id = '00000000-0000-0000-0000-0000000007a6';
-- Only the people of this file count below.
delete from public.hub_tours;
update public.profiles set hub_onboarded_at = case when email like 't-%' then now() end;
insert into public.enrollments (user_id, course_id)
  select p, c.id from (select id from public.courses limit 1) c, unnest(array['00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000007a3']::uuid[]) p;

-- ---------------------------------------------------------------- nobody signed in
set local role anon;
select throws_ok($$ select count(*) from public.hub_tours $$, '42501', null, 'a visitor cannot read the tours');
select throws_ok($$ select public.admin_tour_results() $$, '42501', null, 'nor the results');
reset role;

-- ---------------------------------------------------------------- an advisor
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000007a1","role":"authenticated"}';
select lives_ok($$ insert into public.hub_tours (user_id, tour, status, last_step) values ('00000000-0000-0000-0000-0000000007a1', 'hub.home', 'finished', 'bell'), ('00000000-0000-0000-0000-0000000007a1', 'hub.quotes', 'skipped', 'quote-views') $$, 'what they saw is kept');
select throws_ok($$ insert into public.hub_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000007a2', 'hub.home') $$, '42501', null, 'not for someone else');
select throws_ok($$ insert into public.hub_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000007a1', 'anything') $$, '23514', null, 'a name that is not a tour is refused');
select throws_ok($$ update public.hub_tours set status = 'seen' $$, '23514', null, 'and a state that does not exist');
select throws_ok($$ update public.hub_tours set last_step = 'A step with <b>text</b>' $$, '23514', null, 'and a step that is not a name');
select throws_ok($$ select public.admin_tour_results() $$, '42501', null, 'an advisor does not read the results');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000007a2","role":"authenticated"}';
select is((select count(*)::int from public.hub_tours), 0, 'another advisor sees none of it');
update public.hub_tours set status = 'started';
delete from public.hub_tours;
select lives_ok($$ insert into public.hub_tours (user_id, tour, status, last_step) values ('00000000-0000-0000-0000-0000000007a2', 'hub.home', 'started', 'home-modules') $$, 'and keeps their own');
reset role;
select is((select string_agg(status, ',' order by tour) from public.hub_tours where user_id = '00000000-0000-0000-0000-0000000007a1'), 'finished,skipped', 'nobody else could change or delete theirs');

-- A test account, the team's own address, and a team member who saw both sides' names.
insert into public.hub_tours (user_id, tour, status, last_step) values
  ('00000000-0000-0000-0000-0000000007a3', 'hub.home', 'finished', 'bell'),
  ('00000000-0000-0000-0000-0000000007a4', 'hub.home', 'finished', 'bell'),
  ('00000000-0000-0000-0000-0000000007a6', 'hub.home', 'finished', 'bell'),
  ('00000000-0000-0000-0000-0000000007a6', 'admin.quote', 'skipped', 'quote-main');

-- ---------------------------------------------------------------- the results
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000007a6","role":"authenticated"}';
select throws_ok($$ select public.admin_tour_results() $$, '42501', null, 'a role without the overview does not read them');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000007a5","role":"authenticated"}';
create temp view home as select t.* from jsonb_to_recordset(public.admin_tour_results() -> 'tours') as t(tour text, started int, finished int, skipped int, unfinished int, stop text, stop_count int);
select is((select started from home where tour = 'hub.home'), 2, 'two advisors started Home: no test account, no address of ours, no staff');
select is((select finished from home where tour = 'hub.home'), 1, 'one finished it');
select is((select unfinished from home where tour = 'hub.home'), 1, 'one left it halfway');
select is((select stop || ' ' || stop_count from home where tour = 'hub.home'), 'home-modules 1', 'and this is where');
select is((select skipped from home where tour = 'hub.quotes'), 1, 'one skipped Quotes');
select is((select started from home where tour = 'admin.quote'), 1, 'the team is counted in its own tours');
select is(public.admin_tour_results() -> 'first_steps' ->> 'advisors', '2', 'the first steps are out of the real advisors');
select is(public.admin_tour_results() -> 'first_steps' ->> 'masterclass', '1', 'one opened a masterclass');
select is(public.admin_tour_results() -> 'first_steps' ->> 'quote', '0', 'nobody asked for a quote yet');
reset role;

-- ---------------------------------------------------------------- the account goes
delete from auth.users where id = '00000000-0000-0000-0000-0000000007a1';
select is((select count(*)::int from public.hub_tours where user_id = '00000000-0000-0000-0000-0000000007a1'), 0, 'what they saw goes with their account');

select * from finish();
rollback;
