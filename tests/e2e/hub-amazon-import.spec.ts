import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { adminClient } from "./admin-client";
import { openAllFolds, openFold, signIn } from "./helpers";
import { EXTRACTOR_SOURCE, bookmarkletCode, buildBookmarklet } from "../../lib/hub/amazon-list-bookmarklet";
import { parseImport } from "../../lib/hub/amazon-import";

/**
 * Travel Essentials: importing a list copied from Amazon.
 *
 * Nothing here reaches Amazon. The helper runs against three invented pages kept in
 * tests/e2e/fixtures/amazon-list (served from a made-up address), and every picture
 * on an Amazon picture server is answered locally. Any other outside request fails
 * the test. The Hub tests add their own collection (slug "e2e-amz-…") and remove it.
 */
const db = adminClient();
const stamp = Date.now();
const FIXTURE_HOST = "https://lists.fixture.test";
const SHOTS = process.env.AMZ_SHOTS;
const FAKE_PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#fff"/><rect x="70" y="40" width="160" height="220" rx="24" fill="#2f6f4f"/><rect x="100" y="80" width="100" height="60" rx="8" fill="#f4d35e"/></svg>`;

/** Serves the fixture pages and fake pictures; lists anything that would have left the machine. */
async function closeTheDoor(context: BrowserContext) {
  const escaped: string[] = [];
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === FIXTURE_HOST) {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: readFileSync(path.join("tests/e2e/fixtures/amazon-list", `${url.pathname.split("/")[1]}.html`), "utf8") });
      }
      if (/(^|\.)(media-amazon\.com|images-amazon\.com|ssl-images-amazon\.com)$/.test(url.hostname)) {
        if (url.pathname.includes("BROKEN")) return route.fulfill({ status: 404, body: "" });
        return route.fulfill({ contentType: "image/svg+xml", body: FAKE_PICTURE });
      }
      // The fixtures' own pretend shop: answered here like everything else.
      if (url.hostname.endsWith(".example")) return route.fulfill({ contentType: "image/svg+xml", body: FAKE_PICTURE });
      escaped.push(url.href);
      return route.abort();
    },
  );
  return escaped;
}

type Extracted = { v: number; source: string; title: string; items: { asin: string; name: string; url: string; image: string | null }[] };
const extract = (page: Page) => page.evaluate(`(${EXTRACTOR_SOURCE})(document, location.href)`) as Promise<Extracted>;
const runBookmark = (page: Page) => page.evaluate((code) => new Function(code)(), decodeURIComponent(buildBookmarklet().slice("javascript:".length)));

