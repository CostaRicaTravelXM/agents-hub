# Notifications

One notification system for the whole Hub: a bell, emails, and a way for the team to write to every advisor. Quote requests are its first user.

## The bell

Top right on every page, for advisors and for the team in Admin. It shows how many notifications are unread and the latest fifteen; `/notifications` has the full list. Opening one marks it read. New ones appear without a reload, and the count is checked again every minute in case the live connection is down.

Code: `components/shell/notification-bell.tsx`, `components/shell/bell-slot.tsx`, `lib/supabase/live.ts`.

## Send to everyone

Admin → Sales → **Notifications** (module `notifications`: View, Send. Admins only by default; give a role "Send" in Admin → Roles to open it to others).

1. Write a title and a message. "Where it opens" is optional: pick a section of the Hub by its name (Home, Learning, FAM Trips, Current Offers, Quotes and so on; the list is the Hub's own menu), or "Another link…" for an https link.
2. Choose who: all advisors, or the advisors of one or more groups.
3. Choose how: **in the Hub only**, or **in the Hub and by email**.
4. Review: the page shows how many advisors it reaches and asks to confirm. It cannot be taken back.

"Sent" lists past notifications, 10 a page, with how many advisors got each and how many have read it. The search box looks in the title and the message. **Send again** loads one back into the form with its text, destination, audience and channel; it still goes through review and confirm, and is saved as a new send.

## Emails

- Every email goes to one person. Nobody sees another advisor's address.
- An email carries the message itself and a button to the right page, so the advisor knows what happened without opening the Hub.
- Emails are written to a queue (`hub_email_outbox`) and sent from it. Emails about a quote leave within seconds. Announcements leave in batches: the first batch at once, the rest by the job `/api/cron/outbox` every 10 minutes, `HUB_ANNOUNCEMENT_BATCH` per run (40 unless set). Keep runs times batch under the mailbox's daily limit: 40 every 10 minutes is up to 5,760 a day.
- A failed email is tried five times, then marked failed with the reason.

### Opting out

Announcement emails have an unsubscribe link (it asks for one click to confirm, and works without signing in) and a switch on the Profile page, "Email me Hub announcements". An advisor who opted out still gets announcements in the bell.

Emails about the advisor's own quote requests ignore the switch: they are answers to something the advisor asked for.

## For developers

To notify someone from a database function:

```sql
perform public.hub_notify(
  p_user, 'quote',            -- or 'announcement', 'system'
  'Title', 'One or two lines', '/quotes/1001',
  true,                       -- also email
  'Email subject',
  jsonb_build_object('cta', 'Open your quote'));
```

Only the server may call it. Then send what was queued: `flushOutbox({ kind: "quote" })` from `lib/hub/email-outbox.ts`, inside `after()`.

Tables (migration `supabase/migrations/20261216000001_hub_notifications.sql`, tests `supabase/tests/hub_notifications.test.sql`): `hub_notifications`, `hub_broadcasts`, `hub_email_outbox`, `hub_notification_prefs`. A person reads and marks only their own notifications.

Values: `QUOTE_STAFF_EMAILS`, `HUB_ANNOUNCEMENT_BATCH`, and the existing `SMTP_*` and `CRON_SECRET` (`.env.example`).

The Portal's older `notifications` table in the same database is separate and untouched.
