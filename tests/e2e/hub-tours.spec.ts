import { expect, test, type Page } from "@playwright/test";
import { TOURS } from "../../lib/hub/tours";
import { restoreHome, setHome, snapshotHome, type HomeRow } from "./home-settings";
import { PASSWORD } from "./helpers";
import { ADVISOR_PAGES, STAFF_PAGES, button, card, expectClear, rows, texts, touring, tourShot, walk } from "./tour-steps";
import { makeWorkday, type Workday } from "./workday-fixture";

/** Guided first use: the short tours, the note about something new, the "Getting started" card and what Admin shows of them. */
let w: Workday;
let home: HomeRow;
let r: Awaited<ReturnType<Workday["requests"]>>;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  test.setTimeout(120_000);
  home = await snapshotHome();
  w = await makeWorkday();
  r = await w.requests();
});
test.beforeEach(async () => {
  await w.db.from("hub_tours").delete().in("user_id", [w.advisor.id, w.staff.id, w.colleague.id]);
});
test.afterAll(async () => {
  await restoreHome(home);
  await w?.clean();
});

const said = (page: Page) => card(page).locator("[aria-live]");
/** The moment a tour would have appeared has passed. */
const noTour = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await expect(card(page)).toHaveCount(0);
};
const row = async (id: string, tour: string) => (await rows(id)).find((x) => x.tour === tour);

test("a tour from the first step to the last, and Back; then never again, on any device", async ({ browser }) => {
  const page = await touring(browser, w.advisor.email);
  const steps = texts("hub.home");
  await page.goto("/dashboard");
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toHaveAccessibleName("Home");
  await expect(card(page)).toHaveAccessibleDescription(steps[0]);
  await expect(card(page).getByText(`1 of ${steps.length}`)).toBeVisible();
  await expect(button(page, "Back")).toHaveCount(0);
  await button(page, "Next").click();
  await expect(said(page)).toHaveText(steps[1]);
  await button(page, "Back").click();
  await expect(said(page)).toHaveText(steps[0]);
  for (const text of steps.slice(1)) {
    await button(page, "Next").click();
    await expect(said(page)).toHaveText(text);
    await expectClear(page, text);
  }
  await expect(button(page, "Next")).toHaveCount(0);
  await button(page, "Done").click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => row(w.advisor.id, "hub.home")).toMatchObject({ status: "finished", version: 1, last_step: "bell" });

  await page.reload();
  await noTour(page);
  const other = await touring(browser, w.advisor.email);
  await other.goto("/dashboard");
  await noTour(other);
  await other.context().close();
  await page.context().close();
});

test("a page left open elsewhere does not show what was finished meanwhile", async ({ browser }) => {
  const page = await touring(browser, w.advisor.email);
  await page.goto("/tools");
  await expect(card(page)).toBeVisible();
  const other = await touring(browser, w.advisor.email);
  await other.route("**/*", async (route) => {
    // Between the page and its question to the server, the tour is finished on the first device.
    if (route.request().method() === "POST" && route.request().url().endsWith("/tools")) await w.db.from("hub_tours").update({ status: "finished" }).eq("user_id", w.advisor.id);
    await route.continue();
  });
  await other.goto("/tools");
  await noTour(other);
  await other.context().close();
  await page.context().close();
});

test("left halfway, it goes on where it was", async ({ browser }) => {
  const page = await touring(browser, w.advisor.email);
  await page.goto("/dashboard");
  await button(page, "Next").click();
  await button(page, "Next").click();
  await expect.poll(() => row(w.advisor.id, "hub.home")).toMatchObject({ status: "started", last_step: "home-modules" });
  await page.reload();
  await expect(said(page)).toHaveText(texts("hub.home")[2]);
  await page.context().close();
});

test("“Skip this tour” closes one; “Skip all tours” closes them all and says how to get them back", async ({ browser }) => {
  const page = await touring(browser, w.advisor.email);
  await page.goto("/tools");
  await button(page, "Skip this tour").click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => row(w.advisor.id, "hub.tools")).toMatchObject({ status: "skipped", last_step: "page-title" });
  await page.reload();
  await noTour(page);

  await page.goto("/faqs");
  await button(page, "Skip all tours").click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText("To see them again, press “Show me around again”.")).toBeVisible();
  await page.goto("/profile");
  await noTour(page);
  const other = await touring(browser, w.advisor.email);
  await other.goto("/dashboard");
  await noTour(other);
  await other.context().close();
  await page.context().close();
});

