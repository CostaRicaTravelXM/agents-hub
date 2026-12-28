import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, PASSWORD, expectStage, holdMinutes, openRow, signIn, uniqueEmail } from "./helpers";

/**
 * Quote requests in the Hub, from the advisor's request to an accepted quote,
 * with the advisor and the TravelXM team in separate sessions, plus the bell,
 * the emails and a notification sent to advisors from Admin.
 *
 * Runs with Zoho off: the first test stops the file if the app under test could
 * reach the real CRM. The Zoho side is covered in tests/unit/quote-sync.test.ts.
 */

const ADMIN = "admin@travelxm.test";
// The shared mailbox the team is emailed at: run with QUOTE_STAFF_EMAILS set to it.
const MAILBOX = "quotes-desk@travelxm.test";
/** Made for this file and removed at the end, so it does not depend on what the database was filled with. */
const OFFER = `quote-e2e-${Date.now().toString(36)}`;

type Mail = { ID: string; Subject: string; /** The first words of the text. Every email of a request has the same subject, so its news is here. */ Snippet: string; To: { Address: string }[] };

async function mailTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}
async function mailBody(id: string): Promise<{ HTML: string; Text: string }> {
  return (await (await fetch(`${MAILPIT}/message/${id}`)).json()) as { HTML: string; Text: string };
}
/** Waits for an email to this address whose subject matches, and returns it with its body. */
async function waitForMail(email: string, subject: RegExp) {
  let found: Mail | undefined;
  await expect
    .poll(async () => (found = (await mailTo(email)).find((m) => subject.test(`${m.Subject} ${m.Snippet}`)))?.ID ?? null, { timeout: 30_000, message: `email to ${email} matching ${subject}` })
    .not.toBeNull();
  return { ...found!, ...(await mailBody(found!.ID)) };
}

/** The advisors made here: removed at the end with their requests, so the list in Admin stays as it was. */
const madeAdvisors: string[] = [];
async function createAdvisor(name: string, email: string, verified: boolean) {
  const db = adminClient();
  const [first, ...rest] = name.split(" ");
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: first, last_name: rest.join(" "), company: "Quote Test Travel", hub_signup: "true" },
  });
  if (error) throw error;
  madeAdvisors.push(data.user!.id);
  if (verified) {
    const { error: saved } = await db.from("agent_verifications").upsert({ user_id: data.user!.id, status: "approved", answers: { company: "Quote Test Travel" }, reviewed_at: new Date().toISOString() });
    if (saved) throw saved;
  }
  return data.user!.id;
}

async function session(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}

test.describe.configure({ mode: "serial" });

// Groups made here are removed even when a test fails: other tests pick "the first group".
const madeGroups: string[] = [];
// What the team sends leaves at once here; waiting and undoing are in hub-quote-hold.spec.ts.
test.beforeAll(async () => {
  await holdMinutes(0);
  const { error } = await adminClient().from("hub_offers").insert({ slug: OFFER, title: "Green season in Arenal (e2e)", status: "published", sort_order: 900 });
  if (error) throw error;
});
test.afterAll(async () => {
  await holdMinutes(5);
  await adminClient().from("hub_offers").delete().eq("slug", OFFER);
  const db = adminClient();
  const { data: made } = madeAdvisors.length ? await db.from("hub_quote_requests").select("id").in("agent_id", madeAdvisors) : { data: [] };
  for (const { id } of made ?? [])
    for (const href of [`/quotes/${id}`, `/admin/quotes/${id}`]) {
      await db.from("hub_email_outbox").delete().eq("payload->>href", href);
      await db.from("hub_notifications").delete().eq("href", href);
    }
  if (madeAdvisors.length) await db.from("hub_quote_requests").delete().in("agent_id", madeAdvisors);
  for (const id of madeAdvisors) await db.auth.admin.deleteUser(id);
  if (madeGroups.length) await adminClient().from("groups").delete().in("id", madeGroups);
});

