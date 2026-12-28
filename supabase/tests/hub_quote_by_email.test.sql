-- pgTAP suite for 20261223000001_hub_quote_by_email.sql: requests the team
-- creates for an advisor who wrote by email, the link in their email, the
-- 6-digit code, second addresses and "Verify now".
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(89);

-- Everything here is rolled back at the end.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'una@test.dev', now(), '{"first_name":"Una","last_name":"Unverified","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'otto@test.dev', now(), '{"first_name":"Otto","last_name":"Other","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'nora@test.dev', null, '{"first_name":"Nora","last_name":"Notconfirmed"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000e4';
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- ================================================================ creating the request (C3)
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e2', '{"title":"Sneaky","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee01') $$,
  '42501', null, 'an advisor cannot create a request for someone else');
select throws_ok($$ select public.create_hub_quote('{"title":"Own","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee02') $$,
  '42501', null, 'an unverified advisor still cannot start a request of their own');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e4', '{"title":"For staff","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee03') $$,
  'P0001', null, 'a request is never created for a team account');
select set_config('test.q1', (public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"No quote yet","adults":2,"notes":"In March"}'::jsonb, '00000000-0000-0000-0000-00000000ee04')).id::text, true);
select is((public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"No quote yet","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee04')).id, current_setting('test.q1')::bigint,
  'pressed twice (the same form key): one request');
select set_config('test.q2', (public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"With quote","adults":2,"notes":"In May"}'::jsonb, '00000000-0000-0000-0000-00000000ee05',
  '{"url":"https://travefy.test/p/1","total_price":"4200","note":"Two options inside."}'::jsonb)).id::text, true);
select throws_ok($$ select public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"Old date","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee06', '{"url":"https://travefy.test/p/2","valid_until":"2020-01-01"}'::jsonb) $$,
  'P0001', null, 'a quote that is already past its valid-until date is refused');
select throws_ok($$ select public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"Empty quote","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee07', '{"note":"nothing"}'::jsonb) $$,
  'P0001', null, 'a quote needs a link or a PDF');

reset role;
select is((select count(*)::int from public.hub_quote_requests where agent_id = '00000000-0000-0000-0000-0000000000e1'), 2, 'two requests exist, nothing from the refused tries');
select ok((select staff_created and origin = 'email' and created_by = '00000000-0000-0000-0000-0000000000e4' and status = 'request' from public.hub_quote_requests where id = current_setting('test.q1')::bigint),
  'the request records that it came by email and who entered it');
select ok((select staff_unread and waiting_since is not null and agent_unread from public.hub_quote_requests where id = current_setting('test.q1')::bigint),
  'created without a quote: it waits for us');
select ok((select status = 'quoted' and not staff_unread and waiting_since is null and first_answered_at is not null from public.hub_quote_requests where id = current_setting('test.q2')::bigint),
  'created with a quote: Quote ready, waiting for the advisor');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = current_setting('test.q2')::bigint and version = 1 and provider = 'link' and total_price = 4200), 1, 'the quote is version 1');
select is((select string_agg(section, ',') from public.hub_quote_desk_lines() where quote_id in (current_setting('test.q1')::bigint, current_setting('test.q2')::bigint)), 'first_answer',
  'the daily summary lists the one without a quote, and not the one with a quote');
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000e1'), 2, 'ONE email per request (the repeated press queued nothing)');
select ok((select payload ->> 'heading' = 'We are working on your quote' and (payload ->> 'quote_access')::bigint = id_q and to_email = 'una@test.dev' and payload ->> 'cta' = 'Follow your quote'
           from public.hub_email_outbox, (select current_setting('test.q1')::bigint as id_q) x where (payload ->> 'quote_access')::bigint = id_q),
  'without a quote the email says "We are working on your quote" and asks for a link');
select ok((select payload ->> 'heading' = 'Your quote is ready' and payload ->> 'body' = 'Two options inside.' from public.hub_email_outbox where (payload ->> 'quote_access')::bigint = current_setting('test.q2')::bigint),
  'with a quote the email says "Your quote is ready"');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000e1'), 2, 'and the bell has both');
