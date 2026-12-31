# Putting the Agents Hub live

The steps in order, from this laptop to `hub.travelxm.com`. The Hub stands on its own: its own Supabase project, its own accounts, nothing shared with the Agents Portal. Each step says what to check before moving on. Steps marked **Stop** are where you send the output to Claude before going further.

| Piece | Where | Status |
|---|---|---|
| Code | GitHub, `CostaRicaTravelXM/agents-hub` (private), branches `main` and `backend` | Done |
| DNS | Cloudflare (moved from DigitalOcean) | Done |
| Photos | R2 bucket `academy-public`, served by the Cloudflare CDN at `media.travelxm.com` | Done: access key, CORS for `hub.travelxm.com`, the 13 FAM trip photos |
| Videos and PDFs | R2 bucket `academy-private`, opened with short-lived signed links | Done: access key, CORS, the nine masterclass videos |
| Database and sign-in | New Supabase project `agents-hub` (TravelXM organization, East US) | Done: database, sign-in settings, templates, Zoho SMTP (support@travelxm.com), nine masterclass courses as drafts |
| App | Vercel, building from `main`, at `hub.travelxm.com` | Done: team travel-xm (Pro), Node 24.x, `hub.travelxm.com` live. n8n webhook to add |
| Marketing Assets | Stays in Google Drive | Nothing to move |

---

## 1. GitHub (done)

`https://github.com/CostaRicaTravelXM/agents-hub`, pushed as the CostaRicaTravelXM account. `main` is what goes live. Work continues on `backend`, and goes live when it is merged into `main`.

## 2. Cloudflare DNS (done on 2026-11-09)

GoDaddy points at `santino` and `zara.ns.cloudflare.com`. Every DigitalOcean record was copied and is **DNS only** (grey cloud), and every mail record (MX, SPF, DKIM, DMARC, Zoho verification) answers the same from Cloudflare as it did from DigitalOcean.

- **Never proxy the mail records.** Proxy and DNS changes are for websites only.
- The Vercel sites stay DNS only as well; Vercel asks for that.
- `hub` is a CNAME to `cname.vercel-dns.com` (DNS only), ready for step 6.
- **To undo the move:** set the nameservers back to `ns1`, `ns2` and `ns3.digitalocean.com` at GoDaddy. The old records are still in DigitalOcean.

## 3. Cloudflare R2

> **Done on 2026-11-09:** steps 1 to 4. The R2 token is Object Read & Write on the two buckets only, so it cannot change bucket settings: CORS (only `https://hub.travelxm.com`, methods GET, PUT, HEAD) was set in each bucket's Settings → CORS Policy instead of with step 4. To allow another address later, edit that policy on both buckets.

Done: buckets `academy-public` and `academy-private`, and `media.travelxm.com` serving `academy-public` over HTTPS. `academy-private` has no public access and must keep it that way.

