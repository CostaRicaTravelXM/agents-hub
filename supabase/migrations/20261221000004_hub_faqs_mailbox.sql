-- TravelXM Agents Hub · FAQs from the support mailbox.
-- 36 questions advisors keep asking by email, approved on Dec 21, 2026.
-- Five of them still need a confirmed answer: they are loaded as drafts, with
-- "DRAFT:" at the start of the answer, so only the team sees them in Admin → FAQs.
--
-- Same plain-text conventions as 20261221000001_hub_faqs.sql.
-- Idempotent: an admin edit is never overwritten by a re-run.

-- ---------------------------------------------------------------- categories
insert into public.hub_faq_categories (slug, name, note, sort_order) values
  ('quotes-and-booking', 'Quotes and booking', null, 3),
  ('payments-and-deposits', 'Payments and deposits', null, 4),
  ('cancellations-and-changes', 'Cancellations and changes', null, 5),
  ('on-the-trip', 'On the trip', null, 6),
  ('fam-trips', 'FAM trips', null, 7)
on conflict do nothing;

-- ---------------------------------------------------------------- questions
insert into public.hub_faqs (category_id, question, answer, status, sort_order)
select c.id, f.question, f.answer, f.status::public.course_status, f.sort_order
from (values
  -- ------------------------------------------------------------ for agents (after the two on commission)
  ('for-agents', 2, 'published', 'Is my commission already included in the price you quote?',
   $a$Yes. The price in every itinerary already includes your 15% travel advisor commission, so the figure you receive is the price your client pays.$a$),
  ('for-agents', 3, 'published', 'Will my clients see TravelXM’s name on the proposal?',
   $a$No. Proposals are white-label: they carry your name and contact details, so you can forward them to your clients exactly as you receive them.$a$),
  ('for-agents', 4, 'published', 'How do I register with TravelXM if I work under a host agency?',
   $a$Fill in the TravelXM Agent Profile form, tick that you are affiliated with a host agency and pick it from the Host Agency Name list.

If your host agency is not in the list, tell us and we will add it so you and your colleagues can register.$a$),
  ('for-agents', 5, 'published', 'What kinds of trips does TravelXM specialise in?',
   $a$Weddings, honeymoons, golf, fishing, surfing, wellness, groups and luxury travel, plus hotels, tours and activities across Costa Rica. Luxury is our strongest speciality.

We work mainly with 4- and 5-star hotels and use 3-star properties only when a client asks for them.$a$),
  ('for-agents', 6, 'published', 'Can I see a sample itinerary before I have a client with dates?',
   $a$Yes. We can send example itineraries we have sold so you can see how programmes are built and roughly what they cost. Sample prices are only examples; the final price depends on the travel month and on availability.$a$),
  ('for-agents', 7, 'published', 'Where do I find marketing materials and training?',
   $a$In the TravelXM Agents Hub. It has flyers you can brand with your own details, master classes that give you a certificate to share, current offers, destination magazines and FAM trip information.$a$),

  -- ------------------------------------------------------------ quotes and booking
  ('quotes-and-booking', 0, 'published', 'What do you need from me to prepare a quote?',
   $a$- Travel dates, or a flexible window
- Number of travellers and rooms
- Ages of any children
- The destinations or interests your clients have in mind
- An approximate budget or hotel level
- Any special requests

If you do not have everything yet, send what you have and we will propose a sample programme.$a$),
  ('quotes-and-booking', 1, 'published', 'Can the itinerary be changed after you send the first proposal?',
   $a$Yes. We revise proposals as often as needed before booking: a different hotel or room category, all-inclusive instead of breakfast only, adding or removing tours, a different split between destinations, or new dates.$a$),
  ('quotes-and-booking', 2, 'published', 'Which months are cheaper, and why is the low-season price sometimes close to the high-season one?',
   $a$May, June, September, October and November are generally the more affordable months. Hotel prices still vary with availability inside the same season, and demand for 2027 is unusually high, so the saving is not always large.

Tell us your clients’ target price and we will look for a hotel combination that gets closer to it.$a$),
  ('quotes-and-booking', 3, 'published', 'How early should my clients book for high season?',
   $a$As early as possible. December to February, and above all the Christmas and New Year week, fill first. Availability and rates are only guaranteed once the deposit has been received.$a$),
  ('quotes-and-booking', 4, 'draft', 'How long is a quoted price valid?',
   $a$DRAFT: A quote reflects hotel availability on the day it is sent and is not held until the deposit is paid. Some proposals carry a specific date by which the price applies, and occasionally a lower price is offered for confirming straight away.$a$),
  ('quotes-and-booking', 5, 'published', 'What is included in the price?',
   $a$- Accommodation with daily breakfast, or all-inclusive where the hotel is all-inclusive
- All ground transfers
- The tours listed in the itinerary, with their entrance fees and guides
- Meals on tour days, where the itinerary says so

Optional extras such as spa treatments are not included, and international flights are not part of the quote.$a$),
  ('quotes-and-booking', 6, 'published', 'Are transfers private or shared?',
   $a$Airport transfers and transfers between hotels are private, in air-conditioned vehicles with bilingual drivers.

Transport to activities depends on the tour: some, such as rafting, zip-lining or catamaran outings, use shared transport with other guests, while others are private. The proposal states which applies.$a$),
  ('quotes-and-booking', 7, 'published', 'Do my clients need a rental car?',
   $a$No. Programmes are built with private transportation so clients do not have to deal with logistics. If they would rather drive, we can quote the itinerary with a rental car, or add a car for just a day or two to explore one area on their own.$a$),
  ('quotes-and-booking', 8, 'published', 'Do groups get a better price?',
   $a$Often, yes. With larger groups we can arrange group rates for tours and transport, so the per-person price drops. We need the total headcount to work out the best price. We can also adjust departure times for a group.$a$),
  ('quotes-and-booking', 9, 'published', 'Are the activities suitable for older travellers or clients who are not very active?',
   $a$Most are.

- Little physical effort: boat tours, coffee and chocolate tours, wildlife walks and hot springs
- Some effort: hanging bridges have slopes and uneven ground, and waterfall visits can mean many stairs
- Demanding: zip-lining and horseback riding

We can remove the demanding activities or replace them with a cultural or wellness option.$a$),
  ('quotes-and-booking', 10, 'published', 'Can you organise a trip for a wheelchair user?',
   $a$Yes, with planning.

- Hotels: we choose hotels with adapted ground-floor rooms and get door widths and bathroom details from the hotel in writing.
- Vehicles: our standard vehicles are spacious but have no lift, so the traveller needs help boarding. A van with an electric lift can be quoted separately at extra cost.
- Tours: we check each tour for access.

Tell us whether the chair is manual or motorised.$a$),
  ('quotes-and-booking', 11, 'published', 'How will a family be accommodated: one room, connecting rooms, bed types?',
   $a$The proposal names the room category at each hotel, and we can give you the exact bed configuration. For families we look for family suites or rooms next to each other, and we can offer alternative room categories at a different price.$a$),
  ('quotes-and-booking', 12, 'draft', 'Can you handle food allergies and vegetarian or other special diets?',
   $a$DRAFT: Tell us about allergies and dietary needs when you request the quote, so we can pass them to hotels, restaurants and tour operators before arrival.$a$),

  -- ------------------------------------------------------------ payments and deposits
  ('payments-and-deposits', 0, 'draft', 'What is the payment schedule?',
   $a$DRAFT: A deposit confirms the booking and the balance is due before arrival. Most staff replies say 50% deposit and the remaining 50% due 45 days before arrival.$a$),
  ('payments-and-deposits', 1, 'published', 'How do my clients pay?',
   $a$By a secure payment link. We can send the link to you to forward or, if you give us your clients’ email address, send it to them directly.$a$),
  ('payments-and-deposits', 2, 'published', 'What confirmation do we get after paying the deposit?',
   $a$Once the first payment is made you receive one TravelXM booking confirmation number and a payment receipt. That number is the only reference your clients need; there are no separate hotel or tour confirmation numbers to keep track of.$a$),
  ('payments-and-deposits', 3, 'published', 'What happens to the price if my clients add an upgrade after paying the deposit?',
   $a$We send an updated programme showing the price difference. The difference is either paid through an additional payment link or added to the remaining balance, and we confirm the new balance and its due date in writing.$a$),
  ('payments-and-deposits', 4, 'published', 'Why did the car rental company hold a deposit on my client’s card, and when is it returned?',
   $a$Car rental agencies in Costa Rica place a security deposit on the driver’s credit card. The agency releases it after the car is returned.

If the money is slow to reappear, the client should follow up with their bank. We can ask the agency for written confirmation that the hold was released.$a$),

  -- ------------------------------------------------------------ cancellations and changes
  ('cancellations-and-changes', 0, 'published', 'What is the cancellation policy?',
   $a$It depends on how many days before departure the cancellation is made.

- 90 days or more: full refund minus a USD 200 per-person administrative fee and any cancellation fees charged by suppliers
- 60 to 89 days: the deposit is non-refundable
- 33 to 59 days: a penalty of 50% of the total programme price
- 32 days or less: 100% penalty, no refund

The full terms and conditions are sent with every proposal.$a$),
  ('cancellations-and-changes', 1, 'published', 'Where can I find the terms and conditions?',
   $a$The terms and conditions PDF, which includes the cancellation policy, is attached to proposals and to the booking-steps email. Ask us and we will send it again at any time.$a$),
  ('cancellations-and-changes', 2, 'draft', 'Can a hotel be changed after the booking is confirmed?',
   $a$DRAFT: Ask as early as possible. A change depends on availability and on the cancellation terms of the hotel already booked, and close to arrival it may no longer be possible.$a$),

  -- ------------------------------------------------------------ on the trip
  ('on-the-trip', 0, 'published', 'When do my clients receive the final itinerary with pick-up times?',
   $a$About two weeks before arrival. Occasionally it is sent one week before, so that schedules can take the weather forecast into account. Until then you have the confirmed itinerary to review for accuracy.$a$),
  ('on-the-trip', 1, 'published', 'How do my clients reach TravelXM while they are in Costa Rica?',
   $a$Before arrival we create a WhatsApp group with the travellers, and with you if you wish. We use it to coordinate pick-ups, share meal and tour instructions and answer questions during the stay.$a$),
  ('on-the-trip', 2, 'published', 'What traveller details do you need before the trip?',
   $a$- Full names as they appear on the passports, for every traveller
- Passport numbers, for every traveller
- Flight details, so that airport pick-ups can be scheduled$a$),
  ('on-the-trip', 3, 'published', 'Are meals and snacks provided on tour days?',
   $a$- Breakfast is included at the hotels.
- Vehicles carry bottled water and fresh fruit or snacks.
- Full-day tours such as rafting and catamaran outings include lunch.
- On free days only breakfast is included, unless the itinerary states otherwise.$a$),
  ('on-the-trip', 4, 'published', 'How long is the drive between Arenal and the Guanacaste beaches?',
   $a$About 3 to 3.5 hours. The route goes around Lake Arenal with volcano views, and the driver stops for photos, food or a break whenever clients want.$a$),
  ('on-the-trip', 5, 'published', 'How does the rainy season affect the daily schedule?',
   $a$In the rainy season we schedule outdoor activities in the morning, when the weather is usually best, and leave afternoons free. Sunset outings are the exception.$a$),

  -- ------------------------------------------------------------ FAM trips
  ('fam-trips', 0, 'published', 'When are the next FAM trips, and can I bring a guest?',
   $a$FAM trips are planned for September and October 2027, and each advisor may bring one additional person. Itineraries include hotel inspections and destination experiences.

Current departures are listed on the FAM Trips page of the Agents Hub.$a$),
  ('fam-trips', 1, 'published', 'How does a FAM trip get confirmed?',
   $a$Some departures are already confirmed. For the others, register your interest in the Agents Hub; a trip goes ahead once about 20 to 25 advisors have confirmed interest in that departure.

A host agency can also ask for a FAM trip exclusively for its own advisors.$a$),
  ('fam-trips', 2, 'draft', 'How much does a FAM trip cost, and can I pay in instalments?',
   $a$DRAFT: Pricing and payment options are sent with the details of each FAM departure. Contact us for the current programme.$a$)
) as f (category_slug, sort_order, status, question, answer)
join public.hub_faq_categories c on c.slug = f.category_slug
on conflict do nothing;
