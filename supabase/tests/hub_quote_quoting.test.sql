-- pgTAP suite for 20261228000050_hub_quote_quoting.sql: "Quoting", the stage
-- only the team sees, and its note.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

delete from public.hub_quote_requests;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'adele@test.dev', now(), '{"first_name":"Adele","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f6', 'vito@test.dev', now(), '{"first_name":"Vito","last_name":"Viewer"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f4';
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-00000000aa01', 'Quotes viewer (test)', '{"quotes": ["read"]}'::jsonb);
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-00000000aa01' where id = '00000000-0000-0000-0000-0000000000f6';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000f1', '{}'::jsonb, 'crm');

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.q() returns bigint language sql as $$ select current_setting('test.q')::bigint $$;

set local role authenticated;
select pg_temp.as_user('f1');
select set_config('test.q', (public.create_hub_quote('{"title":"Quoted trip","adults":2}'::jsonb, '00000000-0000-0000-0000-00000000ddd1')).id::text, true);
reset role;
delete from public.hub_email_outbox; delete from public.hub_notifications;
set local role authenticated;

select throws_ok($$ select public.hub_quote_set_working(pg_temp.q(), true) $$, '42501', null, 'an advisor cannot start quoting');
select pg_temp.as_user('f6');
select throws_ok($$ select public.hub_quote_set_working(pg_temp.q(), true) $$, '42501', null, 'nor a role that only views quotes');
select pg_temp.as_user('f4');
select throws_ok($$ insert into public.hub_quote_working (quote_id) values (pg_temp.q()) $$, '42501', null, 'nobody writes the table directly');
select throws_ok($$ select public.hub_quote_set_working(pg_temp.q(), true, repeat('x', 301)) $$, 'P0001', null, 'the note is short');

select lives_ok($$ select public.hub_quote_set_working(pg_temp.q(), true, '  Waiting for the hotel  ') $$, 'the team starts quoting');
select is((select quoting_note from public.hub_quote_list where id = pg_temp.q()), 'Waiting for the hotel', 'the list carries the note');
select isnt((select quoting_since from public.hub_quote_list where id = pg_temp.q()), null, 'and since when');
select is((select owner_id from public.hub_quote_owners where quote_id = pg_temp.q()), '00000000-0000-0000-0000-0000000000f4'::uuid, 'who starts a request nobody owns becomes its owner');
select is((select status::text from public.hub_quote_requests where id = pg_temp.q()), 'request', 'the request itself does not move');
select is((select stage_push_pending from public.hub_quote_requests where id = pg_temp.q()), false, 'nothing is owed to Zoho');
select is((select count(*)::int from public.hub_quote_messages where quote_id = pg_temp.q() and body ilike '%quoting%'), 0, 'nothing is written where the advisor reads');

select pg_temp.as_user('f1');
select is((select count(*)::int from public.hub_quote_working), 0, 'the advisor cannot read it');
select is((select quoting_since::text || quoting_note from public.hub_quote_list where id = pg_temp.q()), null, 'not even through the list');
reset role;
select is((select count(*)::int from public.hub_email_outbox) + (select count(*)::int from public.hub_notifications where user_id = '00000000-0000-0000-0000-0000000000f1'), 0, 'the advisor gets no email and no bell');

set local role authenticated;
select pg_temp.as_user('f4');
select public.hub_quote_set_working(pg_temp.q(), true, 'Hotel answered');
select is((select note from public.hub_quote_working where quote_id = pg_temp.q()), 'Hotel answered', 'the note can be changed');
select public.hub_quote_set_working(pg_temp.q(), false);
select is((select count(*)::int from public.hub_quote_working where quote_id = pg_temp.q()), 0, 'back in Request');
select is((select body from public.hub_quote_staff_notes where quote_id = pg_temp.q() and kind = 'note'), 'While quoting: Hotel answered', 'and the note is kept with the private notes');

select public.hub_quote_set_working(pg_temp.q(), true, 'Second hotel');
reset role;
update public.hub_quote_requests set status = 'quoted' where id = pg_temp.q();
set local role authenticated;
select is((select quoting_since from public.hub_quote_list where id = pg_temp.q()), null, 'once quoted, it is not in Quoting');
select is((select note is null and started_at is not null from public.hub_quote_working where quote_id = pg_temp.q()), true, 'the day stays for the line of stages, the note leaves it');
select is((select count(*)::int from public.hub_quote_staff_notes where quote_id = pg_temp.q() and body = 'While quoting: Second hotel'), 1, 'and joins the private notes');
select throws_ok($$ select public.hub_quote_set_working(pg_temp.q(), true) $$, 'P0001', null, 'a request with a quote does not go back to Quoting');
reset role;
update public.hub_quote_requests set status = 'request' where id = pg_temp.q();
select is((select count(*)::int from public.hub_quote_working where quote_id = pg_temp.q()), 0, 'moved back to Request, it starts over');
select ok(not has_function_privilege('anon', 'public.hub_quote_set_working(bigint, boolean, text)', 'execute'), 'visitors cannot call it');
select * from finish();
rollback;
