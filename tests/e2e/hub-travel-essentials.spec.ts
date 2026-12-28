import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { adminClient } from "./admin-client";
import { openAllFolds, openFold, PASSWORD, signIn } from "./helpers";
import { LAYERS, LAYER_INTRO, LAYER_LABEL, type Layer } from "../../lib/hub/essentials";

/**
 * Travel Essentials: the landing page, a collection read as a guide, sharing and
 * opening on Amazon, "Coming soon", drafts, and the admin screen.
 * The tests add their own rows (slug "e2e-…") and remove them again. They do not
 * depend on which seeded collections are published or have a link: what a test
 * needs published it publishes for itself and puts back, and counts come from
 * the database.
 */
const db = adminClient();
const stamp = Date.now();
const LINK = `https://www.amazon.com/hz/wishlist/ls/E2E${stamp}?ref_=wl_share`;

const guide = {
  setting: ["A test place where it rains every afternoon.", "Second paragraph about the terrain."],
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
  skip: ["Life jackets: the operator provides them."],
  luggage: ["Power banks must travel in your carry-on bag."],
  note: "Check the park rules before travel.",
  pairs: ["tropical-weather-ready"],
};

async function addCollection(key: string, patch: Record<string, unknown> = {}) {
  const slug = `e2e-${key}-${stamp}`;
  const title = `E2E ${key} ${stamp}`;
  const { data, error } = await db
    .from("hub_essentials")
    .insert({ slug, title, layer: "activity", description: "A test packing list.", intro: "A test list for a rainy place.", guide, status: "published", sort_order: 900, ...patch })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id as string, slug, title };
}

test.afterAll(async () => {
  await db.from("hub_essentials").delete().like("slug", `e2e-%-${stamp}`);
});

/** What advisors can see right now: the published collections of each kind, in the page's order. */
async function publishedByLayer() {
  const { data, error } = await db.from("hub_essentials").select("id, title, layer").eq("status", "published").order("sort_order").order("title");
  if (error) throw error;
  const rows = data ?? [];
  return { total: rows.length, layers: LAYERS.map((layer) => ({ layer: layer as Layer, rows: rows.filter((r) => r.layer === layer) })) };
}

/** Sets a status on some rows for the length of a test and puts every row back as it was. */
async function withStatus(match: { slugs?: string[]; layer?: Layer }, status: "published" | "draft", run: () => Promise<void>) {
  let query = db.from("hub_essentials").select("id, status");
  if (match.slugs) query = query.in("slug", match.slugs);
  if (match.layer) query = query.eq("layer", match.layer);
  const { data, error } = await query;
  if (error) throw error;
  const changed = (data ?? []).filter((r) => r.status !== status);
  try {
    if (changed.length) await db.from("hub_essentials").update({ status }).in("id", changed.map((r) => r.id));
    await run();
  } finally {
    for (const r of changed) await db.from("hub_essentials").update({ status: r.status }).eq("id", r.id);
  }
}

async function openAsAgent(page: Page, path: string) {
  await signIn(page, "agent@travelxm.test");
  await page.goto(path);
}

test("the menu has Travel Essentials, marked New", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  const item = page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: /Travel Essentials/ });
  await expect(item).toHaveAttribute("href", "/travel-essentials");
  await expect(item).toContainText("New");
  await item.click();
  await expect(page).toHaveURL(/\/travel-essentials$/);
  await expect(item).toHaveAttribute("aria-current", "page");
});

