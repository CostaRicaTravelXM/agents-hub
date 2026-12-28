-- pgTAP suite for the Home banner clicks: who may count a click, whose it is, and who reads the counts.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000005a1', 'c-ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005a2', 'c-sam@test.dev', now(), '{"first_name":"Sam","last_name":"Admin"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005a4', 'c-vic@test.dev', now(), '{"first_name":"Vic","last_name":"Viewer"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005a5', 'c-eli@test.dev', now(), '{"first_name":"Eli","last_name":"Editor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005a6', 'c-ben@test.dev', now(), '{"first_name":"Ben","last_name":"Advisor"}', 'authenticated', 'authenticated');
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000005b1', 'Clicks test: Home view only', '{"home": ["read"]}'),
  ('00000000-0000-0000-0000-0000000005b2', 'Clicks test: offers only', '{"offers": ["read", "create", "update", "delete"]}');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000005a2';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000005b1' where id = '00000000-0000-0000-0000-0000000005a4';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000005b2' where id = '00000000-0000-0000-0000-0000000005a5';

-- This suite starts from its own Home and no clicks, whatever the database holds.
delete from public.hub_home_banner_clicks;
delete from public.hub_home_settings;

-- ---------------------------------------------------------------- nobody signed in
set local role anon;
select throws_ok($$ select count(*) from public.hub_home_banner_clicks $$, '42501', null, 'a visitor who is not signed in cannot read the clicks');
select throws_ok(
  $$ select public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg') $$, '42501', null, 'nor count one');
reset role;

-- ---------------------------------------------------------------- an advisor, before Home has any banner
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated"}';
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg'), false, 'with no Home settings there is nothing to click');
reset role;

insert into public.hub_home_settings (id, top_banner, right_banner) values (true,
  '{"seconds": 6, "slides": [
     {"image_key": "images/home/0a1b2c3d-one.jpg", "link": "/offers", "until": null},
     {"image_key": "images/home/0a1b2c3d-two.jpg", "link": null, "until": null},
     "junk"]}',
  '{"image_key": "images/home/0a1b2c3d-side.jpg", "link": "https://travelxm.com/green-season"}');

-- ---------------------------------------------------------------- the advisor clicks
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated"}';
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg'), true, 'an advisor''s click on a slide that is a link is counted');
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg'), false, 'a double click counts once');
select is(public.record_home_banner_click('right', 'images/home/0a1b2c3d-side.jpg'), true, 'so is a click on the right banner');
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-two.jpg'), false, 'a slide with no link has nothing to count');
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-gone.jpg'), false, 'nor a picture that is not on Home');
select is(public.record_home_banner_click('right', 'images/home/0a1b2c3d-one.jpg'), false, 'nor a slide''s picture asked for as the right banner');
select is(public.record_home_banner_click('left', 'images/home/0a1b2c3d-one.jpg'), false, 'nor a banner that does not exist');
select is(public.record_home_banner_click(null, null), false, 'nor nothing at all');

-- The advisor never touches the rows: no reading, and no writing for themselves or anyone else.
select is((select count(*)::int from public.hub_home_banner_clicks), 0, 'an advisor cannot read the clicks');
select is((select count(*)::int from public.hub_home_banner_click_counts()), 0, 'nor the counts');
select throws_ok(
  $$ insert into public.hub_home_banner_clicks (slot, image_key, link, user_id)
     values ('top', 'images/home/0a1b2c3d-one.jpg', '/offers', '00000000-0000-0000-0000-0000000005a1') $$,
  '42501', null, 'an advisor cannot write a click directly');
select throws_ok(
  $$ insert into public.hub_home_banner_clicks (slot, image_key, link, user_id)
     values ('top', 'images/home/0a1b2c3d-one.jpg', '/offers', '00000000-0000-0000-0000-0000000005a6') $$,
  '42501', null, 'nor one in another advisor''s name');
select throws_ok($$ update public.hub_home_banner_clicks set link = '/elsewhere' $$, '42501', null, 'nor change one');
select throws_ok($$ delete from public.hub_home_banner_clicks $$, '42501', null, 'nor delete one');

-- A second advisor's click is their own.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a6","role":"authenticated"}';
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg'), true, 'another advisor''s click on the same slide is counted too');
reset role;
select results_eq(
  $$ select slot, image_key, link, user_id from public.hub_home_banner_clicks order by id $$,
  $$ values
       ('top', 'images/home/0a1b2c3d-one.jpg', '/offers', '00000000-0000-0000-0000-0000000005a1'::uuid),
       ('right', 'images/home/0a1b2c3d-side.jpg', 'https://travelxm.com/green-season', '00000000-0000-0000-0000-0000000005a1'::uuid),
       ('top', 'images/home/0a1b2c3d-one.jpg', '/offers', '00000000-0000-0000-0000-0000000005a6'::uuid) $$,
  'each click is stored for whoever is signed in, with the link Home holds, not one sent by the browser');

-- ---------------------------------------------------------------- the team
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a4","role":"authenticated"}';
select results_eq(
  $$ select slot, image_key, clicks::int from public.hub_home_banner_click_counts() order by slot, image_key $$,
  $$ values ('right', 'images/home/0a1b2c3d-side.jpg', 1), ('top', 'images/home/0a1b2c3d-one.jpg', 2) $$,
  'a role that can view Home in Admin reads the counts');
select is(public.record_home_banner_click('right', 'images/home/0a1b2c3d-side.jpg'), false, 'the team looking at Home is not counted');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a5","role":"authenticated"}';
select is((select count(*)::int from public.hub_home_banner_clicks), 0, 'a role without the Home area reads no clicks');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a2","role":"authenticated"}';
select is((select count(*)::int from public.hub_home_banner_clicks), 3, 'an admin reads them all');
reset role;

-- ---------------------------------------------------------------- a Home stored before the carousel
update public.hub_home_settings set top_banner = '{"image_key": "images/home/0a1b2c3d-one.jpg", "alt": "", "link": "/offers", "focal": "center", "enabled": true}';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000005a6","role":"authenticated"}';
select is(public.record_home_banner_click('top', 'images/home/0a1b2c3d-one.jpg'), false, 'an old stored shape is not counted, and nothing fails');
reset role;

select * from finish();
rollback;
