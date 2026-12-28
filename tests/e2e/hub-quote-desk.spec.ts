import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { MAILPIT, PASSWORD, costaRicaDay, holdMinutes, openRow, signIn, uniqueEmail } from "./helpers";

/**
 * The quotes desk (Phase B): the morning email to the shared mailboxes, an
 * owner per request, and the team's private notes, which an advisor must
 * never see: not on their page, and not behind the link in an email.
 *
 * Runs with Zoho off (the first test stops the file otherwise). Requests are
 * made for the demo advisor in every state the email lists, and removed at the
 * end with their emails; the settings and today's record are put back.
 */

const ADMIN = "admin@travelxm.test";
const ADVISOR = "agent@travelxm.test";
const SHOTS = process.env.PHASE_B1_SHOTS ?? "";
const TAG = `B1 ${Date.now().toString(36)}`;
const title = (name: string) => `${TAG} ${name}`;
const NOTE = `Private note ${TAG}: the client's ceiling is 9,000`;
const COLLEAGUE = uniqueEmail("b1.desk");
const TODAY = costaRicaDay(0);
/** Costa Rica's weekday: the email is never sent on Saturday (6) or Sunday (0). */
const WEEKEND = [0, 6].includes(new Date(`${TODAY}T12:00:00Z`).getUTCDay());

type Mail = { ID: string; Subject: string; /** The first words of the text. Every email of a request has the same subject, so its news is here. */ Snippet: string };
async function mailTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}
const mailBody = async (id: string) => (await (await fetch(`${MAILPIT}/message/${id}`)).json()) as { HTML: string; Text: string };

type Kind = "first" | "replied" | "expiring" | "payment" | "followUp" | "link";
const state: { ids: Partial<Record<Kind, number>>; colleagueId?: string; adminId?: string; mailbox?: string; settings?: { digest_enabled: boolean; digest_hour: number } | null; run?: Record<string, unknown> | null } = { ids: {} };
const mailBefore = new Set<string>();
const id = (k: Kind) => state.ids[k]!;
const allIds = () => Object.values(state.ids).filter((n): n is number => Boolean(n));
const cronSecret = () => process.env.CRON_SECRET ?? /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";
const cron = { headers: { authorization: `Bearer ${cronSecret()}` } };

