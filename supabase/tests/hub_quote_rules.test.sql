-- pgTAP suite for the quote rules added in 20261222000001_hub_quote_rules.sql:
-- expiry, "Quote ready" needs a quote, the accepted version, "waiting for us",
-- the team's daily summary, and the Zoho job's queue.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'rita@test.dev', now(), '{"first_name":"Rita","last_name":"Rules"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c4', 'tom@test.dev', now(), '{"first_name":"Tom","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c1', '{}'::jsonb, 'crm');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- Three requests from the same advisor.
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select set_config('test.q1', (public.create_hub_quote('{"title":"Expiry trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000bbb1')).id::text, true);
select set_config('test.q2', (public.create_hub_quote('{"title":"Quoted in Zoho only","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000bbb2')).id::text, true);
select set_config('test.q3', (public.create_hub_quote('{"title":"Soon cancelled","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000bbb3')).id::text, true);

-- ---------------------------------------------------------------- waiting for us (Q7)
reset role;
select ok((select staff_unread and waiting_since is not null and first_answered_at is null from public.hub_quote_requests where id = current_setting('test.q1')::bigint),
  'a new request waits for the team, from the moment it is sent');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select public.hub_quote_mark_read(current_setting('test.q1')::bigint);
select ok((select staff_unread from public.hub_quote_requests where id = current_setting('test.q1')::bigint),
  'a team member opening the request does not answer it: it still waits for us');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000c4' and href = '/admin/quotes/' || current_setting('test.q1') and read_at is null), 0,
  'but that person''s own bell entries for it are read');
select throws_ok($$ select * from public.hub_quote_desk_lines() $$, '42501', null, 'the daily summary is read by the server only');

reset role;
select is((select string_agg(section, ',' order by quote_id) from public.hub_quote_desk_lines()), 'first_answer,first_answer,first_answer',
  'the summary lists every request still waiting for a first answer');
select ok((select since <= now() and advisor_email = 'rita@test.dev' and ref = 'Request #' || quote_id from public.hub_quote_desk_lines() where quote_id = current_setting('test.q1')::bigint),
  'with who asked and since when');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'On it. Which month?') $$, 'the team replies');
select ok((select not staff_unread and waiting_since is null and first_answered_at is not null from public.hub_quote_requests where id = current_setting('test.q1')::bigint),
  'a reply ends the wait and is kept as the first answer');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'March, please.');
select public.hub_quote_advisor_action(current_setting('test.q3')::bigint, 'cancel');
reset role;
select is((select section from public.hub_quote_desk_lines() where quote_id = current_setting('test.q1')::bigint), 'advisor_replied',
  'the advisor writes back: the request waits again, now as "the advisor replied"');
select ok((select not staff_unread and waiting_since is null from public.hub_quote_requests where id = current_setting('test.q3')::bigint),
  'a request the advisor cancelled does not wait for an answer');
select is((select count(*)::int from public.hub_quote_desk_lines() where quote_id = current_setting('test.q3')::bigint), 0, 'and is not in the summary');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000c4' and title = 'Request cancelled'), 1, 'the team is still told about it in the bell');

-- ---------------------------------------------------------------- Quote ready needs a quote (Q3)
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select throws_like(
  $$ select public.hub_quote_staff_set_status(current_setting('test.q1')::bigint, 'quoted') $$,
  'Send a quote first%', 'the team cannot set Quote ready when no quote was sent');
select is((select status::text from public.hub_quote_requests where id = current_setting('test.q1')::bigint), 'request', 'and the stage stays where it was');

-- Zoho says Quoted for a request with no quote: the stage follows Zoho.
reset role;
update public.hub_quote_requests set stage_push_pending = false;
delete from public.hub_email_outbox;
select ok(public.hub_quote_apply_crm_stage(current_setting('test.q2')::bigint, 'quoted'), 'a "Quoted" from Zoho is taken even with no quote in the Hub');
select is((select status::text from public.hub_quote_requests where id = current_setting('test.q2')::bigint), 'quoted', 'the stage keeps in step with Zoho');
select is((select body from public.hub_quote_messages where quote_id = current_setting('test.q2')::bigint order by id desc limit 1), 'TravelXM is preparing your quote.',
  'the advisor reads that the quote is being prepared');