test("the landing page shows every published collection, in its group", async ({ page }) => {
  await withStatus({ slugs: ["tropical-weather-ready"] }, "published", async () => {
    const { total, layers } = await publishedByLayer();
    await openAsAgent(page, "/travel-essentials");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pack right for Costa Rica");
    await expect(page.getByRole("heading", { level: 2, name: "For you: shop for your own trip" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "For your clients: recommend a list" })).toBeVisible();
    await expect(page.getByText("Products open on Amazon", { exact: false }).first()).toBeVisible();
    // The green button counts what advisors can really open.
    await expect(page.getByRole("link", { name: `See the ${total} packing lists` })).toBeVisible();

    const chips = page.getByRole("navigation", { name: "Kinds of packing list" });
    for (const { layer, rows } of layers) {
      const name = LAYER_INTRO[layer].title;
      const group = page.getByRole("region", { name });
      if (!rows.length) {
        // A kind with nothing published has no heading and no chip.
        await expect(group).toHaveCount(0);
        await expect(chips.getByRole("link", { name: new RegExp(`^${LAYER_LABEL[layer]}`) })).toHaveCount(0);
        continue;
      }
      await expect(group.getByRole("heading", { level: 2, name })).toBeVisible();
      await expect(group.getByRole("link", { name: /Read the guide/ })).toHaveCount(rows.length);
      await expect(group.getByRole("heading", { level: 3, name: rows[0].title, exact: true })).toBeVisible();
      await expect(chips.getByRole("link", { name: `${LAYER_LABEL[layer]} ${rows.length}` })).toBeVisible();
    }
    await expect(page.getByRole("link", { name: /Read the guide/ })).toHaveCount(total);

    // A card carries its title, one line and the number of products.
    const card = page.getByRole("link", { name: /Tropical Weather Ready/ }).filter({ hasText: "Read the guide" });
    await expect(card).toContainText("9 products");
    await expect(card).toContainText("Light, quick-dry gear for heat, humidity and sudden showers.");

    // The tabs the owner did not ask for are not there.
    await expect(page.getByText(/wishlist/i)).toHaveCount(0);
    await expect(page.getByText(/create a client list/i)).toHaveCount(0);

    await card.click();
    await expect(page).toHaveURL(/\/travel-essentials\/tropical-weather-ready$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tropical Weather Ready" })).toBeVisible();
  });
});

test("a kind with no published collection is left out: no heading, no chip, no link to a draft", async ({ page }) => {
  await withStatus({ slugs: ["tortuguero-canals-turtles"] }, "published", async () => {
    await withStatus({ layer: "activity" }, "draft", async () => {
      const { total, layers } = await publishedByLayer();
      expect(layers.find((l) => l.layer === "activity")!.rows).toHaveLength(0);
      await openAsAgent(page, "/travel-essentials");
      await expect(page.getByRole("link", { name: `See the ${total} packing lists` })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: "By activity" })).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Kinds of packing list" }).getByRole("link", { name: /By activity/ })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Read the guide/ })).toHaveCount(total);
      await expect(page.getByText(/\b0 (products|lists)\b/)).toHaveCount(0);

      // A guide's "Pairs well with" rows only point to collections advisors can open.
      await withStatus({ slugs: ["coastal-days-beach-kit"] }, "draft", async () => {
        await page.goto("/travel-essentials/tortuguero-canals-turtles");
        const main = page.locator("main");
        await expect(main.getByRole("heading", { level: 1, name: "Tortuguero Canals & Turtles" })).toBeVisible();
        await expect(main.locator('a[href="/travel-essentials/coastal-days-beach-kit"]')).toHaveCount(0);
      });
    });
  });
});

test("a seeded collection reads as one guide: setting, products in the story, notes and related lists", async ({ page }) => {
  await withStatus({ slugs: ["tortuguero-canals-turtles", "tropical-weather-ready", "coastal-days-beach-kit"] }, "published", () => readsAsOneGuide(page));
});

