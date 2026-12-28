-- Every email about one request belongs to one thread in the advisor's inbox: one subject,
-- decided when the first email leaves, and one hidden mark that every email refers to.
alter table public.hub_quote_requests
  add column email_mark uuid not null default gen_random_uuid(),
  add column email_subject text check (char_length(email_subject) between 1 and 200),
  -- The Message-ID of the email the advisor wrote first, for a request made from it.
  add column email_reply_to text check (char_length(email_reply_to) <= 998);
create unique index hub_quote_requests_email_mark_key on public.hub_quote_requests (email_mark);

-- The thread of a request. The subject is fixed on the first call and never changes, because a
-- changed subject splits the thread in Gmail. p_wait: with no Booking number yet, return nothing.
create function public.hub_quote_email_thread(p_quote bigint, p_wait boolean default false)
returns table (subject text, mark uuid, reply_to text)
language plpgsql security definer set search_path = public as $$
begin
  update public.hub_quote_requests q
  set email_subject = left(public.hub_quote_ref(q) || ' · ' || q.title, 200)
  where q.id = p_quote and q.email_subject is null and not (p_wait and q.zoho_deal_number is null);
  return query
  select q.email_subject, q.email_mark, q.email_reply_to from public.hub_quote_requests q
  where q.id = p_quote and q.email_subject is not null;
end $$;
revoke execute on function public.hub_quote_email_thread(bigint, boolean) from public, anon, authenticated;
grant execute on function public.hub_quote_email_thread(bigint, boolean) to service_role;
