-- "Complete your profile" inside the Hub, replacing the Zoho "TravelXM Agent
-- Profile" form. The profile counts as completed the moment the advisor sends
-- the form, or without any form when Zoho CRM already holds every answer.
-- Nothing is gated on it yet: is_verified_agent() is there for when it is.
--
-- The Hub's server decides what "complete" means (lib/hub/profile-requirements.ts)
-- because part of the answer may sit in Zoho, which the database cannot see.
-- So completion is service-role only; agents still cannot write this table.

alter table public.agent_verifications
  add column completed_via text check (completed_via in ('form', 'crm')),
  -- Last time the Hub asked Zoho whether this advisor's record is already complete.
  add column crm_checked_at timestamptz,
  add column crm_sync_attempts int not null default 0,
  add column crm_sync_claimed_at timestamptz,
  -- The note with the answers is written once, even when the sync is retried.
  add column crm_note_added boolean not null default false;

create index agent_verifications_crm_sync_idx on public.agent_verifications (reviewed_at)
  where status = 'approved' and crm_synced_at is null;

-- Marks the profile completed. p_answers holds only what the advisor typed (or
-- nothing, when Zoho had it all); it is merged over any saved draft.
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

  update public.agent_verifications
  set status = 'approved',
      answers = answers || coalesce(p_answers, '{}'::jsonb),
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

-- True when the Hub should ask Zoho now whether this advisor is already
-- complete: at most once a day, never for a completed profile or an unproven email.
create or replace function public.claim_profile_crm_check(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
    return false;
  end if;
  insert into public.agent_verifications (user_id, crm_checked_at)
  values (p_user, now())
  on conflict (user_id) do update
    set crm_checked_at = now()
    where public.agent_verifications.status <> 'approved'
      and (public.agent_verifications.crm_checked_at is null
           or public.agent_verifications.crm_checked_at < now() - interval '1 day')
  returning user_id into v_id;
  return v_id is not null;
end $$;

-- Takes a 10-minute lease on sending a completed profile to Zoho. Returns the
-- row when the caller should send now; nothing when it was sent, is in flight,
-- or gave up (5 tries).
create or replace function public.claim_profile_crm_sync(p_user uuid)
returns setof public.agent_verifications
language sql security definer set search_path = public as $$
  update public.agent_verifications
  set crm_sync_claimed_at = now(),
      crm_sync_attempts = crm_sync_attempts + 1
  where user_id = p_user
    and status = 'approved'
    and crm_synced_at is null
    and crm_sync_attempts < 5
    and (crm_sync_claimed_at is null or crm_sync_claimed_at < now() - interval '10 minutes')
  returning *;
$$;

revoke execute on function public.complete_agent_profile(uuid, jsonb, text, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_agent_profile(uuid, jsonb, text, text, text, text) to service_role;
revoke execute on function public.claim_profile_crm_check(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_crm_check(uuid) to service_role;
revoke execute on function public.claim_profile_crm_sync(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_crm_sync(uuid) to service_role;
