-- pgTAP suite for 20261223000020_hub_quote_options_closing.sql: a quote with
-- options, accepting one of them (and never a version that was replaced),
-- what the team records after acceptance, closing and reopening, the notes for
-- Zoho, and the daily summary.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(122);

-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'olga@test.dev', now(), '{"first_name":"Olga","last_name":"Options"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'nina@test.dev', now(), '{"first_name":"Nina","last_name":"Neighbour"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000d4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000d1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000d2', '{}'::jsonb, 'crm');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

-- Who is asking, for the rest of the file.
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q(p text) returns bigint language sql as $$ select current_setting('test.' || p)::bigint $$;

set local role authenticated;
select pg_temp.as_user('d1');
select set_config('test.q1', (public.create_hub_quote('{"title":"Options trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ccc1')).id::text, true);
select set_config('test.q2', (public.create_hub_quote('{"title":"Single trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ccc2')).id::text, true);
select set_config('test.q3', (public.create_hub_quote('{"title":"Quiet trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ccc3')).id::text, true);
select set_config('test.q4', (public.create_hub_quote('{"title":"Advisor closes","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ccc4')).id::text, true);

-- ================================================================ sending options
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":"B","url":"https://x.test/b"}]'::jsonb) $$,
  '42501', null, 'an advisor cannot send options');

select pg_temp.as_user('d4');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"Only one","url":"https://x.test/a"}]'::jsonb) $$,
  'P0001', 'A quote with options has 2 to 4 of them.', 'one option is not a quote with options');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":"B","url":"https://x.test/b"},{"name":"C","url":"https://x.test/c"},{"name":"D","url":"https://x.test/d"},{"name":"E","url":"https://x.test/e"}]'::jsonb) $$,
  'P0001', 'A quote with options has 2 to 4 of them.', 'nor are five');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":" ","url":"https://x.test/b"}]'::jsonb) $$,
  'P0001', 'Give option 2 a name.', 'every option needs a name');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"Beach","url":"https://x.test/a"},{"name":"beach","url":"https://x.test/b"}]'::jsonb) $$,
  'P0001', 'Two options have the same name. Give each its own.', 'and its own name');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":"B"}]'::jsonb) $$,
  'P0001', 'Add the document for option 2, or use one document for all options.', 'an option with no document needs a shared one');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a","total_price":-5},{"name":"B","url":"https://x.test/b"}]'::jsonb) $$,
  'P0001', 'The total of option 1 is not a valid amount.', 'a total is never negative');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":"B","url":"https://x.test/b"}]'::jsonb, public.hub_today_anywhere() - 1) $$,
  'P0001', 'The valid-until date has already passed. Choose today or a later date.', 'the valid-until rule is the one of a single quote');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = pg_temp.q('q1')), 0, 'a refused send leaves no version behind');

-- Version 1: two options, one shared document.
select lives_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'),
  '[{"name":"Arenal","total_price":4200},{"name":"Beach","total_price":5100,"note":"All inclusive"}]'::jsonb,
  null, null, '{"url":"https://x.test/all"}'::jsonb) $$, 'the team sends two options in one document');
select is((select count(*)::int from public.hub_quote_proposal_options o join public.hub_quote_proposals p on p.id = o.proposal_id where p.quote_id = pg_temp.q('q1') and p.version = 1 and o.url is null), 2,
  'with one document for all, the options carry none of their own');
select is((select url from public.hub_quote_proposals where quote_id = pg_temp.q('q1') and version = 1), 'https://x.test/all', 'the version carries the shared document');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q1')), 'quoted', 'and the request is Quote ready');

-- ================================================================ who reads options
select pg_temp.as_user('d1');
select is((select count(*)::int from public.hub_quote_proposal_options), 2, 'the advisor reads the options of their own quote');
select pg_temp.as_user('d2');
select is((select count(*)::int from public.hub_quote_proposal_options), 0, 'another advisor reads none of them');
select throws_ok($$ insert into public.hub_quote_proposal_options (proposal_id, position, name) select id, 3, 'Sneaky' from public.hub_quote_proposals limit 1 $$,
  '42501', null, 'and nobody writes options directly');

