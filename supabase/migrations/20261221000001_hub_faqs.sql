-- TravelXM Agents Hub · FAQs.
-- Short questions and answers advisors read and pass on to their clients,
-- filed under categories the team manages in Admin → FAQs.
--
-- An answer is plain text with two conventions, turned into paragraphs and
-- lists by lib/hub/faqs.ts (never into raw HTML):
--   a blank line starts a new paragraph;
--   a line that starts with "- " is a list item.

-- ---------------------------------------------------------------- categories
create table public.hub_faq_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  -- A short caution shown above the category's questions, such as "rules change, check before you travel".
  note text check (note is null or char_length(note) <= 500),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index hub_faq_categories_name_idx on public.hub_faq_categories (lower(btrim(name)));
create trigger hub_faq_categories_touch before update on public.hub_faq_categories
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- questions
create table public.hub_faqs (
  id uuid primary key default gen_random_uuid(),
  -- A category with questions cannot be deleted: move or delete them first.
  category_id uuid not null references public.hub_faq_categories (id) on delete restrict,
  question text not null check (char_length(btrim(question)) between 5 and 300),
  answer text not null check (char_length(btrim(answer)) between 1 and 6000),
  status public.course_status not null default 'draft',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hub_faqs_category_idx on public.hub_faqs (category_id, sort_order);
create index hub_faqs_status_idx on public.hub_faqs (status);
-- The same question is not filed twice under one category.
create unique index hub_faqs_question_idx on public.hub_faqs (category_id, lower(btrim(question)));
create trigger hub_faqs_touch before update on public.hub_faqs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- access
alter table public.hub_faq_categories enable row level security;
alter table public.hub_faqs enable row level security;

-- Category names are not secret: every signed-in account reads them.
create policy hub_faq_categories_select on public.hub_faq_categories for select to authenticated
  using (true);
create policy hub_faq_categories_insert on public.hub_faq_categories for insert to authenticated
  with check (public.has_permission('faqs', 'create'));
create policy hub_faq_categories_update on public.hub_faq_categories for update to authenticated
  using (public.has_permission('faqs', 'update')) with check (public.has_permission('faqs', 'update'));
create policy hub_faq_categories_delete on public.hub_faq_categories for delete to authenticated
  using (public.has_permission('faqs', 'delete'));

-- Advisors read published questions; the team reads drafts too.
create policy hub_faqs_select on public.hub_faqs for select to authenticated
  using (status = 'published' or public.has_permission('faqs', 'read'));
create policy hub_faqs_insert on public.hub_faqs for insert to authenticated
  with check (public.has_permission('faqs', 'create'));
create policy hub_faqs_update on public.hub_faqs for update to authenticated
  using (public.has_permission('faqs', 'update')) with check (public.has_permission('faqs', 'update'));
create policy hub_faqs_delete on public.hub_faqs for delete to authenticated
  using (public.has_permission('faqs', 'delete'));

grant select, insert, update, delete on public.hub_faq_categories, public.hub_faqs to authenticated;
revoke all on public.hub_faq_categories, public.hub_faqs from anon;
grant all on public.hub_faq_categories, public.hub_faqs to service_role;

-- The content team looks after FAQs out of the box; an admin can change that in Roles.
-- (Admins always can. Custom roles get it when an admin ticks it.)
update public.hub_roles
set permissions = permissions || '{"faqs": ["read", "create", "update", "delete"]}'::jsonb
where system_key = 'content_manager';

-- ---------------------------------------------------------------- starting content
-- Packing and travel insurance come from "TravelXM Hub FAQs: Packing and Travel
-- Insurance" (Dec 15, 2026). Idempotent: an admin edit is never overwritten by a re-run.
insert into public.hub_faq_categories (slug, name, note, sort_order) values
  ('for-agents', 'For agents', null, 0),
  ('packing', 'Packing',
   'Entry rules and insurance terms change. Advisors should confirm entry requirements on https://travel.state.gov before each departure and read the actual policy wording before recommending coverage.', 1),
  ('travel-insurance', 'Travel insurance',
   'Entry rules and insurance terms change. Advisors should confirm entry requirements on https://travel.state.gov before each departure and read the actual policy wording before recommending coverage.', 2)
on conflict (slug) do nothing;

insert into public.hub_faqs (category_id, question, answer, status, sort_order)
select c.id, f.question, f.answer, 'published'::public.course_status, f.sort_order
from (values
  -- ------------------------------------------------------------ for agents
  ('for-agents', 0, 'What commission does TravelXM pay?',
   $a$TravelXM pays a 15% commission on the total sale amount.$a$),
  ('for-agents', 1, 'How is commission paid?',
   $a$The commission is paid by check on the last day of the trip. The check is made payable to the host agency, with the travel agent’s name in the memo to identify who the commission belongs to.

An email notification is sent once the check has been mailed.$a$),

  -- ------------------------------------------------------------ packing
  ('packing', 0, 'What is the single most important packing advice for Costa Rica?',
   $a$Pack for the regions on the itinerary, not for “the tropics.” Guanacaste and the Nicoya coast are hot and dry much of the year, Monteverde’s cloud forest can be cool and windy, and the Osa Peninsula is hot and humid. Light, quick-dry layers plus one warm layer cover almost every combination.$a$),
  ('packing', 1, 'What clothing should clients bring?',
   $a$- Breathable, quick-dry shirts and pants (long sleeves help with sun and insects)
- One fleece or light sweater for Monteverde, Arenal evenings and air-conditioned vans
- Two swimsuits, so one can dry
- One smart-casual outfit for dinners at luxury properties; jackets and formal wear are rarely needed
- Cotton is slow to dry in humidity, so keep it to a minimum$a$),
  ('packing', 2, 'Do clients need rain gear?',
   $a$Yes, in every season. The green season (roughly May to November) brings afternoon showers, and cloud forests can be damp year-round. A lightweight packable rain jacket and a dry bag or zip-lock bags for phones and passports are enough; umbrellas are awkward on trails.$a$),
  ('packing', 3, 'What footwear works best?',
   $a$Three pairs cover most trips: closed-toe hiking shoes or trail runners with good grip, water sandals with a heel strap for rivers and boats, and flip-flops or slides for the pool and beach. Break in new shoes before the trip.$a$),
  ('packing', 4, 'What sun and insect protection should clients pack?',
   $a$High-SPF, reef-safe sunscreen, a wide-brimmed hat, sunglasses and insect repellent (DEET or picaridin). These are sold in Costa Rica but often cost more, especially at lodges and resorts.$a$),
  ('packing', 5, 'Which documents should clients carry?',
   $a$- A passport book (a passport card is not accepted for flights). Advisors should check current validity rules on https://travel.state.gov; we recommend at least six months of remaining validity to avoid airline boarding issues.
- Proof of a return or onward flight
- Printed and digital copies of the passport, itinerary, TravelXM contact details and the insurance policy with its 24-hour assistance number$a$),
  ('packing', 6, 'Are there luggage limits on domestic flights?',
   $a$Yes. Small domestic aircraft, such as flights to Puerto Jiménez for the Osa Peninsula, have much stricter weight limits than international flights, and excess bags may travel on a later flight. Clients should pack in soft-sided bags and check the exact allowance on their ticket. Ask TravelXM in advance about options for larger bags.$a$),
  ('packing', 7, 'Will clients need adapters or cash?',
   $a$Costa Rica uses the same plug type and voltage as the US, so US devices work without adapters. US dollars and major credit cards are widely accepted; small bills in dollars or local colónes are useful for tips and roadside stops. Clients should tell their bank they are travelling.$a$),
  ('packing', 8, 'What health items should go in the carry-on?',
   $a$Prescription medicines in their original containers, with enough for a few extra days; motion-sickness tablets for winding mountain roads and boat transfers; a small first-aid kit; and a reusable water bottle. Dietary needs and allergies should be shared with TravelXM before travel so every lodge and guide is informed.$a$),

  -- ------------------------------------------------------------ travel insurance
  ('travel-insurance', 0, 'Does TravelXM sell or include travel insurance?',
   $a$No. TravelXM does not offer travel insurance today, and no TravelXM package includes it. Advisors and their clients arrange their own coverage, typically through the advisor’s host agency’s preferred provider or an insurer the client chooses.$a$),
  ('travel-insurance', 1, 'Is travel insurance required to enter Costa Rica?',
   $a$No. Costa Rica dropped its pandemic-era insurance requirement for tourists on April 1, 2022. It is still strongly recommended.$a$),
  ('travel-insurance', 2, 'Why should clients buy insurance if it is not required?',
   $a$Most US health plans give little or no coverage abroad, and private hospitals in Costa Rica usually expect payment up front. Many TravelXM itineraries include remote areas such as the Osa Peninsula and activities such as zip-lining and rafting, where a medical evacuation can be very expensive. Insurance also protects the non-refundable deposits on a premium trip.$a$),
  ('travel-insurance', 3, 'What coverage should clients look for?',
   $a$- Emergency medical, with high limits
- Medical evacuation and repatriation
- Trip cancellation and interruption, matched to the full non-refundable trip cost
- Adventure activities (zip-lining, rafting, canyoning, surfing); some policies exclude these
- Travel delay and baggage
- Cancel For Any Reason (CFAR), for clients who want the most flexibility

As a rough guide, comprehensive policies often cost about 4% to 8% of the trip price, depending on age, trip length and coverage.$a$),
  ('travel-insurance', 4, 'When should clients buy it?',
   $a$Soon after paying the first deposit. Some benefits, such as pre-existing condition waivers and CFAR, are often available only if the policy is bought within a short window after that deposit. The insured trip cost should be updated if the itinerary grows.$a$),
  ('travel-insurance', 5, 'What should advisors do if a client declines insurance?',
   $a$Offer it in writing at booking, and record the client’s decision in writing (many advisors use a signed waiver). If the client does buy a policy, share the insurer’s name, policy number and 24-hour assistance number with TravelXM so our ground team can help coordinate in an emergency. Advisors should follow their host agency’s rules and state licensing requirements before advising on specific policies.$a$)
) as f (category_slug, sort_order, question, answer)
join public.hub_faq_categories c on c.slug = f.category_slug
on conflict do nothing;
