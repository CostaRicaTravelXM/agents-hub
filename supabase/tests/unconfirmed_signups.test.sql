-- pgTAP suite for the "unconfirmed sign-up" flag on Admin → Agents.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'admin-uc@test.dev', now(), '{"first_name":"Ada","last_name":"Admin"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'real-uc@test.dev', now(), '{"first_name":"Rae","last_name":"Real"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'bot-uc@test.dev', null, '{"first_name":"xKqWz","last_name":"PlMnB","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'invited-uc@test.dev', null, '{"first_name":"Ina","last_name":"Invited","staff_invite":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f5', 'team-uc@test.dev', null, '{"first_name":"Tia","last_name":"Team","team_invite":true}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f1';

-- An admin sees the flag.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);

select is((select unconfirmed_signup from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f3'), true, 'a sign-up that never confirmed is flagged');
select is((select unconfirmed_signup from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f2'), false, 'a confirmed account is not flagged');
select is((select unconfirmed_signup from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f4'), false, 'an advisor the team invited is not flagged');
select is((select unconfirmed_signup from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f5'), false, 'an invited team member is not flagged');
select is((select count(*)::int from public.agent_summary where unconfirmed_signup and email like '%-uc@test.dev'), 1, 'the filter finds only the unconfirmed sign-up');

-- An advisor learns nothing about other accounts.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}', true);
select is((select count(*)::int from public.hub_unconfirmed_signups()), 0, 'an advisor gets no answer about another account');
reset role;
set local role anon;
select throws_ok($$ select public.hub_unconfirmed_signups() $$, '42501', null, 'nor does a visitor');
reset role;

select * from finish();
rollback;
