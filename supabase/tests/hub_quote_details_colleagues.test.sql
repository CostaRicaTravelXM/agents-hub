-- pgTAP suite for 20261223000010_hub_quote_details_colleagues.sql: the optional
-- details of a request, and people in copy (who may add them, which emails they
-- get, and that their link only reads).
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(99);

-- Everything here is rolled back at the end.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'dana@test.dev', now(), '{"first_name":"Dana","last_name":"Details","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'otto@test.dev', now(), '{"first_name":"Otto","last_name":"Other","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'una@test.dev', now(), '{"first_name":"Una","last_name":"Unverified","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f5', 'vera@test.dev', now(), '{"first_name":"Vera","last_name":"Viewer"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000f1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000f2', '{}'::jsonb, 'crm');
insert into public.hub_profile_emails (user_id, email) values ('00000000-0000-0000-0000-0000000000f1', 'dana.home@test.dev');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- ================================================================ C9: the new answers
select has_column('public', 'hub_quote_requests', 'trip_kind', 'kind of trip');
select has_column('public', 'hub_quote_requests', 'nights', 'nights');
select has_column('public', 'hub_quote_requests', 'arrival_airport', 'arrival airport');
select has_column('public', 'hub_quote_requests', 'children_ages', 'children''s ages');
select has_column('public', 'hub_quote_requests', 'rooming', 'rooming');
select has_column('public', 'hub_quote_requests', 'activity_level', 'activity level');
select has_column('public', 'hub_quote_requests', 'budget_includes_flights', 'flights in the budget');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select set_config('test.q1', (public.create_hub_quote(
  '{"title":"Full details","adults":2,"children":2,"trip_kind":"package","nights":7,"arrival_airport":"other","arrival_airport_other":" Tamarindo ","children_ages":[6,15],"rooming":"2 adults in one room, 2 kids in another","activity_level":"moderate","budget_includes_flights":"no"}'::jsonb,
  '00000000-0000-0000-0000-00000000fa01')).id::text, true);
select set_config('test.q0', (public.create_hub_quote('{"title":"As before","adults":2,"notes":"In May"}'::jsonb, '00000000-0000-0000-0000-00000000fa02')).id::text, true);
select is((public.create_hub_quote('{"title":"Full details","adults":2,"trip_kind":"villa"}'::jsonb, '00000000-0000-0000-0000-00000000fa01')).trip_kind, 'package',
  'the same form sent twice: the first one stands, with its answers');
select throws_ok($$ select public.create_hub_quote('{"title":"Bad kind","adults":2,"trip_kind":"cruise"}'::jsonb, '00000000-0000-0000-0000-00000000fa03') $$, '23514', null, 'a kind of trip that is not on the list is refused');
select throws_ok($$ select public.create_hub_quote('{"title":"Bad age","adults":2,"children":1,"children_ages":[18]}'::jsonb, '00000000-0000-0000-0000-00000000fa04') $$, '23514', null, 'an age over 17 is refused');
select throws_ok($$ select public.create_hub_quote('{"title":"Bad nights","adults":2,"nights":0}'::jsonb, '00000000-0000-0000-0000-00000000fa05') $$, '23514', null, 'zero nights is refused');
select throws_ok($$ select public.hub_quote_apply_details(1, '{}'::jsonb) $$, '42501', null, 'the details cannot be rewritten from outside');
reset role;

select ok((select trip_kind = 'package' and nights = 7 and arrival_airport = 'other' and arrival_airport_other = 'Tamarindo' and children_ages = '{6,15}'::int[]
                  and rooming = '2 adults in one room, 2 kids in another' and activity_level = 'moderate' and budget_includes_flights = 'no'
           from public.hub_quote_requests where id = current_setting('test.q1')::bigint), 'the advisor''s form stores every new answer');
select ok((select trip_kind is null and nights is null and arrival_airport is null and arrival_airport_other is null and children_ages is null
                  and rooming is null and activity_level is null and budget_includes_flights is null and notes = 'In May'
           from public.hub_quote_requests where id = current_setting('test.q0')::bigint), 'a request without them is stored as before, with all of them empty');
select is((select count(*)::int from public.hub_quote_requests where agent_id = '00000000-0000-0000-0000-0000000000f1'), 2, 'nothing was kept from the refused tries');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select set_config('test.q2', (public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000f3',
  '{"title":"By email","adults":2,"children":1,"notes":"July","trip_kind":"villa","nights":5,"arrival_airport":"LIR","arrival_airport_other":"ignored","children_ages":[0],"activity_level":"easy","budget_includes_flights":"unsure"}'::jsonb,
  '00000000-0000-0000-0000-00000000fa06')).id::text, true);
reset role;
select ok((select trip_kind = 'villa' and nights = 5 and arrival_airport = 'LIR' and arrival_airport_other is null and children_ages = '{0}'::int[] and activity_level = 'easy'
                  and budget_includes_flights = 'unsure' and staff_created
           from public.hub_quote_requests where id = current_setting('test.q2')::bigint), 'the team''s form stores them too; another airport''s name is kept only with "other"');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- ================================================================ C6: who may put people in copy
select has_table('public', 'hub_quote_colleagues', 'people in copy have a table');
select has_column('public', 'hub_quote_access_tokens', 'colleague_id', 'a link can belong to a person in copy');

-- The advisor the request belongs to.
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select set_config('test.c1', public.hub_quote_colleague_add(current_setting('test.q1')::bigint, '  Olive@Agency.dev ', ' Olive Owner ')::text, true);
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'not an address') $$, 'P0001', 'That does not look like an email address. Check it and try again.', 'not an address: refused');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'DANA@test.dev') $$, 'P0001', 'That is your own address. You already get every email about this quote.', 'the advisor''s own address: refused');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'dana.home@test.dev') $$, 'P0001', 'That is your own address. You already get every email about this quote.', 'the advisor''s second address: refused');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'olive@agency.dev') $$, 'P0001', 'That address is already in copy on this quote.', 'a repeat: refused');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'a@agency.dev', repeat('x', 81)) $$, 'P0001', null, 'a name that is too long: refused');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q2')::bigint, 'spy@agency.dev') $$, 'P0002', null, 'an advisor cannot add anyone to another advisor''s request');
select throws_ok($$ insert into public.hub_quote_colleagues (quote_id, email) values (current_setting('test.q1')::bigint, 'direct@agency.dev') $$, '42501', null, 'nobody writes the table directly');
select throws_ok($$ update public.hub_quote_colleagues set email = 'x@y.dev' $$, '42501', null, 'nor changes a row');
select throws_ok($$ delete from public.hub_quote_colleagues $$, '42501', null, 'nor deletes one');
select throws_ok($$ select stop_token from public.hub_quote_colleagues $$, '42501', null, 'the stop token is never readable from a browser');
select is((select count(*)::int from public.hub_quote_colleagues), 1, 'the advisor reads who is in copy on their own request');
select throws_ok($$ select public.hub_quote_colleague_stop(gen_random_uuid()) $$, '42501', null, 'the stop function is for the server only');
select throws_ok($$ select public.hub_quote_issue_colleague_access(1, repeat('a', 64)) $$, '42501', null, 'so is making a link');

