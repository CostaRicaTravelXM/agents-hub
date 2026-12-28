import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { MAILPIT, PASSWORD, holdMinutes, openRow, signIn, uniqueEmail } from "./helpers";

/**
 * Phase C, second part: the optional details on the request form (kind of
 * trip, nights, arrival airport, children's ages, rooming, activity level,
 * flights in the budget) and people in copy on a request (their own emails, a
 * link that only reads, one-click stop, removal).
 *
 * Runs with Zoho off (the first test stops the file otherwise). Everything made
 * here is removed at the end.
 */

const ADMIN = "admin@travelxm.test";
const SHOTS = process.env.PHASE_C2_SHOTS ?? "";

type Mail = { ID: string; Subject: string; /** The first words of the text. Every email of a request has the same subject, so its news is here. */ Snippet: string; Created: string };

async function mailTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}
const seen = new Set<string>();
/** Waits for an email to this address that was not seen before, and returns it with its body. */
async function nextMail(email: string, subject: RegExp) {
  let found: Mail | undefined;
  await expect
    .poll(async () => (found = (await mailTo(email)).find((m) => subject.test(`${m.Subject} ${m.Snippet}`) && !seen.has(m.ID)))?.ID ?? null, { timeout: 40_000, message: `a new email to ${email} matching ${subject}` })
    .not.toBeNull();
  seen.add(found!.ID);
  const body = (await (await fetch(`${MAILPIT}/message/${found!.ID}`)).json()) as { HTML: string; Text: string };
  return { ...found!, ...body };
}
const linkIn = (html: string) => {
  const m = /href="(https?:\/\/[^"]+\/q\/[A-Za-z0-9_-]{43})"/.exec(html);
  expect(m, "the email has a /q/ link").not.toBeNull();
  return new URL(m![1]).pathname;
};
const stopLinkIn = (html: string) => {
  const m = /href="(https?:\/\/[^"]+\/stop-quote-emails\?t=[0-9a-f-]{36})"/.exec(html);
  expect(m, "the email has a stop link").not.toBeNull();
  const u = new URL(m![1]);
  return u.pathname + u.search;
};
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no horizontal overflow").toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
async function session(browser: Browser, email: string, width = 1280): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await signIn(page, email);
  return page;
}
async function visitor(browser: Browser, width = 375): Promise<Page> {
  return (await browser.newContext({ viewport: { width, height: 800 } })).newPage();
}
const cronSecret = () => process.env.CRON_SECRET ?? /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";

test.describe.configure({ mode: "serial" });

const advisorEmail = uniqueEmail("details");
const owner = uniqueEmail("copy.owner"); // added by the advisor
const rep = uniqueEmail("copy.rep"); // added by the team
const byEmailAdvisor = uniqueEmail("details.byemail");
const assistant = uniqueEmail("copy.assistant"); // in copy from the team's new-request screen
const everyone = [advisorEmail, owner, rep, byEmailAdvisor, assistant];
const state: { advisorId?: string; quote?: number; ownerLink?: string; repLink?: string; ownerStop?: string } = {};

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test.beforeAll(async () => {
  // What the team sends leaves at once here; waiting and undoing are in hub-quote-hold.spec.ts.
  await holdMinutes(0);
  const db = adminClient();
  await db.from("hub_rate_hits").delete().like("bucket", "quote-%");
  const { data, error } = await db.auth.admin.createUser({ email: advisorEmail, password: PASSWORD, email_confirm: true, user_metadata: { first_name: "Dana", last_name: "Details", company: "Details Test Travel", hub_signup: "true" } });
  if (error) throw error;
  state.advisorId = data.user!.id;
  const { error: saved } = await db.from("agent_verifications").upsert({ user_id: state.advisorId, status: "approved", answers: { company: "Details Test Travel" }, reviewed_at: new Date().toISOString() });
  if (saved) throw saved;
});