test("keyboard only: the page behind stays out of reach, Escape skips, and the focus goes back", async ({ browser }) => {
  const page = await touring(browser, w.advisor.email);
  await page.goto("/faqs");
  const search = page.getByRole("searchbox");
  await search.focus();
  await expect(card(page)).toBeVisible();
  const inside = () => page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest("dialog[data-tour-card]")));
  // The card takes the focus itself: the space bar meant for the page presses nothing.
  await page.keyboard.press("Space");
  await expect(said(page)).toHaveText(texts("hub.faqs")[0]);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(), "Tab stays in the card").toBe(true);
  }
  await button(page, "Next").focus();
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText(texts("hub.faqs")[1]);
  await page.keyboard.press("Shift+Tab");
  await expect(button(page, "Back")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText(texts("hub.faqs")[0]);
  await expect(button(page, "Next")).toBeFocused();
  // Nothing behind the card can be pressed.
  await expect(search.click({ timeout: 1000 })).rejects.toThrow();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect.poll(() => row(w.advisor.id, "hub.faqs")).toMatchObject({ status: "skipped" });
  await page.context().close();
});

test("a step whose part is not there is left out, and a tour with none does not start", async ({ browser }) => {
  const newcomer = await w.person("Nora", `New${w.tag}`, { hub_onboarded_at: new Date().toISOString() });
  await w.db.from("agent_verifications").upsert({ user_id: newcomer.id, status: "approved", answers: {}, reviewed_at: new Date().toISOString() });
  // Home without its learning card, as Admin > Home can leave it.
  await setHome({ layout: { sections: [{ id: "lead", visible: false }] } });
  const page = await touring(browser, newcomer.email);
  await page.goto("/dashboard");
  await expect(card(page).getByText("1 of 4")).toBeVisible();
  await button(page, "Next").click();
  await expect(said(page)).toHaveText(TOURS["hub.home"].steps[2].text);
  await restoreHome(home);
  // No request yet: no list and no views to point at.
  await page.goto("/quotes");
  await expect(card(page)).toBeVisible();
  await expect(said(page)).toHaveText(TOURS["hub.quotes"].steps[0].text);
  await expect(card(page).getByText("1 of 2")).toBeVisible();

  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>[data-tour]{display:none!important}</style>")));
  await page.goto("/tools");
  await noTour(page);
  expect(await row(newcomer.id, "hub.tools")).toBeUndefined();
  await page.context().close();
});

test("nothing before the profile is complete, over an open dialog, or for the team in Agents view", async ({ browser }) => {
  const early = await w.person("Eva", `Early${w.tag}`, { hub_onboarded_at: new Date().toISOString() });
  const page = await touring(browser, early.email);
  await page.goto("/tools");
  await noTour(page);
  await page.context().close();

  const staff = await touring(browser, w.staff.email);
  await staff.goto("/tools");
  await noTour(staff);
  // Opened to do one step: its dialog is there, and no tour.
  await staff.goto(`/admin/quotes/${r.mine.id}?step=close`);
  await expect(staff.getByRole("dialog")).toBeVisible();
  await noTour(staff);
  // Search opened before the tour had time to begin: it waits until search is closed.
  await staff.goto("/admin/my-day", { waitUntil: "commit" });
  await staff.keyboard.press("Control+k");
  if (await staff.getByRole("dialog").count()) {
    await staff.waitForTimeout(1500);
    await expect(card(staff)).toHaveCount(0);
    await staff.keyboard.press("Escape");
  }
  await expect(card(staff)).toBeVisible();
  expect((await rows(w.staff.id)).map((x) => x.tour)).toEqual(["admin.my-day"]);
  await staff.context().close();
});

