import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { MAILPIT, PASSWORD, costaRicaDay, expectStage, holdMinutes, openRow, signIn, uniqueEmail } from "./helpers";

/**
 * The life of a quote after it is sent (Phase C): a quote with options, the
 * advisor choosing one, what the team records after acceptance, and closing
 * and reopening a request. A single quote must still look and work as before.
 *
 * Runs with Zoho off (the first test stops the file otherwise). The requests
 * are made for the demo advisor and removed at the end, with their emails.
 */

const ADMIN = "admin@travelxm.test";
const ADVISOR = "agent@travelxm.test";
const SHOTS = process.env.PHASE_C3_SHOTS ?? "";
const TAG = `C3 ${Date.now().toString(36)}`;
const title = (name: string) => `${TAG} ${name}`;

/** A person in copy on the request with options: they read, and never answer. */
const COLLEAGUE = uniqueEmail("c3.copy");
type Mail = { ID: string; Subject: string; /** The first words of the text. Every email of a request has the same subject, so its news is here. */ Snippet: string };
async function mailTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}
/** Waits for an email to this address with this subject and returns its /q/ link. */
async function linkMailed(email: string, subject: RegExp, fresh: (id: string) => boolean = () => true) {
  let found: Mail | undefined;
  await expect.poll(async () => (found = (await mailTo(email)).find((m) => subject.test(`${m.Subject} ${m.Snippet}`) && fresh(m.ID)))?.ID ?? null, { timeout: 60_000, message: `an email to ${email} matching ${subject}` }).not.toBeNull();
  const body = (await (await fetch(`${MAILPIT}/message/${found!.ID}`)).json()) as { HTML: string };
  const m = /href="(https?:\/\/[^"]+\/q\/[A-Za-z0-9_-]{43})"/.exec(body.HTML);
  expect(m, "the email has a /q/ link").not.toBeNull();
  return new URL(m![1]).pathname;
}

const state: { advisorId?: string; options?: number; notNow?: number; advisorCloses?: number; single?: number; byLink?: number } = {};
/** Emails to the demo advisor that were there before this file ran: they are left alone at the end. */
const mailBefore = new Set<string>();
const cronSecret = () => process.env.CRON_SECRET ?? /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";
const ids = () => [state.options, state.notNow, state.advisorCloses, state.single, state.byLink].filter((n): n is number => Boolean(n));

const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no horizontal overflow").toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};
async function as(browser: Browser, email: string, width = 1280): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await signIn(page, email);
  return page;
}
const request = async (id: number) => {
  const { data } = await adminClient().from("hub_quote_requests").select("*").eq("id", id).single();
  const { data: closing } = await adminClient().from("hub_quote_closing").select("close_reason, follow_up_on").eq("quote_id", id).maybeSingle();
  return { ...data!, close_reason: closing?.close_reason ?? null, follow_up_on: closing?.follow_up_on ?? null };
};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // What the team sends leaves at once here; waiting and undoing are in hub-quote-hold.spec.ts.
  await holdMinutes(0);
  const advisor = await userClient(ADVISOR, PASSWORD);
  const make = async (name: string) => {
    const { data, error } = await advisor.rpc("create_hub_quote", { p: { title: title(name), adults: 2 }, p_client_key: randomUUID() });
    if (error) throw new Error(`Could not create the request "${name}": ${error.message}`);
    return data as { id: number; agent_id: string };
  };
  const first = await make("Options trip");
  state.advisorId = first.agent_id;
  state.options = first.id;
  state.notNow = (await make("Quiet trip")).id;
  state.advisorCloses = (await make("Elsewhere trip")).id;
  state.single = (await make("Single trip")).id;
  // One request as the team makes them for an advisor who wrote by email: its emails carry a link.
  state.byLink = (await make("Link trip")).id;
  await adminClient().from("hub_quote_requests").update({ staff_created: true }).eq("id", state.byLink);
  await adminClient().from("hub_rate_hits").delete().like("bucket", "quote-link%");
  for (const m of await mailTo(ADVISOR)) mailBefore.add(m.ID);
  const { error } = await adminClient().from("hub_quote_colleagues").insert({ quote_id: state.options, email: COLLEAGUE, name: "Casey Copy" });
  if (error) throw new Error(`Could not put a person in copy: ${error.message}`);
});

