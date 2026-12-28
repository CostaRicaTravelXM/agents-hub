-- Fixes to the advisor profile and its two sends to Zoho CRM (the sign-up lead
-- and the completed profile). Additive: one function is replaced with the same
-- signature, three are new, no table or column changes, no data is rewritten.

-- ---------------------------------------------------------------- follow-up answers match the final answers
-- complete_agent_profile() merged what was typed over the saved draft. A draft
-- left by an earlier failed submit could therefore keep the Zoho id of an agency
-- picked then, next to a different name typed now, and keep a host agency,
-- consortium or licence number after the advisor changed that question to "no".
-- Now: a host agency named in this submit drops the earlier id, a follow-up is
-- dropped when its question says no, and a host agency (the partner type) has
-- no host agency of its own. lib/hub/profile-requirements.ts tidyAnswers() is
-- the same rule in the app.
create or replace function public.complete_agent_profile(
  p_user uuid,
  p_answers jsonb,
  p_via text,
  p_logo_path text default null,
  p_zoho_module text default null,
  p_zoho_record_id text default null
)
returns public.agent_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_row public.agent_verifications;
  v_new jsonb := coalesce(p_answers, '{}'::jsonb);
  v_answers jsonb;
begin
  if p_via not in ('form', 'crm') then raise exception 'unknown source %', p_via using errcode = 'P0001'; end if;
  -- Zoho links a record to an account by email, so the address must be proven.
  if not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
    raise exception 'confirm your email first' using errcode = '42501';
  end if;
  if p_logo_path is not null and split_part(p_logo_path, '/', 1) <> p_user::text then
    raise exception 'logo must be in the advisor''s own folder' using errcode = '42501';
  end if;

  insert into public.agent_verifications (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into v_row from public.agent_verifications where user_id = p_user for update;
  -- Completed once: a second call (double click, two tabs) changes nothing.
  if v_row.status = 'approved' then return v_row; end if;

  v_answers := v_row.answers;
  if v_new ? 'host_agency' then v_answers := v_answers - 'host_agency_id'; end if;
  v_answers := v_answers || v_new;
  if v_answers ->> 'partner_type' = 'Host Agency' then v_answers := v_answers - 'host_affiliated' - 'host_agency'; end if;
  if v_answers ->> 'host_affiliated' = 'no' then v_answers := v_answers - 'host_agency'; end if;
  if not (v_answers ? 'host_agency') then v_answers := v_answers - 'host_agency_id'; end if;
  if v_answers ->> 'consortium_affiliated' = 'no' then v_answers := v_answers - 'consortium'; end if;
  if v_answers ->> 'seller_license_required' = 'no' then v_answers := v_answers - 'license_number'; end if;

  update public.agent_verifications
  set status = 'approved',
      answers = v_answers,
      logo_path = coalesce(p_logo_path, logo_path),
      completed_via = p_via,
      submitted_at = coalesce(submitted_at, now()),
      reviewed_at = now(),
      review_note = null,
      zoho_module = coalesce(p_zoho_module, zoho_module),
      zoho_record_id = coalesce(p_zoho_record_id, zoho_record_id),
      -- Zoho had every answer: there is nothing to send back.
      crm_synced_at = case when p_via = 'crm' then now() else null end,
      crm_sync_error = null,
      crm_sync_attempts = 0,
      crm_sync_claimed_at = null
  where user_id = p_user
  returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------- retrying a failed send
-- Both sends stopped for good after 5 tries made on the advisor's visits. An
-- hourly job (app/api/cron/crm) now keeps trying, and Admin has "Try again".

-- How long a send waits after its last try before the hourly job takes it:
-- an hour for the first tries, then 2, 4 and 8 hours. A send that keeps
-- failing is tried about three times a day.
create or replace function public.crm_retry_wait(p_attempts int)
returns interval language sql immutable as $$
  select make_interval(hours => case when p_attempts <= 5 then 1 when p_attempts = 6 then 2 when p_attempts = 7 then 4 else 8 end);
$$;

-- Takes a lease on a small batch of sends that are due, counting the try, and
-- returns them. 'lead': the sign-up lead (hub_crm_leads). 'profile': a completed
-- profile (agent_verifications), including one never tried because Zoho was
-- down when it was completed. The longest-waiting go first and a claimed row
-- moves to the back, so one that always fails never holds the others. Stops at
-- 30 tries, until someone presses "Try again". Staff accounts are never sent.
create or replace function public.claim_crm_retries(p_limit int default 10, p_leads boolean default true, p_profiles boolean default true)
returns table (user_id uuid, kind text)
language sql security definer set search_path = public as $$
  with due_leads as (
    select l.user_id
    from public.hub_crm_leads l
    join public.profiles p on p.id = l.user_id and p.role = 'agent'
    where p_leads
      and l.sent_at is null
      and l.attempts < 30
      and coalesce(l.claimed_at, l.created_at) < now() - public.crm_retry_wait(l.attempts)
    order by coalesce(l.claimed_at, l.created_at)
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update of l skip locked
  ),
  claimed_leads as (
    update public.hub_crm_leads l
    set claimed_at = now(), attempts = l.attempts + 1
    from due_leads d
    where l.user_id = d.user_id
    returning l.user_id
  ),
  due_profiles as (
    select v.user_id
    from public.agent_verifications v
    join public.profiles p on p.id = v.user_id and p.role = 'agent'
    where p_profiles
      and v.status = 'approved'
      and v.completed_via is distinct from 'crm'
      and v.crm_synced_at is null
      and v.crm_sync_attempts < 30
      and coalesce(v.crm_sync_claimed_at, v.reviewed_at, v.updated_at) < now() - public.crm_retry_wait(v.crm_sync_attempts)
    order by coalesce(v.crm_sync_claimed_at, v.reviewed_at, v.updated_at)
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update of v skip locked
  ),
  claimed_profiles as (
    update public.agent_verifications v
    set crm_sync_claimed_at = now(), crm_sync_attempts = v.crm_sync_attempts + 1
    from due_profiles d
    where v.user_id = d.user_id
    returning v.user_id
  )
  select c.user_id, 'lead'::text from claimed_leads c
  union all
  select c.user_id, 'profile'::text from claimed_profiles c;
$$;

-- Admin → Agents → an advisor → "Try again": puts a send that gave up back at
-- its first try. The app then sends it at once. Allowed to whoever may invite
-- advisors (the Agents area has no other write permission).
create or replace function public.hub_crm_retry(p_user uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission('agents', 'create') then raise exception 'Your role does not allow this.' using errcode = '42501'; end if;
  if p_kind = 'lead' then
    update public.hub_crm_leads set attempts = 0, claimed_at = null where user_id = p_user and sent_at is null;
  elsif p_kind = 'profile' then
    update public.agent_verifications set crm_sync_attempts = 0, crm_sync_claimed_at = null
    where user_id = p_user and status = 'approved' and crm_synced_at is null;
  else
    raise exception 'unknown send %', p_kind using errcode = 'P0001';
  end if;
end $$;

revoke execute on function public.crm_retry_wait(int) from public, anon, authenticated;
grant execute on function public.crm_retry_wait(int) to service_role;
revoke execute on function public.claim_crm_retries(int, boolean, boolean) from public, anon, authenticated;
grant execute on function public.claim_crm_retries(int, boolean, boolean) to service_role;
revoke execute on function public.hub_crm_retry(uuid, text) from public, anon;
grant execute on function public.hub_crm_retry(uuid, text) to authenticated, service_role;
