-- An open form in Admin sends the updated_at it was opened with, and a save that finds another
-- one is refused. So updated_at must move when somebody changes what a form holds, and must not
-- move for work the form does not hold: the place in a list, a book's page count, or a course's
-- status and visibility (they have their own screen, with its own check), or a trip's audience
-- (one step of its own save). The trigger's arguments
-- name those columns. A save that changes nothing in this row still counts: a quiz's questions and
-- a trip's groups live in other tables and are saved together with it.
create function public.hub_touch_content()
returns trigger language plpgsql set search_path = public as $$
begin
  if to_jsonb(new) = to_jsonb(old) or to_jsonb(new) - tg_argv is distinct from to_jsonb(old) - tg_argv then
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.hub_touch_content() from public, anon, authenticated;

create or replace trigger courses_touch before update on public.courses
  for each row execute function public.hub_touch_content('status', 'visibility', 'published_at', 'sort_order');
create or replace trigger lessons_touch before update on public.lessons
  for each row execute function public.hub_touch_content('sort_order');
create or replace trigger hub_fam_trips_touch before update on public.hub_fam_trips
  for each row execute function public.hub_touch_content('sort_order', 'audience');
create or replace trigger hub_offers_touch before update on public.hub_offers
  for each row execute function public.hub_touch_content('sort_order');
create or replace trigger hub_books_touch before update on public.hub_books
  for each row execute function public.hub_touch_content('sort_order', 'page_count', 'page_aspect');
create or replace trigger hub_faqs_touch before update on public.hub_faqs
  for each row execute function public.hub_touch_content('sort_order');

-- The order of a list, saved whole or not at all. It runs as the person who drags, so each
-- table's own rules decide: "for update" finds only the rows this person may change.
create function public.hub_reorder(p_table text, p_ids uuid[])
returns void language plpgsql set search_path = public as $$
declare
  v_found int;
begin
  if p_table not in ('modules', 'lessons', 'hub_fam_trips', 'hub_offers', 'hub_books') then
    raise exception 'This list has no order' using errcode = '22023';
  end if;
  execute format('select count(*) from (select 1 from public.%I where id = any($1) for update) f', p_table) into v_found using p_ids;
  if v_found <> cardinality(p_ids) then
    raise exception 'Someone changed this list while it was open. Reload the page and try again.' using errcode = 'P0001';
  end if;
  execute format(
    'update public.%I t set sort_order = x.n - 1 from unnest($1) with ordinality x(id, n) where t.id = x.id and t.sort_order <> x.n - 1',
    p_table) using p_ids;
end $$;
revoke execute on function public.hub_reorder(text, uuid[]) from public, anon;
grant execute on function public.hub_reorder(text, uuid[]) to authenticated, service_role;