test.afterAll(async () => {
  await holdMinutes(5);
  const db = adminClient();
  for (const id of ids()) {
    await db.from("hub_email_outbox").delete().eq("payload->>href", `/quotes/${id}`);
    await db.from("hub_email_outbox").delete().eq("payload->>href", `/admin/quotes/${id}`);
    await db.from("hub_notifications").delete().eq("href", `/quotes/${id}`);
    await db.from("hub_notifications").delete().eq("href", `/admin/quotes/${id}`);
  }
  await db.from("hub_email_outbox").delete().eq("to_email", COLLEAGUE);
  await db.from("hub_rate_hits").delete().like("bucket", "quote-link%");
  const mails = [...(await mailTo(COLLEAGUE)), ...(await mailTo(ADVISOR)).filter((m) => !mailBefore.has(m.ID))].map((m) => m.ID);
  if (mails.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: mails }) });
  if (ids().length) await db.from("hub_quote_requests").delete().in("id", ids());
  const { count } = await db.from("hub_quote_requests").select("id", { count: "exact", head: true }).like("title", `${TAG}%`);
  expect(count, "nothing made by this file is left").toBe(0);
});

test("the app under test is not connected to Zoho CRM", async ({ request: http }) => {
  const secret = /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";
  const res = await http.get("/api/cron/quotes", { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? secret}` } });
  expect(res.status(), "the quotes job answers").toBe(200);
  expect(await res.json()).toMatchObject({ zoho: false });
});

test("the team sends a quote with three options", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${state.options}`);
  // The simple case: one document, one total. More itineraries are added one by one.
  await page.getByRole("button", { name: "Send the quote" }).click();
  await expect(page.getByLabel("Total, in US dollars")).toHaveCount(1);
  await page.getByRole("button", { name: "Add another itinerary" }).click();

  // Refused in plain words until every option has a name and a document.
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Give itinerary 1 a short name." })).toBeVisible();

  await page.getByRole("button", { name: "Add another itinerary" }).click();
  const options = [
    { name: "Arenal + Guanacaste", total: "4200", note: "7 nights, private transfers" },
    { name: "Caribbean coast", total: "3900.50", note: "" },
    { name: "Osa Peninsula, all inclusive", total: "6100", note: "5 nights" },
  ];
  for (const [i, o] of options.entries()) {
    const box = page.getByRole("group", { name: `Itinerary ${i + 1}`, exact: true });
    await box.getByLabel("Name").fill(o.name);
    await box.getByLabel("Total, in US dollars").fill(o.total);
    await box.getByRole("button", { name: "Paste a link" }).click();
    await box.getByRole("textbox", { name: `Document for itinerary ${i + 1}` }).fill(`https://example.com/quotes/${i + 1}`);
    if (o.note) await box.getByLabel("One-line note").fill(o.note);
  }
  await page.getByLabel("Valid until").fill(costaRicaDay(10));
  await shot(page, "staff-options-form");
  await page.getByRole("button", { name: "Send quote" }).click();
  await expectStage(page, "quoted");

  // The team reads the options on the request, with nothing to choose.
  const list = page.getByRole("list", { name: "Options in this quote" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("button")).toHaveCount(0);
  const { data: rows } = await adminClient().from("hub_quote_proposal_options").select("name, total_price, position, proposal:hub_quote_proposals!inner(quote_id)").eq("proposal.quote_id", state.options!).order("position");
  expect(rows!.map((r) => [r.position, r.name, Number(r.total_price)])).toEqual([[1, "Arenal + Guanacaste", 4200], [2, "Caribbean coast", 3900.5], [3, "Osa Peninsula, all inclusive", 6100]]);
  expect((await request(state.options!)).status).toBe("quoted");
  // Sent with options, the quote still goes to the person in copy, as their own email.
  const { data: copies } = await adminClient().from("hub_email_outbox").select("subject, payload").eq("to_email", COLLEAGUE);
  expect(copies!.map((c) => (c.payload as { heading: string }).heading)).toEqual(["Your quote is ready"]);
  expect(copies![0].subject).toMatch(/^The quote is ready/);
  await page.context().close();
});

test("a person in copy reads the options through their own link: nothing addresses them as the advisor, nothing to press", async ({ browser }) => {
  test.setTimeout(120_000);
  const link = await linkMailed(COLLEAGUE, /The quote is ready/);
  const { data: advisor } = await adminClient().from("profiles").select("first_name").eq("id", state.advisorId!).single();
  const first = advisor!.first_name?.trim() || "The advisor";
  for (const width of [1280, 375]) {
    const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
    await page.goto(link);
    await expect(page.getByRole("heading", { level: 1, name: title("Options trip") })).toBeVisible();
    await expect(page.locator("[data-read-only]")).toContainText(`Only ${first === "The advisor" ? "the advisor" : first} can answer this quote.`);
    const cards = page.getByRole("list", { name: "Options in this quote" }).getByRole("listitem");
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(2)).toContainText("$6,100");
    // Their words: "The quote", and the third step is the advisor's by name.
    await expect(page.getByRole("heading", { name: "The quote", exact: true })).toBeVisible();
    await expect(page.getByText(`${first} accepts`).first()).toBeAttached();
    const text = await page.locator("body").innerText();
    for (const mine of ["Your quote", "You accept", "Your turn", "until you confirm"]) expect(text, `never "${mine}" for a person in copy`).not.toContain(mine);
    // Nothing to answer with.
    for (const name of [/Choose this option/, "Accept quote", "Request changes", "Cancel request", "Ask again for new dates", /Send/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await noSidewaysScroll(page);
    if (width === 1280) await shot(page, "options-in-copy-1280");
    await page.context().close();
  }
});

test("the advisor compares the options at 1280 and 375, chooses one and confirms", async ({ browser }) => {
  // Desktop: side by side.
  const page = await as(browser, ADVISOR, 1280);
  await page.goto(`/quotes/${state.options}`);
  const cards = page.getByRole("list", { name: "Options in this quote" }).getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(1)).toContainText("Caribbean coast");
  await expect(cards.nth(1)).toContainText("$3,900.50");
  await expect(cards.nth(1).getByRole("link", { name: /Open this option/ })).toHaveAttribute("href", "https://example.com/quotes/2");
  const boxes = await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y) })));
  expect(new Set(boxes.map((b) => b.y)).size, "three options side by side on a desktop").toBe(1);
  await noSidewaysScroll(page);
  // One answer for the whole quote: no plain "Accept quote", and "Request changes" stays.
  await expect(page.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Request changes" })).toBeVisible();
  await shot(page, "options-1280");

  // Phone: stacked, nothing off the side.
  const phone = await as(browser, ADVISOR, 375);
  await phone.goto(`/quotes/${state.options}`);
  const phoneCards = phone.getByRole("list", { name: "Options in this quote" }).getByRole("listitem");
  await expect(phoneCards).toHaveCount(3);
  const stacked = await phoneCards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(stacked).size, "the options are stacked on a phone").toBe(1);
  await noSidewaysScroll(phone);
  await shot(phone, "options-375");
  await phone.context().close();

  // By keyboard: the button takes focus and opens the confirm step, which repeats the name and the total.
  const choose = page.getByRole("button", { name: "Choose this option: Caribbean coast" });
  await choose.focus();
  await expect(choose).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Accept this option?" });
  await expect(dialog).toContainText("Caribbean coast");
  await expect(dialog).toContainText("$3,900.50");
  await shot(page, "options-confirm", false);
  // Going back accepts nothing.
  await dialog.getByRole("button", { name: "Go back" }).click();
  expect((await request(state.options!)).status).toBe("quoted");

  await choose.click();
  await dialog.getByRole("button", { name: "Yes, accept this option" }).click();
  await expect(page.getByText("You accepted this option")).toBeVisible();
  await expect(page.getByText(/You accepted version 1: Caribbean coast, \$3,900\.50\./)).toBeVisible();
  await expect(page.getByRole("button", { name: /Choose this option/ })).toHaveCount(0);

  const q = await request(state.options!);
  const { data: chosen } = await adminClient().from("hub_quote_proposal_options").select("name").eq("id", q.accepted_option_id!).single();
  expect([q.status, chosen!.name]).toEqual(["accepted", "Caribbean coast"]);
  // One receipt for the advisor, and a note waiting for the Booking in Zoho.
  const { data: receipt } = await adminClient().from("hub_email_outbox").select("payload").eq("user_id", state.advisorId!).eq("payload->>href", `/quotes/${state.options}`).eq("payload->>heading", "We received your acceptance");
  expect(receipt).toHaveLength(1);
  expect((receipt![0].payload as { body: string }).body).toBe("You accepted: Caribbean coast, $3,900.50. Our team will email you the payment details.");
  const { data: notes } = await adminClient().from("hub_quote_crm_notes").select("body").eq("quote_id", state.options!);
  expect(notes!.map((n) => n.body)).toContain("The advisor accepted version 1. Option chosen: Caribbean coast, $3,900.50.");
  // The receipt is the advisor's alone; the person in copy is told in their own words.
  const { data: told } = await adminClient().from("hub_email_outbox").select("payload").eq("to_email", COLLEAGUE).eq("payload->>heading", "The quote was accepted");
  expect(told).toHaveLength(1);
  expect((told![0].payload as { body: string }).body).toMatch(/ accepted: Caribbean coast, \$3,900\.50\.$/);
  const { count: wrong } = await adminClient().from("hub_email_outbox").select("id", { count: "exact", head: true }).eq("to_email", COLLEAGUE).like("payload->>body", "You accepted%");
  expect(wrong, "no \"You accepted\" to a person in copy").toBe(0);
  await page.context().close();

  // The team sees the same.
  const admin = await as(browser, ADMIN);
  await admin.goto(`/admin/quotes/${state.options}`);
  await expect(admin.getByText("Accepted by the advisor")).toBeVisible();
  await expect(admin.getByText(/accepted version 1: Caribbean coast, \$3,900\.50\./)).toBeVisible();
  await admin.context().close();
});

