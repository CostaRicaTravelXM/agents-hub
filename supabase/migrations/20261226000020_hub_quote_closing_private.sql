-- Why a request was closed, the team's note about it and the day to follow up are for
-- the team. They were columns of hub_quote_requests, which the advisor may read through
-- the API, so they move to a table only the team reads (like hub_quote_staff_notes).
-- close_kind stays: the advisor's page says "You closed this request" from it.
create table public.hub_quote_closing (
  quote_id bigint primary key references public.hub_quote_requests (id) on delete cascade,
  close_reason text check (close_reason in ('price', 'chose_other', 'client_cancelled', 'dates_unavailable', 'no_answer', 'other')),
  close_note text check (char_length(close_note) <= 500),
  follow_up_on date
);
create index hub_quote_closing_follow_up_idx on public.hub_quote_closing (follow_up_on) where follow_up_on is not null;
alter table public.hub_quote_closing enable row level security;
create policy hub_quote_closing_read on public.hub_quote_closing
  for select to authenticated using ((select public.has_permission('quotes', 'read')));
revoke all on public.hub_quote_closing from public, anon, authenticated;
grant select on public.hub_quote_closing to authenticated;
grant all on public.hub_quote_closing to service_role;

insert into public.hub_quote_closing (quote_id, close_reason, close_note, follow_up_on)
select id, close_reason, close_note, follow_up_on from public.hub_quote_requests
where close_reason is not null or close_note is not null or follow_up_on is not null;