-- Another advisor sees and does nothing.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_colleagues), 0, 'another advisor reads nobody');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'spy@agency.dev') $$, 'P0002', null, 'and cannot add to a request that is not theirs');
select throws_ok($$ select public.hub_quote_colleague_remove(current_setting('test.c1')::bigint) $$, 'P0002', null, 'nor remove from it');
-- A team account without the quotes module (a plain viewer role has none by default).
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f5","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_colleagues), 0, 'an account with no part in the request reads nobody');

-- The unverified advisor of a request the team created can add someone to it.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q2')::bigint, 'assistant@agency.dev') $$, 'the advisor of a request the team created may add a colleague, verified or not');

-- The team.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select set_config('test.c2', public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'tess@test.dev', null)::text, true);
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'dana@test.dev') $$, 'P0001', 'That is the advisor''s own address. They already get every email about this quote.', 'the team is told it is the advisor''s own address');
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'p3@agency.dev') $$, 'a third');
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'p4@agency.dev') $$, 'a fourth');
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'p5@agency.dev') $$, 'a fifth');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'p6@agency.dev') $$, 'P0001', 'Up to 5 people can be in copy on a quote. Remove one first.', 'a sixth: refused');
select is((select count(*)::int from public.hub_quote_colleagues where quote_id = current_setting('test.q1')::bigint), 5, 'the team reads everyone in copy');
reset role;

