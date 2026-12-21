-- TravelXM Agents Hub · Travel Essentials.
-- Amazon packing-list collections an advisor reads as a guide, then shares with
-- a client or opens on Amazon. The team writes them in Admin > Travel Essentials.
--
-- A collection without an Amazon link is shown to advisors as "Coming soon":
-- the guide can be read, and there is nothing to share or open yet.

create table public.hub_essentials (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  -- general: every traveler. region: matched to the itinerary. activity: matched to the tours booked.
  layer text not null default 'general' check (layer in ('general', 'region', 'activity')),
  -- One line on the card.
  description text check (description is null or char_length(description) <= 200),
  -- The sentence under the title on the collection's page.
  intro text check (intro is null or char_length(intro) <= 400),
  image_key text,
  image_alt text check (image_alt is null or char_length(image_alt) <= 200),
  -- The written guide: setting paragraphs, sections with their products, what not
  -- to buy, luggage notes, a note and related collections. Shape in lib/hub/essentials.ts.
  guide jsonb not null default '{}'::jsonb check (jsonb_typeof(guide) = 'object'),
  -- Amazon's own addresses only, the same rule as normalizeAmazonUrl() in the app.
  amazon_url text check (
    amazon_url is null
    or amazon_url ~ '^https://(www\.amazon\.com|amazon\.com|a\.co|amzn\.to)/[^[:space:]]+$'
  ),
  status public.course_status not null default 'draft',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hub_essentials_status_idx on public.hub_essentials (status, layer, sort_order);
create trigger hub_essentials_touch before update on public.hub_essentials
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- access
alter table public.hub_essentials enable row level security;

-- Advisors read published collections. The team reads all of them, and each
-- change needs its own permission in the "travel_essentials" area.
create policy hub_essentials_select on public.hub_essentials for select to authenticated
  using (status = 'published' or public.has_permission('travel_essentials', 'read'));
create policy hub_essentials_insert on public.hub_essentials for insert to authenticated
  with check (public.has_permission('travel_essentials', 'create'));
create policy hub_essentials_update on public.hub_essentials for update to authenticated
  using (public.has_permission('travel_essentials', 'update')) with check (public.has_permission('travel_essentials', 'update'));
create policy hub_essentials_delete on public.hub_essentials for delete to authenticated
  using (public.has_permission('travel_essentials', 'delete'));

grant select, insert, update, delete on public.hub_essentials to authenticated;
revoke all on public.hub_essentials from anon;
grant all on public.hub_essentials to service_role;

-- The content team looks after the collections out of the box; an admin can
-- change that in Roles. Admins always can.
update public.hub_roles
set permissions = permissions || '{"travel_essentials": ["read", "create", "update", "delete"]}'::jsonb
where system_key = 'content_manager';
