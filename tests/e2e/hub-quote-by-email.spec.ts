import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, PASSWORD, holdMinutes, openRow, signIn, uniqueEmail, openFold } from "./helpers";

/**
 * A quote request the team starts for an advisor who wrote by email (Phase C):
 * the lookup, creating it with and without a quote, the one email with its
 * link, the page behind the link, the 6-digit code, reply and accept, expiry,
 * "Send the email again", second addresses and "Verify now".
 *
 * Runs with Zoho off (the first test stops the file otherwise), so "found in
 * Zoho only" is covered in tests/unit/quote-by-email.test.ts with a stand-in.
 * Everything made here is removed at the end.
 */

const ADMIN = "admin@travelxm.test";
const OTHER_ADVISOR = "agent@travelxm.test";
const SHOTS = process.env.PHASE_C_SHOTS ?? "";

type Mail = { ID: string; Subject: string; /** The first words of the text. Every email of a request has the same subject, so its news is here. */ Snippet: string; Created: string };

async function mailTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}
/** Waits for an email to this address that was not seen before, newest first, and returns it with its body. */
const seen = new Set<string>();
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
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no horizontal overflow").toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

async function staff(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, ADMIN);
  return page;
}
/** A visitor who is not signed in, on a phone-sized screen. */
async function visitor(browser: Browser, width = 375): Promise<Page> {
  return (await browser.newContext({ viewport: { width, height: 800 } })).newPage();
}
async function lookUp(page: Page, email: string) {
  await page.goto("/admin/quotes/new");
  await page.getByLabel("The advisor’s email address").fill(email);
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.locator("[data-lookup]")).toBeVisible();
  return page.locator("[data-lookup]");
}
/** Types the code from the newest "is your TravelXM code" email into the open dialog. */
async function confirmWithCode(page: Page, email: string, opts: { wrongFirst?: boolean } = {}) {
  const dialog = page.getByRole("dialog", { name: "Check your email" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(`To keep your account safe, we sent a 6-digit code to ${email[0]}•••@e2e.test`);
  const mail = await nextMail(email, /is your TravelXM code/);
  const code = /^(\d{6}) /.exec(mail.Subject)![1];
  if (opts.wrongFirst) {
    const wrong = code === "000000" ? "111111" : "000000";
    await dialog.getByLabel("6-digit code").fill(wrong);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByText("That code is not right.")).toBeVisible();
  }
  await dialog.getByLabel("6-digit code").fill(`${code.slice(0, 3)} ${code.slice(3)}`);
  await dialog.getByRole("button", { name: "Continue" }).click();
}

test.describe.configure({ mode: "serial" });

// One new person for the whole file, typed the way it gets pasted from an email.
const email = uniqueEmail("byemail");
const typedEmail = `  ${email.replace("byemail", "ByEmail")} `;
const secondEmail = uniqueEmail("byemail.home");
const state: { userId?: string; q1?: number; q2?: number; link1?: string; link2?: string } = {};

test.beforeAll(async () => {
  // What the team sends leaves at once here; waiting and undoing are in hub-quote-hold.spec.ts.
  await holdMinutes(0);
  // Earlier runs from this machine must not count against this one.
  await adminClient().from("hub_rate_hits").delete().like("bucket", "quote-link%");
});

test.afterAll(async () => {
  await holdMinutes(5);
  const db = adminClient();
  const { data: made } = await db.from("profiles").select("id").in("email", [email, secondEmail]);
  for (const p of made ?? []) {
    await db.from("hub_quote_requests").delete().eq("agent_id", p.id);
    await db.from("hub_email_outbox").delete().eq("user_id", p.id);
    await db.from("hub_notifications").delete().eq("user_id", p.id);
    await db.from("hub_crm_leads").delete().eq("user_id", p.id);
    await db.auth.admin.deleteUser(p.id);
  }
  await db.from("hub_email_outbox").delete().in("to_email", [email, secondEmail]);
  await db.from("hub_rate_hits").delete().like("bucket", "quote-link%");
  const ids = [...(await mailTo(email)), ...(await mailTo(secondEmail))].map((m) => m.ID);
  if (ids.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: ids }) });
});