async function readsAsOneGuide(page: Page) {
  await openAsAgent(page, "/travel-essentials/tortuguero-canals-turtles");
  const main = page.locator("main");
  await expect(main.getByRole("heading", { level: 1, name: "Tortuguero Canals & Turtles" })).toBeVisible();
  await expect(main.getByText("There is no road to Tortuguero.", { exact: false })).toBeVisible();
  await expect(main.getByText("How to read this list.")).toBeVisible();
  for (const heading of ["Getting there by open boat", "At the lodge", "The night turtle walk", "You do not need to buy", "Before you pack the suitcase", "Good to know", "Pairs well with"]) {
    await expect(main.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  }
  // Eight products, each a sentence in the story with its priority, none in a table.
  await expect(main.locator("li[data-priority]")).toHaveCount(8);
  await expect(main.locator("li[data-priority=essential]")).toHaveCount(2);
  const poncho = main.locator("li[data-priority]").filter({ hasText: "Rain poncho with backpack coverage." });
  await expect(poncho).toContainText("open boats");
  await expect(poncho).toContainText("Essential");
  await expect(main.locator("table")).toHaveCount(0);
  await expect(main.getByText("many lodges lend them", { exact: false })).toBeVisible();
  await expect(main.getByText("tight weight limits", { exact: false })).toBeVisible();
  await expect(main.getByText("Phones, cameras and flashlights are normally not allowed on the nesting beach", { exact: false })).toBeVisible();
  // Regional pages point to the two general lists the document names.
  await expect(main.getByRole("link", { name: /Tropical Weather Ready/ })).toHaveAttribute("href", "/travel-essentials/tropical-weather-ready");
  await expect(main.getByRole("link", { name: /Coastal Days Beach Kit/ })).toHaveAttribute("href", "/travel-essentials/coastal-days-beach-kit");
  // Search words are for the team only.
  await expect(main.getByText("rain poncho with backpack cover reusable")).toHaveCount(0);
}

test("with an Amazon link: share copies the link and a ready message, and Open in Amazon leaves in a new tab", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const row = await addCollection("linked", { amazon_url: LINK });
  await openAsAgent(page, `/travel-essentials/${row.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: row.title })).toBeVisible();
  await expect(page.getByText("Coming soon")).toHaveCount(0);

  const open = page.getByRole("link", { name: /Open in Amazon/ });
  await expect(open).toHaveCount(1);
  await expect(open).toHaveAttribute("href", LINK);
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.locator("main iframe")).toHaveCount(0);

  await page.evaluate(() => navigator.clipboard.writeText("nothing yet"));
  await page.getByRole("button", { name: "Share with a client" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(LINK);

  const dialog = page.getByRole("dialog", { name: "Share with a client" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("The Amazon list link")).toHaveValue(LINK);
  const message = dialog.getByLabel("A message you can send");
  await expect(message).toHaveValue(new RegExp(`${row.title}: A test packing list\\.`));
  await expect(message).toHaveValue(new RegExp(`See the list on Amazon: ${LINK.replace(/[?.]/g, "\\$&")}`));
  // No commission line unless the setting is switched on.
  await expect(message).not.toHaveValue(/commission/i);

  await dialog.getByRole("button", { name: "Copy message" }).click();
  await expect(dialog.getByRole("button", { name: "Message copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(row.title);
  expect(copied).toContain(LINK);

  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(LINK);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("on a phone the two buttons stay on screen above the bar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const row = await addCollection("phone", { amazon_url: LINK });
  await openAsAgent(page, `/travel-essentials/${row.slug}`);
  const share = page.getByRole("button", { name: "Share with a client" });
  const open = page.getByRole("link", { name: /Open in Amazon/ });
  await expect(share).toHaveCount(1);
  await expect(open).toHaveCount(1);
  await page.mouse.wheel(0, 1500);
  await expect(share).toBeInViewport();
  await expect(open).toBeInViewport();
  await expect(open).toHaveAttribute("target", "_blank");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test("without an Amazon link: Coming soon, the guide is readable and there are no buttons", async ({ page }) => {
  const row = await addCollection("soon");
  await openAsAgent(page, "/travel-essentials");
  const card = page.getByRole("link", { name: new RegExp(row.title) });
  await expect(card).toContainText("Coming soon");
  await expect(card).toContainText("3 products");
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: row.title })).toBeVisible();
  await expect(page.locator("main").getByText("Coming soon").first()).toBeVisible();
  await expect(page.getByRole("complementary").getByText("The Amazon list for this collection is being prepared.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Share with a client/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Open in Amazon/ })).toHaveCount(0);
  await expect(page.locator('main a[href*="amazon"]')).toHaveCount(0);
  // The guide itself is all there.
  await expect(page.getByRole("heading", { level: 2, name: "When the rain comes" })).toBeVisible();
  await expect(page.locator("main li[data-priority]")).toHaveCount(3);
  await expect(page.getByText("Life jackets: the operator provides them.")).toBeVisible();
});

test("an unpublished collection is hidden from advisors", async ({ page }) => {
  const draft = await addCollection("draft", { status: "draft", amazon_url: LINK });
  const archived = await addCollection("archived", { status: "archived" });
  await openAsAgent(page, "/travel-essentials");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(draft.title)).toHaveCount(0);
  await expect(page.getByText(archived.title)).toHaveCount(0);
  for (const row of [draft, archived]) {
    await page.goto(`/travel-essentials/${row.slug}`);
    await expect(page.getByRole("heading", { name: "Off the map" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: row.title })).toHaveCount(0);
  }
});

test("an admin adds the Amazon link, and the advisor then sees the buttons", async ({ page, browser }) => {
  const row = await addCollection("admin");
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/travel-essentials");
  await expect(page.getByRole("heading", { level: 1, name: "Travel Essentials" })).toBeVisible();
  // Search finds it; the list says it has no link yet.
  await page.getByRole("searchbox", { name: "Search collections" }).fill(`E2E admin ${stamp}`);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=E2E/);
  const line = page.getByRole("row").filter({ hasText: row.title });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("Not yet");
  await line.getByRole("link", { name: new RegExp(row.title) }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/travel-essentials/${row.id}$`));

  // Only Amazon addresses are accepted.
  const link = page.getByRole("textbox", { name: "Amazon list link" });
  await link.fill("https://www.amazon.com.evil.example/hz/wishlist/ls/1");
  await expect(page.getByText("That is not an Amazon link.", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That is not an Amazon link." }).first()).toBeVisible();
  const { data: untouched } = await db.from("hub_essentials").select("amazon_url").eq("id", row.id).single();
  expect(untouched?.amazon_url).toBeNull();

  // A real link and an edit to the guide save together.
  await link.fill(LINK);
  await page.getByLabel("One line for the card").fill("Edited by the admin.");
  await openAllFolds(page);
  await page.getByLabel("Product 1", { exact: true }).first().fill("Edited rain jacket");
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByText("Collection saved")).toBeVisible();
  const { data: saved } = await db.from("hub_essentials").select("amazon_url, description, guide").eq("id", row.id).single();
  expect(saved?.amazon_url).toBe(LINK);
  expect(saved?.description).toBe("Edited by the admin.");
  expect(JSON.stringify(saved?.guide)).toContain("Edited rain jacket");

  // The advisor, in their own browser.
  const agentContext = await browser.newContext();
  const agent = await agentContext.newPage();
  try {
    await signIn(agent, "agent@travelxm.test");
    await agent.goto(`/travel-essentials/${row.slug}`);
    await expect(agent.getByRole("heading", { level: 1, name: row.title })).toBeVisible();
    await expect(agent.getByRole("button", { name: "Share with a client" })).toBeVisible();
    await expect(agent.getByRole("link", { name: /Open in Amazon/ })).toHaveAttribute("href", LINK);
    await expect(agent.locator("main li[data-priority]").first()).toContainText("Edited rain jacket.");
    await expect(agent.getByText("Coming soon")).toHaveCount(0);
  } finally {
    await agentContext.close();
  }
});