/* ---------------------------------------------------------------- the helper */
test.describe("the “Copy my Amazon list” helper, on invented pages", () => {
  test("a wish-list page: lazy items, two links per product, relative addresses, and a carousel that is left out", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const escaped = await closeTheDoor(context);
    await page.goto(`${FIXTURE_HOST}/wishlist/ls/LIST1?ref_=wl_share&viewType=list`);

    // Before scrolling only three products are on the page.
    expect((await extract(page)).items.map((i) => i.asin)).toEqual(["B0WISH0001", "B0WISH0002", "B0WISH0003"]);

    // The bookmark itself, exactly as it is dragged to the bar.
    await runBookmark(page);
    const box = page.getByRole("dialog", { name: "Copy my Amazon list" });
    await expect(box.getByRole("status")).toContainText("Scrolling to the end for you");
    await expect(box.getByRole("status")).toHaveText("Found 6 products. Press Copy, then go back to the Hub and paste.", { timeout: 30_000 });
    await expect(box.getByRole("button", { name: "Close" })).toBeVisible();

    const shown = JSON.parse(await box.getByLabel("Your list, ready to copy").inputValue()) as Extracted;
    expect(shown.v).toBe(1);
    expect(shown.source).toBe(`${FIXTURE_HOST}/wishlist/ls/LIST1`);
    expect(shown.title).toBe("Amazon.com: Rainforest packing list");
    expect(shown.items).toEqual([
      { asin: "B0WISH0001", name: "Frogg Toggs Ultra-Lite2 Waterproof Breathable Rain Poncho, Adult, One Size", url: "https://www.amazon.com/dp/B0WISH0001", image: "https://m.media-amazon.com/images/I/71poncho+A-L._SL300_.jpg" },
      { asin: "B0WISH0002", name: "Earth Pak Waterproof Dry Bag - Roll Top Dry Compression Sack", url: "https://www.amazon.com/dp/B0WISH0002", image: "https://m.media-amazon.com/images/I/81drybag._SL300_.jpg" },
      { asin: "B0WISH0003", name: "Sawyer Products 20% Picaridin Insect Repellent", url: "https://www.amazon.com/dp/B0WISH0003", image: "https://m.media-amazon.com/images/I/61repel._SL300_.jpg" },
      { asin: "B0WISH0004", name: "Teva Hurricane XLT2 Sport Sandal", url: "https://www.amazon.com/dp/B0WISH0004", image: "https://m.media-amazon.com/images/I/71sandal._SL300_.jpg" },
      { asin: "B0WISH0005", name: "Anker Power Bank, 10,000mAh Portable Charger", url: "https://www.amazon.com/dp/B0WISH0005", image: "https://m.media-amazon.com/images/I/61anker._SL300_.jpg" },
      { asin: "B0WISH0006", name: "Sun Bum Original SPF 50 Reef Friendly Sunscreen Lotion", url: "https://www.amazon.com/dp/B0WISH0006", image: "https://m.media-amazon.com/images/I/71sunbum._SL300_.jpg" },
    ]);
    // No tracking, and nothing from the sponsored strip, the carousel or "recently viewed".
    expect(JSON.stringify(shown)).not.toMatch(/coliid|colid|ref_|psc|SPONSOR|CAROUSL|RECENT/);

    // Copy puts exactly that text on the clipboard, and the Hub's reader accepts it.
    await box.getByRole("button", { name: "Copy" }).click();
    await expect(box.getByRole("status")).toHaveText("Copied 6 products. Go back to the Hub and paste.");
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(JSON.parse(clip)).toEqual(shown);
    const read = parseImport(clip);
    expect(read.ok && read.items.length).toBe(6);
    expect(read.ok && read.title).toBe("Rainforest packing list");
    // The made-up address is not Amazon's, so it is never offered as the list link.
    expect(read.ok && read.source).toBeNull();

    // Pressing the helper twice leaves one box; Close removes it.
    await runBookmark(page);
    await expect(page.getByRole("dialog", { name: "Copy my Amazon list" })).toHaveCount(1);
    await page.getByRole("dialog", { name: "Copy my Amazon list" }).getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog", { name: "Copy my Amazon list" })).toHaveCount(0);
    expect(escaped).toEqual([]);
  });

  test("when copying is not allowed, the text is selected for Ctrl+C", async ({ page, context }) => {
    await closeTheDoor(context);
    await page.goto(`${FIXTURE_HOST}/business-table`);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
      document.execCommand = () => false;
    });
    await page.evaluate(`(${bookmarkletCode(2000)})()`);
    const box = page.getByRole("dialog", { name: "Copy my Amazon list" });
    await expect(box.getByRole("status")).toContainText("Found 4 products", { timeout: 15_000 });
    await box.getByRole("button", { name: "Copy" }).click();
    await expect(box.getByRole("status")).toContainText("press Ctrl+C");
    const area = box.getByLabel("Your list, ready to copy");
    await expect(area).toBeFocused();
    expect(await area.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart === el.value.length && el.value.length > 0)).toBe(true);
  });

  test("a grid of cards: the name comes from the picture when the link wraps the whole card", async ({ page, context }) => {
    const escaped = await closeTheDoor(context);
    await page.goto(`${FIXTURE_HOST}/grid?tag=someone-20`);
    const data = await extract(page);
    expect(data.source).toBe(`${FIXTURE_HOST}/grid`);
    expect(data.title).toBe("Beach day picks - Amazon.com");
    expect(data.items).toEqual([
      { asin: "B0GRID0001", name: "Sun Bum Original SPF 50 Sunscreen Lotion, Reef Friendly, 8 oz", url: "https://www.amazon.com/dp/B0GRID0001", image: "https://m.media-amazon.com/images/I/71sunbum._SL300_.jpg" },
      { asin: "B0GRID0002", name: "Dock & Bay Quick Dry Beach Towel", url: "https://www.amazon.com/dp/B0GRID0002", image: "https://images-na.ssl-images-amazon.com/images/I/61towel._SL300_.jpg" },
      // A picture that is not on an Amazon picture server is not taken.
      { asin: "B0GRID0003", name: "Racqua Water Shoes Quick-Dry Barefoot", url: "https://www.amazon.com/dp/B0GRID0003", image: null },
      // An address shape the helper does not know is kept as it is, not guessed at.
      { asin: "B0GRID0004", name: "Waterproof phone pouch, 2 pack", url: "https://www.amazon.com/dp/B0GRID0004", image: "https://m.media-amazon.com/images/W/MEDIAX_792452-T1/images/I/71pouch._AC_SX300_.jpg" },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/someone-20|P13N|RECOMM|\$/);
    expect(escaped).toEqual([]);
  });

  test("a table-like business list: one row per product, small pictures made larger", async ({ page, context }) => {
    const escaped = await closeTheDoor(context);
    await page.goto(`${FIXTURE_HOST}/business-table`);
    const data = await extract(page);
    expect(data.items).toEqual([
      { asin: "B0TABLE001", name: "Merrell Men's Moab 3 Hiking Shoe", url: "https://www.amazon.com/dp/B0TABLE001", image: "https://m.media-amazon.com/images/I/71boots._SL300_.jpg" },
      { asin: "B0TABLE002", name: "Black Diamond Spot 400 Headlamp", url: "https://www.amazon.com/dp/B0TABLE002", image: "https://images-na.ssl-images-amazon.com/images/I/61lamp._SL300_.jpg" },
      { asin: "B0TABLE003", name: "Buff CoolNet UV Neck Gaiter", url: "https://www.amazon.com/dp/B0TABLE003", image: null },
      { asin: "B0TABLE004", name: "Nalgene Wide Mouth Water Bottle, 32 oz, BPA-Free", url: "https://www.amazon.com/dp/B0TABLE004", image: "https://ecx.images-amazon.com/images/I/41bottle._SL300_.jpg" },
    ]);
    // Everything the helper found passes the Hub's own rules.
    const read = parseImport(JSON.stringify(data));
    expect(read.ok && read.items.map((i) => i.image)).toEqual(data.items.map((i) => i.image));
    expect(escaped).toEqual([]);
  });

  test("a page with no products says so", async ({ page, context }) => {
    await closeTheDoor(context);
    await page.goto(`${FIXTURE_HOST}/grid`);
    await page.evaluate(() => document.querySelectorAll("a").forEach((a) => a.remove()));
    await page.evaluate(`(${bookmarkletCode(2000)})()`);
    const box = page.getByRole("dialog", { name: "Copy my Amazon list" });
    await expect(box.getByRole("status")).toContainText("No products found on this page", { timeout: 15_000 });
    await expect(box.getByRole("button", { name: "Copy" })).toBeHidden();
  });
});

