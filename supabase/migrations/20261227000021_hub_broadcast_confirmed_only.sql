-- Announcements go to advisors who confirmed their email, and to the accounts the team made
-- for people. Sign-ups that never confirmed (mostly bots) are left out of the count and of
-- the sending. The rule for "never confirmed" is written once, in hub_unconfirmed_accounts().

-- For other database functions only: it asks no permission.
create function public.hub_unconfirmed_accounts()
returns setof uuid
language sql stable security definer set search_path = public as $$
  select u.id from auth.users u
  where u.email_confirmed_at is null
    and coalesce(u.raw_user_meta_data ->> 'staff_invite', '') <> 'true'
    and coalesce(u.raw_user_meta_data ->> 'team_invite', '') <> 'true';
$$;
revoke execute on function public.hub_unconfirmed_accounts() from public, anon, authenticated;
grant execute on function public.hub_unconfirmed_accounts() to service_role;

create or replace function public.hub_unconfirmed_signups()
returns setof uuid
language sql stable security definer set search_path = public as $$
  select a from public.hub_unconfirmed_accounts() a
  where (select public.can_view_people() or auth.role() = 'service_role');
$$;

-- Who an announcement reaches: the count and the sending ask the same question.
create function public.hub_broadcast_recipients(p_audience text, p_group_ids uuid[])
returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
  where p.role = 'agent'
    and (p_audience = 'all' or exists (
      select 1 from public.group_members gm where gm.user_id = p.id and gm.group_id = any (p_group_ids)))
    and p.id not in (select public.hub_unconfirmed_accounts());
$$;
revoke execute on function public.hub_broadcast_recipients(text, uuid[]) from public, anon, authenticated;
grant execute on function public.hub_broadcast_recipients(text, uuid[]) to service_role;

create or replace function public.count_hub_broadcast_recipients(p_audience text, p_group_ids uuid[])
returns integer
language sql stable security definer set search_path = public as $$
  select case when public.has_permission('notifications', 'read')
    then (select count(*)::int from public.hub_broadcast_recipients(p_audience, p_group_ids))
    else 0 end;
$$;

CREATE OR REPLACE FUNCTION public.send_hub_broadcast(p_title text, p_body text, p_href text, p_audience text, p_group_ids uuid[], p_send_email boolean)
 RETURNS hub_broadcasts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.hub_broadcasts;
  v_user uuid;
  v_count int := 0;
begin
  if not public.has_permission('notifications', 'create') then
    raise exception 'Your role does not allow this.' using errcode = '42501';
  end if;
  if p_audience = 'groups' and coalesce(array_length(p_group_ids, 1), 0) = 0 then
    raise exception 'Choose at least one group' using errcode = 'P0001';
  end if;

  insert into public.hub_broadcasts (title, body, href, audience, group_ids, send_email, created_by)
  values (btrim(p_title), btrim(p_body), nullif(btrim(coalesce(p_href, '')), ''), p_audience,
          case when p_audience = 'groups' then p_group_ids else '{}' end, coalesce(p_send_email, false), auth.uid())
  returning * into v_row;

  for v_user in
    select public.hub_broadcast_recipients(p_audience, p_group_ids)
  loop
    perform public.hub_notify(v_user, 'announcement', v_row.title, v_row.body, v_row.href, v_row.send_email,
                              v_row.title, jsonb_build_object('cta', 'Open in the Agents Hub'), v_row.id);
    v_count := v_count + 1;
  end loop;

  update public.hub_broadcasts
  set recipient_count = v_count,
      email_count = (select count(*) from public.hub_email_outbox o where o.broadcast_id = v_row.id)
  where id = v_row.id
  returning * into v_row;
  return v_row;
end $function$;
