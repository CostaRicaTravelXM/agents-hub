-- pgTAP suite for 20261228000010_hub_quote_email_thread.sql and 20261228000020_hub_inbound_emails.sql.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- Everything here is rolled back at the end.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'bob@test.dev', now(), '{"first_name":"Bob","last_name":"Other"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000e4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e2', '{}'::jsonb, 'crm');
insert into public.hub_profile_emails (user_id, email) values ('00000000-0000-0000-0000-0000000000e1', 'ana.second@test.dev');

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q() returns bigint language sql as $$ select current_setting('test.q')::bigint $$;
create function pg_temp.mail(p text) returns bigint language sql security definer as $$ select id from public.hub_inbound_emails where zoho_id = p $$;

set local role authenticated;
select pg_temp.as_user('e1');
select set_config('test.q', (public.create_hub_quote('{"title":"Thread trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000eeee')).id::text, true);
select public.hub_quote_colleague_add(pg_temp.q(), 'owner@agency.dev', 'Owen Owner');
select throws_ok($$ select * from public.hub_quote_email_thread(pg_temp.q()) $$, '42501', null, 'an advisor cannot ask for the thread');

-- ================================================================ one subject per request
reset role;
select is((select count(*)::int from public.hub_quote_email_thread(pg_temp.q(), true)), 0, 'with no Booking number yet the first email can wait');
update public.hub_quote_requests set zoho_deal_number = 'Booking-0971' where id = pg_temp.q();
select is((select subject from public.hub_quote_email_thread(pg_temp.q(), true)), 'Booking-0971 · Thread trip', 'then the subject has the number and the trip');
update public.hub_quote_requests set title = 'New name', zoho_deal_number = 'Booking-1' where id = pg_temp.q();
select is((select subject from public.hub_quote_email_thread(pg_temp.q())), 'Booking-0971 · Thread trip', 'and never changes afterwards');

-- ================================================================ emails that arrive
insert into public.hub_inbound_emails (zoho_id, message_id, from_email, from_name, subject, body, full_text, attachments, received_at, known_as) values
  ('m1', '<1@x>', 'ana.second@test.dev', 'Ana', 'Re: trip', 'Two rooms please', 'Two rooms please > old', '[]', now() - interval '5 minutes', 'hub'),
  ('m2', '<2@x>', 'owner@agency.dev', 'O. Owner', 'Re: trip', 'Looks good', 'Looks good', '[]', now(), 'hub'),
  ('m3', '<3@x>', 'hotel@supplier.dev', 'Hotel', 'Net rates', 'Net 120', 'Net 120', '[{"name":"rates.pdf"}]', now(), null),
  ('m4', '<4@x>', 'bob@test.dev', 'Bob', 'FW: Re: Family of four', 'We want a quote', 'We want a quote', '[{"name":"list.pdf"}]', now(), 'hub'),
  ('m5', '<5@x>', 'shop@spam.dev', 'Shop', 'Offer', 'Buy', 'Buy', '[]', now(), null),
  ('m6', '<6@x>', 'old@unknown.dev', 'Old', 'Old one', 'Private words', 'Private words', '[]', now() - interval '31 days', null),
  ('m7', '<7@x>', 'old@advisor.dev', 'Old advisor', 'Old one', 'Still here', 'Still here', '[]', now() - interval '31 days', 'zoho');
delete from public.hub_notifications;

set local role authenticated;
select pg_temp.as_user('e1');
select is((select count(*)::int from public.hub_inbound_emails), 0, 'an advisor reads no email of the mailbox');
select throws_ok($$ select public.hub_inbound_place(1, pg_temp.q()) $$, '42501', null, 'and cannot place one');
select throws_ok($$ select public.hub_inbound_dismiss(1) $$, '42501', null, 'or take one off the list');
select throws_ok($$ select public.hub_inbound_start_request(1, pg_temp.q()) $$, '42501', null, 'or start a request from one');

