import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, PASSWORD, answerFirstQuestions, confirmEmail, register, signIn, uniqueEmail } from "./helpers";

/**
 * Phase B, sign-up: the host agency question on Register (Yes / No / Not sure,
 * suggestions and "Did you mean"), the answer carried into the profile form,
 * and the two short questions a new advisor meets once after signing up.
 *
 * Runs with Zoho off. The verified host agencies normally come from Zoho; here
 * two are put in the Hub's own copy (hub_host_agencies), which is what the app
 * reads when Zoho is not connected. Everything made here is removed at the end.
 */

const SHOTS = process.env.PHASE_B3_SHOTS ?? "";
const STAMP = Date.now().toString(36);
const HOST = `Zzq Cruise Brothers ${STAMP}`;
const OTHER_HOST = `Zzq Nexa Hosts ${STAMP}`;
const EXISTING = "agent@travelxm.test";
const ADMIN = "admin@travelxm.test";

const emails = {
  yes: uniqueEmail("b3.yes"),
  no: uniqueEmail("b3.no"),
  unsure: uniqueEmail("b3.unsure"),
  google: uniqueEmail("b3.google"),
  staffMade: uniqueEmail("b3.staffmade"),
};

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const noSidewaysScroll = async (page: Page, what: string) => {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, `${what} scrolls sideways at ${client}px`).toBeLessThanOrEqual(client);
};
const hostQuestion = (page: Page) => page.getByRole("group", { name: "Do you book through a host agency?" });
const hostBox = (page: Page) => page.getByLabel("Your host agency\u2019s name");

async function idOf(email: string) {
  const { data } = await adminClient().from("profiles").select("id").eq("email", email).single();
  return data!.id;
}
async function intakeOf(email: string) {
  const { data } = await adminClient().from("hub_advisor_intake").select("*").eq("user_id", await idOf(email)).maybeSingle();
  return data;
}
async function alertsFor(userId: string) {
  const { data } = await adminClient().from("hub_email_outbox").select("id, to_email, subject, payload, dedupe_key").like("dedupe_key", `advisor-client-now:${userId}:%`);
  return data ?? [];
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const { error } = await adminClient().from("hub_host_agencies").upsert([
    { zoho_account_id: `e2e-${STAMP}-1`, name: HOST },
    { zoho_account_id: `e2e-${STAMP}-2`, name: OTHER_HOST },
  ]);
  expect(error, "the verified host agencies for this run").toBeNull();
});

