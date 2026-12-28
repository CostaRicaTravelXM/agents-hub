-- pgTAP suite for 20261227000020_hub_quote_second_deal.sql: a deal that starts over on
-- the same request, accepting again, and "Stop these emails".
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'olga@test.dev', now(), '{"first_name":"Olga","last_name":"Again"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000d4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000d1', '{}'::jsonb, 'crm');
delete from public.hub_email_outbox;

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q() returns bigint language sql as $$ select current_setting('test.q')::bigint $$;
create function pg_temp.stage() returns text language sql security definer as $$ select status::text from public.hub_quote_requests where id = pg_temp.q() $$;
create function pg_temp.proposal() returns bigint language sql security definer as $$ select id from public.hub_quote_proposals where quote_id = pg_temp.q() order by version desc limit 1 $$;
create function pg_temp.told(p text) returns int language sql security definer as $$ select count(*)::int from public.hub_email_outbox where payload ->> 'heading' = p $$;

set local role authenticated;
select pg_temp.as_user('d1');
select set_config('test.q', (public.create_hub_quote('{"title":"Second deal","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000cccd')).id::text, true);
select public.hub_quote_colleague_add(pg_temp.q(), 'owner@agency.dev', 'Owen Owner');
select pg_temp.as_user('d4');
select public.hub_quote_send_proposal(pg_temp.q(), 'https://x.test/quote', 4999.50);

-- ================================================================ accepting, and accepting again
select pg_temp.as_user('d1');
select public.hub_quote_accept(pg_temp.q(), pg_temp.proposal());
select public.hub_quote_accept(pg_temp.q(), pg_temp.proposal());
select is(pg_temp.told('We received your acceptance'), 1, 'a double click sends one receipt');
select is(pg_temp.told('The quote was accepted'), 1, 'and one note to the person in copy');

-- That acceptance was a day ago (inside this test the clock does not move), and the team takes the quote back.
reset role;
update public.hub_email_outbox set dedupe_key = replace(dedupe_key, ':' || extract(epoch from now())::bigint, ':' || extract(epoch from now() - interval '1 day')::bigint) where dedupe_key like '%:accepted:%';
set local role authenticated;
select pg_temp.as_user('d4');
select public.hub_quote_staff_set_status(pg_temp.q(), 'quoted');
select pg_temp.as_user('d1');
select public.hub_quote_accept(pg_temp.q(), pg_temp.proposal());
select is(pg_temp.told('We received your acceptance'), 2, 'accepting again after the quote went back sends a new receipt');
select is(pg_temp.told('The quote was accepted'), 2, 'and tells the person in copy again');

-- ================================================================ only a new deposit date moves the stage
select pg_temp.as_user('d4');
select public.hub_quote_set_after(pg_temp.q(), '{"deposit_amount":"1500"}');
select is(pg_temp.stage(), 'accepted', 'an amount alone moves nothing');
select public.hub_quote_set_after(pg_temp.q(), jsonb_build_object('deposit_amount', '1500', 'deposit_received_on', public.hub_today() - 3, 'booking_number', 'BK-77'));
select is(pg_temp.stage(), 'deposit_paid', 'the day the deposit arrived moves the request');
select public.hub_quote_staff_set_status(pg_temp.q(), 'accepted');
select public.hub_quote_set_after(pg_temp.q(), jsonb_build_object('deposit_amount', '1500', 'deposit_received_on', public.hub_today() - 3, 'booking_number', 'BK-77', 'note', 'Call the hotel'));
select is(pg_temp.stage(), 'accepted', 'a note saved with that day already there does not');
select public.hub_quote_set_after(pg_temp.q(), jsonb_build_object('deposit_amount', '1500', 'deposit_received_on', public.hub_today() - 2, 'booking_number', 'BK-77', 'note', 'Call the hotel'));
select is(pg_temp.stage(), 'deposit_paid', 'a changed day does');

-- ================================================================ the team reopens: the same deal goes on
select public.hub_quote_staff_close(pg_temp.q(), 'booking_cancelled', null, null, null, true);
select is(pg_temp.told('Your booking was cancelled'), 1, 'the advisor is told that the booking was cancelled');
reset role;
select ok((select payload ->> 'body' like '%open the request and press "Ask again for new dates".' from public.hub_email_outbox where payload ->> 'heading' = 'Your booking was cancelled'),
  'and to press the button that is on the request');
