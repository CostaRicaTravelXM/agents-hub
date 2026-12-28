import { expect, test, type Page } from "@playwright/test";
import { MODULES } from "@/lib/permissions";
import { QUIZ, createTestCourse } from "./course-fixture";
import { deleteFromMore, openFold, signIn } from "./helpers";
import { as, makeWorkday, type Workday } from "./workday-fixture";

/**
 * "A shorter admin": the Simple and Advanced menu, the one editor pattern, and
 * the lists with nothing in them. Everything on accounts made for the run.
 */
let w: Workday;
const offers: string[] = [];

test.beforeAll(async () => {
  w = await makeWorkday();
});
test.afterAll(async () => {
  await w.db.from("hub_offers").delete().like("title", `%${w.tag}%`);
  await w.clean();
});

const DAILY = ["My day", "Quotes", "Agents", "Notifications", "Home"];
const menu = (page: Page) => page.locator("aside").getByRole("navigation", { name: "Admin" });
const lines = (page: Page) => menu(page).getByRole("group").getByRole("listitem").getByRole("link");
const bar = (page: Page) => page.locator("[data-save-bar]");
const leaving = (page: Page) => page.getByRole("alertdialog", { name: "Leave without saving?" });

/** Opens the test advisor from the search box at the top of Admin. */
async function findAdvisor(page: Page) {
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Search" });
  await search.getByRole("combobox").fill(w.advisor.name);
  await search.getByRole("option", { name: new RegExp(w.advisor.name) }).first().click();
}

async function offer(name: string, more: Record<string, unknown> = {}) {
  const { data, error } = await w.db
    .from("hub_offers")
    .insert({ slug: `e2e-simple-${offers.length}-${w.tag}`, title: `${name} ${w.tag}`, excerpt: "Made by the e2e suite.", status: "draft", sort_order: 900, ...more })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  offers.push(data.id);
  return `/admin/offers/${data.id}`;
}

test("the menu starts Simple, and Advanced is remembered on another device", async ({ browser }) => {
  const page = await as(browser, w.staff.email);
  await page.goto("/admin");
  await expect(lines(page)).toHaveText(DAILY);

  // An Advanced page that is open has its line, marked as the current one.
  await page.goto("/admin/faqs/new");
  await expect(lines(page)).toHaveText([...DAILY, "FAQs"]);
  await expect(menu(page).getByRole("link", { name: "FAQs", exact: true })).toHaveAttribute("aria-current", "page");
  await menu(page).getByRole("link", { name: "Quotes", exact: true }).click();
  await expect(lines(page)).toHaveText(DAILY);

  const size = menu(page).getByRole("group", { name: "Size of the menu" });
  await expect(size.getByRole("button", { name: "Simple" })).toHaveAttribute("aria-pressed", "true");
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.ok());
  await size.getByRole("button", { name: "Advanced" }).click();
  await expect(lines(page)).toHaveCount(MODULES.length + 6);
  await saved;

  // A phone the same person signs in on afterwards.
  const phone = await as(browser, w.staff.email, { width: 375, height: 800 });
  await phone.goto("/admin");
  await phone.getByRole("button", { name: "Open admin menu" }).click();
  const sheet = phone.getByRole("dialog", { name: "Admin portal" });
  await expect(sheet.getByRole("group").getByRole("listitem")).toHaveCount(MODULES.length + 6);
  // The choice is in sight without scrolling, and big enough for a finger.
  const simple = sheet.getByRole("button", { name: "Simple", exact: true });
  await expect(simple).toBeInViewport({ ratio: 0.99 });
  expect((await simple.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await simple.click();
  await expect(sheet.getByRole("group").getByRole("listitem")).toHaveText(DAILY);
  await sheet.getByRole("link", { name: "Agents", exact: true }).click();
  await expect(phone).toHaveURL(/\/admin\/agents$/);
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await w.db.from("hub_staff_prefs").select("menu").eq("user_id", w.staff.id).single()).data?.menu).toBe("simple");

  await page.context().close();
  await phone.context().close();
});

