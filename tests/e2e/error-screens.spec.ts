import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * When a page inside the Hub breaks, the advisor keeps the menu and gets a plain
 * message with "Try again" and "Go to Home". The test breaks a page from the
 * browser: the sideways-scrolling rows on Home and in Learning mark their faded
 * edges with a `data-more-start` attribute as they appear, and here that call
 * throws while `window.__breakRails` is on. No test code lives in the app.
 */
async function breakRails(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __breakRails?: boolean };
    w.__breakRails = true;
    const original = Element.prototype.toggleAttribute;
    Element.prototype.toggleAttribute = function (name: string, force?: boolean) {
      if (w.__breakRails && name === "data-more-start") throw new Error("E2E: this page is broken on purpose");
      return original.call(this, name, force);
    };
  });
}

for (const [path, ready] of [
  ["/dashboard", "What would you like to do today?"],
  ["/courses", "Masterclasses"],
] as const) {
  test(`a broken page at ${path} keeps the menu and offers a way out`, async ({ page }) => {
    await signIn(page, "agent@travelxm.test");
    await breakRails(page);
    await page.goto(path);

    await expect(page.getByRole("heading", { name: "This page could not be loaded" })).toBeVisible();
    await expect(page.getByText("Something went wrong on our side. Trying again usually fixes it.")).toBeVisible();
    // The shell is still there: the advisor can go anywhere else.
    const nav = page.getByRole("navigation", { name: "Main" }).first();
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "FAM Trips", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Go to Home" })).toHaveAttribute("href", "/dashboard");

    // The cause goes away, and "Try again" brings the page back without a reload.
    await page.evaluate(() => {
      (window as unknown as { __breakRails?: boolean }).__breakRails = false;
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "This page could not be loaded" })).toHaveCount(0);
  });
}