-- The Hub itself places an answer.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(public.hub_inbound_place(pg_temp.mail('m1'), pg_temp.q()), 'message', 'an answer from the advisor''s second address joins the conversation');
select ok((select via_email and not from_staff and sender_id = '00000000-0000-0000-0000-0000000000e1' and sender_name is null and body = 'Two rooms please' from public.hub_quote_messages where inbound_id = pg_temp.mail('m1')), 'as the advisor, with only the new text');
select ok((select staff_unread and waiting_since is not null from public.hub_quote_requests where id = pg_temp.q()), 'and the request waits for the team');
select ok((select count(*) > 0 from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000e4' and title = 'New message on a quote'), 'who hear about it in the bell');
select is(public.hub_inbound_place(pg_temp.mail('m2'), pg_temp.q()), 'message', 'a person in copy joins it too');
select is((select sender_name from public.hub_quote_messages where inbound_id = pg_temp.mail('m2')), 'Owen Owner', 'with their own name');
select throws_ok($$ select public.hub_inbound_place(pg_temp.mail('m2'), pg_temp.q()) $$, 'P0001', null, 'the same email is never placed twice');

-- A person places one from a stranger.
reset role;
set local role authenticated;
select pg_temp.as_user('e4');
select is(public.hub_inbound_place(pg_temp.mail('m3'), pg_temp.q()), 'note', 'an email from anyone else becomes a private note');
select ok((select body like 'Email from Hotel <hotel@supplier.dev>%Net 120' from public.hub_quote_staff_notes where quote_id = pg_temp.q() order by id desc limit 1), 'that says who wrote it');
select ok((select files_pending from public.hub_inbound_emails where zoho_id = 'm3'), 'and its files are to be copied');
reset role;
insert into public.hub_quote_files (quote_id, message_id, inbound_id, name, size, path) values
  (pg_temp.q(), null, pg_temp.mail('m3'), 'rates.pdf', 10, 'test/rates'),
  (pg_temp.q(), (select id from public.hub_quote_messages where inbound_id = pg_temp.mail('m1')), pg_temp.mail('m1'), 'passport.pdf', 10, 'test/passport');
set local role authenticated;
select pg_temp.as_user('e1');
select is((select string_agg(body, '|') from public.hub_quote_messages where body like '%Net 120%'), null, 'the advisor never reads the supplier''s email');
select is((select string_agg(name, ',') from public.hub_quote_files), 'passport.pdf', 'nor its file, only the ones in the conversation');
select pg_temp.as_user('e2');
select is((select count(*)::int from public.hub_quote_files), 0, 'another advisor sees no file at all');

-- ================================================================ a request made from an email
select set_config('test.q2', (public.create_hub_quote('{"title":"Bob trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000eeef')).id::text, true);
select pg_temp.as_user('e4');
select lives_ok($$ select public.hub_inbound_start_request(pg_temp.mail('m4'), current_setting('test.q2')::bigint) $$, 'a request is started from an email');
select lives_ok($$ select public.hub_inbound_start_request(pg_temp.mail('m4'), current_setting('test.q2')::bigint) $$, 'pressed twice it is the same one');
reset role;
select results_eq($$ select subject, reply_to from public.hub_quote_email_thread(current_setting('test.q2')::bigint) $$, $$ values ('Re: Family of four', '<4@x>') $$, 'the Hub answers in the thread the advisor started');

-- ================================================================ not about a request
set local role authenticated;
select public.hub_inbound_dismiss(pg_temp.mail('m5'));
select is((select state from public.hub_inbound_emails where zoho_id = 'm5'), 'dismissed', 'it leaves the list');
select public.hub_inbound_dismiss(pg_temp.mail('m5'), true);
select is((select state from public.hub_inbound_emails where zoho_id = 'm5'), 'assign', 'and Undo brings it back');
select public.hub_inbound_dismiss(pg_temp.mail('m5'));
select throws_ok($$ select public.hub_inbound_clean() $$, '42501', null, 'only the Hub itself cleans up');
reset role;
update public.hub_inbound_emails set handled_at = now() - interval '2 days' where zoho_id = 'm5';
select public.hub_inbound_clean();
select ok((select body = '' and full_text is null and message_id is not null from public.hub_inbound_emails where zoho_id = 'm5'), 'a day later its text is gone from the Hub');
select ok((select body = '' and state = 'dismissed' from public.hub_inbound_emails where zoho_id = 'm6'), 'like that of a stranger nobody picked in a month');
select is((select body from public.hub_inbound_emails where zoho_id = 'm7'), 'Still here', 'an advisor''s email waits as long as it takes');

-- ================================================================ one look at a time
delete from public.hub_mailbox_state;
select is((select count(*)::int from public.hub_mailbox_claim()) + (select count(*)::int from public.hub_mailbox_claim()), 1, 'two looks at the mailbox never overlap');

select * from finish();
rollback;
