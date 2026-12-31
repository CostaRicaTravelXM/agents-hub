import os from "node:os";
import path from "node:path";
import { unlinkSync } from "node:fs";
import { DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { adminClient, storageClient } from "./admin-client";
import { costaRicaDay, openFold, signIn } from "./helpers";
import { allSaved, carousel, restoreHome, servedPictures, setHome, sideBanner, sidewaysOverflow, slide, snapshotHome, type HomeRow } from "./home-settings";

/**
 * The top banner as a carousel of slides: how advisors see it, how Admin > Home
 * edits it, and the click counts. Home settings are one shared row: this file
 * puts back what it found, and removes the clicks and the upload it made.
 */
test.describe.configure({ mode: "serial" });

const SHOTS = process.env.HOME_SHOTS;
const TOP = '[data-home-banner="top"]';
const RIGHT = '[data-home-banner="right"]';
const MISSING = "images/home/00000000-e2e-missing-slide.jpg";
const db = adminClient();
const uploaded: string[] = [];
const files: string[] = [];
let found: HomeRow;
let lastClick = 0;

test.beforeAll(async () => {
  found = await snapshotHome();
  const { data } = await db.from("hub_home_banner_clicks").select("id").order("id", { ascending: false }).limit(1);
  lastClick = data?.[0]?.id ?? 0;
});

test.afterAll(async () => {
  await restoreHome(found);
  await db.from("hub_home_banner_clicks").delete().gt("id", lastClick);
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

async function as(browser: Browser, email: string, reducedMotion: "reduce" | "no-preference" = "no-preference") {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion });
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
}

async function home(page: Page) {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();
}

/** The number of the slide on show. */
const showing = (page: Page) => page.locator('[data-slide][data-state="active"]').getAttribute("data-slide");
/** The picture inside a banner or slide, by the name of its file. */
const pictureOf = (key: string) => `img[src*="${encodeURIComponent(key.split("/").pop()!)}"]`;
/** Lets go of the banner: the pointer rests on the page below it. */
const pointerAway = (page: Page) => page.mouse.move(700, 700);
const clicksFor = async (slot: "top" | "right", key: string) => {
  const { count, error } = await db.from("hub_home_banner_clicks").select("id", { count: "exact", head: true }).eq("slot", slot).eq("image_key", key);
  if (error) throw new Error(JSON.stringify(error));
  return count ?? 0;
};

test("several slides change on their own, wait under the pointer and the keyboard, and answer to dots, arrows and Pause", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await as(browser, "agent@travelxm.test");
  await home(page);
  const [a, b, c, d] = await servedPictures(page, 4);
  await setHome({
    top_banner: carousel([slide(a, { link: "/offers" }), slide(b), slide(c, { link: "https://www.travelxm.com/green-season" }), slide(d)], 3),
    right_banner: sideBanner(null),
  });
  await home(page);

  const banner = page.locator(TOP);
  await expect(banner).toHaveAttribute("role", "region");
  await expect(banner).toHaveAttribute("aria-roledescription", "carousel");
  await expect(banner).toHaveAttribute("aria-label", "Promotions");
  expect(await showing(page)).toBe("1");
  // The same slot as a single banner: under the top strip, a quarter as tall as wide, rounded.
  // (Polled: the banner rises into place for a moment when the page opens.)
  await expect
    .poll(async () => {
      const box = (await banner.boundingBox())!;
      return [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)];
    })
    .toEqual([328, 72, 1080, 240]);
  await expect(banner).toHaveCSS("border-top-left-radius", /^(?!0px)/);

  // Only the first picture is fetched ahead; once it has loaded, its two neighbours wait ready and the fourth is not in the page.
  await expect(page.locator('link[rel="preload"][as="image"]').filter({ has: page.locator(`xpath=self::*[contains(@imagesrcset, "${encodeURIComponent(a.split("/").pop()!)}")]`) })).toHaveCount(1);
  for (const other of [b, c, d]) expect(await page.locator(`link[rel="preload"][imagesrcset*="${encodeURIComponent(other.split("/").pop()!)}"]`).count()).toBe(0);
  await expect(banner.locator("img")).toHaveCount(3);
  await expect(banner.locator(pictureOf(c))).toHaveCount(0);
  // One slide is on show. A slide that is a link has a neutral name; the others are decoration.
  await expect(banner.locator("[data-slide]").filter({ visible: true })).toHaveCount(1);
  await expect(banner.locator('[data-slide="1"] a')).toHaveAttribute("aria-label", "Promotion 1 of 4");
  await expect(banner.locator('[data-slide="1"] a')).toHaveAttribute("href", "/offers");
  await expect(banner.locator('[data-slide="1"] img')).toHaveAttribute("alt", "");
  await expect(banner.locator('[data-slide="2"] a')).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/carousel-1440.png` });
  if (SHOTS) await banner.screenshot({ path: `${SHOTS}/carousel-banner.png` });

  // On its own: every 3 seconds here, the old slide moving out as the new one moves in.
  await expect.poll(() => showing(page), { timeout: 8_000 }).toBe("2");
  await expect(banner.locator('[data-slide="1"]')).toHaveAttribute("data-state", "idle");
  await expect(banner.locator('[data-slide="2"]')).toHaveCSS("transition-duration", "0.34s");
  await expect.poll(() => showing(page), { timeout: 8_000 }).toBe("3");
  await expect(banner.locator('[data-slide="3"] a')).toHaveAttribute("aria-label", "Promotion 3 of 4 (opens in a new tab)");
  await expect(banner.locator('[data-slide="3"] a')).toHaveAttribute("target", "_blank");

  // Under the pointer it waits.
  await banner.hover({ position: { x: 40, y: 40 } });
  await expect(banner).toHaveAttribute("data-waiting", "");
  const held = await showing(page);
  await page.waitForTimeout(4_500);
  expect(await showing(page)).toBe(held);
  // ...and goes on when the pointer leaves.
  await pointerAway(page);
  await expect(banner).not.toHaveAttribute("data-waiting", /.*/);
  await expect.poll(() => showing(page), { timeout: 8_000 }).not.toBe(held);

  // The dots: one for each slide, real buttons with names, tall enough for a finger.
  const dots = banner.locator("[data-slide-dot]");
  await expect(dots).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await expect(dots.nth(i)).toHaveAccessibleName(`Show promotion ${i + 1} of 4`);
    const size = (await dots.nth(i).boundingBox())!;
    expect(size.height).toBeGreaterThanOrEqual(44);
    expect(size.width).toBeGreaterThanOrEqual(24);
  }
  await dots.nth(3).click();
  expect(await showing(page)).toBe("4");
  await expect(dots.nth(3)).toHaveAttribute("aria-current", "true");
  await expect(banner.locator('[aria-current="true"]')).toHaveCount(1);
  await dots.nth(0).click();
  expect(await showing(page)).toBe("1");
  await expect(banner.locator(pictureOf(a))).toBeVisible();

  // The keyboard: while it is inside the banner nothing moves on its own, and the arrows step, last to first too.
  await pointerAway(page);
  await banner.locator('[data-slide="1"] a').focus();
  await page.keyboard.press("Tab");
  await expect(dots.nth(0)).toBeFocused();
  await expect(banner).toHaveAttribute("data-waiting", "");
  await page.waitForTimeout(4_500);
  expect(await showing(page)).toBe("1");
  await page.keyboard.press("ArrowLeft");
  expect(await showing(page)).toBe("4");
  await expect(dots.nth(3)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  expect(await showing(page)).toBe("1");
  await expect(dots.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  expect(await showing(page)).toBe("2");
  // From a slide's link the arrow moves on, and the keyboard is not left on a slide that is gone.
  await dots.nth(2).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(banner.locator('[data-slide="3"] a')).toBeFocused();
  await page.keyboard.press("ArrowRight");
  expect(await showing(page)).toBe("4");
  await expect(dots.nth(3)).toBeFocused();

  // Pause stops it for good, pointer or no pointer; Play starts it again.
  await page.getByRole("heading", { level: 1 }).click();
  await banner.getByRole("button", { name: "Pause the slides" }).click();
  await expect(banner.getByRole("button", { name: "Play the slides" })).toBeVisible();
  await pointerAway(page);
  await page.getByRole("heading", { level: 1 }).click();
  const paused = await showing(page);
  await page.waitForTimeout(4_500);
  expect(await showing(page)).toBe(paused);
  await banner.getByRole("button", { name: "Play the slides" }).click();
  await pointerAway(page);
  await page.getByRole("heading", { level: 1 }).click();
  await expect.poll(() => showing(page), { timeout: 8_000 }).not.toBe(paused);

  // In a tab that is not in front it waits too.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(banner).toHaveAttribute("data-waiting", "");
  expect(await sidewaysOverflow(page)).toBe(0);
  await context.close();
});

test("with reduced motion nothing moves on its own, and a dot swaps the slide at once", async ({ browser }) => {
  const { context, page } = await as(browser, "agent@travelxm.test", "reduce");
  await home(page);
  const [a, b, c] = await servedPictures(page, 3);
  await setHome({ top_banner: carousel([slide(a), slide(b), slide(c)], 3), right_banner: sideBanner(null) });
  await home(page);
  const banner = page.locator(TOP);
  await expect(banner.locator("[data-slide-dot]")).toHaveCount(3);
  await expect(banner).toHaveAttribute("data-waiting", "");
  // Nothing to pause, so no Pause button.
  await expect(banner.locator("[data-pause]")).toHaveCount(0);
  await page.waitForTimeout(4_500);
  expect(await showing(page)).toBe("1");
  await banner.locator("[data-slide-dot]").nth(1).click();
  expect(await showing(page)).toBe("2");
  // No slide on its way out: the old one is simply gone.
  await expect(banner.locator('[data-state="leaving"]')).toHaveCount(0);
  await expect(banner.locator("[data-slide]").filter({ visible: true })).toHaveCount(1);
  await context.close();
});

test("a slide past its last day is not shown, and one whose picture cannot be loaded is skipped", async ({ browser }) => {
  const { context, page } = await as(browser, "agent@travelxm.test", "reduce");
  await home(page);
  const [a, b, c] = await servedPictures(page, 3);
  const yesterday = costaRicaDay(-1);
  const today = costaRicaDay(0);

  // Ended yesterday, ends today, broken, no end: two slides are left, starting with the one that ends today.
  await setHome({ top_banner: carousel([slide(a, { until: yesterday }), slide(b, { until: today }), slide(MISSING), slide(c)]), right_banner: sideBanner(null) });
  await home(page);
  const banner = page.locator(TOP);
  await expect(banner.locator("[data-slide-dot]")).toHaveCount(2);
  await expect(banner.locator('[data-slide="1"]').locator(pictureOf(b))).toBeVisible();
  await expect(banner.locator(pictureOf(a))).toHaveCount(0);
  await banner.locator("[data-slide-dot]").nth(1).click();
  await expect(banner.locator('[data-slide="2"]').locator(pictureOf(c))).toBeVisible();

  // One slide left is a plain banner, with no dots.
  await setHome({ top_banner: carousel([slide(a, { until: yesterday }), slide(b, { link: "/offers" })]) });
  await home(page);
  await expect(page.locator(`a${TOP}`)).toHaveAttribute("aria-label", "Promotion");
  await expect(page.locator(TOP).locator(pictureOf(b))).toBeVisible();
  await expect(page.locator("[data-home-carousel]")).toHaveCount(0);
  await expect(page.locator("[data-slide-dot]")).toHaveCount(0);
  // The same when the first slide's picture is the broken one.
  await setHome({ top_banner: carousel([slide(MISSING), slide(c)]) });
  await home(page);
  await expect(page.locator("[data-home-carousel]")).toHaveCount(0);
  await expect(page.locator(TOP).locator(pictureOf(c))).toBeVisible();

  // Every slide ended: no banner, and the page starts where it does without one.
  await setHome({ top_banner: carousel([slide(a, { until: yesterday }), slide(b, { until: "2020-01-01" })]) });
  await home(page);
  await expect(page.locator("[data-home-banner]")).toHaveCount(0);
  await expect(page.locator("[data-home-frame]")).not.toHaveAttribute("data-top-banner", /.*/);
  expect(Math.round((await page.getByRole("heading", { level: 1 }).boundingBox())!.y)).toBe(40);
  await context.close();
});

test("a click on a banner that is a link is counted for advisors, not for the team, and Admin shows the count", async ({ browser }) => {
  test.setTimeout(120_000);
  const agent = await as(browser, "agent@travelxm.test", "reduce");
  await home(agent.page);
  const [a, b, c] = await servedPictures(agent.page, 3);
  await setHome({ top_banner: carousel([slide(a, { link: "/offers" }), slide(b)]), right_banner: sideBanner(c, "/fam-trips") });
  const before = { top: await clicksFor("top", a), plain: await clicksFor("top", b), right: await clicksFor("right", c) };

  // The click goes straight to the link; the count follows on its own.
  await home(agent.page);
  await agent.page.locator('[data-slide="1"] a').click();
  await expect(agent.page).toHaveURL(/\/offers$/);
  await expect.poll(() => clicksFor("top", a)).toBe(before.top + 1);
  await home(agent.page);
  await agent.page.locator(`a${RIGHT}`).click();
  await expect(agent.page).toHaveURL(/\/fam-trips$/);
  await expect.poll(() => clicksFor("right", c)).toBe(before.right + 1);
  const { data: row } = await db.from("hub_home_banner_clicks").select("slot, image_key, link, user_id").eq("slot", "right").eq("image_key", c).order("id", { ascending: false }).limit(1).single();
  const { data: me } = await db.from("profiles").select("id").eq("email", "agent@travelxm.test").single();
  expect(row).toEqual({ slot: "right", image_key: c, link: "/fam-trips", user_id: me!.id });

  // Asking the counter directly gets nowhere: a slide with no link, a picture that is not on Home, junk.
  for (const body of [{ slot: "top", key: b }, { slot: "top", key: MISSING }, { slot: "left", key: a }, { slot: "top" }, "nonsense"]) {
    expect((await agent.page.request.post("/api/hub/home-click", { data: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "text/plain" } })).status()).toBe(204);
  }
  await agent.page.waitForTimeout(500);
  expect([await clicksFor("top", a), await clicksFor("top", b), await clicksFor("top", MISSING)]).toEqual([before.top + 1, before.plain, 0]);
  // An advisor cannot read the clicks either.
  expect(await agent.page.evaluate(() => fetch("/api/hub/home-click").then((r) => r.status))).toBe(405);
  await agent.context.close();

  // The team looking at Home is not counted.
  const admin = await as(browser, "admin@travelxm.test", "reduce");
  await home(admin.page);
  await admin.page.locator('[data-slide="1"] a').click();
  await expect(admin.page).toHaveURL(/\/offers$/);
  await admin.page.waitForTimeout(1_500);
  expect(await clicksFor("top", a)).toBe(before.top + 1);

  // Admin > Home shows the count beside each slide and the right banner.
  await admin.page.goto("/admin/home");
  const rows = admin.page.locator("[data-slide-row]");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator("[data-slide-clicks]")).toHaveText(`Clicks: ${before.top + 1}`);
  await expect(rows.nth(1).locator("[data-slide-clicks]")).toHaveText(`Clicks: ${before.plain}`);
  await expect(admin.page.locator('[data-banner-form="right"] [data-banner-clicks]')).toHaveText(`Clicks: ${before.right + 1}`);
  await admin.context.close();
});

test("Admin > Home: slides are added, reordered by buttons and by dragging, removed and saved, with the seconds", async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = await as(browser, "admin@travelxm.test", "reduce");
  const page = admin.page;
  await home(page);
  const [a, b, c] = await servedPictures(page, 3);
  await setHome({ top_banner: carousel([slide(a, { link: "/offers" }), slide(b, { until: costaRicaDay(-1) }), slide(c)], 6), right_banner: sideBanner(c, "/offers") });
  await page.goto("/admin/home");

  const form = page.locator('[data-banner-form="top"]');
  const rows = form.locator("[data-slide-row]");
  const order = () => rows.locator("img").evaluateAll((imgs) => imgs.map((i) => decodeURIComponent((i as HTMLImageElement).src)));
  const expectOrder = async (keys: string[]) => {
    await expect(rows).toHaveCount(keys.length);
    const srcs = await order();
    keys.forEach((k, i) => expect(srcs[i], `slide ${i + 1}`).toContain(k.split("/").pop()!));
  };
  const save = page.getByRole("button", { name: "Save Home" });
  const bar = page.locator("[data-save-bar]");
  await expectOrder([a, b, c]);
  await expect(form.getByLabel("Link for slide 1")).toHaveValue("/offers");
  await expect(form.getByLabel("Show slide 2 until")).toHaveValue(costaRicaDay(-1));
  await expect(form.getByLabel("Seconds per slide")).toHaveValue("6");
  await expect(allSaved(page)).toBeVisible();
  // A slide past its day says so, so nobody wonders why Home does not show it.
  await expect(rows.nth(1).locator("[data-slide-ended]")).toContainText("Advisors no longer see it.");
  await expect(rows.nth(0).locator("[data-slide-ended]")).toHaveCount(0);

  // By keyboard: the third slide goes to the top. The same button keeps the focus, and each move is announced.
  const up = form.getByRole("button", { name: "Move slide 3 up" });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(form.locator('[aria-live="polite"]')).toHaveText("Slide moved up. Now number 2 of 3.");
  await expect(form.getByRole("button", { name: "Move slide 2 up" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expectOrder([c, a, b]);
  // At the top the button says it can go no further, and pressing it changes nothing.
  await expect(form.getByRole("button", { name: "Move slide 1 up" })).toBeFocused();
  await expect(form.getByRole("button", { name: "Move slide 1 up" })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expectOrder([c, a, b]);
  await form.getByRole("button", { name: "Move slide 1 down" }).click();
  await expectOrder([a, c, b]);
  await expect(bar).toContainText("Not saved yet");

  // By dragging the handle: the first slide is dropped below the last.
  const handle = rows.nth(0).locator("[data-drag-handle]");
  const from = (await handle.boundingBox())!;
  const last = (await rows.nth(2).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, last.y + last.height - 6, { steps: 14 });
  await page.mouse.up();
  await expectOrder([c, b, a]);
  // ...and back up one place.
  const again = (await rows.nth(2).locator("[data-drag-handle]").boundingBox())!;
  const middle = (await rows.nth(1).boundingBox())!;
  await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
  await page.mouse.down();
  await page.mouse.move(again.x + again.width / 2, middle.y + 10, { steps: 10 });
  await page.mouse.up();
  await expectOrder([c, a, b]);
  // What was typed in a slide travels with it.
  await expect(form.getByLabel("Link for slide 2")).toHaveValue("/offers");
  await expect(form.getByLabel("Show slide 3 until")).toHaveValue(costaRicaDay(-1));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-home-slides.png`, fullPage: true });

  // The ended slide is removed; the seconds must be a whole number from 3 to 30.
  await form.getByRole("button", { name: "Remove slide 3" }).click();
  await expectOrder([c, a]);
  await form.getByLabel("Show slide 1 until").fill("2031-05-20");
  for (const [typed, message] of [["2", "must be a number from 3 to 30"], ["31", "must be a number from 3 to 30"], ["4.5", "must be a number from 3 to 30"], ["", "how many seconds"]] as const) {
    await form.getByLabel("Seconds per slide").fill(typed);
    await save.click();
    await expect(bar.getByRole("alert")).toContainText(message);
  }
  await form.getByLabel("Seconds per slide").fill("4");
  await save.click();
  await expect(allSaved(page)).toBeVisible();
  const stored = async () => (await db.from("hub_home_settings").select("top_banner, right_banner").single()).data!;
  expect((await stored()).top_banner).toEqual({ seconds: 4, slides: [{ image_key: c, link: null, until: "2031-05-20" }, { image_key: a, link: "/offers", until: null }] });
  // The right banner was not touched by saving the slides.
  expect((await stored()).right_banner).toEqual({ image_key: c, link: "/offers" });

  // Add a slide: the picture goes up with the banner upload and lands at the end.
  const file = path.join(os.tmpdir(), `e2e-home-slide-${Date.now()}.jpg`);
  await sharp({ create: { width: 1440, height: 360, channels: 3, background: "#f77f00" } }).jpeg({ quality: 70 }).toFile(file);
  files.push(file);
  const signed = page.waitForResponse((r) => r.url().endsWith("/api/admin/upload") && r.request().method() === "POST");
  await form.locator('input[type="file"]').setInputFiles(file);
  const key = (await (await signed).json()).key as string;
  uploaded.push(key);
  expect(key).toMatch(/^images\/home\/[0-9a-f]{8}-e2e-home-slide-\d+\.webp$/);
  await expect(rows).toHaveCount(3, { timeout: 30_000 });
  await form.getByLabel("Link for slide 3").fill("https://www.travelxm.com/green-season");
  await save.click();
  await expect(allSaved(page)).toBeVisible();
  expect((await stored()).top_banner).toEqual({
    seconds: 4,
    slides: [{ image_key: c, link: null, until: "2031-05-20" }, { image_key: a, link: "/offers", until: null }, { image_key: key, link: "https://www.travelxm.com/green-season", until: null }],
  });
  const { client, buckets } = storageClient();
  expect((await client.send(new HeadObjectCommand({ Bucket: buckets.public, Key: key }))).ContentType).toBe("image/webp");

  // It all comes back after a reload. Removing the uploaded slide and saving also removes its file;
  // a picture that belongs to a course is never deleted.
  await page.reload();
  await expect(rows).toHaveCount(3);
  await expect(form.getByLabel("Seconds per slide")).toHaveValue("4");
  await expect(form.getByLabel("Link for slide 3")).toHaveValue("https://www.travelxm.com/green-season");
  await form.getByRole("button", { name: "Remove slide 3" }).click();
  await form.getByRole("button", { name: "Remove slide 1" }).click();
  await save.click();
  await expect(allSaved(page)).toBeVisible();
  expect((await stored()).top_banner).toEqual({ seconds: 4, slides: [{ image_key: a, link: "/offers", until: null }] });
  await expect.poll(() => client.send(new HeadObjectCommand({ Bucket: buckets.public, Key: key })).then(() => "there", () => "gone")).toBe("gone");

  // Eight slides is the most: the upload gives way to a line that says so.
  await setHome({ top_banner: carousel([a, b, c, a, b, c, a, b].map((k) => slide(k)), 4) });
  await page.reload();
  await expect(rows).toHaveCount(8);
  await expect(form.locator("[data-slides-full]")).toHaveText("8 slides is the most. Remove one to add another.");
  await expect(form.locator('input[type="file"]')).toHaveCount(0);
  // A ninth stored by some other road is not read.
  await setHome({ top_banner: carousel([a, b, c, a, b, c, a, b, c].map((k) => slide(k)), 4) });
  await page.reload();
  await expect(rows).toHaveCount(8);

  // The right banner is a picture and a link. Taking the picture away is what turns it off.
  const right = page.locator('[data-banner-form="right"]');
  await openFold(page, "Right banner");
  await expect(right.getByLabel(/^Link/)).toHaveValue("/offers");
  await right.getByLabel(/^Link/).fill("javascript:alert(1)");
  await save.click();
  await expect(bar.getByRole("alert")).toContainText("starting with https://");
  await right.getByLabel(/^Link/).fill("/fam-trips");
  await save.click();
  await expect(allSaved(page)).toBeVisible();
  expect((await stored()).right_banner).toEqual({ image_key: c, link: "/fam-trips" });
  await right.getByRole("button", { name: "Remove file" }).click();
  await expect(bar).toContainText("Not saved yet");
  await save.click();
  await expect(allSaved(page)).toBeVisible();
  expect((await stored()).right_banner).toEqual({ image_key: null, link: null });
  await home(page);
  await expect(page.locator(RIGHT)).toHaveCount(0);
  await expect(page.locator("[data-home-frame]")).not.toHaveAttribute("data-right-banner", /.*/);
  await admin.context.close();
});
