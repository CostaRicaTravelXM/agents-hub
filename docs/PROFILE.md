# Complete your profile

The advisor profile lives in the Hub at `/profile/complete`. It replaces the Zoho form "TravelXM Agent Profile", which lost 112 submissions between January 2024 and October 2026 because Zoho CRM rejected them after the form had accepted them (a name typed in the LinkedIn box, CRM fields made mandatory that the form did not ask).

## What the advisor sees

- A card on Home and a section on Profile, until the profile is done. Nothing in the Hub is blocked by it.
- The form asks the old form's questions. A follow-up (host agency, consortium, licence number) appears only when its question is answered yes.
- An advisor who chooses "Host Agency" as what describes them is a host agency registering as itself: the host agency questions disappear and are not required. Zoho gets Partner Entity Type "Host Agency".
- An advisor who signed up with the agency left blank is asked for the company here. Until then their Lead in Zoho has the Company "Not provided yet" (Zoho refuses a Lead without one); the real name replaces it when the form is sent. "Independent" is written only for advisors who ticked "I am a solo or independent agent", which since 24 Dec 2026 is on the Profile page only (sign-up asks about a host agency instead, see below).
- If Zoho does not answer within about 2.5 seconds the page does not wait: it asks every question and suggests no agencies. If Zoho cannot be read when the form is sent, the profile is still completed with what the form asked, and the send to Zoho stays owed.
- An advisor Zoho already knows is asked only what Zoho is missing. When Zoho has every answer, the profile is completed with no form at all.
- The host agency box suggests the Accounts in Zoho whose Partner Entity Type is Host Agency, except those still "Pending Verification" (names other advisors typed that nobody has checked). They show as a list under the box while typing, 30 at most. A name that is not there can be added ("Add … as a new host agency") and becomes a new Account.
- The profile is completed when the form is sent. Nobody at TravelXM approves it.

## Sign-up: the host agency question and the two questions after it

Added 24 Dec 2026. Stored in `hub_advisor_intake` (one row per advisor); the rules are in `lib/hub/intake.ts`.

**On Register** (password and email link) the "solo or independent" tick is gone. In its place: "Do you book through a host agency?" Yes / No / Not sure, each with one line that says what it means. It is required; "Not sure" is always a valid answer. "Agency or company" is now "Your business name", still optional, and means the advisor's own business: a blank one still becomes "Not provided yet" in Zoho, never the host agency's name.

- **Yes** shows one more box, the host agency's name, with the same suggestions as the profile form. It may be left empty. No Account is created in Zoho at sign-up: the name waits in the Hub and the profile form sends it, as before.
- **No** covers advisors with their own credentials and people who own or work for an agency that has them. A host agency registering as itself answers No here and chooses "Host Agency" in the profile form, as before.
- **Not sure** is stored as such. The profile form then asks its own host agency question with a short explanation under it.
- The answer starts the profile form (Yes with the name, or No), where it can be changed.
- Google skips the form, so the question is asked on `/welcome`, the first screen after sign-in.

**Did you mean.** When the name typed is close to a verified host agency (other capitals, spacing or punctuation, "&" for "and", a short form like "Bros", a missing "Inc", one typing slip in a name of 5 to 9 letters or two in a longer one), the box asks "Did you mean …?" after the advisor leaves it. One tap accepts; nothing is replaced for them. Names under 5 letters match only when they are the same name. The rule is `closeHostMatch()` in `lib/hub/host-match.ts`, used by Register, `/welcome` and the profile form (`components/host-agency-input.tsx`).

**Where the suggestions come from.** Still Zoho (verified host agencies). The Hub now keeps the last list it read in `hub_host_agencies`, and uses it when Zoho is slow, down or not connected. Register asks `/api/host-agencies?q=` for at most 8 names at a time; the full list is not sent to a visitor's browser.

**Two questions after the first sign-in**, both required: "Have you sold Costa Rica before?" (Never / A few trips / Regularly) and "Do you have a client interested in Costa Rica right now?" (Yes / Not yet).

