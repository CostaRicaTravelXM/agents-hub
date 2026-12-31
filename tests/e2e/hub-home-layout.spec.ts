import os from "node:os";
import path from "node:path";
import { statSync, unlinkSync } from "node:fs";
import { DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { BANNER_SPECS, HOME_SECTIONS } from "../../lib/hub/home";
import { adminClient, storageClient } from "./admin-client";
import { openFold, PASSWORD, signIn } from "./helpers";
import { allSaved, carousel, clearHome, isServed, restoreHome, saveHome, servedPictures, setHome, sideBanner, sidewaysOverflow, slide, snapshotHome, type HomeRow } from "./home-settings";

/**
 * Home with its banners (one slide across the top here; the carousel is in hub-home-carousel.spec.ts), its sections in the order Admin chose, and the
 * account button beside the bell. Home settings are one shared row: this file
 * puts back what it found.
 */
test.describe.configure({ mode: "serial" });

const DEFAULT_ORDER = HOME_SECTIONS.map((s) => s.id);
const WIDTHS = [375, 768, 1024, 1280, 1440, 1920];
const uploaded: string[] = [];
const files: string[] = [];
let found: HomeRow;

test.beforeAll(async () => {
  found = await snapshotHome();
});

test.afterAll(async () => {
  await restoreHome(found);
  const { client, buckets } = storageClient();
  for (const key of uploaded) await client.send(new DeleteObjectCommand({ Bucket: buckets.public, Key: key })).catch(() => {});
  for (const f of files) {
    try {
      unlinkSync(f);
    } catch {
      // Already gone.
    }
  }
});

async function as(browser: Browser, email: string, viewport = { width: 1440, height: 900 }) {
  // Reduced motion: positions are measured, and the reveal would still be moving things for a moment.
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
}

async function home(page: Page) {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();
}

const sectionsOnHome = (page: Page) => page.locator("[data-home-section]").evaluateAll((els) => els.map((e) => e.getAttribute("data-home-section")));
const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} is not on the page`);
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
};
const TOP = '[data-home-banner="top"]';
const RIGHT = '[data-home-banner="right"]';

/** A small picture in a banner's proportions, made here so the test brings its own file. */
async function testPicture(name: string, width: number, height: number, colour: string) {
  const file = path.join(os.tmpdir(), `${name}-${Date.now()}.jpg`);
  await sharp({ create: { width, height, channels: 3, background: colour } }).jpeg({ quality: 70 }).toFile(file);
  files.push(file);
  return file;
}

/** A real photo as a PNG at banner size and beyond: well over 5 MB. */
async function heavyPicture(name: string) {
  const file = path.join(os.tmpdir(), `${name}-${Date.now()}.png`);
  await sharp(path.join(process.cwd(), "public/photos/fam-trips/papagayo.jpg")).resize(4800, 1200, { fit: "cover" }).png({ compressionLevel: 1 }).toFile(file);
  files.push(file);
  expect(statSync(file).size).toBeGreaterThan(5 * 1024 * 1024);
  return file;
}

test("with no settings Home is the standard page: no banners, every section in its usual order", async ({ browser }) => {
  await clearHome();
  const { context, page } = await as(browser, "agent@travelxm.test");
  await home(page);
  await expect(page.locator("[data-home-banner]")).toHaveCount(0);
  const frame = page.locator("[data-home-frame]");
  await expect(frame).not.toHaveAttribute("data-top-banner", /.*/);
  await expect(frame).not.toHaveAttribute("data-right-banner", /.*/);

  // What Home shows is the standard order, less the sections with nothing in them.
  const shown = await sectionsOnHome(page);
  expect(shown).toEqual(DEFAULT_ORDER.filter((id) => shown.includes(id)));
  expect(shown).toEqual(expect.arrayContaining(["quote_cta", "modules"]));
  await expect(page.getByRole("heading", { name: "Need a quote for a client?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a quote" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Everything in the Hub" })).toBeAttached();
  // The page uses the whole width beside the sidebar and starts where it always did.
  const container = await box(page, "main .xm-container");
  expect(container.x + container.width).toBe(1440);
  expect((await box(page, "h1")).y).toBe(40);
  expect(await sidewaysOverflow(page)).toBe(0);
  await context.close();
});

test("the account is a round button right of the bell, with the same menu; the sidebar no longer holds it", async ({ browser }) => {
  const { context, page } = await as(browser, "agent@travelxm.test");
  await home(page);
  const pair = page.locator("[data-top-right]");
  const bell = pair.getByRole("button", { name: /^Notifications/ });
  const account = pair.getByRole("button", { name: "Account menu" });
  await expect(bell).toBeVisible();
  await expect(account).toBeVisible();
  const b = (await bell.boundingBox())!;
  const a = (await account.boundingBox())!;
  // Siblings: same size, same line, the bell on the left and the account nearest the window edge.
  expect([Math.round(a.width), Math.round(a.height)]).toEqual([48, 48]);
  expect([Math.round(b.width), Math.round(b.height)]).toEqual([48, 48]);
  expect(Math.round(a.y)).toBe(Math.round(b.y));
  expect(b.x + b.width).toBeLessThanOrEqual(a.x);
  expect(Math.round(a.x + a.width)).toBe(1440 - 20);
  // The button shows the picture or the initials only: the name and email are inside the menu.
  expect(((await account.innerText()) ?? "").trim().length).toBeLessThanOrEqual(3);

  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Account menu" })).toHaveCount(0);
  await expect(sidebar.getByText("agent@travelxm.test")).toHaveCount(0);

  // By keyboard: the bell, then the account, then the page.
  await bell.focus();
  await page.keyboard.press("Tab");
  await expect(account).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText("agent@travelxm.test")).toBeVisible();
  for (const item of ["Profile", "Certificates", "Sign out"]) await expect(menu.getByRole("menuitem", { name: item })).toBeVisible();
  // The menu opens under the button and stays inside the window.
  const m = (await menu.boundingBox())!;
  expect(m.y).toBeGreaterThanOrEqual(a.y + a.height);
  expect(m.x + m.width).toBeLessThanOrEqual(1440);
  await page.screenshot({ path: process.env.HOME_SHOTS ? `${process.env.HOME_SHOTS}/top-right-pair-open.png` : undefined, clip: { x: 1440 - 420, y: 0, width: 420, height: 340 } });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(account).toBeFocused();

  await account.click();
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/profile$/);

  // On other pages and at the narrowest desktop width the pair is still there.
  for (const [url, width] of [["/courses", 1024], ["/quotes", 1280], ["/profile", 1920]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    await expect(pair.getByRole("button", { name: "Account menu" })).toBeVisible();
    const again = (await pair.getByRole("button", { name: "Account menu" }).boundingBox())!;
    expect(Math.round(again.x + again.width)).toBe(width - 20);
    expect(await sidewaysOverflow(page)).toBe(0);
  }

  // Signing out from the menu works.
  await pair.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/profile"));
  await expect(page.getByRole("button", { name: "Account menu" })).toHaveCount(0);
  await context.close();
});

test("Admin has the same pair, and its sidebar is free for the menu", async ({ browser }) => {
  const { context, page } = await as(browser, "admin@travelxm.test");
  for (const [url, width] of [["/admin", 1440], ["/admin/quotes", 1024], ["/admin/agents", 1280]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    const pair = page.locator("[data-top-right]");
    const bell = pair.getByRole("button", { name: /^Notifications/ });
    const account = pair.getByRole("button", { name: "Account menu" });
    await expect(bell).toBeVisible();
    await expect(account).toBeVisible();
    const b = (await bell.boundingBox())!;
    const a = (await account.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(a.x);
    expect(Math.round(a.x + a.width)).toBe(width - 20);
    // Nothing of the page sits under the pair: the first heading starts below it.
    const h1 = (await page.getByRole("heading", { level: 1 }).first().boundingBox())!;
    expect(h1.y).toBeGreaterThanOrEqual(a.y + a.height);
    expect(await sidewaysOverflow(page)).toBe(0);
  }
  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByRole("navigation", { name: "Switch view" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Home", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Account menu" })).toHaveCount(0);
  await page.locator("[data-top-right]").getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menu").getByText("admin@travelxm.test")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await context.close();
});

test("an advisor cannot open Admin > Home", async ({ browser }) => {
  const { context, page } = await as(browser, "agent@travelxm.test");
  await page.goto("/admin/home");
  await expect(page).toHaveURL(/\/dashboard$/);
  await context.close();
});

test("an admin sets both banners, and an advisor sees them: the top one scrolls away, the right one stays", async ({ browser }) => {
  test.setTimeout(240_000);
  await clearHome();
  const admin = await as(browser, "admin@travelxm.test");
  const page = admin.page;
  await page.goto("/admin/home");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.locator("[data-home-changed]")).toContainText("Nobody has changed Home yet");
  // The sizes for the design team are on the screen, one short line each.
  await expect(page.locator('[data-banner-size="top"]')).toHaveText("2880 × 720 px. Keep the important part in the middle 1800 × 320. JPG, PNG or WebP up to 40 MB.");
  await expect(page.locator('[data-banner-size="right"]')).toHaveText("600 × 2400 px. Keep the important part in the middle 460 × 1100. JPG, PNG or WebP up to 40 MB.");
  await expect(page.getByRole("link", { name: /Preview Home/ })).toHaveAttribute("href", "/dashboard");

  const forms = { top: page.locator('[data-banner-form="top"]'), right: page.locator('[data-banner-form="right"]') };
  // The focal choice, the description box and the on/off switch are gone: a banner that has a picture shows.
  await expect(page.getByLabel("Which part to keep in view")).toHaveCount(0);
  await expect(page.getByLabel(/Description for screen readers/)).toHaveCount(0);
  for (const form of [forms.top, forms.right]) await expect(form.getByRole("switch")).toHaveCount(0);
  await expect(forms.top.locator("[data-no-slides]")).toBeVisible();

  // A file that is not a picture is refused in plain words.
  await forms.top.locator('input[type="file"]').setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(forms.top.getByRole("alert")).toHaveText("That file type is not supported here.");
  // So is one over the limit.
  await forms.top.locator('input[type="file"]').setInputFiles({ name: "huge.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(40 * 1024 * 1024 + 1) });
  await expect(forms.top.getByRole("alert")).toHaveText("The file is larger than 40.0 MB.");

  // The top banner: one slide, with a link into the Hub. The file is over the old limits (noise does not
  // compress), and it is stored light and as WebP.
  let signed = page.waitForResponse((r) => r.url().endsWith("/api/admin/upload") && r.request().method() === "POST");
  await forms.top.locator('input[type="file"]').setInputFiles(await heavyPicture("e2e-home-top"));
  const topKey = (await (await signed).json()).key as string;
  uploaded.push(topKey);
  expect(topKey).toMatch(/^images\/home\/[0-9a-f]{8}-e2e-home-top-\d+\.webp$/);
  await expect(forms.top.locator("[data-slide-row]")).toHaveCount(1, { timeout: 30_000 });
  // A link that is neither a Hub page nor https is refused.
  await forms.top.getByLabel("Link for slide 1").fill("http://plain.example/offer");
  await saveHome(page);
  await expect(page.locator("[data-save-bar]").getByRole("alert")).toContainText("starting with https://");
  await forms.top.getByLabel("Link for slide 1").fill("/offers");
  await saveHome(page);
  await expect(allSaved(page)).toBeVisible();

  // The right banner, behind its closed line: a picture, no link.
  await openFold(page, "Right banner");
  signed = page.waitForResponse((r) => r.url().endsWith("/api/admin/upload") && r.request().method() === "POST");
  await forms.right.locator('input[type="file"]').setInputFiles(await testPicture("e2e-home-right", 300, 1200, "#00b4d8"));
  const rightKey = (await (await signed).json()).key as string;
  uploaded.push(rightKey);
  await expect(forms.right.getByRole("button", { name: "Replace" })).toBeVisible({ timeout: 30_000 });
  await saveHome(page);
  await expect(allSaved(page)).toBeVisible();

  // Stored as chosen, with who changed it and when; the files are in the public storage.
  const { data: row } = await adminClient().from("hub_home_settings").select("*").single();
  expect(row!.top_banner).toEqual({ seconds: 6, slides: [{ image_key: topKey, link: "/offers", until: null }] });
  expect(row!.right_banner).toEqual({ image_key: rightKey, link: null });
  const { data: me } = await adminClient().from("profiles").select("id, full_name").eq("email", "admin@travelxm.test").single();
  expect(row!.updated_by).toBe(me!.id);
  const { client, buckets } = storageClient();
  for (const key of [topKey, rightKey]) expect((await client.send(new HeadObjectCommand({ Bucket: buckets.public, Key: key }))).ContentType).toBe("image/webp");
  await page.reload();
  await expect(page.locator("[data-home-changed]")).toContainText(`Last changed by ${me!.full_name}`);
  await expect(page.locator('[data-banner-form="top"]').getByLabel("Link for slide 1")).toHaveValue("/offers");

  // The running app may read media from somewhere other than the storage this run uploads to
  // (a dev server pointed at the live media address). Then Home shows pictures it can reach.
  await home(page);
  if (!(await isServed(page, topKey))) {
    const [a, b] = await servedPictures(page);
    await setHome({ top_banner: carousel([slide(a, { link: "/offers" })]), right_banner: sideBanner(b) });
    test.info().annotations.push({ type: "note", description: "The app does not serve this run's uploads; Home was shown with pictures from published content instead." });
  }
  await admin.context.close();

  // ---- the advisor, on a laptop
  const { context, page: agent } = await as(browser, "agent@travelxm.test");
  await home(agent);
  const top = agent.locator(TOP);
  const right = agent.locator(RIGHT);
  await expect(top).toBeVisible();
  await expect(right).toBeVisible();
  // One slide is a plain banner: a link into the Hub with a neutral name, opening in the same tab. No dots.
  await expect(top).toHaveAttribute("href", "/offers");
  await expect(top).toHaveAttribute("aria-label", "Promotion");
  await expect(top).not.toHaveAttribute("target", /.*/);
  await expect(agent.locator("[data-home-carousel]")).toHaveCount(0);
  await expect(agent.locator("[data-slide-dot]")).toHaveCount(0);
  // Each picture is cropped around its centre to fill its slot, and is decoration to a screen reader.
  for (const b of [top, right]) {
    await expect(b.locator("img")).toHaveCSS("object-fit", "cover");
    await expect(b.locator("img")).toHaveCSS("object-position", "50% 50%");
    await expect(b.locator("img")).toHaveAttribute("alt", "");
  }
  // The right banner has no link, so it is not one.
  expect(await right.evaluate((e) => e.tagName)).toBe("DIV");
  // The pictures really loaded.
  for (const b of [top, right]) await expect.poll(() => b.locator("img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);

  // Both start under the bell and the account button, level with each other; the right one runs
  // down the window's right edge and the page keeps clear of it.
  const pairBottom = await agent.locator("[data-top-right]").evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
  const t0 = await box(agent, TOP);
  const r0 = await box(agent, RIGHT);
  expect(t0.y).toBe(72);
  expect(r0.y).toBe(72);
  expect(t0.y).toBeGreaterThanOrEqual(pairBottom);
  expect(r0).toEqual({ x: 1440 - 20 - 260, y: 72, width: 260, height: 900 - 72 - 20 });
  expect(t0.x).toBe(296 + 32);
  expect(t0.x + t0.width).toBeLessThanOrEqual(r0.x - 16);
  const container = await box(agent, "main .xm-container");
  expect(container.x + container.width).toBeLessThanOrEqual(r0.x);
  expect(await sidewaysOverflow(agent)).toBe(0);
  if (process.env.HOME_SHOTS) await agent.screenshot({ path: `${process.env.HOME_SHOTS}/home-1440x900-top.png` });

  // Scrolled down: the top banner has gone with the page, the right one has not moved.
  await agent.mouse.wheel(0, 1400);
  await expect.poll(() => agent.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  expect(await box(agent, RIGHT)).toEqual(r0);
  expect((await box(agent, TOP)).y).toBeLessThan(-200);
  await expect(top).not.toBeInViewport();
  await expect(right).toBeInViewport();
  if (process.env.HOME_SHOTS) await agent.screenshot({ path: `${process.env.HOME_SHOTS}/home-1440x900-scrolled.png` });
  // At the very bottom it is still in place.
  await agent.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await agent.waitForTimeout(300);
  expect(await box(agent, RIGHT)).toEqual(r0);

  // From 1536px the right banner is a little wider.
  await agent.setViewportSize({ width: 1920, height: 1080 });
  await home(agent);
  expect(await box(agent, RIGHT)).toEqual({ x: 1920 - 20 - 300, y: 72, width: 300, height: 1080 - 72 - 20 });

  // At 1024px there is no room for it: it is gone and the page takes the width. The top banner stays.
  await agent.setViewportSize({ width: 1024, height: 800 });
  await home(agent);
  await expect(right).toBeHidden();
  await expect(top).toBeVisible();
  const narrow = await box(agent, "main .xm-container");
  expect(narrow.x + narrow.width).toBe(1024);
  expect((await box(agent, TOP)).width).toBe(1024 - 296 - 64);
  if (process.env.HOME_SHOTS) await agent.screenshot({ path: `${process.env.HOME_SHOTS}/home-1024.png` });
  // Widening the window brings it back.
  await agent.setViewportSize({ width: 1440, height: 900 });
  await expect(right).toBeVisible();

  // No sideways scrolling at any width, phone to wide desktop.
  for (const width of WIDTHS) {
    await agent.setViewportSize({ width, height: 900 });
    await home(agent);
    await expect(top).toBeVisible();
    expect(await sidewaysOverflow(agent), `sideways overflow at ${width}px`).toBe(0);
    if (width < 1280) await expect(right).toBeHidden();
    else await expect(right).toBeVisible();
    if (width === 375 && process.env.HOME_SHOTS) await agent.screenshot({ path: `${process.env.HOME_SHOTS}/home-375.png` });
  }
  await context.close();
});

test("one picture per banner fits every screen: the safe zone printed in Admin is never cut", async ({ browser }) => {
  test.setTimeout(300_000);
  const { context, page } = await as(browser, "agent@travelxm.test");
  await home(page);
  // Any two pictures the app can show: only the slots are measured here.
  const [a, b] = await servedPictures(page);
  await setHome({ top_banner: carousel([slide(a)]), right_banner: sideBanner(b) });

  /** How much of a `source` picture is in view when it covers a `slot`, centred. */
  const inView = (source: { width: number; height: number }, slot: { width: number; height: number }) => {
    const scale = Math.max(slot.width / source.width, slot.height / source.height);
    return { width: Math.floor(slot.width / scale), height: Math.floor(slot.height / scale) };
  };
  const table: string[] = [];
  const least = { top: { width: Infinity, height: Infinity }, right: { width: Infinity, height: Infinity } };
  const note = (slot: "top" | "right", size: { width: number; height: number }) => {
    const seen = inView(BANNER_SPECS[slot], size);
    least[slot] = { width: Math.min(least[slot].width, seen.width), height: Math.min(least[slot].height, seen.height) };
    return seen;
  };

  for (const width of [375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await home(page);
    const t = await box(page, TOP);
    // Edge to edge at the very top; a quarter as tall as wide, never under 120px.
    expect([t.x, t.y, t.width]).toEqual([0, 0, width]);
    expect(t.height).toBe(Math.max(120, Math.round(width / 4)));
    await expect(page.locator(RIGHT)).toBeHidden();
    const seen = note("top", t);
    table.push(`${width}x800  top ${t.width}x${t.height} (sees ${seen.width}x${seen.height} of the picture)  right hidden`);
  }
  for (const width of [1024, 1280, 1366, 1440, 1536, 1920, 2560]) {
    for (const height of [720, 800, 900, 1080, 1440]) {
      await page.setViewportSize({ width, height });
      await home(page);
      const t = await box(page, TOP);
      expect(t.y).toBe(72);
      expect(t.height).toBeGreaterThanOrEqual(120);
      expect(t.height).toBeLessThanOrEqual(240);
      const seenTop = note("top", t);
      let line = `${width}x${height}  top ${t.width}x${t.height} (sees ${seenTop.width}x${seenTop.height})`;
      if (width >= 1280) {
        const r = await box(page, RIGHT);
        if (height >= 860) expect(r).toEqual({ x: width - 20 - (width >= 1536 ? 300 : 260), y: 72, width: width >= 1536 ? 300 : 260, height: height - 92 });
        else {
          // A low screen: slimmer, and whole (1:4), so it goes on below the window.
          const slim = Math.min(230, Math.max(180, width * 0.15));
          expect(r.y).toBe(72);
          expect(Math.abs(r.width - slim)).toBeLessThanOrEqual(1);
          expect(Math.abs(r.height - 4 * slim)).toBeLessThanOrEqual(2);
          expect(r.x + r.width).toBe(width - 20);
        }
        const seenRight = note("right", r);
        line += `  right ${r.width}x${r.height} (sees ${seenRight.width}x${seenRight.height})`;
      } else {
        await expect(page.locator(RIGHT)).toBeHidden();
        line += "  right hidden";
      }
      expect(await sidewaysOverflow(page), `sideways overflow at ${width}x${height}`).toBe(0);
      table.push(line);
    }
  }
  console.log(`\nHome banner slots, measured:\n${table.join("\n")}\nLeast of the top picture ever in view: ${least.top.width}x${least.top.height}\nLeast of the right picture ever in view: ${least.right.width}x${least.right.height}\n`);
  test.info().annotations.push({ type: "slots", description: table.join(" | ") });

  // The safe zone Admin prints fits inside the least that is ever in view.
  for (const slot of ["top", "right"] as const) {
    expect(least[slot].width, `${slot}: safe width`).toBeGreaterThanOrEqual(BANNER_SPECS[slot].safeWidth);
    expect(least[slot].height, `${slot}: safe height`).toBeGreaterThanOrEqual(BANNER_SPECS[slot].safeHeight);
  }
  await context.close();
});

test("on a low laptop screen the right banner is slim and whole: it scrolls with the page, then stays with its end in view", async ({ browser }) => {
  const { context, page } = await as(browser, "agent@travelxm.test", { width: 1366, height: 650 });
  await home(page);
  const [a, b] = await servedPictures(page);
  await setHome({ top_banner: carousel([slide(a)]), right_banner: sideBanner(b) });
  await home(page);
  const start = await box(page, RIGHT);
  expect(start.y).toBe(72);
  expect(start.width).toBeLessThan(210);
  expect(start.y + start.height).toBeGreaterThan(650);
  // The page keeps clear of it.
  const container = await box(page, "main .xm-container");
  expect(container.x + container.width).toBeLessThanOrEqual(start.x);
  if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/home-1366x650-top.png` });
  await page.evaluate(() => window.scrollTo(0, 100));
  expect((await box(page, RIGHT)).y).toBe(72 - 100);
  await page.evaluate(() => window.scrollTo(0, 700));
  const later = await box(page, RIGHT);
  expect(Math.abs(later.y + later.height - (650 - 20))).toBeLessThanOrEqual(1);
  if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/home-1366x650-scrolled.png` });
  expect(await sidewaysOverflow(page)).toBe(0);
  await context.close();
});

test("a banner whose picture cannot be loaded leaves no slot and no reserved column", async ({ browser }) => {
  await setHome({
    top_banner: carousel([slide("images/home/00000000-e2e-missing-top.jpg"), slide("images/home/00000000-e2e-missing-two.jpg")]),
    right_banner: sideBanner("images/home/00000000-e2e-missing-right.jpg"),
  });
  const { context, page } = await as(browser, "agent@travelxm.test");
  await home(page);
  await expect(page.locator("[data-home-banner]")).toHaveCount(0);
  await expect(page.locator("[data-home-frame]")).not.toHaveAttribute("data-right-banner", /.*/);
  await expect(page.locator("[data-home-frame]")).not.toHaveAttribute("data-top-banner", /.*/);
  await expect.poll(async () => (await box(page, "main .xm-container")).width).toBe(1440 - 296);
  // No broken-image icon anywhere on Home.
  expect(await page.locator("main img").evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0).length)).toBe(0);
  expect(await sidewaysOverflow(page)).toBe(0);
  await context.close();

  const again = await as(browser, "agent@travelxm.test");
  await home(again.page);
  const [a, b] = await servedPictures(again.page);
  // What was stored before the carousel still reads safely: a banner that was switched off is no banner,
  // one that was on is one slide. No slides at all is no banner either.
  await setHome({ top_banner: { image_key: a, alt: "", link: null, focal: "left", enabled: false }, right_banner: { image_key: b, alt: "", link: null, focal: "top", enabled: false } });
  await home(again.page);
  await expect(again.page.locator("[data-home-banner]")).toHaveCount(0);
  await setHome({ top_banner: carousel([]), right_banner: sideBanner(null) });
  await home(again.page);
  await expect(again.page.locator("[data-home-banner]")).toHaveCount(0);
  await setHome({ top_banner: { image_key: a, alt: "Arenal", link: null, focal: "left", enabled: true }, right_banner: { image_key: b, alt: "", link: "/offers", focal: "top", enabled: true } });
  await home(again.page);
  await expect(again.page.locator(`div${TOP}`)).toBeVisible();
  await expect(again.page.locator(`a${RIGHT}`)).toHaveAttribute("href", "/offers");
  await expect(again.page.locator(`a${RIGHT}`)).toHaveAttribute("aria-label", "Promotion");

  // A link outside the Hub opens in a new tab, and says so.
  await setHome({ top_banner: carousel([slide(a, { link: "https://www.travelxm.com/green-season" })]), right_banner: sideBanner(null) });
  await home(again.page);
  const top = again.page.locator(TOP);
  await expect(top).toHaveAttribute("target", "_blank");
  await expect(top).toHaveAttribute("rel", /noopener/);
  await expect(top).toHaveAttribute("aria-label", "Promotion (opens in a new tab)");
  // Without a link it is a decorative picture, not a link.
  await setHome({ top_banner: carousel([slide(a)]) });
  await home(again.page);
  await expect(again.page.locator(`div${TOP}`)).toBeVisible();
  await expect(again.page.locator(TOP).locator("img")).toHaveAttribute("alt", "");
  await again.context.close();
});

test("an admin reorders and hides sections, Home follows, and the standard layout comes back in one step", async ({ browser }) => {
  test.setTimeout(180_000);
  await clearHome();
  const admin = await as(browser, "admin@travelxm.test");
  const page = admin.page;
  await page.goto("/admin/home");
  const list = page.locator("[data-home-sections]");
  const order = () => list.locator("[data-section]").evaluateAll((els) => els.map((e) => e.getAttribute("data-section")));
  expect(await order()).toEqual(DEFAULT_ORDER);
  // The greeting is first and cannot be moved or hidden.
  const greeting = list.locator("li").first();
  await expect(greeting).toContainText("Greeting");
  await expect(greeting.getByRole("button")).toHaveCount(0);
  await expect(greeting.getByRole("switch")).toHaveCount(0);
  await expect(allSaved(page)).toBeVisible();

  // By keyboard: the module tiles go to the top. The same button keeps the focus, and each move is announced.
  const up = page.getByRole("button", { name: "Move Module tiles up" });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Module tiles moved up. Now number 4 of 7." })).toBeAttached();
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  expect(await order()).toEqual(["modules", "quote_cta", "quotes", "lead", "fam_trips", "offers"]);
  // At the top the button says it can go no further, and pressing it changes nothing.
  await expect(up).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  expect((await order())[0]).toBe("modules");
  await page.getByRole("button", { name: "Move Continue learning up" }).click();
  expect(await order()).toEqual(["modules", "quote_cta", "lead", "quotes", "fam_trips", "offers"]);

  // The quote card is hidden with its switch.
  const quoteSwitch = page.getByRole("switch", { name: "Show Need a quote for a client? on Home" });
  await quoteSwitch.focus();
  await page.keyboard.press("Space");
  await expect(quoteSwitch).toHaveAttribute("aria-checked", "false");
  await expect(list.locator('[data-section="quote_cta"]')).toContainText("Hidden");
  await expect(page.locator("[data-save-bar]")).toContainText("Not saved yet");
  if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/admin-home.png`, fullPage: true });

  // Nothing changes for advisors until it is saved.
  const agent = await as(browser, "agent@travelxm.test");
  await home(agent.page);
  const before = await sectionsOnHome(agent.page);
  expect(before).toEqual(DEFAULT_ORDER.filter((id) => before.includes(id)));

  await saveHome(page);
  await expect(allSaved(page)).toBeVisible();
  const { data: row } = await adminClient().from("hub_home_settings").select("layout").single();
  expect((row!.layout as { sections: { id: string; visible: boolean }[] }).sections).toEqual([
    { id: "modules", visible: true },
    { id: "quote_cta", visible: false },
    { id: "lead", visible: true },
    { id: "quotes", visible: true },
    { id: "fam_trips", visible: true },
    { id: "offers", visible: true },
  ]);

  // Home follows: tiles first, the learning card after them, no quote card. The greeting is still on top.
  await home(agent.page);
  const after = await sectionsOnHome(agent.page);
  expect(after[0]).toBe("modules");
  expect(after).not.toContain("quote_cta");
  expect(after).toEqual(["modules", "lead", "quotes", "fam_trips", "offers"].filter((id) => before.includes(id)));
  await expect(agent.page.getByRole("heading", { name: "Need a quote for a client?" })).toHaveCount(0);
  const h1 = await box(agent.page, "h1");
  const tiles = await box(agent.page, '[data-home-section="modules"]');
  expect(h1.y).toBeLessThan(tiles.y);
  if (before.includes("lead")) expect(tiles.y).toBeLessThan((await box(agent.page, '[data-home-section="lead"]')).y);
  // Reading order follows what is seen: the first link after the greeting is a module tile.
  expect(await agent.page.locator("main [data-home-section]").first().getAttribute("data-home-section")).toBe("modules");
  expect(await sidewaysOverflow(agent.page)).toBe(0);

  // Stored sections the Hub does not know, or a broken list, never break Home.
  await setHome({ layout: { sections: [{ id: "weather", visible: true }, { id: "offers" }, "junk", { id: "modules", visible: false }, { id: "modules", visible: true }] } });
  await home(agent.page);
  const odd = await sectionsOnHome(agent.page);
  expect(odd).not.toContain("modules");
  expect(odd).toEqual(["offers", "quote_cta", "quotes", "lead", "fam_trips"].filter((id) => before.includes(id)));
  await setHome({ layout: { sections: "nonsense" } });
  await home(agent.page);
  expect(await sectionsOnHome(agent.page)).toEqual(before);

  // Back to the standard layout, in one step, from Admin.
  await setHome({ layout: { sections: [{ id: "offers", visible: true }, { id: "lead", visible: false }] } });
  await page.reload();
  expect((await order())[0]).toBe("offers");
  await page.getByRole("button", { name: "Back to the standard layout" }).click();
  // Nothing changes for advisors until it is saved, like every other change here.
  await expect(page.locator("[data-save-bar]")).toContainText("Not saved yet");
  await saveHome(page);
  await expect(allSaved(page)).toBeVisible();
  expect(await order()).toEqual(DEFAULT_ORDER);
  for (const s of await list.getByRole("switch").all()) await expect(s).toHaveAttribute("aria-checked", "true");
  await home(agent.page);
  expect(await sectionsOnHome(agent.page)).toEqual(before);
  await expect(agent.page.getByRole("heading", { name: "Need a quote for a client?" })).toBeVisible();

  await agent.context.close();
  await admin.context.close();
});