test("with the Simple menu every area still opens by its address and from the search box", async ({ browser }) => {
  test.setTimeout(240_000);
  await w.db.from("hub_staff_prefs").upsert({ user_id: w.staff.id, menu: "simple" });
  const page = await as(browser, w.staff.email);
  for (const href of [...MODULES.map((m) => m.href), "/admin/team", "/admin/roles", "/admin/quotes/daily-email", "/admin/tools/pdf-optimizer", "/admin/tools/email-images"]) {
    await page.goto(href);
    await expect(page, href).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("heading", { level: 1 }), href).toBeVisible();
    await expect(menu(page).locator(`a[href="${href}"]`), href).toHaveAttribute("aria-current", "page");
  }
  await page.goto("/admin/my-day");
  await findAdvisor(page);
  await expect(page).toHaveURL(new RegExp(`/admin/agents/${w.advisor.id}$`));
  await page.context().close();
});

test("a role that writes content has its editors in the Simple menu, and a small role is offered no choice", async ({ browser }) => {
  const writer = await w.person("Wren", `Writer${w.tag}`, await w.role("E2E writer", { home: ["read", "update"], offers: ["read", "create", "update"], overview: ["read"] }));
  const page = await as(browser, writer.email);
  await page.goto("/admin/home");
  await expect(lines(page)).toHaveText(["Home", "Offers"]);
  await menu(page).getByRole("button", { name: "Advanced" }).click();
  await expect(lines(page)).toHaveText(["Home", "Offers", "Overview"]);
  // This role has no access to quotes, and its choice is stored all the same.
  await expect.poll(async () => (await w.db.from("hub_staff_prefs").select("menu").eq("user_id", writer.id).maybeSingle()).data?.menu).toBe("advanced");
  // The menu never widens what a role may open.
  await page.goto("/admin/faqs");
  await expect(page).not.toHaveURL(/faqs/);
  await page.context().close();

  const reader = await w.person("Rae", `Reader${w.tag}`, await w.role("E2E reader", { overview: ["read"], reports: ["read"] }));
  const small = await as(browser, reader.email);
  await small.goto("/admin/overview");
  await expect(lines(small)).toHaveText(["Overview", "Reports"]);
  await expect(menu(small).getByRole("group", { name: "Size of the menu" })).toHaveCount(0);
  await small.context().close();
});

test("a role without access to people reads “The advisor” on the board and in the list", async ({ browser }) => {
  const quote = await w.request("Nameless trip");
  const desk = await w.person("Quinn", `Quotes${w.tag}`, await w.role("E2E quotes only", { quotes: ["read"] }));
  await w.db.from("hub_staff_prefs").upsert({ user_id: desk.id, quotes_view: "board", quotes_scope: "everyone" });
  const page = await as(browser, desk.email);
  await page.goto("/admin/quotes");
  await expect(page.locator("[data-board]").getByRole("link", { name: new RegExp(quote.title) }).first()).toBeVisible();
  await expect(page.locator("[data-board]")).toContainText("The advisor");
  await expect(page.getByText("Deleted account")).toHaveCount(0);
  await page.goto(`/admin/quotes?view=list&q=${encodeURIComponent(quote.title)}`);
  await expect(page.getByRole("row").filter({ hasText: quote.title })).toContainText("The advisor");
  await expect(page.getByText("Deleted account")).toHaveCount(0);
  await page.context().close();
});