-- ================================================================ accepting needs exactly one option
select pg_temp.as_user('d1');
select set_config('test.p1', (select id::text from public.hub_quote_proposals where quote_id = pg_temp.q('q1') and version = 1), true);
select set_config('test.o_arenal', (select id::text from public.hub_quote_proposal_options where proposal_id = pg_temp.q('p1') and position = 1), true);
select throws_ok($$ select public.hub_quote_advisor_action(pg_temp.q('q1'), 'accept') $$,
  'P0001', 'This quote has more than one option. Choose one of them first.', 'the plain Accept cannot accept a quote with options');
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p1')) $$,
  'P0001', 'This quote has more than one option. Choose one of them first.', 'accepting without an option is refused');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q1')), 'quoted', 'and nothing was accepted');

-- A newer version arrives while the advisor still looks at version 1.
select pg_temp.as_user('d4');
select lives_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'),
  '[{"name":"Arenal + Guanacaste","total_price":4200,"url":"https://x.test/a"},{"name":"Caribbean","total_price":3900.5,"url":"https://x.test/b"},{"name":"Osa","total_price":6100,"url":"https://x.test/c"}]'::jsonb,
  public.hub_today_anywhere() + 10) $$, 'the team sends version 2 with three options, each with its own document');
select pg_temp.as_user('d1');
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p1'), pg_temp.q('o_arenal')) $$,
  'P0001', 'There is a newer quote. Reload the page and look at it before you accept.', 'an option of the version that was replaced is not accepted');
select is((select status::text || coalesce(accepted_proposal_id::text, '-') from public.hub_quote_requests where id = pg_temp.q('q1')), 'quoted-', 'the request is untouched by the refused acceptance');

select set_config('test.p2', (select id::text from public.hub_quote_proposals where quote_id = pg_temp.q('q1') and version = 2), true);
select set_config('test.o_carib', (select id::text from public.hub_quote_proposal_options where proposal_id = pg_temp.q('p2') and position = 2), true);
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p2'), pg_temp.q('o_arenal')) $$,
  'P0001', 'That option is not part of this quote. Reload the page and choose again.', 'an option of another version is not part of this one');

-- Expired: no option can be accepted until the team sets a new date.
reset role;
update public.hub_quote_proposals set valid_until = public.hub_today_anywhere() - 1 where id = pg_temp.q('p2');
set local role authenticated;
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p2'), pg_temp.q('o_carib')) $$,
  'P0001', 'This quote has expired. Ask us to renew it.', 'an expired quote is expired for every one of its options');
select pg_temp.as_user('d4');
select public.hub_quote_set_valid_until(pg_temp.q('q1'), public.hub_today_anywhere() + 5);

select pg_temp.as_user('d2');
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p2'), pg_temp.q('o_carib')) $$,
  'P0002', null, 'another advisor cannot accept it');

reset role;
insert into public.hub_quote_colleagues (quote_id, email, name) values (pg_temp.q('q1'), 'owner@agency.dev', 'Owen Owner');
delete from public.hub_email_outbox;
set local role authenticated;
select pg_temp.as_user('d1');
select lives_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p2'), pg_temp.q('o_carib')) $$, 'the advisor accepts one option of the latest version');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q1')), 'accepted', 'the request is accepted');
select ok((select accepted_proposal_id = pg_temp.q('p2') and accepted_option_id = pg_temp.q('o_carib') from public.hub_quote_requests where id = pg_temp.q('q1')),
  'with the version and the option that were accepted');
select lives_ok($$ select public.hub_quote_accept(pg_temp.q('q1'), pg_temp.q('p2'), pg_temp.q('o_carib')) $$, 'pressing twice is safe');
reset role;
select is((select count(*)::int from public.hub_quote_messages where quote_id = pg_temp.q('q1') and body = 'Option chosen: Caribbean, $3,900.50.'), 1,
  'the conversation says which option, once');
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and payload ->> 'heading' = 'We received your acceptance'), 1,
  'the advisor gets one receipt by email');
select ok((select payload ->> 'body' like 'You accepted: Caribbean, $3,900.50.%' and payload -> 'details' -> 0 ->> 1 = 'Caribbean, $3,900.50' from public.hub_email_outbox where payload ->> 'heading' = 'We received your acceptance'),
  'which names the option and its total');
select ok((select payload ->> 'copies' = 'false' and not payload ? 'quote_access' and payload ->> 'href' = '/quotes/' || pg_temp.q('q1') from public.hub_email_outbox where payload ->> 'heading' = 'We received your acceptance'),
  'the receipt is the advisor''s alone and asks for no new link');