select is((select count(*)::int from public.hub_email_outbox where to_email = 'rita@test.dev'), 0, 'and is not emailed that a quote is ready');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_like(
  $$ select public.hub_quote_advisor_action(current_setting('test.q2')::bigint, 'accept') $$,
  'There is no quote to accept%', 'with no quote there is nothing to accept, whatever the stage says');
select throws_like(
  $$ select public.hub_quote_advisor_action(current_setting('test.q2')::bigint, 'request_changes', 'Cheaper, please') $$,
  'There is no quote to change%', 'nor to change');
select throws_ok(
  $$ select public.hub_quote_set_valid_until(current_setting('test.q1')::bigint, current_date + 30) $$, '42501', null, 'an advisor cannot change a valid-until date');

-- ---------------------------------------------------------------- expiry (Q2)
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select throws_like(
  $$ select public.hub_quote_set_valid_until(current_setting('test.q1')::bigint, current_date + 30) $$,
  'Send a quote first%', 'a valid-until date needs a quote');
select throws_like(
  $$ select public.hub_quote_send_proposal(current_setting('test.q1')::bigint, 'https://travefy.example/p/1', 9800, '2020-01-31') $$,
  'The valid-until date has already passed%', 'the team cannot send a quote that is already expired');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = current_setting('test.q1')::bigint), 0, 'nothing was sent');
select is(
  (public.hub_quote_send_proposal(current_setting('test.q1')::bigint, 'https://travefy.example/p/1', 9800, public.hub_today_anywhere())).version, 1,
  'a quote valid until today is sent');

-- The valid-until date passes.
reset role;
update public.hub_quote_proposals set valid_until = public.hub_today_anywhere() - 1 where quote_id = current_setting('test.q1')::bigint;
delete from public.hub_notifications;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_like(
  $$ select public.hub_quote_advisor_action(current_setting('test.q1')::bigint, 'accept') $$,
  'This quote has expired. Ask us to renew it.', 'an expired quote cannot be accepted');
select is((select status::text from public.hub_quote_requests where id = current_setting('test.q1')::bigint), 'quoted', 'and stays Quote ready');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select throws_like(
  $$ select public.hub_quote_set_valid_until(current_setting('test.q1')::bigint, '2020-01-31') $$,
  'The valid-until date has already passed%', 'the team cannot renew it with a date in the past');
select is(
  (public.hub_quote_set_valid_until(current_setting('test.q1')::bigint, '2099-01-31')).valid_until, '2099-01-31'::date,
  'the team sets a new valid-until date');
