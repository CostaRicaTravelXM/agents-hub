# Quote requests

An advisor asks for a quote in the Hub, the TravelXM team answers there, and every request is a Booking in Zoho CRM that follows the stage. Built in December 2026.

## What the advisor sees

- **Quotes** in the menu, a "Need a quote for a client?" card on Home, "Quote a trip for a client" at the top of Current Offers and FAM Trips, and "Request a quote for this" on every offer (a link on FAM trip pages too).
- Only an advisor with a completed profile can open Quotes. Anyone else is sent to "Complete your profile" and comes back to the form afterwards.
- The form asks for travelers and, when there are no dates yet, a few words about when. Everything else can be left open.
- The request page reads top to bottom, one card each: five steps (Request sent, Quote ready, You accept, Deposit, Booked), a line that says whose turn it is, the quote the team sent (PDF or link, total, valid until) with the buttons **Accept quote**, **Request changes** and **Cancel request** inside it, the conversation, and the request as sent. Each button shows only when the stage allows it.
- The list has two views, In progress and Finished, 25 requests a page.
- Open requests also show on Home.
- The advisor gets a bell notification and an email each time the team replies, sends or updates the quote, or changes the stage.
- **Dates.** A start date is accepted when it is today or later somewhere on Earth, so an advisor in the United States in the evening can still choose their own today. The rule is "not before the current date in UTC-12" (`lib/hub/quote-dates.ts`, `hub_today_anywhere()` in the database). Times in the conversation are shown in the reader's own time zone.
- **An expired quote.** Once the valid-until date has passed everywhere on Earth (the same UTC-12 rule, so never a day early for anyone), the page says "This quote has expired. Ask us to renew it." Accept quote is not offered; Request changes and Cancel request stay. The database refuses the acceptance too. The quote can be accepted again when the team sets a new valid-until date.
- **Which version was accepted.** The page says "You accepted version 1, $6,400." If the team sends another version afterwards, both pages say that version 2 was sent after the acceptance and has not been accepted.
- **Quote being prepared.** If the Booking is moved to Quoted in Zoho before a quote was sent from the Hub, the advisor sees "Your quote is being prepared" and no Accept button.

## What the team sees

Admin → Sales → **Quotes**. Who can see and answer is decided by the role (module `quotes`: View, Answer). Admins and Content managers can answer by default.

- **Quotes** opens as a board or as a list; each person's choice is remembered (see "The staff workday").
- The list's views include In progress, Waiting for us, Expiring, Payments due, Closed and All. **Waiting for us** means the advisor acted last (a new request, a message, a change request, an acceptance) and nobody on the team has answered. A reply, a quote, a new valid-until date or a stage change answers it; opening the request does not. The view shows since when each one waits, longest first. The search box finds a request by its name, destination, Booking number, or the advisor's name, email or agency; a number alone also finds the request with that number. 25 a page. A click anywhere on a row opens it.
- A request page has one line of stages across the top (Request, Quoting, Quoted, Changes, Accepted, Deposit, Booked, Completed) with their dates, and **one main action** under it ("Send the quote", "Send a new version", "Record the deposit"). Pressing a step moves the request there and asks only what that step needs. The conversation is below. At the side, closed lines open one by one: Owner, Payments, Private notes, People in copy, Trip details, the advisor's email link, Zoho. **More** has the valid-until date, earlier versions and closing. On a phone the main action stays at the bottom of the screen.
- **See it as the advisor** (`/admin/quotes/[id]/as-advisor`) draws the advisor's own page (`AdvisorQuoteView`, the same component), with what has not been sent yet. Nothing can be done from it and nothing is marked as read.
- **Waiting for us** turns amber after 1 day and red after 3; **Waiting for the advisor** after 3 and 7 (`waitingFor()` in `lib/hub/quote-timeline.ts`).
- A half-written reply or quote is kept in the browser (`lib/use-draft.ts`), per person and request, until it is sent.
- What the team does waits a few minutes before it leaves: see "Undo, send later, one email".
- **Send the quote** takes an uploaded PDF (up to 50 MB) or a link (the Travefy proposal, https only), plus the total and a valid-until date. It moves the request to Quote ready. Sending again makes version 2, 3 and so on. A valid-until date in the past is refused.
- **Change the valid-until date** (under the quote that was sent) gives the latest version a new date without sending a new version. The advisor is told: "Your quote is valid again until …" if it had expired.
- The stage **Quote ready** cannot be chosen by hand before a quote was sent ("Send a quote first"). If Zoho says Quoted and no quote was sent from the Hub, the page says so.
- An uploaded PDF goes to the private Cloudflare R2 bucket under `quotes/`. It is opened through `/api/hub/quotes/proposals/{id}/file`, which gives a link that lasts five minutes to the advisor the quote is for and to the team, and to nobody else.
- The Zoho panel says "not connected" when the site has no `ZOHO_*` values. Local test runs switch them off on purpose so tests never write to the real CRM.
- On a new request, an advisor's message, an accept, a change request and a cancel, the team accounts get a bell notification, and the shared mailboxes in `QUOTE_STAFF_EMAILS` get the email. Team accounts are not emailed. An answer that arrives by email gets the bell only: the email itself is already in the reservations inbox.
- In production `QUOTE_STAFF_EMAILS` is `sales@travelxm.com` alone. It is a Zoho group that includes reservations@, so naming both would send reservations everything twice.

