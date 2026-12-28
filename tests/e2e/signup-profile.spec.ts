import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";
import { register, signIn, uniqueEmail } from "./helpers";

// Sign-up, the profile page and the completion form. Runs with Zoho off, so
// nothing reaches the CRM; the Zoho side is covered in tests/unit/signup-profile.test.ts.

const CONSENT = "By creating an account you agree to receive emails from TravelXM about courses, trips and offers for advisors.";

async function profileOf(email: string) {
  const { data } = await adminClient().from("profiles").select("id, first_name, last_name, full_name, company, is_independent, phone").eq("email", email).single();
  return data!;
}

async function noSidewaysScroll(page: Page, what: string) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, `${what} scrolls sideways at ${client}px`).toBeLessThanOrEqual(client);
}

test("signing up with the agency left blank: the company is asked for, not assumed", async ({ page }) => {
  const email = uniqueEmail("blank-agency");
  await register(page, { name: "Bianca Blank", email });
  expect(await profileOf(email)).toMatchObject({ company: null, is_independent: false });

  await page.goto("/profile/complete");
  await expect(page.getByLabel("Company name")).toHaveValue("");
  await page.getByRole("button", { name: "Complete my profile" }).click();
  await expect(page.getByLabel("Company name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("div").filter({ has: page.locator("#company") }).last().getByText("Answer this question")).toBeVisible();
});

test("an independent agent says so on the profile page, no longer at sign-up", async ({ page }) => {
  const email = uniqueEmail("independent");
  // Sign-up asks about a host agency instead of "solo or independent": nothing is assumed from the answer.
  await page.goto("/register");
  await expect(page.getByText("I am a solo or independent agent")).toHaveCount(0);
  await register(page, { name: "Ines Independent", email, host: "No" });
  expect(await profileOf(email)).toMatchObject({ company: null, is_independent: false });

  await page.goto("/profile");
  await page.getByLabel("Your business name").fill("Typed then dropped");
  await page.getByText("I am a solo or independent agent").click();
  await expect(page.getByLabel("Your business name")).toBeDisabled();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  expect(await profileOf(email)).toMatchObject({ company: null, is_independent: true });
  await page.reload();
  await expect(page.locator("#main").getByText("Independent agent").first()).toBeVisible();
});

test("the profile asks first and last name apart, and a missing last name is refused", async ({ page }) => {
  const email = uniqueEmail("one-word");
  await register(page, { name: "Olga Oneword", email });
  await page.goto("/profile");
  await expect(page.getByLabel("Full name")).toHaveCount(0);
  await expect(page.getByLabel("First name")).toHaveValue("Olga");

  await page.getByLabel("First name").fill("Cher");
  await page.getByLabel("Last name").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter your last name")).toBeVisible();
  expect(await profileOf(email)).toMatchObject({ first_name: "Olga", last_name: "Oneword" });

  // The account still works: no detour through /welcome.
  await page.goto("/offers");
  await expect(page).toHaveURL(/\/offers/);

  await page.goto("/profile");
  await page.getByLabel("First name").fill("Olga Maria");
  await page.getByLabel("Last name").fill("De La Cruz");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  expect(await profileOf(email)).toMatchObject({ first_name: "Olga Maria", last_name: "De La Cruz", full_name: "Olga Maria De La Cruz" });
});

test("an account sent to /welcome comes back to the page it asked for", async ({ page }) => {
  const email = uniqueEmail("welcome-next");
  await register(page, { name: "Nadia Next", email });
  // The state a one-word name used to leave behind.
  await adminClient().from("profiles").update({ last_name: null }).eq("email", email);

  await page.goto("/offers?from=test");
  await expect(page).toHaveURL(/\/welcome\?next=%2Foffers%3Ffrom%3Dtest/);
  await expect(page.getByText(CONSENT)).toBeVisible();
  await page.getByLabel("Last name").fill("Next");
  await page.getByRole("button", { name: "Finish creating my account" }).click();
  await expect(page).toHaveURL(/\/offers\?from=test/);
});

test("the consent sentence is on every way of signing up", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByText(CONSENT)).toBeVisible();
  await page.getByRole("button", { name: "Use an email link instead of a password" }).click();
  await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
  await expect(page.getByText(CONSENT)).toBeVisible();

  // Google and sign-in links land on /welcome when the name or the agency answer is missing.
  const email = uniqueEmail("consent");
  await register(page, { name: "Connie Consent", email });
  await adminClient().from("profiles").update({ hub_onboarded_at: null }).eq("email", email);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/welcome/);
  await expect(page.getByText(CONSENT)).toBeVisible();
});