select is((select payload ->> 'body' from public.hub_email_outbox where to_email = 'owner@agency.dev'), 'Olga accepted: Caribbean, $3,900.50.',
  'a person in copy is told in their own words, never as "you"');
select is((select count(*)::int from public.hub_email_outbox where to_email = 'owner@agency.dev' and user_id is null and payload ? 'colleague'), 1,
  'once, with a link of their own to read');
-- A request the team created for an advisor: the receipt must not replace the link they are looking at.
update public.hub_quote_requests set staff_created = true where id = pg_temp.q('q2');
select ok((select body like 'Option chosen: Caribbean, $3,900.50%' from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000d4' and title = 'Quote accepted' order by id desc limit 1),
  'and the team''s bell names it too');
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q1') and title = 'Quote accepted in the Hub'), 'The advisor accepted version 2. Option chosen: Caribbean, $3,900.50.',
  'a note for the Booking in Zoho says which option');

-- ================================================================ a single quote is as it was
set local role authenticated;
select pg_temp.as_user('d4');
select lives_ok($$ select public.hub_quote_send_proposal(pg_temp.q('q2'), 'https://x.test/single', 6400) $$, 'a single quote is sent the way it always was');
select pg_temp.as_user('d1');
select lives_ok($$ select public.hub_quote_advisor_action(pg_temp.q('q2'), 'accept') $$, 'and accepted the way it always was');
select ok((select status = 'accepted' and accepted_proposal_id is not null and accepted_option_id is null from public.hub_quote_requests where id = pg_temp.q('q2')),
  'with the accepted version and no option');
-- The same single quote accepted from the page, which names the version it showed.
reset role;
update public.hub_quote_requests set status = 'quoted', accepted_proposal_id = null where id = pg_temp.q('q2');
set local role authenticated;
select throws_ok($$ select public.hub_quote_accept(pg_temp.q('q2'), (select id from public.hub_quote_proposals where quote_id = pg_temp.q('q2')), pg_temp.q('o_carib')) $$,
  'P0001', 'That option is not part of this quote. Reload the page and choose again.', 'an option cannot be named on a single quote');
select lives_ok($$ select public.hub_quote_accept(pg_temp.q('q2'), (select id from public.hub_quote_proposals where quote_id = pg_temp.q('q2'))) $$, 'a single quote is accepted from the page with no option');
reset role;
select ok((select not payload ? 'quote_access' and not payload ? 'href' and payload ->> 'body' = 'You accepted: $6,400. Our team will email you the payment details.'
           from public.hub_email_outbox where dedupe_key like 'quote:' || pg_temp.q('q2') || ':accepted:%'),
  'for a request the team created, the receipt only confirms: no button and no new link, so the link in use keeps working');
update public.hub_quote_requests set staff_created = false where id = pg_temp.q('q2');
set local role authenticated;
select pg_temp.as_user('d1');

-- ================================================================ after acceptance
select throws_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), '{"deposit_amount":"1920"}'::jsonb) $$, '42501', null, 'an advisor cannot record payments');
select pg_temp.as_user('d4');
select throws_ok($$ select public.hub_quote_set_after(pg_temp.q('q3'), '{"deposit_amount":"100"}'::jsonb) $$,
  'P0001', 'These details can be added once the quote is accepted.', 'nothing is recorded before acceptance');
select throws_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), '{}'::jsonb) $$, 'P0001', 'Fill in at least one of the details.', 'an empty first save is refused');
select throws_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), jsonb_build_object('deposit_received_on', public.hub_today() + 5)) $$,
  'P0001', 'A payment cannot be received on a date still to come. Check the date.', 'a payment is not received in the future');

reset role;
delete from public.hub_email_outbox;
delete from public.hub_notifications;
set local role authenticated;
select lives_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), jsonb_build_object('deposit_amount', '1920', 'deposit_due', public.hub_today() + 2)) $$, 'the team records the deposit and its date');
select lives_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), jsonb_build_object('deposit_amount', '1920', 'deposit_due', public.hub_today() + 2)) $$, 'saving the same again changes nothing');
select lives_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), jsonb_build_object('deposit_amount', '1920', 'deposit_due', public.hub_today() + 2, 'booking_number', 'TXM-88', 'balance_amount', '4480', 'balance_due', public.hub_today() + 30)) $$,
  'and adds the balance and the booking number a moment later');
