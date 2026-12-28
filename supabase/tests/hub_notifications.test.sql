-- pgTAP suite for the bell, the email queue and "send to everyone".
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'n-ana@test.dev', now(), '{"first_name":"Ana","last_name":"One"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'n-ben@test.dev', now(), '{"first_name":"Ben","last_name":"Two"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'n-sam@test.dev', now(), '{"first_name":"Sam","last_name":"Admin"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'n-cam@test.dev', now(), '{"first_name":"Cam","last_name":"Content"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000e3';
update public.profiles set role = 'content_manager' where id = '00000000-0000-0000-0000-0000000000e4';
insert into public.groups (id, name) values ('00000000-0000-0000-0000-0000000000a7', 'Notify test group');
insert into public.group_members (group_id, user_id) values ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000e2');
-- Only this suite's advisors exist for the counts below.
delete from public.hub_email_outbox;
delete from public.hub_notifications;
update public.profiles set role = 'content_manager' where role = 'agent' and id not in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');

select public.hub_notify('00000000-0000-0000-0000-0000000000e1', 'system', 'For Ana', 'Hello Ana', '/dashboard');
select public.hub_notify('00000000-0000-0000-0000-0000000000e2', 'system', 'For Ben', 'Hello Ben', '/dashboard', true);
select is((select count(*)::int from public.hub_email_outbox), 1, 'an email is queued only when asked for');

-- ---------------------------------------------------------------- an advisor and the bell
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is((select string_agg(title, ',') from public.hub_notifications), 'For Ana', 'an advisor reads only their own notifications');
select throws_ok($$ update public.hub_notifications set title = 'Changed' $$, '42501', null, 'and cannot rewrite them');
select throws_ok($$ select count(*) from public.hub_email_outbox $$, '42501', null, 'the email queue is not readable');
select throws_ok($$ select unsubscribe_token from public.hub_notification_prefs $$, '42501', null, 'nor the unsubscribe tokens');
select throws_ok(
  $$ select public.send_hub_broadcast('To everyone', 'Not allowed', null, 'all', '{}', true) $$, '42501', null, 'an advisor cannot send to everyone');
select is(public.mark_hub_notifications_read(), 1, 'marking all read touches only their own');
select is(public.count_hub_broadcast_recipients('all', '{}'), 0, 'and they cannot count recipients');
select ok(not public.set_hub_announcement_emails(false), 'the advisor turns announcement emails off');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select throws_ok(
  $$ select public.send_hub_broadcast('To everyone', 'Not allowed', null, 'all', '{}', true) $$, '42501', null, 'the content manager role does not send to everyone by default');

-- ---------------------------------------------------------------- send to everyone
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}';
select is(public.count_hub_broadcast_recipients('all', '{}'), 2, 'the admin sees how many advisors a send reaches');
select is(public.count_hub_broadcast_recipients('groups', array['00000000-0000-0000-0000-0000000000a7']::uuid[]), 1, 'or how many in a group');
select throws_ok(
  $$ select public.send_hub_broadcast('Group news', 'No group chosen', null, 'groups', '{}', false) $$, 'P0001', null, 'a group send needs a group');
select throws_ok(
  $$ select public.send_hub_broadcast('Bad link', 'Body', 'javascript:alert(1)', 'all', '{}', false) $$, '23514', null, 'a link must be a Hub page or https');
select is((public.send_hub_broadcast('New FAM trip', 'Dates are open.', '/fam-trips', 'all', '{}', false)).recipient_count, 2, 'Hub only: every advisor gets it in the bell');

reset role;
select is((select count(*)::int from public.hub_email_outbox where kind = 'announcement'), 0, 'and no email is queued');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}';
select is(
  (select recipient_count || '/' || email_count from public.send_hub_broadcast('Green season offer', 'Open now.', '/offers', 'all', '{}', true)),
  '2/1', 'Hub and email: everyone gets the bell, and the email skips who turned it off');
select is((public.send_hub_broadcast('Only the group', 'For you.', null, 'groups', array['00000000-0000-0000-0000-0000000000a7']::uuid[], true)).recipient_count, 1, 'a group send reaches only its members');

reset role;
select is((select string_agg(to_email, ',' order by id) from public.hub_email_outbox where kind = 'announcement'), 'n-ben@test.dev,n-ben@test.dev', 'announcement emails went only to the advisor who wants them');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000e3'), 0, 'the team is not a recipient');

-- ---------------------------------------------------------------- sign-ups that never confirmed their email
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e5', 'n-bot@test.dev', null, '{"first_name":"Never","last_name":"Confirmed"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e6', 'n-made@test.dev', null, '{"first_name":"Made","last_name":"Byteam","staff_invite":"true"}', 'authenticated', 'authenticated');
insert into public.group_members (group_id, user_id) values ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000e5');
-- A role that sends announcements and may not look at people gets the same answer.
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-0000000000b9', 'pgTAP announcer', '{"notifications":["read","create"]}');
update public.profiles set hub_role_id = '00000000-0000-0000-0000-0000000000b9' where id = '00000000-0000-0000-0000-0000000000e4';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select is(public.count_hub_broadcast_recipients('all', '{}'), 3, 'a sign-up that never confirmed its email is not counted; an account the team made is');
select is(public.count_hub_broadcast_recipients('groups', array['00000000-0000-0000-0000-0000000000a7']::uuid[]), 1, 'nor is it counted in a group');
select is((public.send_hub_broadcast('Confirmed only', 'News.', null, 'all', '{}', false)).recipient_count, 3, 'a send reaches exactly the ones that were counted');
select throws_ok($$ select public.hub_broadcast_recipients('all', '{}') $$, '42501', null, 'the list of accounts itself is for the database only');
reset role;
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000e5'), 0, 'and nothing is written for the unconfirmed one');
delete from public.hub_broadcasts where title = 'Confirmed only';

-- ---------------------------------------------------------------- sent list
update public.hub_notifications set read_at = now()
where user_id = (select user_id from public.hub_notifications where broadcast_id = (select id from public.hub_broadcasts where title = 'New FAM trip') order by user_id limit 1)
  and broadcast_id = (select id from public.hub_broadcasts where title = 'New FAM trip');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}';
select is((select recipient_count || '/' || read_count from public.hub_broadcast_list where title = 'New FAM trip'), '2/1', 'the sent list says how many advisors read each one');
select is((select count(*)::int from public.hub_broadcast_list where title ilike '%offer%'), 1, 'and can be searched');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is((select count(*)::int from public.hub_broadcast_list) + public.hub_broadcast_read_count((select id from public.hub_broadcasts limit 1)), 0, 'an advisor sees neither the sent list nor its read counts');
reset role;

-- ---------------------------------------------------------------- the queue
select is((select count(*)::int from public.claim_hub_email_outbox(10)), 3, 'the server takes the waiting emails');
select is((select count(*)::int from public.claim_hub_email_outbox(10)), 0, 'and nobody takes them twice');

select * from finish();
rollback;