test("the app under test is not connected to Zoho CRM", async ({ request }) => {
  const secret = /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";
  const res = await request.get("/api/cron/quotes", { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? secret}` } });
  expect(res.status(), "the quotes job answers").toBe(200);
  // With Zoho on, these tests would create Bookings in the real CRM. Start the app with ZOHO_REFRESH_TOKEN= (empty).
  expect(await res.json()).toMatchObject({ zoho: false });
});

test("an advisor without a completed profile is asked to complete it first", async ({ browser }) => {
  const email = uniqueEmail("noquote");
  await createAdvisor("Nora Notyet", email, false);
  const page = await session(browser, email);
  await page.goto(`/quotes/new?offer=${OFFER}`);
  await expect(page).toHaveURL(/\/profile\/complete\?next=/);
  expect(decodeURIComponent(page.url())).toContain(`/quotes/new?offer=${OFFER}`);
  await page.goto("/quotes");
  await expect(page).toHaveURL(/\/profile\/complete/);

  // The database refuses it too, whatever the page does: supabase/tests/hub_quotes.test.sql.
  await page.context().close();
});

test("a quote from request to accepted, with bell and email on every change", async ({ browser }) => {
  test.setTimeout(240_000);
  const email = uniqueEmail("quote");
  const advisorId = await createAdvisor("Quinn Quote", email, true);
  const db = adminClient();

  // ---- The advisor asks for a quote from an offer.
  const advisor = await session(browser, email);
  await advisor.goto(`/offers/${OFFER}`);
  await advisor.getByRole("link", { name: "Request a quote for this" }).first().click();
  await expect(advisor).toHaveURL(new RegExp(`/quotes/new\\?offer=${OFFER}`));
  await expect(advisor.getByRole("heading", { name: "Request a quote" })).toBeVisible();
  await expect(advisor.getByText(/^About:/)).toBeVisible();

  // With no dates, the form asks for a word about when, and keeps what was typed.
  await advisor.getByLabel("Trip or client name").fill("Miller family, spring break");
  await advisor.getByRole("button", { name: "Send request" }).click();
  await expect(advisor.getByText(/With no dates yet/).first()).toBeVisible();
  await expect(advisor.getByLabel("Trip or client name")).toHaveValue("Miller family, spring break");

  const start = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 97 * 86_400_000).toISOString().slice(0, 10);
  await advisor.getByLabel("Start date").fill(start);
  await advisor.getByLabel("Return date").fill(end);
  await advisor.getByLabel("Children under 14").fill("2");
  await advisor.getByLabel("Budget per person for the whole trip, in US dollars").fill("2500");
  await advisor.getByLabel("Leaving from").fill("Miami");
  await advisor.getByLabel("Occasion").selectOption({ index: 1 });
  await advisor.getByLabel("Anything else we should know").fill("Two kids, 6 and 9. They love animals.");
  await advisor.getByRole("button", { name: "Send request" }).click();

  await expect(advisor).toHaveURL(/\/quotes\/\d+\?sent=1/);
  const quoteId = Number(/\/quotes\/(\d+)/.exec(advisor.url())![1]);
  await expect(advisor.getByText("Your request is with our team.")).toBeVisible();
  await expect(advisor.getByRole("heading", { name: "Miller family, spring break" })).toBeVisible();
  await expect(advisor.getByText("Request received", { exact: true })).toBeVisible();
  await expect(advisor.getByText("Two kids, 6 and 9. They love animals.")).toBeVisible();

  const { data: stored } = await db.from("hub_quote_requests").select("*").eq("id", quoteId).single();
  expect(stored).toMatchObject({ agent_id: advisorId, status: "request", adults: 2, children: 2, start_date: start, end_date: end, source_kind: "offer", source_slug: OFFER, zoho_deal_id: null, staff_unread: true });

  // ---- The team is told: bell, email, and the request in Admin.
  await waitForMail(MAILBOX, /New quote request/);
  const staff = await session(browser, ADMIN);
  await staff.goto("/admin");
  await staff.getByRole("button", { name: /Notifications, \d+ not read/ }).first().click();
  await staff.getByRole("link", { name: /New quote request.*Quinn Quote asked for a quote/s }).first().click();
  await expect(staff).toHaveURL(new RegExp(`/admin/quotes/${quoteId}$`));
  await expect(staff.getByRole("heading", { name: "Miller family, spring break" })).toBeVisible();
  await openRow(staff, "zoho");
  await expect(staff.getByText("Zoho CRM is not connected on this site")).toBeVisible();

  // The list in Admin: found by the advisor's name, and the whole row opens the request.
  await staff.goto("/admin/quotes?q=" + encodeURIComponent("no such trip anywhere"));
  await expect(staff.getByText("Nothing found")).toBeVisible();
  await staff.getByLabel("Search quotes").fill("Quinn Quote");
  await staff.getByRole("button", { name: "Search", exact: true }).click();
  await expect(staff).toHaveURL(/q=Quinn/);
  const row = staff.getByRole("row").filter({ hasText: "Miller family, spring break" }).first();
  await row.getByRole("cell").nth(2).click();
  await expect(staff).toHaveURL(new RegExp(`/admin/quotes/${quoteId}$`));
  await openRow(staff, "trip");
  await expect(staff.getByText("Two kids, 6 and 9. They love animals.")).toBeVisible();

  // ---- The team replies: the advisor hears in the bell and by email.
  // The advisor has left the quote: with it open, a reply is read on arrival.
  await advisor.goto("/dashboard");
  await staff.getByLabel("Reply to Quinn Quote").fill("Happy to help. Would they enjoy a sloth sanctuary visit?");
  await staff.getByRole("button", { name: "Send", exact: true }).click();
  await expect(staff.getByRole("list", { name: "Conversation" }).getByText("Would they enjoy a sloth sanctuary visit?")).toBeVisible();

  const reply = await waitForMail(email, /replied/i);
  expect(reply.To).toHaveLength(1);
  expect(reply.HTML).toContain("Would they enjoy a sloth sanctuary visit?");
  expect(reply.HTML).toContain(`/quotes/${quoteId}`);
  expect(reply.HTML).not.toContain("unsubscribe");

  await advisor.goto("/dashboard");
  await expect(advisor.getByRole("heading", { name: "Your quotes" })).toBeVisible();
  await advisor.getByRole("button", { name: /Notifications, \d+ not read/ }).click();
  await advisor.getByRole("link", { name: /TravelXM replied to your quote request/ }).click();
  await expect(advisor).toHaveURL(new RegExp(`/quotes/${quoteId}$`));
  await expect(advisor.getByText("Would they enjoy a sloth sanctuary visit?")).toBeVisible();
  // Opening the quote reads its notifications.
  await expect(advisor.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

  // The advisor answers, and it appears on the team's screen without a reload.
  await advisor.getByLabel("Write to TravelXM").fill("Yes please, they would love that.");
  // The connection drops on Send: the page and the typed text stay, and a message says what to do.
  await advisor.route("**/quotes/**", (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));
  await advisor.getByRole("button", { name: "Send", exact: true }).click();
  await expect(advisor.getByText("Your message was not sent")).toBeVisible();
  await expect(advisor.getByLabel("Write to TravelXM")).toHaveValue("Yes please, they would love that.");
  await advisor.unroute("**/quotes/**");
  await advisor.getByRole("button", { name: "Send", exact: true }).click();
  await expect(staff.getByRole("list", { name: "Conversation" }).getByText("Yes please, they would love that.")).toBeVisible({ timeout: 30_000 });

  // ---- The team sends the quote.
  // A PDF is the first choice; with none uploaded nothing is sent.
  await staff.getByRole("button", { name: "Send the quote" }).click();
  await staff.getByRole("button", { name: "Send quote" }).click();
  await expect(staff.getByText("Upload the PDF first.")).toBeVisible();
  await staff.getByRole("button", { name: "Paste a link" }).click();
  await staff.getByLabel("Link to the quote").fill("http://not-secure.test/quote");
  await staff.getByRole("button", { name: "Send quote" }).click();
  await expect(staff.getByText(/starting with https/).first()).toBeVisible();
  await staff.getByLabel("Link to the quote").fill("https://travefy.test/proposal/miller-v1");
  await staff.getByLabel("Total, in US dollars").fill("9800");
  await staff.getByLabel("Note for the advisor").fill("Seven nights, Arenal and Manuel Antonio.");
  await staff.getByRole("button", { name: "Send quote" }).click();
  await expectStage(staff, "quoted");

  const ready = await waitForMail(email, /Quote ready|quote is ready/i);
  expect(ready.To).toHaveLength(1);
  expect(ready.HTML).toContain(`/quotes/${quoteId}`);

  await advisor.reload();
  await expect(advisor.getByText("Quote ready", { exact: true })).toBeVisible();
  await expect(advisor.getByText("$9,800")).toBeVisible();
  await expect(advisor.getByRole("link", { name: /Open the quote/ })).toHaveAttribute("href", "https://travefy.test/proposal/miller-v1");
  // The page says whose move it is and where the request stands.
  await expect(advisor.getByText("Your turn")).toBeVisible();
  await expect(advisor.getByRole("listitem").filter({ hasText: "You accept" })).toHaveAttribute("aria-current", "step");

  // ---- The advisor asks for changes; the team sends a second version; the advisor accepts.
  await advisor.getByRole("button", { name: "Request changes" }).click();
  await advisor.getByRole("textbox", { name: "What should we change?" }).fill("One room less, please.");
  await advisor.getByRole("button", { name: "Send to TravelXM" }).click();
  await expect(advisor.getByText("Changes requested", { exact: true })).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await waitForMail(MAILBOX, /Changes requested/);

  await staff.reload();
  await expectStage(staff, "renegotiating");
  await expect(staff.getByText("One room less, please.")).toBeVisible();
  await staff.getByRole("button", { name: "Send a new version" }).click();
  await staff.getByRole("button", { name: "Paste a link" }).click();
  await staff.getByLabel("Link to the quote").fill("https://travefy.test/proposal/miller-v2");
  await staff.getByLabel("Total, in US dollars").fill("8900");
  await staff.getByRole("button", { name: "Send new version" }).click();
  await expectStage(staff, "quoted");

  // The same card reads from the team's side in Admin and from the advisor's side in the Hub.
  await expect(staff.getByRole("heading", { name: "Quote sent to the advisor, version 2" })).toBeVisible();
  await expect(staff.getByRole("heading", { name: /^Your quote/ })).toHaveCount(0);

  await advisor.reload();
  await expect(advisor.getByRole("heading", { name: "Your quote, version 2" })).toBeVisible();
  await expect(advisor.getByText("$8,900")).toBeVisible();
  await advisor.getByRole("button", { name: "Accept quote" }).click();
  await advisor.getByRole("alertdialog").getByRole("button", { name: "Accept quote" }).click();
  await expect(advisor.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Request changes" })).toHaveCount(0);
  await waitForMail(MAILBOX, /Quote accepted/);

  // ---- The team moves it on from Admin; the advisor is emailed again.
  await staff.reload();
  await staff.getByRole("button", { name: "Record the deposit" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Record the deposit" }).click();
  await expectStage(staff, "deposit_paid");
  const deposit = await waitForMail(email, /Payment and booking details/);
  expect(deposit.Text, "says the deposit arrived").toMatch(/Deposit[\s\S]*received/i);
  expect(deposit.To).toHaveLength(1);

  const { data: final } = await db.from("hub_quote_requests").select("status, zoho_deal_id, stage_push_pending").eq("id", quoteId).single();
  expect(final).toMatchObject({ status: "deposit_paid", zoho_deal_id: null });
  const { data: proposals } = await db.from("hub_quote_proposals").select("version, total_price").eq("quote_id", quoteId).order("version");
  expect(proposals).toEqual([
    { version: 1, total_price: 9800 },
    { version: 2, total_price: 8900 },
  ]);
  // Every email about the quote went to one person at a time.
  for (const m of await mailTo(email)) expect(m.To).toHaveLength(1);

  // Another advisor cannot open it.
  const otherEmail = uniqueEmail("other");
  await createAdvisor("Olga Other", otherEmail, true);
  const other = await session(browser, otherEmail);
  await other.goto(`/quotes/${quoteId}`);
  await expect(other.getByRole("heading", { name: "Off the map" })).toBeVisible();
  await expect(other.getByText("Miller family, spring break")).toHaveCount(0);
  await other.goto("/quotes");
  await expect(other.getByText("No requests yet")).toBeVisible();

  await Promise.all([advisor.context().close(), staff.context().close(), other.context().close()]);
});

/** Screenshots of the changed screens, only when QUOTE_SHOTS names a folder: phone (375) and desktop (1280). */
async function shots(page: Page, name: string) {
  const dir = process.env.QUOTE_SHOTS;
  if (!dir) return;
  const before = page.viewportSize();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true });
  }
  if (before) await page.setViewportSize(before);
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

test("an advisor west of UTC can choose their own today, and the form and conversation draw the same on server and browser", async ({ browser }) => {
  // American Samoa is 11 hours behind UTC: for 11 hours of every day its date is the day before the UTC date.
  const zone = "Pacific/Pago_Pago";
  const email = uniqueEmail("zone");
  await createAdvisor("Zoe Zone", email, true);
  const context = await browser.newContext({ timezoneId: zone });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /hydrat|did(n't| not) match/i.test(m.text())) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await signIn(page, email);

  await page.goto("/quotes/new");
  await expect(page.getByRole("heading", { name: "Request a quote" })).toBeVisible();
  const localToday = isoDay(new Date(Date.now() - 11 * 3_600_000));
  // The first day the date picker offers is not after the advisor's own today.
  const min = await page.getByLabel("Start date").getAttribute("min");
  expect(min! <= localToday, `min ${min} lets ${localToday} through`).toBe(true);
  // The key that makes a double click one request is the one the server drew.
  const key = await page.locator('input[name="client_key"]').inputValue();
  expect(key).toMatch(/^[0-9a-f-]{36}$/);
  await page.waitForTimeout(500);
  expect(await page.locator('input[name="client_key"]').inputValue()).toBe(key);

  await page.getByLabel("Trip or client name").fill("Leaving today");
  await page.getByLabel("Start date").fill(localToday);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/quotes\/\d+\?sent=1/);
  const quoteId = Number(/\/quotes\/(\d+)/.exec(page.url())![1]);
  const { data: stored } = await adminClient().from("hub_quote_requests").select("start_date").eq("id", quoteId).single();
  expect(stored!.start_date).toBe(localToday);

  // The conversation shows the reader's own time once the page is live, with no mismatch on the way.
  await page.goto(`/quotes/${quoteId}`);
  const time = page.getByRole("list", { name: "Conversation" }).locator("time").first();
  await expect(time).toHaveText(/\d{1,2}:\d{2}\s?(AM|PM)/);
  const shown = await time.textContent();
  const iso = await time.getAttribute("datetime");
  expect(shown).toBe(new Date(iso!).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone }));
  expect(problems, "no hydration mismatch on the form or the conversation").toEqual([]);
  await context.close();
});

test("an expired quote, Quote ready with no quote, and which version was accepted", async ({ browser }) => {
  test.setTimeout(240_000);
  const email = uniqueEmail("expiry");
  await createAdvisor("Ella Expiry", email, true);
  const db = adminClient();

  const advisor = await session(browser, email);
  await advisor.goto("/quotes/new");
  await advisor.getByLabel("Trip or client name").fill("Anniversary in Guanacaste");
  await advisor.getByLabel("Anything else we should know").fill("Sometime in May, one week.");
  await advisor.getByRole("button", { name: "Send request" }).click();
  await expect(advisor).toHaveURL(/\/quotes\/\d+\?sent=1/);
  const quoteId = Number(/\/quotes\/(\d+)/.exec(advisor.url())![1]);
  const waitingFor = async () => (await db.from("hub_quote_requests").select("staff_unread, waiting_since").eq("id", quoteId).single()).data!;

  // ---- Waiting for us: opening the request in Admin does not answer it.
  const staff = await session(browser, ADMIN);
  await staff.goto(`/admin/quotes/${quoteId}`);
  await expect(staff.getByRole("heading", { name: "Anniversary in Guanacaste" })).toBeVisible();
  await expect(staff.getByText("Waiting for us · today")).toBeVisible();
  expect(await waitingFor()).toMatchObject({ staff_unread: true });
  await staff.goto("/admin/quotes?show=unanswered&q=" + encodeURIComponent("Anniversary in Guanacaste"));
  await expect(staff.getByRole("row").filter({ hasText: "Anniversary in Guanacaste" }).first()).toContainText(/Waiting for us · today/);
  await shots(staff, "staff-list-waiting-for-us");

  // ---- Quoted needs a quote: pressing that step opens the form to send one.
  await staff.goto(`/admin/quotes/${quoteId}`);
  await staff.getByRole("list", { name: "Stages" }).getByRole("button", { name: /^Quoted/ }).click();
  await expect(staff.getByRole("heading", { name: "The quote" })).toBeFocused();
  await staff.getByRole("button", { name: "Not now" }).click();

  // Zoho says Quoted with no quote sent from the Hub (what the job does when it reads the stage).
  const { data: applied, error: applyError } = await db.rpc("hub_quote_apply_crm_stage", { p_quote: quoteId, p_status: "quoted" });
  expect(applyError).toBeNull();
  expect(applied).toBe(true);
  await advisor.goto(`/quotes/${quoteId}`);
  await expect(advisor.getByRole("heading", { name: "Your quote is being prepared" })).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await expect(advisor.getByRole("button", { name: "Request changes" })).toHaveCount(0);
  await expect(advisor.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await expect(advisor.getByText("Your turn")).toHaveCount(0);
  await expect(advisor.getByText("Next: Quote ready")).toBeVisible();
  await expect(advisor.getByText("TravelXM is preparing your quote.")).toBeVisible();
  await shots(advisor, "advisor-quote-being-prepared");
  await staff.reload();
  await expect(staff.getByText("Zoho says Quoted, but no quote was sent from the Hub.")).toBeVisible();
  await shots(staff, "staff-zoho-quoted-without-quote");

  // ---- The team sends the quote; that answers the advisor.
  const inAWeek = isoDay(new Date(Date.now() + 7 * 86_400_000));
  await staff.getByRole("button", { name: "Send the quote" }).click();
  await staff.getByRole("button", { name: "Paste a link" }).click();
  await staff.getByLabel("Link to the quote").fill("https://travefy.test/proposal/anniversary-v1");
  await staff.getByLabel("Total, in US dollars").fill("6400");
  await staff.getByLabel("Valid until").fill(inAWeek);
  await staff.getByRole("button", { name: "Send quote" }).click();
  await expect(staff.getByRole("heading", { name: "Quote sent to the advisor" })).toBeVisible();
  await expect(staff.getByText("Zoho says Quoted, but no quote was sent from the Hub.")).toHaveCount(0);
  await expect.poll(async () => (await waitingFor()).staff_unread).toBe(false);
  await advisor.reload();
  await expect(advisor.getByRole("button", { name: "Accept quote" })).toBeVisible();
  await expect(advisor.getByText(/^Valid until /)).toBeVisible();

  // ---- The valid-until date passes: the advisor can read it, ask for changes or cancel, not accept.
  const { error: aged } = await db.from("hub_quote_proposals").update({ valid_until: "2020-01-31" }).eq("quote_id", quoteId);
  expect(aged).toBeNull();
  await advisor.reload();
  await expect(advisor.getByText("This quote has expired. Ask us to renew it.")).toBeVisible();
  await expect(advisor.getByText("Expired on January 31, 2020")).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await expect(advisor.getByRole("button", { name: "Request changes" })).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await expect(advisor.getByRole("link", { name: "Write to our team" })).toHaveAttribute("href", "#quote-message");
  await shots(advisor, "advisor-quote-expired");

  // The team renews it with a new date, without a new version; the advisor is told.
  await staff.reload();
  await expect(staff.getByText("This quote has expired.", { exact: true })).toBeVisible();
  await shots(staff, "staff-quote-expired-renew");
  const inAMonth = isoDay(new Date(Date.now() + 30 * 86_400_000));
  await staff.getByRole("button", { name: "Renew the date" }).click();
  await staff.getByLabel("Valid until").fill(inAMonth);
  await staff.getByRole("button", { name: "Save date" }).click();
  await expect(staff.getByText("This quote has expired.", { exact: true })).toHaveCount(0);
  await expect(staff.getByRole("heading", { name: "Quote sent to the advisor" })).toBeVisible();
  const renewed = await waitForMail(email, /Your quote is valid again until/);
  expect(renewed.To).toHaveLength(1);
  const { data: versions } = await db.from("hub_quote_proposals").select("id, version, valid_until").eq("quote_id", quoteId).order("version");
  expect(versions).toHaveLength(1);
  expect(versions![0]).toMatchObject({ version: 1, valid_until: inAMonth });

  // ---- Accepted: the request keeps which version.
  await advisor.reload();
  await expect(advisor.getByText("This quote has expired. Ask us to renew it.")).toHaveCount(0);
  await advisor.getByRole("button", { name: "Accept quote" }).click();
  await advisor.getByRole("alertdialog").getByRole("button", { name: "Accept quote" }).click();
  await expect(advisor.getByText("You accepted version 1, $6,400.")).toBeVisible();
  await expect(advisor.getByText("Quote accepted (version 1).")).toBeVisible();
  // Now that the trip is on, the traveler's mobile is asked for again.
  const nextSteps = advisor.getByRole("region", { name: "After you accept" });
  await nextSteps.getByLabel("Traveler’s mobile on the trip").fill("+1 305 555 0123");
  await nextSteps.getByRole("button", { name: "Save the mobile" }).click();
  await expect(nextSteps.getByRole("link", { name: "+1 305 555 0123" })).toBeVisible();
  const { data: accepted } = await db.from("hub_quote_requests").select("status, accepted_proposal_id").eq("id", quoteId).single();
  expect(accepted).toEqual({ status: "accepted", accepted_proposal_id: versions![0].id });

  // A new version sent after the acceptance does not replace what was accepted.
  await staff.reload();
  await expect(staff.getByText("The advisor accepted version 1, $6,400.")).toBeVisible();
  await staff.getByRole("button", { name: "More" }).click();
  await staff.getByRole("menuitem", { name: "Send a new version" }).click();
  // After acceptance a revision is one document.
  await expect(staff.getByRole("button", { name: "Add another itinerary" })).toHaveCount(0);
  await staff.getByRole("button", { name: "Paste a link" }).click();
  await staff.getByLabel("Link to the quote").fill("https://travefy.test/proposal/anniversary-v2");
  await staff.getByLabel("Total, in US dollars").fill("6900");
  await staff.getByRole("button", { name: "Send new version" }).click();
  await expect(staff.getByRole("heading", { name: "Quote sent to the advisor, version 2" })).toBeVisible();
  await expect(staff.getByText("The advisor accepted version 1, $6,400.")).toBeVisible();
  await expect(staff.getByText(/Version 2 was sent after that and has not been accepted/)).toBeVisible();
  await shots(staff, "staff-accepted-version");
  await advisor.reload();
  await expect(advisor.getByRole("heading", { name: "Your quote, version 2" })).toBeVisible();
  await expect(advisor.getByText("You accepted version 1, $6,400.")).toBeVisible();
  await expect(advisor.getByText(/Version 2 was sent after that and has not been accepted/)).toBeVisible();
  await expect(advisor.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await shots(advisor, "advisor-accepted-version");
  const { data: after } = await db.from("hub_quote_requests").select("status, accepted_proposal_id").eq("id", quoteId).single();
  expect(after).toEqual({ status: "accepted", accepted_proposal_id: versions![0].id });

  await Promise.all([advisor.context().close(), staff.context().close()]);
});

test("a notification from Admin: in the Hub only, then also by email, with a working unsubscribe", async ({ browser }) => {
  test.setTimeout(180_000);
  const db = adminClient();
  const email = uniqueEmail("news");
  const advisorId = await createAdvisor("Nina News", email, true);
  const stamp = Date.now();
  const { data: group, error } = await db.from("groups").insert({ name: `E2E news ${stamp}` }).select("id").single();
  if (error) throw error;
  madeGroups.push(group!.id);
  await db.from("group_members").insert({ group_id: group!.id, user_id: advisorId });

  const staff = await session(browser, ADMIN);
  await staff.goto("/admin/notifications");
  // The day's count and limit, in plain words (shown when the site can send email).
  if (await staff.getByTestId("email-day-count").count()) {
    await expect(staff.getByTestId("email-day-count")).toContainText(/Emails sent today: [\d,]+ of [\d,]+/);
    await shots(staff, "staff-notifications-emails-today");
  }
  await expect(staff.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();

  // An email the Hub gave up on is said here, and can be sent once more.
  const lost = await db.from("hub_email_outbox").insert({ user_id: advisorId, to_email: email, kind: "quote", subject: `Lost email ${stamp}`, payload: { heading: "Lost email", body: "", href: "/quotes" }, status: "failed", attempts: 5 });
  if (lost.error) throw lost.error;
  await staff.reload();
  await expect(staff.getByTestId("failed-emails")).toContainText(/could not be sent in the last 30 days/);
  await shots(staff, "staff-notifications-failed-emails");
  // The button is there when the site can send email.
  if (await staff.getByTestId("email-day-count").count()) {
    await staff.getByTestId("failed-emails").getByRole("button", { name: "Try again" }).click();
    await waitForMail(email, new RegExp(`Lost email ${stamp}`));
  }

  const compose = async (title: string, withEmail: boolean) => {
    await staff.getByLabel("Title").fill(title);
    await staff.getByLabel("Message").fill("Green season rates are open.\nBook by Friday.");
    // The destination is picked by the name advisors see in the menu, not typed as a path.
    await staff.getByRole("combobox", { name: /Where it opens/ }).click();
    await staff.getByRole("option", { name: "Current Offers" }).click();
    await staff.getByText("Chosen groups").click();
    await staff.getByLabel(new RegExp(`E2E news ${stamp}`)).check();
    await staff.getByText(withEmail ? "In the Hub and by email" : "In the Hub only").click();
    await staff.getByRole("button", { name: "Review and send" }).click();
    const dialog = staff.getByRole("dialog");
    await expect(dialog.getByText("1 advisor", { exact: false })).toBeVisible();
    await expect(dialog.getByText(withEmail ? /in the Hub and by email/ : /in the Hub only/)).toBeVisible();
    await dialog.getByRole("button", { name: "Send to 1" }).click();
    await expect(staff.getByRole("listitem").filter({ hasText: new RegExp(`^${title}`) })).toBeVisible();
  };

  // Nothing is sent until the form is complete.
  await staff.getByRole("button", { name: "Review and send" }).click();
  await expect(staff.getByText("Write a title")).toBeVisible();

  const hubOnly = `Hub only ${stamp}`;
  await compose(hubOnly, false);
  const advisor = await session(browser, email);
  await advisor.goto("/dashboard");
  await advisor.getByRole("button", { name: /Notifications, 1 not read/ }).click();
  await expect(advisor.getByRole("link", { name: new RegExp(hubOnly) })).toBeVisible();
  await advisor.keyboard.press("Escape");
  expect((await mailTo(email)).filter((m) => m.Subject.includes(hubOnly))).toHaveLength(0);

  const both = `With email ${stamp}`;
  await compose(both, true);
  await expect(staff.getByRole("listitem").filter({ hasText: new RegExp(`^${both}`) })).toContainText("Hub and email: 1 by email");
  const mail = await waitForMail(email, new RegExp(both));
  expect(mail.To).toHaveLength(1);
  expect(mail.HTML).toContain("Green season rates are open.<br />Book by Friday.");
  expect((await mailTo(email)).filter((m) => m.Subject.includes(hubOnly))).toHaveLength(0);

  // A notification sent before is found by search and loaded back into the form, ready to send again.
  await staff.getByLabel("Search sent notifications").fill(hubOnly);
  await staff.getByRole("button", { name: "Search", exact: true }).click();
  await expect(staff.getByRole("listitem").filter({ hasText: new RegExp(`^${hubOnly}`) })).toBeVisible();
  await expect(staff.getByRole("listitem").filter({ hasText: new RegExp(`^${both}`) })).toHaveCount(0);
  await staff.getByRole("link", { name: new RegExp(`Send again\\s*: ${hubOnly}`) }).click();
  await expect(staff.getByRole("heading", { name: "Send again" })).toBeVisible();
  await expect(staff.getByLabel("Title")).toHaveValue(hubOnly);
  await expect(staff.getByRole("combobox", { name: /Where it opens/ })).toHaveText(/Current Offers/);
  await expect(staff.getByRole("checkbox", { name: new RegExp(`E2E news ${stamp}`) })).toBeChecked();

  // It arrives in the open page without a reload, and opening it marks it read.
  await expect(advisor.getByRole("button", { name: /Notifications, 2 not read/ })).toBeVisible({ timeout: 20_000 });
  await advisor.getByRole("button", { name: /Notifications, 2 not read/ }).click();
  await advisor.getByRole("link", { name: new RegExp(both) }).click();
  await expect(advisor).toHaveURL(/\/offers$/);
  await expect(advisor.getByRole("button", { name: /Notifications, 1 not read/ })).toBeVisible();
  await advisor.goto("/notifications");
  await advisor.getByRole("button", { name: "Mark all as read" }).click();
  await expect(advisor.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

  // The unsubscribe link in the email asks first, then stops only announcement emails.
  const link = /href="([^"]*\/unsubscribe\?t=[^"]+)"/.exec(mail.HTML)?.[1];
  expect(link, "the announcement email has an unsubscribe link").toBeTruthy();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link!.replaceAll("&amp;", "&"));
  const { data: before } = await db.from("hub_notification_prefs").select("announcement_emails").eq("user_id", advisorId).maybeSingle();
  expect(before?.announcement_emails ?? true).toBe(true);
  await visitor.getByRole("button", { name: "Stop announcement emails" }).click();
  await expect(visitor.getByText(/You will no longer get announcement emails/)).toBeVisible();
  const { data: prefs } = await db.from("hub_notification_prefs").select("announcement_emails").eq("user_id", advisorId).single();
  expect(prefs!.announcement_emails).toBe(false);

  // The next "Hub and email" send reaches the bell but not the inbox, and the Profile switch shows it.
  const third = `After opt-out ${stamp}`;
  await compose(third, true);
  await advisor.goto("/profile");
  await expect(advisor.getByRole("switch", { name: "Email me Hub announcements" })).not.toBeChecked();
  await advisor.getByRole("button", { name: /Notifications, 1 not read/ }).click();
  await expect(advisor.getByRole("link", { name: new RegExp(third) })).toBeVisible();
  await staff.waitForTimeout(4000);
  expect((await mailTo(email)).filter((m) => m.Subject.includes(third))).toHaveLength(0);

  await Promise.all([advisor.context().close(), staff.context().close(), visitor.context().close()]);
});