reset role;
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'), 1, 'three saves within minutes are one email to the advisor');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000d1'), 1, 'and one entry in the bell');
select ok((select payload -> 'details' @> '[["Booking number","TXM-88"]]'::jsonb and payload -> 'details' -> 0 ->> 1 like '$1,920 due by %' from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'),
  'the email still waiting carries the latest details');
select is((select count(*)::int from public.hub_quote_crm_notes where quote_id = pg_temp.q('q2') and note_key = 'after' and body like '%Booking number: TXM-88%'), 1,
  'one note for the Booking in Zoho, with the latest details');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q2')), 'accepted', 'recording amounts does not move the stage');

-- Later (not within the same ten minutes) a change is a new notice.
update public.hub_quote_after set notified_at = now() - interval '11 minutes' where quote_id = pg_temp.q('q2');
-- (Inside one transaction now() stands still, so the earlier email is given the key it would have had 11 minutes ago.)
update public.hub_email_outbox set dedupe_key = dedupe_key || '-earlier' where user_id = '00000000-0000-0000-0000-0000000000d1';
set local role authenticated;
select lives_ok($$ select public.hub_quote_set_after(pg_temp.q('q2'), jsonb_build_object('deposit_amount', '1920', 'deposit_due', public.hub_today() + 2, 'deposit_received_on', public.hub_today(), 'booking_number', 'TXM-88', 'balance_amount', '4480', 'balance_due', public.hub_today() + 30)) $$,
  'the team marks the deposit as received');
reset role;
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'), 2, 'a change later on is a second email');
select is((select status::text || stage_push_pending::text from public.hub_quote_requests where id = pg_temp.q('q2')), 'deposit_paidtrue', 'a received deposit moves the stage to Deposit received, and Zoho is owed it');

set local role authenticated;
select pg_temp.as_user('d1');
select is((select booking_number from public.hub_quote_after where quote_id = pg_temp.q('q2')), 'TXM-88', 'the advisor reads the details of their own request');
select pg_temp.as_user('d2');
select is((select count(*)::int from public.hub_quote_after), 0, 'another advisor reads nothing');
select throws_ok($$ update public.hub_quote_after set booking_number = 'x' $$, '42501', null, 'and nobody writes them directly');
select throws_ok($$ select count(*) from public.hub_quote_crm_notes $$, '42501', null, 'the notes for Zoho are for the server only');

-- A revised document after acceptance: the acceptance stands.
select pg_temp.as_user('d4');
select throws_ok($$ select public.hub_quote_send_options(pg_temp.q('q1'), '[{"name":"A","url":"https://x.test/a"},{"name":"B","url":"https://x.test/b"}]'::jsonb) $$,
  'P0001', null, 'options cannot be sent on an accepted request');
select lives_ok($$ select public.hub_quote_send_proposal(pg_temp.q('q1'), 'https://x.test/revised', 3950) $$, 'a revised document can');
select ok((select status = 'accepted' and accepted_proposal_id = pg_temp.q('p2') and accepted_option_id = pg_temp.q('o_carib') from public.hub_quote_requests where id = pg_temp.q('q1')),
  'the request stays accepted, with the version and option that were accepted');
select pg_temp.as_user('d1');
select lives_ok($$ select public.hub_quote_post_message(pg_temp.q('q1'), 'Can we add one night?') $$, 'the advisor can still write after acceptance');

-- ================================================================ closing
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'lost', 'price') $$, '42501', null, 'an advisor cannot use the team''s close');
select pg_temp.as_user('d4');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'not_now') $$, 'P0001', 'Choose the date to follow up.', 'Not now needs a follow-up date');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'not_now', null, null, public.hub_today() - 1) $$,
  'P0001', 'The follow-up date has already passed. Choose today or a later date.', 'which is not in the past');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'lost') $$, 'P0001', 'Choose a reason from the list.', 'Lost needs a reason');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'lost', 'too far') $$, 'P0001', 'Choose a reason from the list.', 'from the fixed list');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'lost', 'other') $$, 'P0001', 'Say in a few words why it was lost.', '"Other" needs a few words');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'booking_cancelled') $$,
  'P0001', 'Only an accepted request has a booking to cancel. Close this one as Not now or Lost.', 'a request that was never accepted has no booking to cancel');
select throws_ok($$ select public.hub_quote_staff_close(pg_temp.q('q1'), 'lost', 'price') $$,
  'P0001', 'This request was accepted. To close it, choose "The booking was cancelled".', 'an accepted request is not marked Lost');