- Asked once, on `/welcome`, of accounts created through the Hub's own sign-up after this change (the database marks them `first_run` when the account is created: Register, email link, Google). Asked again on the next visit until answered. After answering, the advisor goes on to the page they wanted.
- Never asked of: accounts that existed before (they have no row), accounts the team created or invited, TravelXM staff. Those advisors get the same two questions as an optional card on their Profile page, which they can close.
- "Yes, I have a client": the next screen offers "Request a quote" and "Later", and one email per mailbox in `QUOTE_STAFF_EMAILS` is queued ("A new advisor has a client now: name, business, email"), once per advisor, whether or not a request follows. Without `QUOTE_STAFF_EMAILS` nothing is sent; it is sent on a later visit once the value is set.
- The team sees the answers on the advisor's page in Admin, under "Everything we know", as two filters in Admin → Agents ("Has a client now", and in "More filters" "Sold Costa Rica before": a few trips or regularly), and in the agents CSV export.

**Zoho.** No new Zoho field is written. The two answers are added as plain lines to the "Agents Hub profile" note when the profile is completed. `ZOHO_INTAKE_FIELDS` in `lib/zoho/fields.ts` is the one place to put the field names once they exist.

## What "complete" means

One definition, in `lib/hub/profile-requirements.ts`: partner type, company, phone, homebased or storefront, the three yes/no questions, and the follow-up of each one answered yes. Zoho has no field for homebased or storefront, so a Zoho record is not asked for it. A host agency (the partner type) is not asked the host agency question.

The answers kept always match the final yes/no answers: a host agency, consortium or licence number left over from an earlier try is dropped when its question ends on "no", and the Zoho id of an agency picked earlier is dropped when another name is typed. `complete_agent_profile()` does this in the database and `tidyAnswers()` in the app.

Phones follow one rule on the profile page and on this form (`phoneError()`): digits, spaces, `+ ( ) . -`, and 7 to 15 digits.

### Verified by the team

The team can verify an advisor it knows without waiting for the form: **Verify now** on the agent's page in Admin, or when creating a request for them (QUOTES.md). The advisor then has the whole Hub. It is stored as `completed_via = 'staff'` with who did it. The profile questions are still open: the banner keeps asking, the form can still be sent (it then counts as the advisor's own and goes to Zoho as usual), and Zoho is not told "profile completed" before that. Only an account with a confirmed email can be verified this way.

An account the team created for an advisor who wrote by email has no password. Profile → "Set or change your password" sends the link to choose one.

### Second email addresses

Some advisors write from more than one address. On the agent's page in Admin, **Other email addresses** lets the team add up to five (table `hub_profile_emails`). An address can belong to one account only, as a main or as a second address, whatever the capitals. "New request for an advisor" finds the account by any of them. Hub emails always go to the main address, and signing in still uses the main address.

## Where it is stored

| What | Where |
|---|---|
| Completed or not | `agent_verifications.status = 'approved'`; `completed_via` says `form` or `crm` |
| The answers typed | `agent_verifications.answers` |
| The logo | Supabase Storage, bucket `agent-logos`, `logo_path` on the row. It is not copied to Zoho |
| Sent to Zoho | `crm_synced_at`; a problem is in `crm_sync_error`. Admin → Agents → the advisor → "More details" shows both |

Advisors cannot write `agent_verifications`: completion goes through `complete_agent_profile()`, which only the server may call.

In code: `viewer.profileCompleted` from `getViewer()`. To make a page require it, call `requireCompletedProfile()` from `lib/auth.ts` at the top of the page. In SQL: `is_verified_agent()`.

## What Zoho CRM gets

After the form is sent, `lib/hub/profile-sync.ts`:

