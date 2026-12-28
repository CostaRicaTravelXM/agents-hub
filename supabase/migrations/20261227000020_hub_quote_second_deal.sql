-- A deal that starts over on the same request (same names and arguments as before, so
-- the app in use keeps working):
--  1. The advisor reopens a closed request: the payment and booking details of the old deal
--     become a private note of the team and leave the request.
--  2. Only a deposit date that is new in that save moves the stage to Deposit received.
--  3. Accepting again, after the quote went back, sends the receipt and the copies again.
--  4. "Stop these emails" is kept also when the person was already taken out of copy.
--  5. The email about a cancelled booking names the button that is really there.

CREATE OR REPLACE FUNCTION public.hub_quote_set_after(p_quote bigint, p jsonb)
 RETURNS hub_quote_after
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_old public.hub_quote_after;
  v_new public.hub_quote_after;
  v_details jsonb;
  v_title constant text := 'Payment and booking details for this trip';
  v_body constant text := 'We updated the details below. Nothing is paid in the Hub: our team sends the payment details by email.';
  v_key text;
  v_tomorrow date := public.hub_today() + 1;
  v_paid boolean;
begin
  if not public.has_permission('quotes', 'update') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status not in ('accepted', 'deposit_paid', 'booked', 'completed') then
    raise exception 'These details can be added once the quote is accepted.' using errcode = 'P0001';
  end if;

  select * into v_old from public.hub_quote_after where quote_id = p_quote;
  v_new.quote_id := p_quote;
  v_new.deposit_amount := nullif(p ->> 'deposit_amount', '')::numeric;
  v_new.deposit_due := nullif(p ->> 'deposit_due', '')::date;
  v_new.deposit_received_on := nullif(p ->> 'deposit_received_on', '')::date;
  v_new.balance_amount := nullif(p ->> 'balance_amount', '')::numeric;
  v_new.balance_due := nullif(p ->> 'balance_due', '')::date;
  v_new.balance_received_on := nullif(p ->> 'balance_received_on', '')::date;
  v_new.booking_number := nullif(left(btrim(coalesce(p ->> 'booking_number', '')), 60), '');
  v_new.note := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), '');
  if coalesce(v_new.deposit_amount, 0) < 0 or coalesce(v_new.balance_amount, 0) < 0
     or coalesce(v_new.deposit_amount, 0) > 100000000 or coalesce(v_new.balance_amount, 0) > 100000000 then
    raise exception 'Enter the amount in US dollars, digits only.' using errcode = 'P0001';
  end if;
  if v_new.deposit_received_on > v_tomorrow or v_new.balance_received_on > v_tomorrow then
    raise exception 'A payment cannot be received on a date still to come. Check the date.' using errcode = 'P0001';
  end if;

  -- Nothing changed (a double click, or Save pressed again): nobody is told twice.
  if v_old.quote_id is not null
     and (v_old.deposit_amount, v_old.deposit_due, v_old.deposit_received_on, v_old.balance_amount, v_old.balance_due, v_old.balance_received_on, v_old.booking_number, v_old.note)
         is not distinct from
         (v_new.deposit_amount, v_new.deposit_due, v_new.deposit_received_on, v_new.balance_amount, v_new.balance_due, v_new.balance_received_on, v_new.booking_number, v_new.note) then
    return v_old;
  end if;
  if v_old.quote_id is null and public.hub_quote_after_details(v_new) = '[]'::jsonb then
    raise exception 'Fill in at least one of the details.' using errcode = 'P0001';
  end if;

  insert into public.hub_quote_after as a (quote_id, deposit_amount, deposit_due, deposit_received_on, balance_amount, balance_due, balance_received_on, booking_number, note, updated_by)
  values (p_quote, v_new.deposit_amount, v_new.deposit_due, v_new.deposit_received_on, v_new.balance_amount, v_new.balance_due, v_new.balance_received_on, v_new.booking_number, v_new.note, auth.uid())
  on conflict (quote_id) do update
  set deposit_amount = excluded.deposit_amount, deposit_due = excluded.deposit_due, deposit_received_on = excluded.deposit_received_on,
      balance_amount = excluded.balance_amount, balance_due = excluded.balance_due, balance_received_on = excluded.balance_received_on,
      booking_number = excluded.booking_number, note = excluded.note, updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;

  -- Recording the deposit as received is the stage "Deposit received": one entry, not two.
  -- Only when that date is new: a note saved on a request that already has one moves nothing.
  v_paid := v_row.status = 'accepted' and v_new.deposit_received_on is not null and v_new.deposit_received_on is distinct from v_old.deposit_received_on;
  update public.hub_quote_requests
  set status = case when v_paid then 'deposit_paid'::public.hub_quote_status else status end,
      status_changed_at = case when v_paid then now() else status_changed_at end,
      stage_push_pending = stage_push_pending or v_paid,
      agent_unread = true, staff_unread = false, last_activity_at = now(),
      first_answered_at = coalesce(first_answered_at, now())
  where id = p_quote;
  if v_paid then
    perform public.hub_quote_event(p_quote, 'TravelXM moved this to ' || public.hub_quote_label('deposit_paid') || '.', true);
  end if;
  select * into v_row from public.hub_quote_requests where id = p_quote;

  v_details := public.hub_quote_after_details(v_new);
  perform public.hub_quote_crm_note(
    p_quote, 'Payment and booking details (Agents Hub)',
    coalesce((select string_agg((d ->> 0) || ': ' || (d ->> 1), E'\n') from jsonb_array_elements(v_details) d), 'All details were removed.'),
    'after');

  if v_new.notified_at is not null and v_new.notified_at > now() - interval '10 minutes' then
    -- Part of a notice still in the queue: that email is brought up to date. Once it has left, this is news again.
    update public.hub_email_outbox set payload = payload || jsonb_build_object('details', v_details)
    where dedupe_key = 'quote:' || p_quote || ':after:' || extract(epoch from v_new.notified_at)::bigint and status = 'pending' and claimed_at is null;
    if found then return v_new; end if;
  end if;

  update public.hub_quote_after set notified_at = now() where quote_id = p_quote returning * into v_new;
  v_key := 'quote:' || p_quote || ':after:' || extract(epoch from v_new.notified_at)::bigint;
  perform public.hub_quote_event(p_quote, 'TravelXM updated the payment and booking details.', true);
  perform public.hub_notify(v_row.agent_id, 'quote', v_title, v_body, '/quotes/' || p_quote, false);
  insert into public.hub_email_outbox (user_id, to_email, kind, subject, payload, dedupe_key)
  select v_row.agent_id, pr.email, 'quote', left(v_title || ' · ' || public.hub_quote_ref(v_row), 200),
         jsonb_build_object('heading', v_title, 'body', v_body, 'href', '/quotes/' || p_quote, 'cta', 'Open your quote',
                            'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'details', v_details)
           || case when v_row.staff_created then jsonb_build_object('quote_access', p_quote) else '{}'::jsonb end,
         v_key
  from public.profiles pr where pr.id = v_row.agent_id and pr.email is not null
  on conflict (dedupe_key) do nothing;
  return v_new;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_reopen(p_quote bigint, p_message text DEFAULT NULL::text)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_staff boolean := public.has_permission('quotes', 'update');
  v_text text := nullif(left(btrim(coalesce(p_message, '')), 4000), '');
  v_has_quote boolean;
  v_next public.hub_quote_status;
  v_who text;
  v_after public.hub_quote_after;
begin
  select * into v_row from public.hub_quote_requests where id = p_quote for update;
  if v_row.id is null or not (v_staff or (v_row.agent_id = auth.uid() and (v_row.staff_created or public.is_verified_agent()))) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  -- On their own request a team member acts as the advisor.
  if v_row.agent_id = auth.uid() then v_staff := false; end if;
  if v_row.status = 'completed' then raise exception 'This trip is completed. Send a new request instead.' using errcode = 'P0001'; end if;
  if v_row.status not in ('lost', 'cancelled') then return v_row; end if;

  v_has_quote := exists (select 1 from public.hub_quote_proposals where quote_id = p_quote);
  if v_staff then
    v_next := coalesce(v_row.closed_from_status, case when v_has_quote then 'renegotiating' else 'request' end::public.hub_quote_status);
    if v_next = 'quoted' and not v_has_quote then v_next := 'request'; end if;
    if v_next in ('lost', 'cancelled', 'completed') then v_next := case when v_has_quote then 'renegotiating' else 'request' end; end if;
    v_who := 'TravelXM';
  else
    v_next := case when v_has_quote and coalesce(v_row.closed_from_status, 'quoted') <> 'request' then 'renegotiating' else 'request' end;
    select coalesce(nullif(btrim(p.full_name), ''), 'the advisor') into v_who from public.profiles p where p.id = auth.uid();
  end if;

  update public.hub_quote_requests
  set status = v_next, status_changed_at = now(), stage_push_pending = true,
      accepted_proposal_id = case when v_next in ('request', 'quoted', 'renegotiating') then null else accepted_proposal_id end,
      staff_unread = not v_staff, agent_unread = v_staff, last_activity_at = now(),
      first_answered_at = case when v_staff then coalesce(first_answered_at, now()) else first_answered_at end
  where id = p_quote returning * into v_row;

  -- The advisor asks for a new deal: what was paid and booked for the old one leaves the
  -- request, and stays with the team as a private note. When the team reopens, it is the same deal.
  if not v_staff then
    delete from public.hub_quote_after where quote_id = p_quote returning * into v_after;
    if public.hub_quote_after_details(v_after) <> '[]'::jsonb then
      insert into public.hub_quote_staff_notes (quote_id, kind, body)
      select p_quote, 'note', left('Payment and booking details of the earlier booking. They were taken off this request when the advisor asked again on '
        || public.hub_day_text(public.hub_today()) || E'.\n' || string_agg((d ->> 0) || ': ' || (d ->> 1), E'\n'), 4000)
      from jsonb_array_elements(public.hub_quote_after_details(v_after)) d;
    end if;
  end if;

  perform public.hub_quote_event(p_quote, 'Reopened by ' || v_who || ' on ' || public.hub_day_text(public.hub_today()) || '.', v_staff);
  if v_text is not null then
    insert into public.hub_quote_messages (quote_id, sender_id, from_staff, body) values (p_quote, auth.uid(), v_staff, v_text);
  end if;
  perform public.hub_quote_crm_note(p_quote, 'Request reopened (Agents Hub)', 'Reopened by ' || v_who || ' on ' || public.hub_day_text(public.hub_today()) || '. Stage: ' || public.hub_quote_label(v_next) || '.');
  if v_staff then
    perform public.hub_quote_notify_agent(v_row, 'Your quote request was reopened', 'Our team is working on it again. Open it to see where it stands.');
  else
    perform public.hub_quote_notify_staff(v_row, 'Request reopened', coalesce(left(v_text, 400), v_row.title));
  end if;
  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_quote_accept(p_quote bigint, p_proposal bigint, p_option bigint DEFAULT NULL::bigint, p_message text DEFAULT NULL::text)
 RETURNS hub_quote_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_quote_requests;
  v_prop public.hub_quote_proposals;
  v_options int;
  v_what text;
  v_email text;
  v_first text;
  v_when text;
begin
  select * into v_row from public.hub_quote_requests where id = p_quote and agent_id = auth.uid() for update;
  if v_row.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if v_row.status = 'accepted' and v_row.accepted_proposal_id = p_proposal and v_row.accepted_option_id is not distinct from p_option then
    return v_row;
  end if;
  select * into v_prop from public.hub_quote_proposals where quote_id = p_quote order by version desc limit 1;
  if v_prop.id is not null and v_prop.id is distinct from p_proposal then
    raise exception 'There is a newer quote. Reload the page and look at it before you accept.' using errcode = 'P0001';
  end if;
  select count(*) into v_options from public.hub_quote_proposal_options where proposal_id = v_prop.id;
  if v_options > 0 and p_option is null then raise exception 'This quote has more than one option. Choose one of them first.' using errcode = 'P0001'; end if;
  if p_option is not null and not exists (select 1 from public.hub_quote_proposal_options where id = p_option and proposal_id = v_prop.id) then
    raise exception 'That option is not part of this quote. Reload the page and choose again.' using errcode = 'P0001';
  end if;

  perform set_config('hub.accept_option', coalesce(p_option::text, ''), true);
  v_row := public.hub_quote_advisor_action(p_quote, 'accept', p_message);
  perform set_config('hub.accept_option', '', true);

  -- Each acceptance is news of its own, also of a version accepted before; a double click never gets here.
  v_when := extract(epoch from v_row.status_changed_at)::bigint::text;

  v_what := case when p_option is not null then public.hub_quote_option_text(p_option)
                 else nullif(concat_ws(', ', case when v_prop.version > 1 then 'version ' || v_prop.version end, public.hub_usd(v_prop.total_price)), '') end;
  if p_option is not null then
    perform public.hub_quote_event(p_quote, 'Option chosen: ' || v_what || '.', false);
    -- The team's bell says which option, not only that something was accepted.
    update public.hub_notifications set body = left('Option chosen: ' || v_what || ' · ' || coalesce(body, ''), 600)
    where user_id in (select p.id from public.profiles p where p.role <> 'agent')
      and href = '/admin/quotes/' || p_quote and title = 'Quote accepted' and created_at = now();
    perform public.hub_quote_crm_note(p_quote, 'Quote accepted in the Hub', 'The advisor accepted version ' || v_prop.version || '. Option chosen: ' || v_what || '.');
  end if;

  -- A receipt for the advisor, by email only (they just did it, so no bell). It is theirs alone
  -- ('copies': false), and for a request the team created it carries no button and asks for no
  -- new link ('quote_access' would replace the link they are still looking at): it only confirms.
  select p.email, nullif(btrim(p.first_name), '') into v_email, v_first from public.profiles p where p.id = v_row.agent_id;
  if v_email is not null then
    insert into public.hub_email_outbox (user_id, to_email, kind, subject, payload, dedupe_key)
    values (
      v_row.agent_id, v_email, 'quote', left('We received your acceptance · ' || public.hub_quote_ref(v_row), 200),
      jsonb_build_object(
        'heading', 'We received your acceptance',
        'body', case when v_what is not null then 'You accepted: ' || v_what || '. ' else '' end || 'Our team will email you the payment details.',
        'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'copies', false)
        || case when v_what is not null then jsonb_build_object('details', jsonb_build_array(jsonb_build_array('You accepted', v_what))) else '{}'::jsonb end
        || case when v_row.staff_created then '{}'::jsonb else jsonb_build_object('href', '/quotes/' || p_quote, 'cta', 'Open your quote') end,
      'quote:' || p_quote || ':accepted:' || v_prop.id || ':' || v_when)
    on conflict (dedupe_key) do nothing;
  end if;
  -- The people in copy are told in their own words, each with their own link to read.
  insert into public.hub_email_outbox (to_email, kind, subject, payload, dedupe_key)
  select c.email, 'quote', left('The quote was accepted · ' || public.hub_quote_ref(v_row), 200),
         jsonb_build_object(
           'heading', 'The quote was accepted',
           'body', coalesce(v_first, 'The advisor') || ' accepted' || case when v_what is not null then ': ' || v_what else ' the quote' end || '.',
           'href', '/quotes/' || p_quote, 'cta', 'Open the quote', 'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'colleague', c.id),
         'quote:' || p_quote || ':colleague:' || c.id || ':accepted:' || v_prop.id || ':' || v_when
  from public.hub_quote_colleagues c
  where c.quote_id = p_quote and c.removed_at is null
  on conflict (dedupe_key) do nothing;
  return v_row;
end $function$;

create or replace function public.hub_quote_colleague_stop(p_token uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_me public.hub_quote_colleagues;
  v_id bigint;
begin
  select * into v_me from public.hub_quote_colleagues where stop_token = p_token;
  if v_me.id is null then return false; end if;
  -- They may have been added again since this email: stop that one too.
  for v_id in select id from public.hub_quote_colleagues where quote_id = v_me.quote_id and email = v_me.email and removed_at is null loop
    perform public.hub_quote_colleague_drop(v_id, 'self');
  end loop;
  -- Someone already taken out of copy said it too: nobody can add them again.
  update public.hub_quote_colleagues set removed_by = 'self'
  where quote_id = v_me.quote_id and email = v_me.email and removed_by <> 'self';
  return true;
end $$;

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
        then 'We have marked this booking as cancelled. If that is not right, or your client''s plans change, open the request and press "Ask again for new dates".'
        else 'We have closed this request for now. Nothing is lost: if your client''s plans change, open the request and press "Ask again for new dates". We will be glad to pick it up.' end);
  end if;
  return v_row;
end $function$;
