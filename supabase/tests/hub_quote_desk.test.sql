-- pgTAP suite for 20261224000001_hub_quote_desk.sql: the owner of a request,
-- the team's private notes (which no advisor, visitor or email link may ever
-- read), the settings of the morning email, and its lines.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

-- Everything here is rolled back at the end.
delete from public.hub_quote_requests;
delete from public.hub_quote_digest_runs;
delete from public.hub_quote_desk_settings;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'adele@test.dev', now(), '{"first_name":"Adele","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'boris@test.dev', now(), '{"first_name":"Boris","last_name":"Bystander"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f5', 'ulla@test.dev', now(), '{"first_name":"Ulla","last_name":"Desk"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f6', 'vito@test.dev', now(), '{"first_name":"Vito","last_name":"Viewer"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f4';
-- Ulla: the built-in content manager, who can answer quotes. Vito: a custom role that can only view them.
update public.profiles set role = 'content_manager' where id = '00000000-0000-0000-0000-0000000000f5';
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-00000000aa01', 'Quotes viewer (test)', '{"quotes": ["read"]}'::jsonb);
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-00000000aa01' where id = '00000000-0000-0000-0000-0000000000f6';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000f1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000f2', '{}'::jsonb, 'crm');
delete from public.hub_email_outbox;
delete from public.hub_notifications;

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q(p text) returns bigint language sql as $$ select current_setting('test.' || p)::bigint $$;
create function pg_temp.uid(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;

-- ================================================================ shape
select has_table('public', 'hub_quote_owners', 'owners have their own table');
select has_table('public', 'hub_quote_staff_notes', 'private notes have their own table');
select hasnt_column('public', 'hub_quote_requests', 'owner_id', 'the row an advisor reads carries no owner');
select hasnt_column('public', 'hub_quote_messages', 'private', 'and the conversation has no private kind of message');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('hub_quote_staff_notes', 'hub_quote_owners', 'hub_quote_digest_runs', 'hub_quote_desk_settings')), 0,
  'none of the desk tables is sent live to browsers');
select ok((select relrowsecurity from pg_class where oid = 'public.hub_quote_staff_notes'::regclass), 'row level security is on for notes');
select ok((select relrowsecurity from pg_class where oid = 'public.hub_quote_owners'::regclass), 'and for owners');

select ok((select pg_get_function_result('public.hub_quote_use_access(text, boolean)'::regprocedure) !~* 'note|owner'), 'what an email link gives back names no note and no owner');

set local role authenticated;
select pg_temp.as_user('f1');
select set_config('test.q1', (public.create_hub_quote('{"title":"Owned trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ddd1')).id::text, true);
select set_config('test.q2', (public.create_hub_quote('{"title":"Answered trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ddd2')).id::text, true);
select set_config('test.q3', (public.create_hub_quote('{"title":"Nobody trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ddd3')).id::text, true);
select is((select count(*)::int from public.hub_quote_list where owner_id is not null), 0, 'a new request has no owner');

-- ================================================================ owner: who may set it
select throws_ok($$ select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f1')) $$, '42501', null, 'an advisor cannot take a request');
select throws_ok($$ select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f4')) $$, '42501', null, 'nor give it to the team');
select throws_ok($$ insert into public.hub_quote_owners (quote_id, owner_id) values (pg_temp.q('q1'), pg_temp.uid('f1')) $$, '42501', null, 'nor write the table directly');
select pg_temp.as_user('f6');
select throws_ok($$ select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f6')) $$, '42501', null, 'a team role that can only view quotes cannot take one');

select pg_temp.as_user('f4');
select throws_ok($$ select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f1')) $$, 'P0001', null, 'an advisor cannot be made the owner');
select throws_ok($$ select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f6')) $$, 'P0001', null, 'nor a team member who cannot answer quotes');
select throws_ok($$ select public.hub_quote_set_owner(999999999, pg_temp.uid('f4')) $$, 'P0002', null, 'a request that does not exist is refused');
select throws_ok($$ insert into public.hub_quote_owners (quote_id, owner_id) values (pg_temp.q('q1'), pg_temp.uid('f4')) $$, '42501', null, 'even the team goes through the function');

-- ================================================================ owner: take, give, remove, and the history
select is(public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f4')), pg_temp.uid('f4'), '"Take it" makes you the owner');
select is((select how from public.hub_quote_owners where quote_id = pg_temp.q('q1')), 'took', 'recorded as taken');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'owner' order by id desc limit 1), 'Tess took this request.', 'the history says who took it');
select public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f4'));
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'owner'), 1, 'taking it twice changes nothing and records nothing');
select is((select count(*)::int from public.hub_notifications where user_id = pg_temp.uid('f4') and title like '%gave you%'), 0, 'taking it yourself rings no bell');

select is(public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f5')), pg_temp.uid('f5'), 'it can be given to a colleague');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'owner' order by id desc limit 1), 'Tess moved this request from Tess to Ulla.', 'the history says from whom to whom');
select is((select how from public.hub_quote_owners where quote_id = pg_temp.q('q1')), 'picked', 'recorded as picked by a colleague');
reset role;
select is((select title || '|' || href from public.hub_notifications where user_id = pg_temp.uid('f5') and title like '%gave you%'), 'Tess gave you a quote request|/admin/quotes/' || pg_temp.q('q1'), 'the colleague is told in the bell');
select is((select count(*)::int from public.hub_notifications where user_id = pg_temp.uid('f1') and (title ilike '%gave%' or title ilike '%owner%' or body ilike '%Tess%' or body ilike '%Ulla%')), 0, 'the advisor is told nothing');
select is((select count(*)::int from public.hub_email_outbox where subject ilike '%gave you%' or payload::text ilike '%gave you%' or payload::text ilike '%took this%'), 0, 'and no email about it is queued for anyone');
set local role authenticated;

select pg_temp.as_user('f5');
select is(public.hub_quote_set_owner(pg_temp.q('q1'), null), null, 'the owner can be removed');
select is((select count(*)::int from public.hub_quote_owners where quote_id = pg_temp.q('q1')), 0, 'then nobody owns it');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'owner' order by id desc limit 1), 'Ulla removed the owner (it was Ulla). Nobody owns this request now.', 'and the history says so');
select is(public.hub_quote_set_owner(pg_temp.q('q1'), pg_temp.uid('f4')), pg_temp.uid('f4'), 'a colleague can give it to someone when nobody owns it');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'owner' order by id desc limit 1), 'Ulla gave this request to Tess.', 'recorded');
select is((select count(*)::int from public.hub_quote_messages where quote_id = pg_temp.q('q1') and (body ilike '%took%' or body ilike '%owner%' or body ilike '%gave this%')), 0,
  'none of this is written into the conversation the advisor reads');