## A request the team starts for an advisor (by email)

For an advisor who wrote by email instead of using the Hub. Migration `20261223000001_hub_quote_by_email.sql`.

**The team.** Admin → Quotes → **New request for an advisor** (`/admin/quotes/new`, needs "quotes: update").

1. Type the advisor's email and press Look up. The Hub looks in its own accounts (main address, then second addresses), then in Zoho CRM, and says which case it is: has a Hub account (with any request in progress, to open instead), known to Zoho only (the account is created and linked to that Lead or Contact, no second record), new (first name, last name, agency if known; the account is created without a password and without a welcome email, and goes to Zoho as a Lead through the sign-up queue with the tag "Hub account created by staff"), a team address or a switched-off account (refused). The rules are in `lib/hub/advisor-lookup.ts`.
2. Fill in the trip. These are the same fields and the same checks as the advisor's form (`TripFields`, `requestSchema`).
3. Attach the quote now (PDF or link) or add it later.

One button creates everything and sends the advisor **one** email: "Your quote is ready" or "We are working on your quote". Pressing twice makes one account and one request. If Zoho is off or down the request and the account are still created; the Zoho part waits in the retry queue. From then on the request behaves like any other (conversation, stages, bell, Booking, valid-until, daily summary). The Booking's description and note say it was received by email and who entered it. Created without a quote it waits for us; with a quote it waits for the advisor.

On the request page, the panel **The advisor's email** shows who entered it, whether the email was sent, until when the button works and how often it was opened, with **Send the email again** (the earlier link stops working) and **Switch the link off**.

**The advisor.** The button in the email (`/q/<token>`) works for 5 days and can be opened more than once. It is not a sign-in: it shows that one request to read (quote, PDF or link, conversation) at `/quote-link`. The first time they reply, accept, ask for changes or open the rest of the Hub, the Hub emails a 6-digit code to their own address ("To keep your account safe, we sent a 6-digit code to a•••@agency.com"). With the code they are signed in and the step is done in the same moment, so a typed reply is never lost. After 5 days the page asks for their email and sends a new link; the answer is the same whether or not the address is known. Signed in as the same advisor, the link goes straight to the request; signed in as someone else, nothing is shown until they switch account.

**How the link is kept safe.** The token is 32 random bytes and exists only in the email: the database stores its SHA-256 hash (`hub_quote_access_tokens`), tied to one request and one account. A new email for the request replaces it. The token is taken out of the address bar into an httpOnly cookie on the first load; the pages are no-store, noindex and send no referrer. Openings and code tries are rate limited; a code lasts 10 minutes and locks after 5 wrong tries (`hub_quote_access_codes`). Every later email about a request the team created carries a fresh link, made when the email leaves (`lib/hub/email-outbox.ts`).

**Not verified, but never locked out.** An advisor whose profile is not complete can always read and answer a request the team created for them (`hub_quote_requests.staff_created`), and nothing else: asking for a new quote still needs the profile. The banner asks for the missing details; nothing redirects them. The team can **Verify now** on the new-request screen or on the agent's page (see PROFILE.md).