CREATE OR REPLACE FUNCTION public.hub_quote_requests_life()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_option bigint;
begin
  if new.accepted_proposal_id is distinct from old.accepted_proposal_id then
    if new.accepted_proposal_id is null then
      new.accepted_option_id := null;
    elsif exists (select 1 from public.hub_quote_proposal_options o where o.proposal_id = new.accepted_proposal_id) then
      v_option := nullif(current_setting('hub.accept_option', true), '')::bigint;
      if v_option is null or not exists (select 1 from public.hub_quote_proposal_options o where o.id = v_option and o.proposal_id = new.accepted_proposal_id) then
        raise exception 'This quote has more than one option. Choose one of them first.' using errcode = 'P0001';
      end if;
      new.accepted_option_id := v_option;
    else
      new.accepted_option_id := null;
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'lost' and old.status in ('accepted', 'deposit_paid', 'booked') and auth.uid() is not null then
      raise exception 'This request was accepted. To close it, use "Close this request" and choose "The booking was cancelled".' using errcode = 'P0001';
    end if;
    if new.status in ('lost', 'cancelled') and old.status not in ('lost', 'cancelled') then
      new.closed_at := now();
      new.closed_from_status := old.status;
      if new.status = 'cancelled' and old.status in ('accepted', 'deposit_paid', 'booked') and new.close_kind is null and auth.uid() is not null then
        new.close_kind := 'booking_cancelled';
        new.closed_by := auth.uid();
      end if;
    elsif new.status not in ('lost', 'cancelled') and old.status in ('lost', 'cancelled') then
      new.close_kind := null;
      delete from public.hub_quote_closing where quote_id = new.id;
      new.closed_at := null; new.closed_by := null; new.closed_from_status := null;
    end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_staff_close(p_quote bigint, p_kind text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_follow_up date DEFAULT NULL::date, p_tell boolean DEFAULT false)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_old public.hub_quote_closing;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_next public.hub_quote_status;
  v_was public.hub_quote_status;
  v_text text;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('not_now', 'lost', 'booking_cancelled') then raise exception 'Choose how to close this request.' using errcode = 'P0001'; end if;
  if v_reason is not null and public.hub_quote_close_reason_label(v_reason) is null then raise exception 'Choose a reason from the list.' using errcode = 'P0001'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  v_was := v_row.status;
  select * into v_old from public.hub_quote_closing where quote_id = p_quote;

  if p_kind = 'not_now' then
    if p_follow_up is null then raise exception 'Choose the date to follow up.' using errcode = 'P0001'; end if;
    v_reason := null;
  elsif p_kind = 'lost' then
    if v_reason is null then raise exception 'Choose a reason from the list.' using errcode = 'P0001'; end if;
    if v_reason = 'other' and v_note is null then raise exception 'Say in a few words why it was lost.' using errcode = 'P0001'; end if;
    p_follow_up := null;
  else
    p_follow_up := null;
  end if;

  -- The same close sent twice: nothing more happens.
  if v_row.status in ('lost', 'cancelled') and v_row.close_kind = p_kind
     and v_old.close_reason is not distinct from v_reason and v_old.follow_up_on is not distinct from p_follow_up and v_old.close_note is not distinct from v_note then
    return v_row;
  end if;

  if p_kind = 'booking_cancelled' then
    if v_row.status not in ('accepted', 'deposit_paid', 'booked') then
      raise exception 'Only an accepted request has a booking to cancel. Close this one as Not now or Lost.' using errcode = 'P0001';
    end if;
    v_next := 'cancelled';
  else
    if v_row.status in ('accepted', 'deposit_paid', 'booked') then
      raise exception 'This request was accepted. To close it, choose "The booking was cancelled".' using errcode = 'P0001';
    elsif v_row.status = 'completed' then
      raise exception 'This trip is completed and cannot be closed.' using errcode = 'P0001';
    elsif v_row.status = 'cancelled' then
      raise exception 'This request is already cancelled. Reopen it first.' using errcode = 'P0001';
    end if;
    if p_kind = 'not_now' and p_follow_up < public.hub_today() then
      raise exception 'The follow-up date has already passed. Choose today or a later date.' using errcode = 'P0001';
    end if;
    v_next := 'lost';
  end if;

  update public.hub_quote_requests
  set status = v_next,
      status_changed_at = case when status <> v_next then now() else status_changed_at end,
      stage_push_pending = stage_push_pending or status <> v_next,
      close_kind = p_kind, closed_by = auth.uid(),
      staff_unread = false, agent_unread = agent_unread or coalesce(p_tell, false), last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now())
  where id = p_quote returning * into v_row;
  insert into public.hub_quote_closing (quote_id, close_reason, close_note, follow_up_on)
  values (p_quote, v_reason, v_note, p_follow_up)
  on conflict (quote_id) do update
    set close_reason = excluded.close_reason, close_note = excluded.close_note, follow_up_on = excluded.follow_up_on;

  if v_was <> v_next then
    perform public.hub_quote_event(p_quote, case p_kind
      when 'not_now' then 'TravelXM closed this request for now.'
      when 'lost' then 'TravelXM closed this request.'
      else 'TravelXM marked the booking as cancelled.' end, true);
  end if;

  v_text := case p_kind
    when 'not_now' then 'Closed in the Hub: not now. Follow up on ' || public.hub_day_text(p_follow_up) || '.'
    when 'lost' then 'Closed in the Hub: lost. Reason: ' || public.hub_quote_close_reason_label(v_reason) || '.'
    else 'Closed in the Hub: the booking was cancelled.' || coalesce(' Reason: ' || public.hub_quote_close_reason_label(v_reason) || '.', '') end
    || coalesce(E'\n' || v_note, '');
  perform public.hub_quote_crm_note(p_quote, 'Request closed (Agents Hub)', v_text, 'close');

  if coalesce(p_tell, false) then
    perform public.hub_quote_notify_agent(
      v_row,
      case when p_kind = 'booking_cancelled' then 'Your booking was cancelled' else 'We have closed your quote request' end,
      case when p_kind = 'booking_cancelled'
        then 'We have marked this booking as cancelled. If that is not right, or your client''s plans change, write to us on the request.'
        else 'We have closed this request for now. Nothing is lost: if your client''s plans change, open the request and press "Ask again for new dates". We will be glad to pick it up.' end);
  end if;
  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_advisor_close(p_quote bigint, p_reason text, p_note text DEFAULT NULL::text)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  if p_reason is null or p_reason not in ('client_cancelled', 'chose_other', 'other') then raise exception 'Choose a reason from the list.' using errcode = 'P0001'; end if;
  if p_reason = 'other' and v_note is null then raise exception 'Tell us in a few words why.' using errcode = 'P0001'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote and agent_id = auth.uid() for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status = 'cancelled' and v_row.close_kind = 'advisor' then return v_row; end if;

  v_row := public.hub_quote_advisor_action(p_quote, 'cancel', v_note);
  update public.hub_quote_requests
  set close_kind = 'advisor', closed_by = auth.uid()
  where id = p_quote returning * into v_row;
  insert into public.hub_quote_closing (quote_id, close_reason, close_note, follow_up_on)
  values (p_quote, p_reason, v_note, null)
  on conflict (quote_id) do update
    set close_reason = excluded.close_reason, close_note = excluded.close_note, follow_up_on = excluded.follow_up_on;
  perform public.hub_quote_event(p_quote, 'Reason: ' || case p_reason
    when 'client_cancelled' then 'my client is not travelling.'
    when 'chose_other' then 'we booked elsewhere.'
    else 'other.' end, false);
  perform public.hub_quote_crm_note(
    p_quote, 'Request closed by the advisor (Agents Hub)',
    'Reason: ' || public.hub_quote_close_reason_label(p_reason) || '.' || coalesce(E'\n' || v_note, ''), 'close');
  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_desk_lines(p_days integer DEFAULT 3)
 RETURNS TABLE(section text, quote_id bigint, title text, ref text, advisor_name text, advisor_email text, status hub_quote_status, since timestamp with time zone, due_on date, amount numeric, owner_id uuid, owner_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lines as (
    select
      case when q.first_answered_at is null then 'first_answer' else 'advisor_replied' end as section,
      q.id as quote_id, coalesce(q.waiting_since, q.last_activity_at) as since, null::date as due_on, null::numeric as amount
    from public.hub_quote_requests q
    where q.staff_unread and q.status not in ('completed', 'lost', 'cancelled')
      -- Answered already: the answer is only waiting to leave.
      and not exists (select 1 from public.hub_quote_held h where h.quote_id = q.id and h.state = 'held' and h.kind <> 'created')
    union all
    select case when lp.valid_until < public.hub_today_anywhere() then 'expired' else 'expiring' end,
           q.id, lp.created_at, lp.valid_until, lp.total_price
    from public.hub_quote_requests q
    join lateral (select * from public.hub_quote_proposals x where x.quote_id = q.id order by x.version desc limit 1) lp on true
    where q.status = 'quoted'
      and lp.valid_until <= public.hub_today_anywhere() + greatest(0, coalesce(p_days, 3))
    union all
    select 'deposit_due', q.id, null::timestamptz, a.deposit_due, a.deposit_amount
    from public.hub_quote_requests q
    join public.hub_quote_after a on a.quote_id = q.id
    where q.status in ('accepted', 'deposit_paid', 'booked')
      and a.deposit_due is not null and a.deposit_received_on is null
      and a.deposit_due <= public.hub_today() + greatest(0, coalesce(p_days, 3))
    union all
    select 'balance_due', q.id, null::timestamptz, a.balance_due, a.balance_amount
    from public.hub_quote_requests q
    join public.hub_quote_after a on a.quote_id = q.id
    where q.status in ('accepted', 'deposit_paid', 'booked')
      and a.balance_due is not null and a.balance_received_on is null
      and a.balance_due <= public.hub_today() + greatest(0, coalesce(p_days, 3))
    union all
    select 'follow_up', q.id, null::timestamptz, c.follow_up_on, null::numeric
    from public.hub_quote_requests q
    join public.hub_quote_closing c on c.quote_id = q.id
    where q.status = 'lost' and q.close_kind = 'not_now' and c.follow_up_on <= public.hub_today()
  )
  select l.section, q.id, q.title, public.hub_quote_ref(q), p.full_name, p.email, q.status, l.since, l.due_on, l.amount,
         o.owner_id, case when o.owner_id is null then null else public.hub_first_name(o.owner_id) end
  from lines l
  join public.hub_quote_requests q on q.id = l.quote_id
  left join public.profiles p on p.id = q.agent_id
  left join public.hub_quote_owners o on o.quote_id = q.id
  order by l.section, l.since nulls last, l.due_on nulls last, q.id;
$function$;

-- The same columns, now read from the team's table: an advisor gets them empty.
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
    hq.scheduled_for
   FROM hub_quote_requests q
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

-- Nothing read these two any more: the desk's morning email uses hub_quote_desk_lines.
drop function public.hub_quote_staff_digest(int);
drop function public.hub_quote_staff_followups(int);

alter table public.hub_quote_requests drop column close_reason, drop column close_note, drop column follow_up_on;
