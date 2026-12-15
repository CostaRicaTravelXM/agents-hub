# Complete your profile

The advisor profile lives in the Hub at `/profile/complete`. It replaces the Zoho form "TravelXM Agent Profile", which lost 112 submissions between January 2024 and October 2026 because Zoho CRM rejected them after the form had accepted them (a name typed in the LinkedIn box, CRM fields made mandatory that the form did not ask).

## What the advisor sees

- A card on Home and a section on Profile, until the profile is done. Nothing in the Hub is blocked by it.
- The form asks the old form's questions. A follow-up (host agency, consortium, licence number) appears only when its question is answered yes.
- An advisor Zoho already knows is asked only what Zoho is missing. When Zoho has every answer, the profile is completed with no form at all.
- The host agency box suggests the Accounts in Zoho whose Partner Entity Type is Host Agency. A name that is not in the list is accepted and becomes a new Account.
- The profile is completed when the form is sent. Nobody at TravelXM approves it.

## What "complete" means

One definition, in `lib/hub/profile-requirements.ts`: partner type, company, phone, homebased or storefront, the three yes/no questions, and the follow-up of each one answered yes. Zoho has no field for homebased or storefront, so a Zoho record is not asked for it.

## Where it is stored

| What | Where |
|---|---|
| Completed or not | `agent_verifications.status = 'approved'`; `completed_via` says `form` or `crm` |
| The answers typed | `agent_verifications.answers` |
| The logo | Supabase Storage, bucket `agent-logos`, `logo_path` on the row. It is not copied to Zoho |
| Sent to Zoho | `crm_synced_at`; a problem is in `crm_sync_error`. Admin → Agents → the advisor shows both |

Advisors cannot write `agent_verifications`: completion goes through `complete_agent_profile()`, which only the server may call.

In code: `viewer.profileCompleted` from `getViewer()`. To make a page require it, call `requireCompletedProfile()` from `lib/auth.ts` at the top of the page. In SQL: `is_verified_agent()`.

## What Zoho CRM gets

After the form is sent, `lib/hub/profile-sync.ts`:

1. Finds the advisor's Contact or Lead by email, or creates the Lead.
2. Finds the host agency Account by name, or creates it on the Travel Agents layout with Partner Entity Type "Host Agency" and Account Status "Pending Verification", and links it to the advisor.
3. Writes each answer into its field **only when that field is empty**. A Lead on the "Direct" layout is moved to "Travel Agents", because the profile fields exist only there.
4. Adds the tag **Hub profile completed**. A Lead whose status is empty, New, Not Contacted or Verification Pending becomes **Verified**; any other status is left alone. Contacts get the tag only.
5. Adds one note, "Agents Hub profile", with every answer, including the two Zoho has no field for (homebased or storefront, Costa Rica sales).

A phone another Zoho record already uses is left out and reported, instead of failing the update. A failure is retried on the advisor's next visits, five times in all.

Field names and layout ids are in `lib/zoho/fields.ts` and `lib/hub/profile-requirements.ts`. Licence number goes to `License_number`, which exists only on the Leads "Host Agencies" layout; on other layouts it is in the note.

## Zoho permissions

The Hub's Self Client needs the scopes below. The first line is what the token already has (docs/THANKSGIVING.md); the second line is new with this feature. Until the refresh token is regenerated with all of them, the answers, the tag and the status still reach the advisor's record, but the agency list is empty, a new agency is not created and the note is not added. The reason shows in Admin → Agents → the advisor.

```
ZohoCRM.modules.leads.READ,ZohoCRM.modules.leads.CREATE,ZohoCRM.modules.leads.UPDATE,ZohoCRM.modules.contacts.READ,ZohoCRM.modules.contacts.UPDATE,ZohoSearch.securesearch.READ,
ZohoCRM.modules.accounts.READ,ZohoCRM.modules.accounts.CREATE,ZohoCRM.modules.notes.CREATE
```

Paste them as one line. Then put the new refresh token in `ZOHO_REFRESH_TOKEN` (Vercel, Production and Preview) and redeploy.

## Tests

- `tests/unit/profile.test.ts`: the rules, the dynamic form, reading and writing Zoho records.
- `tests/unit/profile-sync.test.ts`: the Zoho sync against a stand-in for Zoho.
- `supabase/tests/profile_completion.test.sql`: who may complete a profile, and the leases.
- `tests/e2e/profile-complete.spec.ts`: the form in a browser. Run it with Zoho off (`ZOHO_REFRESH_TOKEN=`), or it writes to the real CRM.
