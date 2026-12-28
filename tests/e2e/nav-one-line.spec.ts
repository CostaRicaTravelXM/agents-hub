import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";
import { makeWorkday, type Workday } from "./workday-fixture";

/**
 * Every name in the navigation sits on one line: the sidebar, the phone tab bar, the More
 * sheet, the admin menu and the account block. The names are fixed, so they must also fit
 * without being cut; only a person's own name or email may end in "…".
 */
type Label = { text: string; lines: number; cut: boolean; person: boolean; tall: boolean };

async function labels(page: Page, root: string): Promise<Label[]> {
  return page.locator(root).first().evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("[data-nav-label]")]
      .filter((n) => n.getBoundingClientRect().width > 0)
      .map((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        const style = getComputedStyle(n);
        const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.6;
        return {
          text: n.textContent ?? "",
          lines: tops.size,
          cut: n.scrollWidth > n.clientWidth + 1,
          person: n.dataset.navLabel === "user",
          // A badge is a pill taller than its text, so only plain text is held to one line-height.
          tall: !style.display.includes("flex") && n.getBoundingClientRect().height > lineHeight + 1,
        };
      }),
  );
}

function expectOneLine(found: Label[], where: string, atLeast: number) {
  expect(found.length, `${where}: labels found`).toBeGreaterThanOrEqual(atLeast);
  for (const l of found) {
    expect(l.lines, `${where}: "${l.text}" is on one line`).toBe(1);
    expect(l.tall, `${where}: "${l.text}" is one line high`).toBe(false);
    if (!l.person) expect(l.cut, `${where}: "${l.text}" is not cut`).toBe(false);
  }
}

const DESKTOP = [
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
] as const;
const PHONE = [
  [320, 640],
  [375, 812],
  [430, 932],
] as const;

test("advisor navigation: every label is on one line, sidebar, tab bar and More sheet", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  for (const [width, height] of DESKTOP) {
    await page.setViewportSize({ width, height });
    await page.goto("/travel-essentials");
    await expect(page.locator("aside").getByRole("link", { name: /Travel Essentials/ })).toBeVisible();
    expectOneLine(await labels(page, "aside"), `advisor sidebar at ${width}px`, 12);
  }
  // A short screen scrolls the links, and a classic Windows scrollbar takes 15px from them.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/travel-essentials");
  await page.addStyleTag({ content: "aside nav[aria-label='Main'] { margin-right: 15px; }" });
  expectOneLine(await labels(page, "aside"), "advisor sidebar beside a 15px scrollbar", 11);

  for (const [width, height] of PHONE) {
    await page.setViewportSize({ width, height });
    await page.goto("/travel-essentials");
    const bar = page.getByRole("navigation", { name: "Main" }).filter({ has: page.getByRole("button", { name: "More" }) });
    await expect(bar).toBeVisible();
    expectOneLine(await labels(page, "nav.fixed[aria-label='Main']"), `tab bar at ${width}px`, 5);
    await bar.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
    expectOneLine(await labels(page, "[role='dialog']"), `More sheet at ${width}px`, 8);
  }
});

/** Made by the admin test, taken away whatever happens to it. */
let w: Workday | undefined;
test.afterAll(() => w?.clean());

test("admin navigation: every label is on one line, sidebar and phone menu", async ({ page }) => {
  // The whole menu, on an account of its own: the Simple one is the start of the same list.
  w = await makeWorkday();
  await w.db.from("hub_staff_prefs").upsert({ user_id: w.staff.id, menu: "advanced" });
  await w.db.from("profiles").update({ hub_onboarded_at: new Date().toISOString() }).eq("id", w.staff.id);
  await signIn(page, w.staff.email);
  for (const [width, height] of DESKTOP) {
    await page.setViewportSize({ width, height });
    await page.goto("/admin/travel-essentials");
    await expect(page.locator("aside").getByRole("link", { name: "Travel Essentials" })).toBeVisible();
    expectOneLine(await labels(page, "aside"), `admin sidebar at ${width}px`, 22);
    await expect(page.locator("aside").getByText("Role: Admin")).toBeVisible();
    // Staff also see the Hub sidebar. Their way into Admin is the switch on top, not a row under the modules.
    await page.goto("/dashboard");
    await expect(page.locator("aside").getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Admin", exact: true })).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: "Admin portal" })).toHaveCount(0);
    expectOneLine(await labels(page, "aside"), `staff Hub sidebar at ${width}px`, 14);
  }
  for (const [width, height] of PHONE) {
    await page.setViewportSize({ width, height });
    await page.goto("/admin/travel-essentials");
    await page.getByRole("button", { name: "Open admin menu" }).click();
    await expect(page.getByRole("dialog", { name: "Admin portal" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Admin portal" }).getByText("Role: Admin")).toBeVisible();
    expectOneLine(await labels(page, "[role='dialog']"), `admin menu at ${width}px`, 22);
  }
});

/** The Agents view / Admin switch at the top of the navigation, for the TravelXM team only. */
test("the view switch takes an admin to the admin area and back", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto("/dashboard");
  const hubSwitch = page.locator("aside").getByRole("navigation", { name: "Switch view" });
  await expect(hubSwitch.getByRole("link", { name: "Agents view" })).toHaveAttribute("aria-current", "page");
  expect((await hubSwitch.getByRole("link", { name: "Admin" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await hubSwitch.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/my-day$/);
  const adminSwitch = page.locator("aside").getByRole("navigation", { name: "Switch view" });
  await expect(adminSwitch.getByRole("link", { name: "Admin", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(adminSwitch.getByRole("link", { name: "Agents view" })).not.toHaveAttribute("aria-current", "page");

  await adminSwitch.getByRole("link", { name: "Agents view" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("aside").getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Agents view" })).toHaveAttribute("aria-current", "page");

  // On a phone: at the top of the More sheet, and at the top of the admin menu.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await sheet.getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/my-day$/);
  await page.getByRole("button", { name: "Open admin menu" }).click();
  const menu = page.getByRole("dialog", { name: "Admin portal" });
  await expect(menu.getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Admin", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("link", { name: "Back to the Hub" })).toBeVisible();
  await menu.getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Agents view" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an advisor gets no view switch and no way into the admin area", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto("/dashboard");
  await expect(page.locator("aside").getByRole("link", { name: "Home", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Switch view" })).toHaveCount(0);
  await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.getByRole("link", { name: /Books/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Switch view" })).toHaveCount(0);
  await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
});

test("a content manager sees the view switch", async ({ page }) => {
  await signIn(page, "content@travelxm.test");
  await page.goto("/dashboard");
  const hubSwitch = page.locator("aside").getByRole("navigation", { name: "Switch view" });
  await expect(hubSwitch.getByRole("link", { name: "Agents view" })).toHaveAttribute("aria-current", "page");
  await hubSwitch.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.locator("aside").getByRole("navigation", { name: "Switch view" }).getByRole("link", { name: "Admin", exact: true })).toHaveAttribute("aria-current", "page");
});