**Emails to the team's mailbox** about a new request, a message, an accepted quote or requested changes now list the trip details under the message.

## Details that speed up the quote, and people in copy

Migration `20261223000010_hub_quote_details_colleagues.sql`. Tests: `supabase/tests/hub_quote_details_colleagues.test.sql` (99 checks), `tests/unit/quote-details-colleagues.test.ts`, `tests/e2e/hub-quote-details-colleagues.spec.ts`.

**Optional details.** The form (`TripFields`, so the advisor's form and the team's screen alike) also asks what the team used to ask by email afterwards. Nothing new is required, and older requests show as before.

- Next to the question they belong to: **Nights** beside the dates (filled in from the two dates, and it says so; a different number gets a note, never an error), **Age of each child** once there are children (0 to 17, one small box each), **Does this budget include flights?** once a budget is typed (the budget's hint no longer says "Without flights").
- In one section at the end, "A few details that speed up your quote": kind of trip, arrival airport (SJO, LIR, not booked, another), who sleeps where, activity level. It is closed on the advisor's form and open on the team's screen.
- "Children under 14" keeps its meaning: it is the Booking's own field in Zoho (`Number_of_Travelers_under_14`). An age of 14 to 17 is accepted with a note that the traveler pays the adult rate.
- The choices and their words live in `lib/hub/quote-details.ts`. `quoteRequestDetails` (`lib/hub/quote-stages.ts`) is the one list behind the advisor's page, the Admin page, the link page and the email to the team. No new Zoho field: the answers go into the Booking's Description and its first note as lines of text (`quoteExtraDetails`).
- Columns on `hub_quote_requests`: `trip_kind`, `nights`, `arrival_airport`, `arrival_airport_other`, `children_ages`, `rooming`, `activity_level`, `budget_includes_flights`.

**People in copy.** Up to 5 extra addresses on a request, each with an optional name (the agency owner, an assistant, a sales rep).

- Who adds and removes: the team (the new-request screen, and "People in copy" on the request page in Admin) and the advisor the request belongs to ("Keep a colleague in the loop" on their request page). Both pages show who added each person. Refused in plain words: not an address, the advisor's own or second address, a repeat, a sixth, a closed request, and someone who stopped the emails themselves. A TravelXM address is allowed and gets nothing more than anyone else in copy.
- What they get: one first email when they are added (it says who added them), then a copy of every email the advisor gets about that request (a reply, the quote, a stage). The copy is made on the email queue itself (trigger `hub_email_outbox_copy_colleagues`), so new kinds of news are copied without more code. Each copy is its own queue row with a `dedupe_key`, and counts toward the day's total like any other. Not copied: "Send the email again" and a new link for the advisor.
- Their button is a link of their own in `hub_quote_access_tokens` (`colleague_id`), hashed, 5 days, replaced by each new email to that person. It opens `/quote-link` to read: no reply box, no Accept, no way into the account, and the line "Only <first name> can answer this quote". The 6-digit code can never be asked for or checked with such a link (refused in the server action, in the database functions and by a trigger on `hub_quote_access_codes`). It works on any request, also one the advisor sent from the Hub.
- Every email to them ends with "Stop sending me emails about this quote". It opens `/stop-quote-emails`, where a button confirms (opening the link changes nothing, so mail scanners cannot unsubscribe anyone). No sign-in. They are then never added to that request again, also when someone had already taken them out of copy.
- Removing someone switches their link off at once and skips emails still waiting for them. After a cancellation nobody in copy is emailed. Deleting the request removes them and their links.
- The words of their emails are in `lib/hub/quote-colleagues.ts` ("Your quote is ready" becomes "The quote is ready"; what only the advisor can do is left out).

**Budget.** The form asks for the budget per person for the whole trip (all days together, not per day), in US dollars. The answer is stored in the same field as before.

## Quoting: the team is working on it (migration 20261228000050)

A stage between Request and Quoted that only the team sees. The advisor keeps reading "Request received. Our team is preparing your quote", gets no email, and the Booking in Zoho stays in Request. Nothing waits to be sent, so there is no Undo: moving back is one press.

- **Starting it:** "Start quoting" on the request, or moving its card to Quoting on the board. A small window asks "What are you working on or waiting for?" (optional, 300 characters). Whoever starts a request nobody owns becomes its owner.
- **The note** shows on the card, on the request under the stages, and in the list. Pressing it changes it. It says who wrote it and since when.
- **Leaving it:** sending the quote, or any other move, ends it. The note is then kept in Private notes as "While quoting: …". Only a request in the stage Request can be in Quoting; for changes to a quote already sent there is the stage Changes.
- While quoting, a request the team already answered does not say "Waiting for the advisor".
- Kept in `hub_quote_working` (one row per request, team only), written by `hub_quote_set_working`. In code it is `TeamStage` in `lib/hub/quote-stages.ts`: the stage stored on the request does not change.
- Tests: `supabase/tests/hub_quote_quoting.test.sql`, `tests/unit/quote-timeline.test.ts`, `tests/e2e/hub-quote-quoting.spec.ts`.

## The traveler's mobile during the trip (migration 20261228000030)

Once a quote is accepted, the advisor or the team can add the traveler's mobile for the days in Costa Rica ("Traveler's mobile on the trip", optional). It is kept in `trip_mobile` on the request, and can be changed from the request on both sides.

## Options, after acceptance, closing (migration 20261223000020)

**Options.** A quote version has one option (the plain quote, unchanged) or 2 to 4 (`hub_quote_proposal_options`, sent with `hub_quote_send_options()`; in Admin, "Add another itinerary" in the quote form). Each option has a name, an optional total, its own PDF or link, or one document for all, and a one-line note. The valid-until date is the version's and covers every option. The advisor sees the options side by side on a desktop and stacked on a phone, chooses one and confirms it by name and total; "Request changes" stays for the whole quote. `hub_quote_accept(quote, version, option)` is what the pages call: it refuses a version that was replaced meanwhile ("There is a newer quote…") and a quote with options with no valid option; a trigger on the request refuses the same through any other path. The accepted option is `accepted_option_id`, shown on both pages, in the emails, in a Booking note, and its total is the Booking Amount. Options cannot be sent on an accepted request. Behind an email link the choice goes through the 6-digit code.

**A new version after acceptance.** The request stays accepted and the accepted version and option stand; the page says a later version was sent and has not been accepted. To agree new terms, move the stage back to "Quote ready" (this clears the acceptance, as before). Accepting again, also the same version, sends the receipt, the note to people in copy and the mailbox notice again.

**After acceptance.** `hub_quote_after` (one row per request, written by `hub_quote_set_after()`): deposit and balance (amount, due date, received on), booking number, note. All optional, no default amounts. The advisor reads them as "After you accept"; nothing is paid in the Hub. One email and one bell per change, and saves within ten minutes of the last notice send no second one. A deposit date recorded or changed on an "Accepted" request moves it to "Deposit received"; saving anything else does not.

**Closing.** No stage was added. "Not now" (follow-up date) and "Lost" (reason) are the stage Closed (`lost`, Zoho Closed Lost); the advisor's own close and "The booking was cancelled" are Cancelled (Zoho Cancelled). How it was closed is kept on the request (`close_kind`, `closed_from_status`); why, the note and the follow-up date (`close_reason`, fixed keys; `close_note`; `follow_up_on`) are in `hub_quote_closing`, which only the team can read. An accepted request cannot become Closed by hand; cancelled by hand it is recorded as a cancelled booking. `hub_quote_reopen()`: the team puts it back where it was closed from, the advisor ("Ask again for new dates") hands it back as Request received or Changes requested; the conversation keeps "Reopened by … on …". When the advisor reopens, it is a new deal: the row in `hub_quote_after` becomes a private note of the team and is removed. When the team reopens, it stays. Admin > Quotes has "Closed" (with reason) and "Follow up today".

**Zoho.** No new field or stage. The option chosen, payments, the reason for closing, the follow-up date and reopening wait in `hub_quote_crm_notes` and the sync adds each as a note on the Booking.

**Daily summary.** Payments due or overdue, and "Not now" requests whose date has come, are in the daily email described under "The quotes desk" below.

## The quotes desk: owner, private notes, daily email (migration 20261224000001)

Tests: `supabase/tests/hub_quote_desk.test.sql` (83 checks), `tests/unit/quote-desk.test.ts`, `tests/e2e/hub-quote-desk.spec.ts`.

**Owner.** A request can have one team member responsible for it. On the request page in Admin, pressing **Owner** lists "Take it", the team members whose role can answer quotes, and Nobody; choosing one saves it. The first team member who answers a request nobody owns becomes its owner: a reply, a quote, a stage change, or entering the request for an advisor. A stage taken from Zoho names nobody. Admin > Quotes has an Owner column and an Owner filter (Everyone, Mine, Nobody yet, a person) that works together with the views and the search. A colleague who is given a request is told in the bell; no email.

- Kept in `hub_quote_owners` (one row per owned request), not on the request, so the row an advisor reads has no owner in it. Changed only through `hub_quote_set_owner(quote, owner)`; the automatic case is the trigger `hub_quote_messages_first_owner`.
- **The advisor is not shown the owner.** The conversation shows every team message as "TravelXM", never a person's name, so the owner's name stays in Admin too.
- **Hub only, not in Zoho.** The Booking's owner in Zoho is the Contact's owner (a Zoho user). The Hub has no link between a Hub account and a Zoho user, so the request's owner is not written to the Booking.

**Private notes.** The panel **Private notes** on the request page in Admin: a dated list (who, when, text). A team member adds notes and deletes their own; an admin can delete any. The same list records every change of owner ("Ana took this request.", "Ana moved this request from Luis to Marta."); those lines cannot be deleted.

- Their own table, `hub_quote_staff_notes`, readable only with "quotes: View" (row level security), written only by `hub_quote_staff_note_add` and `hub_quote_staff_note_delete`. Never `hub_quote_messages`.
- Nothing is sent when a note is saved: no bell, no email, no Zoho note. The table is not in the live (realtime) publication.
- No page an advisor or a person in copy can open reads the table: the advisor's request page (`getQuoteThread`, `getQuoteExtras`, `listColleagues`), the email-link page and its loader (`lib/hub/quote-link.ts`), and the emails (`lib/hub/email-outbox.ts`). Only `lib/hub/quote-desk-queries.ts` reads it, and only the two Admin quote pages use that file.

**Daily email.** One email each working morning (Monday to Friday, from 8:00 am Costa Rica time) to the mailboxes in `QUOTE_STAFF_EMAILS`, with five lists: waiting for our first answer, the advisor replied or asked for changes, quotes expiring in the next 3 days or expired and not renewed, deposits and balances due in the next 3 days or overdue, and "Not now" requests whose follow-up date has come. Each line links to the request in Admin and gives the advisor, how long it has waited ("3 days, since Friday") and the owner's first name; requests nobody owns come first. A list shows 25 lines, then "and 12 more" linking to the matching view in Admin. The subject carries the counts ("Quotes today: 3 waiting for us, 1 expiring"). Nothing on Saturday or Sunday (Monday's email shows what is open, so it covers the weekend), and no email on a day with nothing to report.

