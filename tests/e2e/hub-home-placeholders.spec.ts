import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * Home never shows an empty box: a FAM trip tile or a "Current offers" row whose
 * picture is missing, or cannot be loaded, shows a soft panel with the module's icon.
 * Every picture is made to fail here, so the test does not depend on what is stored.
 */
test("a picture that cannot be loaded gives way to the branded placeholder on Home", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.route("**/_next/image**", (route) => route.abort());
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();

  for (const [section, kind] of [["fam_trips", "trip"], ["offers", "offer"]] as const) {
    const area = page.locator(`[data-home-section="${section}"]`);
    if (!(await area.count())) continue; // Nothing published, or the section is switched off in Admin > Home.
    await area.scrollIntoViewIfNeeded();
    const items = area.locator("li").filter({ visible: true });
    const shown = await items.count();
    expect(shown).toBeGreaterThan(0);
    const placeholders = area.locator(`[data-home-placeholder="${kind}"]`).filter({ visible: true });
    await expect(placeholders, `every ${kind} shows the placeholder`).toHaveCount(shown);
    await expect(area.locator("img").filter({ visible: true })).toHaveCount(0);
    // It fills the frame the picture would have had, and it is not the old dark or grey box.
    const frame = await placeholders.first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      const p = el.parentElement!.getBoundingClientRect();
      return { fills: Math.abs(r.width - p.width) <= 1 && Math.abs(r.height - p.height) <= 1, bg: getComputedStyle(el).backgroundColor, icon: Boolean(el.querySelector("svg")) };
    });
    expect(frame.fills).toBe(true);
    expect(frame.icon).toBe(true);
    expect(["rgb(245, 245, 243)", "rgb(61, 55, 51)", "rgb(29, 26, 24)", "rgba(0, 0, 0, 0)"]).not.toContain(frame.bg);
  }
  // The learning card's small picture gives way to its own placeholder too.
  const thumb = page.locator('[data-home-section="lead"] [data-learning-thumb]');
  if (await thumb.count()) {
    await expect(thumb.locator('[data-home-placeholder="course"]')).toBeVisible();
    await expect(thumb.locator("img")).toHaveCount(0);
  }
  // The titles are still there to read and tap.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/home-placeholders.png` });
});
