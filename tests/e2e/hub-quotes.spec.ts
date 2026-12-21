import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, PASSWORD, signIn, uniqueEmail } from "./helpers";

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
const OFFER = "green-season-arenal";

type Mail = { ID: string; Subject: string; To: { Address: string }[] };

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
    .poll(async () => (found = (await mailTo(email)).find((m) => subject.test(m.Subject)))?.ID ?? null, { timeout: 30_000, message: `email to ${email} matching ${subject}` })
    .not.toBeNull();
  return { ...found!, ...(await mailBody(found!.ID)) };
}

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
test.afterAll(async () => {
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
  await advisor.getByLabel("Budget per person, in US dollars").fill("2500");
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
  await expect(staff.getByText("Zoho CRM is not connected on this site")).toBeVisible();

  // The list in Admin: found by the advisor's name, and the whole row opens the request.
  await staff.goto("/admin/quotes?q=" + encodeURIComponent("no such trip anywhere"));
  await expect(staff.getByText("No request matches")).toBeVisible();
  await staff.getByLabel("Search quotes").fill("Quinn Quote");
  await staff.getByRole("button", { name: "Search" }).click();
  await expect(staff).toHaveURL(/q=Quinn/);
  const row = staff.getByRole("row").filter({ hasText: "Miller family, spring break" }).first();
  await row.getByRole("cell").nth(2).click();
  await expect(staff).toHaveURL(new RegExp(`/admin/quotes/${quoteId}$`));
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
  await advisor.getByRole("button", { name: "Send", exact: true }).click();
  await expect(staff.getByRole("list", { name: "Conversation" }).getByText("Yes please, they would love that.")).toBeVisible({ timeout: 30_000 });

  // ---- The team sends the quote.
  // A PDF is the first choice; with none uploaded nothing is sent.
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
  await expect(staff.getByText("Quote ready", { exact: true }).first()).toBeVisible();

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
  await expect(staff.getByText("Changes requested", { exact: true }).first()).toBeVisible();
  await expect(staff.getByText("One room less, please.")).toBeVisible();
  await staff.getByRole("button", { name: "Paste a link" }).click();
  await staff.getByLabel("Link to the quote").fill("https://travefy.test/proposal/miller-v2");
  await staff.getByLabel("Total, in US dollars").fill("8900");
  await staff.getByRole("button", { name: "Send new version" }).click();
  await expect(staff.getByText("Quote ready", { exact: true }).first()).toBeVisible();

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
  await staff.getByLabel("Stage").selectOption("deposit_paid");
  await staff.getByRole("button", { name: "Change stage" }).click();
  await expect(staff.getByText("Deposit received", { exact: true }).first()).toBeVisible();
  const deposit = await waitForMail(email, /Deposit received/);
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
  await expect(staff.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();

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
  const mail = await waitForMail(email, new RegExp(both));
  expect(mail.To).toHaveLength(1);
  expect(mail.HTML).toContain("Green season rates are open.<br />Book by Friday.");
  expect((await mailTo(email)).filter((m) => m.Subject.includes(hubOnly))).toHaveLength(0);

  // A notification sent before is found by search and loaded back into the form, ready to send again.
  await staff.getByLabel("Search sent notifications").fill(hubOnly);
  await staff.getByRole("button", { name: "Search" }).click();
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