test("the team records the deposit and the booking number; the advisor sees the steps and gets one email", async ({ browser }) => {
  const admin = await as(browser, ADMIN);
  await admin.goto(`/admin/quotes/${state.options}`);
  // With the usual wait, two saves within minutes leave together.
  await holdMinutes(5);
  // Nothing is filled in for the team: no percentage, no default.
  await openRow(admin, "payments");
  await admin.getByRole("button", { name: "Edit payments and booking" }).click();
  for (const label of ["after-deposit-amount", "after-balance-amount", "after-deposit-due", "after-booking"]) await expect(admin.locator(`#${label}`)).toHaveValue("");
  await admin.locator("#after-deposit-amount").fill("1170");
  await admin.locator("#after-deposit-due").fill(costaRicaDay(5));
  await admin.getByRole("button", { name: "Save details" }).click();
  await expect(admin.locator('[data-after="deposit"]')).toContainText("Deposit of $1,170 due by");
  // A second save a moment later: the booking number.
  await admin.getByRole("button", { name: "Edit payments and booking" }).click();
  await expect(admin.locator("#after-deposit-amount")).toHaveValue("1170");
  await admin.locator("#after-booking").fill("TXM-2291");
  await admin.getByRole("button", { name: "Save details" }).click();
  await expect(admin.locator('[data-after="booking"]')).toContainText("Booking number TXM-2291");
  await expect(admin.locator("[data-hold-bar]")).toContainText("2 changes made.");
  await admin.getByRole("button", { name: "Send now" }).click();
  await expect(admin.locator("[data-hold-bar]")).toHaveCount(0);
  await holdMinutes(0);
  await shot(admin, "staff-after-acceptance");
  await admin.context().close();

  const { data: emails } = await adminClient().from("hub_email_outbox").select("payload").eq("user_id", state.advisorId!).eq("payload->>href", `/quotes/${state.options}`).eq("payload->>heading", "Payment and booking details for this trip");
  expect(emails, "two saves within minutes are one email").toHaveLength(1);
  // Still waiting to be sent, it carries what was saved last; once sent, it stays as it left.
  expect(JSON.stringify((emails![0].payload as { details: unknown }).details)).toContain("$1,170 due by");
  expect((await request(state.options!)).status, "amounts alone do not move the stage").toBe("accepted");

  for (const width of [1280, 375]) {
    const page = await as(browser, ADVISOR, width);
    await page.goto(`/quotes/${state.options}`);
    const block = page.getByRole("region", { name: "After you accept" });
    await expect(block).toBeVisible();
    await expect(block.locator('[data-after="deposit"]')).toContainText(/Deposit of \$1,170 due by \w+ \d+, \d{4}/);
    await expect(block.locator('[data-after="booking"]')).toContainText("Booking number TXM-2291");
    await expect(block).toContainText("Nothing is paid in the Hub. Our team will email you the payment details.");
    await expect(block).not.toContainText("%");
    await noSidewaysScroll(page);
    await block.scrollIntoViewIfNeeded();
    await shot(page, `after-you-accept-${width}`);
    // The advisor can still write to the team after accepting.
    if (width === 1280) await expect(page.getByRole("textbox").first()).toBeEditable();
    await page.context().close();
  }
});

