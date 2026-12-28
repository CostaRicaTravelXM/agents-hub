-- TravelXM Agents Hub · the staff workday.
--
--  * hub_saved_replies: the team's common answers, shared by everyone who works
--    on quotes, in the order the team gives them.
--  * hub_staff_prefs: what one team member chose to see first (the board or the
--    list, their own requests or everyone's), kept on the account so it is the
--    same on every computer.
--
-- Additive: two new tables. Advisors can read neither.

create table public.hub_saved_replies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  -- "[Advisor's first name]" and "[Trip name]" are filled in when the reply is used (lib/hub/saved-replies.ts).
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table public.hub_staff_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  quotes_view text not null default 'board' check (quotes_view in ('board', 'list')),
  quotes_scope text not null default 'mine' check (quotes_scope in ('mine', 'everyone'))
);

alter table public.hub_saved_replies enable row level security;
alter table public.hub_staff_prefs enable row level security;

create policy hub_saved_replies_select on public.hub_saved_replies for select to authenticated
  using (public.has_permission('quotes', 'read'));
create policy hub_saved_replies_insert on public.hub_saved_replies for insert to authenticated
  with check (public.has_permission('quotes', 'update'));
create policy hub_saved_replies_update on public.hub_saved_replies for update to authenticated
  using (public.has_permission('quotes', 'update')) with check (public.has_permission('quotes', 'update'));
create policy hub_saved_replies_delete on public.hub_saved_replies for delete to authenticated
  using (public.has_permission('quotes', 'update'));

-- Each person reads and changes only their own row.
create policy hub_staff_prefs_select on public.hub_staff_prefs for select to authenticated
  using (user_id = auth.uid());
create policy hub_staff_prefs_insert on public.hub_staff_prefs for insert to authenticated
  with check (user_id = auth.uid() and public.has_permission('quotes', 'read'));
create policy hub_staff_prefs_update on public.hub_staff_prefs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.has_permission('quotes', 'read'));

revoke all on public.hub_saved_replies, public.hub_staff_prefs from public, anon, authenticated;
grant select, insert, update, delete on public.hub_saved_replies to authenticated;
grant select, insert, update on public.hub_staff_prefs to authenticated;
grant all on public.hub_saved_replies, public.hub_staff_prefs to service_role;