- Admin > Quotes > **Settings** (`/admin/quotes/daily-email`): who receives it, the last email and its counts, the switch and the hour (`hub_quote_desk_settings`, default on and 8), and **Send it now to me**, which emails today's lists to the signed-in person only. For a holiday, switch it off and on again.
- The job is `/api/cron/quote-digest` (every 15 minutes). `digestDue()` in `lib/hub/quote-desk.ts` decides: on, a weekday in Costa Rica, the hour has passed, and today is not recorded yet. `runDailyDigest()` in `lib/hub/quote-desk-run.ts` then records the day in `hub_quote_digest_runs` (the day is the primary key, so two runs cannot both send) and queues one row per mailbox with the key `quote-digest:<day>:<mailbox>`. A late job still sends today's; yesterday's is never sent. The day is decided once, at the first run after the hour.
- The lines come from `hub_quote_desk_lines(days)` (server only).
- Admin > Quotes has two more views for the same lists: **Expiring** and **Payments due** (`hub_quote_list` now also carries `owner_id`, `owner_name`, `quote_valid_until`, `payment_due_on`).

## The staff workday (migration 20261225000030)

Tests: `supabase/tests/hub_staff_workday.test.sql`, `tests/unit/staff-workday.test.ts`, `tests/e2e/hub-staff-workday.spec.ts` and `hub-staff-workday-mobile.spec.ts`.