select ok((select email = 'olive@agency.dev' and name = 'Olive Owner' and not added_by_staff and added_by = '00000000-0000-0000-0000-0000000000f1' from public.hub_quote_colleagues where id = current_setting('test.c1')::bigint),
  'the row says who they are and that the advisor added them');
select ok((select added_by_staff and added_by = '00000000-0000-0000-0000-0000000000f4' from public.hub_quote_colleagues where id = current_setting('test.c2')::bigint),
  'a team member''s address is allowed, and the row says the team added it');
select is((select role::text from public.profiles where email = 'tess@test.dev'), 'admin', 'being in copy changes nothing about that person''s own account');

-- ================================================================ their emails
select is((select count(*)::int from public.hub_email_outbox where user_id is null and (payload ->> 'intro')::boolean), 6, 'each person added got one first email');
select ok((select to_email = 'olive@agency.dev' and kind = 'quote' and payload ->> 'heading' = 'You are in copy on a TravelXM quote' and dedupe_key is not null and not payload ? 'quote_access'
           from public.hub_email_outbox where (payload ->> 'colleague')::bigint = current_setting('test.c1')::bigint), 'it goes to their address, through the same queue, with a key that keeps it single');
select is(public.hub_quote_queue_colleague_email(current_setting('test.c1')::bigint), null, 'queued a second time, it is still one email');
delete from public.hub_email_outbox;

-- Every email the advisor gets about the request is copied to each person in copy.
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'Arenal has a great one.') $$, 'the team replies');
reset role;
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000f1'), 1, 'the advisor gets the reply');
select is((select count(*)::int from public.hub_email_outbox where user_id is null and payload ? 'colleague' and payload ->> 'heading' = 'TravelXM replied to your quote request'), 5, 'and so does each of the 5 people in copy');
select is((select subject from public.hub_email_outbox where (payload ->> 'colleague')::bigint = current_setting('test.c1')::bigint),
  'TravelXM replied to the quote request · Request #' || current_setting('test.q1'), 'their subject does not say "your"');
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague' and (payload ->> 'colleague')::bigint in (select id from public.hub_quote_colleagues where quote_id = current_setting('test.q2')::bigint)), 0,
  'people in copy on another request get nothing');
delete from public.hub_email_outbox;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_send_proposal(current_setting('test.q1')::bigint, 'https://travefy.test/p/9', 5000) $$, 'the team sends the quote');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague' and payload ->> 'heading' = 'Your quote is ready' and subject like 'The quote is ready%'), 5, 'quote ready: copied to each');
delete from public.hub_email_outbox;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_staff_set_status(current_setting('test.q1')::bigint, 'renegotiating') $$, 'the team changes the stage');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague'), 5, 'a stage change: copied to each');
delete from public.hub_email_outbox;

-- What is NOT copied: the team's own notices, the advisor acting, and emails that are about the advisor's link.
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'Thank you!') $$, 'the advisor writes');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague'), 0, 'the advisor''s own message emails nobody in copy');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_resend_access(current_setting('test.q2')::bigint) $$, '"Send the email again" for the advisor');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague'), 0, 'is for the advisor alone: nobody in copy is emailed again');
delete from public.hub_email_outbox;