test("“Show me around again”, for an advisor and for the team, brings back their own tours only", async ({ browser }) => {
  await w.db.from("hub_tours").insert([
    { user_id: w.advisor.id, tour: "hub.all", status: "skipped" },
    { user_id: w.advisor.id, tour: "hub.home", status: "finished" },
    { user_id: w.staff.id, tour: "admin.all", status: "skipped" },
    { user_id: w.staff.id, tour: "admin.my-day", status: "finished" },
    { user_id: w.colleague.id, tour: "admin.all", status: "skipped" },
  ]);
  const page = await touring(browser, w.advisor.email);
  await page.goto("/profile");
  await noTour(page);
  await page.getByRole("button", { name: "Show me around again" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(said(page)).toHaveText(texts("hub.home")[0]);
  await page.context().close();

  const staff = await touring(browser, w.staff.email);
  await staff.goto("/admin/my-day");
  await noTour(staff);
  await staff.getByRole("button", { name: "Show me around again" }).click();
  await expect(staff.locator('dialog[data-tour-card="admin.my-day"]')).toBeVisible();
  // The shortcut for search waits too: one thing at a time.
  await staff.keyboard.press("Control+k");
  await staff.waitForTimeout(400);
  await expect(staff.locator('[role="dialog"]')).toHaveCount(1);
  expect(await rows(w.colleague.id)).toHaveLength(1);
  await staff.context().close();
});

test("what is new: one note, once, to someone who knows the section", async ({ browser }) => {
  await w.db.from("hub_tours").insert({ user_id: w.staff.id, tour: "admin.quote", status: "skipped", version: 1, last_step: "quote-side" });
  const page = await touring(browser, w.staff.email);
  await page.goto(`/admin/quotes/${r.mine.id}`);
  await expect(card(page)).toHaveAccessibleName("New in Quote request");
  await expect(said(page)).toHaveText(TOURS["admin.quote"].news.text);
  await expect(button(page, "Skip this tour")).toHaveCount(0);
  await expectClear(page, "the note");
  await tourShot(page, "what-is-new-1440");
  await button(page, "Got it").click();
  await expect(card(page)).toHaveCount(0);
  // How the tour itself ended stays as it was.
  await expect.poll(() => row(w.staff.id, "admin.quote")).toEqual({ tour: "admin.quote", status: "skipped", version: 2, last_step: "quote-side" });
  await page.reload();
  await noTour(page);
  await page.context().close();
});

test("the undo bar has its own step while something waits to be sent", async ({ browser }) => {
  const page = await touring(browser, w.staff.email);
  await page.goto(`/admin/quotes/${r.accepted.id}`);
  await expect(card(page).getByText("1 of 4")).toBeVisible();
  await button(page, "Skip this tour").click();
  await page.locator('[data-tour="quote-main"]').filter({ visible: true }).click();
  await page.getByRole("dialog").getByRole("button").last().click();
  await expect(page.locator("[data-hold-bar]")).toBeVisible();
  await w.db.from("hub_tours").delete().eq("user_id", w.staff.id);
  await walk(page, `/admin/quotes/${r.accepted.id}`, "admin.quote");
  await page.context().close();
});

test("“Getting started”: three ticks from what the advisor did, gone when all are done or hidden", async ({ browser }) => {
  const { id, email } = await w.person("Gala", `Start${w.tag}`, { hub_onboarded_at: new Date().toISOString() });
  const page = await touring(browser, email);
  const started = page.locator("[data-getting-started]");
  const done = started.locator("[data-done]");
  await page.goto("/dashboard");
  await expect(started.getByText("0 of 3 done")).toBeVisible();
  await expect(started.getByRole("link", { name: "Finish your profile" })).toHaveAttribute("href", /^\/profile\/complete/);
  await expect(started.getByRole("link", { name: "Request your first quote" })).toHaveAttribute("href", "/quotes/new");
  // Right under the greeting, before every section Admin orders.
  expect(await page.evaluate(() => document.querySelector("main header h1")!.closest("header")!.nextElementSibling!.hasAttribute("data-getting-started"))).toBe(true);
  await started.getByRole("link", { name: "Open your first masterclass" }).click();
  await expect(page).toHaveURL(/\/courses$/);

  await w.db.from("agent_verifications").upsert({ user_id: id, status: "approved", answers: {}, reviewed_at: new Date().toISOString() });
  await w.db.from("hub_tours").insert({ user_id: id, tour: "hub.all", status: "skipped" });
  await page.goto("/dashboard");
  await expect(done).toHaveCount(1);
  await expect(done).toHaveAttribute("data-first-step", "profile");
  await tourShot(page, "getting-started-1440");
  const { data: course } = await w.db.from("courses").select("id").eq("status", "published").limit(1).single();
  await w.db.from("enrollments").insert({ user_id: id, course_id: course!.id });
  await page.reload();
  await expect(done).toHaveCount(2);

  // Hidden on one device, hidden on all, and the tours are not touched by it.
  await started.getByRole("button", { name: "Hide this card" }).click();
  await expect(started).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hi Gala" })).toBeVisible();
  await expect(started).toHaveCount(0);
  expect((await rows(id)).map((x) => x.tour)).toEqual(["card.getting-started", "hub.all"]);
  await w.db.from("hub_tours").delete().eq("user_id", id).eq("tour", "card.getting-started");
  await page.reload();
  await expect(started).toBeVisible();
  await w.db.from("hub_quote_requests").update({ agent_id: id }).eq("id", r.theirs.id);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hi Gala" })).toBeVisible();
  await expect(started).toHaveCount(0);
  await page.context().close();
});

test("Admin shows how far people got, without staff or test accounts", async ({ browser }) => {
  // An address of a real kind that can never receive mail. The accounts of the other tests end in .test and are not counted.
  const real = async (name: string) => {
    const { data, error } = await w.db.auth.admin.createUser({ email: `${name}.${w.tag}@tours.invalid`, password: PASSWORD, email_confirm: true, user_metadata: { first_name: name, last_name: "Tours" } });
    if (error) throw error;
    await w.db.from("profiles").update({ hub_onboarded_at: new Date().toISOString() }).eq("id", data.user!.id);
    return data.user!.id;
  };
  const people = [await real("one"), await real("two")];
  try {
    const page = await touring(browser, w.staff.email);
    await w.db.from("hub_tours").insert({ user_id: w.staff.id, tour: "admin.all", status: "skipped" });
    const cells = async () => {
      await page.goto("/admin/overview/tours");
      await expect(page.getByRole("heading", { name: "First steps and tours" })).toBeVisible();
      return (await page.locator('[data-tour-results="hub"] [data-tour-row="Tools"] td').allTextContents()).slice(1, 5).map(Number);
    };
    const before = await cells();
    const [a, b, c, d] = before.length ? before : [0, 0, 0, 0];
    await w.db.from("hub_tours").insert([
      { user_id: people[0], tour: "hub.tools", status: "finished", last_step: "tool-about" },
      { user_id: people[1], tour: "hub.tools", status: "started", last_step: "tool" },
      { user_id: w.advisor.id, tour: "hub.tools", status: "skipped", last_step: "page-title" },
    ]);
    expect(await cells()).toEqual([a + 1 + 1, b + 1, c, d + 1]);
    await expect(page.locator('[data-tour-row="Tools"]')).toContainText(TOURS["hub.tools"].steps[1].text);
    await expect(page.locator("[data-first-steps]")).toContainText("Opened a masterclass");
    await tourShot(page, "admin-results-1440");
    await page.setViewportSize({ width: 375, height: 720 });
    await tourShot(page, "admin-results-375");
    await page.goto("/admin/overview");
    await expect(page.getByRole("link", { name: "First steps and tours" })).toBeVisible();
    await page.context().close();
  } finally {
    for (const id of people) await w.db.auth.admin.deleteUser(id);
  }
});

test("every tour on a computer: the card is on screen and beside what it points at", async ({ browser }) => {
  test.setTimeout(420_000);
  const advisor = await touring(browser, w.advisor.email);
  for (const [href, name] of [...ADVISOR_PAGES, [`/quotes/${r.expiring.id}`, "hub.quote"] as (typeof ADVISOR_PAGES)[number]]) await test.step(name, () => walk(advisor, href, name));
  await advisor.context().close();
  const staff = await touring(browser, w.staff.email);
  for (const [href, name] of [[`/admin/quotes/${r.mine.id}`, "admin.quote"] as (typeof STAFF_PAGES)[number], ...STAFF_PAGES]) await test.step(name, () => walk(staff, href, name));
  await staff.context().close();
});