/* ---------------------------------------------------------------- the Hub */
const P1 = "https://m.media-amazon.com/images/I/71e2ejacket._SL300_.jpg";
const P2 = "https://m.media-amazon.com/images/I/71e2ecover._SL300_.jpg";
const P3 = "https://m.media-amazon.com/images/I/61e2eanker._SL300_.jpg";
const payload = JSON.stringify({
  v: 1,
  source: "https://www.amazon.com/hz/wishlist/ls/E2ELIST",
  title: "Amazon.com: E2E rainy list",
  items: [
    { asin: "B0E2ETEST1", name: "Frogg Toggs Ultra-Lite2 Waterproof Breathable Rain Jacket, Adult", url: "https://www.amazon.com/dp/B0E2ETEST1?tag=spy-20", image: P1 },
    { asin: "B0E2ETEST2", name: "Waterproof Backpack Rain Cover 30L", url: "https://www.amazon.com/dp/B0E2ETEST2", image: P2 },
    { asin: "B0E2ETEST3", name: "Anker Portable Charger, 10000mAh Power Bank with USB-C, Slim Battery Pack for Travel", url: "https://www.amazon.com/dp/B0E2ETEST3", image: P3 },
    { asin: "B0E2ETEST4", name: "Unrelated Camping Chair", url: "https://www.amazon.com/dp/B0E2ETEST4", image: null },
  ],
});