select throws_ok($$ select public.hub_quote_staff_set_status(pg_temp.q('q1'), 'lost') $$,
  'P0001', 'This request was accepted. To close it, use "Close this request" and choose "The booking was cancelled".', 'not through the stage list either');
select lives_ok($$ select public.hub_quote_staff_set_status(pg_temp.q('q2'), 'cancelled') $$, 'cancelled from the stage list, an accepted request...');
select ok((select close_kind = 'booking_cancelled' and closed_from_status = 'deposit_paid' from public.hub_quote_requests where id = pg_temp.q('q2')), '... is recorded as a cancelled booking');
select public.hub_quote_reopen(pg_temp.q('q2'));

reset role;
delete from public.hub_email_outbox;
set local role authenticated;
select lives_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'not_now', null, 'Client waits for school dates', public.hub_today() + 20) $$, 'the team closes a request as Not now');
select lives_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'not_now', null, 'Client waits for school dates', public.hub_today() + 20) $$, 'twice is safe');
reset role;
select ok((select status = 'lost' and close_kind = 'not_now' and c.follow_up_on = public.hub_today() + 20 and c.close_note = 'Client waits for school dates' and closed_from_status = 'request' and not staff_unread and stage_push_pending
           from public.hub_quote_requests join public.hub_quote_closing c on c.quote_id = id where id = pg_temp.q('q3')),
  'it is Closed (Zoho: Closed Lost), with the follow-up date and the stage it came from, and waits for nobody');
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'), 0, 'Not now tells the advisor nothing unless asked to');
select is((select count(*)::int from public.hub_quote_messages where quote_id = pg_temp.q('q3') and body = 'TravelXM closed this request for now.'), 1, 'the conversation keeps one line about it');
select is((select count(*)::int from public.hub_quote_desk_lines() where quote_id = pg_temp.q('q3')), 0, 'a closed request is not in the daily summary, nor among the follow-ups before its date');
update public.hub_quote_closing set follow_up_on = public.hub_today() where quote_id = pg_temp.q('q3');
-- Why it was closed is the team's: a person who may read the request still cannot read this.
set local role authenticated;
select pg_temp.as_user('d1');
select is((select count(*)::int from public.hub_quote_requests where id = pg_temp.q('q3')), 1, 'the advisor reads their closed request');
select is((select count(*)::int from public.hub_quote_closing), 0, 'but not the team''s reason, note or follow-up date');
select ok((select close_note is null and close_reason is null and follow_up_on is null from public.hub_quote_list where id = pg_temp.q('q3')), 'not through the list either');
select hasnt_column('public', 'hub_quote_requests', 'close_note', 'the row the advisor reads has no note column');
select pg_temp.as_user('d4');
select ok((select close_note = 'Client waits for school dates' and follow_up_on = public.hub_today() from public.hub_quote_list where id = pg_temp.q('q3')), 'the team reads them in its list');
select throws_ok($$ update public.hub_quote_closing set close_note = 'x' $$, '42501', null, 'and nobody writes them directly');
reset role;
select is((select section from public.hub_quote_desk_lines() where quote_id = pg_temp.q('q3')), 'follow_up', 'on its follow-up date it is listed to follow up');
select is((select count(*)::int from public.hub_quote_desk_lines(3) where quote_id = pg_temp.q('q2') and section like '%_due'), 0,
  'a balance due in 30 days is not listed yet, and a deposit already received never is');
select is((select string_agg(section, ',' order by section) from public.hub_quote_desk_lines(30) where quote_id = pg_temp.q('q2') and section like '%_due'), 'balance_due',
  'the balance is listed once its date is within the days asked for');
update public.hub_quote_after set deposit_received_on = null, deposit_due = public.hub_today() - 2 where quote_id = pg_temp.q('q2');
select is((select section || ':' || amount::text from public.hub_quote_desk_lines(3) where quote_id = pg_temp.q('q2') and section like '%_due'), 'deposit_due:1920.00',
  'an overdue deposit is listed, with its amount');
set local role authenticated;
select throws_ok($$ select * from public.hub_quote_desk_lines() $$, '42501', null, 'the daily summary is read by the server only');
reset role;
select is((select string_agg(section || ':' || q.title, ',' order by q.title) from public.hub_quote_desk_lines() d join public.hub_quote_requests q on q.id = d.quote_id where d.section in ('first_answer', 'advisor_replied')),
  'first_answer:Advisor closes,advisor_replied:Options trip',
  'the daily summary lists who waits for a first answer and who replied');