test("the team closes a request as Not now; it leaves the open lists, comes back on its date, and reopens", async ({ browser }) => {
  const admin = await as(browser, ADMIN);
  const search = encodeURIComponent(title("Quiet trip"));
  await admin.goto(`/admin/quotes?show=open&q=${search}`);
  await expect(admin.getByText(title("Quiet trip")).locator("visible=true").first()).toBeVisible();

  await admin.goto(`/admin/quotes/${state.notNow}`);
  await admin.getByRole("button", { name: "More" }).click();
  await admin.getByRole("menuitem", { name: "Close this request" }).click();
  const dialog = admin.getByRole("dialog", { name: "Close this request" });
  // Before acceptance there is no booking to cancel.
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Close request" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose how to close it.");
  await dialog.getByRole("radio", { name: /Not now/ }).check();
  await expect(dialog.getByRole("checkbox", { name: /Tell the advisor/ }), "off by default for Not now").not.toBeChecked();
  await dialog.getByRole("button", { name: "Close request" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose the date to follow up.");
  await dialog.getByLabel("Follow up on").fill(costaRicaDay(14));
  await dialog.getByLabel("Note for the team").fill("Client waits for school dates");
  await shot(admin, "close-dialog", false);
  await dialog.getByRole("button", { name: "Close request" }).click();
  await expect(admin.locator("[data-closed-as]")).toContainText("Not now · follow up on");

  let q = await request(state.notNow!);
  expect([q.status, q.close_kind, q.follow_up_on, q.closed_from_status, q.staff_unread]).toEqual(["lost", "not_now", costaRicaDay(14), "request", false]);
  const { count: told } = await adminClient().from("hub_email_outbox").select("id", { count: "exact", head: true }).eq("user_id", state.advisorId!).eq("payload->>href", `/quotes/${state.notNow}`).like("payload->>heading", "%closed%");
  expect(told, "the advisor was not emailed").toBe(0);

  // Out of the open lists, in "Closed" with how it was closed, and not yet to follow up.
  for (const show of ["open", "unanswered", "follow_up"]) {
    await admin.goto(`/admin/quotes?show=${show}&q=${search}`);
    await expect(admin.getByText(title("Quiet trip")), `not under ${show}`).toHaveCount(0);
  }
  await admin.goto(`/admin/quotes?show=shut&q=${search}`);
  await expect(admin.getByText(title("Quiet trip")).locator("visible=true").first()).toBeVisible();
  await expect(admin.getByText(/Not now · follow up on/).locator("visible=true").first()).toBeVisible();
  await noSidewaysScroll(admin);

  // The follow-up day arrives.
  await adminClient().from("hub_quote_closing").update({ follow_up_on: costaRicaDay(0) }).eq("quote_id", state.notNow!);
  await admin.goto(`/admin/quotes?show=follow_up&q=${search}`);
  await expect(admin.getByText(title("Quiet trip")).locator("visible=true").first()).toBeVisible();
  await expect(admin.getByText(/Follow up today · Not now/).locator("visible=true").first()).toBeVisible();
  await expect(admin.getByRole("link", { name: /Follow up today \(\d+\)/ })).toBeVisible();
  await shot(admin, "follow-up-today");

  // Reopen: back where it was, with a line in the conversation.
  await admin.goto(`/admin/quotes/${state.notNow}`);
  await admin.getByRole("button", { name: "Reopen this request" }).click();
  await admin.getByRole("dialog", { name: "Reopen this request" }).getByRole("button", { name: "Reopen this request" }).click();
  await expectStage(admin, "request");
  await admin.getByRole("button", { name: /Show history/ }).click();
  await expect(admin.getByText(/Reopened by TravelXM on /)).toBeVisible();
  q = await request(state.notNow!);
  expect([q.status, q.close_kind, q.follow_up_on, q.closed_at]).toEqual(["request", null, null, null]);
  await admin.goto(`/admin/quotes?show=open&q=${search}`);
  await expect(admin.getByText(title("Quiet trip")).locator("visible=true").first()).toBeVisible();
  await admin.context().close();
});

test("the advisor closes their own request with a reason, on a phone, and can ask again", async ({ browser }) => {
  const page = await as(browser, ADVISOR, 375);
  await page.goto(`/quotes/${state.advisorCloses}`);
  await page.getByRole("button", { name: "Cancel request" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel this request?" });
  await expect(dialog.getByRole("radio")).toHaveCount(3);
  await noSidewaysScroll(page);
  await dialog.getByRole("radio", { name: "We booked elsewhere" }).check();
  await shot(page, "advisor-close-375", false);
  await dialog.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("You closed this request.")).toBeVisible();

  let q = await request(state.advisorCloses!);
  expect([q.status, q.close_kind, q.close_reason]).toEqual(["cancelled", "advisor", "chose_other"]);

  // The team sees why, under "Closed".
  const admin = await as(browser, ADMIN);
  await admin.goto(`/admin/quotes?show=shut&q=${encodeURIComponent(title("Elsewhere trip"))}`);
  await expect(admin.getByText("Closed by the advisor · Chose another company").locator("visible=true").first()).toBeVisible();
  await admin.context().close();

  // "Ask again for new dates" hands it back to the team, history kept.
  await page.getByRole("button", { name: "Ask again for new dates" }).click();
  const again = page.getByRole("dialog", { name: "Ask again for this trip?" });
  await again.getByLabel(/What has changed\?/).fill("They can travel in June now.");
  await again.getByRole("button", { name: "Ask again for new dates" }).click();
  await expect(page.getByText("Sent. Our team is on it again.")).toBeVisible();
  await expect(page.getByText(/Reopened by .+ on /)).toBeVisible();
  await expect(page.getByText("They can travel in June now.")).toBeVisible();
  q = await request(state.advisorCloses!);
  expect([q.status, q.close_kind, q.staff_unread]).toEqual(["request", null, true]);
  await page.context().close();
});

test("from the email link: the options show, and the chosen one goes through the 6-digit code", async ({ browser, request: http }) => {
  test.setTimeout(150_000);
  // Two options in one shared document, sent by the team.
  const team = await userClient(ADMIN, PASSWORD);
  const { error } = await team.rpc("hub_quote_hold", {
    p_quote: state.byLink!,
    p_kind: "options",
    p_args: { options: [{ name: "Pacific week", total_price: 5200 }, { name: "Two coasts", total_price: 7350, note: "10 nights" }], shared: { url: "https://example.com/quotes/both" } },
  });
  expect(error, "the team sends two options in one document").toBeNull();
  await http.get("/api/cron/outbox", { headers: { authorization: `Bearer ${cronSecret()}` } });
  const link = await linkMailed(ADVISOR, new RegExp(`#${state.byLink}\\b.*Your quote is ready`), (id) => !mailBefore.has(id));

  // Read mode, on a phone, not signed in.
  const page = await (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: title("Link trip") })).toBeVisible();
  const cards = page.getByRole("list", { name: "Options in this quote" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole("link", { name: /Open the quote with all options/ })).toHaveAttribute("href", "https://example.com/quotes/both");
  await expect(page.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Request changes" })).toBeVisible();
  await noSidewaysScroll(page);
  await shot(page, "link-options-375");

  await page.getByRole("button", { name: "Choose this option: Two coasts" }).click();
  const confirm = page.getByRole("dialog", { name: "Accept this option?" });
  await expect(confirm).toContainText("Two coasts");
  await expect(confirm).toContainText("$7,350");
  await confirm.getByRole("button", { name: "Yes, accept this option" }).click();
  // The code step names what is being confirmed; nothing is accepted before the code.
  const code = page.getByRole("dialog", { name: "Check your email" });
  await expect(code).toBeVisible({ timeout: 30_000 });
  await expect(code).toContainText("accept Two coasts, $7,350");
  expect((await request(state.byLink!)).status).toBe("quoted");
  await shot(page, "link-code-step-375", false);
  let codeMail: Mail | undefined;
  await expect.poll(async () => (codeMail = (await mailTo(ADVISOR)).find((m) => /is your TravelXM code/.test(m.Subject) && !mailBefore.has(m.ID)))?.ID ?? null, { timeout: 60_000 }).not.toBeNull();
  const digits = /^(\d{6}) /.exec(codeMail!.Subject)![1];
  await code.getByLabel("6-digit code").fill(digits);
  await code.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`/quotes/${state.byLink}\\?confirmed=1`), { timeout: 30_000 });
  await expect(page.getByText(/You accepted version 1: Two coasts, \$7,350\./)).toBeVisible();

  const q = await request(state.byLink!);
  const { data: chosen } = await adminClient().from("hub_quote_proposal_options").select("name").eq("id", q.accepted_option_id!).single();
  expect([q.status, chosen!.name]).toEqual(["accepted", "Two coasts"]);
  // The receipt asks for no new link, so the link in the email still opens the request.
  const { data: receipt } = await adminClient().from("hub_email_outbox").select("payload").eq("user_id", state.advisorId!).like("dedupe_key", `quote:${state.byLink}:accepted:%`);
  expect(receipt).toHaveLength(1);
  expect(receipt![0].payload).not.toHaveProperty("quote_access");
  await http.get("/api/cron/outbox", { headers: { authorization: `Bearer ${cronSecret()}` } });
  const again = await (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  await again.goto(link);
  await expect(again.getByRole("heading", { level: 1, name: title("Link trip") })).toBeVisible();
  await expect(again.getByText("You accepted this option")).toBeVisible();
  await expect(again.getByRole("region", { name: "After you accept" })).toContainText("Our team will email you the payment details");
  await again.context().close();
  await page.context().close();
});

test("a quote with one option still looks and works as before; once accepted it closes only as a cancelled booking", async ({ browser }) => {
  const admin = await as(browser, ADMIN);
  await admin.goto(`/admin/quotes/${state.single}`);
  await admin.getByRole("button", { name: "Send the quote" }).click();
  await admin.getByRole("button", { name: "Paste a link" }).click();
  await admin.getByLabel("Link to the quote").fill("https://example.com/quotes/single");
  await admin.getByLabel("Total, in US dollars").fill("6400");
  await admin.getByRole("button", { name: "Send quote" }).click();
  await expectStage(admin, "quoted");
  const { count: optionRows } = await adminClient().from("hub_quote_proposal_options").select("id, proposal:hub_quote_proposals!inner(quote_id)", { count: "exact", head: true }).eq("proposal.quote_id", state.single!);
  expect(optionRows, "a single quote has no option rows").toBe(0);

  const page = await as(browser, ADVISOR);
  await page.goto(`/quotes/${state.single}`);
  await expect(page.getByRole("list", { name: "Options in this quote" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Choose this option/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Open the quote/ }).first()).toHaveAttribute("href", "https://example.com/quotes/single");
  await expect(page.getByText("$6,400").locator("visible=true").first()).toBeVisible();
  await shot(page, "single-quote-1280");
  await page.getByRole("button", { name: "Accept quote" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Accept quote" }).click();
  await expect(page.getByText(/You accepted version 1, \$6,400\./)).toBeVisible();
  const q = await request(state.single!);
  expect([q.status, q.accepted_option_id]).toEqual(["accepted", null]);
  await page.context().close();

  // Accepted: the stage list no longer offers Closed or Cancelled, and closing asks for the booking to be cancelled.
  await admin.reload();
  await admin.getByRole("button", { name: "More" }).click();
  await admin.getByRole("menuitem", { name: "Close this request" }).click();
  const dialog = admin.getByRole("dialog", { name: "Close this request" });
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await expect(dialog.getByRole("radio", { name: /The booking was cancelled/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Tell the advisor/ }), "on by default for a cancelled booking").toBeChecked();
  await dialog.getByLabel("Reason").selectOption("client_cancelled");
  await dialog.getByRole("button", { name: "Close request" }).click();
  await expect(admin.locator("[data-closed-as]")).toContainText("The booking was cancelled");
  const closed = await request(state.single!);
  expect([closed.status, closed.close_kind, closed.close_reason, closed.closed_from_status]).toEqual(["cancelled", "booking_cancelled", "client_cancelled", "accepted"]);
  const { data: polite } = await adminClient().from("hub_email_outbox").select("payload").eq("user_id", state.advisorId!).eq("payload->>href", `/quotes/${state.single}`).like("payload->>heading", "%booking%cancelled%");
  expect(polite, "with Tell the advisor ticked, one polite email").toHaveLength(1);
  await admin.context().close();
});
