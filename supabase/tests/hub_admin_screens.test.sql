-- pgTAP suite for the Admin screens: an open form knows whether somebody saved since, the order
-- of a list is saved whole or not at all, the filters of Agents, and what a custom role reads.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role)
select ('00000000-0000-0000-0000-0000000000f' || n)::uuid, 'p' || n || '@screens.test', now(), '{"first_name":"P","last_name":"Screens","hub_signup":true}', 'authenticated', 'authenticated'
from generate_series(1, 6) n;
insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000000a1', 'pgTAP agents', '{"agents": ["read"]}'),
  ('00000000-0000-0000-0000-0000000000a2', 'pgTAP quotes', '{"quotes": ["read"]}'),
  ('00000000-0000-0000-0000-0000000000a3', 'pgTAP books', '{"books": ["read", "create"], "courses": ["read", "create"]}');
-- f1, f5 and f6 are advisors. f2 reads Agents, f3 reads Quotes, f4 only adds books and courses.
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000f2';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000a2' where id = '00000000-0000-0000-0000-0000000000f3';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000a3' where id = '00000000-0000-0000-0000-0000000000f4';

insert into public.courses (id, slug, title) values ('00000000-0000-0000-0000-0000000000c1', 'pgtap-screens', 'pgTAP course');
insert into public.modules (id, course_id, title, sort_order) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'One', 0),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'Two', 1);
insert into public.lessons (id, module_id, course_id, title, type, video_key) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Lesson', 'video', 'videos/pgtap-used.mp4');
insert into public.hub_books (id, slug, title, status, sort_order) values
  ('00000000-0000-0000-0000-0000000000b1', 'pgtap-one', 'One', 'draft', 0),
  ('00000000-0000-0000-0000-0000000000b2', 'pgtap-two', 'Two', 'draft', 1);
insert into public.hub_fam_trips (id, slug, title, nights, summary) values ('00000000-0000-0000-0000-0000000000b3', 'pgtap-trip', 'Trip', 3, 'A summary');

-- now() stands still inside a transaction, so every row starts with an old date.
set local session_replication_role = replica;
update public.courses set updated_at = '2020-01-01' where id = '00000000-0000-0000-0000-0000000000c1';
update public.lessons set updated_at = '2020-01-01' where id = '00000000-0000-0000-0000-0000000000e1';
update public.hub_books set updated_at = '2020-01-01' where slug like 'pgtap-%';
update public.hub_fam_trips set updated_at = '2020-01-01' where slug = 'pgtap-trip';
set local session_replication_role = origin;
create function pg_temp.moved(p_table text, p_id text) returns boolean language plpgsql as $$
declare v boolean;
begin
  execute format('select updated_at > ''2020-01-02'' from public.%I where id = $1', p_table) into v using p_id::uuid;
  return v;
end $$;

-- ---------------------------------------------------------------- what moves updated_at
update public.lessons set sort_order = 7 where id = '00000000-0000-0000-0000-0000000000e1';
select ok(not pg_temp.moved('lessons', '00000000-0000-0000-0000-0000000000e1'), 'a new place in the list is not new work on the lesson');
update public.hub_books set page_count = 12, page_aspect = 0.77 where id = '00000000-0000-0000-0000-0000000000b1';
select ok(not pg_temp.moved('hub_books', '00000000-0000-0000-0000-0000000000b1'), 'counting the pages is not new work on the book');
update public.courses set status = 'published', visibility = 'groups' where id = '00000000-0000-0000-0000-0000000000c1';
select ok(not pg_temp.moved('courses', '00000000-0000-0000-0000-0000000000c1'), 'saving Access does not make the open Details form old');
update public.hub_fam_trips set audience = 'groups' where id = '00000000-0000-0000-0000-0000000000b3';
select ok(not pg_temp.moved('hub_fam_trips', '00000000-0000-0000-0000-0000000000b3'), 'the audience is one step of the trip''s own save');
update public.lessons set title = 'Lesson, better' where id = '00000000-0000-0000-0000-0000000000e1';
select ok(pg_temp.moved('lessons', '00000000-0000-0000-0000-0000000000e1'), 'a new title is');
update public.hub_books set title = 'One, better', sort_order = 3 where id = '00000000-0000-0000-0000-0000000000b1';
select ok(pg_temp.moved('hub_books', '00000000-0000-0000-0000-0000000000b1'), 'also together with a new place');
update public.courses set title = title where id = '00000000-0000-0000-0000-0000000000c1';
select ok(pg_temp.moved('courses', '00000000-0000-0000-0000-0000000000c1'), 'a save that leaves the row as it was still counts: a quiz or groups may have changed with it');