const guide = {
  setting: ["A test place where it rains every afternoon."],
  sections: [
    {
      heading: "When the rain comes",
      body: "It arrives quickly.",
      products: [
        { name: "Test rain jacket", why: "Showers are common in the afternoon.", priority: "essential", keywords: "rain jacket" },
        { name: "Test pack cover", why: "Keeps the daypack dry.", priority: "recommended", keywords: "pack cover" },
      ],
    },
    { heading: "Nice extras", body: "", products: [{ name: "Test silica packs", why: "They absorb moisture.", priority: "optional", keywords: "silica" }] },
  ],
  skip: [],
  luggage: [],
  note: "",
  pairs: [],
};

async function addCollection(key: string, patch: Record<string, unknown> = {}) {
  const slug = `e2e-amz-${key}-${stamp}`;
  const title = `E2E amz ${key} ${stamp}`;
  const { data, error } = await db.from("hub_essentials").insert({ slug, title, layer: "activity", description: "A test packing list.", guide, status: "draft", sort_order: 900, ...patch }).select("id").single();
  if (error) throw error;
  return { id: data.id as string, slug, title };
}
const stored = async (id: string) => (await db.from("hub_essentials").select("status, title, amazon_url, guide").eq("id", id).single()).data!;
const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage });
};
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.afterAll(async () => {
  await db.from("hub_essentials").delete().like("slug", `e2e-amz-%-${stamp}`);
});