test.afterAll(async () => {
  await holdMinutes(5);
  const db = adminClient();
  const { data: made } = await db.from("profiles").select("id").in("email", [advisorEmail, byEmailAdvisor]);
  for (const p of made ?? []) {
    await db.from("hub_quote_requests").delete().eq("agent_id", p.id);
    await db.from("hub_email_outbox").delete().eq("user_id", p.id);
    await db.from("hub_notifications").delete().eq("user_id", p.id);
    await db.from("hub_crm_leads").delete().eq("user_id", p.id);
    await db.auth.admin.deleteUser(p.id);
  }
  await db.from("hub_email_outbox").delete().in("to_email", everyone);
  if (state.quote) await db.from("hub_email_outbox").delete().eq("payload->>href", `/admin/quotes/${state.quote}`);
  if (state.quote) await db.from("hub_notifications").delete().eq("href", `/admin/quotes/${state.quote}`);
  await db.from("hub_rate_hits").delete().like("bucket", "quote-%");
  const ids = (await Promise.all(everyone.map(mailTo))).flat().map((m) => m.ID);
  if (ids.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: ids }) });
});

test("the app under test is not connected to Zoho CRM", async ({ request }) => {
  const res = await request.get("/api/cron/quotes", { headers: { authorization: `Bearer ${cronSecret()}` } });
  expect(res.status(), "the quotes job answers").toBe(200);
  expect(await res.json()).toMatchObject({ zoho: false });
});

