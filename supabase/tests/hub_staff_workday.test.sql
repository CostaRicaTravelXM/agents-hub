-- pgTAP suite for the staff workday: who reads and changes saved replies, and that a choice belongs to one person.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000006a1', 'w-ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000006a2', 'w-sam@test.dev', now(), '{"first_name":"Sam","last_name":"Answers"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000006a3', 'w-vic@test.dev', now(), '{"first_name":"Vic","last_name":"Viewer"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000006a4', 'w-eli@test.dev', now(), '{"first_name":"Eli","last_name":"Editor"}', 'authenticated', 'authenticated');
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000006b1', 'Workday test: answers', '{"quotes": ["read", "update"]}'),
  ('00000000-0000-0000-0000-0000000006b2', 'Workday test: looks', '{"quotes": ["read"]}'),
  ('00000000-0000-0000-0000-0000000006b3', 'Workday test: offers', '{"offers": ["read", "create", "update", "delete"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000006b1' where id = '00000000-0000-0000-0000-0000000006a2';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000006b2' where id = '00000000-0000-0000-0000-0000000006a3';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000006b3' where id = '00000000-0000-0000-0000-0000000006a4';
delete from public.hub_saved_replies;

-- ---------------------------------------------------------------- nobody signed in
set local role anon;
select throws_ok($$ select count(*) from public.hub_saved_replies $$, '42501', null, 'a visitor cannot read the saved replies');
select throws_ok($$ select count(*) from public.hub_staff_prefs $$, '42501', null, 'nor what the team chose');
reset role;

-- ---------------------------------------------------------------- someone who answers quotes
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000006a2","role":"authenticated"}';
select lives_ok($$ insert into public.hub_saved_replies (id, title, body) values ('00000000-0000-0000-0000-0000000006c1', 'Thanks', 'Hi [Advisor''s first name], thank you.') $$, 'who answers quotes adds a reply');
select lives_ok($$ update public.hub_saved_replies set title = 'Thank you' $$, 'and changes it');
select is((select title from public.hub_saved_replies), 'Thank you', 'the change is kept');
select throws_ok($$ insert into public.hub_saved_replies (title, body) values ('Empty', '   ') $$, '23514', null, 'an empty reply is refused');
select throws_ok($$ insert into public.hub_saved_replies (title, body) values (' x ', 'Text') $$, '23514', null, 'and one without a real name');
select throws_ok($$ insert into public.hub_saved_replies (title, body) values ('Long', repeat('a', 3001)) $$, '23514', null, 'and one that is too long');

select lives_ok($$ insert into public.hub_staff_prefs (user_id, quotes_view) values ('00000000-0000-0000-0000-0000000006a2', 'list') $$, 'a choice is kept');
select is((select quotes_scope from public.hub_staff_prefs), 'mine', 'the rest starts with their own requests');
select is((select menu from public.hub_staff_prefs), 'simple', 'and with the short menu');
select throws_ok($$ update public.hub_staff_prefs set quotes_view = 'calendar' $$, '23514', null, 'a view that does not exist is refused');
select throws_ok($$ insert into public.hub_staff_prefs (user_id) values ('00000000-0000-0000-0000-0000000006a3') $$, '42501', null, 'nobody chooses for a colleague');

-- ---------------------------------------------------------------- someone who only looks at quotes
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000006a3","role":"authenticated"}';
select is((select count(*)::int from public.hub_saved_replies), 1, 'who may view quotes reads the replies');
select throws_ok($$ insert into public.hub_saved_replies (title, body) values ('Mine', 'Text') $$, '42501', null, 'but adds none');
update public.hub_saved_replies set title = 'Changed';
delete from public.hub_saved_replies;
select is((select title from public.hub_saved_replies), 'Thank you', 'and changes or removes none');
select is((select count(*)::int from public.hub_staff_prefs), 0, 'a colleague''s choice is not theirs to read');
update public.hub_staff_prefs set quotes_view = 'board';
select lives_ok($$ insert into public.hub_staff_prefs (user_id, quotes_scope) values ('00000000-0000-0000-0000-0000000006a3', 'everyone') $$, 'their own is');

-- ---------------------------------------------------------------- the team without quotes, and advisors
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000006a4","role":"authenticated"}';
select is((select count(*)::int from public.hub_saved_replies), 0, 'a role without quotes reads no reply');
select lives_ok($$ insert into public.hub_staff_prefs (user_id, menu) values ('00000000-0000-0000-0000-0000000006a4', 'advanced') $$, 'but the menu choice is everyone''s on the team');
select lives_ok($$ update public.hub_staff_prefs set menu = 'simple' $$, 'and they change it');
select throws_ok($$ update public.hub_staff_prefs set menu = 'short' $$, '23514', null, 'a menu that does not exist is refused');
select throws_ok($$ update public.hub_staff_prefs set user_id = '00000000-0000-0000-0000-0000000006a3' $$, '42501', null, 'and a choice is never given to a colleague');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000006a1","role":"authenticated"}';
select is((select count(*)::int from public.hub_saved_replies), 0, 'an advisor reads no reply');
select throws_ok($$ insert into public.hub_saved_replies (title, body) values ('Mine', 'Text') $$, '42501', null, 'and adds none');
select throws_ok($$ insert into public.hub_staff_prefs (user_id) values ('00000000-0000-0000-0000-0000000006a1') $$, '42501', null, 'nor a choice');
reset role;

-- ---------------------------------------------------------------- a person who leaves the team
set local request.jwt.claims to '{}';
update public.profiles set role = 'agent', hub_role_id = null where id = '00000000-0000-0000-0000-0000000006a4';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000006a4","role":"authenticated"}';
select throws_ok($$ update public.hub_staff_prefs set menu = 'advanced' $$, '42501', null, 'changes no choice any more');
reset role;

select is((select quotes_view from public.hub_staff_prefs where user_id = '00000000-0000-0000-0000-0000000006a2'), 'list', 'nobody changed the first person''s choice');
delete from auth.users where id = '00000000-0000-0000-0000-0000000006a2';
select is((select count(*)::int from public.hub_staff_prefs where user_id = '00000000-0000-0000-0000-0000000006a2'), 0, 'it goes with the account');

select * from finish();
rollback;