**My day** (`/admin/my-day`). Where Admin opens for everyone whose role can see quotes; the others still land on the first area they can open, and the learning numbers moved to `/admin/overview`. It is the daily email, live: the same rows (`hub_quote_desk_lines`) and the same rules (`buildDeskDigest()`). Waiting for our first answer, the advisor replied, and expiring or expired always show, each with its count; payments due and follow-ups only when there are some. It refreshes by itself once a minute.

**The board** (`/admin/quotes`). One column per open stage, four and three on a computer (three to a row on a small one) and one at a time on a phone. Closed and completed requests are in the list.

- A card moves by dragging it (with a finger, by its handle) or with its **Move** menu. `stageNeeds()` in `lib/hub/quote-timeline.ts` is the one rule for the board and for the stage line on a request: a stage that needs a quote, a payment, a booking number or a yes opens the request at that step (`/admin/quotes/[id]?step=<stage>`, also `?step=close`); any other move is `setQuoteStatus`.
- A move waits its few minutes like everything else. The card stands in its new column, "Waiting to be sent", with **Undo**. When something else was done after the move, it is undone on the request. One that is being closed or completed stays in its column until that leaves.
- A column shows 20 cards (`BOARD_COLUMN_MAX` in `lib/hub/quote-board.ts`) and links to the rest in the list.