1. On **both** buckets → Settings → Object lifecycle rules: check there is a rule that **aborts incomplete multipart uploads after 7 days**. Add it if missing. Big videos go up in parts, and a cancelled upload would otherwise leave its parts behind.
2. R2 → **Manage API tokens** → create a token with **Object Read & Write**, limited to those two buckets. The secret is shown only once.
3. Create `C:\Users\Keiron\Desktop\hub-production.env`, **outside this folder** so it can never be committed:

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<step 4.6>
   R2_ENDPOINT=https://2c23fa1b32d3467b7c95b6855bbbf3d0.r2.cloudflarestorage.com
   R2_REGION=auto
   R2_ACCESS_KEY_ID=<token key id>
   R2_SECRET_ACCESS_KEY=<token secret>
   R2_FORCE_PATH_STYLE=false
   R2_PRIVATE_BUCKET=academy-private
   R2_PUBLIC_BUCKET=academy-public
   STORAGE_CORS_ORIGINS=https://hub.travelxm.com,https://<the Vercel preview address>
   ```

4. Let the admin upload from the browser:

   ```bash
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/setup-storage.mts
   ```

   It prints `CORS set for …` for each bucket. Run it again whenever `STORAGE_CORS_ORIGINS` changes.

**How each file is served:**

| What | Bucket | Served |
|---|---|---|
| Course covers, posters, FAM trip, offer and book photos | `academy-public` | `media.travelxm.com`, cached by Cloudflare for a year |
| Lesson videos and files, resources, book, offer and FAM trip itinerary PDFs | `academy-private` | Signed links that expire, after the Hub checks the agent may see them |

Videos and PDFs come straight from R2, not from Cloudflare's cache: signed links can't go through a custom domain, and Cloudflare caches nothing over 512 MB on the Free to Business plans. R2 charges nothing for downloads. If agents report buffering on phones, Cloudflare Stream is the next step.

Pictures are stored as WebP only: the browser converts them before the upload (`lib/to-webp.ts`), or `/api/hub/webp` does it for Safari, which cannot. The upload routes refuse any other picture. Two exceptions on purpose: the email image tool (Outlook does not show WebP) and files that arrive attached to an email.

## 4. Supabase: the new project

> **Done on 2026-11-09:** project `agents-hub` (ref `fkqwdfhfljhnjdjcuhkh`, East US) created and linked; all 17 migrations applied; the check in step 3 matched (0 courses, 13 FAM trips, 1 Marketing link, 0 accounts); steps 4, 5 and 8 applied with `supabase config push` from a production-only config (Site URL, redirect, password rules, the four TravelXM email templates). Security advisor: no errors, only warnings about functions the app calls on purpose. Still to do: step 6 (keys into the env file and Vercel) and step 7 (SMTP).

1. **Create it.** supabase.com → TravelXM organization → New project:
   - Name `agents-hub`, compute Micro, region **East US (North Virginia)** (next to Vercel's default region and the R2 buckets)
   - Keep **Enable Data API** and **Automatically expose new tables** ticked: the migrations rely on the default table grants, and every table has its own row-level security
   - **Generate a password** and keep it in a password manager. The CLI asks for it in the next step.
2. **Create the database.** In a terminal in this folder:

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push --linked --dry-run
   npx supabase db push --linked
   ```

   The project ref is the part before `.supabase.co` in the Project URL. `db push` only applies migrations. The demo seed refuses to run against anything but this laptop.
3. **Check it holds only real data.** SQL editor:

   ```sql
   select 'courses' as what, count(*) from courses
   union all select 'offers', count(*) from hub_offers
   union all select 'books', count(*) from hub_books
   union all select 'FAM trips', count(*) from hub_fam_trips
   union all select 'Marketing links', count(*) from hub_links
   union all select 'accounts', count(*) from auth.users;
   ```

   Expected: 0 courses, 0 offers, 0 books, 13 FAM trips, 1 Marketing link, 0 accounts. **Stop** if anything else shows up.
4. **Sign-in addresses.** Authentication → URL Configuration:
   - Site URL: `https://hub.travelxm.com`
   - Redirect URLs: `https://hub.travelxm.com/**` and, once Vercel exists, the preview address followed by `/**`
5. **Sign-in rules.** Authentication → Sign In / Providers → Email, to match `supabase/config.toml`:
   - Confirm email: on
   - Secure password change: on
   - Minimum password length: 8
   - Email OTP expiry: 3600 seconds
6. **Keys.** Settings → API Keys: copy the Project URL, the anon key and the service_role key (**secret**) into `hub-production.env` and, in step 6, into Vercel.
7. **Email sending (SMTP).** Supabase's built-in email sends only a few messages an hour, and only to team members, so sign-up and password emails need TravelXM's own SMTP. Authentication → Emails → SMTP Settings:
   - Host `smtp.zoho.com`, port `465`
   - Username: the Zoho mailbox that sends, for example `no-reply@travelxm.com`; password: an **app password** for that mailbox (Zoho Mail → Security → App passwords)
   - Sender name `TravelXM`, sender email the same mailbox
   - Then Authentication → Rate Limits: emails per hour **30**
