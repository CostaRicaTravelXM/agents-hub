-- pgTAP suite for "Complete your profile" in the Hub.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'form@test.dev', now(), '{"first_name":"Fay","last_name":"Form"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'crm@test.dev', now(), '{"first_name":"Cal","last_name":"Crm"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'unproven@test.dev', null, '{"first_name":"Una","last_name":"Unproven"}', 'authenticated', 'authenticated');

-- ---------------------------------------------------------------- an agent cannot complete their own profile
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok(
  $$ select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c1', '{}'::jsonb, 'form') $$,
  '42501', null, 'agent cannot call the completion function');
select throws_ok($$ select public.claim_profile_crm_check('00000000-0000-0000-0000-0000000000c1') $$, '42501', null, 'agent cannot claim the Zoho check');
select throws_ok($$ select public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000c1') $$, '42501', null, 'agent cannot claim the Zoho sync');
select lives_ok(
  $$ select public.save_verification_draft('{"company":"Draft Co","iata":"111"}'::jsonb, 1) $$,
  'agent saves a draft');
select throws_ok(
  $$ update public.agent_verifications set status = 'approved', completed_via = 'form' where user_id = '00000000-0000-0000-0000-0000000000c1' $$,
  '42501', null, 'agent cannot approve their own row');
select ok(not public.is_verified_agent(), 'a draft is not a completed profile');

-- ---------------------------------------------------------------- completed from the form
reset role;
select is(
  (public.complete_agent_profile('00000000-0000-0000-0000-0000000000c1',
     '{"company":"Sunlit Travel","phone":"+1 305","partner_type":"Independent Travel Agent"}'::jsonb, 'form',
     '00000000-0000-0000-0000-0000000000c1/logo-1.png', 'Leads', '555')).status,
  'approved'::public.agent_verification_status, 'the form completes the profile at once');
select is((select answers ->> 'company' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), 'Sunlit Travel', 'typed answers win over the draft');
select is((select answers ->> 'iata' from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), '111', 'draft answers not typed again are kept');
select is((select completed_via from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), 'form', 'source recorded');
select ok((select crm_synced_at is null and reviewed_at is not null and submitted_at is not null from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), 'completed, and still owed to Zoho');
select is((select zoho_record_id from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), '555', 'Zoho record remembered');
select is((select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'), '+1 305', 'the Hub profile takes the phone it did not have');
select throws_ok(
  $$ select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c2', '{}'::jsonb, 'form', '00000000-0000-0000-0000-0000000000c1/logo-1.png') $$,
  '42501', null, 'a logo from another advisor''s folder is refused');
select throws_ok(
  $$ select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c3', '{}'::jsonb, 'form') $$,
  '42501', null, 'an unproven email cannot complete');
select throws_ok(
  $$ select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c2', '{}'::jsonb, 'staff') $$,
  'P0001', null, 'unknown source refused');

-- completing twice changes nothing
select public.complete_agent_profile('00000000-0000-0000-0000-0000000000c1', '{"company":"Other Name"}'::jsonb, 'crm');
select is((select answers ->> 'company' || '/' || completed_via from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000c1'), 'Sunlit Travel/form', 'a second completion is ignored');

-- ---------------------------------------------------------------- the Zoho sync lease
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000c1')), 1, 'first claim gets the row');
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000c1')), 0, 'a second claim inside the lease gets nothing');
update public.agent_verifications set crm_sync_claimed_at = now() - interval '11 minutes', crm_sync_attempts = 5 where user_id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*)::int from public.claim_profile_crm_sync('00000000-0000-0000-0000-0000000000c1')), 0, 'gives up after 5 tries');

-- ---------------------------------------------------------------- completed straight from Zoho
select ok(public.claim_profile_crm_check('00000000-0000-0000-0000-0000000000c2'), 'first Zoho check is allowed');
select ok(not public.claim_profile_crm_check('00000000-0000-0000-0000-0000000000c2'), 'not again the same day');
select ok(not public.claim_profile_crm_check('00000000-0000-0000-0000-0000000000c3'), 'never for an unproven email');
select ok(
  (select crm_synced_at is not null and completed_via = 'crm' and status = 'approved'
   from public.complete_agent_profile('00000000-0000-0000-0000-0000000000c2', '{}'::jsonb, 'crm', null, 'Contacts', '777')),
  'a profile Zoho already had is completed with nothing owed to Zoho');

select * from finish();
rollback;