**Mine or Everyone**, on My day and on the board. "Mine" is the person's own requests and then the ones nobody has taken, so a new request is never out of sight. In the list the Owner filter has the same choice ("Mine, and nobody yet"). It is kept with Board or List, and with the Simple or Advanced menu (docs/HUB-ROADMAP.md, "A shorter Admin"), in `hub_staff_prefs`, one row per person that only they can read. Until someone chooses: Board, Mine and Simple.

**Saved replies** (`/admin/quotes/saved-replies`, table `hub_saved_replies`, permission "quotes: update"). Shared by the team, used from **Saved replies** above the reply box. `[Advisor’s first name]` and `[Trip name]` are filled in when the reply is used; without a name it says "there" and "your trip". Any other text in square brackets is refused when saving. The reply is added after what is already typed.

**Search** (top of every admin screen, Ctrl + K or Command + K). People by name, agency or email; requests by the same, the trip, the Booking number or the request number ("#1692" means only that request). `/api/admin/search` reads people only for a role with "agents: read" and requests only with "quotes: read". A role with quotes but no area about people cannot read advisors' names anywhere, by the database's own rule; My day, the board and the list say "The advisor" for it, and "Deleted account" only to a role that can read names.

## Undo, send later, one email (migration 20261225000010)

Tests: `supabase/tests/hub_quote_hold.test.sql`, `tests/unit/quote-timeline.test.ts`, `tests/e2e/hub-quote-hold.spec.ts`.

- Everything the team sends or changes on a request waits 5 minutes (Admin > Quotes > Settings > **Time to undo**, 0 to 15) in `hub_quote_held`. Until then the advisor sees nothing, in the Hub or by email. Each new action restarts the wait, up to 15 minutes in all.
- The dark bar on the request page counts down, with **Undo** (what was typed comes back), **Send now** and **Preview the email**. Several changes leave as one email to the advisor and one to each person in copy, and as one line in the bell ("3 updates").
- **Send later**, next to Send: tomorrow at 8:00 am, or a day and an hour, in Costa Rica time.
- What the advisor does is never held.
- It leaves with the job `/api/cron/quote-hold` (every minute), when the countdown ends on an open page, or when somebody opens the quotes pages in Admin. Something the request no longer allows is not sent: the page says so, and who did it gets a bell line.
- The PDF of a quote not sent yet opens through `/api/admin/quotes/held/{id}/file`, for the team only.

## Email: one thread, and answers that land in the Hub (migrations 20261228000010 and 000020)

Tests: `supabase/tests/hub_quote_emails.test.sql`, `tests/unit/inbound.test.ts`, `tests/unit/email-outbox.test.ts`, `tests/e2e/hub-quote-emails.spec.ts`.

