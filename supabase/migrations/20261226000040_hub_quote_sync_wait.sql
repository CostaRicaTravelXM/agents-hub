-- With Zoho down, a new request ran out of its 8 tries in about two hours. It now gets 30,
-- like a sign-up: the first ones as quick as before, then hours apart (crm_retry_wait).
-- The same for a stage Zoho refuses. Only the job waits; a change to the request, or
-- "Try again", is sent at once. A request with nothing failing never waits.
CREATE OR REPLACE FUNCTION public.claim_hub_quote_sync(p_quote bigint)
 RETURNS SETOF hub_quote_requests
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update public.hub_quote_requests
  set crm_claimed_at = now(),
      crm_last_attempt_at = now(),
      crm_attempts = crm_attempts + case when zoho_deal_id is null then 1 else 0 end
  where id = p_quote
    and (crm_claimed_at is null or crm_claimed_at < now() - interval '3 minutes')
    and (zoho_deal_id is not null or crm_attempts < 30)
    and zoho_gone_at is null
  returning *;
$function$;

CREATE OR REPLACE FUNCTION public.hub_quote_sync_queue(p_limit integer DEFAULT 25)
 RETURNS SETOF bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select q.id
  from public.hub_quote_requests q
  cross join lateral (select case when q.zoho_deal_id is null then q.crm_attempts when q.stage_push_pending and q.stage_push_attempts < 30 then q.stage_push_attempts else 0 end as tries) t
  where q.zoho_gone_at is null
    and (q.zoho_deal_id is not null or q.crm_attempts < 30)
    and (q.crm_claimed_at is null or q.crm_claimed_at < now() - interval '3 minutes')
    and coalesce(q.crm_last_attempt_at, '-infinity') < now() - case when t.tries < 4 then interval '0' else public.crm_retry_wait(t.tries) end
    and (
      q.zoho_deal_id is null
      or (q.stage_push_pending and q.stage_push_attempts < 30)
      or exists (select 1 from public.hub_quote_messages m where m.quote_id = q.id and m.kind = 'message' and not m.crm_note_added)
      or exists (select 1 from public.hub_quote_crm_notes n where n.quote_id = q.id and not n.added)
    )
  order by q.crm_last_attempt_at asc nulls first, q.id
  limit greatest(1, least(coalesce(p_limit, 25), 200));
$function$;
