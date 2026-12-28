-- "Quoting": the team is working on the quote. A stage only the team sees,
-- between Request and Quoted: the request itself stays in 'request', so the
-- advisor gets no email and the Booking in Zoho does not move.
-- One row per request, with a short note of what it is waiting for.

create table public.hub_quote_working (
  quote_id bigint primary key references public.hub_quote_requests (id) on delete cascade,
  note text check (char_length(note) between 1 and 300),
  -- Who started it, or changed the note last.
  by_id uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hub_quote_working_by_idx on public.hub_quote_working (by_id);

alter table public.hub_quote_working enable row level security;
create policy hub_quote_working_read on public.hub_quote_working
  for select to authenticated using (public.has_permission('quotes', 'read'));
revoke all on public.hub_quote_working from public, anon, authenticated;
grant select on public.hub_quote_working to authenticated;
grant all on public.hub_quote_working to service_role;

-- What the note said is kept with the private notes when it leaves the card.
create or replace function public.hub_quote_working_keep_note(p_quote bigint)
returns void language sql security definer set search_path = public as $$
  insert into public.hub_quote_staff_notes (quote_id, author_id, kind, body)
  select quote_id, by_id, 'note', 'While quoting: ' || note from public.hub_quote_working where quote_id = p_quote and note is not null;
$$;

-- Starts quoting, changes the note (p_on = true), or puts the request back in Request (false).
create or replace function public.hub_quote_set_working(p_quote bigint, p_on boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_status public.hub_quote_status;
begin
  if v_uid is null or not public.has_permission('quotes', 'update') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  if char_length(v_note) > 300 then raise exception 'Keep the note under 300 characters' using errcode = 'P0001'; end if;
  select status into v_status from public.hub_quote_requests where id = p_quote for update;
  if v_status is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_status <> 'request' then
    raise exception 'Quoting is for requests that have no quote yet.' using errcode = 'P0001';
  end if;

  if not p_on then
    perform public.hub_quote_working_keep_note(p_quote);
    delete from public.hub_quote_working where quote_id = p_quote;
    return;
  end if;

  insert into public.hub_quote_working (quote_id, note, by_id) values (p_quote, v_note, v_uid)
  on conflict (quote_id) do update set note = excluded.note, by_id = excluded.by_id, updated_at = now();
  -- Whoever starts working on a request nobody owns becomes its owner.
  if not exists (select 1 from public.hub_quote_owners where quote_id = p_quote) and public.hub_quote_can_own(v_uid) then
    perform public.hub_quote_set_owner(p_quote, v_uid);
  end if;
end $$;

-- The quote went out, or the request was closed: the note moves to the private
-- notes and the day it started stays, for the line of stages. Back in Request
-- from a later stage, it starts over.
create or replace function public.hub_quote_working_follow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'request' then
    perform public.hub_quote_working_keep_note(new.id);
    update public.hub_quote_working set note = null where quote_id = new.id and note is not null;
  elsif new.status = 'request' then
    delete from public.hub_quote_working where quote_id = new.id;
  end if;
  return null;
end $$;
create trigger hub_quote_requests_working after update of status on public.hub_quote_requests
  for each row when (old.status is distinct from new.status) execute function public.hub_quote_working_follow();

revoke execute on function public.hub_quote_working_keep_note(bigint) from public, anon, authenticated;
revoke execute on function public.hub_quote_working_follow() from public, anon, authenticated;
revoke execute on function public.hub_quote_set_working(bigint, boolean, text) from public, anon;
grant execute on function public.hub_quote_set_working(bigint, boolean, text) to authenticated;

-- ================================================================ the list, with three columns more at the end
create or replace view public.hub_quote_list with (security_invoker = true) as
 SELECT q.id,
    q.agent_id,
    q.client_key,
    q.title,
    q.destination,
    q.start_date,
    q.end_date,
    q.flexible_dates,
    q.adults,
    q.children,
    q.budget_per_person,
    q.departure_city,
    q.purpose,
    q.rooms,
    q.interests,
    q.notes,
    q.source_kind,
    q.source_slug,
    q.source_title,
    q.status,
    q.status_changed_at,
    q.agent_unread,
    q.staff_unread,
    q.last_activity_at,
    q.zoho_deal_id,
    q.zoho_deal_number,
    q.zoho_deal_name,
    q.crm_synced_at,
    q.crm_sync_error,
    q.crm_notice,
    q.crm_attempts,
    q.crm_claimed_at,
    q.crm_tagged,
    q.crm_request_note_added,
    q.stage_push_pending,
    q.zoho_checked_at,
    q.created_at,
    q.updated_at,
    q.accepted_proposal_id,
    q.waiting_since,
    q.first_answered_at,
    q.crm_last_attempt_at,
    q.crm_deal_create_started_at,
    q.stage_push_attempts,
    q.zoho_missing_checks,
    q.zoho_gone_at,
    q.staff_created,
    q.created_by,
    q.origin,
    q.trip_kind,
    q.nights,
    q.arrival_airport,
    q.arrival_airport_other,
    q.children_ages,
    q.rooming,
    q.activity_level,
    q.budget_includes_flights,
    q.accepted_option_id,
    q.close_kind,
    cl.close_reason,
    cl.close_note,
    cl.follow_up_on,
    q.closed_at,
    q.closed_by,
    q.closed_from_status,
    p.full_name AS advisor_name,
    p.email AS advisor_email,
    p.company AS advisor_company,
    o.owner_id,
    hub_quote_staff_name(o.owner_id) AS owner_name,
    lp.valid_until AS quote_valid_until,
        CASE
            WHEN q.status = ANY (ARRAY['accepted'::hub_quote_status, 'deposit_paid'::hub_quote_status, 'booked'::hub_quote_status]) THEN LEAST(
            CASE
                WHEN a.deposit_received_on IS NULL THEN a.deposit_due
                ELSE NULL::date
            END,
            CASE
                WHEN a.balance_received_on IS NULL THEN a.balance_due
                ELSE NULL::date
            END)
            ELSE NULL::date
        END AS payment_due_on,
    hq.held_count,
    hq.held_status,
    hq.held_until,
    hq.scheduled_for,
    CASE WHEN q.status = 'request'::hub_quote_status THEN w.started_at ELSE NULL::timestamp with time zone END AS quoting_since,
    w.note AS quoting_note,
    hub_quote_staff_name(w.by_id) AS quoting_by
   FROM hub_quote_requests q
     LEFT JOIN hub_quote_working w ON w.quote_id = q.id
     LEFT JOIN profiles p ON p.id = q.agent_id
     LEFT JOIN hub_quote_owners o ON o.quote_id = q.id
     LEFT JOIN hub_quote_after a ON a.quote_id = q.id
     LEFT JOIN hub_quote_closing cl ON cl.quote_id = q.id
     LEFT JOIN LATERAL ( SELECT x.valid_until
           FROM hub_quote_proposals x
          WHERE x.quote_id = q.id
          ORDER BY x.version DESC
         LIMIT 1) lp ON true
     LEFT JOIN LATERAL ( SELECT count(*) FILTER (WHERE h.kind <> 'created'::text)::integer AS held_count,
            (array_agg(h.next_status ORDER BY h.id DESC) FILTER (WHERE NOT h.scheduled))[1] AS held_status,
            max(h.release_at) FILTER (WHERE NOT h.scheduled) AS held_until,
            min(h.release_at) FILTER (WHERE h.scheduled) AS scheduled_for
           FROM hub_quote_held h
          WHERE h.quote_id = q.id AND h.state = 'held'::text) hq ON true;