1. Finds the advisor's Contact or Lead by email, or creates the Lead.
2. Finds the host agency Account by name among host agencies only, or creates it on the Travel Agents layout with Partner Entity Type "Host Agency" and Account Status "Pending Verification", and links it to the advisor. If Zoho has an Account with that name that is not a host agency (the advisor's own agency, for example), it is not linked: the name stays on the record and in the note, and Admin says so.
3. Writes each answer into its field **only when that field is empty**. A Lead on the "Direct" layout is moved to "Travel Agents", because the profile fields exist only there.
4. Adds the tag **Hub profile completed**. A Lead whose status is empty, New, Not Contacted or Verification Pending becomes **Verified**; any other status is left alone. Contacts get the tag only.
5. Adds one note, "Agents Hub profile", with every answer, including the two Zoho has no field for (homebased or storefront, Costa Rica sales).

A phone another Zoho record already uses is left out and reported, instead of failing the update.

## When a send to Zoho fails

Two things are sent to Zoho per advisor: the sign-up (a Lead, or a tag on the record Zoho already has) and the completed profile. Each is tried on the advisor's visits, five times. After that, and for advisors who do not come back:

- **Every hour** `/api/cron/crm` retries up to 10 of each. A send waits one hour after its last try, then 2, 4 and 8 hours, so one that keeps failing is tried about three times a day and never holds up the others. After 30 tries it waits for a person.
- **Admin → Agents → the advisor** shows each send that has not arrived, the reason in plain words (the technical message is under "Details for support") and a **Try again** button, for roles that may invite agents.
- **Admin → Agents → More filters → "Not in Zoho"** lists the advisors with a send that has not arrived.

## Changes on the profile page

When an advisor saves their profile page (`/profile`), Zoho is told afterwards (`pushProfileEdit` in `lib/hub/profile-sync.ts`), without holding up the save:

- First name, company (Leads), job title and phone go into the Zoho field **only when it is empty**. "Not provided yet" counts as empty.
- When Zoho already has a different value for something changed in that save, Zoho is not changed. One note, **Profile changed in the Agents Hub**, lists each one as "Phone: old → new" so the team can decide.
- **Host agency** is on the profile page too, with the same list. One Zoho does not have is created there as "Pending Verification" and linked when the record has none; when the record already names another, the note says "Host agency: old → new". If Zoho fails, the hourly retry sends it for a completed profile. The answer is kept in `hub_advisor_intake` and in `agent_verifications.answers`.
- Country is not sent: no Zoho field is confirmed for it in `lib/zoho/fields.ts`.
- Staff accounts and unconfirmed emails are skipped. If Zoho fails, nothing is retried: the next save tries again.

The profile page asks first name and last name apart, both required, like sign-up.

Field names and layout ids are in `lib/zoho/fields.ts` and `lib/hub/profile-requirements.ts`. Licence number goes to `License_number`, which exists only on the Leads "Host Agencies" layout; on other layouts it is in the note.

## What the team sees about an advisor

Admin → Agents → the advisor → **Everything we know** puts the Hub and Zoho together (`lib/hub/agent-facts.ts`, read by `lib/hub/agent-info.ts`). What the advisor told the Hub comes first, Zoho fills the gaps, and "Zoho has: …" shows where they differ. "Every field in Zoho" lists every filled field of the Contact or Lead. It is read from Zoho each time and never stored. The Excel of the reports uses the same facts.

## Zoho permissions

The permissions are listed once, in `scripts/zoho-key.mts`; the steps are in docs/DEPLOY.md, "Zoho keys". Until the key has all of them, the answers and the status still reach the advisor's record, but the agency list is empty, a new agency is not created, and tags and notes on a Contact may be refused. The reason shows in Admin → Agents → the advisor.

Put the new refresh token in `ZOHO_REFRESH_TOKEN` (Vercel, **Production only**) and redeploy. A local or preview copy does not write to the real Zoho even with the key in it, unless `ZOHO_ALLOW_WRITES=1`.

## Tests

- `tests/unit/profile.test.ts`: the rules, the dynamic form, reading and writing Zoho records.
- `tests/unit/agent-facts.test.ts`: what the team sees about an advisor, new host agencies, reading many Zoho records at once.
- `tests/unit/profile-sync.test.ts`: the Zoho sync against a stand-in for Zoho.
- `supabase/tests/profile_completion.test.sql`: who may complete a profile, and the leases.
- `tests/e2e/profile-complete.spec.ts`: the form in a browser. Run it with Zoho off (`ZOHO_REFRESH_TOKEN=`). A local copy does not reach the real CRM unless `ZOHO_ALLOW_WRITES=1`.
- `tests/unit/signup-profile.test.ts`: the blank-agency placeholder, profile page edits, the retry, host agency rules, Zoho being down.
- `supabase/tests/profile_crm_fixes.test.sql`: answers that match the final yes/no, the retry batch and its waits, who may press Try again.
- `tests/e2e/signup-profile.spec.ts`: sign-up paths, the profile page, the host agency path, Admin's Try again, 320px width. Also with Zoho off.
- `tests/unit/signup-intake.test.ts`: "Did you mean", who is asked the two questions, the alert to the quotes desk and its once-only rule.
- `supabase/tests/hub_advisor_intake.test.sql`: which sign-ups are marked, what an advisor may write, what the team may read.
- `tests/e2e/hub-signup-questions.spec.ts`: Register with each answer, the profile form prefilled, the two questions, the quote path, existing and team-created accounts, Admin, 320px and 375px.