test("a role that can only view Home in Admin sees the screen and cannot change it", async ({ browser }) => {
  const db = adminClient();
  const stamp = Date.now();
  const email = `home.viewer.${stamp}@e2e.test`;
  const { data: created, error: userError } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: "Vera", last_name: `Viewer ${stamp}`, hub_signup: true },
  });
  if (userError) throw userError;
  const userId = created.user!.id;
  const { data: role, error } = await db.from("hub_roles").insert({ name: `E2E Home viewer ${stamp}`, permissions: { home: ["read"] } }).select("id").single();
  if (error) throw new Error(JSON.stringify(error));
  try {
    await db.from("profiles").update({ role: "content_manager", hub_role_id: role!.id }).eq("id", userId);
    const { context, page } = await as(browser, email);
    await page.goto("/admin/home");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    await expect(page.getByRole("note")).toContainText("Your role can view this page but not change it");
    await expect(page.locator("[data-save-bar]")).toHaveCount(0);
    // Every field is switched off, and there is nothing to add, move or remove a slide with.
    await expect(page.getByLabel("Seconds per slide")).toBeDisabled();
    await expect(page.locator('[data-banner-form="top"] input[type="file"]')).toHaveCount(0);
    await expect(page.locator("[data-drag-handle]")).toHaveCount(0);
    // The menu shows Home and nothing this role cannot open.
    const nav = page.getByRole("complementary").getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Offers" })).toHaveCount(0);
    await context.close();
  } finally {
    await db.auth.admin.deleteUser(userId);
    await db.from("hub_roles").delete().eq("id", role!.id);
  }
});