-- ---------------------------------------------------------------- the order of a list
update public.hub_books set sort_order = 0 where id = '00000000-0000-0000-0000-0000000000b1';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select lives_ok($$ select public.hub_reorder('modules', array['00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1']::uuid[]) $$, 'who may add modules may order them');
select results_eq($$ select title from public.modules where course_id = '00000000-0000-0000-0000-0000000000c1' order by sort_order $$, array['Two', 'One'], 'and the new order is stored');
select throws_ok($$ select public.hub_reorder('hub_books', array['00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1']::uuid[]) $$, 'P0001', null, 'who may add books but not edit them is told no, instead of nothing happening');
select throws_ok($$ select public.hub_reorder('modules', array['00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d9']::uuid[]) $$, 'P0001', null, 'a list with something deleted since is refused');
select results_eq($$ select title from public.modules where course_id = '00000000-0000-0000-0000-0000000000c1' order by sort_order $$, array['Two', 'One'], 'and nothing of it is saved');
select throws_ok($$ select public.hub_reorder('profiles', array[]::uuid[]) $$, '22023', null, 'only lists that have an order');

-- ---------------------------------------------------------------- the filters of Agents
reset role;
insert into public.hub_advisor_intake (user_id, has_client_now, sold_costa_rica) values ('00000000-0000-0000-0000-0000000000f1', true, 'few')
  on conflict (user_id) do update set has_client_now = excluded.has_client_now, sold_costa_rica = excluded.sold_costa_rica;
delete from public.hub_crm_leads where user_id::text like '00000000-0000-0000-0000-0000000000f%';
insert into public.hub_crm_leads (user_id, sent_at) values ('00000000-0000-0000-0000-0000000000f1', null), ('00000000-0000-0000-0000-0000000000f5', now());
insert into public.agent_verifications (user_id, status, completed_via) values
  ('00000000-0000-0000-0000-0000000000f1', 'approved', 'form'),
  ('00000000-0000-0000-0000-0000000000f5', 'approved', 'staff'),
  ('00000000-0000-0000-0000-0000000000f6', 'approved', 'crm')
  on conflict (user_id) do update set status = excluded.status, completed_via = excluded.completed_via, crm_synced_at = null;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select results_eq($$ select has_client_now, sold_before, signup_owed, profile_owed from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f1' $$, $$ values (true, true, true, true) $$, 'the answers and both sends that Zoho is missing');
select results_eq($$ select has_client_now, sold_before, signup_owed, profile_owed from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f5' $$, $$ values (false, false, false, false) $$, 'an advisor the team verified by hand owes Zoho nothing');
select is((select profile_owed from public.agent_summary where id = '00000000-0000-0000-0000-0000000000f6'), false, 'nor one Zoho already had');

-- ---------------------------------------------------------------- the profile status and the logo
reset role;
insert into storage.objects (bucket_id, name) values ('agent-logos', '00000000-0000-0000-0000-0000000000f1/logo.png');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select is((select status::text from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000f1'), 'approved', 'a custom role with Agents reads the profile status');
select is((select count(*)::int from storage.objects where bucket_id = 'agent-logos' and name like '00000000-0000-0000-0000-0000000000f1/%'), 1, 'and the logo');
select throws_ok($$ update public.agent_verifications set status = 'draft' where user_id = '00000000-0000-0000-0000-0000000000f1' $$, '42501', null, 'but changes nothing');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select is((select count(*)::int from public.agent_verifications where user_id = '00000000-0000-0000-0000-0000000000f1'), 1, 'a custom role with Quotes too');
select is((select count(*)::int from storage.objects where bucket_id = 'agent-logos' and name like '00000000-0000-0000-0000-0000000000f1/%'), 1, 'and the logo');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select is((select count(*)::int from public.agent_verifications), 0, 'a role without either reads no profile');
select is((select count(*)::int from storage.objects where bucket_id = 'agent-logos'), 0, 'and no logo');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f5","role":"authenticated"}';
select is((select count(*)::int from public.agent_verifications), 1, 'an advisor reads only their own profile');
select is((select count(*)::int from storage.objects where bucket_id = 'agent-logos'), 0, 'and no logo of another advisor');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'agent-logos'), 1, 'their own logo, yes');

-- ---------------------------------------------------------------- files still in use
select throws_ok($$ select public.hub_files_in_use(array['videos/pgtap-used.mp4']) $$, '42501', null, 'only the server asks which files are in use');
reset role;
select results_eq($$ select public.hub_files_in_use(array['videos/pgtap-used.mp4', 'videos/pgtap-free.mp4']) $$, array['videos/pgtap-used.mp4'], 'a file a lesson uses is in use, another is not');
update public.hub_home_settings set right_banner = '{"image_key": "images/home/pgtap-banner.webp", "link": null}';
insert into public.hub_home_settings (id, right_banner) values (true, '{"image_key": "images/home/pgtap-banner.webp", "link": null}') on conflict (id) do nothing;
select results_eq($$ select public.hub_files_in_use(array['images/home/pgtap-banner.webp']) $$, array['images/home/pgtap-banner.webp'], 'a picture on Home is in use');
delete from public.courses where id = '00000000-0000-0000-0000-0000000000c1';
select is_empty($$ select public.hub_files_in_use(array['videos/pgtap-used.mp4']) $$, 'and once its course is gone, the video is free');
select is((select count(*)::int from public.agent_summary where profile_owed and id in (select user_id from public.agent_verifications where completed_via in ('crm', 'staff'))), 0, 'no advisor in the whole list owes a profile that is not theirs to send');

select * from finish();
rollback;
