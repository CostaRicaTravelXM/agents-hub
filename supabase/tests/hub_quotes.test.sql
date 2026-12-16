-- pgTAP suite for quote requests and the notifications they send.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

-- Start from no requests, so rows left by other local runs do not change the counts.
-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'ben@test.dev', now(), '{"first_name":"Ben","last_name":"Other"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'uma@test.dev', now(), '{"first_name":"Uma","last_name":"Unverified"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d4', 'sam@test.dev', now(), '{"first_name":"Sam","last_name":"Staff"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d5', 'lib@test.dev', now(), '{"first_name":"Lib","last_name":"Librarian"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000d4';
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-0000000000b1', 'Librarian (test)', '{"books": ["read"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000b1' where id = '00000000-0000-0000-0000-0000000000d5';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000d1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000d2', '{}'::jsonb, 'crm');
-- Only this suite's rows are counted below.
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- ---------------------------------------------------------------- only a verified advisor raises a request
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d3","role":"authenticated"}';
select throws_ok(
  $$ select public.create_hub_quote('{"title":"Family trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000aaa3') $$,
  '42501', null, 'an advisor without a completed profile cannot request a quote');
select throws_ok(
  $$ insert into public.hub_quote_requests (agent_id, client_key, title, adults) values ('00000000-0000-0000-0000-0000000000d3', gen_random_uuid(), 'Direct insert', 2) $$,
  '42501', null, 'nobody inserts a request directly');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select lives_ok(
  $$ select public.create_hub_quote('{"title":"Family trip to Arenal","adults":2,"children":2,"start_date":"2027-03-12","end_date":"2027-03-19","budget_per_person":"2500","source_kind":"offer","source_slug":"green-season","source_title":"Green season"}'::jsonb, '00000000-0000-0000-0000-00000000aaa1') $$,
  'a verified advisor requests a quote');
select set_config('test.q', (select id::text from public.hub_quote_requests), true);
select public.create_hub_quote('{"title":"Sent twice","adults":4}'::jsonb, '00000000-0000-0000-0000-00000000aaa1');
select is((select count(*)::int from public.hub_quote_requests), 1, 'the same form sent twice makes one request');
select is((select title || '/' || status::text || '/' || adults + children from public.hub_quote_requests), 'Family trip to Arenal/request/4', 'the first one stands, in stage Request');
select throws_ok(
  $$ select public.create_hub_quote('{"title":"Back in time","adults":2,"start_date":"2027-03-19","end_date":"2027-03-12"}'::jsonb, gen_random_uuid()) $$,
  '23514', null, 'an end date before the start date is refused');
select throws_ok(
  $$ update public.hub_quote_requests set status = 'booked' $$, '42501', null, 'an advisor cannot change the stage directly');
select throws_ok(
  $$ select public.hub_quote_staff_set_status((select id from public.hub_quote_requests), 'booked') $$, '42501', null, 'nor through the team''s function');
select throws_ok(
  $$ select public.hub_quote_send_proposal((select id from public.hub_quote_requests), 'https://example.com/q') $$, '42501', null, 'nor send a quote');
select throws_ok(
  $$ select public.hub_quote_advisor_action((select id from public.hub_quote_requests), 'accept') $$, 'P0001', null, 'there is nothing to accept before a quote is sent');
select throws_ok(
  $$ select public.claim_hub_quote_sync((select id from public.hub_quote_requests)) $$, '42501', null, 'the Zoho lease is server only');
select throws_ok(
  $$ select public.hub_notify('00000000-0000-0000-0000-0000000000d2', 'system', 'Hi', 'Spam', '/x', true) $$, '42501', null, 'nobody writes a notification from the browser');
select lives_ok(
  $$ select public.hub_quote_post_message((select id from public.hub_quote_requests), 'Can we add a volcano hike?') $$, 'the advisor writes a message');

-- another advisor sees none of it
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 0, 'another advisor does not see the request');
select is((select count(*)::int from public.hub_quote_messages), 0, 'nor its messages');
select is((select count(*)::int from public.hub_notifications), 0, 'nor anyone else''s notifications');
select throws_ok(
  $$ select public.hub_quote_post_message(current_setting('test.q')::bigint, 'Let me in') $$, 'P0002', null, 'and cannot write in it');
select throws_ok(
  $$ select public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'cancel') $$, 'P0002', null, 'or cancel it');

-- a team member whose role has no Quotes permission
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d5","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 0, 'a role without Quotes does not see requests');
select throws_ok(
  $$ select public.hub_quote_staff_set_status(current_setting('test.q')::bigint, 'booked') $$, '42501', null, 'and cannot change a stage');

-- ---------------------------------------------------------------- notifications so far
reset role;
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000d4' and kind = 'quote'), 2, 'the team got the new request and the message in the bell');
select is((select count(*)::int from public.hub_email_outbox where to_email = 'sam@test.dev'), 0, 'but not by email: that goes to the shared mailboxes');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000d5'), 0, 'a role without Quotes is not notified');
select is((select count(*)::int from public.hub_email_outbox where to_email = 'ana@test.dev'), 1, 'the advisor got the confirmation by email');
select ok((select staff_unread and not agent_unread from public.hub_quote_requests where id = current_setting('test.q')::bigint), 'the request waits for the team');

-- ---------------------------------------------------------------- the team answers
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 1, 'the team sees the request');
select lives_ok($$ select public.hub_quote_post_message(current_setting('test.q')::bigint, 'Yes, Arenal has a great one.') $$, 'the team replies');
select throws_ok(
  $$ select public.hub_quote_send_proposal(current_setting('test.q')::bigint, 'http://not-secure.example/q') $$, '23514', null, 'a quote link must be https');