test("the advisor sends a request with the new details and sees them; the team sees them too", async ({ browser }) => {
  test.setTimeout(150_000);
  const phone = await session(browser, advisorEmail, 375);
  await phone.goto("/quotes/new");
  await expect(phone.getByRole("heading", { name: "Request a quote" })).toBeVisible();
  // On the advisor's form the optional section is closed, and plain to see.
  const more = phone.locator("[data-more-details]");
  await expect(more).toHaveAttribute("data-more-details", "closed");
  await expect(more.getByRole("button", { name: /A few details that speed up your quote/ })).toBeVisible();
  await expect(phone.getByLabel("What kind of trip is it?")).toBeHidden();
  await noSidewaysScroll(phone);
  await shot(phone, "1-advisor-form-375-closed");
  await more.getByRole("button", { name: /A few details that speed up your quote/ }).click();
  await expect(phone.getByLabel("What kind of trip is it?")).toBeVisible();
  await phone.getByLabel("Children under 14").fill("3");
  await phone.getByLabel("Budget per person for the whole trip, in US dollars").fill("2500");
  await expect(phone.getByLabel("Child 3")).toBeVisible();
  await noSidewaysScroll(phone);
  await shot(phone, "2-advisor-form-375-open");
  await phone.context().close();

  const advisor = await session(browser, advisorEmail);
  await advisor.goto("/quotes/new");
  await advisor.getByLabel("Trip or client name").fill("Details family, summer");
  // Nights follow the dates, and say so.
  await advisor.getByLabel("Start date").fill(day(90));
  await advisor.getByLabel("Return date").fill(day(97));
  await expect(advisor.getByLabel("Nights")).toHaveValue("7");
  await expect(advisor.locator("[data-nights-note]")).toContainText("Filled in from your dates: 7 nights");
  // A different number is a gentle note, never an error.
  await advisor.getByLabel("Nights").fill("5");
  await expect(advisor.locator("[data-nights-note]")).toContainText("Your dates make 7 nights");

  // No age boxes and no flights question until there is something to ask about.
  await expect(advisor.locator("[data-child-ages]")).toHaveCount(0);
  await expect(advisor.locator("[data-budget-flights]")).toHaveCount(0);
  await advisor.getByLabel("Children under 14").fill("2");
  await advisor.getByLabel("Child 1").fill("6");
  await advisor.getByLabel("Child 2").fill("15");
  await expect(advisor.locator("[data-child-ages]")).toContainText("A traveler of 14 or older pays the adult rate");
  await advisor.getByLabel("Budget per person for the whole trip, in US dollars").fill("2500");
  await advisor.locator("[data-budget-flights]").getByLabel("No", { exact: true }).check();

  await advisor.getByRole("button", { name: /A few details that speed up your quote/ }).click();
  await advisor.getByLabel("What kind of trip is it?").selectOption("package");
  await advisor.getByLabel("Which airport do they arrive at?").selectOption("other");
  await advisor.getByLabel("Which airport?").fill("Tamarindo (TNO)");
  await advisor.getByLabel("Who sleeps where?").fill("2 adults in one room, the 2 kids in another");
  await advisor.getByLabel(/^Moderate/).check();
  await advisor.getByLabel("Traveler’s mobile on the trip").fill("call them");
  await shot(advisor, "3-advisor-form-1280-open");

  // An age that cannot be: said in plain words, and everything typed is kept.
  await advisor.getByLabel("Child 2").fill("40");
  await advisor.getByRole("button", { name: "Send request" }).click();
  await expect(advisor.getByText("Enter each age as a number from 0 to 17.")).toBeVisible();
  await expect(advisor.getByText("Type the number with its country code, like +1 305 555 0123")).toBeVisible();
  await advisor.getByLabel("Traveler’s mobile on the trip").fill("+1 305 555 0123");
  await expect(advisor.getByLabel("Who sleeps where?")).toHaveValue("2 adults in one room, the 2 kids in another");
  await advisor.getByLabel("Child 2").fill("15");
  await advisor.getByRole("button", { name: "Send request" }).click();

  await expect(advisor).toHaveURL(/\/quotes\/\d+\?sent=1/, { timeout: 30_000 });
  state.quote = Number(/\/quotes\/(\d+)/.exec(advisor.url())![1]);
  const answers = ["Full package", "5 (the dates make 7)", "6, 15", "2 adults in one room, the 2 kids in another", "Not included in the budget", "Tamarindo (TNO)", "Moderate: a few hours on their feet most days"];
  const request = advisor.locator("section", { has: advisor.getByRole("heading", { name: "Your request" }) }).first();
  for (const a of answers) await expect(request.getByText(a, { exact: true })).toBeVisible();

  const db = adminClient();
  const { data: stored } = await db.from("hub_quote_requests").select("trip_kind, nights, arrival_airport, arrival_airport_other, children_ages, rooming, activity_level, budget_includes_flights, children").eq("id", state.quote).single();
  expect(stored).toEqual({ trip_kind: "package", nights: 5, arrival_airport: "other", arrival_airport_other: "Tamarindo (TNO)", children_ages: [6, 15], rooming: "2 adults in one room, the 2 kids in another", activity_level: "moderate", budget_includes_flights: "no", children: 2 });

  // The team reads the same answers in Admin.
  const staff = await session(browser, ADMIN);
  await staff.goto(`/admin/quotes/${state.quote}`);
  await expect(staff.getByRole("heading", { name: "Details family, summer" })).toBeVisible();
  await openRow(staff, "trip");
  for (const a of answers) await expect(staff.getByText(a, { exact: true })).toBeVisible();

  // The mobile on trip: the advisor and the team see it, and the team can change it.
  await expect(request.getByRole("link", { name: "+1 305 555 0123" })).toBeVisible();
  const trip = staff.locator('[data-row="trip"]');
  await expect(trip.getByRole("link", { name: "+1 305 555 0123" })).toHaveAttribute("href", "tel:+13055550123");
  await trip.getByRole("button", { name: "Change" }).click();
  await trip.getByLabel("Traveler’s mobile on the trip").fill("+44 20 7946 0000");
  await trip.getByRole("button", { name: "Save the mobile" }).click();
  await expect(trip.getByRole("link", { name: "+44 20 7946 0000" })).toBeVisible();

  // The email to the team's mailbox lists them. It exists only where QUOTE_STAFF_EMAILS is set for the app.
  await expect
    .poll(async () => (await db.from("hub_notifications").select("id").eq("href", `/admin/quotes/${state.quote}`)).data?.length ?? 0, { timeout: 20_000 })
    .toBeGreaterThan(0);
  const { data: teamMail } = await db.from("hub_email_outbox").select("payload").like("dedupe_key", `quote:${state.quote}:new-request:%`);
  if (teamMail?.length) {
    const details = Object.fromEntries((teamMail[0].payload as { details: [string, string][] }).details);
    expect(details).toMatchObject({ "Kind of trip": "Full package", Nights: "5 (the dates make 7)", "Children's ages": "6, 15", Rooming: "2 adults in one room, the 2 kids in another", Flights: "Not included in the budget", "Arrival airport": "Tamarindo (TNO)", "Activity level": "Moderate: a few hours on their feet most days" });
  } else {
    test.info().annotations.push({ type: "note", description: "QUOTE_STAFF_EMAILS is not set for the app under test: no email to a team mailbox was queued, so its list of details is covered by the unit tests only." });
  }
  await advisor.context().close();
  await staff.context().close();
});

