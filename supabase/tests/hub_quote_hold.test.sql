-- pgTAP suite for 20261225000010_hub_quote_hold.sql: what the team does waits
-- a few minutes, can be undone, leaves as one email, or leaves later.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;
update public.hub_quote_desk_settings set hold_minutes = 5;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'hana@test.dev', now(), '{"first_name":"Hana","last_name":"Hold"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'tina@test.dev', now(), '{"first_name":"Tina","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000a1', '{}'::jsonb, 'crm');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q(p text) returns bigint language sql as $$ select current_setting('test.' || p)::bigint $$;
-- What reached the advisor so far.
create function pg_temp.mail(p text) returns int language sql security definer as $$ select count(*)::int from public.hub_email_outbox where payload ->> 'href' = '/quotes/' || pg_temp.q(p) $$;

set local role authenticated;
select pg_temp.as_user('a1');
select set_config('test.q1', (public.create_hub_quote('{"title":"Held trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000aaa1')).id::text, true);
select set_config('test.q2', (public.create_hub_quote('{"title":"Later trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000aaa2')).id::text, true);
-- One transaction has one clock: what the new requests themselves sent is cleared, as if it were earlier.
reset role;
delete from public.hub_email_outbox;
delete from public.hub_notifications;
delete from public.hub_quote_messages;
set local role authenticated;

-- ================================================================ who may
select throws_ok($$ select public.hub_quote_hold(pg_temp.q('q1'), 'message', '{"body":"hi"}') $$, '42501', null, 'an advisor cannot hold');
select throws_ok($$ select public.hub_quote_preview(pg_temp.q('q1')) $$, '42501', null, 'nor preview');
select throws_ok($$ select public.hub_quote_release_due() $$, '42501', null, 'nor release');

-- ================================================================ on hold
select pg_temp.as_user('a4');
select set_config('test.h1', (public.hub_quote_hold(pg_temp.q('q1'), 'proposal', '{"url":"https://x.test/1","total_price":1000,"note":"First version"}')).id::text, true);
select is((select state || ' ' || next_status || ' ' || tells from public.hub_quote_held where id = pg_temp.q('h1')), 'held quoted true', 'the quote waits, and the team sees where it will stand');
select is((select release_at from public.hub_quote_held where id = pg_temp.q('h1')), now() + interval '5 minutes', 'for five minutes');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q1')), 'request', 'the request itself has not moved');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = pg_temp.q('q1')), 0, 'no quote exists yet');
select is((select stage_push_pending from public.hub_quote_requests where id = pg_temp.q('q1')), false, 'Zoho has nothing to be told');
select is(pg_temp.mail('q1'), 0, 'and no email is queued');
select is((select held_count || ' ' || held_status from public.hub_quote_list where id = pg_temp.q('q1')), '1 quoted', 'the list knows it is waiting to leave');
select pg_temp.as_user('a1');
select is((select count(*)::int from public.hub_quote_held), 0, 'the advisor reads nothing of what waits');
select is((select count(*)::int from public.hub_notifications), 0, 'and their bell is silent');
select pg_temp.as_user('a4');

-- ================================================================ mistakes are said at once
select throws_ok($$ select public.hub_quote_hold(pg_temp.q('q1'), 'proposal', '{}') $$, 'P0001', 'Add the link to the quote or upload the PDF', 'a quote with nothing in it is refused now');
select throws_ok($$ select public.hub_quote_hold(pg_temp.q('q2'), 'status', '{"status":"quoted"}') $$, 'P0001', null, 'a stage that needs a quote is refused now');
select is((select count(*)::int from public.hub_quote_held where state = 'held'), 1, 'and a refused action does not wait');

-- ================================================================ undo
select lives_ok($$ select public.hub_quote_hold(pg_temp.q('q1'), 'valid_until', jsonb_build_object('valid_until', public.hub_today() + 20)) $$, 'a new date for a quote still on hold');
select throws_ok($$ select public.hub_quote_undo(pg_temp.q('h1')) $$, 'P0001', 'Something newer depends on this. Undo the newer one first.', 'the quote cannot go while the date needs it');
select lives_ok($$ select public.hub_quote_undo((select max(id) from public.hub_quote_held where state = 'held')) $$, 'the newer one is undone');
select is((public.hub_quote_undo(pg_temp.q('h1'))).args ->> 'note', 'First version', 'then the quote, and the form gets back what was written');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q1')) || (select count(*) from public.hub_quote_messages where quote_id = pg_temp.q('q1')), 'request0', 'as if it never happened');
select is(public.hub_quote_send_now(pg_temp.q('q1')), 0, 'nothing is left to send');

-- ================================================================ the wait restarts, up to 15 minutes
select public.hub_quote_hold(pg_temp.q('q1'), 'message', '{"body":"One"}');
reset role;
update public.hub_quote_held set created_at = now() - interval '12 minutes' where state = 'held';
set local role authenticated;
select is((public.hub_quote_hold(pg_temp.q('q1'), 'message', '{"body":"Two"}')).release_at, now() + interval '3 minutes', 'a new message restarts the wait, but never past 15 minutes');
select is((select count(distinct release_at)::int from public.hub_quote_held where state = 'held'), 1, 'and all of them leave together');

-- ================================================================ preview keeps nothing
select public.hub_quote_hold(pg_temp.q('q1'), 'proposal', '{"url":"https://x.test/2","total_price":2000}');
select set_config('test.preview', public.hub_quote_preview(pg_temp.q('q1'))::text, true);
select is(current_setting('test.preview')::jsonb #>> '{quote,status}', 'quoted', 'the preview shows the request as the advisor will find it');
select is(jsonb_array_length(current_setting('test.preview')::jsonb -> 'proposals'), 1, 'with the quote');
select is(jsonb_array_length(current_setting('test.preview')::jsonb #> '{email,payload,items}'), 3, 'and one email with three things in it');
select is(pg_temp.mail('q1') || ' ' || (select count(*) from public.hub_quote_proposals where quote_id = pg_temp.q('q1')), '0 0', 'and nothing of it is kept');

-- ================================================================ one email
select is(public.hub_quote_send_now(pg_temp.q('q1')), 3, 'send now: all three leave');
select is(pg_temp.mail('q1'), 1, 'as one email');
reset role;
select is((select subject from public.hub_email_outbox where payload ->> 'href' = '/quotes/' || pg_temp.q('q1')), 'Your quote is ready · Request #' || pg_temp.q('q1'), 'titled by the most important one');
select is((select payload -> 'items' ->> 0 || (payload -> 'items' ->> 1) from public.hub_email_outbox where payload ->> 'href' = '/quotes/' || pg_temp.q('q1')),
  '{"body": "One", "title": "Message from TravelXM"}{"body": "Two", "title": "Message from TravelXM"}', 'with the messages in order');
select is((select count(*) || ' ' || max(updates) from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000a1'), '1 3', 'and one line in the bell, standing for three');
select is((select sender_id from public.hub_quote_messages where quote_id = pg_temp.q('q1') and body = 'One'), '00000000-0000-0000-0000-0000000000a4'::uuid, 'signed by who wrote it');
set local role authenticated;
select pg_temp.as_user('a4');
select throws_ok($$ select public.hub_quote_undo((select max(id) from public.hub_quote_held where state = 'released')) $$, 'P0001', 'This has already been sent, so it can no longer be undone.', 'after it leaves there is no undo');
select is(auth.uid(), '00000000-0000-0000-0000-0000000000a4'::uuid, 'and the session is still the person who pressed it');

-- ================================================================ the advisor was faster
select public.hub_quote_hold(pg_temp.q('q1'), 'proposal', '{"url":"https://x.test/3","total_price":3000}');
select pg_temp.as_user('a1');
select public.hub_quote_accept(pg_temp.q('q1'), (select id from public.hub_quote_proposals where quote_id = pg_temp.q('q1')));
reset role;
update public.hub_quote_held set release_at = now() - interval '1 second' where state = 'held';
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.hub_quote_release_due()), 1, 'the cron looks at the request');
select is((select state from public.hub_quote_held where args ->> 'url' = 'https://x.test/3'), 'failed', 'a new version does not land on a quote accepted meanwhile');
select is((select count(*)::int from public.hub_quote_proposals where quote_id = pg_temp.q('q1')), 1, 'the accepted one stands');
select is((select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000a4' and title = 'Something you sent did not leave'), 1, 'and the sender is told');

-- ================================================================ later
set local role authenticated;
select pg_temp.as_user('a4');
select throws_ok($$ select public.hub_quote_hold(pg_temp.q('q2'), 'message', '{"body":"x"}', now() - interval '1 minute') $$, 'P0001', 'That time has already passed. Choose a later one.', 'later is later');
select throws_ok($$ select public.hub_quote_hold(pg_temp.q('q2'), 'proposal', jsonb_build_object('url', 'https://x.test/9', 'valid_until', public.hub_today() + 1), now() + interval '5 days') $$, 'P0001', null, 'a quote is not planned for after it expires');
select set_config('test.h2', (public.hub_quote_hold(pg_temp.q('q2'), 'proposal', '{"url":"https://x.test/4"}', now() + interval '1 day')).id::text, true);
select public.hub_quote_hold(pg_temp.q('q2'), 'message', '{"body":"The quote comes tomorrow"}');
select is((select held_until is not null and scheduled_for = now() + interval '1 day' and held_status = 'request' from public.hub_quote_list where id = pg_temp.q('q2')), true, 'the list tells the two apart');
select is(public.hub_quote_send_now(pg_temp.q('q2')), 1, 'send now lets the message go');
select is((select state from public.hub_quote_held where id = pg_temp.q('h2')), 'held', 'and leaves the planned quote where it is');
select is(public.hub_quote_send_now(pg_temp.q('q2'), pg_temp.q('h2')), 1, 'until it is sent by name');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q('q2')), 'quoted', 'and then it is a quote like any other');

-- ================================================================ entered for an advisor, with someone in copy
select set_config('test.q3', (public.hub_quote_create_held('00000000-0000-0000-0000-0000000000a1', '{"title":"By email","adults":2}', '00000000-0000-0000-0000-00000000aaa3', 'proposal', '{"url":"https://x.test/5"}')).id::text, true);
select is(pg_temp.mail('q3'), 0, 'a request entered with its quote tells nobody yet');
select public.hub_quote_colleague_add(pg_temp.q('q3'), 'boss@test.dev', 'Bo Boss');
reset role;
select ok((select not_before > now() + interval '5 minutes' from public.hub_email_outbox where to_email = 'boss@test.dev'), 'the introduction of the person in copy waits for it');
select is((select count(*)::int from public.claim_hub_email_outbox(50, 'quote') where to_email = 'boss@test.dev'), 0, 'and is not sent early');
update public.hub_email_outbox set claimed_at = null;
set local role authenticated;
select pg_temp.as_user('a4');
select is(public.hub_quote_send_now(pg_temp.q('q3')), 2, 'it leaves');
reset role;
select is((select string_agg(to_email || ':' || (payload ->> 'heading') || ':' || coalesce(payload ->> 'intro', ''), ' | ' order by to_email) from public.hub_email_outbox where payload ->> 'href' = '/quotes/' || pg_temp.q('q3')),
  'boss@test.dev:Your quote is ready:true | hana@test.dev:Your quote is ready:', 'one email each, and no "we are working on it"');
set local role authenticated;
select pg_temp.as_user('a4');
select is((public.hub_quote_create_held('00000000-0000-0000-0000-0000000000a1', '{"title":"By email","adults":2}', '00000000-0000-0000-0000-00000000aaa3', 'proposal', '{"url":"https://x.test/5"}')).id, pg_temp.q('q3'), 'pressed twice it is one request');
select is((select count(*)::int from public.hub_quote_held where quote_id = pg_temp.q('q3')), 2, 'and nothing more waits');

-- ================================================================ the setting
select throws_ok($$ select public.hub_quote_desk_save_hold(16) $$, 'P0001', 'Choose between 0 and 15 minutes.', 'fifteen minutes at most');
select is(public.hub_quote_desk_save_hold(0), 0, 'zero turns the wait off');
select is((public.hub_quote_hold(pg_temp.q('q3'), 'message', '{"body":"At once"}')).state, 'released', 'and then things leave at once');

select * from finish();
rollback;
