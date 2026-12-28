-- pgTAP suite for 20261228000030_hub_quote_trip_mobile.sql.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'ana@test.dev', now(), '{"first_name":"Ana","last_name":"Advisor"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'bob@test.dev', now(), '{"first_name":"Bob","last_name":"Other"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'tess@test.dev', now(), '{"first_name":"Tess","last_name":"Team"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000e4';
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e1', '{}'::jsonb, 'crm');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e2', '{}'::jsonb, 'crm');
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
select pg_temp.as_user('e1');
select set_config('test.q', (public.create_hub_quote('{"title":"Mobile trip","adults":2,"trip_mobile":" +1 305 555 0123 "}'::jsonb, '00000000-0000-0000-0000-00000000eeee')).id::text, true);
select is((select trip_mobile from public.hub_quote_requests where id = current_setting('test.q')::bigint), '+1 305 555 0123', 'the form keeps the number');
select is((public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, '+506 8888-1234')).trip_mobile, '+506 8888-1234', 'the advisor changes it');
select throws_ok($$ select public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, 'call me') $$, 'P0001', null, 'words are not a number');
select throws_ok($$ select public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, '12-34 ((((') $$, 'P0001', null, 'too few digits are not a number');
select pg_temp.as_user('e2');
select throws_ok($$ select public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, '+1 305 555 9999') $$, 'P0002', null, 'another advisor cannot');
reset role;
select is((select count(*)::int from public.hub_quote_crm_notes where quote_id = current_setting('test.q')::bigint), 0, 'with no Booking yet there is no note: the new Booking carries it');
update public.hub_quote_requests set zoho_deal_id = '1' where id = current_setting('test.q')::bigint;
set local role authenticated;
select pg_temp.as_user('e4');
select is((public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, '')).trip_mobile, null, 'the team can take it away');
select is((public.hub_quote_set_trip_mobile(current_setting('test.q')::bigint, '+1 305 555 0123')).trip_mobile, '+1 305 555 0123', 'and put it back');
reset role;
select results_eq($$ select title, body from public.hub_quote_crm_notes where quote_id = current_setting('test.q')::bigint $$, $$ values ('Mobile on trip (Agents Hub)', '+1 305 555 0123') $$, 'and the Booking gets one note with the last number');
select * from finish();
rollback;