test("an admin creates a collection from nothing and it appears for advisors", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/travel-essentials/new");
  const title = `E2E made ${stamp}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await openFold(page);
  await page.getByLabel("Web address").fill(`e2e-made-${stamp}`);
  await page.getByLabel("Kind of list").selectOption("region");
  await page.getByLabel("One line for the card").fill("Made in the admin screen.");
  await page.getByLabel("The place or activity").fill("First paragraph.\n\nSecond paragraph.");
  await page.getByRole("button", { name: "Add a part" }).click();
  await page.getByLabel("Heading").fill("On arrival");
  await page.getByRole("button", { name: "Add a product to part 1" }).click();
  await page.getByLabel("Product 1", { exact: true }).fill("Made-up umbrella");
  await page.getByLabel("Why it matters").fill("It rains on arrival.");
  await page.getByLabel("Priority").selectOption("essential");
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/admin\/travel-essentials\/[0-9a-f-]{36}$/);

  await page.goto(`/travel-essentials/e2e-made-${stamp}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.locator("main").getByText("By region")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "On arrival" })).toBeVisible();
  const product = page.locator("main li[data-priority=essential]");
  await expect(product).toContainText("Made-up umbrella.");
  await expect(product).toContainText("It rains on arrival.");
  await expect(page.locator("main").getByText("Coming soon").first()).toBeVisible();
});

