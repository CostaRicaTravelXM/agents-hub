import { expect, test, type Page } from "@playwright/test";
import { as, makeWorkday, shot, type Workday } from "./workday-fixture";
import { holdMinutes } from "./helpers";

/** The staff workday on a phone, at 320 and 375 px: nothing runs off the side, and everything works with a finger. */
let w: Workday;
let r: Awaited<ReturnType<Workday["requests"]>>;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  test.setTimeout(120_000);
  await holdMinutes(5);
  w = await makeWorkday();
  r = await w.requests();
  await w.db.from("hub_saved_replies").insert({ title: `Received ${w.tag}`, body: "Hi [Advisor’s first name], we are working on [Trip name]." });
});
test.afterAll(async () => {
  await w?.clean();
});

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "nothing off the side").toBeLessThanOrEqual(0);

for (const width of [320, 375]) {
  test(`My day, the board, saved replies and search at ${width} px`, async ({ browser }) => {
    const page = await as(browser, w.staff.email, { width, height: 720 });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/my-day$/);
    await expect(page.locator("[data-list=first_answer]").getByRole("link", { name: r.mine.title })).toBeVisible();
    await fits(page);
    await shot(page, `my-day-${width}`);

    // One column at a time, chosen by its stage; the card is followed to its new one.
    await page.goto("/admin/quotes");
    const stages = page.getByRole("group", { name: "Stage" });
    await expect(page.locator("section[data-stage]").filter({ visible: true })).toHaveCount(1);
    await stages.getByRole("button", { name: /Accepted/ }).click();
    await expect(page.locator(`[data-card="${r.accepted.id}"]`)).toBeVisible();
    await stages.getByRole("button", { name: /Request/ }).click();
    const card = page.locator(`[data-card="${r.mine.id}"]`);
    await fits(page);
    await shot(page, `board-${width}`);
    for (const b of await page.locator("[data-board] button").filter({ visible: true }).all()) expect((await b.boundingBox())!.height, "easy to press").toBeGreaterThanOrEqual(44);
    await card.getByRole("button", { name: /^Move/ }).click();
    await page.getByRole("menuitem", { name: "Changes" }).click();
    await expect(stages.getByRole("button", { name: /Changes/ })).toHaveAttribute("aria-pressed", "true");
    await expect(card.locator("[data-held]")).toBeVisible();
    await fits(page);
    await card.getByRole("button", { name: /^Undo/ }).click();
    await expect(stages.getByRole("button", { name: /Request/ })).toHaveAttribute("aria-pressed", "true");
    await expect(card).toBeVisible();

    await page.goto("/admin/quotes/saved-replies");
    await expect(page.getByText(`Received ${w.tag}`)).toBeVisible();
    await fits(page);
    await shot(page, `saved-replies-${width}`);
    await page.goto(`/admin/quotes/${r.mine.id}`);
    await page.getByRole("button", { name: "Saved replies" }).click();
    await page.getByRole("menuitem", { name: `Received ${w.tag}` }).click();
    await expect(page.getByLabel(/^Reply to/)).toHaveValue(`Hi Marisol, we are working on ${r.mine.title}.`);
    await shot(page, `reply-${width}`, false);
    await page.getByLabel(/^Reply to/).fill("");

    await page.getByRole("button", { name: "Search people and requests" }).filter({ visible: true }).click();
    const dialog = page.getByRole("dialog", { name: "Search" });
    await dialog.getByRole("combobox").fill(w.advisor.email);
    await expect(dialog.getByRole("option").first()).toContainText(w.advisor.name);
    await fits(page);
    await shot(page, `search-${width}`, false);
    await dialog.getByRole("option", { name: new RegExp(r.replied.title) }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/quotes/${r.replied.id}$`));
    await page.context().close();
  });
}
