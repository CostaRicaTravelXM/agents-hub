import { expect, test } from "@playwright/test";
import { ADVISOR_PAGES, STAFF_PAGES, button, card, touring, tourShot, walk } from "./tour-steps";
import { makeWorkday, type Workday } from "./workday-fixture";

/** The short tours on a phone: at every step the card sits above the bars and what it points at is in view above it. */
let w: Workday;
let r: Awaited<ReturnType<Workday["requests"]>>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  w = await makeWorkday();
  r = await w.requests();
});
test.afterAll(async () => {
  await w?.clean();
});

for (const [width, height] of [
  [320, 568],
  [375, 720],
] as const) {
  test(`nothing overlaps at ${width} px`, async ({ browser }) => {
    test.setTimeout(420_000);
    await w.db.from("hub_tours").delete().in("user_id", [w.advisor.id, w.staff.id]);
    const advisor = await touring(browser, w.advisor.email, { viewport: { width, height } });
    for (const [href, name] of [...ADVISOR_PAGES, [`/quotes/${r.expiring.id}`, "hub.quote"] as (typeof ADVISOR_PAGES)[number]]) await test.step(name, () => walk(advisor, href, name));
    await advisor.context().close();
    const staff = await touring(browser, w.staff.email, { viewport: { width, height } });
    for (const [href, name] of [[`/admin/quotes/${r.mine.id}`, "admin.quote"] as (typeof STAFF_PAGES)[number], ...STAFF_PAGES]) await test.step(name, () => walk(staff, href, name));
    await staff.context().close();
  });
}

test("with the text of the phone at 200%, every button of the card can be reached", async ({ browser }) => {
  await w.db.from("hub_tours").delete().in("user_id", [w.advisor.id, w.staff.id]);
  for (const [email, href] of [
    [w.advisor.email, "/dashboard"],
    [w.staff.email, `/admin/quotes/${r.mine.id}`],
  ]) {
    const page = await touring(browser, email, { viewport: { width: 320, height: 640 } });
    await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>html,body{-webkit-text-size-adjust:200%!important;text-size-adjust:200%!important}</style>")));
    await page.goto(href);
    await expect(card(page)).toBeVisible();
    await button(page, "Next").click();
    const text = card(page).locator("[aria-live]");
    expect((await text.boundingBox())!.height, "the text is really larger").toBeGreaterThan(100);
    await tourShot(page, `text-200-${href.startsWith("/admin") ? "admin-quote" : "home"}-320`);
    await expect(button(page, "Next")).toBeInViewport({ ratio: 0.99 });
    for (const name of ["Back", "Next", "Skip this tour", "Skip all tours"]) {
      await button(page, name).scrollIntoViewIfNeeded();
      await expect(button(page, name)).toBeInViewport({ ratio: 0.99 });
      expect(await button(page, name).evaluate((b) => b.scrollWidth <= b.clientWidth + 1), `"${name}" is not cut`).toBe(true);
    }
    const box = (await card(page).locator("> [tabindex]").boundingBox())!;
    const bars = await page.evaluate(() => Math.min(innerHeight, ...[...document.querySelectorAll("[data-bottom-bar]")].map((b) => b.getBoundingClientRect()).filter((b) => b.height > 0).map((b) => b.top)));
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(bars);
    await page.context().close();
  }
});

test("the card on Home, the note about something new and the menu at 375 px", async ({ browser }) => {
  await w.db.from("hub_tours").delete().in("user_id", [w.advisor.id, w.staff.id]);
  await w.db.from("hub_tours").insert([
    { user_id: w.advisor.id, tour: "hub.all", status: "skipped", version: 1 },
    { user_id: w.staff.id, tour: "admin.quote", status: "finished", version: 1 },
  ]);
  const advisor = await touring(browser, w.advisor.email, { viewport: { width: 375, height: 720 } });
  await advisor.goto("/dashboard");
  await expect(advisor.locator("[data-getting-started]")).toBeVisible();
  await tourShot(advisor, "getting-started-375");
  await advisor.context().close();
  const staff = await touring(browser, w.staff.email, { viewport: { width: 375, height: 720 } });
  await staff.goto(`/admin/quotes/${r.mine.id}`);
  await expect(button(staff, "Got it")).toBeInViewport({ ratio: 0.99 });
  await tourShot(staff, "what-is-new-375");
  await button(staff, "Got it").click();
  // The menu of the phone holds "Show me around again" too.
  await staff.getByRole("button", { name: "Open admin menu" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Show me around again" }).click();
  await expect(staff.locator('dialog[data-tour-card="admin.my-day"]')).toBeVisible();
  await staff.context().close();
});
