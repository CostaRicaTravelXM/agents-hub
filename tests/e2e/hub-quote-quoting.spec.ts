import { expect, test, type Page } from "@playwright/test";
import { as, makeWorkday, shot, type Workday } from "./workday-fixture";
import { holdMinutes } from "./helpers";

/** "Quoting": the stage only the team sees, with its note on the card and on the request. */
let w: Workday;
let page: Page;
let trip: { id: number; title: string };

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await holdMinutes(5);
  w = await makeWorkday();
  trip = await w.request("La Fortuna anniversary");
  await w.request("Uvita whales");
  page = await as(browser, w.staff.email);
});
test.afterAll(async () => {
  await w?.clean();
});

const column = (stage: string) => page.locator(`[data-board] section[data-stage="${stage}"]`);
const card = () => page.locator(`[data-card="${trip.id}"]`);
const steps = () => page.getByRole("list", { name: "Stages" });

test("on the board: moving to Quoting asks for a small note, and the card shows it", async () => {
  await page.goto("/admin/quotes");
  await card().getByRole("button", { name: /^Move/ }).click();
  await page.getByRole("menuitem", { name: "Quoting…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start quoting" });
  await dialog.getByLabel(/What are you working on/).fill("Waiting for the hotel to send its price");
  await shot(page, "quoting-dialog-1440", false);
  await dialog.getByRole("button", { name: "Start quoting" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(column("quoting").locator(`[data-card="${trip.id}"] [data-quoting-note]`)).toContainText("Waiting for the hotel to send its price");
  await expect(card().locator("[data-quoting-note]")).toContainText(w.staff.name);
  await expect(card().locator("[data-owner-cell]"), "who starts it owns it").toContainText("You");
  await expect(card().locator("[data-held]"), "there is nothing to send").toHaveCount(0);
  expect(await w.held(trip.id)).toEqual([]);
  expect((await w.row(trip.id)).status, "the advisor and Zoho stay where they were").toBe("request");
  await shot(page, "quoting-board-1440");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "quoting-board-1280");
  await page.setViewportSize({ width: 1440, height: 900 });

  await card().locator("[data-quoting-note]").click();
  await page.getByRole("dialog").getByLabel(/What are you working on/).fill("The hotel answered, checking tours");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(card().locator("[data-quoting-note]")).toContainText("checking tours");
});

test("the list says Quoting, with the note, and can show only those", async () => {
  await page.goto("/admin/quotes?view=list&stage=quoting");
  const row = page.locator("table tbody tr").filter({ hasText: trip.title });
  await expect(row).toContainText("Quoting");
  await expect(row).toContainText("checking tours");
  await expect(page.locator("table").getByText("Uvita whales")).toHaveCount(0);
});

test("on the request: the stage, the note, and back to Request", async () => {
  await page.goto(`/admin/quotes/${trip.id}`);
  await expect(steps().locator('[aria-current="step"]')).toContainText("Quoting");
  await expect(page.locator("section [data-quoting-note]")).toContainText("checking tours");
  await expect(page.getByRole("button", { name: "Start quoting" })).toHaveCount(0);
  await shot(page, "quoting-request-1440");

  await steps().getByRole("button", { name: /^Request/ }).click();
  await expect(steps().locator('[aria-current="step"]')).toContainText("Request");
  const { data } = await w.db.from("hub_quote_staff_notes").select("body").eq("quote_id", trip.id).eq("kind", "note");
  expect(data).toEqual([{ body: "While quoting: The hotel answered, checking tours" }]);

  await page.getByRole("button", { name: "Start quoting" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start quoting" }).click();
  await expect(page.locator("section [data-quoting-note]"), "the note is optional").toContainText("Add a note");
});

test("on a phone it fits, and the advisor never sees it", async ({ browser }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/admin/quotes/${trip.id}`);
  await expect(page.locator("section [data-quoting-note]")).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await shot(page, "quoting-request-375");
  await page.goto("/admin/quotes");
  await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: /Quoting/ }).click();
  await expect(card()).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await shot(page, "quoting-board-375");

  const theirs = await as(browser, w.advisor.email);
  await theirs.goto(`/quotes/${trip.id}`);
  await expect(theirs.getByRole("heading", { level: 1 })).toContainText("La Fortuna");
  await expect(theirs.getByText(/quoting/i)).toHaveCount(0);
  await theirs.goto("/quotes/new");
  await expect(theirs.getByLabel("Budget per person for the whole trip, in US dollars")).toBeVisible();
  await expect(theirs.getByText("all days together, not per day")).toBeVisible();
  await theirs.getByLabel("Budget per person for the whole trip, in US dollars").scrollIntoViewIfNeeded();
  await shot(theirs, "budget-1440", false);
  await theirs.context().close();
});
