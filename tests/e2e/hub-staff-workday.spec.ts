import { expect, test, type Page } from "@playwright/test";
import { as, makeWorkday, shot, type Workday } from "./workday-fixture";
import { deleteFromMore, fromMore, holdMinutes } from "./helpers";

/**
 * The staff workday: "My day", the board of open requests, the team's saved
 * replies, and the search box every admin screen has.
 */
let w: Workday;
let r: Awaited<ReturnType<Workday["requests"]>>;
let page: Page;

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await holdMinutes(5);
  w = await makeWorkday();
  r = await w.requests();
  page = await as(browser, w.staff.email);
});
test.afterAll(async () => {
  await w?.clean();
});

const list = (key: string) => page.locator(`[data-list="${key}"]`);
const line = (key: string, title: string) => list(key).getByRole("link", { name: title });
const column = (stage: string) => page.locator(`[data-board] section[data-stage="${stage}"]`);
const card = (id: number) => page.locator(`[data-card="${id}"]`);
const pressed = (name: string) => expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");

async function drag(id: number, to: string) {
  // Let what the page is still loading settle, so the card does not move under the pointer.
  await expect(card(id)).toBeVisible();
  await column(to).scrollIntoViewIfNeeded();
  await card(id).scrollIntoViewIfNeeded();
  const from = (await card(id).boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(from.x + 90, from.y + 80, { steps: 4 });
  const target = (await column(to).boundingBox())!;
  const y = Math.min(Math.max(target.y + 40, 130), 780);
  await page.mouse.move(target.x + target.width / 2, y, { steps: 12 });
  await expect(async () => {
    const now = (await column(to).boundingBox())!;
    await page.mouse.move(now.x + now.width / 2, Math.min(Math.max(now.y + 40, 130), 780));
    expect(await page.evaluate(([x, py]) => document.elementFromPoint(x, py)?.closest<HTMLElement>("[data-stage]")?.dataset.stage, [now.x + now.width / 2, Math.min(Math.max(now.y + 40, 130), 780)] as const)).toBe(to);
  }).toPass({ timeout: 10_000 });
  await page.mouse.up();
}

test("Admin opens on My day, with what waits, how much and for how long", async () => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/my-day$/);
  await expect(page.getByRole("heading", { level: 1, name: "My day" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link").first()).toHaveText("My day");
  await pressed("Mine");

  // Mine: the person's own first, then the ones nobody owns, and never a colleague's.
  await expect(line("first_answer", r.mine.title)).toContainText("Yours");
  await expect(line("first_answer", r.fresh.title)).toContainText("Nobody yet");
  await expect(list("first_answer").getByRole("link").first()).toContainText(r.mine.title);
  await expect(page.getByText(r.theirs.title)).toHaveCount(0);
  await expect(line("first_answer", r.mine.title).locator("[data-waiting]")).toHaveText("Waiting for us · 1 day");
  await expect(line("first_answer", r.mine.title).locator("[data-waiting]")).toHaveAttribute("data-tone", "warning");
  await expect(line("first_answer", r.fresh.title).locator("[data-waiting]")).toHaveAttribute("data-tone", "danger");
  await expect(line("advisor_replied", r.replied.title)).toBeVisible();
  await expect(line("expiring", r.expiring.title).locator("[data-late=false]")).toContainText("Expires in");
  await expect(line("expiring", r.expired.title).locator("[data-late=true]")).toContainText("Expired");
  for (const key of ["first_answer", "advisor_replied", "expiring"]) {
    const links = await list(key).locator("li").count();
    await expect(list(key).locator("[data-count]")).toHaveText(String(links));
  }
  await shot(page, "my-day-1440");

  const mineCount = Number(await list("first_answer").locator("[data-count]").textContent());
  await page.getByRole("button", { name: "Everyone", exact: true }).click();
  await expect(line("first_answer", r.theirs.title)).toContainText("Owner: Robin");
  await expect(list("first_answer").locator("[data-count]")).not.toHaveText(String(mineCount));
  await line("first_answer", r.theirs.title).click();
  await expect(page).toHaveURL(new RegExp(`/admin/quotes/${r.theirs.id}$`));
});

test("Mine or Everyone is remembered on the account, for My day and the board", async ({ browser }) => {
  const other = await as(browser, w.staff.email);
  await other.goto("/admin/my-day");
  await expect(other.getByRole("button", { name: "Everyone", exact: true })).toHaveAttribute("aria-pressed", "true");
  await other.goto("/admin/quotes");
  await expect(other.locator(`[data-card="${r.theirs.id}"]`)).toBeVisible();
  await other.getByRole("button", { name: "Mine", exact: true }).click();
  await expect(other.locator(`[data-card="${r.theirs.id}"]`)).toHaveCount(0);
  await expect(other.locator(`[data-card="${r.fresh.id}"]`)).toContainText("Nobody yet");
  await other.context().close();
});

test("the board: a card by its stage with what matters, and a drag that waits and can be undone", async () => {
  await page.goto("/admin/quotes");
  await pressed("Board");
  await expect(column("request").locator(`[data-card="${r.mine.id}"]`)).toContainText(`${w.advisor.name}, Sunrise Trips`);
  await expect(card(r.mine.id)).toContainText("2 adults");
  await expect(card(r.mine.id).locator("[data-owner-cell]")).toContainText("You");
  await expect(card(r.mine.id).locator("[data-waiting=us]")).toHaveAttribute("data-tone", "warning");
  await expect(column("accepted").locator(`[data-card="${r.accepted.id}"] [data-total]`)).toHaveText("$12,800");
  await expect(card(r.expiring.id).locator("[data-waiting=advisor]")).toBeVisible();
  await shot(page, "board-1440");

  const before = Number(await column("renegotiating").locator("[data-count]").textContent());
  await drag(r.mine.id, "renegotiating");
  await expect(column("renegotiating").locator(`[data-card="${r.mine.id}"] [data-held]`)).toHaveText("Waiting to be sent");
  await expect(column("renegotiating").locator("[data-count]")).toHaveText(String(before + 1));
  await expect(page, "a drag is not a press on the card").toHaveURL(/\/admin\/quotes$/);
  await expect.poll(() => w.held(r.mine.id)).toEqual([{ kind: "status", state: "held" }]);
  expect((await w.row(r.mine.id)).status, "nothing changed yet").toBe("request");
  await page.reload();
  await expect(column("renegotiating").locator(`[data-card="${r.mine.id}"]`)).toBeVisible();
  await shot(page, "board-held-1440");

  await card(r.mine.id).getByRole("button", { name: /^Undo/ }).click();
  await expect(column("request").locator(`[data-card="${r.mine.id}"]`)).toBeVisible();
  await expect(card(r.mine.id).locator("[data-held]")).toHaveCount(0);
  expect((await w.held(r.mine.id))[0].state).toBe("undone");

  // Let go outside the columns, or with Escape, and nothing happens.
  const box = (await card(r.mine.id).boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 90, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(column("request").locator(`[data-card="${r.mine.id}"]`)).toBeVisible();
  expect(await w.held(r.mine.id)).toHaveLength(1);
  await page.waitForTimeout(700);
  await expect(page, "letting go after Escape does not open the card").toHaveURL(/\/admin\/quotes$/);
});

test("the board without dragging: the Move menu, from the keyboard", async () => {
  await page.goto("/admin/quotes");
  const button = card(r.fresh.id).getByRole("button", { name: /^Move/ });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu").getByRole("menuitem", { name: "Quoted…" })).toBeVisible();
  await page.keyboard.type("Cha");
  await expect(page.getByRole("menuitem", { name: "Changes" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(column("renegotiating").locator(`[data-card="${r.fresh.id}"] [data-held]`)).toBeVisible();
  await expect(card(r.fresh.id).getByRole("link"), "the keyboard stays on the card").toBeFocused();
  await expect(page.locator("[data-board] [role=status]")).toContainText("moved to Changes");
  await card(r.fresh.id).getByRole("button", { name: /^Undo/ }).click();
  await expect(column("request").locator(`[data-card="${r.fresh.id}"]`)).toBeVisible();
});

test("a stage that needs details opens the request at that step", async () => {
  await page.goto("/admin/quotes");
  await drag(r.mine.id, "quoted");
  await expect(page).toHaveURL(new RegExp(`/admin/quotes/${r.mine.id}`));
  await expect(page.getByRole("heading", { name: "The quote" })).toBeVisible();
  await expect(page, "asked for once").toHaveURL(new RegExp(`/admin/quotes/${r.mine.id}$`));

  await page.goto("/admin/quotes");
  await drag(r.accepted.id, "deposit_paid");
  await expect(page.getByRole("dialog")).toContainText(/deposit/i);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/admin/quotes");
  await card(r.accepted.id).getByRole("button", { name: /^Move/ }).click();
  await page.getByRole("menuitem", { name: "Close this request…" }).click();
  await expect(page.getByRole("dialog")).toContainText(/Close/);
  for (const id of [r.mine.id, r.accepted.id]) expect((await w.held(id)).filter((h) => h.state === "held")).toEqual([]);
});

test("a full column sends the rest to the list, and the list is remembered", async () => {
  test.setTimeout(150_000);
  for (let i = 1; i <= 21; i++) await w.request(`Group ${i}`, { status: "booked", staff_unread: false }, { owner: w.staff.id });
  await page.goto("/admin/quotes");
  await expect(column("booked").locator("[data-card]")).toHaveCount(20);
  const total = Number(await column("booked").locator("[data-count]").textContent());
  expect(total).toBeGreaterThanOrEqual(21);
  await column("booked").getByRole("link", { name: `See all ${total} in the list` }).click();
  await expect(page.getByText("Only Booked.")).toBeVisible();
  await expect(page.getByText(`${total} requests`)).toBeVisible();
  await expect(page.getByLabel("Owner", { exact: true })).toHaveValue("mine");
  await page.getByRole("link", { name: "Show every stage" }).click();
  await expect(page.getByText("Only Booked.")).toHaveCount(0);
  await pressed("List");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(page.locator("[data-board]")).toBeVisible();

  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Search quotes" })).toBeVisible();
  await page.goto("/admin/quotes");
  await pressed("List");
  await page.getByRole("searchbox", { name: "Search quotes" }).fill(r.fresh.title);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: new RegExp(r.fresh.title) }).filter({ visible: true }).first()).toBeVisible();
  await page.goto("/admin/quotes");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(page.locator("[data-board]")).toBeVisible();
});

test("saved replies: written once, ordered, used with the names filled in", async () => {
  await page.goto("/admin/quotes/saved-replies");
  const add = async (title: string, write: () => Promise<void>) => {
    await page.getByRole("button", { name: "New reply" }).click();
    await page.getByLabel("Name", { exact: true }).fill(title);
    await write();
    await page.getByRole("button", { name: "Add reply" }).click();
  };
  const body = page.getByLabel("Reply", { exact: true });
  await add(`Received ${w.tag}`, async () => {
    await body.fill("Hi ");
    await page.getByRole("button", { name: "Advisor’s first name" }).click();
    await page.keyboard.type(", we are working on ");
    await page.getByRole("button", { name: "Trip name" }).click();
    await page.keyboard.type(". [Date]");
  });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("not a name the Hub can fill in");
  await body.fill((await body.inputValue()).replace(" [Date]", ""));
  await shot(page, "saved-reply-form-1440", false);
  await page.getByRole("button", { name: "Add reply" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await add(`Dates ${w.tag}`, () => body.fill("Which dates work best?"));
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const rows = page.getByRole("listitem").filter({ hasText: w.tag });
  await expect(rows).toHaveCount(2);
  await fromMore(page, "Move up", `Dates ${w.tag}`);
  await expect(rows.first()).toContainText("Which dates work best?");
  await shot(page, "saved-replies-1440");
  await page.getByRole("button", { name: `Edit: Dates ${w.tag}` }).click();
  await body.fill("Which dates suit your client?");
  await page.getByRole("button", { name: "Save reply" }).click();
  await expect(rows.first()).toContainText("Which dates suit your client?");

  // In the reply box, after what is already typed.
  await page.goto(`/admin/quotes/${r.mine.id}`);
  const box = page.getByLabel(/^Reply to/);
  await box.fill("One moment.");
  await page.getByRole("button", { name: "Saved replies" }).click();
  await expect(page.getByRole("menuitem").filter({ hasText: w.tag }).first()).toContainText("Dates");
  await shot(page, "saved-replies-menu-1440", false);
  await page.getByRole("menuitem", { name: `Received ${w.tag}` }).click();
  await expect(box).toHaveValue(`One moment.\n\nHi Marisol, we are working on ${r.mine.title}.`);
  await expect(box).toBeFocused();
  await box.fill("");

  await page.goto("/admin/quotes/saved-replies");
  await deleteFromMore(page, "Delete this reply", `Dates ${w.tag}`);
  await expect(rows).toHaveCount(1);
});

test("one search box finds a person or a request from any admin screen", async () => {
  const booking = `BK${Date.now().toString().slice(-7)}`;
  await w.db.from("hub_quote_requests").update({ zoho_deal_number: booking }).eq("id", r.theirs.id);
  await page.goto("/admin/faqs");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search" });
  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();
  const option = (name: string | RegExp) => dialog.getByRole("option", { name });
  await input.fill("m");
  await expect(dialog.getByRole("status")).toContainText("at least 2");

  await input.fill(`Vega${w.tag}`);
  await expect(dialog.getByRole("group", { name: "People" }).getByRole("option")).toHaveCount(1);
  await expect(dialog.getByRole("group", { name: "Requests" }).getByRole("option")).toHaveCount(6);
  await shot(page, "search-1440", false);
  await input.fill(`Sunrise Trips ${w.tag}`);
  await expect(option(new RegExp(w.advisor.name)).first()).toBeVisible();
  await input.fill(booking);
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await expect(option(new RegExp(r.theirs.title))).toBeVisible();
  // What would break a filter is only text here.
  await input.fill(`zz),id.gt.0,(%${w.tag}`);
  await expect(dialog.getByRole("status")).toContainText("Nothing found");

  await input.fill(`#${r.fresh.id}`);
  await expect(option(new RegExp(r.fresh.title))).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/admin/quotes/${r.fresh.id}$`));

  await page.getByRole("button", { name: "Search people and requests" }).filter({ visible: true }).click();
  await input.fill(w.advisor.email);
  await expect(dialog.getByRole("group", { name: "People" }).getByRole("option")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("group", { name: "Requests" }).getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/admin/agents/${w.advisor.id}$`));
});

test("a role sees only what it may read", async ({ browser }) => {
  const people = await w.person("Pat", `People${w.tag}`, await w.role("Workday people", { agents: ["read"] }));
  const looks = await w.person("Lee", `Looks${w.tag}`, await w.role("Workday looks", { quotes: ["read"] }));
  const none = await w.person("Fay", `Faqs${w.tag}`, await w.role("Workday faqs", { faqs: ["read"] }));
  const q = `/api/admin/search?q=${w.tag}`;

  const pat = await as(browser, people.email);
  await pat.goto("/admin");
  await expect(pat, "without Quotes, Admin opens where it always did").toHaveURL(/\/admin\/agents$/);
  await expect(pat.getByRole("link", { name: "My day" })).toHaveCount(0);
  let found = await (await pat.request.get(q)).json();
  expect([found.people.length, found.requests.length]).toEqual([1, 0]);
  await pat.goto("/admin/my-day");
  await expect(pat).toHaveURL(/\/admin\/agents$/);

  const lee = await as(browser, looks.email);
  await lee.goto("/admin/quotes");
  await expect(lee.locator(`[data-card="${r.fresh.id}"]`)).toBeVisible();
  await expect(lee.locator("[data-board]").getByRole("button", { name: /^(Move|Undo)/ })).toHaveCount(0);
  await expect(lee.locator("[data-handle]")).toHaveCount(0);
  found = await (await lee.request.get(q)).json();
  expect([found.people.length, found.requests.length]).toEqual([0, 6]);
  await lee.goto("/admin/my-day");
  await expect(lee.locator("[data-list=first_answer]")).toContainText(r.fresh.title);
  await expect(lee.getByText(w.advisor.name), "who may not read people is told no name").toHaveCount(0);
  await lee.goto("/admin/quotes/saved-replies");
  await expect(lee.getByText(`Received ${w.tag}`)).toBeVisible();
  await expect(lee.getByRole("button", { name: "New reply" })).toHaveCount(0);

  const fay = await as(browser, none.email);
  await fay.goto("/admin");
  await expect(fay).toHaveURL(/\/admin\/faqs$/);
  await expect(fay.locator("[aria-keyshortcuts]")).toHaveCount(0);
  found = await (await fay.request.get(q)).json();
  expect([found.people.length, found.requests.length]).toEqual([0, 0]);

  const advisor = await as(browser, w.advisor.email);
  expect((await advisor.request.get(q)).status()).toBe(403);
  for (const p of [pat, lee, fay, advisor]) await p.context().close();
});