test("an old request, with none of the new answers, still shows", async ({ browser }) => {
  const db = adminClient();
  const { data: old, error } = await db.from("hub_quote_requests").insert({ agent_id: state.advisorId!, client_key: crypto.randomUUID(), title: "Older request, no details", adults: 2, notes: "Some time in May." }).select("id").single();
  if (error) throw error;
  const advisor = await session(browser, advisorEmail);
  await advisor.goto(`/quotes/${old!.id}`);
  await expect(advisor.getByRole("heading", { name: "Older request, no details" })).toBeVisible();
  await expect(advisor.getByText("Some time in May.")).toBeVisible();
  for (const label of ["Kind of trip", "Nights", "Children's ages", "Rooming", "Flights", "Arrival airport", "Activity level"]) await expect(advisor.getByText(label, { exact: true })).toHaveCount(0);
  await advisor.context().close();
});

test("the advisor keeps a colleague in the loop, and the team adds another", async ({ browser }) => {
  test.setTimeout(150_000);
  const advisor = await session(browser, advisorEmail);
  await advisor.goto(`/quotes/${state.quote}`);
  const box = advisor.locator("section", { has: advisor.getByRole("heading", { name: "Keep a colleague in the loop" }) });
  await expect(box.getByText("Nobody else gets the emails about this quote yet.")).toBeVisible();

  // Refused in plain words: not an address, and the advisor's own.
  await box.getByLabel("Their email address").fill("not an address");
  await box.getByRole("button", { name: "Add to copy" }).click();
  await expect(box.getByText("That does not look like an email address.")).toBeVisible();
  await box.getByLabel("Their email address").fill(advisorEmail.toUpperCase());
  await box.getByRole("button", { name: "Add to copy" }).click();
  await expect(box.getByText("That is your own address.")).toBeVisible();

  await box.getByLabel("Their email address").fill(`  ${owner} `);
  await box.getByLabel("Their name").fill("Olive Owner");
  await box.getByRole("button", { name: "Add to copy" }).click();
  await expect(box.getByText("Olive Owner")).toBeVisible();
  await expect(box.getByText("Added by you")).toBeVisible();
  // A repeat is refused.
  await box.getByLabel("Their email address").fill(owner);
  await box.getByRole("button", { name: "Add to copy" }).click();
  await expect(box.getByText("That address is already in copy on this quote.")).toBeVisible();

  // Their first email says who added them, and that it is to read.
  const hello = await nextMail(owner, /You are in copy on a TravelXM quote/);
  expect(hello.Text).toContain("Hello Olive,");
  expect(hello.Text).toContain("Dana Details added you to their quote request with TravelXM");
  expect(hello.Text).toContain("Only Dana can accept the quote.");
  expect(hello.Text).toContain("Stop sending me emails about this quote:");
  state.ownerStop = stopLinkIn(hello.HTML);
  linkIn(hello.HTML);

  // The team adds a sales rep in Admin, and sees who added whom.
  const staff = await session(browser, ADMIN);
  await staff.goto(`/admin/quotes/${state.quote}`);
  await openRow(staff, "copy");
  const panel = staff.locator('[data-row="copy"]');
  await expect(panel.getByText("Added by the advisor")).toBeVisible();
  await panel.getByLabel("Their email address").fill(advisorEmail);
  await panel.getByRole("button", { name: "Add to copy" }).click();
  await expect(panel.getByText("That is the advisor's own address.")).toBeVisible();
  await panel.getByLabel("Their email address").fill(rep);
  await panel.getByRole("button", { name: "Add to copy" }).click();
  await expect(panel.locator("li", { hasText: rep })).toContainText(/Added by (?!the advisor)/);
  const repHello = await nextMail(rep, /You are in copy on a TravelXM quote/);
  expect(repHello.Text).toContain("The TravelXM team added you to Dana Details's quote request");

  // The advisor sees both, and that TravelXM added the second one.
  await advisor.reload();
  await expect(box.locator("li", { hasText: rep })).toContainText("Added by TravelXM");

  // Only the hash of each link is kept, one live link per person.
  const db = adminClient();
  const { data: people } = await db.from("hub_quote_colleagues").select("id, email, added_by_staff").eq("quote_id", state.quote!).order("id");
  expect(people).toMatchObject([{ email: owner, added_by_staff: false }, { email: rep, added_by_staff: true }]);
  const { data: tokens } = await db.from("hub_quote_access_tokens").select("colleague_id, revoked_at, user_id").eq("quote_id", state.quote!);
  expect(tokens).toHaveLength(2);
  expect(tokens!.every((t) => t.colleague_id !== null && t.revoked_at === null && t.user_id === state.advisorId)).toBe(true);
  await advisor.context().close();
  await staff.context().close();
});

