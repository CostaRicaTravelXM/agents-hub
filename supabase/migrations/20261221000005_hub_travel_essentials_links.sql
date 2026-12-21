-- Travel Essentials: the Amazon list links confirmed on 2026-12-21, and which
-- collections start as drafts. Only touches hub_essentials rows from the seed.
-- A link is written only where there is none yet, so a link staff changed in
-- Admin is kept. Collections with no Amazon list or no cover stay as drafts
-- until staff add them in Admin > Travel Essentials.

update public.hub_essentials e
set amazon_url = v.url
from (values
  ('pura-vida-travel-essentials', 'https://a.co/0e7yXMPo'),
  ('tropical-weather-ready', 'https://a.co/01LAOTeq'),
  ('coastal-days-beach-kit', 'https://a.co/0auZ3Ttw'),
  ('healthy-traveler-care-kit', 'https://a.co/08z9KE0Q'),
  ('connected-traveler-gadgets', 'https://a.co/0bGkZV0O'),
  ('guanacaste-sun-surf-coast', 'https://a.co/0hkMGP2s'),
  ('arenal-volcano-hot-springs', 'https://a.co/0guZoK9o'),
  ('monteverde-cloud-forest', 'https://a.co/0h5AYGaN'),
  ('manuel-antonio-coast-park', 'https://a.co/02YMgVDU'),
  ('tortuguero-canals-turtles', 'https://a.co/0dZ9xgnJ'),
  ('caribbean-pura-vida', 'https://a.co/05hLtI9Q'),
  ('osa-wild', 'https://a.co/0bbGydcc'),
  ('san-jose-central-valley-explorer', 'https://a.co/0bG93SH0')
) as v(slug, url)
where e.slug = v.slug and e.amazon_url is null;

update public.hub_essentials
set status = 'draft'
where status = 'published'
  and (amazon_url is null or image_key is null or image_key = '');
