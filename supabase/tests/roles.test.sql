-- pgTAP suite for roles and permissions: a role gets exactly what an admin ticked,
-- and nobody but an admin changes roles.
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'agent@roles.test', now(), '{"first_name":"Ana","last_name":"Agent","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'editor@roles.test', now(), '{"first_name":"Eva","last_name":"Editor","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'admin@roles.test', now(), '{"first_name":"Ada","last_name":"Admin","hub_signup":true}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'librarian@roles.test', now(), '{"first_name":"Lia","last_name":"Librarian","hub_signup":true}', 'authenticated', 'authenticated');

insert into public.hub_roles (id, name, permissions) values
  ('00000000-0000-0000-0000-0000000000a1', 'pgTAP librarian', '{"books": ["read"], "links": ["read", "create", "update"]}');

update public.profiles set role = 'content_manager' where id = '00000000-0000-0000-0000-0000000000f2';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000f3';
update public.profiles set role = 'content_manager', hub_role_id = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000f4';

insert into public.hub_books (id, slug, title, status) values
  ('00000000-0000-0000-0000-0000000000b1', 'pgtap-draft-book', 'pgTAP draft book', 'draft');
insert into public.hub_links (id, group_key, title, url) values
  ('00000000-0000-0000-0000-0000000000c1', 'marketing', 'pgTAP link', 'https://example.com/a');

-- ---------------------------------------------------------------- the built-in roles
select is((select count(*)::int from public.hub_roles where system_key is not null), 3, 'three roles are built in');
select throws_ok(
  $$ delete from public.hub_roles where system_key = 'content_manager' $$,
  '42501', null, 'a built-in role cannot be deleted');
update public.hub_roles set permissions = '{}', name = 'Boss' where system_key = 'admin';
select is((select name from public.hub_roles where system_key = 'admin'), 'Admin', 'Admin keeps its name');
select ok((select permissions ? 'books' from public.hub_roles where system_key = 'admin'), 'and its permissions, whoever asks');
update public.hub_roles set permissions = '{"books": ["read"]}' where system_key = 'agent';
select is((select permissions from public.hub_roles where system_key = 'agent'), '{}'::jsonb, 'Travel agent stays without access to Admin');

-- A custom role sits only on a team account, and never points at a built-in role.
update public.profiles set hub_role_id = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000f1';
select is((select hub_role_id from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), null, 'an agent cannot hold a custom role');
update public.profiles set hub_role_id = (select id from public.hub_roles where system_key = 'admin') where id = '00000000-0000-0000-0000-0000000000f2';
select is((select hub_role_id from public.profiles where id = '00000000-0000-0000-0000-0000000000f2'), null, 'hub_role_id never points at a built-in role');
select throws_ok(
  $$ delete from public.hub_roles where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23503', null, 'a role someone holds cannot be deleted');

-- ---------------------------------------------------------------- agent
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select is(public.has_permission('books', 'read'), false, 'an agent has no Admin permissions');
select is((select count(*)::int from public.hub_roles), 0, 'and cannot read the roles');
select is((select count(*)::int from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1'), 0, 'or a draft book');

-- ---------------------------------------------------------------- custom role: books view only, links create and edit
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select is(public.has_permission('books', 'read'), true, 'the librarian can view books');
select is(public.has_permission('books', 'update'), false, 'but not edit them');
select is(public.is_staff(), false, 'a custom role is not full staff, so the Portal stays closed to it');
select is((select count(*)::int from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1'), 1, 'reads a draft book');
update public.hub_books set title = 'Changed' where id = '00000000-0000-0000-0000-0000000000b1';
select is((select title from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1'), 'pgTAP draft book', 'cannot edit it');
select throws_ok(
  $$ insert into public.hub_books (slug, title) values ('pgtap-sneaky', 'Sneaky') $$,
  '42501', null, 'cannot add a book');
delete from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1';
select is((select count(*)::int from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1'), 1, 'cannot delete it');
select lives_ok(
  $$ insert into public.hub_links (id, group_key, title, url) values ('00000000-0000-0000-0000-0000000000c2', 'marketing', 'By the librarian', 'https://example.com/b') $$,
  'can add a link');
update public.hub_links set title = 'pgTAP link, edited' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select title from public.hub_links where id = '00000000-0000-0000-0000-0000000000c1'), 'pgTAP link, edited', 'can edit a link');
delete from public.hub_links where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*)::int from public.hub_links where id = '00000000-0000-0000-0000-0000000000c1'), 1, 'cannot delete a link');
select is((select count(*)::int from public.profiles), 1, 'sees no account but their own');
select is((select count(*)::int from public.courses where status <> 'published'), 0, 'sees no unpublished course');
select is((select count(*)::int from public.groups), 0, 'sees no groups');
select throws_ok(
  $$ select public.admin_overview(now() - interval '30 days', now()) $$,
  '42501', null, 'cannot read the overview numbers');
select is((select count(*)::int from public.hub_roles where id = '00000000-0000-0000-0000-0000000000a1'), 1, 'can read what their role allows');
update public.hub_roles set permissions = '{"books": ["read", "create", "update", "delete"]}' where id = '00000000-0000-0000-0000-0000000000a1';
select is((select permissions -> 'books' from public.hub_roles where id = '00000000-0000-0000-0000-0000000000a1'), '["read"]'::jsonb, 'cannot widen their own role');
update public.profiles set role = 'admin', hub_role_id = null where id = '00000000-0000-0000-0000-0000000000f4';
select is((select role::text from public.profiles where id = '00000000-0000-0000-0000-0000000000f4'), 'content_manager', 'cannot make themselves an admin');
select is((select hub_role_id from public.profiles where id = '00000000-0000-0000-0000-0000000000f4'), '00000000-0000-0000-0000-0000000000a1'::uuid, 'or drop their role to become a content manager');

-- ---------------------------------------------------------------- content manager: the starting set
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select is(public.has_permission('courses', 'update'), true, 'a content manager edits courses');
select lives_ok(
  $$ insert into public.courses (title, slug, status) values ('pgTAP course', 'pgtap-roles-course', 'draft') returning id $$,
  'and gets a new course back from the insert');
select is(public.has_permission('courses', 'delete'), false, 'but does not delete them');
select is(public.has_permission('groups', 'update'), false, 'and only views groups');
select throws_ok(
  $$ insert into public.hub_roles (name) values ('Made by an editor') $$,
  '42501', null, 'cannot create a role');

-- ---------------------------------------------------------------- admin
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select is(public.has_permission('anything', 'at all'), true, 'an admin can do everything');
select lives_ok(
  $$ update public.hub_roles set permissions = '{"overview": ["read"], "courses": ["read"]}' where system_key = 'content_manager' $$,
  'an admin changes what a content manager can do');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select is(public.has_permission('courses', 'update'), false, 'and the content manager loses it at once');
update public.hub_books set title = 'Edited by the editor' where id = '00000000-0000-0000-0000-0000000000b1';
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select is((select title from public.hub_books where id = '00000000-0000-0000-0000-0000000000b1'), 'pgTAP draft book', 'including in the database rules');

select * from finish();
rollback;