test("the app under test is not connected to Zoho CRM", async ({ request }) => {
  const secret = /^CRON_SECRET=(.*?)\r?$/m.exec(readFileSync(".env.local", "utf8"))?.[1] ?? "";
  const res = await request.get("/api/cron/quotes", { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? secret}` } });
  expect(res.status(), "the quotes job answers").toBe(200);
  expect(await res.json()).toMatchObject({ zoho: false });
});

test("the lookup says in plain words who an address is", async ({ browser }) => {
  const page = await staff(browser);
  await page.goto("/admin/quotes");
  await page.getByRole("link", { name: "New request for an advisor" }).click();
  await expect(page).toHaveURL(/\/admin\/quotes\/new/);

  await expect(await lookUp(page, "not an email")).toHaveAttribute("data-lookup", "invalid");
  await expect(page.getByRole("button", { name: "Create and email the advisor" })).toHaveCount(0);

  const team = await lookUp(page, ADMIN.toUpperCase());
  await expect(team).toHaveAttribute("data-lookup", "staff");
  await expect(team).toContainText("belongs to someone on the TravelXM team");
  await expect(page.getByRole("button", { name: "Create and email the advisor" })).toHaveCount(0);

  const nobody = await lookUp(page, typedEmail);
  await expect(nobody).toHaveAttribute("data-lookup", "none");
  await expect(nobody).toContainText("Not in the Hub. Zoho CRM is not connected on this site");
  await expect(page.getByLabel("First name")).toBeVisible();
  await shot(page, "1-new-request-screen");

  await page.setViewportSize({ width: 375, height: 800 });
  await noSidewaysScroll(page);
  await page.context().close();
});

test("a request without a quote for a new person: one account, one request, one email", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await staff(browser);
  await lookUp(page, typedEmail);

  // Nothing is saved while details are missing.
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("Enter their first name")).toBeVisible();
  const db = adminClient();
  expect((await db.from("profiles").select("id").eq("email", email)).data).toHaveLength(0);

  await page.getByLabel("First name").fill("Bea");
  await page.getByLabel("Last name").fill("Byemail");
  await page.getByLabel("Trip or client name").fill("Byemail family, spring");
  await page.getByLabel("Anything else we should know").fill("Some time in March, two rooms.");
  // A double click on Create.
  await page.getByRole("button", { name: "Create and email the advisor" }).dblclick();
  await expect(page.getByText("The request was created")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("A Hub account was created for them, without a password.")).toBeVisible();
  await expect(page.getByText("They are not verified yet")).toBeVisible();
  await expect(page.getByText(/Zoho CRM: the new person is in the queue/)).toBeVisible();

  const { data: profile } = await db.from("profiles").select("id, first_name, last_name, hub_onboarded_at").eq("email", email).single();
  state.userId = profile!.id;
  expect(profile).toMatchObject({ first_name: "Bea", last_name: "Byemail" });
  expect(profile!.hub_onboarded_at, "never sent through “finish your account”").not.toBeNull();
  const { data: authUser } = await db.auth.admin.getUserById(profile!.id);
  expect(authUser.user?.email_confirmed_at, "the address counts as confirmed").toBeTruthy();
  const { data: requests } = await db.from("hub_quote_requests").select("id, staff_created, origin, status, staff_unread").eq("agent_id", profile!.id);
  expect(requests).toHaveLength(1);
  expect(requests![0]).toMatchObject({ staff_created: true, origin: "email", status: "request", staff_unread: true });
  state.q1 = requests![0].id;
  const { data: lead } = await db.from("hub_crm_leads").select("sent_at").eq("user_id", profile!.id).maybeSingle();
  expect(lead, "the sign-up waits in the Zoho queue").toMatchObject({ sent_at: null });
  const { data: verification } = await db.from("agent_verifications").select("status, staff_created_at").eq("user_id", profile!.id).single();
  expect(verification!.status).not.toBe("approved");
  expect(verification!.staff_created_at).not.toBeNull();

  const mail = await nextMail(email, /We are working on your quote/);
  expect((await mailTo(email)).length, "one email, no welcome or confirmation email").toBe(1);
  expect(mail.Text).toContain("The button works for 5 days");
  state.link1 = linkIn(mail.HTML);
  // Only the hash of the token is kept.
  const { data: tokens } = await db.from("hub_quote_access_tokens").select("token_hash").eq("quote_id", state.q1);
  expect(tokens).toHaveLength(1);
  expect(tokens![0].token_hash).not.toContain(state.link1.slice(3));

  // The request page tells the team how the email is doing.
  await page.getByRole("link", { name: "Open the request" }).click();
  await openRow(page, "link");
  await expect(page.locator("[data-link-email]")).toHaveAttribute("data-link-email", "sent");
  await expect(page.locator("[data-link-state]")).toContainText("Not opened yet");
  await expect(page.getByText("Waiting for us · today")).toBeVisible();
  await page.context().close();
});

test("the link opens that one quote to read, on a phone, without signing in", async ({ browser }) => {
  const page = await visitor(browser);
  const res = await page.goto(state.link1!);
  // The token leaves the address bar on the first load.
  await expect(page).toHaveURL(/\/quote-link$/);
  expect(res!.headers()["x-robots-tag"]).toContain("noindex");
  expect(res!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("heading", { level: 1, name: "Byemail family, spring" })).toBeVisible();
  await expect(page.getByText("Your quote is being prepared")).toBeVisible();
  await expect(page.getByText("TravelXM created this request from your email.")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await noSidewaysScroll(page);
  await shot(page, "2-link-view-375");

  // It is not a session: the Hub itself still asks to sign in.
  await page.goto(`/quotes/${state.q1}`);
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.context().close();

  // Opening the same link a second time works.
  const again = await visitor(browser);
  await again.goto(state.link1!);
  await expect(again.getByRole("heading", { level: 1, name: "Byemail family, spring" })).toBeVisible();
  await again.context().close();
});

test("a garbled link shows nothing and offers a new one", async ({ browser }) => {
  const page = await visitor(browser);
  await page.goto(`${state.link1!.slice(0, -4)}AAAA`);
  await expect(page.getByRole("heading", { name: "This link is not working" })).toBeVisible();
  await expect(page.getByText("Byemail family")).toHaveCount(0);
  await page.goto("/q/short");
  await expect(page.getByRole("heading", { name: "This link is not working" })).toBeVisible();
  await page.goto("/quote-link");
  await expect(page.getByLabel("Your email address")).toBeVisible();
  await noSidewaysScroll(page);
  await page.context().close();
});

test("replying asks for the code once, then sends the typed reply and signs the advisor in", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await visitor(browser);
  await page.goto(state.link1!);
  await page.getByLabel("Write to TravelXM").fill("March 10 to 17 works best for us.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Check your email" })).toBeVisible();
  await noSidewaysScroll(page);
  await shot(page, "3-confirm-step-375");
  // Nothing was sent before the code.
  const db = adminClient();
  expect((await db.from("hub_quote_messages").select("id").eq("quote_id", state.q1!).eq("kind", "message")).data).toHaveLength(0);

  await confirmWithCode(page, email, { wrongFirst: true });
  await expect(page).toHaveURL(new RegExp(`/quotes/${state.q1}\\?confirmed=1`), { timeout: 30_000 });
  await expect(page.getByText("Thank you, that was you.")).toBeVisible();
  await expect(page.getByText("March 10 to 17 works best for us.")).toBeVisible();
  // Not verified: the banner asks, nothing forces them away.
  await expect(page.getByRole("link", { name: /Your profile is not complete/ })).toBeVisible();
  await page.goto("/quotes");
  await expect(page).toHaveURL(/\/quotes$/);
  await expect(page.getByText("Byemail family, spring")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  // Exactly that was opened, nothing more: asking for a new quote still needs the profile.
  await page.goto("/quotes/new");
  await expect(page).toHaveURL(/\/profile\/complete/);
  // A plain way to set a password.
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Set or change your password" })).toBeVisible();

  const { data: q } = await db.from("hub_quote_requests").select("staff_unread").eq("id", state.q1!).single();
  expect(q!.staff_unread).toBe(true);

  // Signed in as the advisor, the link goes straight to the request.
  await page.goto(state.link1!);
  await expect(page).toHaveURL(new RegExp(`/quotes/${state.q1}$`));
  await page.context().close();
});

test("someone signed in as a different account is not shown the quote", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, OTHER_ADVISOR);
  await page.goto(state.link1!);
  await expect(page.getByRole("heading", { name: "This quote is for another account" })).toBeVisible();
  await expect(page.getByText(`${email[0]}•••@e2e.test`)).toBeVisible();
  await expect(page.getByText("Byemail family")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out and open the quote" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Byemail family, spring" })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.context().close();
});

test("a second request, with the quote attached, for the person who now has an account", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await staff(browser);
  const found = await lookUp(page, email.toUpperCase());
  await expect(found).toHaveAttribute("data-lookup", "hub");
  await expect(found).toContainText("already has a Hub account");
  await expect(found).toContainText("They already have a request in progress");
  await expect(found.getByRole("link", { name: /Byemail family, spring/ })).toHaveAttribute("href", `/admin/quotes/${state.q1}`);
  await expect(page.getByLabel("First name")).toHaveCount(0);

  await page.getByLabel("Trip or client name").fill("Byemail honeymoon");
  await page.getByLabel("Start date").fill("2031-05-10");
  await page.getByLabel("Return date").fill("2031-05-17");
  await page.getByText("Attach the quote now").click();
  await page.getByRole("button", { name: "Paste a link" }).click();
  // A link that is not https is refused in plain words, and nothing is created.
  await page.getByLabel("Link to the quote").fill("travefy.test/p/1");
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("Paste the full link, starting with https://")).toBeVisible();
  await page.getByLabel("Link to the quote").fill("https://travefy.test/p/byemail");
  await page.getByLabel("Total, in US dollars").fill("5400.50");
  await page.getByLabel("Valid until").fill("2031-04-01");
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("The request was created")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("It was added to their Hub account.")).toBeVisible();

  const db = adminClient();
  const { data: requests } = await db.from("hub_quote_requests").select("id, status, staff_unread, title").eq("agent_id", state.userId!).order("id");
  expect(requests).toHaveLength(2);
  expect(requests![1]).toMatchObject({ status: "quoted", staff_unread: false, title: "Byemail honeymoon" });
  state.q2 = requests![1].id;
  const mail = await nextMail(email, /Your quote is ready/);
  state.link2 = linkIn(mail.HTML);
  // The list shows the one without a quote as waiting for us, and not the one with a quote.
  await page.goto(`/admin/quotes?show=unanswered&q=${encodeURIComponent("Byemail")}`);
  await expect(page.getByText("Byemail family, spring").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Byemail honeymoon")).toHaveCount(0);
  await page.context().close();
});

test("the advisor accepts the quote from the link, with an incomplete profile", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await visitor(browser);
  await page.goto(state.link2!);
  await expect(page.getByRole("heading", { level: 1, name: "Byemail honeymoon" })).toBeVisible();
  await expect(page.getByText("Your turn")).toBeVisible();
  await expect(page.getByText("$5,400.50")).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Accept quote" }).click();
  await confirmWithCode(page, email);
  await expect(page).toHaveURL(new RegExp(`/quotes/${state.q2}\\?confirmed=1`), { timeout: 30_000 });
  const { data: q } = await adminClient().from("hub_quote_requests").select("status, staff_unread").eq("id", state.q2!).single();
  expect(q).toMatchObject({ status: "accepted", staff_unread: true });
  // The same receipt as when accepting inside the Hub.
  const { data: receipt } = await adminClient().from("hub_email_outbox").select("payload").eq("user_id", state.userId!).like("dedupe_key", `quote:${state.q2}:accepted:%`);
  expect(receipt).toHaveLength(1);
  await page.context().close();
});

test("an expired quote cannot be accepted from the link", async ({ browser }) => {
  const db = adminClient();
  // Back to "Quote ready", with a valid-until date in the past.
  await db.from("hub_quote_requests").update({ status: "quoted", accepted_proposal_id: null }).eq("id", state.q2!);
  await db.from("hub_quote_proposals").update({ valid_until: "2020-01-01" }).eq("quote_id", state.q2!);
  const page = await visitor(browser);
  await page.goto(state.link2!);
  await expect(page.getByText("This quote has expired", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  // The changes typed here are not lost when the step after the code does not go through (the team moved the request meanwhile).
  await page.getByRole("button", { name: "Request changes" }).click();
  await page.getByLabel("What should we change?").fill("One room less, please.");
  await page.getByRole("button", { name: "Send to TravelXM" }).click();
  await expect(page.getByRole("dialog", { name: "Check your email" })).toBeVisible();
  await db.from("hub_quote_requests").update({ status: "request" }).eq("id", state.q2!);
  await confirmWithCode(page, email);
  await expect(page).toHaveURL(new RegExp(`/quotes/${state.q2}\\?retry=1`), { timeout: 30_000 });
  await expect(page.getByText("your last step was not saved")).toBeVisible();
  await expect(page.getByLabel("Write to TravelXM")).toHaveValue("One room less, please.");
  await db.from("hub_quote_requests").update({ status: "quoted" }).eq("id", state.q2!);
  await page.context().close();
});

test("“Send the email again” makes a new link and kills the old one; an expired link sends a fresh one", async ({ browser }) => {
  test.setTimeout(150_000);
  const admin = await staff(browser);
  await admin.goto(`/admin/quotes/${state.q1}`);
  await expect(admin.getByText(/received by email/)).toBeVisible();
  await openRow(admin, "link");
  await expect(admin.locator("[data-link-state]")).toContainText(/Opened \d+ times/);
  await admin.getByRole("button", { name: "Send the email again" }).click();
  const mail = await nextMail(email, /We are working on your quote|Your quote request/);
  const fresh = linkIn(mail.HTML);
  expect(fresh).not.toBe(state.link1);

  const page = await visitor(browser);
  await page.goto(state.link1!);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await expect(page.getByText("Byemail family")).toHaveCount(0);
  await page.goto(fresh);
  await expect(page.getByRole("heading", { level: 1, name: "Byemail family, spring" })).toBeVisible();

  // Five days pass.
  const db = adminClient();
  await db.from("hub_quote_access_tokens").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("quote_id", state.q1!).is("revoked_at", null);
  await page.reload();
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await page.goto(fresh);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();

  // An address the Hub does not know gets the same answer as one it knows.
  await page.getByLabel("Your email address").fill("nobody.here@e2e.test");
  await page.getByRole("button", { name: "Send me a new link" }).click();
  await expect(page.getByText("If nobody.here@e2e.test has a quote from us, a new link is on its way.")).toBeVisible();
  expect(await mailTo("nobody.here@e2e.test")).toHaveLength(0);

  await page.goto("/quote-link");
  await page.getByLabel("Your email address").fill(` ${email.toUpperCase()} `);
  await page.getByRole("button", { name: "Send me a new link" }).click();
  await expect(page.getByText(`If ${email} has a quote from us, a new link is on its way.`)).toBeVisible();
  const third = linkIn((await nextMail(email, /We are working on your quote|Your quote request/)).HTML);
  await page.goto(third);
  // The fresh link is for the request of the link this browser held.
  await expect(page.getByRole("heading", { level: 1, name: "Byemail family, spring" })).toBeVisible();

  // The team switches the link off.
  await admin.reload();
  await openRow(admin, "link");
  await admin.getByRole("button", { name: "Switch the link off" }).click();
  await expect(admin.locator("[data-link-state]")).toContainText("switched off by the team");
  await page.reload();
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await page.context().close();
  await admin.context().close();
});

test("a second address finds the same account, and “Verify now” opens the rest of the Hub", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await staff(browser);
  await admin.goto(`/admin/agents/${state.userId}`);
  await expect(admin.getByText(/Account created by the team on/)).toBeVisible();
  await openFold(admin, "Other email addresses");
  await admin.getByLabel("Add a second address").fill(`  ${secondEmail.toUpperCase()} `);
  await admin.getByRole("button", { name: "Add address" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: secondEmail })).toBeVisible();
  // Somebody's main address is refused in plain words.
  await admin.getByLabel("Add a second address").fill(OTHER_ADVISOR);
  await admin.getByRole("button", { name: "Add address" }).click();
  await expect(admin.getByText("That address already belongs to another Hub account.")).toBeVisible();

  const found = await lookUp(admin, secondEmail.toUpperCase());
  await expect(found).toHaveAttribute("data-lookup", "hub");
  await expect(found).toContainText(`This is a second address of Bea's Hub account. Emails go to their main address, ${email}.`);
  await expect(admin.getByText(`One email goes to ${email}.`)).toBeVisible();

  // Verify now, from the agent's page.
  await admin.goto(`/admin/agents/${state.userId}`);
  await admin.setViewportSize({ width: 375, height: 800 });
  await noSidewaysScroll(admin);
  await admin.setViewportSize({ width: 1440, height: 900 });
  await admin.getByRole("button", { name: "Verify now" }).click();
  await expect(admin.getByRole("button", { name: "Verify now" })).toHaveCount(0);
  await openFold(admin, "More details");
  await expect(admin.getByText(/Verified by the team/)).toBeVisible();
  await expect(admin.locator('[data-crm-owed="profile"]'), "nothing is owed to Zoho for a profile the advisor has not completed").toHaveCount(0);
  const { data: v } = await adminClient().from("agent_verifications").select("status, completed_via").eq("user_id", state.userId!).single();
  expect(v).toMatchObject({ status: "approved", completed_via: "staff" });

  await openFold(admin, "Other email addresses");
  await admin.getByRole("button", { name: `Remove ${secondEmail}` }).click();
  await expect(admin.getByText(secondEmail, { exact: true })).toHaveCount(0);
  await admin.context().close();

  // The advisor: the whole Hub now, and the banner still asks for the missing details.
  await adminClient().auth.admin.updateUserById(state.userId!, { password: PASSWORD });
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  await page.goto("/quotes/new");
  await expect(page).toHaveURL(/\/quotes\/new$/);
  await expect(page.getByRole("link", { name: /Your profile is not complete/ })).toBeVisible();
  await page.goto("/profile/complete");
  await expect(page.getByRole("heading", { name: "Your profile is complete" })).toHaveCount(0);
  await page.context().close();
});