set local role authenticated;
select public.hub_quote_reopen(pg_temp.q());
select is(pg_temp.stage(), 'deposit_paid', 'the team reopens it where it was');
select is((select booking_number from public.hub_quote_after where quote_id = pg_temp.q()), 'BK-77', 'with its payment and booking details');
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q() and kind = 'note'), 0, 'and no note about them');

-- ================================================================ the advisor reopens: a new deal
select public.hub_quote_staff_close(pg_temp.q(), 'booking_cancelled');
select pg_temp.as_user('d1');
select public.hub_quote_reopen(pg_temp.q(), 'They can travel in June');
select is(pg_temp.stage(), 'renegotiating', 'the advisor asks again');
select is((select count(*)::int from public.hub_quote_after where quote_id = pg_temp.q()), 0, 'the old payments and booking number are gone from the request');
select is((select count(*)::int from public.hub_quote_staff_notes), 0, 'the advisor cannot read what the team keeps');
select pg_temp.as_user('d4');
select ok((select body like 'Payment and booking details of the earlier booking.%' || E'\nDeposit: $1,500\nDeposit received: on %\nBooking number: BK-77\nNote: Call the hotel'
           from public.hub_quote_staff_notes where quote_id = pg_temp.q() and kind = 'note'), 'the team keeps them as a private note');
select public.hub_quote_send_proposal(pg_temp.q(), 'https://x.test/june', 6100);
select pg_temp.as_user('d1');
select public.hub_quote_accept(pg_temp.q(), pg_temp.proposal());
select pg_temp.as_user('d4');
select public.hub_quote_set_after(pg_temp.q(), '{"note":"Passports asked for"}');
select is(pg_temp.stage(), 'accepted', 'saving a note on the new deal does not say its deposit arrived');
select public.hub_quote_staff_close(pg_temp.q(), 'booking_cancelled');
reset role;
delete from public.hub_quote_after where quote_id = pg_temp.q();
set local role authenticated;
select pg_temp.as_user('d1');
select public.hub_quote_reopen(pg_temp.q());
reset role;
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q() and kind = 'note'), 1, 'with nothing recorded there is no empty note');

-- ================================================================ "Stop these emails"
create function pg_temp.person(p text) returns public.hub_quote_colleagues language sql as $$ select * from public.hub_quote_colleagues where quote_id = pg_temp.q() and email = p order by id desc limit 1 $$;
select set_config('test.stop', (pg_temp.person('owner@agency.dev')).stop_token::text, true);
set local role authenticated;
select public.hub_quote_colleague_remove(id) from public.hub_quote_colleagues where quote_id = pg_temp.q();
reset role;
select is((pg_temp.person('owner@agency.dev')).removed_by, 'advisor', 'the advisor takes someone out of copy');
select ok(public.hub_quote_colleague_stop(current_setting('test.stop')::uuid), 'who then presses "Stop these emails" in an older email');
select is((pg_temp.person('owner@agency.dev')).removed_by, 'self', 'and that is what is kept');
set local role authenticated;
select throws_ok($$ select public.hub_quote_colleague_add(pg_temp.q(), 'owner@agency.dev') $$, 'P0001', 'This person asked us to stop emails about this quote, so they cannot be added again.', 'so nobody adds them again');

-- Taken out, added again, and then the button of an email from the first time.
select public.hub_quote_colleague_add(pg_temp.q(), 'rep@agency.dev');
reset role;
select set_config('test.stop', (pg_temp.person('rep@agency.dev')).stop_token::text, true);
set local role authenticated;
select public.hub_quote_colleague_remove((select max(id) from public.hub_quote_colleagues where quote_id = pg_temp.q()));
select public.hub_quote_colleague_add(pg_temp.q(), 'rep@agency.dev');
reset role;
select ok((pg_temp.person('rep@agency.dev')).removed_at is null, 'someone taken out by the advisor can be added again');
select ok(public.hub_quote_colleague_stop(current_setting('test.stop')::uuid), 'the button of an email from the first time');
select is((select count(*)::int from public.hub_quote_colleagues where quote_id = pg_temp.q() and email = 'rep@agency.dev' and removed_by = 'self'), 2, 'stops them for good');
select ok(not public.hub_quote_colleague_stop('00000000-0000-0000-0000-00000000dead'), 'a link that belongs to nobody changes nothing');

select * from finish();
rollback;