-- ================================================================ owner: the first to answer
select pg_temp.as_user('f1');
select public.hub_quote_post_message(pg_temp.q('q2'), 'Any news?');
select is((select count(*)::int from public.hub_quote_owners where quote_id = pg_temp.q('q2')), 0, 'a message from the advisor names no owner');
select pg_temp.as_user('f5');
select public.hub_quote_post_message(pg_temp.q('q2'), 'Working on it.');
select is((select owner_id from public.hub_quote_owners where quote_id = pg_temp.q('q2')), pg_temp.uid('f5'), 'the first team member who answers becomes the owner');
select is((select how from public.hub_quote_owners where quote_id = pg_temp.q('q2')), 'answered', 'recorded as answered first');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q('q2') and kind = 'owner'), 'Ulla answered first and became the owner.', 'and the history says so');
select pg_temp.as_user('f4');
select public.hub_quote_post_message(pg_temp.q('q2'), 'Adding a detail.');
select is((select owner_id from public.hub_quote_owners where quote_id = pg_temp.q('q2')), pg_temp.uid('f5'), 'a later answer from a colleague does not take it away');
select public.hub_quote_post_message(pg_temp.q('q1'), 'On it.');
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and body like '%answered first%'), 0, 'answering a request that has an owner records nothing');
-- A stage the Hub takes from Zoho has no sender: nobody becomes the owner.
reset role;
select public.hub_quote_apply_crm_stage(pg_temp.q('q3'), 'quoted');
select is((select count(*)::int from public.hub_quote_owners where quote_id = pg_temp.q('q3')), 0, 'a stage that came from Zoho names no owner');
set local role authenticated;
-- A request the team enters for an advisor belongs to whoever entered it.
select pg_temp.as_user('f5');
select set_config('test.q4', (public.hub_quote_create_for_advisor(pg_temp.uid('f2'), '{"title":"By email trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ddd4')).id::text, true);
select is((select owner_id::text || ':' || how from public.hub_quote_owners where quote_id = pg_temp.q('q4')), pg_temp.uid('f5')::text || ':created', 'entering a request for an advisor makes you its owner');