select is((public.hub_quote_send_proposal(current_setting('test.q')::bigint, 'https://travefy.example/p/abc', 9800, '2027-01-31', 'Two rooms at Nayara.')).version, 1, 'the team sends the quote');
select is((select status::text from public.hub_quote_requests), 'quoted', 'which moves the request to Quote ready');
select ok((select stage_push_pending and agent_unread from public.hub_quote_requests), 'Zoho is owed the new stage and the advisor has something new');

reset role;
select is((select count(*)::int from public.hub_email_outbox where to_email = 'ana@test.dev' and kind = 'quote'), 3, 'the advisor is emailed the reply and the quote');
select is((select payload ->> 'body' from public.hub_email_outbox where to_email = 'ana@test.dev' order by id desc limit 1), 'Two rooms at Nayara.', 'the email carries what the team wrote');
update public.hub_quote_requests set stage_push_pending = false where id = current_setting('test.q')::bigint;

-- ---------------------------------------------------------------- the advisor acts on the quote
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_proposals), 1, 'the advisor sees the quote');
select throws_ok(
  $$ select public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'request_changes') $$, 'P0001', null, 'asking for changes needs a message');
select is((public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'request_changes', 'One room less, please.')).status::text, 'renegotiating', 'the advisor asks for changes');
select throws_ok(
  $$ select public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'accept') $$, 'P0001', null, 'and cannot accept until a new quote arrives');
select public.hub_quote_mark_read(current_setting('test.q')::bigint);
select is((select count(*)::int from public.hub_notifications where read_at is null), 0, 'opening the request marks its notifications read');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated"}';
select is((public.hub_quote_send_proposal(current_setting('test.q')::bigint, 'https://travefy.example/p/abc2', 8900)).version, 2, 'the team sends a second version');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'accept')).status::text, 'accepted', 'the advisor accepts it');
select throws_ok(
  $$ select public.hub_quote_advisor_action(current_setting('test.q')::bigint, 'cancel') $$, 'P0001', null, 'an accepted quote is not cancelled with a button');

-- ---------------------------------------------------------- a quote as a PDF
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated"}';
select throws_ok(
  $$ select public.hub_quote_send_proposal(current_setting('test.q')::bigint) $$, 'P0001', null, 'a quote needs a link or a PDF');
select throws_ok(
  $$ select public.hub_quote_send_proposal(current_setting('test.q')::bigint, p_file_path => 'documents/offers/abc.pdf', p_file_name => 'abc.pdf') $$, '23514', null, 'a quote PDF must be in the quotes folder');
select is(
  (select version || ' ' || provider || ' ' || file_name || ' ' || file_size from public.hub_quote_send_proposal(current_setting('test.q')::bigint, p_file_path => 'quotes/q1/0a1b2c3d-quote.pdf', p_file_name => 'Quote.pdf', p_file_size => 2048, p_total_price => 8700)),
  '3 file Quote.pdf 2048', 'the team sends the quote as a PDF');

-- ---------------------------------------------------------------- the list
select is((select advisor_email from public.hub_quote_list where id = current_setting('test.q')::bigint), 'ana@test.dev', 'the team list shows each request with its advisor');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_list), 1, 'through the list an advisor still sees only their own');
select is((select count(*)::int from public.hub_quote_proposals where file_path is not null), 1, 'and can open their PDF');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_list) + (select count(*)::int from public.hub_quote_proposals), 0, 'another advisor sees neither the request nor its PDF');

-- ---------------------------------------------------------------- Zoho
reset role;
select ok((select stage_push_pending from public.hub_quote_requests where id = current_setting('test.q')::bigint), 'the acceptance is owed to Zoho');
select ok(not public.hub_quote_apply_crm_stage(current_setting('test.q')::bigint, 'request'), 'a stage read from Zoho never undoes a change still on its way there');
update public.hub_quote_requests set stage_push_pending = false;
select ok(public.hub_quote_apply_crm_stage(current_setting('test.q')::bigint, 'deposit_paid'), 'a stage changed in Zoho is taken');
select is((select subject from public.hub_email_outbox where to_email = 'ana@test.dev' order by id desc limit 1), 'Your quote request is now: Deposit received · Request #' || current_setting('test.q'), 'and the advisor is emailed about it');
select is((select count(*)::int from public.claim_hub_quote_sync(current_setting('test.q')::bigint)) + (select count(*)::int from public.claim_hub_quote_sync(current_setting('test.q')::bigint)), 1, 'one sync at a time');

select * from finish();
rollback;