test("the database refuses a link that is not Amazon's, whoever writes it", async () => {
  const row = await addCollection("check");
  for (const bad of ["https://example.com/list", "http://www.amazon.com/list", "https://www.amazon.com.evil.example/list", "javascript:alert(1)"]) {
    const { error } = await db.from("hub_essentials").update({ amazon_url: bad }).eq("id", row.id);
    expect(error?.message ?? "", bad).toMatch(/check constraint/);
  }
  const { error } = await db.from("hub_essentials").update({ amazon_url: "https://a.co/d/abc123" }).eq("id", row.id);
  expect(error).toBeNull();
});

test("advisors cannot open or change the admin side", async ({ page }) => {
  const row = await addCollection("guard");
  await signIn(page, "agent@travelxm.test");
  for (const path of ["/admin/travel-essentials", "/admin/travel-essentials/new", `/admin/travel-essentials/${row.id}`]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard/);
  }
  // Straight at the database with the advisor's own sign-in: row level security says no.
  const read = (name: string) => process.env[name] ?? readFileSync(".env.local", "utf8").match(new RegExp(`^${name}=(.*?)\r?$`, "m"))?.[1] ?? "";
  const asAgent = createClient(read("NEXT_PUBLIC_SUPABASE_URL"), read("NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
  expect((await asAgent.auth.signInWithPassword({ email: "agent@travelxm.test", password: PASSWORD })).error).toBeNull();
  const draft = await addCollection("guard-draft", { status: "draft" });
  expect((await asAgent.from("hub_essentials").select("id").eq("id", draft.id)).data).toEqual([]);
  expect((await asAgent.from("hub_essentials").select("id").eq("id", row.id)).data).toHaveLength(1);
  const changed = await asAgent.from("hub_essentials").update({ amazon_url: "https://a.co/d/agent" }).eq("id", row.id).select("id");
  expect(changed.data ?? []).toEqual([]);
  const removed = await asAgent.from("hub_essentials").delete().eq("id", row.id).select("id");
  expect(removed.data ?? []).toEqual([]);
  const added = await asAgent.from("hub_essentials").insert({ slug: `e2e-agent-${stamp}`, title: "Agent made this" });
  expect(added.error?.message ?? "").toMatch(/row-level security/);
  const { data: still } = await db.from("hub_essentials").select("amazon_url").eq("id", row.id).single();
  expect(still?.amazon_url).toBeNull();
  // Signed out, nothing can be read at all.
  const anon = createClient(read("NEXT_PUBLIC_SUPABASE_URL"), read("NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
  expect((await anon.from("hub_essentials").select("id")).data ?? []).toEqual([]);
});

test("anonymous visitors are sent to sign in", async ({ page }) => {
  await page.goto("/travel-essentials");
  await expect(page).toHaveURL(/\/login\?next=%2Ftravel-essentials/);
  await page.goto("/travel-essentials/tropical-weather-ready");
  await expect(page).toHaveURL(/\/login/);
});

/* ---------- Motion: the page glides, reveals once, and never hides anything for good ---------- */

/** True when every packing-list card is fully opaque and none is still waiting to be revealed. */
async function allCardsShown(page: Page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("li[data-reveal]"));
    return cards.length > 0 && cards.every((c) => getComputedStyle(c).opacity === "1" && c.dataset.revealState !== "pending");
  });
}