test("staff import a pasted list: pairs are checked, a new product goes in a new part, and publishing waits for its sentence", async ({ page, context }) => {
  test.setTimeout(180_000);
  const escaped = await closeTheDoor(context);
  const row = await addCollection("flow");
  await signIn(page, "admin@travelxm.test");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/admin/travel-essentials/${row.id}`);

  const card = page.locator("[data-amazon-import]");
  await openFold(page, "Import from your Amazon list");
  await expect(card.getByText("Scroll is done for you. If the count looks wrong, untick what does not belong.")).toBeVisible();
  // The helper is a real bookmark address, and three numbered steps explain it.
  await expect(card.locator("a[data-helper-link]")).toHaveAttribute("href", /^javascript:void/);
  await expect(card.getByRole("listitem")).toHaveCount(3);
  await card.locator("a[data-helper-link]").click();
  await expect(card.getByText("drag it up to your bookmarks bar", { exact: false })).toBeVisible();
  await shot(page, "admin-import-start-1280.png");

  // Junk is answered in plain words, and nothing changes.
  await card.getByLabel("Paste here").fill("hello there");
  await card.getByRole("button", { name: "Read the list" }).click();
  await expect(card.getByRole("alert")).toContainText("No products were found");

  await card.getByLabel("Paste here").fill(payload);
  await card.getByRole("button", { name: "Read the list" }).click();
  await expect(card.getByRole("heading", { name: "Check the list: 4 products read" })).toBeVisible();
  await expect(card.getByText("A product that already has a link keeps it unless you choose another one here.", { exact: false })).toBeVisible();

  // The best match for each product, the unsure one marked, the one with nothing left alone.
  const jacket = card.locator('[data-import-product="Test rain jacket"]');
  const cover = card.locator('[data-import-product="Test pack cover"]');
  const silica = card.locator('[data-import-product="Test silica packs"]');
  await expect(jacket.getByLabel("Amazon product for Test rain jacket")).toHaveValue("0");
  await expect(jacket.getByText("Check this one")).toHaveCount(0);
  await expect(jacket.locator("img")).toHaveAttribute("src", P1);
  await expect(cover.getByLabel("Amazon product for Test pack cover")).toHaveValue("1");
  await expect(cover.getByText("Check this one")).toBeVisible();
  await expect(silica.getByLabel("Amazon product for Test silica packs")).toHaveValue("none");
  await expect(silica.getByText("Nothing in the pasted list looks like this product.", { exact: false })).toBeVisible();

  // Staff can overrule a match and put it back.
  await cover.getByLabel("Amazon product for Test pack cover").selectOption("none");
  await expect(card.getByRole("checkbox", { name: /Add as a new product: Waterproof Backpack Rain Cover/ })).toBeVisible();
  await cover.getByLabel("Amazon product for Test pack cover").selectOption("1");
  await expect(card.getByRole("checkbox", { name: /Add as a new product: Waterproof Backpack Rain Cover/ })).toHaveCount(0);

  // What is left over: ticked by default, with a shortened name. One does not belong.
  const anker = card.getByRole("checkbox", { name: /Add as a new product: Anker Portable Charger/ });
  const chair = card.getByRole("checkbox", { name: /Add as a new product: Unrelated Camping Chair/ });
  await expect(anker).toBeChecked();
  await expect(chair).toBeChecked();
  await chair.uncheck();
  await expect(card.getByLabel("Name in the guide")).toHaveCount(1);
  await expect(card.getByLabel("Name in the guide")).toHaveValue("Anker Portable Charger, 10000mAh Power Bank with USB-C");
  await card.getByLabel("Name in the guide").fill("Anker power bank");
  await expect(card.getByLabel("Put the new products in")).toHaveValue("new");
  await card.getByLabel("Heading of the new part").fill("Power on the road");
  await expect(card.getByText("2 products to link, 1 to add.")).toBeVisible();
  await shot(page, "admin-import-review-1280.png");
  if (SHOTS) await card.screenshot({ path: path.join(SHOTS, "admin-import-review-card.png") });
  // The review fits a phone too.
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await noSidewaysScroll(page)).toBe(true);
  if (SHOTS) await card.screenshot({ path: path.join(SHOTS, "admin-import-review-card-375.png") });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Filling the form saves nothing.
  await card.getByRole("button", { name: "Fill the form with these" }).click();
  await expect(card.getByRole("status")).toContainText("2 products linked, 1 added");
  await expect(card.getByRole("status")).toContainText("Nothing is saved until you press the Save button");
  await expect(page.locator("#part-0-product-0-link")).toHaveValue("https://www.amazon.com/dp/B0E2ETEST1");
  await expect(page.locator("#part-0-product-0-picture")).toHaveValue(P1);
  await expect(page.locator("#part-0-product-1-link")).toHaveValue("https://www.amazon.com/dp/B0E2ETEST2");
  await expect(page.locator("#part-1-product-0-link")).toHaveValue("");
  await expect(page.locator("#part-2-heading")).toHaveValue("Power on the road");
  await expect(page.locator("#part-2-product-0-name")).toHaveValue("Anker power bank");
  await expect(page.locator("#part-2-product-0-priority")).toHaveValue("recommended");
  await expect(page.locator("#part-2-product-0-why")).toHaveValue("");
  await expect(page.getByText("Still to write", { exact: false })).toHaveCount(1);
  // Names and reasons the staff wrote are untouched.
  await expect(page.locator("#part-0-product-0-name")).toHaveValue("Test rain jacket");
  await expect(page.locator("#part-0-product-0-why")).toHaveValue("Showers are common in the afternoon.");
  expect(JSON.stringify((await stored(row.id)).guide)).not.toContain("B0E2ETEST1");
  await shot(page, "admin-form-after-import-1280.png");

  // A link typed by hand must be Amazon's too.
  await openAllFolds(page);
  await page.locator("#part-1-product-0-link").fill("https://shop.example/dp/B0E2ETEST9");
  await expect(page.getByText("That is not an Amazon link. It starts with", { exact: false })).toBeVisible();
  await page.locator("#part-1-product-0-picture").fill("https://shop.example/a.jpg");
  await expect(page.getByText("That is not an Amazon picture.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Part 2, product 1: The Amazon link is not an Amazon address." }).first()).toBeVisible();
  expect(JSON.stringify((await stored(row.id)).guide)).not.toContain("B0E2ETEST1");
  await page.locator("#part-1-product-0-link").fill("");
  await page.locator("#part-1-product-0-picture").fill("");

  // As a draft it saves, the new product still without its sentence.
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByText("Collection saved")).toBeVisible();
  let saved = await stored(row.id);
  expect(saved.status).toBe("draft");
  const sections = (saved.guide as unknown as { sections: { heading: string; products: Record<string, string>[] }[] }).sections;
  expect(sections[0].products[0]).toEqual({ name: "Test rain jacket", why: "Showers are common in the afternoon.", priority: "essential", keywords: "rain jacket", amazon_url: "https://www.amazon.com/dp/B0E2ETEST1", image_url: P1, asin: "B0E2ETEST1" });
  expect(sections[0].products[1].asin).toBe("B0E2ETEST2");
  expect(sections[1].products[0]).toEqual({ name: "Test silica packs", why: "They absorb moisture.", priority: "optional", keywords: "silica" });
  expect(sections[2]).toEqual({ heading: "Power on the road", body: "", products: [{ name: "Anker power bank", why: "", priority: "recommended", keywords: "", amazon_url: "https://www.amazon.com/dp/B0E2ETEST3", image_url: P3, asin: "B0E2ETEST3" }] });
  expect(JSON.stringify(saved.guide)).not.toMatch(/spy-20|B0E2ETEST4/);

  // Publishing is refused, by name, until the sentence is written.
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This collection cannot be published yet: “Anker power bank” has no “Why it matters” sentence." }).first()).toBeVisible();
  expect((await stored(row.id)).status).toBe("draft");

  await page.locator("#part-2-product-0-why").fill("Long days out drain a phone used for photos and maps.");
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect.poll(async () => (await stored(row.id)).status).toBe("published");
  saved = await stored(row.id);

  // A second import of the same list: every linked product is recognised by its code, and only the stray one is left over.
  await page.reload();
  const again = page.locator("[data-amazon-import]");
  await openFold(page, "Import from your Amazon list");
  await again.getByLabel("Paste here").fill(payload);
  await again.getByRole("button", { name: "Read the list" }).click();
  await expect(again.getByLabel("Amazon product for Test rain jacket")).toHaveValue("0");
  await expect(again.getByLabel("Amazon product for Anker power bank")).toHaveValue("2");
  await expect(again.getByRole("checkbox", { name: /Add as a new product/ })).toHaveCount(1);
  await again.getByRole("button", { name: "Cancel" }).click();

  // The advisor's page: a small picture and a link per product, and the page stays a guide.
  await page.goto(`/travel-essentials/${row.slug}`);
  const main = page.locator("main");
  await expect(main.getByRole("heading", { level: 1, name: row.title })).toBeVisible();
  await expect(main.locator("li[data-priority]")).toHaveCount(4);
  const jacketLine = main.locator("li[data-priority]").filter({ hasText: "Test rain jacket." });
  const picture = jacketLine.getByRole("img", { name: "Test rain jacket" });
  await expect(picture).toBeVisible();
  await expect(picture).toHaveAttribute("src", P1);
  await expect(picture).toHaveAttribute("loading", "lazy");
  await expect(picture).toHaveAttribute("decoding", "async");
  await expect(picture).toHaveAttribute("referrerpolicy", "no-referrer");
  const view = jacketLine.getByRole("link", { name: "View on Amazon: Test rain jacket (opens in a new tab)" });
  await expect(view).toHaveAttribute("href", "https://www.amazon.com/dp/B0E2ETEST1");
  await expect(view).toHaveAttribute("target", "_blank");
  await expect(view).toHaveAttribute("rel", "noopener noreferrer");
  await expect(jacketLine).toContainText("Showers are common in the afternoon.");
  await expect(jacketLine).toContainText("Essential");
  // A product without a link or picture is exactly the plain sentence it was.
  const silicaLine = main.locator("li[data-priority]").filter({ hasText: "Test silica packs." });
  await expect(silicaLine.locator("img, a")).toHaveCount(0);
  await expect(silicaLine.locator("> strong")).toHaveCount(1);
  await expect(main.getByRole("link", { name: /View on Amazon/ })).toHaveCount(3);
  await expect(main.getByText("Product pictures and names are from Amazon.")).toBeVisible();
  // Pictures are plain images from Amazon's server, never through the Hub's image optimizer.
  expect(await main.locator('img[src*="_next/image"][src*="amazon"]').count()).toBe(0);

  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await jacketLine.scrollIntoViewIfNeeded();
    await expect(picture).toBeVisible();
    expect(await noSidewaysScroll(page), `no sideways scroll at ${width}`).toBe(true);
    const box = (await picture.boundingBox())!;
    expect(Math.round(box.width), `picture stays small at ${width}`).toBeLessThanOrEqual(96);
    const text = (await jacketLine.locator("p").boundingBox())!;
    expect(text.width, `room to read at ${width}`).toBeGreaterThan(150);
    if (width === 375 || width === 1280) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.locator('[data-reveal-state="pending"]')).toHaveCount(0);
      await page.waitForTimeout(600);
      await shot(page, `advisor-guide-${width}.png`);
      await jacketLine.scrollIntoViewIfNeeded();
      await shot(page, `advisor-guide-${width}-products.png`, false);
    }
  }
  expect(escaped).toEqual([]);
});

test("a picture that cannot be loaded disappears, with no broken-image icon and no gap", async ({ page, context }) => {
  await closeTheDoor(context);
  const broken = "https://m.media-amazon.com/images/I/BROKEN._SL300_.jpg";
  const row = await addCollection("broken", {
    status: "published",
    guide: { ...guide, sections: [{ heading: "When the rain comes", body: "", products: [{ ...guide.sections[0].products[0], image_url: broken, amazon_url: "https://www.amazon.com/dp/B0E2ETEST1" }, { ...guide.sections[0].products[1], image_url: P2 }] }] },
  });
  await signIn(page, "agent@travelxm.test");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/travel-essentials/${row.slug}`);
  const main = page.locator("main");
  const jacketLine = main.locator("li[data-priority]").filter({ hasText: "Test rain jacket." });
  await jacketLine.scrollIntoViewIfNeeded();
  await expect(jacketLine.locator("img")).toHaveCount(0);
  await expect(jacketLine.locator("[data-product-picture]")).toHaveCount(0);
  await expect(main.locator(`img[src="${broken}"]`)).toHaveCount(0);
  // The words and the link are still there, and the text now starts at the left edge of the list.
  await expect(jacketLine.getByRole("link", { name: /View on Amazon: Test rain jacket/ })).toBeVisible();
  const li = (await jacketLine.boundingBox())!;
  const text = (await jacketLine.locator("p").boundingBox())!;
  expect(Math.abs(text.x - li.x)).toBeLessThan(2);
  // The good picture beside it is fine.
  const good = main.getByRole("img", { name: "Test pack cover" });
  await good.scrollIntoViewIfNeeded();
  await expect(good).toBeVisible();
  await expect.poll(() => good.evaluate((el: HTMLImageElement) => el.naturalWidth > 0)).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("a new collection can start from a pasted list, typed by hand if need be", async ({ page, context }) => {
  await closeTheDoor(context);
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/travel-essentials/new");
  const card = page.locator("[data-amazon-import]");
  await openFold(page, "Import from your Amazon list");

  // The helper's text: the title and the list's address are offered, not forced.
  await card.getByLabel("Paste here").fill(payload);
  await card.getByRole("button", { name: "Read the list" }).click();
  await expect(card.getByRole("heading", { name: "Products on the Amazon list" })).toBeVisible();
  await expect(card.getByRole("checkbox", { name: /Add as a new product/ })).toHaveCount(4);
  await expect(card.getByRole("checkbox", { name: "Use “E2E rainy list” as the collection’s title" })).toBeChecked();
  await expect(card.getByRole("checkbox", { name: "Fill “Amazon list link” with the page you copied from" })).toBeChecked();
  await expect(card.getByText("Check it before you save: the link clients need is the share link Amazon gives you", { exact: false })).toBeVisible();
  await card.getByRole("button", { name: "Fill the form with these" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E rainy list");
  await expect(page.getByLabel("Web address")).toHaveValue("e2e-rainy-list");
  await expect(page.getByRole("textbox", { name: "Amazon list link" })).toHaveValue("https://www.amazon.com/hz/wishlist/ls/E2ELIST");
  await expect(page.locator("#part-0-heading")).toHaveValue("From the Amazon list");
  await expect(page.locator("#part-0-product-3-name")).toHaveValue("Unrelated Camping Chair");
  await expect(page.locator("#part-0-product-2-name")).toHaveValue("Anker Portable Charger, 10000mAh Power Bank with USB-C");

  // Typed lines work too, and go where the staff member says. The title is already written, so it is not offered again.
  await card.getByLabel("Paste here").fill("Dry bag 10L | https://www.amazon.com/Dry-Bag/dp/B0E2ELINE1/ref=x?tag=t-20 | https://m.media-amazon.com/images/I/71line.jpg\nnot a product\nSandals | https://example.com/sandals");
  await card.getByRole("button", { name: "Read the list" }).click();
  await expect(card.getByRole("heading", { name: "Check the list: 1 product read" })).toBeVisible();
  await expect(card.getByText("2 lines were left out because they have no Amazon product link.")).toBeVisible();
  await expect(card.getByRole("checkbox", { name: /as the collection’s title/ })).toHaveCount(0);
  await card.getByLabel("Put the new products in").selectOption("0");
  await card.getByRole("button", { name: "Fill the form with these" }).click();
  await expect(page.locator("#part-0-product-4-name")).toHaveValue("Dry bag 10L");
  await expect(page.locator("#part-0-product-4-link")).toHaveValue("https://www.amazon.com/dp/B0E2ELINE1");

  // It cannot be created as published while the sentences are missing; as a draft it can.
  await openAllFolds(page);
  await page.getByLabel("Web address").fill(`e2e-amz-new-${stamp}`);
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "5 products have no “Why it matters” sentence" }).first()).toBeVisible();
  expect((await db.from("hub_essentials").select("id").eq("slug", `e2e-amz-new-${stamp}`)).data).toEqual([]);
  await page.getByLabel("Status").selectOption("draft");
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/admin\/travel-essentials\/[0-9a-f-]{36}$/);
  const { data } = await db.from("hub_essentials").select("status, title, amazon_url, guide").eq("slug", `e2e-amz-new-${stamp}`).single();
  expect(data?.status).toBe("draft");
  expect(data?.title).toBe("E2E rainy list");
  expect(data?.amazon_url).toBe("https://www.amazon.com/hz/wishlist/ls/E2ELIST");
  expect((data?.guide as unknown as { sections: { products: unknown[] }[] }).sections[0].products).toHaveLength(5);
});

test("more than 20 new products are split into parts of 20", async ({ page, context }) => {
  await closeTheDoor(context);
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/travel-essentials/new");
  const card = page.locator("[data-amazon-import]");
  await openFold(page, "Import from your Amazon list");
  await card.getByLabel("Paste here").fill(Array.from({ length: 25 }, (_, i) => `Thing ${i + 1} | https://www.amazon.com/dp/B0E2ESPL${10 + i}`).join("\n"));
  await card.getByRole("button", { name: "Read the list" }).click();
  await expect(card.locator("[data-import-room]")).toContainText("A part holds up to 20 products");
  await card.getByRole("button", { name: "Fill the form with these" }).click();
  await expect(page.locator("#part-0-heading")).toHaveValue("From the Amazon list");
  await expect(page.locator("#part-1-heading")).toHaveValue("From the Amazon list (2)");
  await expect(page.locator("#part-1-product-4-name")).toHaveValue("Thing 25");
});
