import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { register, uniqueEmail } from "./helpers";

// Runs with Zoho off (no ZOHO_REFRESH_TOKEN), so the form asks every question
// and nothing is written to the CRM. The Zoho side is covered in tests/unit/profile-sync.test.ts.
test("an advisor completes their profile in the Hub", async ({ page }) => {
  const email = uniqueEmail("complete");
  await register(page, { name: "Paula Profile", email });

  // Asked on Home, never required.
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Your profile is not complete/ }).click();
  await expect(page).toHaveURL(/\/profile\/complete/);
  await expect(page.getByRole("heading", { name: "Complete your profile" })).toBeVisible();

  // Follow-ups appear only when their question says yes.
  await expect(page.getByLabel("Host agency")).toHaveCount(0);
  await expect(page.getByLabel("Licence number")).toHaveCount(0);

  // Sending it half done marks what is missing and keeps what was typed.
  await page.getByLabel("Company name").fill("Paula Travel Co");
  await page.getByLabel("LinkedIn").fill("Paula Profile");
  await page.getByRole("button", { name: "Complete my profile" }).click();
  await expect(page.getByText("This is not a LinkedIn link").or(page.getByText("Paste the link to your LinkedIn page"))).toBeVisible();
  await expect(page.getByText("Answer this question").first()).toBeVisible();
  await expect(page.getByLabel("Company name")).toHaveValue("Paula Travel Co");

  await page.getByLabel("What best describes you?").selectOption("Travel Agent under host agency");
  await page.getByLabel("Where do you work from?").selectOption("Homebased");
  await page.getByLabel("Phone", { exact: true }).fill("+1 305 555 0142");
  await page.getByLabel("LinkedIn").fill("linkedin.com/in/paula-profile");
  await page.getByRole("group", { name: "Are you affiliated to a host agency?" }).getByText("Yes").click();
  await page.getByLabel("Host agency").fill("Paula's New Host Agency");
  await page.getByRole("group", { name: "Are you affiliated to a consortium?" }).getByText("Yes").click();
  await page.getByLabel("Consortium", { exact: true }).selectOption("Another one");
  await page.getByLabel("Consortium name").fill("Coastal Advisors Group");
  await page.getByRole("group", { name: /seller of travel licence/ }).getByText("No", { exact: true }).click();
  await page.getByLabel("IATA number").fill("12345678");
  // Each error goes away as its question is answered.
  await expect(page.getByText("Answer this question")).toHaveCount(0);
  await page.getByRole("button", { name: "Complete my profile" }).click();

  await expect(page.getByRole("heading", { name: "Your profile is complete" })).toBeVisible();

  const db = adminClient();
  const { data: profile } = await db.from("profiles").select("id").eq("email", email).single();
  const { data: row } = await db.from("agent_verifications").select("status, completed_via, answers, crm_synced_at").eq("user_id", profile!.id).single();
  expect(row).toMatchObject({ status: "approved", completed_via: "form", crm_synced_at: null });
  expect(row!.answers).toMatchObject({
    partner_type: "Travel Agent under host agency",
    company: "Paula Travel Co",
    agency_model: "Homebased",
    host_affiliated: "yes",
    host_agency: "Paula's New Host Agency",
    consortium_affiliated: "yes",
    consortium: "Coastal Advisors Group",
    seller_license_required: "no",
    linkedin: "https://linkedin.com/in/paula-profile",
    iata: "12345678",
  });

  // Home stops asking, and the profile page says so.
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Your profile is not complete/ })).toHaveCount(0);
  await page.goto("/profile");
  await expect(page.getByText("Profile completed")).toBeVisible();
});