-- ================================================================ their link: reads one request, and nothing else
select ok(public.hub_quote_issue_colleague_access(current_setting('test.c1')::bigint, repeat('c', 64)) > now() + interval '4 days', 'a link for a person in copy lasts 5 days');
select ok((select t.quote_id = current_setting('test.q1')::bigint and t.user_id = '00000000-0000-0000-0000-0000000000f1' and t.colleague_id = current_setting('test.c1')::bigint
           from public.hub_quote_access_tokens t where t.token_hash = repeat('c', 64)), 'it is tied to that one request and marked as theirs');
select is((select state from public.hub_quote_use_access(repeat('c', 64), true)), 'ok', 'it opens');
select throws_ok($$ select public.hub_quote_access_code_new((select id from public.hub_quote_access_tokens where token_hash = repeat('c', 64)), repeat('d', 64)) $$,
  '42501', 'Only the advisor can answer this quote.', 'no 6-digit code can be asked for with it');
select throws_ok($$ insert into public.hub_quote_access_codes (token_id, code_hash, expires_at) select id, repeat('d', 64), now() + interval '10 minutes' from public.hub_quote_access_tokens where token_hash = repeat('c', 64) $$,
  '42501', null, 'nor stored for it by any other way');
select is(public.hub_quote_access_code_check((select id from public.hub_quote_access_tokens where token_hash = repeat('c', 64)), repeat('d', 64)), 'expired', 'and no code ever passes for it');
select is((select count(*)::int from public.hub_quote_access_codes c join public.hub_quote_access_tokens t on t.id = c.token_id where t.colleague_id is not null), 0, 'so there is no code for any link in copy');

-- A new link replaces that person's earlier one, and nobody else's.
select ok(public.hub_quote_issue_colleague_access(current_setting('test.c2')::bigint, repeat('e', 64)) is not null, 'a second person gets a link of their own');
select ok(public.hub_quote_issue_colleague_access(current_setting('test.c1')::bigint, repeat('f', 64)) is not null, 'a new email for the first person brings a new link');
select is((select state from public.hub_quote_use_access(repeat('c', 64), false)), 'revoked', 'their earlier link stops');
select is((select state from public.hub_quote_use_access(repeat('e', 64), false)), 'ok', 'the other person''s link is untouched');

-- The advisor's own link and the colleagues' links do not touch each other (a request the team created).
select ok(public.hub_quote_issue_colleague_access((select id from public.hub_quote_colleagues where quote_id = current_setting('test.q2')::bigint), repeat('1', 64)) is not null, 'a link in copy on a request the team created');
select ok(public.hub_quote_issue_access(current_setting('test.q2')::bigint, repeat('2', 64)) is not null, 'then a new link for the advisor');
select is((select state from public.hub_quote_use_access(repeat('1', 64), false)), 'ok', 'the advisor''s new link does not switch off the link in copy');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select is(public.hub_quote_revoke_access(current_setting('test.q2')::bigint), 1, '"Switch the link off" switches off the advisor''s link only');
reset role;
select is((select state from public.hub_quote_use_access(repeat('1', 64), false)), 'ok', 'the link in copy still reads');

-- ================================================================ leaving
-- Removed by the advisor: the link stops at once and waiting emails are not sent.
select public.hub_quote_queue_colleague_email(current_setting('test.c1')::bigint, 'again');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select ok(public.hub_quote_colleague_remove(current_setting('test.c1')::bigint), 'the advisor removes a person');
select is((select count(*)::int from public.hub_quote_colleagues where quote_id = current_setting('test.q1')::bigint and removed_at is null), 4, 'they are no longer listed as in copy');
reset role;
select is((select state from public.hub_quote_use_access(repeat('f', 64), false)), 'revoked', 'their link stops at once');
select is((select status from public.hub_email_outbox where (payload ->> 'colleague')::bigint = current_setting('test.c1')::bigint), 'skipped', 'an email still waiting for them is not sent');
select is(public.hub_quote_issue_colleague_access(current_setting('test.c1')::bigint, repeat('3', 64)), null, 'and no new link can be made for them');