select is((select count(*)::int from public.hub_quote_messages where quote_id = current_setting('test.q1')::bigint and kind = 'event' and body = 'TravelXM created this request from your email.'), 1, 'the conversation starts with how it came in');

-- ================================================================ the unverified advisor (C5), both directions
-- A request Otto (also unverified) "sent from the Hub": written straight in, as no function lets him.
insert into public.hub_quote_requests (agent_id, client_key, title, adults) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000ee10', 'Otto own request', 2);
select set_config('test.q3', (select id::text from public.hub_quote_requests where title = 'Otto own request'), true);

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 2, 'OPEN: the unverified advisor sees the requests the team created for them, and only those');
select ok((select count(*) > 0 from public.hub_quote_messages where quote_id = current_setting('test.q1')::bigint), 'with their conversation');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = current_setting('test.q2')::bigint), 1, 'and their quote');
select lives_ok($$ select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'Thank you, March 10 to 17.') $$, 'OPEN: they can reply');
select lives_ok($$ select public.hub_quote_mark_read(current_setting('test.q1')::bigint) $$, 'OPEN: and it is marked read for them');
select throws_ok($$ select public.hub_quote_post_message(current_setting('test.q3')::bigint, 'Hello?') $$, 'P0002', null, 'CLOSED: they cannot write on someone else''s request');
select throws_ok($$ select public.hub_quote_advisor_action(current_setting('test.q3')::bigint, 'cancel') $$, '42501', null, 'CLOSED: nor act on it');
select throws_ok($$ select public.hub_quote_create_for_advisor('00000000-0000-0000-0000-0000000000e1', '{"title":"Mine","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ee11') $$, '42501', null, 'CLOSED: nor create one this way for themselves');
select throws_ok($$ select public.hub_staff_verify_agent('00000000-0000-0000-0000-0000000000e1') $$, '42501', null, 'CLOSED: nor verify themselves');
select throws_ok($$ select public.hub_quote_resend_access(current_setting('test.q1')::bigint) $$, '42501', null, 'CLOSED: nor send themselves a link');
select throws_ok($$ select public.hub_quote_revoke_access(current_setting('test.q1')::bigint) $$, '42501', null, 'CLOSED: nor switch links off');
select throws_ok($$ select * from public.hub_quote_access_tokens $$, '42501', null, 'CLOSED: the link table cannot be read');
select throws_ok($$ select * from public.hub_quote_access_codes $$, '42501', null, 'CLOSED: nor the code table');
select throws_ok($$ select public.hub_quote_use_access(repeat('a', 64), false) $$, '42501', null, 'CLOSED: nor the function that reads a link');
select throws_ok($$ select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('a', 64)) $$, '42501', null, 'CLOSED: nor the one that makes a link');
select throws_ok($$ select public.hub_find_account_by_email('otto@test.dev') $$, '42501', null, 'CLOSED: nor the lookup by email');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 0, 'CLOSED: an unverified advisor does not see a request that was not created by the team, not even their own');
select throws_ok($$ select public.hub_quote_post_message(current_setting('test.q3')::bigint, 'Hello?') $$, 'P0002', null, 'CLOSED: nor write on it');
select throws_ok($$ select public.hub_quote_advisor_action(current_setting('test.q3')::bigint, 'cancel') $$, '42501', null, 'CLOSED: nor act on it');
select throws_ok($$ select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'Let me in') $$, 'P0002', null, 'CLOSED: nor on the request created for another advisor');

-- Accepting, with an incomplete profile.
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_advisor_action(current_setting('test.q1')::bigint, 'accept') $$, 'P0001', null, 'nothing to accept while no quote was sent');
reset role;
update public.hub_quote_proposals set valid_until = '2020-01-01' where quote_id = current_setting('test.q2')::bigint;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_advisor_action(current_setting('test.q2')::bigint, 'accept') $$, 'P0001', 'This quote has expired. Ask us to renew it.', 'an expired quote cannot be accepted here either');
reset role;
update public.hub_quote_proposals set valid_until = null where quote_id = current_setting('test.q2')::bigint;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is((public.hub_quote_advisor_action(current_setting('test.q2')::bigint, 'accept')).status::text, 'accepted', 'OPEN: the unverified advisor accepts the quote with an incomplete profile');
reset role;
select ok((select staff_unread from public.hub_quote_requests where id = current_setting('test.q2')::bigint), 'and that waits for us, like any accepted quote');