-- The follow-up call ended in a no: Not now becomes Lost, and the advisor is told once.
set local role authenticated;
select pg_temp.as_user('d4');
select lives_ok($$ select public.hub_quote_staff_close(pg_temp.q('q3'), 'lost', 'chose_other', null, null, true) $$, 'a request closed as Not now can be closed as Lost');
reset role;
select ok((select close_kind = 'lost' and c.close_reason = 'chose_other' and c.follow_up_on is null and closed_from_status = 'request' from public.hub_quote_requests join public.hub_quote_closing c on c.quote_id = id where id = pg_temp.q('q3')),
  'the reason is a fixed key, and the stage it came from is kept');
select is((select count(*)::int from public.hub_email_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and payload ->> 'heading' = 'We have closed your quote request'), 1,
  'with "Tell the advisor" ticked, the advisor gets one email');
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q3') and note_key = 'close' and not added), 'Closed in the Hub: lost. Reason: Chose another company.',
  'the note waiting for Zoho says how it was closed, once');

-- Reopen.
set local role authenticated;
select pg_temp.as_user('d2');
select throws_ok($$ select public.hub_quote_reopen(pg_temp.q('q3')) $$, 'P0002', null, 'another advisor cannot reopen it');
select pg_temp.as_user('d1');
select lives_ok($$ select public.hub_quote_reopen(pg_temp.q('q3'), 'They can travel in June now.') $$, 'the advisor asks again');
select lives_ok($$ select public.hub_quote_reopen(pg_temp.q('q3')) $$, 'twice is safe');
reset role;
select ok((select status = 'request' and close_kind is null and closed_at is null and staff_unread from public.hub_quote_requests where id = pg_temp.q('q3'))
  and not exists (select 1 from public.hub_quote_closing where quote_id = pg_temp.q('q3')),
  'it is back at Request received, waiting for the team, with nothing left of the closing');
select is((select count(*)::int from public.hub_quote_messages where quote_id = pg_temp.q('q3') and body like 'Reopened by Olga Options on %'), 1, 'the conversation says who reopened it and when');

-- The advisor closes their own; a booking is cancelled; the team reopens that.
set local role authenticated;
select throws_ok($$ select public.hub_quote_advisor_close(pg_temp.q('q4'), 'price') $$, 'P0001', 'Choose a reason from the list.', 'the advisor chooses from their own three reasons');
select lives_ok($$ select public.hub_quote_advisor_close(pg_temp.q('q4'), 'chose_other') $$, 'the advisor closes their own request');
select throws_ok($$ select public.hub_quote_advisor_close(pg_temp.q('q1'), 'client_cancelled') $$,
  'P0001', 'This request can no longer be cancelled here. Send us a message instead.', 'but not one that was accepted');
select pg_temp.as_user('d4');
select lives_ok($$ select public.hub_quote_staff_close(pg_temp.q('q1'), 'booking_cancelled', 'client_cancelled') $$, 'the team closes an accepted request as "the booking was cancelled"');
select lives_ok($$ select public.hub_quote_reopen(pg_temp.q('q1')) $$, 'and can reopen it');
reset role;
select ok((select status = 'cancelled' and close_kind = 'advisor' and c.close_reason = 'chose_other' from public.hub_quote_requests join public.hub_quote_closing c on c.quote_id = id where id = pg_temp.q('q4')),
  'the advisor''s close is Cancelled, as before, with the reason kept');
select ok((select status = 'accepted' and accepted_option_id = pg_temp.q('o_carib') and close_kind is null from public.hub_quote_requests where id = pg_temp.q('q1')),
  'a booking the team reopens is accepted again, with its option');

