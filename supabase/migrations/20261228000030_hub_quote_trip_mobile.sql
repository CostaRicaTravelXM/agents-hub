-- "Mobile on trip": a number that reaches the traveler while they are in Costa Rica.
-- Optional in the form, asked again once the quote is accepted, and the team can change it.
alter table public.hub_quote_requests
  add column trip_mobile text check (trip_mobile ~ '^\+?[0-9][0-9 ().-]{5,28}$' and char_length(regexp_replace(trip_mobile, '\D', '', 'g')) between 7 and 15);

-- The advisor of the request, or the team. Empty takes the number away.
create function public.hub_quote_set_trip_mobile(p_quote bigint, p_mobile text)
returns public.hub_quote_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_mobile text := nullif(btrim(coalesce(p_mobile, '')), '');
begin
  select * into v_row from public.hub_quote_requests
  where id = p_quote and (agent_id = auth.uid() or public.has_permission('quotes', 'update')) for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.trip_mobile is not distinct from v_mobile then return v_row; end if;
  if v_mobile is not null and (v_mobile !~ '^\+?[0-9][0-9 ().-]{5,28}$' or char_length(regexp_replace(v_mobile, '\D', '', 'g')) not between 7 and 15) then
    raise exception 'Type the number with its country code, like +1 305 555 0123.' using errcode = 'P0001';
  end if;
  update public.hub_quote_requests set trip_mobile = v_mobile where id = p_quote returning * into v_row;
  -- A Booking made later already carries it (buildZohoDeal); one that exists gets a note.
  if v_row.zoho_deal_id is not null then
    perform public.hub_quote_crm_note(p_quote, 'Mobile on trip (Agents Hub)', coalesce(v_mobile, 'The number was removed.'), 'trip-mobile');
  end if;
  return v_row;
end $$;
revoke execute on function public.hub_quote_set_trip_mobile(bigint, text) from public, anon;
grant execute on function public.hub_quote_set_trip_mobile(bigint, text) to authenticated;

-- As before (20261223000010), plus the mobile.
create or replace function public.hub_quote_apply_details(p_quote bigint, p jsonb)
returns public.hub_quote_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_ages int[];
  v_airport text := nullif(btrim(coalesce(p ->> 'arrival_airport', '')), '');
begin
  if jsonb_typeof(p -> 'children_ages') = 'array' and jsonb_array_length(p -> 'children_ages') > 0 then
    select array_agg(a::int order by n) into v_ages from jsonb_array_elements_text(p -> 'children_ages') with ordinality as t (a, n);
  end if;
  update public.hub_quote_requests
  set trip_kind = nullif(btrim(coalesce(p ->> 'trip_kind', '')), ''),
      nights = nullif(p ->> 'nights', '')::int,
      arrival_airport = v_airport,
      arrival_airport_other = case when v_airport = 'other' then nullif(btrim(coalesce(p ->> 'arrival_airport_other', '')), '') end,
      children_ages = v_ages,
      rooming = nullif(btrim(coalesce(p ->> 'rooming', '')), ''),
      activity_level = nullif(btrim(coalesce(p ->> 'activity_level', '')), ''),
      budget_includes_flights = nullif(btrim(coalesce(p ->> 'budget_includes_flights', '')), ''),
      trip_mobile = nullif(btrim(coalesce(p ->> 'trip_mobile', '')), '')
  where id = p_quote
  returning * into v_row;
  return v_row;
end $$;
