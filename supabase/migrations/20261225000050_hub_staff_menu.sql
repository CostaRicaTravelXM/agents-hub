-- TravelXM Agents Hub · the Simple or Advanced menu of Admin.
--
-- One more choice kept on the account of each team member, beside the ones for
-- the quotes board. Everyone on the team has a menu, so saving a choice no
-- longer asks for access to quotes: being on the team is enough. It decides
-- what the menu shows first, never what a person may open.
--
-- current_app_role() and not is_staff(): that one leaves out the custom roles.
--
-- Additive: one column with a default. Rows are still private to their owner.

alter table public.hub_staff_prefs
  add column menu text not null default 'simple' check (menu in ('simple', 'advanced'));

drop policy hub_staff_prefs_insert on public.hub_staff_prefs;
drop policy hub_staff_prefs_update on public.hub_staff_prefs;
create policy hub_staff_prefs_insert on public.hub_staff_prefs for insert to authenticated
  with check (user_id = auth.uid() and public.current_app_role() in ('admin', 'content_manager'));
create policy hub_staff_prefs_update on public.hub_staff_prefs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.current_app_role() in ('admin', 'content_manager'));