-- The list of requests carries the owner for the team.
select is((select owner_name from public.hub_quote_list where id = pg_temp.q('q2')), 'Ulla Desk', 'the list shows the owner''s name');
select is((select count(*)::int from public.hub_quote_list where owner_id is null), 1, 'and can be filtered to "nobody yet"');
select is((select count(*)::int from public.hub_quote_team() where can_own), (select count(*)::int from public.profiles where role = 'admin' or (role = 'content_manager' and hub_role_id is null)), 'the list to pick from is the people who can answer quotes');
select is((select can_own from public.hub_quote_team() where id = pg_temp.uid('f6')), false, 'a view-only colleague is named but cannot be picked');

-- ================================================================ private notes: writing
select pg_temp.as_user('f1');
select throws_ok($$ select public.hub_quote_staff_note_add(pg_temp.q('q1'), 'I am the advisor') $$, '42501', null, 'an advisor cannot write a private note');
select pg_temp.as_user('f6');
select throws_ok($$ select public.hub_quote_staff_note_add(pg_temp.q('q1'), 'View only') $$, '42501', null, 'nor a team role that can only view');
select pg_temp.as_user('f5');
select throws_ok($$ select public.hub_quote_staff_note_add(pg_temp.q('q1'), '   ') $$, 'P0001', 'Write the note first', 'an empty note is refused');
select throws_ok($$ select public.hub_quote_staff_note_add(999999999, 'x') $$, 'P0002', null, 'a note needs a request');
select throws_ok($$ insert into public.hub_quote_staff_notes (quote_id, body) values (pg_temp.q('q1'), 'direct') $$, '42501', null, 'nobody writes the table directly');
select set_config('test.n1', (public.hub_quote_staff_note_add(pg_temp.q('q1'), 'SECRET-NOTE client is price sensitive')).id::text, true);
select pg_temp.as_user('f4');
select set_config('test.n2', (public.hub_quote_staff_note_add(pg_temp.q('q1'), 'SECRET-NOTE called the hotel')).id::text, true);
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q('q1') and kind = 'note'), 2, 'the team writes notes');
reset role;
select is((select count(*)::int from public.hub_email_outbox where payload::text ilike '%SECRET-NOTE%' or subject ilike '%SECRET-NOTE%'), 0, 'a note is in no queued email');
select is((select count(*)::int from public.hub_notifications where title ilike '%SECRET-NOTE%' or body ilike '%SECRET-NOTE%'), 0, 'in no bell notification');
select is((select count(*)::int from public.hub_quote_messages where body ilike '%SECRET-NOTE%'), 0, 'and not in the conversation');
select is((select count(*)::int from public.hub_quote_crm_notes where body ilike '%SECRET-NOTE%'), 0, 'nor in what waits to go to Zoho');
set local role authenticated;

-- ================================================================ private notes: who reads
select pg_temp.as_user('f1');
select is((select count(*)::int from public.hub_quote_staff_notes), 0, 'CLOSED: the advisor the request belongs to reads no note');
select is((select count(*)::int from public.hub_quote_owners), 0, 'CLOSED: and no owner');
select is((select count(*)::int from public.hub_quote_team()), 0, 'CLOSED: nor the names of the team');
select is((select owner_name from public.hub_quote_list where id = pg_temp.q('q1')), null, 'CLOSED: the list view gives an advisor no owner either');
select pg_temp.as_user('f2');
select is((select count(*)::int from public.hub_quote_staff_notes), 0, 'CLOSED: another advisor reads no note');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.hub_quote_staff_notes $$, '42501', null, 'CLOSED: a visitor who is not signed in (which is what an email link is) cannot read notes');
select throws_ok($$ select * from public.hub_quote_owners $$, '42501', null, 'CLOSED: nor owners');
select throws_ok($$ select public.hub_quote_staff_note_add(1, 'x') $$, '42501', null, 'CLOSED: nor write a note');
select throws_ok($$ select public.hub_quote_desk_lines(3) $$, '42501', null, 'CLOSED: nor read the lines of the morning email');
set local role authenticated;
select pg_temp.as_user('f1');
select throws_ok($$ select public.hub_quote_desk_lines(3) $$, '42501', null, 'CLOSED: a signed-in advisor cannot read them either');
select pg_temp.as_user('f6');
select is((select count(*)::int from public.hub_quote_staff_notes where kind = 'note'), 2, 'a team role that can view quotes reads the notes');