8. **Email templates.** Authentication → Emails → Templates. Paste each file's HTML and set the subject:

   | Template | Subject | File |
   |---|---|---|
   | Confirm sign up | Confirm your TravelXM account | `supabase/templates/confirmation.html` |
   | Reset password | Reset your TravelXM password | `supabase/templates/recovery.html` |
   | Magic link | Your TravelXM sign-in link | `supabase/templates/magic-link.html` |
   | Password changed (Security notifications, turn it on) | Your TravelXM password was changed | `supabase/templates/password-changed.html` |

9. **Google sign-in** (optional): Authentication → Sign In / Providers → Google, with a Google OAuth client. Only then set `NEXT_PUBLIC_GOOGLE_AUTH=true` in step 6.

## 5. Masterclasses: videos to R2, courses to Supabase

> **Done on 2026-11-09:** all nine videos and posters are in R2, and the nine courses exist in production as drafts (9 video lessons, 9 quizzes, 72 questions). Publish them in Admin → Courses.

The nine Greenroom videos (Drive: `Master Classes/Greenroom Videos`, GR01 to GR09) are compressed to 1080p for the web and transcribed. When all nine are done, they go in `C:\Users\Keiron\Desktop\TravelXM Learning\masterclass-media\`, one folder per episode with `web.mp4`, `poster.jpg`, `duration.txt` and the transcript. The course text and quizzes are in `scripts/masterclasses.mts`, one entry per episode.

1. **Videos to R2.** Needs step 3 done. Shows the plan first, then uploads with `--yes`. Re-running skips what is already there.

   ```bash
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/import-masterclasses.mts upload --media "C:/Users/Keiron/Desktop/TravelXM Learning/masterclass-media"
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/import-masterclasses.mts upload --media "C:/Users/Keiron/Desktop/TravelXM Learning/masterclass-media" --yes
   ```

   It writes `scripts/masterclasses-media.json` (the storage keys). Commit that file.
2. **Courses to Supabase.** Needs step 4 done. Creates one course per masterclass: the video, an 8-question quiz (80% to pass) and a certificate.

   ```bash
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/import-masterclasses.mts apply
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/import-masterclasses.mts apply --yes
   ```

   New courses are saved as **drafts**. Check them in Admin → Courses, then publish from there, or run the last command again with `--publish`. Re-running updates the courses in place: agents keep their progress and certificates.

To change a course's text or quiz later, edit `scripts/masterclasses.mts` and run step 2 again. To add an episode (GR10 …), add its folder to `masterclass-media` and an entry to `scripts/masterclasses.mts`, then run both steps.

## 6. Vercel

> **Done on 2026-11-09:** project `agents-hub` in team travel-xm (Pro), production branch `main`, Node 24.x, `hub.travelxm.com` connected. The variables are split by type: Sensitive (service role key, R2 keys, recovery secret, Drive key), Config (the five `NEXT_PUBLIC_` ones) and Plain (the rest); `hub-production.env` holds them in that order. Still to add: `N8N_AGENTS_WEBHOOK_URL`, Sensitive, Production only.

1. Use a **Pro** team. Hobby is for non-commercial use only.
2. Add New → Project → import `CostaRicaTravelXM/agents-hub`. Framework: Next.js. Root directory: the repository root. Production branch: `main`.
3. Settings → General → **Node.js version 24.x**, the same as this laptop.
4. Settings → Environment Variables, for **Production** and **Preview**:

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_APP_URL` | `https://hub.travelxm.com` |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL (step 4.6) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role key. **Secret** |
   | `NEXT_PUBLIC_GOOGLE_AUTH` | `true` only if step 4.9 is done, otherwise `false` |
   | `AUTH_RECOVERY_SECRET` | A long random string: `openssl rand -base64 32`. **Secret** |
   | `GOOGLE_DRIVE_API_KEY` | The Drive key, restricted to the Drive API. **Secret**, never `NEXT_PUBLIC_` |
   | `N8N_AGENTS_WEBHOOK_URL` | The n8n "TravelXM — Agents Hub" webhook. **Production only**. The `ZOHO_*` and `SMTP_*` values too: a preview or local copy does not use them against the real Zoho or mailbox, unless `ZOHO_ALLOW_WRITES=1` or `MAIL_ALLOW_REAL=1` |
   | `R2_ENDPOINT` | `https://2c23fa1b32d3467b7c95b6855bbbf3d0.r2.cloudflarestorage.com` |
   | `R2_REGION` | `auto` |
   | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | The R2 token. **Secret** |
   | `R2_FORCE_PATH_STYLE` | `false` |
   | `R2_PRIVATE_BUCKET`, `R2_PUBLIC_BUCKET` | `academy-private`, `academy-public` |
   | `NEXT_PUBLIC_MEDIA_URL` | `https://media.travelxm.com` |

   Leave `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` unset: the Hub shares no sign-in with the Portal. Variables starting with `NEXT_PUBLIC_` are baked in when Vercel builds, so redeploy after changing one.
