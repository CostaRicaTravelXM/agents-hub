# Quote requests

An advisor asks for a quote in the Hub, the TravelXM team answers there, and every request is a Booking in Zoho CRM that follows the stage. Built in December 2026.

## What the advisor sees

- **Quotes** in the menu, a "Need a quote for a client?" card on Home, "Quote your own trip" at the top of Current Offers and FAM Trips, and "Request a quote for this" on every offer (a link on FAM trip pages too).
- Only an advisor with a completed profile can open Quotes. Anyone else is sent to "Complete your profile" and comes back to the form afterwards.
- The form asks for travelers and, when there are no dates yet, a few words about when. Everything else can be left open.
- The request page reads top to bottom, one card each: five steps (Request sent, Quote ready, You accept, Deposit, Booked), a line that says whose turn it is, the quote the team sent (PDF or link, total, valid until) with the buttons **Accept quote**, **Request changes** and **Cancel request** inside it, the conversation, and the request as sent. Each button shows only when the stage allows it.
- The list has two views, In progress and Finished, 25 requests a page.
- Open requests also show on Home.
- The advisor gets a bell notification and an email each time the team replies, sends or updates the quote, or changes the stage.

## What the team sees

Admin → Sales → **Quotes**. Who can see and answer is decided by the role (module `quotes`: View, Answer). Admins and Content managers can answer by default.

- The list has five views: In progress, Waiting for us, Not in Zoho, Finished, All. The search box finds a request by its name, destination, Booking number, or the advisor's name, email or agency; a number alone also finds the request with that number. 25 a page. A click anywhere on a row opens it.
- A request page has the conversation with a reply box, the request as sent, the stage, "Send the quote" and the Zoho panel.
- **Send the quote** takes an uploaded PDF (up to 50 MB) or a link (the Travefy proposal, https only), plus the total and a valid-until date. It moves the request to Quote ready. Sending again makes version 2, 3 and so on.
- An uploaded PDF goes to the private Cloudflare R2 bucket under `quotes/`. It is opened through `/api/hub/quotes/proposals/{id}/file`, which gives a link that lasts five minutes to the advisor the quote is for and to the team, and to nobody else.
- The Zoho panel says "not connected" when the site has no `ZOHO_*` values. Local test runs switch them off on purpose so tests never write to the real CRM.
- On a new request, an advisor's message, an accept, a change request and a cancel, the team accounts get a bell notification, and the shared mailboxes in `QUOTE_STAFF_EMAILS` get the email. Team accounts are not emailed.

## Stages

One Hub stage per stage of the Bookings pipeline in Zoho. The mapping lives in `lib/hub/quote-stages.ts`.

| Hub | Zoho | Advisor sees | Who moves it |
|---|---|---|---|
| `request` | Request | Request received | the advisor, by sending it |
| `quoted` | Quoted | Quote ready | the team, by sending the quote |
| `renegotiating` | Renegotiating | Changes requested | the advisor's button, or the team |
| `accepted` | Accepted | Accepted | the advisor's button, or the team |
| `deposit_paid` | Deposit Paid | Deposit received | the team |
| `booked` | Booked | Booked | the team |
| `completed` | Completed | Completed | the team |
| `lost` | Closed Lost | Closed | the team |
| `cancelled` | Cancelled | Cancelled | the advisor's button, or the team |

Older Zoho stages are read but never written: Closed Won and "Booked." count as Booked, Negotiation/Review as Changes requested, Closed-Lost to Competition as Closed. A stage name the Hub does not know is ignored.

## Zoho CRM

Code: `lib/hub/quote-sync.ts`, `lib/zoho/client.ts`, `lib/zoho/fields.ts`.

The request is always stored in the Hub first. Zoho is told after the page has answered, so nobody waits for it, and a failure is kept on the request with its reason and retried (by the job below, and by "Try again" in Admin).

### The advisor

Before the first Booking, the Hub makes sure the advisor is a Contact under an Account. It looks the advisor up by email, Contacts first.

| The advisor in Zoho | What the Hub does |
|---|---|
| A Contact with an Account | Uses both. Nothing is converted or changed. |
| A Contact without an Account | Finds the Account and fills the Contact's empty Account. Nothing else changes. |
| A Lead | Converts it once, into the Account with the agency's name. No Booking is made by the conversion itself. |
| A Lead the team converted in the meantime | Uses the Contact and the Account the team chose. |
| Not in Zoho yet | Creates the Lead the way sign-up does, then converts it. |
| The same email on a Contact and a Lead | Uses the Contact, leaves the Lead alone and says so in Admin. |