test.afterAll(async () => {
  const db = adminClient();
  await db.from("hub_host_agencies").delete().like("zoho_account_id", `e2e-${STAMP}-%`);
  const { data: made } = await db.from("profiles").select("id, email").in("email", Object.values(emails));
  for (const p of made ?? []) {
    await db.from("hub_email_outbox").delete().like("dedupe_key", `advisor-client-now:${p.id}:%`);
    await db.from("hub_email_outbox").delete().eq("user_id", p.id);
    await db.from("hub_notifications").delete().eq("user_id", p.id);
    await db.from("hub_crm_leads").delete().eq("user_id", p.id);
    await db.auth.admin.deleteUser(p.id);
  }
  // The shared demo advisor is left as it was found: no answers, no closed card.
  const { data: demo } = await db.from("profiles").select("id").eq("email", EXISTING).maybeSingle();
  if (demo) await db.from("hub_advisor_intake").delete().eq("user_id", demo.id);
  // The alert to the quotes desk about this run's advisor, in the local mail catcher.
  for (const query of [`subject:"has a client now: Nora No"`, ...Object.values(emails).map((email) => `to:"${email}"`)]) {
    const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(query)}`);
    const ids = ((await res.json()) as { messages: { ID: string }[] }).messages.map((m) => m.ID);
    if (ids.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: ids }) });
  }
});

test("Register asks one question about a host agency, and is no longer than before for the common case", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByText("I am a solo or independent agent")).toHaveCount(0);
  await expect(page.getByLabel("Agency or company")).toHaveCount(0);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Create account" }) });

  // First name, last name, email, password, the host agency question, the business name: six, as before
  // (the old form had the agency box and the "independent" tick in place of the last two).
  await expect(form.locator("input:not([type=hidden]):not([type=radio])")).toHaveCount(5);
  await expect(form.getByRole("group")).toHaveCount(1);
  await expect(hostQuestion(page).getByRole("radio")).toHaveCount(3);
  // Each answer says what it means in one line.
  await expect(hostQuestion(page)).toContainText("I book under a larger agency\u2019s credentials and it pays my commission.");
  await expect(hostQuestion(page)).toContainText("I book with my own credentials, or I own or work for an agency that has them.");
  await expect(hostQuestion(page)).toContainText("That is fine. We will ask again later.");
  await expect(page.getByLabel("Your business name")).toBeVisible();
  await expect(page.getByText("Your own business, not your host agency. If you trade under your own name, write that.")).toBeVisible();

  // Only "Yes" adds a seventh: the host agency's name.
  await expect(hostBox(page)).toHaveCount(0);
  await hostQuestion(page).getByText("Not sure", { exact: true }).click();
  await expect(hostBox(page)).toHaveCount(0);
  await hostQuestion(page).getByText("Yes", { exact: true }).click();
  await expect(hostBox(page)).toBeVisible();
  await expect(form.locator("input:not([type=hidden]):not([type=radio])")).toHaveCount(6);

  // The commission sentence has a place under the intro, empty until the owner chooses the words.
  await expect(page.locator("[data-register-commission]")).toHaveCount(0);

  // No answer chosen: refused in words, and nothing typed is lost.
  await page.reload();
  await page.getByLabel("First name").fill("Nell");
  await page.getByLabel("Last name").fill("Noanswer");
  await page.getByLabel("Email").fill(uniqueEmail("b3.noanswer"));
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Choose the answer that fits you. If you are not sure, choose \u201cNot sure\u201d.")).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Nell");
  await expect(page.getByText("Check your inbox")).toHaveCount(0);
});

test("the host agency box suggests verified agencies, and asks Did you mean for a near miss", async ({ page }) => {
  await page.goto("/register");
  await hostQuestion(page).getByText("Yes", { exact: true }).click();

  // Suggestions follow the typing.
  await hostBox(page).pressSequentially("zzq cr");
  await expect(page.getByRole("option", { name: HOST })).toBeVisible();
  await expect(page.getByRole("option", { name: OTHER_HOST })).toHaveCount(0);

  // A near miss: other capitals, a short form.
  const typed = `zzq cruise bros ${STAMP}`;
  await hostBox(page).fill(typed);
  await page.getByLabel("Your business name").focus();
  const ask = page.locator("[data-did-you-mean]");
  await expect(ask).toContainText(`Did you mean ${HOST}?`);
  // Never replaced for them.
  await expect(hostBox(page)).toHaveValue(typed);
  await ask.getByRole("button", { name: "No, keep what I typed" }).click();
  await expect(ask).toHaveCount(0);
  await expect(hostBox(page)).toHaveValue(typed);

  // A typing slip, accepted with one tap.
  await hostBox(page).fill(`Zzq Cruise Brohters ${STAMP}`);
  await page.getByLabel("Your business name").focus();
  await expect(ask).toContainText(`Did you mean ${HOST}?`);
  await ask.getByRole("button", { name: `Yes, use ${HOST}` }).click();
  await expect(hostBox(page)).toHaveValue(HOST);
  await expect(ask).toHaveCount(0);

  // A different agency is left alone.
  await hostBox(page).fill("Somewhere Else Travel Hosts");
  await page.getByLabel("Your business name").focus();
  await page.waitForTimeout(600);
  await expect(ask).toHaveCount(0);
});

test("host agency Yes: the answer is stored, the two questions are asked once, and the advisor goes on to the page they wanted", async ({ page }) => {
  await register(page, { name: "Yara Yes", email: emails.yes, next: "/offers?from=b3", host: "Yes", hostAgency: HOST, business: "Yara Travel Design", questions: false });
  expect(await intakeOf(emails.yes)).toMatchObject({ first_run: true, books_through_host: "yes", host_agency: HOST, questions_answered_at: null });
  const { data: profile } = await adminClient().from("profiles").select("company, is_independent").eq("email", emails.yes).single();
  // Their own business, not the host agency, is the company.
  expect(profile).toMatchObject({ company: "Yara Travel Design", is_independent: false });

  // The questions, with the page they asked for kept.
  await expect(page).toHaveURL(/\/welcome\?next=%2Foffers%3Ffrom%3Db3/);
  await expect(page.getByRole("heading", { name: "Welcome, Yara" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Have you sold Costa Rica before?" }).getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("group", { name: "Do you have a client interested in Costa Rica right now?" }).getByRole("radio")).toHaveCount(2);
  await shot(page, "5-two-questions-desktop");

  // Both are required.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Please answer both questions.")).toBeVisible();
  await expect(page.getByText("Choose one of the three answers")).toBeVisible();
  await expect(page.getByText("Choose Yes or Not yet")).toBeVisible();
  await page.getByRole("group", { name: "Have you sold Costa Rica before?" }).getByText("Regularly", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Choose Yes or Not yet")).toBeVisible();
  await expect(page).toHaveURL(/\/welcome/);
  expect((await intakeOf(emails.yes))!.questions_answered_at).toBeNull();

  // A reload, another page, a closed tab: asked again until answered.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome, Yara" })).toBeVisible();
  await page.goto("/fam-trips");
  await expect(page).toHaveURL(/\/welcome\?next=%2Ffam-trips/);
  await page.goto("/profile/complete");
  await expect(page).toHaveURL(/\/welcome\?next=%2Fprofile%2Fcomplete/);

  await page.goto("/offers?from=b3");
  await expect(page).toHaveURL(/\/welcome\?next=%2Foffers%3Ffrom%3Db3/);
  await answerFirstQuestions(page, { sold: "A few trips", client: "Not yet" });
  await expect(page).toHaveURL(/\/offers\?from=b3/);
  expect(await intakeOf(emails.yes)).toMatchObject({ sold_costa_rica: "few", has_client_now: false });
  expect((await intakeOf(emails.yes))!.questions_answered_at).not.toBeNull();

  // Once. Never again, and /welcome does not hold them.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/welcome?next=/books");
  await expect(page).toHaveURL(/\/books/);
  await page.goto("/welcome?step=client");
  await expect(page).toHaveURL(/\/dashboard/);
  // "Not yet": the quotes desk is not told anything.
  expect(await alertsFor(await idOf(emails.yes))).toHaveLength(0);
});

test("the profile form starts with the sign-up answer, and its host agency box asks Did you mean too", async ({ page }) => {
  await signIn(page, emails.yes);
  await page.goto("/profile/complete");
  const question = page.getByRole("group", { name: "Are you affiliated to a host agency?" });
  await expect(question.getByRole("radio", { name: "Yes" })).toBeChecked();
  await expect(page.getByLabel("Host agency")).toHaveValue(HOST);
  await expect(page.getByLabel("Company name")).toHaveValue("Yara Travel Design");
  await expect(page.locator("[data-host-unsure]")).toHaveCount(0);

  // Still editable, with the same near-miss check as at sign-up.
  const typed = `zzq  CRUISE brothers ${STAMP}`;
  await page.getByLabel("Host agency").fill(typed);
  await page.getByLabel("Company name").focus();
  await expect(page.locator("[data-did-you-mean]")).toContainText(`Did you mean ${HOST}?`);
  await expect(page.getByLabel("Host agency")).toHaveValue(typed);
  await page.getByRole("button", { name: `Yes, use ${HOST}` }).click();
  await expect(page.getByLabel("Host agency")).toHaveValue(HOST);

  // A new name is accepted as typed.
  await page.getByLabel("Host agency").fill("A Brand New Host Nobody Knows");
  await page.getByLabel("Company name").focus();
  await page.waitForTimeout(300);
  await expect(page.locator("[data-did-you-mean]")).toHaveCount(0);
});

test("host agency No, with a client now: the quote path is shown and the quotes desk is told once", async ({ page }) => {
  await register(page, { name: "Nora No", email: emails.no, next: "/books", host: "No", questions: false });
  expect(await intakeOf(emails.no)).toMatchObject({ first_run: true, books_through_host: "no", host_agency: null });
  const id = await idOf(emails.no);

  await answerFirstQuestions(page, { sold: "Never", client: "Yes" });
  await expect(page).toHaveURL(/\/welcome\?step=client&next=%2Fbooks/);
  await expect(page.getByRole("heading", { name: "Let\u2019s get your client a quote" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a quote" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Later" })).toHaveAttribute("href", "/books");
  await shot(page, "6-you-have-a-client-desktop");

  // The alert: one email per shared mailbox in QUOTE_STAFF_EMAILS, whether or not a request follows.
  const first = await alertsFor(id);
  const row = await intakeOf(emails.no);
  if (first.length) {
    expect(new Set(first.map((a) => a.to_email)).size, "one alert per mailbox").toBe(first.length);
    expect(first[0].subject).toBe("A new advisor has a client now: Nora No");
    expect((first[0].payload as { body: string }).body).toContain(`Nora No, no business name yet, ${emails.no}`);
    expect((first[0].payload as { href: string }).href).toBe(`/admin/agents/${id}`);
    expect(row!.client_alert_at).not.toBeNull();
    await expect(page.getByText("We have told our quotes team you have a client")).toBeVisible();
  } else {
    test.info().annotations.push({ type: "note", description: "QUOTE_STAFF_EMAILS is not set for the app under test: no alert could be queued, so its content and its once-only rule are covered by the unit tests only." });
    expect(row!.client_alert_at).toBeNull();
    await expect(page.getByText("We have told our quotes team you have a client")).toHaveCount(0);
  }

  // The step survives a reload, never loops, and "Request a quote" leads on (through the profile, which is not complete yet).
  await page.reload();
  await expect(page.getByRole("heading", { name: "Let\u2019s get your client a quote" })).toBeVisible();
  await page.getByRole("link", { name: "Request a quote" }).click();
  await expect(page).toHaveURL(/\/profile\/complete\?next=%2Fquotes%2Fnew/);
  await expect(page.getByRole("group", { name: "Are you affiliated to a host agency?" }).getByRole("radio", { name: "No" })).toBeChecked();
  await expect(page.getByLabel("Host agency")).toHaveCount(0);

  // "Later" goes to the page they asked for, and the Hub is open.
  await page.goto("/welcome?step=client&next=/books");
  await page.getByRole("link", { name: "Later" }).click();
  await expect(page).toHaveURL(/\/books/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  // Visiting again does not tell the desk again.
  expect(await alertsFor(id)).toHaveLength(first.length);
});

test("Not sure, by email link: stored as such, and the profile form asks again gently", async ({ page }) => {
  await page.goto("/register?next=/faqs");
  await page.getByRole("button", { name: "Use an email link instead of a password" }).click();
  await page.getByLabel("First name").fill("Uma");
  await page.getByLabel("Last name").fill("Unsure");
  await page.getByLabel("Email").fill(emails.unsure);
  // The same question, required here too.
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByText(/Choose the answer that fits you/)).toBeVisible();
  await hostQuestion(page).getByText("Not sure", { exact: true }).click();
  await expect(hostBox(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await confirmEmail(page, emails.unsure);

  await expect(page).toHaveURL(/\/welcome\?next=%2Ffaqs/);
  expect(await intakeOf(emails.unsure)).toMatchObject({ first_run: true, books_through_host: "not_sure", host_agency: null });
  await answerFirstQuestions(page);
  await expect(page).toHaveURL(/\/faqs/);

  await page.goto("/profile/complete");
  const question = page.getByRole("group", { name: "Are you affiliated to a host agency?" });
  await expect(question.getByRole("radio", { name: "Yes" })).not.toBeChecked();
  await expect(question.getByRole("radio", { name: "No" })).not.toBeChecked();
  await expect(page.locator("[data-host-unsure]")).toContainText("You were not sure when you signed up.");
  await question.getByText("No", { exact: true }).click();
  await expect(page.locator("[data-host-unsure]")).toHaveCount(0);
});

test("a Google account, where the form is skipped, is asked on the first screen after sign-in: one sequence", async ({ page }) => {
  // Google itself cannot be driven from a test. This is the account it leaves behind:
  // a name from Google, no Hub sign-up form, so no host agency answer.
  const { data, error } = await adminClient().auth.admin.createUser({
    email: emails.google,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: "Gina Google", name: "Gina Google", iss: "https://accounts.google.com", sub: "e2e" },
  });
  expect(error).toBeNull();
  expect(data.user).not.toBeNull();
  expect(await intakeOf(emails.google)).toMatchObject({ first_run: true, books_through_host: null });

  await signIn(page, emails.google);
  await page.goto("/offers");
  await expect(page).toHaveURL(/\/welcome\?next=%2Foffers/);
  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Gina");
  // The host agency question is asked here, once, and is required.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/Choose the answer that fits you/)).toBeVisible();
  await hostQuestion(page).getByText("Yes", { exact: true }).click();
  await hostBox(page).fill(OTHER_HOST);
  await page.getByRole("button", { name: "Continue" }).click();

  // Straight on to the two questions, then to the page they wanted.
  await expect(page.getByRole("group", { name: "Have you sold Costa Rica before?" })).toBeVisible();
  await expect(page).toHaveURL(/\/welcome\?next=%2Foffers/);
  expect(await intakeOf(emails.google)).toMatchObject({ books_through_host: "yes", host_agency: OTHER_HOST });
  await answerFirstQuestions(page, { sold: "Regularly", client: "Not yet" });
  await expect(page).toHaveURL(/\/offers/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("an existing account sees no new screen, only an optional card on its Profile page", async ({ page }) => {
  const db = adminClient();
  const { data: demo } = await db.from("profiles").select("id").eq("email", EXISTING).single();
  await db.from("hub_advisor_intake").delete().eq("user_id", demo!.id);

  await signIn(page, EXISTING);
  await expect(page).not.toHaveURL(/\/welcome/);
  for (const path of ["/dashboard", "/offers", "/profile"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(path));
  }
  await page.goto("/welcome");
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/profile");
  const card = page.locator("[data-questions-card]");
  await expect(card).toBeVisible();
  await expect(card.getByRole("group", { name: "Have you sold Costa Rica before?" })).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await shot(page, "7-profile-card-existing-account-desktop");

  // It can be closed, and stays closed.
  await card.getByRole("button", { name: "No thanks, hide these questions" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-questions-card]")).toHaveCount(0);
  const { data: row } = await db.from("hub_advisor_intake").select("first_run, questions_dismissed_at, questions_answered_at").eq("user_id", demo!.id).single();
  expect(row).toMatchObject({ first_run: false, questions_answered_at: null });
  expect(row!.questions_dismissed_at).not.toBeNull();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("an account the team created is not interrupted, and may answer on its Profile page", async ({ page }) => {
  // What lib/hub/staff-account.ts creates for an advisor who wrote by email.
  const { error } = await adminClient().auth.admin.createUser({
    email: emails.staffMade,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: "Stan", last_name: "Staffmade", full_name: "Stan Staffmade", company: null, is_independent: false, hub_signup: true, staff_created: true },
  });
  expect(error).toBeNull();
  expect(await intakeOf(emails.staffMade)).toBeNull();

  await signIn(page, emails.staffMade);
  await expect(page).not.toHaveURL(/\/welcome/);
  await page.goto("/offers");
  await expect(page).toHaveURL(/\/offers/);
  await page.goto("/welcome?next=/books");
  await expect(page).toHaveURL(/\/books/);

  // The optional card: answered, saved, gone.
  await page.goto("/profile");
  const card = page.locator("[data-questions-card]");
  await card.getByRole("group", { name: "Have you sold Costa Rica before?" }).getByText("Regularly", { exact: true }).click();
  await card.getByRole("group", { name: /client interested in Costa Rica right now/ }).getByText("Not yet", { exact: true }).click();
  await card.getByRole("button", { name: "Save my answers" }).click();
  await expect(page.locator("[data-questions-card]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/profile$/);
  expect(await intakeOf(emails.staffMade)).toMatchObject({ first_run: false, sold_costa_rica: "regularly", has_client_now: false });
});

test("the team sees the answers on the advisor's page, as filters in Agents, and in the export", async ({ page }) => {
  await signIn(page, ADMIN);
  // Staff are never sent to the questions.
  await expect(page).not.toHaveURL(/\/welcome/);

  const noId = await idOf(emails.no);
  await page.goto(`/admin/agents/${noId}`);
  const answers = page.locator("[data-agent-facts]");
  await expect(answers).toContainText("Books through a host agency");
  await expect(answers.locator("dl > div").filter({ hasText: "Books through a host agency" })).toContainText("No");
  await expect(answers.locator("dl > div").filter({ hasText: "Sold Costa Rica before" })).toContainText("Never");
  await expect(answers.locator("dl > div").filter({ hasText: "Has a client now" })).toContainText("Yes");
  await shot(page, "8-admin-advisor-answers");

  await page.goto(`/admin/agents/${await idOf(emails.yes)}`);
  await expect(answers.locator("dl > div").filter({ hasText: /^Host agency/ })).toContainText(HOST);
  await expect(answers).toContainText("A few trips");

  // An account older than the questions lists them as not known, instead of showing blanks.
  const { data: demo } = await adminClient().from("profiles").select("id").eq("email", EXISTING).single();
  await page.goto(`/admin/agents/${demo!.id}`);
  await expect(page.getByText(/^Not known yet: .*Sold Costa Rica before/)).toBeVisible();

  // Filters.
  await page.goto("/admin/agents?q=b3.");
  await page.getByRole("link", { name: /^Has a client now \(\d+\)$/ }).click();
  await expect(page).toHaveURL(/client=1/);
  await expect(page.getByRole("link", { name: /^Has a client now \(\d+\)$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(emails.no)).toBeVisible();
  await expect(page.getByText(emails.yes)).toHaveCount(0);
  await expect(page.getByText(emails.staffMade)).toHaveCount(0);
  await page.getByRole("link", { name: /^Has a client now \(\d+\)$/ }).click();
  await expect(page).not.toHaveURL(/client=1/);

  await page.getByRole("button", { name: "More filters" }).click();
  await page.getByRole("menuitem", { name: /^Sold Costa Rica before \(\d+\)$/ }).click();
  await expect(page).toHaveURL(/sold=1/);
  await expect(page.getByText(emails.yes)).toBeVisible();
  await expect(page.getByText(emails.staffMade)).toBeVisible();
  // "Never" is not "sold before".
  await expect(page.getByText(emails.no)).toHaveCount(0);
  await shot(page, "9-admin-agents-filters");

  // The agents export carries the answers in words.
  const res = await page.request.get("/api/admin/export?type=agents");
  expect(res.status()).toBe(200);
  const csv = await res.text();
  const [header, ...lines] = csv.replace(/^\uFEFF/, "").split("\r\n");
  expect(header).toContain("books_through_host,host_agency_at_signup,sold_costa_rica_before,has_client_now");
  expect(lines.find((l) => l.includes(emails.yes))).toContain(`Yes,${HOST},A few trips,Not yet`);
  expect(lines.find((l) => l.includes(emails.no))).toContain("No,,Never,Yes");
  expect(lines.find((l) => l.includes(EXISTING))).toMatch(/,,,,$/);
});

test("the Profile page shows the host agencies while typing, and takes one that is not in the list", async ({ page }) => {
  await signIn(page, emails.yes);
  await page.goto("/profile");
  const box = page.getByRole("combobox", { name: "Host agency" });
  await expect(box).toHaveValue(HOST);

  // Another from the list, with the keyboard.
  await box.fill("zzq nexa");
  await expect(page.getByRole("option", { name: OTHER_HOST })).toBeVisible();
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(box).toHaveValue(OTHER_HOST);
  await expect(page.getByRole("listbox", { name: "Host agencies" })).toBeHidden();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  expect(await intakeOf(emails.yes)).toMatchObject({ books_through_host: "yes", host_agency: OTHER_HOST });

  // One TravelXM does not have.
  const fresh = `Zzq Palm Tree Travel ${STAMP}`;
  await box.fill(fresh);
  await page.getByRole("option", { name: `Add “${fresh}” as a new host agency` }).click();
  await expect(page.locator("[data-new-agency]")).toContainText("New to TravelXM.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await intakeOf(emails.yes))?.host_agency).toBe(fresh);

  // Emptied: they have none now.
  await box.fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await intakeOf(emails.yes))?.books_through_host).toBe("no");
  expect((await intakeOf(emails.yes))?.host_agency).toBeNull();
});

for (const width of [320, 375]) {
  test.describe(`at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 760 } });

    test("Register with each answer, the questions, the client step and the Profile card do not scroll sideways", async ({ page }) => {
      await page.goto("/register");
      await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
      // A screenshot taken before the page has finished loading hides the text cursor too early, which the dev server reports as an issue.
      await page.waitForLoadState("networkidle");
      await noSidewaysScroll(page, "/register");
      if (width === 375) await shot(page, "1-register-375-unanswered");

      await hostQuestion(page).getByText("Yes", { exact: true }).click();
      await hostBox(page).fill(`zzq cruise bros ${STAMP}`);
      await page.getByLabel("Your business name").focus();
      await expect(page.locator("[data-did-you-mean]")).toBeVisible();
      await noSidewaysScroll(page, "/register, Yes with Did you mean");
      if (width === 375) await shot(page, "2-register-375-yes-did-you-mean");
      await page.getByRole("button", { name: `Yes, use ${HOST}` }).click();
      await noSidewaysScroll(page, "/register, Yes");
      await shot(page, `2b-register-${width}-yes`);

      await hostQuestion(page).getByText("No", { exact: true }).click();
      await noSidewaysScroll(page, "/register, No");
      if (width === 375) await shot(page, "3-register-375-no");
      await hostQuestion(page).getByText("Not sure", { exact: true }).click();
      await noSidewaysScroll(page, "/register, Not sure");
      if (width === 375) await shot(page, "4-register-375-not-sure");

      // Nothing on the form is under 15px, and every label is tied to its control.
      const small = await page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Create account" }) })
        .evaluate((form) =>
          [...form.querySelectorAll("label, legend, p, span, input, button")]
            .filter((el) => (el.textContent ?? "").trim() && parseFloat(getComputedStyle(el).fontSize) < 15)
            .map((el) => `${el.tagName} ${(el.textContent ?? "").trim().slice(0, 40)}`),
        );
      expect(small, "text under 15px on Register").toEqual([]);
      for (const label of ["First name", "Last name", "Email", "Your business name"]) await expect(page.getByLabel(label)).toBeVisible();
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page.getByText("Enter your first name")).toBeVisible();
      await noSidewaysScroll(page, "/register with errors");
      await page.getByRole("button", { name: "Use an email link instead of a password" }).click();
      await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
      await noSidewaysScroll(page, "/register (email link)");

      // The questions and the client step, as the advisor who answered Yes sees them again.
      await signIn(page, emails.no);
      await adminClient().from("hub_advisor_intake").update({ sold_costa_rica: null, has_client_now: null }).eq("user_id", await idOf(emails.no));
      await page.goto("/dashboard");
      await expect(page).toHaveURL(/\/welcome/);
      await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
      await noSidewaysScroll(page, "/welcome (two questions)");
      await shot(page, `5-two-questions-${width}`);
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByText("Please answer both questions.")).toBeVisible();
      await noSidewaysScroll(page, "/welcome (two questions, errors)");
      const alertsBefore = (await alertsFor(await idOf(emails.no))).length;
      await answerFirstQuestions(page, { sold: "Never", client: "Yes" });
      await expect(page.getByRole("heading", { name: "Let\u2019s get your client a quote" })).toBeVisible();
      await noSidewaysScroll(page, "/welcome (client step)");
      await shot(page, `6-you-have-a-client-${width}`);
      // Answering Yes a second time does not tell the quotes desk a second time.
      expect(await alertsFor(await idOf(emails.no))).toHaveLength(alertsBefore);

      // The optional card, as an account the team created sees it.
      await page.context().clearCookies();
      await signIn(page, emails.staffMade);
      await adminClient().from("hub_advisor_intake").delete().eq("user_id", await idOf(emails.staffMade));
      await page.goto("/profile");
      await expect(page.locator("[data-questions-card]")).toBeVisible();
      await noSidewaysScroll(page, "/profile with the questions card");
      await page.locator("[data-questions-card]").scrollIntoViewIfNeeded();
      await shot(page, `7-profile-card-${width}`);
    });
  });
}