**What the Hub sends**
- Every email to the advisor and to people in copy about one request has the same subject, "Booking-0971 · Johnson family", and a hidden mark, so mail programs keep them in one thread. The subject is set when the first email leaves and never changes: a changed subject splits the thread.
- The first email waits up to 5 minutes for the Booking number from Zoho. After that the thread uses "Request #1692".
- Emails to the team wait the same 5 minutes. Every email, to the team or the advisor, takes the Booking number when it leaves, not when it was written: the Hub's own count ("Request #1007") runs close to Zoho's ("Booking-1006") and was read as a wrong Booking number. If there is still none, the team reads "Hub request #1007, no Booking number yet".
- With `QUOTE_REPLY_TO` set, the advisor can press Reply. Emails to the team are not part of the thread.

**What the Hub reads**
- `/api/cron/mailbox` looks at the Inbox of that mailbox every 2 minutes, from the moment it is switched on. It only reads: it never deletes, moves or marks mail.
- An email goes to its request by itself only when it has the thread mark or the number in the subject, **and** the sender is the advisor, their second address or a person in copy. It shows in the conversation as "sent by email", with only the new text; the team can open the full email. Files are kept on the request.
- The Hub's own emails, automatic answers and newsletters are left out. An advisor the Hub or Zoho knows is never taken for a newsletter, since what is written to sales@ reaches this inbox with the marks of a mailing list. A sender the mail server says is false is never placed by itself.
- Everything else waits in **Admin > Quotes > Emails to assign**: "From advisors" (people the Hub or Zoho knows) and "Everything else". A person chooses: create a request from it, add it to a request, or not about a request (with Undo).
- An email added by hand from someone who is not on the request becomes a private note, so an advisor never reads a supplier's rates.
- Cleaning up: the text of an email marked "not about a request" leaves the Hub after a day, and that of an unknown sender nobody assigned after 30 days. The mailbox keeps them all.

**Limits**
- Answers the team writes in Zoho Mail itself do not show in the Hub. Answer from the request.
- An email a mail rule moves out of the Inbox before the Hub looks is not seen.

**Checking it locally**: no real mailbox is read. Start the Hub with Zoho off as usual, plus `CRON_SECRET=local-cron QUOTE_REPLY_TO=reservations@travelxm.test ZOHO_ACCOUNTS_URL=http://localhost:4599 ZOHO_MAIL_API_URL=http://localhost:4599 ZOHO_MAIL_CLIENT_ID=local ZOHO_MAIL_CLIENT_SECRET=local ZOHO_MAIL_REFRESH_TOKEN=local`, then `E2E_CRON_SECRET=local-cron npx playwright test hub-quote-emails`. The test runs its own stand-in for Zoho Mail.

## Where a request starts: offers and masterclasses (migration 20261224000020)

- **From an offer.** "Request a quote for this" opens the form with the offer's nights and places already filled in (Nights, and "What would they like to do?"), when the team gave the offer those facts. The advisor can change both. The offer is recorded on the request as before; the team reads "Requested from: Offer: …" on the request and in the email. The rule is `offerPrefill` in `lib/hub/selling.ts`.
- **From a masterclass.** A finished course shows "Your next step" (on the course page and under its lessons): "Quote a trip like this" opens `/quotes/new?course=<slug>`. The request then carries `source_kind = 'course'` and `course_id`; the database looks the course up itself (trigger `hub_quote_requests_course`), so the title the team reads is the real one. The team sees "Started from the masterclass: …" on the request, in the email and in the Booking description. If the team linked a current offer to that course (Admin > Current Offers > "Suggest this offer after a masterclass"), the next step is that offer instead.
- **The commission sentence** under the Send button comes from `lib/hub/commission.ts`: it only repeats what the published commission FAQ says, and is not shown when there is no such FAQ. To change it, staff edit that FAQ.
- No new Zoho fields: nights and places travel in the fields and the description the Booking already had.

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
- **One Booking per request.** Before a Booking is created the request is marked (`crm_deal_create_started_at`). If saving the new Booking's id fails (it is tried three times), the next run first asks Zoho for the advisor's Bookings (`GET /Contacts/{id}/Deals`) and takes the one whose Description carries this request's Hub link, instead of creating a second one. If Zoho cannot be asked, nothing is created in that run.
- **A stage Zoho refuses** is tried 30 times, with longer waits from the fifth try on, then left with the reason shown in Admin; "Try again" starts the count again, and so does a new stage.
- **A Booking deleted in Zoho:** after three checks in a row in which Zoho does not return it, the request is marked "This Booking no longer exists in Zoho", the team is told in the bell, and the job stops asking for it. "Try again" starts checking again.
- The job takes the requests tried longest ago first and skips the ones it cannot work on (gave up, team accounts), so a stuck request never holds back newer ones (`hub_quote_sync_queue`).
- **Zoho to Hub:** the job reads the stage of every Booking in progress (and of ones closed in the last 30 days). A different stage in Zoho is taken, written in the conversation ("TravelXM moved this to Booked."), and the advisor is notified and emailed. A stage change still on its way from the Hub goes first. Opening a request checks its Booking too, at most every two minutes.

