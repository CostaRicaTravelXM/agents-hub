-- pgTAP suite for Home settings: who reads the one row and who may change it.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000004a1', 'h-ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004a2', 'h-sam@test.dev', now(), '{"first_name":"Sam","last_name":"Admin"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004a3', 'h-cam@test.dev', now(), '{"first_name":"Cam","last_name":"Content"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004a4', 'h-vic@test.dev', now(), '{"first_name":"Vic","last_name":"Viewer"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004a5', 'h-eli@test.dev', now(), '{"first_name":"Eli","last_name":"Editor"}', 'authenticated', 'authenticated');
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000004b1', 'Home test: view only', '{"home": ["read"]}'),
  ('00000000-0000-0000-0000-0000000004b2', 'Home test: offers only', '{"offers": ["read", "create", "update", "delete"]}');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000004a2';
update public.profiles set role = 'content_manager' where id = '00000000-0000-0000-0000-0000000004a3';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000004b1' where id = '00000000-0000-0000-0000-0000000004a4';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000004b2' where id = '00000000-0000-0000-0000-0000000004a5';
-- This suite starts from "nobody has changed Home yet", whatever the database holds.
delete from public.hub_home_settings;

select ok(
  (select permissions -> 'home' ?& array['read', 'update'] from public.hub_roles where system_key = 'content_manager'),
  'the content team looks after Home out of the box');

-- ---------------------------------------------------------------- nobody signed in
set local role anon;
select throws_ok($$ select count(*) from public.hub_home_settings $$, '42501', null, 'a visitor who is not signed in cannot read the settings');
reset role;

-- ---------------------------------------------------------------- an advisor
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a1","role":"authenticated"}';
select is((select count(*)::int from public.hub_home_settings), 0, 'with no row yet an advisor reads nothing, and nothing fails');
select throws_ok(
  $$ insert into public.hub_home_settings (layout) values ('{"sections": []}') $$, '42501', null, 'an advisor cannot create the settings');

-- ---------------------------------------------------------------- the content team creates the row
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a3","role":"authenticated"}';
select lives_ok(
  $$ insert into public.hub_home_settings (id, top_banner, updated_by)
     values (true, '{"image_key": "images/home/0a1b2c3d-top.jpg", "enabled": true}', '00000000-0000-0000-0000-0000000004a1') $$,
  'the content manager saves a banner');
select is(
  (select updated_by from public.hub_home_settings), '00000000-0000-0000-0000-0000000004a3'::uuid,
  'who changed it is recorded from the session, not from what was sent');
select throws_ok(
  $$ insert into public.hub_home_settings (id) values (false) $$, '23505', null, 'there is only ever one row');
select throws_ok(
  $$ update public.hub_home_settings set layout = '[]'::jsonb $$, '23514', null, 'the layout must be an object');

-- ---------------------------------------------------------------- the advisor again
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a1","role":"authenticated"}';
select is(
  (select top_banner ->> 'image_key' from public.hub_home_settings), 'images/home/0a1b2c3d-top.jpg', 'every signed-in advisor reads the settings');
update public.hub_home_settings set right_banner = '{"enabled": true}';
select is((select right_banner from public.hub_home_settings), '{}'::jsonb, 'an advisor cannot change them');
delete from public.hub_home_settings;
select is((select count(*)::int from public.hub_home_settings), 1, 'nor delete them');

-- ---------------------------------------------------------------- custom roles
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a4","role":"authenticated"}';
select is((select count(*)::int from public.hub_home_settings), 1, 'a role that can only view Home reads the settings');
update public.hub_home_settings set right_banner = '{"enabled": true}';
select is((select right_banner from public.hub_home_settings), '{}'::jsonb, 'but cannot change them');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a5","role":"authenticated"}';
update public.hub_home_settings set right_banner = '{"enabled": true}';
select is((select right_banner from public.hub_home_settings), '{}'::jsonb, 'a role without the Home area cannot change them either');

-- ---------------------------------------------------------------- an admin
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000004a2","role":"authenticated"}';
select lives_ok(
  $$ update public.hub_home_settings set layout = '{"sections": [{"id": "offers", "visible": true}]}' $$, 'an admin changes the layout');
select is((select layout -> 'sections' -> 0 ->> 'id' from public.hub_home_settings), 'offers', 'and it is stored');
select is(
  (select updated_by from public.hub_home_settings), '00000000-0000-0000-0000-0000000004a2'::uuid, 'the record now names the admin');
select ok((select updated_at >= now() - interval '1 minute' from public.hub_home_settings), 'and when');
delete from public.hub_home_settings;
select is((select count(*)::int from public.hub_home_settings), 1, 'not even an admin deletes the row from the app');

select * from finish();
rollback;
