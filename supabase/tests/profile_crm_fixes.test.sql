-- pgTAP suite for the December 2026 fixes to the advisor profile and its Zoho sends:
-- follow-up answers that match the final yes/no answers, and the retry of failed sends.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- Rows left by other local runs must not show up in the retry batches below.
-- Everything here is rolled back at the end.
update public.hub_crm_leads set sent_at = now() where sent_at is null;
update public.agent_verifications set crm_synced_at = now() where status = 'approved' and crm_synced_at is null;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'retyped@test.dev', now(), '{"first_name":"Rita","last_name":"Retyped"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'saidno@test.dev', now(), '{"first_name":"Nora","last_name":"Saidno"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'hostowner@test.dev', now(), '{"first_name":"Hana","last_name":"Hostowner"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'admin@test.dev', now(), '{"first_name":"Ada","last_name":"Admin"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e5', 'librarian@test.dev', now(), '{"first_name":"Lib","last_name":"Librarian"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e6', 'second@test.dev', now(), '{"first_name":"Sue","last_name":"Second"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e7', 'third@test.dev', now(), '{"first_name":"Tom","last_name":"Third"}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000e4';
insert into public.hub_roles (id, name, permissions) values ('00000000-0000-0000-0000-0000000000b9', 'Librarian (test)', '{"agents": ["read"]}');
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000b9' where id = '00000000-0000-0000-0000-0000000000e5';

-- ---------------------------------------------------------------- P4: follow-ups match the final answers
-- An earlier submit failed and left a draft: an agency picked from the list (with its Zoho id), a consortium and a licence.
insert into public.agent_verifications (user_id, answers) values
  ('00000000-0000-0000-0000-0000000000e1', '{"host_affiliated":"yes","host_agency":"Nexion","host_agency_id":"5529592000000000042","iata":"111"}'),
  ('00000000-0000-0000-0000-0000000000e2', '{"host_affiliated":"yes","host_agency":"Nexion","host_agency_id":"5529592000000000042","consortium_affiliated":"yes","consortium":"Virtuoso","seller_license_required":"yes","license_number":"ST-1","iata":"111"}'),
  ('00000000-0000-0000-0000-0000000000e3', '{"host_affiliated":"yes","host_agency":"Nexion","host_agency_id":"5529592000000000042"}');

select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e1', '{"host_affiliated":"yes","host_agency":"My Other Host"}'::jsonb, 'form');
select is((select answers ->> 'host_agency' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e1'), 'My Other Host', 'the agency typed last is kept');
select is((select answers ->> 'host_agency_id' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e1'), null, 'the Zoho id of the agency picked earlier does not survive a different name');
select is((select answers ->> 'iata' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e1'), '111', 'other draft answers are still kept');

select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e2', '{"host_affiliated":"no","consortium_affiliated":"no","seller_license_required":"no"}'::jsonb, 'form');
select is((select answers ->> 'host_agency' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e2'), null, 'no host agency after answering no');
select is((select answers ->> 'host_agency_id' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e2'), null, 'nor its Zoho id');
select is((select answers ->> 'consortium' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e2'), null, 'no consortium after answering no');
select is((select answers ->> 'license_number' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e2'), null, 'no licence number after answering no');
select is((select answers ->> 'host_affiliated' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e2'), 'no', 'the answer itself is kept');

-- P8: a host agency has no host agency of its own.
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e3', '{"partner_type":"Host Agency","company":"Hana Hosts"}'::jsonb, 'form');
select is((select answers - 'partner_type' - 'company' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e3'), '{}'::jsonb, 'a host agency keeps no host agency answers');
select is((select answers ->> 'partner_type' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e3'), 'Host Agency', 'and keeps its type');

-- An agency picked from the list in the same submit keeps its id.
insert into public.agent_verifications (user_id, answers) values ('00000000-0000-0000-0000-0000000000e6', '{}');
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000e6', '{"host_affiliated":"yes","host_agency":"Nexion","host_agency_id":"5529592000000000042"}'::jsonb, 'form');
select is((select answers ->> 'host_agency_id' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e6'), '5529592000000000042', 'an agency picked now keeps its Zoho id');

-- ---------------------------------------------------------------- P3: who may retry
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select public.hub_crm_retry('00000000-0000-0000-0000-0000000000e1', 'profile') $$, '42501', null, 'an advisor cannot reset a send');
select throws_ok($$ select * from public.claim_crm_retries(10) $$, '42501', null, 'an advisor cannot claim the retry batch');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e5","role":"authenticated"}';
select throws_ok($$ select public.hub_crm_retry('00000000-0000-0000-0000-0000000000e1', 'profile') $$, '42501', null, 'a team role that may only view agents cannot reset a send');
reset role;

-- ---------------------------------------------------------------- P3: the retry batch and its waits
-- e1, e2, e3, e6 are completed and owed to Zoho. e1 gave up (5 tries) half an hour ago.
update public.agent_verifications set crm_sync_attempts = 5, crm_sync_claimed_at = now() - interval '30 minutes' where user_id = '00000000-0000-0000-0000-0000000000e1';
update public.agent_verifications set crm_synced_at = now() where user_id in ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e6');
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000e1')), 0, 'a visit no longer sends it after 5 tries');
select is((select count(*)::int from public.claim_crm_retries(10)), 0, 'not retried within the hour');

update public.agent_verifications set crm_sync_claimed_at = now() - interval '61 minutes' where user_id = '00000000-0000-0000-0000-0000000000e1';
select results_eq(
  $$ select user_id, kind from public.claim_crm_retries(10) $$,
  $$ values ('00000000-0000-0000-0000-0000000000e1'::uuid, 'profile'::text) $$,
  'retried after an hour, past the 5 tries');
select is((select crm_sync_attempts from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000e1'), 6, 'the try is counted');
select is((select count(*)::int from public.claim_crm_retries(10)), 0, 'and not handed out twice');

update public.agent_verifications set crm_sync_claimed_at = now() - interval '90 minutes' where user_id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from public.claim_crm_retries(10)), 0, 'the 6th failure waits two hours');
update public.agent_verifications set crm_sync_attempts = 12, crm_sync_claimed_at = now() - interval '7 hours' where user_id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from public.claim_crm_retries(10)), 0, 'one that keeps failing waits eight hours');
update public.agent_verifications set crm_sync_claimed_at = now() - interval '9 hours' where user_id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from public.claim_crm_retries(10)), 1, 'and is then tried again: about three times a day');
update public.agent_verifications set crm_synced_at = now() where user_id = '00000000-0000-0000-0000-0000000000e1';

-- A profile completed while Zoho was down, never tried (P7): picked up too.
update public.agent_verifications set crm_synced_at = null, crm_sync_attempts = 0, crm_sync_claimed_at = null, reviewed_at = now() - interval '2 hours' where user_id = '00000000-0000-0000-0000-0000000000e2';
select results_eq(
  $$ select user_id, kind from public.claim_crm_retries(10) $$,
  $$ values ('00000000-0000-0000-0000-0000000000e2'::uuid, 'profile'::text) $$,
  'a completed profile that was never sent is picked up');
update public.agent_verifications set crm_synced_at = now() where user_id = '00000000-0000-0000-0000-0000000000e2';

-- Sign-up leads: the oldest first, a small batch, never staff, and each kind can be left out.
insert into public.hub_crm_leads (user_id, claimed_at, attempts, last_error) values
  ('00000000-0000-0000-0000-0000000000e1', now() - interval '3 hours', 5, 'Zoho responded 500'),
  ('00000000-0000-0000-0000-0000000000e2', now() - interval '5 hours', 2, 'fetch failed'),
  ('00000000-0000-0000-0000-0000000000e3', now() - interval '4 hours', 5, 'Zoho responded 500'),
  ('00000000-0000-0000-0000-0000000000e4', now() - interval '6 hours', 5, 'staff account');
select is((select count(*)::int from public.claim_crm_retries(10, false, true)), 0, 'leads can be left out');
select results_eq(
  $$ select user_id, kind from public.claim_crm_retries(2) order by 1 $$,
  $$ values ('00000000-0000-0000-0000-0000000000e2'::uuid, 'lead'::text), ('00000000-0000-0000-0000-0000000000e3'::uuid, 'lead'::text) $$,
  'a small batch, the longest-waiting first, staff left out');
select results_eq(
  $$ select user_id, kind from public.claim_crm_retries(2) $$,
  $$ values ('00000000-0000-0000-0000-0000000000e1'::uuid, 'lead'::text) $$,
  'the next batch takes the rest: one failing row does not hold the others back');
select is((select attempts from public.hub_crm_leads where user_id = '00000000-0000-0000-0000-0000000000e1'), 6, 'lead tries are counted');
update public.hub_crm_leads set attempts = 30, claimed_at = now() - interval '2 days' where user_id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from public.claim_crm_retries(10)), 0, 'after 30 tries it waits for someone to press Try again');

-- ---------------------------------------------------------------- P3: "Try again" in Admin
update public.agent_verifications set crm_synced_at = null, crm_sync_attempts = 5, crm_sync_claimed_at = now(), crm_sync_error = 'Zoho responded 500' where user_id = '00000000-0000-0000-0000-0000000000e1';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}';
select lives_ok($$ select public.hub_crm_retry('00000000-0000-0000-0000-0000000000e1', 'profile') $$, 'an admin resets the profile send');
select lives_ok($$ select public.hub_crm_retry('00000000-0000-0000-0000-0000000000e1', 'lead') $$, 'and the lead send');
reset role;
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000e1')), 1, 'the profile can be sent again at once');
select ok(public.claim_hub_crm_lead('00000000-0000-0000-0000-0000000000e1', '{}'::jsonb), 'and so can the lead');

select * from finish();
rollback;