-- Later emails of the request also ask for a link.
delete from public.hub_email_outbox;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select public.hub_quote_post_message(current_setting('test.q1')::bigint, 'Noted. Quote tomorrow.');
reset role;
select is((select (payload ->> 'quote_access')::bigint from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000e1'), current_setting('test.q1')::bigint,
  'the team''s reply is emailed with a link to the same request');

-- ================================================================ the link (C4)
select ok((select t between now() + interval '4 days 23 hours' and now() + interval '5 days 1 minute' from (select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('a', 64)) as t) x), 'a link works for 5 days');
select is(public.hub_quote_issue_access(current_setting('test.q3')::bigint, repeat('9', 64)), null, 'no link is ever made for a request the advisor sent from the Hub');
select throws_ok($$ select public.hub_quote_issue_access(current_setting('test.q1')::bigint, 'the-token-itself') $$, '23514', null, 'only a hash can be stored, never a token');
select is((select state || ':' || quote_id || ':' || user_id from public.hub_quote_use_access(repeat('a', 64))), 'ok:' || current_setting('test.q1') || ':00000000-0000-0000-0000-0000000000e1',
  'the link opens that one request for that one account');
select is((select state from public.hub_quote_use_access(repeat('a', 64))), 'ok', 'opening it twice works');
select is((select use_count from public.hub_quote_access_tokens where token_hash = repeat('a', 64)), 2, 'and each opening is counted');
select is((select count(*)::int from public.hub_quote_use_access(repeat('f', 64))), 0, 'a wrong token finds nothing');

select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('b', 64));
select is((select state from public.hub_quote_use_access(repeat('a', 64))), 'revoked', 'a new email kills the old link');
select is((select revoked_reason from public.hub_quote_access_tokens where token_hash = repeat('a', 64)), 'replaced', 'and says why');
select is((select state from public.hub_quote_use_access(repeat('b', 64))), 'ok', 'the new link works');
update public.hub_quote_access_tokens set expires_at = now() - interval '1 minute' where token_hash = repeat('b', 64);
select is((select state from public.hub_quote_use_access(repeat('b', 64))), 'expired', 'after its time the link is expired');

-- "Send me a new link" (the advisor) and "Send the email again" (the team).
delete from public.hub_email_outbox;
select ok(public.hub_quote_fresh_access('00000000-0000-0000-0000-0000000000e1', current_setting('test.q1')::bigint) is not null, 'the advisor asks for a new link: an email is queued');
select is(public.hub_quote_fresh_access('00000000-0000-0000-0000-0000000000e1', current_setting('test.q1')::bigint), null, 'asked again at once: no second email while one waits');
select is(public.hub_quote_fresh_access('00000000-0000-0000-0000-0000000000e2'), null, 'an account with no request created by the team gets nothing');
select is((select count(*)::int from public.hub_email_outbox), 1, 'one email in all');
select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('c', 64));
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select throws_ok($$ select public.hub_quote_resend_access(current_setting('test.q3')::bigint) $$, 'P0001', null, 'the team cannot send a link for a request that did not come by email');
select ok(public.hub_quote_resend_access(current_setting('test.q1')::bigint) is not null, '"Send the email again" queues a new email');
reset role;
select is((select state from public.hub_quote_use_access(repeat('c', 64))), 'revoked', 'and the link of the earlier email stops working at once');
select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('d', 64));
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select is(public.hub_quote_revoke_access(current_setting('test.q1')::bigint), 1, '"Switch the link off" revokes the live link');
reset role;
select is((select state || ':' || (select revoked_reason from public.hub_quote_access_tokens where token_hash = repeat('d', 64)) from public.hub_quote_use_access(repeat('d', 64))), 'revoked:staff', 'and it is recorded as switched off by the team');