test("a password longer than 72 characters is refused in plain words", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("First name").fill("Lena");
  await page.getByLabel("Last name").fill("Long");
  await page.getByLabel("Email").fill(uniqueEmail("long-password"));
  await page.getByLabel("Password", { exact: true }).fill("Aa1!".repeat(18) + "x");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use 72 characters or fewer")).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Lena");
});

test("the profile page refuses a phone the completion form would refuse", async ({ page }) => {
  const email = uniqueEmail("phone");
  await register(page, { name: "Fiona Phone", email });
  await page.goto("/profile");
  for (const bad of ["+", "()", "+1 22"]) {
    await page.getByLabel("Phone").fill(bad);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter the full number with the country code")).toBeVisible();
    await expect(page.getByLabel("Phone")).toHaveValue(bad);
  }
  expect((await profileOf(email)).phone).toBeNull();
  await page.getByLabel("Phone").fill("+1 305 555 0142");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  // The same number is then already in the completion form, and accepted there.
  await page.goto("/profile/complete");
  await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("+1 305 555 0142");
  await page.getByLabel("Phone", { exact: true }).fill("()");
  await page.getByRole("button", { name: "Complete my profile" }).click();
  await expect(page.getByText("Enter the full number with the country code")).toBeVisible();
});

test("a host agency completes its profile without being asked for a host agency", async ({ page }) => {
  const email = uniqueEmail("host-owner");
  await register(page, { name: "Hana Hostowner", email });
  await page.goto("/profile/complete");

  // Answered as an advisor first, then corrected: the host agency answers must not survive.
  await page.getByRole("group", { name: "Are you affiliated to a host agency?" }).getByText("Yes").click();
  await page.getByLabel("Host agency").fill("Some Other Host");
  await page.getByLabel("What best describes you?").selectOption("Host Agency");
  await expect(page.getByRole("group", { name: "Are you affiliated to a host agency?" })).toHaveCount(0);
  await expect(page.getByLabel("Host agency")).toHaveCount(0);

  await page.getByLabel("Where do you work from?").selectOption("Storefront");
  await page.getByLabel("Company name").fill("Hana Hosts Inc");
  await page.getByLabel("Phone", { exact: true }).fill("+1 305 555 0143");
  await page.getByRole("group", { name: "Are you affiliated to a consortium?" }).getByText("No", { exact: true }).click();
  await page.getByRole("group", { name: /seller of travel licence/ }).getByText("No", { exact: true }).click();
  await page.getByRole("button", { name: "Complete my profile" }).click();
  await expect(page.getByRole("heading", { name: "Your profile is complete" })).toBeVisible();

  const { id } = await profileOf(email);
  const { data: row } = await adminClient().from("agent_verifications").select("status, answers").eq("user_id", id).single();
  expect(row!.status).toBe("approved");
  expect(row!.answers).toMatchObject({ partner_type: "Host Agency", company: "Hana Hosts Inc" });
  expect(row!.answers).not.toHaveProperty("host_affiliated");
  expect(row!.answers).not.toHaveProperty("host_agency");
});

test("the host agency typed last wins over one from an earlier, refused submit", async ({ page }) => {
  const email = uniqueEmail("host-retyped");
  await register(page, { name: "Rita Retyped", email });
  const { id } = await profileOf(email);
  // What a refused submit leaves behind: an agency picked from the list, with its Zoho id.
  await adminClient().from("agent_verifications").upsert({ user_id: id, answers: { host_affiliated: "yes", host_agency: "Nexion", host_agency_id: "5529592000000000042", consortium_affiliated: "yes", consortium: "Virtuoso" } });

  await page.goto("/profile/complete");
  await expect(page.getByLabel("Host agency")).toHaveValue("Nexion");
  await page.getByLabel("Host agency").fill("Rita's Real Host");
  await page.getByLabel("What best describes you?").selectOption("Travel Agent under host agency");
  await page.getByLabel("Where do you work from?").selectOption("Homebased");
  await page.getByLabel("Company name").fill("Rita Travel");
  await page.getByLabel("Phone", { exact: true }).fill("+1 305 555 0144");
  await page.getByRole("group", { name: "Are you affiliated to a consortium?" }).getByText("No", { exact: true }).click();
  await page.getByRole("group", { name: /seller of travel licence/ }).getByText("No", { exact: true }).click();
  await page.getByRole("button", { name: "Complete my profile" }).click();
  await expect(page.getByRole("heading", { name: "Your profile is complete" })).toBeVisible();

  const { data: row } = await adminClient().from("agent_verifications").select("answers").eq("user_id", id).single();
  expect(row!.answers).toMatchObject({ host_affiliated: "yes", host_agency: "Rita's Real Host", consortium_affiliated: "no" });
  expect(row!.answers).not.toHaveProperty("host_agency_id");
  expect(row!.answers).not.toHaveProperty("consortium");
});