5. Deploy. The first build makes a preview at a `vercel.app` address. Add that address to the Supabase redirect URLs (step 4.4) and to `STORAGE_CORS_ORIGINS` (run step 3.4 again).
6. Settings → Domains → add `hub.travelxm.com`. The DNS record already exists, so Vercel only issues the certificate.

The preview and production use the same database and buckets, so anything done on the preview is real.

## 7. First admin and content

1. **First admin.** Sign up at `https://hub.travelxm.com/register` with your TravelXM email, confirm it from the email (this also proves SMTP works), then in the Supabase SQL editor:

   ```sql
   update profiles set role = 'admin' where email = 'you@travelxm.com';
   ```

2. **FAM trip photos to R2.** The 13 trips from the database setup still point at photos inside the app. Dry run first, which only lists what it would do:

   ```bash
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/move-public-photos.mts
   node --env-file=C:/Users/Keiron/Desktop/hub-production.env scripts/move-public-photos.mts --apply
   ```

   Running it again is safe: it only touches trips whose photo still points at `/photos/`.
3. **Masterclasses:** step 5.2 if not done yet, then publish them.
4. **The Golf Magazine.** In `/admin/books/new`: title "Costa Rica Golf Magazine 2026–2027", author "Travel XM", description "Where golf meets paradise: 5 tournaments, 15 courses and 6 resorts across Costa Rica." Upload `news/Costa Rica Golf Magazine by Travel XM optimized.pdf` as the PDF and `news/Costa Rica Golf Magazine cover.jpg` as the cover (both in the `TravelXM Learning` folder), set it to Published, save, then press **Prepare pages** until every page is ready.
5. The rest in `/admin`: FAM trip dates and itinerary PDFs, offers, and the agency groups for group-only trips (`/admin/groups`, one group per agency; each group's invite link is how its agents join).

## 8. Test on real devices

On a real iPhone, a real iPad and a laptop, signed in as a test agent (a second account, not the admin):

- [ ] Sign up, confirm the email, sign out, reset the password: every email arrives and its button works
- [ ] FAM trip → **Register interest**: the form scrolls all the way to **Submit** with a finger (send one test, then delete that lead in Zoho)
- [ ] A group-only trip: the details and itinerary open, the form does not (unless the test agent is in the group)
- [ ] Marketing Assets: folders open, a photo previews, a PDF previews, a video plays
- [ ] Learning: a masterclass video plays, the quiz passes, the lesson completes
- [ ] Books: the Golf Magazine opens and the reader turns pages
- [ ] Certificates: the certificate PDF downloads, with the toucan, and its QR code opens the verify page on a phone
- [ ] As admin: upload a course cover photo, then a video over 100 MB, and both save
- [ ] `curl -sI https://media.travelxm.com/<a photo key>` twice: the second answer says `cf-cache-status: HIT`

## 9. Go live

1. **n8n:** in the "TravelXM — Agents Hub" workflow, point the welcome email's button at `https://hub.travelxm.com/login` and remove the old `Sign Access Link` step. Check `N8N_AGENTS_WEBHOOK_URL` is set in Vercel Production.
2. **TravelXM Front:** set `NEXT_PUBLIC_AGENTS_HUB_URL=https://hub.travelxm.com`, then deploy it so `/agents` sends visitors to the Hub.
3. Invite the agencies: send each group's invite link.

## Before launch: your decisions

- **Photo rights.** `public/photos/CREDITS.md` lists Wikimedia Commons photos (login and home page). CC BY-SA ones need a visible credit, and the FAM trip photos' source isn't recorded. Replace them with TravelXM's own photos, or confirm the rights.
- **Google key.** In Google Cloud, restrict the Drive key to the Drive API.
- **Client photos.** Every agent can see `999_Clients pictures & videos` in Marketing Assets, and those Drive files are public to anyone with the link.
- **Zoho form banner.** At phone width the form's own banner breaks "Upcoming FAM Trips" into pieces. Fix it in Zoho Forms (theme, header text size).

## Email reports (Admin → Reports)

Admins set up reports there: what each one covers, how often it goes out (every week, the 15th and the last day of the month, or the last day of the month) and who receives it. The Hub sends them itself, through the same Zoho mailbox Supabase uses for the sign-in emails. Each report closes at 6 pm Costa Rica time and covers everything since the report before it.

To switch it on in production:

1. **Database.** `npx supabase db push --linked --dry-run`, then without `--dry-run`. It adds `20261211000001_reports.sql` (two new tables, nothing else changes).
2. **Vercel → Settings → Environment Variables** (Production):

   | Variable | Value |
   |---|---|
   | `SMTP_HOST` | `smtp.zoho.com` |
   | `SMTP_PORT` | `465` |
   | `SMTP_USER` | the mailbox that sends, the one in Supabase → Authentication → Emails → SMTP Settings |
   | `SMTP_PASS` | an app password for that mailbox (Zoho Mail → Security → App passwords). A new one just for the Hub is best, so it can be revoked on its own |
   | `SMTP_SENDER_EMAIL` | the same mailbox |
   | `SMTP_SENDER_NAME` | `TravelXM Agents Hub` |
   | `CRON_SECRET` | a long random string (`openssl rand -base64 32`) |

3. **Deploy.** `vercel.json` tells Vercel to call `/api/cron/reports` every hour (Vercel → Settings → Cron Jobs shows it after the deploy). Vercel sends `CRON_SECRET` with each call; anyone else gets a 401. Most calls find nothing to do. The one after 6 pm Costa Rica time on a report's day sends it, and a send that failed is tried again by the next two calls. A report whose day was changed, or that was switched back on, starts from that moment (`active_since`): a period that closed before is not sent.
4. **Check.** Admin → Reports → open a report → `Send me a test`. Every send, automatic or by hand, is listed under "Sent recently" with its result.

**The Excel file.** Every report email carries one Excel file. Sheets: "Agents" (everyone who completed a class in the period, most classes first), "Certificates" (each one received in the period), "Completed all 12" (everyone who has, to date), "New agents" when that part is on, and "Everything in Zoho" (every filled field of each agent's Contact or Lead). Agents who completed every class are in yellow. Each agent comes with everything the Hub and Zoho know: phone, address, how they work, host agency, licences. It holds personal data, so send it only to people who should see it. Admin → Reports → a report → Download gives the same file for any period, only when signed in with the Reports permission.

**The first email covers everything.** "Include everything in the next email" is on for every report, old and new, until one email with everything has gone to the whole list (automatic, or "Send now" with "Everything since the Hub opened"). After that each email covers its own period. A test does not count.

**When Zoho does not answer** the email still goes out, with what the Hub knows, and "Sent recently" says so. Send it again by hand later if the details matter.

**Links in older emails.** Emails sent before this change have download buttons that work for 90 days without signing in. They still give the two short lists (name, email, company, country, classes), never the new details. `/api/reports/download` can be removed 90 days after this deploy.

Until step 2 is done the Reports page says email is not connected, and nothing is sent. Zoho Mail has a daily sending cap for the mailbox; a report is one message, whatever the number of recipients.

## Bot check on sign-up (Cloudflare Turnstile)

Bots register with other people's addresses, which sends those people our confirmation email. Both ways of registering by email (`/register`) ask Cloudflare Turnstile first. It stays invisible unless Cloudflare has doubts about the visitor.

1. **Cloudflare → Turnstile → Add widget.** Hostname `hub.travelxm.com`, mode Managed. Copy the site key and the secret key.
2. **Vercel → Settings → Environment Variables (Production):** `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, then redeploy. Without both, the check is skipped and sign-up works as before.
3. **Database.** Apply `20261222000030_unconfirmed_signups.sql` with the rest of the release (`npx supabase db push`). It hides sign-ups that never confirmed their email from Admin → Agents; the **Unconfirmed** button shows them, and an admin can delete one from its page.


## Retrying sends to Zoho CRM (advisors)

A sign-up or a completed profile that did not reach Zoho is retried every hour, and Admin → Agents has "Try again" and a "Not in Zoho" filter (docs/PROFILE.md, "When a send to Zoho fails").

1. **Database.** Push `20261222000010_profile_crm_fixes.sql` before or with the deploy. It replaces one function with the same signature and adds three; no table changes, no data rewritten. Until it is pushed, the hourly job and "Try again" answer with an error and nothing else changes.
2. **Environment.** Nothing new: it uses `CRON_SECRET` (already set for reports) and the `ZOHO_*` values.
3. **Deploy.** `vercel.json` adds `/api/cron/crm` at minute 20 of every hour. Check it under Vercel → Settings → Cron Jobs. Hourly crons need a Vercel plan that allows them, like the ones already there.
4. **Check.** Admin → Agents → More filters → "Not in Zoho". The number should go down over the next hours. Open one and read the reason.

On the first runs the job also sends the profiles and sign-ups that gave up before this existed, 10 of each per hour.

## The checks of 26 December

1. **Database.** Before the deploy and after the migrations above, apply `20261226000010_hub_quote_limits.sql` to `20261226000060_quiz_answers.sql`, in order. The version of the app that is live keeps working in between. They add one table for the team only (`hub_quote_closing`) and move the closing reason, note and follow-up date there; no other data is moved or deleted.
2. **Environment.** Nothing to set in production. `ZOHO_ALLOW_WRITES` and `MAIL_ALLOW_REAL` are only for local and preview copies (`.env.example`).

## The quotes desk's daily email

1. **Database.** Apply `supabase/migrations/20261224000001_hub_quote_desk.sql` (new tables and functions, one trigger, and the list view made again; nothing existing is changed).
2. **Environment.** Nothing new: it uses `CRON_SECRET`, the `SMTP_*` values and `QUOTE_STAFF_EMAILS` (the mailboxes that receive it; with none set, nothing is sent and Admin says so).
3. **Deploy.** `vercel.json` adds `/api/cron/quote-digest` every 15 minutes. Vercel's clock is UTC; the job itself works out Costa Rica's day and hour, so there is nothing to adjust. It sends once on working days from 8:00 am Costa Rica time (14:00 UTC), and a call that comes late or twice is safe.
4. **Settings.** The switch and the hour are in the database, changed in Admin > Quotes > Settings (default: on, 8:00 am). To check after the deploy, press "Send it now to me" there.

## Undo and send later on quotes, and the staff workday

1. **Database.** Apply, in this order and before the deploy: `supabase/migrations/20261225000010_hub_quote_hold.sql` (what the team sends waits 5 minutes) and `20261225000030_hub_staff_workday.sql` (two new tables: saved replies, and each person's choices). Neither rewrites existing data.
2. **Environment.** Nothing new: the job uses `CRON_SECRET`.
3. **Deploy.** `vercel.json` adds `/api/cron/quote-hold` every minute, which needs a paid Vercel plan. Without it, what waits leaves only when someone on the team has a quotes page open.
4. **Check.** Admin opens on My day. Move a test request on the board and press Undo; move it again and see it leave after 5 minutes.
5. **Afterwards.** The team writes its first saved replies in Admin > Quotes > Saved replies. The page starts empty.

## The Simple and Advanced menu of Admin

1. **Database.** Apply `supabase/migrations/20261225000050_hub_staff_menu.sql` before the deploy: one column with a default on `hub_staff_prefs`, and its two write rules opened to everyone on the team. Without it Admin opens, but nobody’s choices (menu, Board or List, Mine or Everyone) are read or saved.
2. **Environment.** Nothing new.
3. **Check.** Admin opens with five lines in the menu. Press Advanced, sign in on a phone with the same account, and the whole menu is there.

## Tools (Admin → Settings and tools)

Two tools that came from the TravelXM Tools Suite (the `PDFOptimizer` repository). No migration.

**PDF Optimizer** is for every signed-in agent (Tools in the main menu, `/tools/pdf-optimizer`) and for admins (Admin → Settings and tools). It needs nothing: it runs in the browser and uploads nothing, and the page says so.

**Email Images** is for admins only.

Email Images uploads to the bucket the Tools Suite already uses, the one behind `https://mail-images.travelxm.com`, so emails already sent keep their images.

1. In Vercel, set `EMAIL_R2_BUCKET` (the bucket's name) and `EMAIL_R2_PUBLIC_URL=https://mail-images.travelxm.com`.
2. The Hub's R2 token only covers `academy-public` and `academy-private` (step 3 above). Either add the email bucket to that token, or set `EMAIL_R2_ACCESS_KEY_ID` and `EMAIL_R2_SECRET_ACCESS_KEY` to the token the Tools Suite uses (and `EMAIL_R2_ENDPOINT` if that bucket is in another Cloudflare account).
3. In Cloudflare, on the email bucket → Settings → CORS Policy, add `https://hub.travelxm.com` to the allowed origins (methods PUT, GET, HEAD; allowed headers `*`, because the Hub sends `Cache-Control` with each upload).
4. Check: sign in as an admin, open Admin → Settings and tools → Email Images, upload a small export and open one of the image addresses.

Until the variables are set the page says image hosting is not connected. `scripts/setup-storage.mts` does not touch this bucket in production.

The files in `public/pdfjs` are copies from `node_modules/pdfjs-dist`. Run `npm run tools:pdfjs` whenever `pdfjs-dist` changes version.

The old Tools Suite site hands out upload addresses for the same bucket to anyone, without a sign-in. Take it down, or redirect it to the Hub, once the team uses the Hub version.

## Roles and permissions (Admin → Roles)

One migration, `20261211000002_roles.sql`: the `hub_roles` table, `profiles.hub_role_id`, and the database rules rewritten to ask `has_permission(area, action)`. No new environment variables.

1. `supabase db push`, then deploy the app. Deploy both together: the app reads the new table on every Admin page.
2. Nothing changes for existing accounts. Admins keep everything; content managers keep what they had (no deleting courses, groups view only, no reports).
3. Check: sign in as an admin, open Admin → Roles, create a role and give it to a test account from that person's page.

`is_staff()` now means "admin or the built-in content manager". A custom role gets only what it was given in the Hub, and nothing in the Agent Portal.

## Zoho keys

Two keys, each made in api-console.zoho.com with a **Self Client**:

| Key | Signed in as | Command | Values in Vercel |
|---|---|---|---|
| CRM | a CRM administrator: the Hub sees and creates what that person can | `npm run zoho:key` | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` |
| Reservations mailbox, read only | reservations@travelxm.com (an account with its own sign-in) | `npm run zoho:key -- mail` | `ZOHO_MAIL_CLIENT_ID`, `ZOHO_MAIL_CLIENT_SECRET`, `ZOHO_MAIL_REFRESH_TOKEN`, and `QUOTE_REPLY_TO=reservations@travelxm.com` |

The command shows the permissions to paste, asks for the code, checks the key without changing anything in Zoho and prints the values. Run it in a normal terminal, never in a chat. If a Self Client already exists, use it: deleting it or making a new secret stops whatever else uses it. Revoke the old key only after the new one works in production.
