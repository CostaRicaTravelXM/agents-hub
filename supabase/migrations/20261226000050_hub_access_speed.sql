-- Admin > Agents with 2,000 advisors: the access checks below ran once per row. Inside
-- (select ...) they run once per query and answer the same.
alter policy profiles_select on public.profiles using (id = (select auth.uid()) or (select public.can_view_people()));
alter policy enrollments_select on public.enrollments using (user_id = (select auth.uid()) or (select public.can_view_progress()));
alter policy certificates_select on public.certificates using (user_id = (select auth.uid()) or (select public.can_view_progress()));
alter policy learning_time_select on public.learning_time_daily using (user_id = (select auth.uid()) or (select public.can_view_progress()));
alter policy lesson_progress_select on public.lesson_progress using (user_id = (select auth.uid()) or (select public.can_view_progress()));

-- The same for "never confirmed their email": one list read once, in place of a question
-- per advisor. Someone who may not list accounts still gets nothing.
create function public.hub_unconfirmed_signups()
returns setof uuid language sql stable security definer set search_path = public as $$
  select u.id from auth.users u
  where u.email_confirmed_at is null
    and coalesce(u.raw_user_meta_data ->> 'staff_invite', '') <> 'true'
    and coalesce(u.raw_user_meta_data ->> 'team_invite', '') <> 'true'
    and (select public.can_view_people() or auth.role() = 'service_role');
$$;
revoke execute on function public.hub_unconfirmed_signups() from public, anon;
grant execute on function public.hub_unconfirmed_signups() to authenticated, service_role;

create or replace view public.agent_summary with (security_invoker = true) as
 SELECT id,
    email,
    full_name,
    company,
    country,
    role,
    created_at,
    last_seen_at,
    onboarded_at,
    ( SELECT count(*) AS count
           FROM enrollments e
          WHERE e.user_id = p.id) AS enrollments,
    ( SELECT count(*) AS count
           FROM enrollments e
          WHERE e.user_id = p.id AND e.completed_at IS NOT NULL) AS completed_courses,
    ( SELECT count(*) AS count
           FROM certificates c
          WHERE c.user_id = p.id) AS certificates,
    ( SELECT COALESCE(sum(t.seconds), 0::bigint) AS "coalesce"
           FROM learning_time_daily t
          WHERE t.user_id = p.id) AS learning_seconds,
    ( SELECT COALESCE(round(avg(e.progress_pct), 1), 0::numeric) AS "coalesce"
           FROM enrollments e
          WHERE e.user_id = p.id) AS avg_progress,
    ( SELECT max(e.last_activity_at) AS max
           FROM enrollments e
          WHERE e.user_id = p.id) AS last_activity_at,
    (id IN (SELECT hub_unconfirmed_signups())) AS unconfirmed_signup
   FROM profiles p;
drop function public.hub_signup_unconfirmed(uuid);

-- The course functions call these four as their owner. Called directly, one advisor could
-- enroll another, or read which modules another has finished.
revoke execute on function public.ensure_enrollment(uuid, uuid), public.recompute_enrollment(uuid, uuid),
  public.module_completed(uuid, uuid), public.module_unlocked(uuid, uuid) from public, anon, authenticated;

-- Deleting an account looks for its rows here.
create index if not exists learning_events_user_idx on public.learning_events (user_id);
create index if not exists hub_email_outbox_user_idx on public.hub_email_outbox (user_id) where user_id is not null;

-- "Quote accepted" in the team's bell: found by person, not by reading every notification.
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
      'quote:' || p_quote || ':accepted:' || v_prop.id)
    on conflict (dedupe_key) do nothing;
  end if;
  -- The people in copy are told in their own words, each with their own link to read.
  insert into public.hub_email_outbox (to_email, kind, subject, payload, dedupe_key)
  select c.email, 'quote', left('The quote was accepted · ' || public.hub_quote_ref(v_row), 200),
         jsonb_build_object(
           'heading', 'The quote was accepted',
           'body', coalesce(v_first, 'The advisor') || ' accepted' || case when v_what is not null then ': ' || v_what else ' the quote' end || '.',
           'href', '/quotes/' || p_quote, 'cta', 'Open the quote', 'quote', v_row.title, 'ref', public.hub_quote_ref(v_row), 'colleague', c.id),
         'quote:' || p_quote || ':colleague:' || c.id || ':accepted:' || v_prop.id
  from public.hub_quote_colleagues c
  where c.quote_id = p_quote and c.removed_at is null
  on conflict (dedupe_key) do nothing;
  return v_row;
end $function$;