test("Admin shows a send that did not reach Zoho in plain words, with Try again", async ({ page }) => {
  const email = uniqueEmail("not-in-zoho");
  await register(page, { name: "Zoe Notinzoho", email });
  const { id } = await profileOf(email);
  const db = adminClient();
  await db.from("hub_crm_leads").upsert({ user_id: id, attempts: 5, claimed_at: new Date().toISOString(), last_error: "Zoho responded 500: INTERNAL_ERROR" });
  await page.context().clearCookies();

  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/agents?zoho=missing&q=Notinzoho");
  await expect(page.getByRole("link", { name: /Not in Zoho \(\d+\)/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: "Zoe Notinzoho" })).toBeVisible();
  await page.getByRole("link", { name: "Zoe Notinzoho" }).click();

  await expect(page.getByText("The sign-up is not in Zoho yet")).toBeVisible();
  await expect(page.getByText(/Zoho had a problem on its side.*Tried 5 times so far/)).toBeVisible();
  await page.getByText("Details for support").click();
  await expect(page.getByText("Zoho responded 500: INTERNAL_ERROR")).toBeVisible();
  await page.getByRole("button", { name: "Try again: the sign-up" }).click();
  await expect(page.getByText("Trying again.")).toBeVisible();
  // The counter is back at the start, so the next send is not refused.
  await expect.poll(async () => (await db.from("hub_crm_leads").select("attempts").eq("user_id", id).single()).data?.attempts).toBeLessThan(5);

  // Once it has arrived the notice and the button are gone.
  await db.from("hub_crm_leads").update({ sent_at: new Date().toISOString() }).eq("user_id", id);
  await page.reload();
  await expect(page.getByText("The sign-up is not in Zoho yet")).toHaveCount(0);
});

test("the CRM retry job only answers Vercel Cron", async ({ request }) => {
  expect((await request.get("/api/cron/crm")).status()).toBeGreaterThanOrEqual(401);
  expect((await request.get("/api/cron/crm", { headers: { authorization: "Bearer wrong" } })).status()).toBeGreaterThanOrEqual(401);
  const secret = process.env.CRON_SECRET ?? readFileSync(".env.local", "utf8").match(/^CRON_SECRET=(.*?)\r?$/m)?.[1];
  test.skip(!secret, "CRON_SECRET is not set locally");
  const res = await request.get("/api/cron/crm", { headers: { authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ zoho: false, leads: 0, profiles: 0 });
});

test.describe("at 320px wide", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("the sign-up and profile forms do not scroll sideways", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await noSidewaysScroll(page, "/register");
    await page.getByRole("button", { name: "Use an email link instead of a password" }).click();
    await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
    await noSidewaysScroll(page, "/register (email link)");

    const email = uniqueEmail("narrow");
    await register(page, { name: "Nora Narrow", email });
    await page.goto("/profile");
    await expect(page.getByLabel("Last name")).toBeVisible();
    await noSidewaysScroll(page, "/profile");

    await page.goto("/profile/complete");
    await page.getByRole("group", { name: "Are you affiliated to a host agency?" }).getByText("Yes").click();
    await page.getByRole("group", { name: "Are you affiliated to a consortium?" }).getByText("Yes").click();
    await page.getByRole("group", { name: /seller of travel licence/ }).getByText("Yes").click();
    await page.getByRole("button", { name: "Complete my profile" }).click();
    await expect(page.getByText("Answer this question").first()).toBeVisible();
    await noSidewaysScroll(page, "/profile/complete");

    await adminClient().from("profiles").update({ hub_onboarded_at: null }).eq("email", email);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/welcome/);
    await noSidewaysScroll(page, "/welcome");
  });
});