/** The page works before its script arrives; these tests are about what the script adds, so they wait for it. */
const motionReady = (page: Page) => expect(page.locator('[data-motion="on"]')).toBeAttached();

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("the green button glides to the lists and hands focus to the first heading", async ({ page }) => {
  await openAsAgent(page, "/travel-essentials");
  await motionReady(page);
  const { layers } = await publishedByLayer();
  const firstLayer = layers.find((l) => l.rows.length)!.layer;
  const heading = page.getByRole("heading", { level: 2, name: LAYER_INTRO[firstLayer].title });
  await expect(heading).not.toBeInViewport();

  await page.getByRole("link", { name: /See the \d+ packing lists/ }).click();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(/#collections$/);
  // It stops with the chips at the top of the screen, clear of the edge, and stays there.
  const chips = page.getByRole("navigation", { name: "Kinds of packing list" });
  await expect.poll(async () => (await chips.boundingBox())!.y).toBeGreaterThan(20);
  await expect.poll(async () => (await chips.boundingBox())!.y).toBeLessThan(140);
  // The first row arrived with the scroll.
  await expect(page.getByRole("region", { name: LAYER_INTRO[firstLayer].title }).getByRole("listitem").first()).toHaveCSS("opacity", "1");

  // A chip does the same for its own group.
  const last = [...layers].reverse().find((l) => l.rows.length)!.layer;
  await chips.getByRole("link", { name: new RegExp(`^${LAYER_LABEL[last]}`) }).click();
  const lastHeading = page.getByRole("heading", { level: 2, name: LAYER_INTRO[last].title });
  await expect(lastHeading).toBeFocused();
  await expect(lastHeading).toBeInViewport({ ratio: 1 });
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("every card is visible after scrolling to the bottom, and nothing widens the page", async ({ page }) => {
  await openAsAgent(page, "/travel-essentials");
  await motionReady(page);
  // In one jump, the hardest case: the cards in the middle never cross the screen.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => allCardsShown(page)).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);

  // And with the wheel, the way a person does it.
  await page.reload();
  await motionReady(page);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 500) await page.mouse.wheel(0, 500);
  await expect.poll(() => allCardsShown(page)).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("with reduced motion the page still works and every card is visible from the start", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await openAsAgent(page, "/travel-essentials");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await motionReady(page);
    // Nothing waits to be revealed, wherever it is on the page.
    expect(await allCardsShown(page)).toBe(true);
    expect(await page.locator("[data-reveal-state]").count()).toBe(0);

    const { layers } = await publishedByLayer();
    const heading = page.getByRole("heading", { level: 2, name: LAYER_INTRO[layers.find((l) => l.rows.length)!.layer].title });
    await page.getByRole("link", { name: /See the \d+ packing lists/ }).click();
    // The jump is instant: it has already arrived when the click returns.
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    expect(await noSidewaysScroll(page)).toBe(true);

    await page.getByRole("link", { name: /Read the guide/ }).first().click();
    await expect(page).toHaveURL(/\/travel-essentials\/[a-z0-9-]+$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await motionReady(page);
    expect(await page.locator("[data-reveal-state]").count()).toBe(0);
  } finally {
    await context.close();
  }
});

test("a guide marks the part being read, reveals every part, and the share dialog closes cleanly", async ({ page }) => {
  const item = await addCollection("motion", { amazon_url: LINK });
  await openAsAgent(page, `/travel-essentials/${item.slug}`);
  await motionReady(page);
  const toc = page.getByRole("navigation", { name: "In this guide" });
  await toc.getByRole("link", { name: /Nice extras/ }).click();
  const part = page.getByRole("heading", { level: 2, name: "Nice extras" });
  await expect(part).toBeFocused();
  await expect(part).toBeInViewport({ ratio: 1 });
  await expect(toc.getByRole("link", { name: /Nice extras/ })).toHaveAttribute("aria-current", "location");
  await expect(toc.locator('[aria-current="location"]')).toHaveCount(1);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('[data-reveal-state="pending"]')).toHaveCount(0);
  for (const section of await page.locator("section[data-reveal]").all()) await expect(section).toHaveCSS("opacity", "1");
  await expect(toc.locator('[aria-current="location"]')).toHaveCount(1);

  // The copy button keeps its size while its words change.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Share with a client" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Share with a client" });
  const copy = dialog.getByRole("button", { name: "Copy link" });
  // Laid-out size, which the dialog's own entrance and the press do not change.
  const size = (el: HTMLElement) => [el.offsetWidth, el.offsetHeight];
  const before = await copy.evaluate(size);
  await copy.click();
  const copied = dialog.getByRole("button", { name: "Link copied" });
  await expect(copied).toBeVisible();
  expect(await copied.evaluate(size)).toEqual(before);
  // Escape closes it, and it is really gone afterwards.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await noSidewaysScroll(page)).toBe(true);
});