test("the editor: what is needed first, a problem inside More options opens it, and the bar says what is saved", async ({ browser }) => {
  const page = await as(browser, w.staff.email);
  await page.goto(await offer("Editor offer"));
  const more = page.locator("[data-more-options]");
  await expect(page.getByRole("button", { name: "Save offer" })).toHaveCount(1);
  await expect(bar(page)).toContainText("All saved");
  await expect(more).not.toHaveAttribute("open");

  // What is filled in is named on the closed line, so nothing hides.
  await openFold(page);
  await page.getByLabel(/^Nights/).fill("4");
  await expect(bar(page)).toContainText("Not saved yet");
  await more.locator("> summary").click();
  await expect(more.locator("> summary")).toContainText("For the advisor’s pitch(filled in)");

  // The browser finds a number out of range: the closed part opens on that field.
  await openFold(page);
  await page.getByLabel(/^Nights/).fill("0");
  await more.locator("> summary").click();
  await expect(more).not.toHaveAttribute("open");
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(more).toHaveAttribute("open");
  await expect(page.getByLabel(/^Nights/)).toBeFocused();
  await expect(page.getByLabel(/^Nights/)).toHaveAttribute("aria-invalid", "true");
  await expect(bar(page).getByRole("alert")).toContainText("Not saved.");

  // The server finds an address another offer has: the same thing happens.
  await offer("Taken offer", { slug: `e2e-taken-${w.tag}` });
  await page.getByLabel(/^Nights/).fill("4");
  await page.getByLabel("Web address").fill(`e2e-taken-${w.tag}`);
  await more.locator("> summary").click();
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(more).toHaveAttribute("open");
  await expect(page.getByLabel("Web address")).toBeFocused();
  await page.getByLabel("Web address").fill(`e2e-own-${w.tag}`);
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(bar(page)).toContainText("All saved");
  await page.context().close();
});

test("a quiz lesson has one Save, and a question with no right answer opens where it is", async ({ browser }) => {
  const course = await createTestCourse();
  try {
    const page = await as(browser, w.staff.email);
    await page.goto(`/admin/lessons/${course.quizLessonId}`);
    const question = (n: number) => page.locator("details").filter({ has: page.getByRole("heading", { name: `Question ${n}`, exact: true }) });
    await expect(question(3)).not.toHaveAttribute("open");
    await expect(question(3).locator("> summary")).toContainText(QUIZ[2].prompt);

    await page.getByRole("button", { name: "Add question" }).click();
    await question(4).getByRole("textbox", { name: "Question", exact: true }).fill("E2E: which coast has more sun in January?");
    await question(4).getByLabel("Answer 1", { exact: true }).fill("The Pacific");
    await question(4).getByLabel("Answer 2", { exact: true }).fill("The Caribbean");
    await question(4).locator("> summary").click();
    await page.getByRole("button", { name: "Save lesson" }).click();
    await expect(bar(page).getByRole("alert")).toContainText("Press the letter of the right answer.");
    await expect(question(4)).toHaveAttribute("open");
    await question(4).getByRole("button", { name: "Mark answer 1 as correct" }).click();
    await page.getByRole("button", { name: "Save lesson" }).click();
    await expect(bar(page)).toContainText("All saved");

    const { data } = await w.db.from("quizzes").select("quiz_questions (prompt, correct)").eq("lesson_id", course.quizLessonId).order("sort_order", { referencedTable: "quiz_questions" }).single();
    expect(data?.quiz_questions).toHaveLength(4);
    expect(data?.quiz_questions[3]).toEqual({ prompt: "E2E: which coast has more sun in January?", correct: ["a"] });
    await page.context().close();
  } finally {
    await course.remove();
  }
});