-- ================================================================ the 6-digit code (C4)
select public.hub_quote_issue_access(current_setting('test.q1')::bigint, repeat('e', 64));
select set_config('test.t', (select id::text from public.hub_quote_access_tokens where token_hash = repeat('e', 64)), true);
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('1', 64)), 'expired', 'no code asked for: nothing to check');
select public.hub_quote_access_code_new(current_setting('test.t')::bigint, repeat('1', 64));
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('2', 64)), 'wrong', 'a wrong code is refused');
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('1', 64)), 'ok', 'the right code is taken');
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('1', 64)), 'expired', 'and works once only');
select public.hub_quote_access_code_new(current_setting('test.t')::bigint, repeat('3', 64));
select public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('0', 64)) from generate_series(1, 4);
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('0', 64)), 'locked', 'five wrong tries lock the code');
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('3', 64)), 'locked', 'even the right code is refused then');
select public.hub_quote_access_code_new(current_setting('test.t')::bigint, repeat('4', 64));
update public.hub_quote_access_codes set expires_at = now() - interval '1 second' where token_id = current_setting('test.t')::bigint;
select is(public.hub_quote_access_code_check(current_setting('test.t')::bigint, repeat('4', 64)), 'expired', 'a code is good for 10 minutes');

-- ================================================================ "Verify now" (C5)
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select throws_ok($$ select public.hub_staff_verify_agent('00000000-0000-0000-0000-0000000000e3') $$, 'P0001', null, 'an address nobody confirmed is not vouched for');
select throws_ok($$ select public.hub_staff_verify_agent('00000000-0000-0000-0000-0000000000e4') $$, 'P0001', null, 'only an advisor account can be verified');
select ok((select status = 'approved' and completed_via = 'staff' and staff_verified_by = '00000000-0000-0000-0000-0000000000e4' from public.hub_staff_verify_agent('00000000-0000-0000-0000-0000000000e2')),
  'the team verifies an advisor it knows');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select is((select count(*)::int from public.hub_quote_requests), 1, 'now verified, the advisor sees their own request');
reset role;
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000e2')), 0, 'Zoho is not told "profile completed": the advisor has not completed it');
select ok((select completed_via = 'form' and answers ->> 'phone' = '555' from public.complete_agent_profile('00000000-0000-0000-0000-0000000000e2', '{"phone":"555"}'::jsonb, 'form')),
  'the advisor can still complete the profile form, and then it counts as theirs');

-- ================================================================ second addresses (C7)
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e1', 'una.home@test.dev') $$, '42501', null, 'an advisor cannot add a second address themselves');
select throws_ok($$ insert into public.hub_profile_emails (user_id, email) values ('00000000-0000-0000-0000-0000000000e1', 'una.home@test.dev') $$, '42501', null, 'nor write the table directly');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select is((public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e1', '  Una.Home@Test.DEV ')).email, 'una.home@test.dev', 'the team adds one; it is stored trimmed and in lower case');
select throws_ok($$ select public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e2', 'UNA.HOME@test.dev') $$, 'P0001', null, 'the same address, in capitals, cannot go on another account');
select throws_ok($$ select public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e1', 'una.home@test.dev') $$, 'P0001', null, 'nor twice on the same account');
select throws_ok($$ select public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e1', 'Otto@test.dev') $$, 'P0001', null, 'somebody''s main address cannot become a second address');
select throws_ok($$ select public.hub_profile_email_add('00000000-0000-0000-0000-0000000000e1', 'not-an-address') $$, 'P0001', null, 'it must look like an address');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is((select count(*)::int from public.hub_profile_emails), 1, 'the advisor can read their own second address');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select is((select count(*)::int from public.hub_profile_emails), 0, 'another advisor cannot');
reset role;
select is((select matched || ':' || user_id from public.hub_find_account_by_email(' UNA.home@test.dev')), 'secondary:00000000-0000-0000-0000-0000000000e1', 'the lookup finds the account by its second address');
select is((select matched from public.hub_find_account_by_email('Una@Test.dev')), 'primary', 'and by its main address, whatever the capitals');
select is((select count(*)::int from public.hub_find_account_by_email('u_a@test.dev')), 0, 'an underscore is a plain character, not a wildcard');
select throws_ok($$ insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-0000000000e9', 'una.home@test.dev', 'authenticated', 'authenticated') $$, '23505', null,
  'nobody can sign up with an address that is someone''s second address');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select lives_ok($$ select public.hub_profile_email_remove((select id from public.hub_profile_emails where email = 'una.home@test.dev')) $$, 'the team removes it again');
reset role;

select * from finish();
rollback;
