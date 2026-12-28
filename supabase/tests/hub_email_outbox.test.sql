-- pgTAP suite for the email queue rules in 20261222000002_hub_email_outbox_rules.sql.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- Everything here is rolled back at the end.
delete from public.hub_email_outbox;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'o-ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'o-ben@test.dev', now(), '{"first_name":"Ben","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'o-sam@test.dev', now(), '{"first_name":"Sam","last_name":"Staff"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f3';
delete from public.hub_email_outbox;

-- ---------------------------------------------------------------- a worker that died on its last try
insert into public.hub_email_outbox (to_email, kind, subject, attempts, claimed_at) values
  ('stuck@test.dev', 'quote', 'Died on the fifth try', 5, now() - interval '1 hour'),
  ('busy@test.dev', 'quote', 'Fifth try under way', 5, now() - interval '1 minute');
select is((select count(*)::int from public.claim_hub_email_outbox(10)), 0, 'an email out of tries is not taken again');
select is((select status || ': ' || last_error from public.hub_email_outbox where to_email = 'stuck@test.dev'), 'failed: Stopped after 5 tries: the last one never finished.',
  'it is marked failed, with the reason, instead of waiting for ever');
select is((select status from public.hub_email_outbox where to_email = 'busy@test.dev'), 'pending', 'one whose last try is still under way is left alone');
delete from public.hub_email_outbox;

-- ---------------------------------------------------------------- unsubscribed after it was queued
select public.hub_notify('00000000-0000-0000-0000-0000000000f1', 'announcement', 'Green season', 'Rates are open.', '/offers', true);
select public.hub_notify('00000000-0000-0000-0000-0000000000f2', 'announcement', 'Green season', 'Rates are open.', '/offers', true);
select public.hub_notify('00000000-0000-0000-0000-0000000000f1', 'quote', 'Your quote is ready', 'Open it.', '/quotes/1', true);
select is((select count(*)::int from public.hub_email_outbox where status = 'pending'), 3, 'two announcements and a quote email are queued');
insert into public.hub_notification_prefs (user_id, announcement_emails) values ('00000000-0000-0000-0000-0000000000f1', false)
on conflict (user_id) do update set announcement_emails = false;

select is((select string_agg(to_email, ',' order by to_email) from public.claim_hub_email_outbox(10, 'announcement')), 'o-ben@test.dev',
  'the announcement to the advisor who has since unsubscribed is not taken');
select is((select status || ': ' || last_error from public.hub_email_outbox where to_email = 'o-ana@test.dev' and kind = 'announcement'),
  'skipped: Not sent: the advisor stopped announcement emails before its turn came.', 'it is marked skipped, with the reason');
select is((select string_agg(to_email, ',') from public.claim_hub_email_outbox(10, 'quote')), 'o-ana@test.dev', 'the email about their own quote still goes');
delete from public.hub_email_outbox;

-- ---------------------------------------------------------------- the daily limit
-- 3 already sent today, 1 sent yesterday, and 4 announcements, 1 quote email and 1 system email waiting.
insert into public.hub_email_outbox (to_email, kind, subject, status, sent_at) values
  ('a@test.dev', 'quote', 'Sent today 1', 'sent', now()),
  ('a@test.dev', 'announcement', 'Sent today 2', 'sent', now()),
  ('a@test.dev', 'system', 'Sent today 3', 'sent', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'),
  ('a@test.dev', 'announcement', 'Sent yesterday', 'sent', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - interval '1 second');
insert into public.hub_email_outbox (to_email, kind, subject, created_at) values
  ('n1@test.dev', 'announcement', 'News', now() - interval '4 minutes'),
  ('n2@test.dev', 'announcement', 'News', now() - interval '3 minutes'),
  ('n3@test.dev', 'announcement', 'News', now() - interval '2 minutes'),
  ('n4@test.dev', 'announcement', 'News', now() - interval '1 minute'),
  ('q1@test.dev', 'quote', 'Your quote is ready', now()),
  ('s1@test.dev', 'system', 'A system email', now());

select is(public.hub_emails_sent_today(), 3, 'emails sent since midnight UTC are counted, and yesterday''s are not');
select is((select string_agg(to_email, ',' order by to_email) from public.claim_hub_email_outbox(10, 'announcement', 5)), 'n1@test.dev,n2@test.dev',
  'with a limit of 5 a day and 3 sent, two announcements leave, the oldest first');
select is((select count(*)::int from public.claim_hub_email_outbox(10, 'announcement', 5)), 0,
  'a second run at the same moment takes none: the two on their way count');
update public.hub_email_outbox set status = 'sent', sent_at = now(), claimed_at = null where to_email in ('n1@test.dev', 'n2@test.dev');
select is((select count(*)::int from public.claim_hub_email_outbox(10, 'announcement', 5)), 0, 'at the limit, announcements wait for tomorrow');
select is((select count(*)::int from public.hub_email_outbox where kind = 'announcement' and status = 'pending' and attempts = 0), 2, 'they stay in the queue, untouched');
select is((select string_agg(to_email, ',') from public.claim_hub_email_outbox(10, 'quote', 5)), 'q1@test.dev', 'an email about a quote is sent whatever the count');
select is((select string_agg(to_email, ',') from public.claim_hub_email_outbox(10, 'system', 5)), 's1@test.dev', 'and so is a system email');
select is((select count(*)::int from public.claim_hub_email_outbox(10, 'announcement')), 2, 'with no limit given, the waiting announcements leave');

-- Every kind in one run: quotes first, then announcements while there is room.
delete from public.hub_email_outbox where status = 'pending';
insert into public.hub_email_outbox (to_email, kind, subject, created_at) values
  ('n5@test.dev', 'announcement', 'News', now() - interval '9 minutes'),
  ('n6@test.dev', 'announcement', 'News', now() - interval '8 minutes'),
  ('q2@test.dev', 'quote', 'Your quote is ready', now());
select is((select string_agg(to_email, ',' order by to_email) from public.claim_hub_email_outbox(10, null, 6)), 'n5@test.dev,q2@test.dev',
  'a run of every kind takes the quote email and only as many announcements as the day has room for');

-- After a failed send the app writes when to try again.
delete from public.hub_email_outbox where status = 'pending' and to_email = 'n6@test.dev';
insert into public.hub_email_outbox (to_email, kind, subject, attempts, not_before) values ('late@test.dev', 'announcement', 'News', 1, now() + interval '10 minutes');
select is((select count(*)::int from public.claim_hub_email_outbox(10, 'announcement')), 0, 'an announcement that failed waits for its next time');
update public.hub_email_outbox set not_before = now() where to_email = 'late@test.dev';
select is((select string_agg(to_email, ',') from public.claim_hub_email_outbox(10, 'announcement')), 'late@test.dev', 'and leaves when it has come');
delete from public.hub_email_outbox where to_email = 'late@test.dev';
insert into public.hub_email_outbox (to_email, kind, subject) values ('n6@test.dev', 'announcement', 'News');

-- ---------------------------------------------------------------- the same notice is queued once
insert into public.hub_email_outbox (to_email, kind, subject, dedupe_key) values ('desk@test.dev', 'quote', 'New quote request', 'quote:1:new-request:desk@test.dev')
on conflict (dedupe_key) do nothing;
insert into public.hub_email_outbox (to_email, kind, subject, dedupe_key) values ('desk@test.dev', 'quote', 'New quote request', 'quote:1:new-request:desk@test.dev')
on conflict (dedupe_key) do nothing;
select is((select count(*)::int from public.hub_email_outbox where to_email = 'desk@test.dev'), 1, 'an email queued twice with the same key is one email');
insert into public.hub_email_outbox (to_email, kind, subject) values ('desk@test.dev', 'quote', 'New message on a quote'), ('desk@test.dev', 'quote', 'New message on a quote');
select is((select count(*)::int from public.hub_email_outbox where to_email = 'desk@test.dev'), 3, 'emails without a key are never held back');

-- ---------------------------------------------------------------- who may see the day's count
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select is((select sent_today || '/' || announcements_waiting from public.hub_email_day_stats()), '5/2', 'the team sees today''s count and how many announcements are still to go');
select throws_ok($$ select public.claim_hub_email_outbox(10) $$, '42501', null, 'taking emails from the queue is server only');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select is((select sent_today || '/' || announcements_waiting from public.hub_email_day_stats()), '0/0', 'an advisor is told nothing');

-- ---------------------------------------------------------------- emails given up on, and "Try again"
reset role;
delete from public.hub_email_outbox;
insert into public.hub_email_outbox (to_email, kind, subject, status, attempts, last_error, not_before, created_at, payload) values
  ('new@test.dev', 'quote', 'Failed yesterday', 'failed', 5, 'SMTP 451', now() + interval '1 hour', now() - interval '1 day', '{}'),
  ('old@test.dev', 'quote', 'Failed two weeks ago', 'failed', 5, 'SMTP 451', null, now() - interval '14 days', '{}'),
  ('gone@test.dev', 'quote', 'Failed long ago', 'failed', 5, 'SMTP 451', null, now() - interval '31 days', '{}'),
  ('desk@test.dev', 'system', 'Yesterday''s summary', 'failed', 5, 'SMTP 451', null, now() - interval '1 day', '{"desk_digest":{}}'),
  ('fine@test.dev', 'quote', 'Sent', 'sent', 1, null, null, now(), '{}');
set local role authenticated;
select is((select failed || '/' || can_retry from public.hub_email_failed_stats()), '0/0', 'an advisor is not told how many emails failed');
select throws_ok($$ select public.hub_email_retry_failed() $$, '42501', null, 'and cannot send them again');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select is((select failed || '/' || can_retry from public.hub_email_failed_stats()), '3/1', 'the team sees the last 30 days, and how many are still worth sending');
select is(public.hub_email_retry_failed(), 1, '"Try again" takes the recent ones');
select is((select failed || '/' || can_retry from public.hub_email_failed_stats()), '2/0', 'which are no longer failed');
reset role;
select is((select string_agg(to_email, ',') from public.claim_hub_email_outbox(10)), 'new@test.dev', 'and are taken at once, from their first try');
select is((select status from public.hub_email_outbox where to_email = 'old@test.dev'), 'failed', 'old news is not sent weeks later');
select is((select status from public.hub_email_outbox where to_email = 'desk@test.dev'), 'failed', 'nor is a morning summary of another day');

select * from finish();
rollback;