## Jobs

`vercel.json`, all protected by `CRON_SECRET`:

- `/api/cron/quotes`, every 15 minutes: sends what the Hub owes Zoho, then reads the stages.
- `/api/cron/outbox`, every 10 minutes: see `docs/NOTIFICATIONS.md`.
- `/api/cron/quote-digest`, every 15 minutes: the desk's daily email (above). Almost every call does nothing.
- `/api/cron/quote-hold`, every minute: sends what has waited its few minutes, and what was planned for now (see "Undo, send later, one email").
- `/api/cron/mailbox`, every 2 minutes: reads new emails in the reservations mailbox (see "Email"). Does nothing until the `ZOHO_MAIL_*` values are set.

Jobs more often than once a day need a paid Vercel plan. On a plan without them, stages changed in Zoho still arrive when someone opens the request.

## Database

Migrations `supabase/migrations/20261216000002_hub_quotes.sql` and `20261222000001_hub_quote_rules.sql`. Tests: `supabase/tests/hub_quotes.test.sql`, `hub_quote_rules.test.sql`.

- `hub_quote_requests`, `hub_quote_messages`, `hub_quote_proposals`.
- Nobody writes these tables directly. Everything goes through functions that check who is asking and what the stage allows: `create_hub_quote`, `hub_quote_post_message`, `hub_quote_advisor_action`, `hub_quote_staff_set_status`, `hub_quote_send_proposal`, `hub_quote_mark_read`, `hub_quote_retry_crm`, `hub_quote_set_valid_until`.
- `hub_quote_requests.accepted_proposal_id` is the version the advisor accepted; `waiting_since` is since when the request waits for the team, `first_answered_at` when the team first answered.
- An advisor reads only their own requests, and only with a completed profile. The team reads all of them when their role allows it.
- A double click on "Send request" makes one request (`client_key`).

Requests by email: `supabase/tests/hub_quote_by_email.test.sql` (89 checks), `tests/unit/quote-by-email.test.ts`, `tests/e2e/hub-quote-by-email.spec.ts`. "Found in Zoho only" is tested with a stand-in for Zoho in the unit tests, because the e2e run has Zoho switched off.

## Zoho access the Hub needs

Bookings are read, created and updated; a Lead is converted. The full list is in `scripts/zoho-key.mts` (docs/DEPLOY.md, "Zoho keys"). Never an `.ALL` scope.

While the `ZOHO_*` values are not set, quotes work fully inside the Hub and no Booking is created.

## Travefy

Not connected yet. A quote is a row in `hub_quote_proposals` with `provider = 'link'`; the team pastes the Travefy link. When the Travefy API is connected, it fills the same row with `provider = 'travefy'` and `external_id`. Until then the team uploads a PDF (`provider = 'file'`, `file_path`, `file_name`, `file_size`) or pastes a link.

## Tests

- `tests/unit/quote-sync.test.ts`: every row of the advisor table, the Booking payload, retries, stages both ways, messages as notes.
- `tests/unit/quotes.test.ts`: the stage mapping, the Booking fields, the emails.
- `tests/unit/quote-rules.test.ts`: dates, expiry, what the advisor may do, the details in the team's email, the daily summary lists.
- `tests/e2e/hub-quotes.spec.ts`: the whole flow in the browser, with the emails. Its first test stops the file if the app could reach the real CRM. Start the app with `ZOHO_REFRESH_TOKEN=` (empty) to run it.
- Options, after acceptance, closing: `tests/unit/quote-life.test.ts`, `supabase/tests/hub_quote_options_closing.test.sql`, `tests/e2e/hub-quote-options-closing.spec.ts`.