test("leaving with something not saved asks first: a link, the search box, Back and the tab", async ({ browser }) => {
  const page = await as(browser, w.staff.email);
  await page.goto("/admin/my-day");
  const href = await offer("Leaving offer");
  await page.goto("/admin/offers");
  await page.locator(`a[href="${href}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(href));
  await page.getByLabel("Short description").fill("Changed and not saved.");
  await expect(bar(page)).toContainText("Not saved yet");

  await menu(page).getByRole("link", { name: "My day" }).click();
  await expect(leaving(page)).toBeVisible();
  await leaving(page).getByRole("button", { name: "Stay here" }).click();
  await expect(page).toHaveURL(new RegExp(href));
  await expect(page.getByLabel("Short description")).toHaveValue("Changed and not saved.");

  // Not page.goBack(): that one waits for a page the guard does not let go to.
  await page.evaluate(() => history.back());
  await expect(leaving(page)).toBeVisible();
  await leaving(page).getByRole("button", { name: "Stay here" }).click();
  await expect(page).toHaveURL(new RegExp(href));

  await findAdvisor(page);
  await expect(leaving(page)).toBeVisible();
  await leaving(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/agents/${w.advisor.id}$`));

  // The browser asks in its own words when the tab is closed or reloaded.
  await page.goto(href);
  await expect(page.getByLabel("Short description")).toHaveValue("Made by the e2e suite.");
  await page.getByLabel("Short description").fill("Changed again.");
  const asked = page.waitForEvent("dialog");
  await page.evaluate(() => void setTimeout(() => location.reload()));
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();

  // Once saved nothing asks, and deleting is behind More, with a question.
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(bar(page)).toContainText("All saved");
  await deleteFromMore(page, "Delete this offer");
  await expect(page).toHaveURL(/\/admin\/offers$/);
  await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
  await page.context().close();
});

for (const width of [320, 375]) {
  test(`Save is in reach at ${width} px on every editor, and covers nothing`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await as(browser, w.staff.email, { width, height: 640 });
    for (const href of ["offers", "fam-trips", "books", "faqs", "travel-essentials", "courses", "reports", "groups", "roles"].map((a) => `/admin/${a}/new`).concat("/admin/home")) {
      await page.goto(href);
      const save = bar(page).getByRole("button");
      await expect(save, href).toBeInViewport({ ratio: 0.99 });
      expect((await save.boundingBox())!.height, href).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${href} is no wider than the screen`).toBeLessThanOrEqual(width);
      // At the end of the page the last thing written ends above the bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const gap = await page.evaluate(() => {
        const top = document.querySelector("[data-save-bar]")!.getBoundingClientRect().top;
        const ends = [...document.querySelectorAll("main form > div:first-child, main form details")].map((el) => el.getBoundingClientRect().bottom);
        return top - Math.max(...ends);
      });
      expect(gap, `${href}: nothing is left under the bar`).toBeGreaterThanOrEqual(0);
    }
    await page.context().close();
  });
}

test("a search with no results offers the whole list again, on every list with a search box", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await as(browser, w.staff.email);
  for (const list of ["agents", "faqs", "travel-essentials", "quotes", "notifications"]) {
    await page.goto(`/admin/${list}?q=qwertyzzz`);
    const main = page.locator("main");
    await expect(main.getByText("Nothing found"), list).toBeVisible();
    await main.getByRole("link", { name: "Show the whole list" }).click();
    await expect(page, list).toHaveURL(new RegExp(`/admin/${list}(\\?view=list)?$`));
    await expect(main.getByText("Nothing found"), list).toHaveCount(0);
  }
  await page.context().close();
});

test("an empty list says what it is for, with the button that starts it only for whoever may press it", async ({ browser }) => {
  // A question category with nothing in it is the one list this test can empty without touching real rows.
  const slug = `e2e-empty-${w.tag}`;
  const { error } = await w.db.from("hub_faq_categories").insert({ slug, name: `E2E Empty ${w.tag}`, sort_order: 999 });
  if (error) throw new Error(error.message);
  try {
    const page = await as(browser, w.staff.email);
    await page.goto(`/admin/faqs?category=${slug}`);
    await expect(page.locator("main").getByRole("link", { name: "New question" }).last()).toBeVisible();
    const starts = await page.locator("main").getByRole("link", { name: "New question" }).count();
    await page.context().close();

    const reader = await w.person("Fern", `Faqs${w.tag}`, await w.role("E2E faq reader", { faqs: ["read"] }));
    const other = await (await browser.newContext()).newPage();
    await signIn(other, reader.email);
    await other.goto(`/admin/faqs?category=${slug}`);
    await expect(other.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
    await expect(other.getByRole("link", { name: "New question" })).toHaveCount(0);
    expect(starts).toBeGreaterThan(0);
    await other.context().close();
  } finally {
    await w.db.from("hub_faq_categories").delete().eq("slug", slug);
  }
});