const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};
async function as(browser: Browser, email: string, width = 1440): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await signIn(page, email);
  return page;
}
const digestRows = async () => (await adminClient().from("hub_email_outbox").select("id, to_email, status, subject, kind").like("dedupe_key", `quote-digest:${TODAY}:%`)).data ?? [];
/** Today is open again: no record of a run, nothing of it in the queue. */
async function openToday() {
  await adminClient().from("hub_email_outbox").delete().like("dedupe_key", `quote-digest:${TODAY}:%`);
  await adminClient().from("hub_quote_digest_runs").delete().eq("day", TODAY);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const db = adminClient();
  const advisor = await userClient(ADVISOR, PASSWORD);
  const make = async (name: string) => {
    const { data, error } = await advisor.rpc("create_hub_quote", { p: { title: title(name), adults: 2 }, p_client_key: randomUUID() });
    if (error) throw new Error(`Could not create the request "${name}": ${error.message}`);
    return (data as { id: number }).id;
  };
  const must = async (what: string, q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q;
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  // One request per list of the email. Set up with the server's own access, so none of them gets an owner.
  state.ids.first = await make("First answer trip");
  await must("first", db.from("hub_quote_requests").update({ waiting_since: new Date(Date.now() - 3 * 86_400_000).toISOString() }).eq("id", id("first")));
  state.ids.replied = await make("Replied trip");
  await must("replied", db.from("hub_quote_requests").update({ first_answered_at: new Date().toISOString() }).eq("id", id("replied")));
  state.ids.expiring = await make("Expiring trip");
  await must("proposal", db.from("hub_quote_proposals").insert({ quote_id: id("expiring"), version: 1, provider: "link", url: "https://example.com/quote", valid_until: costaRicaDay(2) }));
  await must("expiring", db.from("hub_quote_requests").update({ status: "quoted", staff_unread: false, first_answered_at: new Date().toISOString() }).eq("id", id("expiring")));
  state.ids.payment = await make("Payment trip");
  await must("payment", db.from("hub_quote_requests").update({ status: "accepted", staff_unread: false, first_answered_at: new Date().toISOString() }).eq("id", id("payment")));
  await must("after", db.from("hub_quote_after").insert({ quote_id: id("payment"), deposit_amount: 500, deposit_due: costaRicaDay(1) }));
  state.ids.followUp = await make("Follow up trip");
  await must("follow up", db.from("hub_quote_requests").update({ status: "lost", close_kind: "not_now", staff_unread: false, first_answered_at: new Date().toISOString() }).eq("id", id("followUp")));
  await must("follow up day", db.from("hub_quote_closing").upsert({ quote_id: id("followUp"), follow_up_on: TODAY }));
  // As the team makes them for an advisor who wrote by email: its emails carry a link.
  state.ids.link = await make("Link trip");
  await must("link", db.from("hub_quote_requests").update({ staff_created: true, staff_unread: false, first_answered_at: new Date().toISOString() }).eq("id", id("link")));
  await db.from("hub_rate_hits").delete().like("bucket", "quote-link%");

  // A colleague on the desk to give a request to.
  const { data: made, error } = await db.auth.admin.createUser({ email: COLLEAGUE, password: PASSWORD, email_confirm: true, user_metadata: { first_name: "Dana", last_name: `Desk ${TAG}` } });
  if (error || !made.user) throw new Error(`Could not create the colleague: ${error?.message}`);
  state.colleagueId = made.user.id;
  await must("colleague", db.from("profiles").update({ role: "admin" }).eq("id", made.user.id));
  state.adminId = (await db.from("profiles").select("id").eq("email", ADMIN).single()).data!.id;

  // What was there before: put back at the end.
  state.settings = (await db.from("hub_quote_desk_settings").select("digest_enabled, digest_hour").maybeSingle()).data;
  state.run = (await db.from("hub_quote_digest_runs").select("*").eq("day", TODAY).maybeSingle()).data;
  for (const m of [...(await mailTo(ADVISOR)), ...(await mailTo(ADMIN))]) mailBefore.add(m.ID);
  // What the team sends leaves at once here; waiting and undoing are in hub-quote-hold.spec.ts.
  await holdMinutes(0);
});

test.afterAll(async () => {
  await holdMinutes(5);
  const db = adminClient();
  for (const q of allIds()) {
    await db.from("hub_email_outbox").delete().eq("payload->>href", `/quotes/${q}`);
    await db.from("hub_email_outbox").delete().eq("payload->>href", `/admin/quotes/${q}`);
    await db.from("hub_notifications").delete().eq("href", `/quotes/${q}`);
    await db.from("hub_notifications").delete().eq("href", `/admin/quotes/${q}`);
  }
  // The day's record and settings as they were. Only this file's digest emails are removed.
  if (!state.run) await openToday();
  await db.from("hub_email_outbox").delete().like("subject", "Test · Quotes today%").eq("to_email", ADMIN);
  if (state.settings) await db.from("hub_quote_desk_settings").upsert({ id: true, ...state.settings }, { onConflict: "id" });
  else await db.from("hub_quote_desk_settings").delete().eq("id", true);
  await db.from("hub_rate_hits").delete().like("bucket", "quote-link%");
  const mine = [...(await mailTo(ADVISOR)), ...(await mailTo(ADMIN))].filter((m) => !mailBefore.has(m.ID));
  const desk = state.mailbox ? (await mailTo(state.mailbox)).filter((m) => !mailBefore.has(m.ID) && (m.Subject.startsWith("Quotes today") || m.Subject.includes(TAG))) : [];
  const mails = [...mine, ...desk].map((m) => m.ID);
  if (mails.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: mails }) });
  if (allIds().length) await db.from("hub_quote_requests").delete().in("id", allIds());
  if (state.colleagueId) await db.auth.admin.deleteUser(state.colleagueId);
  const { count } = await db.from("hub_quote_requests").select("id", { count: "exact", head: true }).like("title", `${TAG}%`);
  expect(count, "nothing made by this file is left").toBe(0);
  const { count: notes } = await db.from("hub_quote_staff_notes").select("id", { count: "exact", head: true }).like("body", `%${TAG}%`);
  expect(notes, "no note of this file is left").toBe(0);
});