select is((select count(*)::int || '/' || max(version) from public.hub_quote_proposals where quote_id = current_setting('test.q1')::bigint), '1/1', 'without sending a new version');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((select title from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000c1' order by id desc limit 1),
  'Your quote is valid again until January 31, 2099', 'the advisor is told the quote is valid again');
reset role;
select is((select count(*)::int from public.hub_email_outbox where to_email = 'rita@test.dev' and subject like 'Your quote is valid again until January 31, 2099%'), 1, 'by email too');

-- ---------------------------------------------------------------- the accepted version (Q4)
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((public.hub_quote_advisor_action(current_setting('test.q1')::bigint, 'accept')).status::text, 'accepted', 'renewed, the quote is accepted');
select is((select body from public.hub_quote_messages where quote_id = current_setting('test.q1')::bigint and kind = 'event' order by id desc limit 1),
  'Quote accepted (version 1).', 'the conversation says which version');
select is(
  (select p.version from public.hub_quote_requests q join public.hub_quote_proposals p on p.id = q.accepted_proposal_id where q.id = current_setting('test.q1')::bigint), 1,
  'and the request keeps the version that was accepted');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select is((public.hub_quote_send_proposal(current_setting('test.q1')::bigint, 'https://travefy.example/p/2', 9900)).version, 2, 'the team sends another version after the acceptance');
select is(
  (select q.status::text || ' v' || p.version from public.hub_quote_requests q join public.hub_quote_proposals p on p.id = q.accepted_proposal_id where q.id = current_setting('test.q1')::bigint),
  'accepted v1', 'the accepted version is still version 1');
select ok((public.hub_quote_staff_set_status(current_setting('test.q1')::bigint, 'renegotiating')).accepted_proposal_id is null,
  'moved back before Accepted, nothing counts as accepted any more');
select is((public.hub_quote_staff_set_status(current_setting('test.q1')::bigint, 'quoted')).status::text, 'quoted', 'with a quote sent, the team may set Quote ready by hand');

-- ---------------------------------------------------------------- quotes about to expire, for the summary
reset role;
update public.hub_quote_proposals set valid_until = public.hub_today_anywhere() + 2 where quote_id = current_setting('test.q1')::bigint and version = 2;
select is((select due_on from public.hub_quote_desk_lines() where section = 'expiring' and quote_id = current_setting('test.q1')::bigint), public.hub_today_anywhere() + 2,
  'the summary lists a quote that expires within three days');
update public.hub_quote_proposals set valid_until = public.hub_today_anywhere() + 10 where quote_id = current_setting('test.q1')::bigint and version = 2;
select is((select count(*)::int from public.hub_quote_desk_lines() where section = 'expiring'), 0, 'and not one with more time left');
update public.hub_quote_proposals set valid_until = public.hub_today_anywhere() - 1 where quote_id = current_setting('test.q1')::bigint and version = 2;
select is((select count(*)::int from public.hub_quote_desk_lines() where section = 'expiring'), 0, 'nor one that has already expired');

-- ---------------------------------------------------------------- the Zoho job's queue (Q6)
update public.hub_quote_requests set stage_push_pending = false, crm_claimed_at = null, crm_last_attempt_at = null, crm_attempts = 0;
update public.hub_quote_messages set crm_note_added = true;
select is((select array_agg(id order by id) from public.hub_quote_sync_queue(25) as id),
  array[current_setting('test.q1')::bigint, current_setting('test.q2')::bigint, current_setting('test.q3')::bigint],
  'requests with no Booking yet are in the queue');

-- After its first quick tries a request waits longer and longer, instead of giving up two hours into an outage.
update public.hub_quote_requests set crm_attempts = 8, crm_last_attempt_at = now() - interval '3 hours' where id = current_setting('test.q1')::bigint;
select ok(current_setting('test.q1')::bigint <> all (select public.hub_quote_sync_queue(25)), 'after 8 failures it waits: not tried again 3 hours later');
update public.hub_quote_requests set crm_last_attempt_at = now() - interval '9 hours' where id = current_setting('test.q1')::bigint;
select ok(current_setting('test.q1')::bigint = any (select public.hub_quote_sync_queue(25)), 'but it is 9 hours later');
update public.hub_quote_requests set crm_attempts = 3, crm_last_attempt_at = now() - interval '5 minutes' where id = current_setting('test.q1')::bigint;
select ok(current_setting('test.q1')::bigint = any (select public.hub_quote_sync_queue(25)), 'the first tries are as quick as before');

-- q1 gave up creating its Booking (a team account, or 30 failures) and still owes a stage: it can never be taken.
update public.hub_quote_requests set crm_attempts = 30, crm_last_attempt_at = null, stage_push_pending = true where id = current_setting('test.q1')::bigint;
select is((select count(*)::int from public.claim_hub_quote_sync(current_setting('test.q1')::bigint)), 0, 'a request that gave up cannot be taken');
select ok(current_setting('test.q1')::bigint <> all (select public.hub_quote_sync_queue(25)), 'so it does not hold a place in the queue');
select is((select public.hub_quote_sync_queue(1)), current_setting('test.q2')::bigint, 'and a queue of one goes to a request that can be worked on');

-- The one tried longest ago goes first, whatever its number.
update public.hub_quote_requests set crm_last_attempt_at = now() - interval '5 minutes' where id = current_setting('test.q2')::bigint;
update public.hub_quote_requests set crm_last_attempt_at = now() - interval '50 minutes' where id = current_setting('test.q3')::bigint;
select is((select array_agg(id) from (select id from public.hub_quote_sync_queue(25) as id) t), array[current_setting('test.q3')::bigint, current_setting('test.q2')::bigint],
  'the request tried longest ago goes first');
select ok((select crm_last_attempt_at > now() - interval '1 minute' from public.claim_hub_quote_sync(current_setting('test.q3')::bigint)), 'taking a request stamps when it was tried');
select ok(current_setting('test.q3')::bigint <> all (select public.hub_quote_sync_queue(25)), 'and one being worked on is not handed out twice');

-- A stage Zoho keeps refusing waits like that too, and stops after 30 tries; a new stage starts again.
update public.hub_quote_requests set zoho_deal_id = '900002', stage_push_pending = true, stage_push_attempts = 8, crm_claimed_at = null, crm_last_attempt_at = now() - interval '3 hours' where id = current_setting('test.q2')::bigint;
select ok(current_setting('test.q2')::bigint <> all (select public.hub_quote_sync_queue(25)), 'a stage refused 8 times waits for hours');
update public.hub_quote_requests set crm_last_attempt_at = now() - interval '9 hours' where id = current_setting('test.q2')::bigint;
select ok(current_setting('test.q2')::bigint = any (select public.hub_quote_sync_queue(25)), 'and is tried again after them');
update public.hub_quote_requests set stage_push_attempts = 30 where id = current_setting('test.q2')::bigint;
select ok(current_setting('test.q2')::bigint <> all (select public.hub_quote_sync_queue(25)), 'refused 30 times, it leaves the queue');
update public.hub_quote_requests set status = 'lost' where id = current_setting('test.q2')::bigint;
select is((select stage_push_attempts from public.hub_quote_requests where id = current_setting('test.q2')::bigint), 0, 'a new stage gets its own tries');
select ok(current_setting('test.q2')::bigint = any (select public.hub_quote_sync_queue(25)), 'and is back in the queue');

-- A Booking deleted in Zoho.
delete from public.hub_notifications;
update public.hub_quote_requests set stage_push_pending = false where id = current_setting('test.q2')::bigint;
select is(public.hub_quote_mark_crm_missing(array[current_setting('test.q2')::bigint]) + public.hub_quote_mark_crm_missing(array[current_setting('test.q2')::bigint]), 0,
  'a Booking Zoho did not return twice is not given up yet');
select ok((select zoho_checked_at is not null and zoho_missing_checks = 2 and zoho_gone_at is null from public.hub_quote_requests where id = current_setting('test.q2')::bigint),
  'but each check is stamped, so it does not stay first in line');
select is(public.hub_quote_mark_crm_missing(array[current_setting('test.q2')::bigint]), 1, 'the third time in a row it is marked as gone from Zoho');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000c4' and title = 'A Booking no longer exists in Zoho'), 1, 'and the team is told');
select is((select count(*)::int from public.claim_hub_quote_sync(current_setting('test.q2')::bigint)), 0, 'the job leaves it alone from then on');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}';
select lives_ok($$ select public.hub_quote_retry_crm(current_setting('test.q2')::bigint) $$, '"Try again" in Admin');
reset role;
select ok((select zoho_gone_at is null and zoho_missing_checks = 0 and stage_push_attempts = 0 and crm_attempts = 0 from public.hub_quote_requests where id = current_setting('test.q2')::bigint),
  'starts every count again');

select * from finish();
rollback;