**Which Account:** the one whose name is exactly the advisor's agency (the Lead's Company, else the agency on the Hub profile). An advisor with no agency goes under "Independent Travel Consultant". When no Account has that name, the Hub creates one on the Travel Agents layout and says so in Admin, so the team can check for a duplicate. A name that only looks similar is never matched. The host agency is not used as the advisor's Account.

**Partner Entity Type of a new Account:** the field (`Partner_Type`) is mandatory on that layout ("B2B Partners" in Zoho), and Zoho refuses the Account without it. The Hub sends "Travel Agent under host agency" when the advisor has a host agency and "Independent Travel Agent" when not. It goes by the advisor's answer in the Hub profile, and by the Lead or Contact in Zoho only when the Hub never asked. An Account that already exists is never changed.

**When Zoho refuses a step,** the reason in Admin names the step and the field, for example "Account not created: … MANDATORY_NOT_FOUND required field not found (field Partner_Type)".

The Contact, Account and owner are saved on `agent_verifications` (`zoho_contact_id`, `zoho_account_id`, `zoho_owner_id`). The advisor's next quotes ask Zoho nothing about them.

### The Booking

- Created in stage Request with the Contact, the Account, the Contact's owner, `Origin` "From Form", the trip in the CRM's own fields, and the full request in the Description and in one note. Tagged **Agents Hub**.
- The name is sent without a number; Zoho's own rule puts "Booking-0000" in front. The Hub never sends the name again, because that rule adds the number a second time on an update.
- The Booking id is saved the moment Zoho answers. A retry can never create a second Booking or convert twice.
- Zoho's Booking number is shown to the advisor as the reference.

### Keeping in step

- **Hub to Zoho:** a stage changed in the Hub is sent to the Booking; sending a quote also writes the total into Amount. Each message becomes a note on the Booking.
- **Zoho to Hub:** the job reads the stage of every Booking in progress (and of ones closed in the last 30 days). A different stage in Zoho is taken, written in the conversation ("TravelXM moved this to Booked."), and the advisor is notified and emailed. A stage change still on its way from the Hub goes first. Opening a request checks its Booking too, at most every two minutes.

## Jobs

`vercel.json`, both protected by `CRON_SECRET`:

- `/api/cron/quotes`, every 15 minutes: sends what the Hub owes Zoho, then reads the stages.
- `/api/cron/outbox`, every 10 minutes: see `docs/NOTIFICATIONS.md`.

Jobs more often than once a day need a paid Vercel plan. On a plan without them, stages changed in Zoho still arrive when someone opens the request.

## Database

Migration `supabase/migrations/20261216000002_hub_quotes.sql`. Tests: `supabase/tests/hub_quotes.test.sql`.

- `hub_quote_requests`, `hub_quote_messages`, `hub_quote_proposals`.
- Nobody writes these tables directly. Everything goes through functions that check who is asking and what the stage allows: `create_hub_quote`, `hub_quote_post_message`, `hub_quote_advisor_action`, `hub_quote_staff_set_status`, `hub_quote_send_proposal`, `hub_quote_mark_read`, `hub_quote_retry_crm`.
- An advisor reads only their own requests, and only with a completed profile. The team reads all of them when their role allows it.
- A double click on "Send request" makes one request (`client_key`).

## Zoho access the Hub needs

On top of what it already has: `ZohoCRM.modules.deals.CREATE`, `ZohoCRM.modules.deals.READ`, `ZohoCRM.modules.deals.UPDATE`. Lead conversion uses `ZohoCRM.modules.leads.CREATE`, which it already has. Never an `.ALL` scope.

While the `ZOHO_*` values are not set, quotes work fully inside the Hub and no Booking is created.

## Travefy

Not connected yet. A quote is a row in `hub_quote_proposals` with `provider = 'link'`; the team pastes the Travefy link. When the Travefy API is connected, it fills the same row with `provider = 'travefy'` and `external_id`. Until then the team uploads a PDF (`provider = 'file'`, `file_path`, `file_name`, `file_size`) or pastes a link.

## Tests

- `tests/unit/quote-sync.test.ts`: every row of the advisor table, the Booking payload, retries, stages both ways, messages as notes.
- `tests/unit/quotes.test.ts`: the stage mapping, the Booking fields, the emails.
- `tests/e2e/hub-quotes.spec.ts`: the whole flow in the browser, with the emails. Its first test stops the file if the app could reach the real CRM. Start the app with `ZOHO_REFRESH_TOKEN=` (empty) to run it.