test("a quote is attached: each person in copy gets their own email with a link that only reads", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const db = adminClient();
  // The team sends the quote (the same database function the Admin screen calls).
  const team = await userClient(ADMIN, PASSWORD);
  const { error } = await team.rpc("hub_quote_hold", { p_quote: state.quote!, p_kind: "proposal", p_args: { url: "https://travefy.test/p/details", total_price: 9800, note: "Two hotels to choose from." } });
  expect(error, "the quote was sent").toBeNull();
  await request.get("/api/cron/outbox", { headers: { authorization: `Bearer ${cronSecret()}` } });

  await nextMail(advisorEmail, /Your quote is ready/);
  const forOwner = await nextMail(owner, /The quote is ready/);
  const forRep = await nextMail(rep, /The quote is ready/);
  expect(forOwner.Text).toContain("News on Dana Details's quote request with TravelXM:");
  expect(forOwner.Text).toContain("Two hotels to choose from.");
  expect(forOwner.Text).not.toMatch(/accept it or ask for changes/);
  state.ownerLink = linkIn(forOwner.HTML);
  state.repLink = linkIn(forRep.HTML);
  expect(state.ownerLink, "each person has a link of their own").not.toBe(state.repLink);

  // On a phone, without signing in: the quote, the conversation and the request, and nothing to press.
  const page = await visitor(browser);
  await page.goto(state.ownerLink);
  await expect(page).toHaveURL(/\/quote-link$/);
  await expect(page.getByRole("heading", { level: 1, name: "Details family, summer" })).toBeVisible();
  await expect(page.locator("[data-read-only]")).toContainText("Only Dana can answer this quote.");
  await expect(page.getByText("Dana’s turn")).toBeVisible();
  await expect(page.getByText("Two hotels to choose from.")).toBeVisible();
  await expect(page.getByText("Full package", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Request changes" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open the Agents Hub" })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  // Nothing about the team or the other person in copy.
  const { data: admin } = await db.from("profiles").select("full_name").eq("email", ADMIN).single();
  const html = await page.content();
  if (admin?.full_name) expect(html).not.toContain(admin.full_name);
  expect(html).not.toContain(rep);
  expect(html, "the traveler's mobile is for the advisor and the team").not.toContain("7946");
  expect(html).not.toContain(advisorEmail);
  await noSidewaysScroll(page);
  await shot(page, "4-colleague-read-only-375");
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, "5-colleague-read-only-1280");

  // It is not a session, and no code was ever made for this link.
  await page.goto(`/quotes/${state.quote}`);
  await expect(page).toHaveURL(/\/login/);
  const { data: tokens } = await db.from("hub_quote_access_tokens").select("id").eq("quote_id", state.quote!);
  const { data: codes } = await db.from("hub_quote_access_codes").select("id").in("token_id", (tokens ?? []).map((t) => t.id));
  expect(codes).toHaveLength(0);
  const { error: refused } = await db.rpc("hub_quote_access_code_new", { p_token: tokens![0].id, p_hash: "a".repeat(64) });
  expect(refused?.message, "the database refuses a code for a link in copy").toContain("Only the advisor can answer this quote.");
  expect((await mailTo(advisorEmail)).some((m) => /is your TravelXM code/.test(m.Subject)), "the advisor was sent no code").toBe(false);
  await page.context().close();

  // Signed in as someone else entirely (here: a team member), the copy still only reads.
  const other = await session(browser, ADMIN);
  await other.goto(state.repLink);
  await expect(other.locator("[data-read-only]")).toBeVisible();
  await other.context().close();
});

