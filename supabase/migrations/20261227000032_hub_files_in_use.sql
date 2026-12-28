-- Before a file is deleted from storage: which of these keys does any record still use? Asked by
-- the server only, because a person's own role may not see every place a file is used.
create function public.hub_files_in_use(p_keys text[])
returns setof text language sql stable security definer set search_path = public as $$
  select k from unnest(p_keys) k
  where exists (select 1 from courses where cover_key = k)
     or exists (select 1 from modules where cover_key = k)
     or exists (select 1 from lessons where k in (video_key, poster_key, file_key))
     or exists (select 1 from resources where file_key = k)
     or exists (select 1 from hub_fam_trips where k in (image_key, file_key))
     or exists (select 1 from hub_offers where k in (image_key, file_key))
     or exists (select 1 from hub_books where k in (cover_key, file_key))
     or exists (select 1 from hub_essentials where image_key = k)
     or exists (select 1 from hub_home_settings where strpos(top_banner::text || right_banner::text, k) > 0)
     or exists (select 1 from hub_quote_proposals where file_path = k)
     or exists (select 1 from hub_quote_proposal_options where file_path = k);
$$;
revoke execute on function public.hub_files_in_use(text[]) from public, anon, authenticated;
grant execute on function public.hub_files_in_use(text[]) to service_role;