test("the app under test is not connected to Zoho CRM", async ({ request }) => {
  const res = await request.get("/api/cron/quotes", cron);
  expect(res.status(), "the quotes job answers").toBe(200);
  expect(await res.json()).toMatchObject({ zoho: false });
});

test("the morning email job only answers Vercel Cron", async ({ request }) => {
  expect((await request.get("/api/cron/quote-digest")).status()).toBe(401);
  expect((await request.get("/api/cron/quote-digest", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("switched off, the job sends nothing", async ({ request }) => {
  const db = adminClient();
  await openToday();
  await db.from("hub_quote_desk_settings").upsert({ id: true, digest_enabled: false, digest_hour: 0 }, { onConflict: "id" });
  const res = await request.get("/api/cron/quote-digest", cron);
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ outcome: "skipped", reason: "off" });
  expect(await digestRows()).toHaveLength(0);
});

test("before its hour, the job waits", async ({ request }) => {
  const hourNow = new Date(Date.now() - 6 * 3_600_000).getUTCHours();
  test.skip(WEEKEND || hourNow === 23, "needs a working day with an hour still to come");
  await adminClient().from("hub_quote_desk_settings").upsert({ id: true, digest_enabled: true, digest_hour: hourNow + 1 }, { onConflict: "id" });
  expect(await (await request.get("/api/cron/quote-digest", cron)).json()).toMatchObject({ outcome: "skipped", reason: "too_early" });
  expect(await digestRows()).toHaveLength(0);
});

test("on a weekend the job sends nothing", async ({ request }) => {
  test.skip(!WEEKEND, "today is a working day in Costa Rica");
  await adminClient().from("hub_quote_desk_settings").upsert({ id: true, digest_enabled: true, digest_hour: 0 }, { onConflict: "id" });
  expect(await (await request.get("/api/cron/quote-digest", cron)).json()).toMatchObject({ outcome: "skipped", reason: "weekend" });
  expect(await digestRows()).toHaveLength(0);
});

test("past its hour the job sends one email, and a second call sends none", async ({ request, browser }) => {
  test.skip(WEEKEND, "no email on Saturday or Sunday");
  const db = adminClient();
  // From midnight on, so the test does not depend on the time of day it runs.
  await db.from("hub_quote_desk_settings").upsert({ id: true, digest_enabled: true, digest_hour: 0 }, { onConflict: "id" });
  const first = await request.get("/api/cron/quote-digest", cron);
  expect(first.status()).toBe(200);
  const out = (await first.json()) as { outcome: string; day: string; recipients: number; total: number; counts: Record<string, number> };
  expect(out).toMatchObject({ outcome: "sent", reason: "due", day: TODAY });
  expect(out.recipients).toBeGreaterThan(0);
  for (const k of ["first_answer", "advisor_replied", "expiring", "payments", "follow_up"]) expect(out.counts[k], `the list ${k} has this file's request`).toBeGreaterThan(0);

  const queued = await digestRows();
  expect(queued, "one row per mailbox").toHaveLength(out.recipients);
  expect(queued.every((r) => r.kind === "system"), "a kind the daily announcement limit never holds back").toBe(true);
  const mailbox = queued[0].to_email;
  state.mailbox = mailbox;
  for (const m of await mailTo(mailbox)) if (!m.Subject.startsWith("Quotes today")) mailBefore.add(m.ID);

  // Twice more: nothing new is queued, nothing new is sent.
  for (let i = 0; i < 2; i++) expect(await (await request.get("/api/cron/quote-digest", cron)).json()).toMatchObject({ outcome: "skipped", reason: "already" });
  await request.get("/api/cron/outbox", cron);
  expect(await digestRows()).toHaveLength(out.recipients);
  const run = (await db.from("hub_quote_digest_runs").select("outcome, recipients, total").eq("day", TODAY).single()).data!;
  expect(run).toMatchObject({ outcome: "sent", recipients: out.recipients, total: out.total });

  let mails: Mail[] = [];
  await expect.poll(async () => (mails = (await mailTo(state.mailbox!)).filter((m) => m.Subject.startsWith("Quotes today:"))).length, { timeout: 30_000, message: "the email reached the mailbox" }).toBeGreaterThan(0);
  expect(mails, "once and only once").toHaveLength(1);
  expect(mails[0].Subject).toMatch(/^Quotes today: \d+ waiting for us, \d+ expiring, \d+ payments? due, \d+ to follow up$/);
  expect((await digestRows()).every((r) => r.status === "sent")).toBe(true);

  const { HTML, Text } = await mailBody(mails[0].ID);
  // Each line links to its request in Admin, under the right heading and in the order of the email.
  const at = (needle: string) => HTML.indexOf(needle);
  const order = ["Waiting for our first answer", "The advisor replied or asked for changes", "Quotes expiring in the next 3 days", "Payments due in the next 3 days", "Follow up today"].map(at);
  expect(order.every((n) => n > 0), "all five lists are there").toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  const kinds: Kind[] = ["first", "replied", "expiring", "payment", "followUp"];
  for (const [i, k] of kinds.entries()) {
    const link = at(`/admin/quotes/${id(k)}"`);
    expect(link, `${k} links to its Admin page`).toBeGreaterThan(order[i]);
    if (order[i + 1]) expect(link).toBeLessThan(order[i + 1]);
    expect(Text).toContain(`/admin/quotes/${id(k)}`);
  }
  expect(HTML).toContain(title("First answer trip"));
  expect(HTML).toContain("waiting 3 days, since ");
  expect(HTML).toContain("Deposit of $500 due tomorrow");
  expect(HTML).toContain("follow-up date is today");
  expect(HTML).toContain("Nobody yet");
  expect(HTML).not.toContain(title("Link trip"));

  // A link asks someone who is not signed in to sign in, and remembers where they were going.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/admin/quotes/${id("first")}`);
  await expect(visitor).toHaveURL(new RegExp(`/login\\?next=%2Fadmin%2Fquotes%2F${id("first")}$`));
  await visitor.context().close();

  // How it reads on a phone and on a desk.
  if (SHOTS) {
    for (const [name, width] of [["email-phone", 390], ["email-desktop", 900]] as const) {
      const view = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage();
      await view.setContent(HTML);
      expect(await view.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll").toBeLessThanOrEqual(0);
      await shot(view, name);
      await view.context().close();
    }
  }
});

test("Admin shows who gets it and what the last one held; “Send it now to me” reaches only you", async ({ browser }) => {
  test.skip(WEEKEND, "needs the email of the test before");
  const page = await as(browser, ADMIN);
  await page.goto("/admin/quotes");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Quote settings", level: 1 })).toBeVisible();
  await expect(page.getByTestId("digest-mailboxes")).toContainText(state.mailbox!);
  await expect(page.getByTestId("digest-last")).toContainText(/It listed \d+ waiting for us, \d+ expiring, \d+ payments? due, \d+ to follow up\./);
  await expect(page.getByTestId("digest-last")).toContainText("to 1 mailbox");
  await expect(page.getByRole("switch", { name: "Send the daily email" })).toBeChecked();

  const deskBefore = (await mailTo(state.mailbox!)).length;
  await page.getByRole("button", { name: "Send it now to me" }).click();
  await expect(page.getByText(`Sent to ${ADMIN}. Only you get this one.`)).toBeVisible({ timeout: 30_000 });
  let test_: Mail | undefined;
  await expect.poll(async () => (test_ = (await mailTo(ADMIN)).find((m) => m.Subject.startsWith("Test · Quotes today:") && !mailBefore.has(m.ID)))?.ID ?? null, { timeout: 30_000 }).not.toBeNull();
  const { HTML } = await mailBody(test_!.ID);
  expect(HTML).toContain("This is a test, sent only to you.");
  expect(HTML).toContain(`/admin/quotes/${id("first")}"`);
  expect((await mailTo(state.mailbox!)).length, "the mailbox got nothing more").toBe(deskBefore);
  expect(await digestRows(), "and it is not today's email").toHaveLength(1);

  // The hour and the switch are kept in the database.
  await page.getByLabel("From what time, in Costa Rica").selectOption("9");
  await expect(page.getByText("Saved. The email leaves on working days from 9:00 am, Costa Rica time.")).toBeVisible();
  await expect.poll(async () => (await adminClient().from("hub_quote_desk_settings").select("digest_hour").single()).data?.digest_hour).toBe(9);
  await shot(page, "admin-daily-email");
  await page.getByRole("switch", { name: "Send the daily email" }).click();
  await expect(page.getByText("Switched off. No daily email is sent until you switch it on again.")).toBeVisible();
  await expect(page.getByTestId("digest-next")).toHaveText("The daily email is switched off.");
  await expect.poll(async () => (await adminClient().from("hub_quote_desk_settings").select("digest_enabled").single()).data?.digest_enabled).toBe(false);
  await page.context().close();
});

test("take a request, give it to a colleague, and filter the list by owner", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id("first")}`);
  const owner = page.locator("[data-owner]");
  await expect(owner).toContainText("Nobody yet");
  // Pressing the owner and choosing is all it takes: nothing to save.
  await owner.click();
  await page.getByRole("menuitem", { name: "Take it" }).click();
  await expect(owner).toContainText("You");
  await expect(page.getByRole("button", { name: "Save owner" })).toHaveCount(0);
  await openRow(page, "notes");
  await expect(page.locator('[data-note-kind="owner"]').first()).toContainText("took this request.");

  // "Mine" has it; "Nobody yet" has the others and not this one.
  await page.goto("/admin/quotes?show=all");
  await page.getByLabel("Owner").selectOption({ label: "Mine" });
  await expect(page).toHaveURL(/owner=me/);
  const table = page.locator("table");
  await expect(table.getByRole("link", { name: title("First answer trip") })).toBeVisible();
  await expect(table.getByRole("link", { name: title("Replied trip") })).toHaveCount(0);
  await expect(table.locator("tbody tr", { hasText: title("First answer trip") }).locator("[data-owner-cell]")).toHaveText("You");
  await page.getByLabel("Owner").selectOption({ label: "Nobody yet" });
  await expect(page).toHaveURL(/owner=none/);
  await page.getByLabel("Search quotes").fill(TAG);
  await page.getByLabel("Search quotes").press("Enter");
  await expect(page).toHaveURL(/owner=none/);
  await expect(table.getByRole("link", { name: title("Replied trip") })).toBeVisible();
  await expect(table.getByRole("link", { name: title("First answer trip") })).toHaveCount(0);

  // Give it to a colleague: she is told in the bell, and the list follows.
  await page.goto(`/admin/quotes/${id("first")}`);
  await page.locator("[data-owner]").click();
  await page.getByRole("menuitem", { name: `Dana Desk ${TAG}` }).click();
  await expect(page.locator("[data-owner]")).toContainText(`Dana Desk ${TAG}`);
  await openRow(page, "notes");
  await expect(page.locator('[data-note-kind="owner"]').first()).toContainText("moved this request from");
  await expect(page.locator('[data-note-kind="owner"]').first()).toContainText("to Dana.");
  await shot(page, "admin-request-owner-given");
  const bell = (await adminClient().from("hub_notifications").select("title").eq("user_id", state.colleagueId!).eq("href", `/admin/quotes/${id("first")}`)).data ?? [];
  expect(bell.map((b) => b.title).join()).toContain("gave you a quote request");
  await page.goto(`/admin/quotes?show=all&owner=me&q=${encodeURIComponent(TAG)}`);
  await expect(page.locator("table").getByRole("link", { name: title("First answer trip") })).toHaveCount(0);
  await page.getByLabel("Owner").selectOption(state.colleagueId!);
  await expect(page.locator("table").getByRole("link", { name: title("First answer trip") })).toBeVisible();
  await expect(page.locator("table tbody tr")).toHaveCount(1);

  // The two views the email's "and more" links open.
  await page.goto(`/admin/quotes?show=expiring&q=${encodeURIComponent(TAG)}`);
  await expect(page.locator("table tbody tr")).toHaveCount(1);
  await expect(page.locator("table").getByRole("link", { name: title("Expiring trip") })).toBeVisible();
  await page.goto(`/admin/quotes?show=payments&q=${encodeURIComponent(TAG)}`);
  await expect(page.locator("table tbody tr")).toHaveCount(1);
  await expect(page.locator("table").getByRole("link", { name: title("Payment trip") })).toBeVisible();
  await page.context().close();
});

test("the first to answer a request nobody owns becomes its owner", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id("link")}`);
  await expect(page.locator("[data-owner]")).toContainText("Nobody yet");
  await page.getByLabel(/^Reply to /).fill(`Hello from the desk, ${TAG}.`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("[data-owner]")).toContainText("You");
  await openRow(page, "notes");
  await expect(page.locator('[data-note-kind="owner"]')).toContainText("answered first and became the owner.");
  const row = (await adminClient().from("hub_quote_owners").select("owner_id, how").eq("quote_id", id("link")).single()).data!;
  expect(row).toEqual({ owner_id: state.adminId, how: "answered" });
  await page.context().close();
});

test("a private note stays with the team: not on the advisor's page, not behind the email link", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id("link")}`);
  await openRow(page, "notes");
  const notes = page.locator("[data-staff-notes]");
  await expect(notes).toContainText("Only the team sees these notes.");
  await notes.getByLabel("Add a private note").fill(NOTE);
  await notes.getByRole("button", { name: "Save note" }).click();
  const saved = notes.locator('[data-note-kind="note"]', { hasText: NOTE });
  await expect(saved).toBeVisible();
  await expect(saved).toContainText("You");
  await expect(notes.getByLabel("Add a private note")).toHaveValue("");
  await shot(page, "admin-request-owner-notes");

  // Nothing was queued or rung because of the note.
  const db = adminClient();
  expect(((await db.from("hub_email_outbox").select("id").like("payload->>body", `%Private note ${TAG}%`)).data ?? []).length).toBe(0);
  expect(((await db.from("hub_notifications").select("id").like("body", `%Private note ${TAG}%`)).data ?? []).length).toBe(0);
  expect(((await db.from("hub_quote_messages").select("id").eq("quote_id", id("link")).like("body", `%Private note%`)).data ?? []).length).toBe(0);

  // The advisor, signed in: the database gives them no note and no owner, and the page shows neither.
  const advisorDb = await userClient(ADVISOR, PASSWORD);
  expect((await advisorDb.from("hub_quote_staff_notes").select("id")).data).toEqual([]);
  expect((await advisorDb.from("hub_quote_owners").select("quote_id")).data).toEqual([]);
  expect((await advisorDb.rpc("hub_quote_team")).data).toEqual([]);
  const advisor = await as(browser, ADVISOR);
  await advisor.goto(`/quotes/${id("link")}`);
  await expect(advisor.getByText(`Hello from the desk, ${TAG}.`)).toBeVisible();
  for (const text of [`Private note ${TAG}`, "9,000", "Private notes", "answered first", "owns this request", "Your contact at TravelXM"]) expect(await advisor.content(), `the advisor's page has no "${text}"`).not.toContain(text);
  await shot(advisor, "advisor-request-no-notes");
  await advisor.context().close();

  // The link in the advisor's email, opened by someone who is not signed in.
  let mail: Mail | undefined;
  await expect.poll(async () => (mail = (await mailTo(ADVISOR)).find((m) => !mailBefore.has(m.ID) && /replied to your quote request/i.test(m.Snippet)))?.ID ?? null, { timeout: 60_000, message: "the advisor is emailed the reply" }).not.toBeNull();
  const body = await mailBody(mail!.ID);
  expect(body.HTML).not.toContain(`Private note ${TAG}`);
  expect(body.Text).not.toContain(`Private note ${TAG}`);
  const m = /href="(https?:\/\/[^"]+\/q\/[A-Za-z0-9_-]{43})"/.exec(body.HTML);
  expect(m, "the email has a /q/ link").not.toBeNull();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(new URL(m![1]).pathname);
  await expect(visitor).toHaveURL(/\/quote-link$/);
  await expect(visitor.getByText(`Hello from the desk, ${TAG}.`)).toBeVisible();
  for (const text of [`Private note ${TAG}`, "9,000", "Private notes", "answered first", "owns this request"]) expect(await visitor.content(), `the link page has no "${text}"`).not.toContain(text);
  await visitor.context().close();

  // The author deletes their own note; the history of owners stays.
  await saved.getByRole("button", { name: "Delete this note" }).click();
  await page.getByRole("alertdialog", { name: "Delete this note?" }).getByRole("button", { name: "Delete note" }).click();
  await expect(notes.locator('[data-note-kind="note"]')).toHaveCount(0);
  await expect(notes.locator('[data-note-kind="owner"]')).toHaveCount(1);
  await page.context().close();
});