test("a person in copy stops the emails with one click; a removed person's link stops working", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const db = adminClient();
  const page = await visitor(browser);
  // Opening the link changes nothing: mail scanners open links.
  await page.goto(state.ownerStop!);
  await expect(page.getByRole("heading", { name: "Emails about this quote" })).toBeVisible();
  await expect(page.getByText("You are in copy on the quote “Details family, summer”")).toBeVisible();
  await noSidewaysScroll(page);
  expect((await db.from("hub_quote_colleagues").select("removed_at").eq("email", owner).single()).data?.removed_at).toBeNull();
  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expect(page.getByText("Done. You will get no more emails about")).toBeVisible();
  expect((await db.from("hub_quote_colleagues").select("removed_by").eq("email", owner).single()).data?.removed_by).toBe("self");
  // Their link stopped with it.
  await page.goto(state.ownerLink!);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await page.context().close();

  // The advisor no longer sees them, and cannot put them back.
  const advisor = await session(browser, advisorEmail);
  await advisor.goto(`/quotes/${state.quote}`);
  const box = advisor.locator("section", { has: advisor.getByRole("heading", { name: "Keep a colleague in the loop" }) });
  await expect(box.getByText("Olive Owner")).toHaveCount(0);
  await box.getByLabel("Their email address").fill(owner);
  await box.getByRole("button", { name: "Add to copy" }).click();
  await expect(box.getByText("This person asked us to stop emails about this quote")).toBeVisible();
  await advisor.context().close();

  // The team removes the sales rep: that link stops at once.
  const staff = await session(browser, ADMIN);
  await staff.goto(`/admin/quotes/${state.quote}`);
  await openRow(staff, "copy");
  const panel = staff.locator('[data-row="copy"]');
  await panel.getByRole("button", { name: `Remove ${rep} from copy` }).click();
  await expect(panel.getByText("Nobody is in copy on this request.")).toBeVisible();
  const gone = await visitor(browser);
  await gone.goto(state.repLink!);
  await expect(gone.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  // Taken out by the team, they can still say it themselves, and that is what is kept.
  const { data: removed } = await db.from("hub_quote_colleagues").select("stop_token").eq("email", rep).single();
  await gone.goto(`/stop-quote-emails?t=${removed!.stop_token}`);
  await expect(gone.getByText("You were taken out of copy on the quote")).toBeVisible();
  await gone.getByRole("button", { name: "Stop these emails" }).click();
  await expect(gone.getByText("Done. You will get no more emails about")).toBeVisible();
  expect((await db.from("hub_quote_colleagues").select("removed_by").eq("email", rep).single()).data?.removed_by).toBe("self");
  await gone.context().close();

  // News after that goes to the advisor only.
  await staff.getByPlaceholder("Write your message").fill("The second hotel has a pool for the kids.");
  await staff.getByRole("button", { name: "Send", exact: true }).click();
  await nextMail(advisorEmail, /TravelXM replied/);
  await request.get("/api/cron/outbox", { headers: { authorization: `Bearer ${cronSecret()}` } });
  expect((await mailTo(owner)).some((m) => /replied/.test(m.Snippet))).toBe(false);
  expect((await mailTo(rep)).some((m) => /replied/.test(m.Snippet))).toBe(false);
  const { data: waiting } = await db.from("hub_email_outbox").select("id").in("to_email", [owner, rep]).eq("status", "pending");
  expect(waiting).toHaveLength(0);
  await staff.context().close();
});

