-- Quotes as an uploaded PDF, and lists that stay fast as they grow:
-- views to search and page through quote requests and sent notifications,
-- and the indexes those lists sort and filter on.

-- ------------------------------------------------------------ a quote as a PDF
alter table public.hub_quote_proposals
  add column file_name text check (file_name is null or char_length(file_name) <= 260),
  add column file_size bigint check (file_size is null or file_size >= 0);

-- Uploaded quotes live in the private bucket under quotes/.
alter table public.hub_quote_proposals
  add constraint hub_quote_proposals_file_path_check check (file_path is null or file_path ~ '^quotes/[A-Za-z0-9._/-]+$');

drop function public.hub_quote_send_proposal(bigint, text, numeric, date, text, text, text);

-- Sends the quote as a link (Travefy, or any https page) or as an uploaded PDF.
create function public.hub_quote_send_proposal(
  p_quote bigint,
  p_url text default null,
  p_total_price numeric default null,
  p_valid_until date default null,
  p_note text default null,
  p_provider text default 'link',
  p_external_id text default null,
  p_file_path text default null,
  p_file_name text default null,
  p_file_size bigint default null
)
returns public.hub_quote_proposals language plpgsql security definer set search_path = public as $$
declare
  v_row public.hub_quote_requests;
  v_prop public.hub_quote_proposals;
  v_version int;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
  v_file text := nullif(btrim(coalesce(p_file_path, '')), '');
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if v_url is null and v_file is null then raise exception 'Add the link to the quote or upload the PDF' using errcode = 'P0001'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status in ('cancelled', 'lost', 'completed') then
    raise exception 'This request is closed. Change its stage first.' using errcode = 'P0001';
  end if;

  select coalesce(max(version), 0) + 1 into v_version from public.hub_quote_proposals where quote_id = p_quote;
  insert into public.hub_quote_proposals (quote_id, version, provider, url, external_id, file_path, file_name, file_size, total_price, valid_until, note, created_by)
  values (
    p_quote, v_version,
    case when v_file is not null and v_url is null then 'file' else p_provider end,
    v_url, p_external_id, v_file,
    case when v_file is not null then nullif(btrim(coalesce(p_file_name, '')), '') end,
    case when v_file is not null then p_file_size end,
    p_total_price, p_valid_until, v_note, auth.uid())
  returning * into v_prop;

  update public.hub_quote_requests
  set status = case when status in ('request', 'renegotiating', 'quoted') then 'quoted'::public.hub_quote_status else status end,
      status_changed_at = case when status in ('request', 'renegotiating') then now() else status_changed_at end,
      stage_push_pending = true,
      agent_unread = true, staff_unread = false, last_activity_at = now()
  where id = p_quote returning * into v_row;
  perform public.hub_quote_event(p_quote, case when v_version = 1 then 'TravelXM sent the quote.' else 'TravelXM sent an updated quote (version ' || v_version || ').' end, true);
  perform public.hub_quote_notify_agent(
    v_row,
    case when v_version = 1 then 'Your quote is ready' else 'Your quote was updated' end,
    coalesce(v_note, 'Open it to see the details, accept it or ask for changes.'));
  return v_prop;
end $$;

revoke execute on function public.hub_quote_send_proposal(bigint, text, numeric, date, text, text, text, text, text, bigint) from public, anon;
grant execute on function public.hub_quote_send_proposal(bigint, text, numeric, date, text, text, text, text, text, bigint) to authenticated;

-- ------------------------------------------------- quote requests as a list
-- One row per request with the advisor's name, email and agency beside it, so
-- a list can search all of them and page through the result in one query.
-- security_invoker: the row level security of the tables underneath decides.
create view public.hub_quote_list with (security_invoker = true) as
select
  q.*,
  p.full_name as advisor_name,
  p.email as advisor_email,
  p.company as advisor_company
from public.hub_quote_requests q
left join public.profiles p on p.id = q.agent_id;

grant select on public.hub_quote_list to authenticated;

create index hub_quote_requests_activity_idx on public.hub_quote_requests (last_activity_at desc, id desc);
create index hub_quote_requests_staff_unread_idx on public.hub_quote_requests (last_activity_at desc) where staff_unread;
create index hub_quote_requests_no_deal_idx on public.hub_quote_requests (last_activity_at desc) where zoho_deal_id is null;
create index hub_quote_proposals_quote_idx on public.hub_quote_proposals (quote_id, version desc);

-- --------------------------------------------- sent notifications as a list
-- How many advisors have read a notification sent to everyone. People only read
-- their own notifications, so the count is given by a function the team may call.
create function public.hub_broadcast_read_count(p_broadcast uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when public.has_permission('notifications', 'read')
    then (select count(*)::int from public.hub_notifications n where n.broadcast_id = p_broadcast and n.read_at is not null)
    else 0 end;
$$;
revoke execute on function public.hub_broadcast_read_count(uuid) from public, anon;
grant execute on function public.hub_broadcast_read_count(uuid) to authenticated;

create view public.hub_broadcast_list with (security_invoker = true) as
select
  b.*,
  p.full_name as sender_name,
  public.hub_broadcast_read_count(b.id) as read_count
from public.hub_broadcasts b
left join public.profiles p on p.id = b.created_by;

grant select on public.hub_broadcast_list to authenticated;

create index hub_broadcasts_created_idx on public.hub_broadcasts (created_at desc);
create index hub_notifications_broadcast_read_idx on public.hub_notifications (broadcast_id) where broadcast_id is not null and read_at is not null;

-- ------------------------------------------------------------ people lists
-- Admin → Agents sorts by name and searches by email.
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));