-- Stopped by the person: one click, and they cannot be added again.
select ok(public.hub_quote_colleague_stop((select stop_token from public.hub_quote_colleagues where id = current_setting('test.c2')::bigint)), 'a person in copy stops the emails themselves');
select ok((select removed_by = 'self' from public.hub_quote_colleagues where id = current_setting('test.c2')::bigint) and (select state = 'revoked' from public.hub_quote_use_access(repeat('e', 64), false)),
  'they are out of copy and their link stops');
delete from public.hub_email_outbox;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'tess@test.dev') $$, 'P0001', 'This person asked us to stop emails about this quote, so they cannot be added again.', 'someone who stopped the emails is not added again');
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'olive@agency.dev') $$, 'someone the advisor removed can be added again');

-- A cancelled request: no more emails, and nobody new.
select lives_ok($$ select public.hub_quote_staff_set_status(current_setting('test.q1')::bigint, 'cancelled') $$, 'the request is cancelled');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q1')::bigint, 'late@agency.dev') $$, 'P0001', 'This request is closed, so nobody can be added to it.', 'nobody is added to a closed request');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload ? 'colleague' and not payload ? 'intro'), 0, 'cancelling emails nobody in copy');
select is(public.hub_quote_issue_colleague_access((select id from public.hub_quote_colleagues where quote_id = current_setting('test.q1')::bigint and email = 'p3@agency.dev'), repeat('4', 64)), null,
  'and an email queued earlier for them would not get a link');

-- A deleted request takes its people in copy and their links with it.
delete from public.hub_quote_requests where id = current_setting('test.q2')::bigint;
select is((select count(*)::int from public.hub_quote_colleagues where quote_id = current_setting('test.q2')::bigint) + (select count(*)::int from public.hub_quote_access_tokens where token_hash = repeat('1', 64)), 0,
  'deleting the request removes them and their links');

-- ================================================================ how many emails to strangers one account can cause
delete from public.hub_rate_hits;
insert into public.hub_rate_hits (bucket, key) select 'quote-colleague-add', '00000000-0000-0000-0000-0000000000f1' from generate_series(1, 14);
insert into public.hub_rate_hits (bucket, key, at) values ('quote-colleague-add', 'someone who never came back', now() - interval '2 hours');
insert into public.hub_rate_hits (bucket, key) select 'quote-create', '00000000-0000-0000-0000-0000000000f1' from generate_series(1, 29);
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q0')::bigint, 'n15@agency.dev') $$, 'the fifteenth person in an hour is added');
select throws_ok($$ select public.hub_quote_colleague_add(current_setting('test.q0')::bigint, 'n16@agency.dev') $$, 'P0001', 'You added several people in a short time. Wait a while, then try again.', 'the sixteenth is refused, also by a direct call');
select lives_ok($$ select public.create_hub_quote('{"title":"Thirtieth","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000fa30') $$, 'the thirtieth request in a day is sent');
select throws_like($$ select public.create_hub_quote('{"title":"One too many","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000fa31') $$, 'You sent many requests today.%', 'the next one is refused');
select lives_ok($$ select public.create_hub_quote('{"title":"Thirtieth","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000fa30') $$, 'the same request sent twice is not counted again');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_colleague_add(current_setting('test.q0')::bigint, 'n17@agency.dev') $$, 'the team has no such limit');
reset role;
select is((select string_agg(bucket || ' ' || n, ', ' order by bucket) from (select bucket, count(*) n from public.hub_rate_hits where key like '%f1' group by bucket) t), 'quote-colleague-add 15, quote-create 30', 'only what was allowed is counted');
select is((select count(*)::int from public.hub_rate_hits where key = 'someone who never came back'), 0, 'old counts are cleaned up, whoever they belong to');

select * from finish();
rollback;
