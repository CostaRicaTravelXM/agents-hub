import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * The Thanksgiving 2026 gift page is closed. Its links are still in inboxes and
 * on WhatsApp, so they must open Home (Login when signed out), never a 404.
 */
const OLD_LINKS = ["/thanksgiving", "/thanksgiving?ch=email", "/thanksgiving/kit/anything"];

test("signed out, an old Thanksgiving link opens Login and then Home", async ({ page }) => {
  for (const link of OLD_LINKS) {
    const res = await page.goto(link);
    expect(res?.status(), `${link} is not a 404`).toBe(200);
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  }
});

test("signed in, an old Thanksgiving link opens Home", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  for (const link of OLD_LINKS) {
    const res = await page.goto(link);
    expect(res?.status(), `${link} is not a 404`).toBe(200);
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);
    await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();
  }
  // Home no longer offers the gift.
  await expect(page.getByText(/Thanksgiving/i)).toHaveCount(0);
});

test("the gift's own addresses are gone", async ({ request }) => {
  for (const path of ["/api/thanksgiving/kit", "/api/thanksgiving/fam"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect([404, 405], `${path} serves nothing`).toContain(res.status());
  }
});