test("the team's new-request screen: details open, and people in copy from the start", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await session(browser, ADMIN);
  await page.goto("/admin/quotes/new");
  await page.getByLabel("The advisor’s email address").fill(byEmailAdvisor);
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.locator("[data-lookup]")).toHaveAttribute("data-lookup", "none");
  await page.getByLabel("First name").fill("Enzo");
  await page.getByLabel("Last name").fill("Email");
  await page.getByLabel("Trip or client name").fill("Email family, villa week");
  await page.getByLabel("Anything else we should know").fill("Some time in July.");
  // For the team the optional section is open from the start.
  await expect(page.locator("[data-more-details]")).toHaveAttribute("data-more-details", "open");
  await page.getByLabel("What kind of trip is it?").selectOption("villa");
  await page.getByLabel("Which airport do they arrive at?").selectOption("LIR");
  await page.getByLabel(/^Easy/).check();

  await page.getByRole("button", { name: "Add a person in copy" }).click();
  // The advisor's own address is refused before anything is saved.
  await page.getByLabel("Email of person 1").fill(byEmailAdvisor);
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("That is the advisor's own address.")).toBeVisible();
  const db = adminClient();
  expect((await db.from("profiles").select("id").eq("email", byEmailAdvisor)).data).toHaveLength(0);
  await page.getByLabel("Email of person 1").fill(assistant);
  await page.getByLabel("Name of person 1").fill("Asa Assistant");
  await page.setViewportSize({ width: 375, height: 800 });
  await noSidewaysScroll(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("The request was created")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/In copy:/)).toContainText(assistant);

  const mail = await nextMail(assistant, /You are in copy on a TravelXM quote/);
  expect(mail.Text).toContain("Hello Asa,");
  expect(mail.Text).toContain("The TravelXM team added you to Enzo Email's quote request");
  await nextMail(byEmailAdvisor, /We are working on your quote/);

  // The link of the person in copy and the advisor's own link live side by side.
  const copy = await visitor(browser);
  await copy.goto(linkIn(mail.HTML));
  await expect(copy.getByRole("heading", { level: 1, name: "Email family, villa week" })).toBeVisible();
  await expect(copy.locator("[data-read-only]")).toContainText("Only Enzo can answer this quote.");
  await expect(copy.getByText("A house or villa", { exact: true })).toBeVisible();
  await expect(copy.getByText("Liberia (LIR)", { exact: true })).toBeVisible();
  await noSidewaysScroll(copy);
  await copy.context().close();
  const { data: profile } = await db.from("profiles").select("id").eq("email", byEmailAdvisor).single();
  const { data: tokens } = await db.from("hub_quote_access_tokens").select("colleague_id, revoked_at").eq("user_id", profile!.id);
  expect(tokens!.filter((t) => t.revoked_at === null).map((t) => t.colleague_id === null).sort()).toEqual([false, true]);
  await page.context().close();
});