-- What each ending writes on the Booking in Zoho.
select is((select title || ': ' || body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q4') and note_key = 'close'), 'Request closed by the advisor (Agents Hub): Reason: Chose another company.', 'the note says the advisor closed it');
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q1') and note_key = 'close'), 'Closed in the Hub: the booking was cancelled. Reason: The client cancelled the trip.', 'or that a booking was cancelled');
select set_config('hub.accept_option', '', true);
set local role authenticated;
select pg_temp.as_user('d4');
select public.hub_quote_reopen(pg_temp.q('q4'));
select public.hub_quote_staff_close(pg_temp.q('q4'), 'not_now', null, 'After the holidays', date '2099-03-03');
select public.hub_quote_set_after(pg_temp.q('q2'), '{"deposit_amount":"1260","deposit_due":"2027-03-03","deposit_received_on":"2026-01-02","balance_amount":"2940.5","balance_due":"2027-05-01","balance_received_on":"2026-01-03","booking_number":"TXM-88","note":"Flights not included"}'::jsonb);
reset role;
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q4') and note_key = 'close' and not added), E'Closed in the Hub: not now. Follow up on March 3, 2099.\nAfter the holidays', 'or not now, with the day and the note');
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q2') and note_key = 'after' and not added),
  E'Deposit: $1,260 due by March 3, 2027\nDeposit received: on January 2, 2026\nBalance: $2,940.50 due by May 1, 2027\nBalance received: on January 3, 2026\nBooking number: TXM-88\nNote: Flights not included', 'the payments note lists every detail');
set local role authenticated;
select public.hub_quote_set_after(pg_temp.q('q2'), '{}'::jsonb);
reset role;
select is((select body from public.hub_quote_crm_notes where quote_id = pg_temp.q('q2') and note_key = 'after' and not added), 'All details were removed.', 'and says so when they are removed');

-- Every stage: who may close it, and where a reopened request goes back to. Each try is undone.
create function pg_temp.try_close(p_status text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    update public.hub_quote_requests set status = p_status::public.hub_quote_status where id = pg_temp.q('q4') and status::text <> p_status;
    v := (public.hub_quote_advisor_close(pg_temp.q('q4'), 'chose_other')).status::text;
    raise exception 'undo %', v using errcode = 'UU000';
  exception when sqlstate 'UU000' then return v; when sqlstate 'P0001' then return 'no'; end;
end $f$;
create function pg_temp.try_reopen(p_who text, p_quote text, p_status text, p_from text) returns text language plpgsql as $f$
declare v text;
begin
  perform pg_temp.as_user(p_who);
  begin
    alter table public.hub_quote_requests disable trigger user;
    update public.hub_quote_requests set status = p_status::public.hub_quote_status, closed_from_status = p_from::public.hub_quote_status, accepted_proposal_id = null, accepted_option_id = null where id = pg_temp.q(p_quote);
    v := (public.hub_quote_reopen(pg_temp.q(p_quote))).status::text;
    raise exception 'undo' using errcode = 'UU000';
  exception when sqlstate 'UU000' then return v; end;
end $f$;
select pg_temp.as_user('d1');
select is((select string_agg(s || ':' || pg_temp.try_close(s), ' ' order by n) from unnest(array['request', 'quoted', 'renegotiating', 'accepted', 'deposit_paid', 'booked', 'completed']) with ordinality t(s, n)),
  'request:cancelled quoted:cancelled renegotiating:cancelled accepted:no deposit_paid:no booked:no completed:no', 'the advisor closes their own request until a quote is accepted');
-- q1 has a quote, q3 has none.
select is((select string_agg(pg_temp.try_reopen('d4', 'q1', 'lost', s), ' ' order by n) from unnest(array['request', 'quoted', 'renegotiating', 'accepted', 'deposit_paid', 'booked', null, 'lost', 'completed']) with ordinality t(s, n)),
  'request quoted renegotiating accepted deposit_paid booked renegotiating renegotiating renegotiating', 'the team''s reopen goes back to the stage it was closed from, or to Changes requested');
select is((select string_agg(pg_temp.try_reopen('d4', 'q3', 'cancelled', s), ' ' order by n) from unnest(array['quoted', null, 'completed']) with ordinality t(s, n)),
  'request request request', 'with no quote it goes back to Request received');
select is((select string_agg(pg_temp.try_reopen('d1', 'q1', 'cancelled', s), ' ' order by n) from unnest(array['request', 'quoted', 'accepted', null]) with ordinality t(s, n)),
  'request renegotiating renegotiating renegotiating', 'the advisor''s hands it back to the team, with nothing accepted');
select is(pg_temp.try_reopen('d1', 'q3', 'lost', null), 'request', 'and to Request received when no quote was ever sent');
select is(pg_temp.try_reopen('d4', 'q1', 'quoted', 'request'), 'quoted', 'a request that is open stays where it is');

select * from finish();
rollback;