-- ================================================================ private notes: deleting
select pg_temp.as_user('f5');
select throws_ok($$ select public.hub_quote_staff_note_delete(pg_temp.q('n2')) $$, '42501', null, 'a colleague''s note is not yours to delete');
select throws_ok($$ select public.hub_quote_staff_note_delete((select id from public.hub_quote_staff_notes where kind = 'owner' limit 1)) $$, 'P0001', null, 'the history of owners cannot be deleted');
select lives_ok($$ select public.hub_quote_staff_note_delete(pg_temp.q('n1')) $$, 'your own note can be deleted');
select pg_temp.as_user('f4');
select set_config('test.n3', (select public.hub_quote_staff_note_add(pg_temp.q('q1'), 'SECRET-NOTE by Tess')).id::text, true);
select pg_temp.as_user('f5');
select public.hub_quote_staff_note_add(pg_temp.q('q1'), 'SECRET-NOTE by Ulla');
select pg_temp.as_user('f4');
select lives_ok($$ select public.hub_quote_staff_note_delete((select id from public.hub_quote_staff_notes where body = 'SECRET-NOTE by Ulla')) $$, 'an admin can delete any note');
select is((select count(*)::int from public.hub_quote_staff_notes where kind = 'note' and quote_id = pg_temp.q('q1')), 2, 'the others stay');

-- ================================================================ the morning email: settings
select pg_temp.as_user('f1');
select throws_ok($$ select public.hub_quote_desk_save_settings(false, 9) $$, '42501', null, 'an advisor cannot change the daily email');
select is((select count(*)::int from public.hub_quote_desk_settings), 0, 'CLOSED: nor read its settings');
select pg_temp.as_user('f5');
select throws_ok($$ select public.hub_quote_desk_save_settings(true, 24) $$, 'P0001', null, 'an hour is 0 to 23');
select is((select digest_enabled::text || ':' || digest_hour from public.hub_quote_desk_save_settings(false, 9)), 'false:9', 'the team switches it off and changes the hour');
select is((select digest_enabled::text || ':' || digest_hour from public.hub_quote_desk_save_settings(true, 8)), 'true:8', 'and on again: still one row');
reset role;
select is((select count(*)::int from public.hub_quote_desk_settings), 1, 'there is one row of settings');
insert into public.hub_quote_digest_runs (day, outcome, recipients, total) values ('2026-12-21', 'sent', 1, 3);
select throws_ok($$ insert into public.hub_quote_digest_runs (day, outcome) values ('2026-12-21', 'sent') $$, '23505', null, 'a day can be recorded once: two runs never send two emails');

-- ================================================================ the morning email: its lines
-- q1: Tess owns it and answered. q2: Ulla owns it, answered. q3: nobody, Zoho says quoted. q4: Ulla, by email.
update public.hub_quote_requests set staff_unread = true, first_answered_at = null where id = pg_temp.q('q3');
update public.hub_quote_requests set status = 'request' where id = pg_temp.q('q3');
select is((select section || ':' || coalesce(owner_name, 'nobody') from public.hub_quote_desk_lines(3) where quote_id = pg_temp.q('q3')), 'first_answer:nobody', 'a request nobody answered is listed with no owner');
set local role authenticated;
select pg_temp.as_user('f1');
select public.hub_quote_post_message(pg_temp.q('q2'), 'And now?');
reset role;
select is((select section || ':' || owner_name from public.hub_quote_desk_lines(3) where quote_id = pg_temp.q('q2')), 'advisor_replied:Ulla', 'a reply from the advisor is listed with the owner''s first name');
-- An expired quote that was not renewed, and one that expires in two days.
insert into public.hub_quote_proposals (quote_id, version, provider, url, valid_until) values
  (pg_temp.q('q1'), 1, 'link', 'https://x.test/1', public.hub_today_anywhere() - 4),
  (pg_temp.q('q4'), 1, 'link', 'https://x.test/4', public.hub_today_anywhere() + 2);
update public.hub_quote_requests set status = 'quoted', staff_unread = false where id in (pg_temp.q('q1'), pg_temp.q('q4'));
select is((select string_agg(section || ':' || title, ', ' order by section) from public.hub_quote_desk_lines(3) where section in ('expiring', 'expired')), 'expired:Owned trip, expiring:By email trip',
  'quotes that expire soon and quotes that expired without being renewed are both listed');
select is((select quote_valid_until from public.hub_quote_list where id = pg_temp.q('q4')), public.hub_today_anywhere() + 2, 'the list carries the latest quote''s valid-until date');

select * from finish();
rollback;
