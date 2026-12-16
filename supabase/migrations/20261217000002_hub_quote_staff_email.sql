-- Team accounts hear about a quote in the bell only. The emails go to the shared
-- mailboxes in QUOTE_STAFF_EMAILS, which the server queues (lib/hub/email-outbox.ts).
create or replace function public.hub_quote_notify_staff(q public.hub_quote_requests, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  select public.hub_notify(p.id, 'quote', p_title, p_body, '/admin/quotes/' || q.id, false)
  from public.profiles p
  left join public.hub_roles r on r.id = p.hub_role_id or (p.hub_role_id is null and r.system_key = p.role::text)
  where p.role = 'admin'
     or (p.role = 'content_manager' and coalesce(r.permissions -> 'quotes', '[]'::jsonb) ? 'update');
$$;
