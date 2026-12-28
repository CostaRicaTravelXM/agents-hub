import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { PASSWORD, firstMasterclass, signIn, uniqueEmail } from "./helpers";
import { carousel, clearHome, restoreHome, servedPictures, setHome, sideBanner, sidewaysOverflow, slide, snapshotHome, type HomeRow } from "./home-settings";

/**
 * Home on a phone (the `mobile` project): the top banner is kept, the right
 * banner is not shown, and the navigation is what it always was. Home settings
 * are one shared row: this file puts back what it found.
 */
test.describe.configure({ mode: "serial" });
// Positions are measured, and the reveal would still be moving things for a moment.
test.use({ contextOptions: { reducedMotion: "reduce" } });

let found: HomeRow;
let lastClick = 0;
test.beforeAll(async () => {
  found = await snapshotHome();
  const { data } = await adminClient().from("hub_home_banner_clicks").select("id").order("id", { ascending: false }).limit(1);
  lastClick = data?.[0]?.id ?? 0;
});
test.afterAll(async () => {
  await restoreHome(found);
  // The tap on a slide's link below is counted like any advisor's click: it is taken out again.
  await adminClient().from("hub_home_banner_clicks").delete().gt("id", lastClick);
});

test("phone: the top banner shows edge to edge, the right banner does not, and nothing scrolls sideways", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto("/dashboard");
  const [a, b] = await servedPictures(page);
  await setHome({ top_banner: carousel([slide(a)]), right_banner: sideBanner(b) });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();

  const width = page.viewportSize()!.width;
  const top = page.locator('[data-home-banner="top"]');
  await expect(top).toBeVisible();
  await expect(top.locator("img")).toBeVisible();
  const box = (await top.boundingBox())!;
  expect([Math.round(box.x), Math.round(box.y), Math.round(box.width)]).toEqual([0, 0, width]);
  expect(Math.round(box.height)).toBe(120);
  // The greeting starts right under it.
  const h1 = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  expect(h1.y).toBeGreaterThanOrEqual(box.height);
  expect(h1.y).toBeLessThan(box.height + 60);

  await expect(page.locator('[data-home-banner="right"]')).toBeHidden();
  expect(await sidewaysOverflow(page)).toBe(0);

  // It scrolls away with the page.
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(top).not.toBeInViewport();
  expect(await sidewaysOverflow(page)).toBe(0);
});

test("phone: the navigation is unchanged: five tabs, the bell, and no account button", async ({ page }) => {
  await clearHome();
  await signIn(page, "agent@travelxm.test");
  await page.goto("/dashboard");
  const tabs = page.getByRole("navigation", { name: "Main" });
  for (const label of ["Home", "Learn", "Trips", "Profile"]) await expect(tabs.getByRole("link", { name: label })).toBeVisible();
  await expect(tabs.getByRole("button", { name: "More" })).toBeVisible();
  await expect(tabs.getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("complementary")).toBeHidden();

  // The bell is where it was, alone: top right, 12px from the edges.
  const width = page.viewportSize()!.width;
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toBeVisible();
  const b = (await bell.boundingBox())!;
  expect([Math.round(b.x + b.width), Math.round(b.y), Math.round(b.width)]).toEqual([width - 12, 12, 48]);
  await expect(page.getByRole("button", { name: "Account menu" })).toBeHidden();

  // The account is still the Profile tab, with Sign out on the page.
  await tabs.getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.locator("[data-home-banner]")).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBe(0);
});

test("phone: Admin keeps its own top bar, without the account button", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin");
  await expect(page.getByRole("button", { name: "Open admin menu" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: /^Notifications/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account menu" })).toBeHidden();
  expect(await sidewaysOverflow(page)).toBe(0);
});

test("phone: a finger swipes the slides left and right, and a short nudge puts the slide back", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto("/dashboard");
  const [a, b, c] = await servedPictures(page, 3);
  // 30 seconds a slide, so only the finger moves them here.
  await setHome({ top_banner: carousel([slide(a, { link: "/offers" }), slide(b), slide(c)], 30), right_banner: sideBanner(null) });
  await page.goto("/dashboard");
  const banner = page.locator('[data-home-banner="top"]');
  await expect(banner.locator("[data-slide-dot]")).toHaveCount(3);
  await expect(banner).toHaveCSS("touch-action", "pan-y");
  const showing = () => banner.locator('[data-slide][data-state="active"]').getAttribute("data-slide");
  await expect(banner).toBeVisible();
  const box = (await banner.boundingBox())!;
  const y = box.y + 36;

  // A real touch, sent the way the phone's screen sends it.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  const drag = async (from: number, to: number, steps = 6) => {
    await touch("touchStart", from);
    for (let i = 1; i <= steps; i++) await touch("touchMove", from + ((to - from) * i) / steps);
    await touch("touchEnd");
  };
  // Clear of the bell, which sits over the banner's top right corner on a phone.
  const right = box.x + box.width - 100;
  const left = box.x + 40;

  // While the finger is down the next slide is already showing beside this one, and both follow it.
  await touch("touchStart", right);
  for (const x of [right - 20, right - 60, right - 100]) await touch("touchMove", x);
  await expect(banner).toHaveAttribute("data-dragging", "");
  await expect(banner.locator('[data-slide="2"]')).toHaveAttribute("data-state", "peek-next");
  expect(await banner.evaluate((el) => el.style.getPropertyValue("--xm-drag"))).toBe("-100px");
  for (const x of [right - 160, right - 220]) await touch("touchMove", x);
  await touch("touchEnd");
  await expect.poll(showing).toBe("2");
  await expect(banner).not.toHaveAttribute("data-dragging", /.*/);
  // The swipe did not count as a tap on the first slide's link.
  await expect(page).toHaveURL(/\/dashboard$/);

  await drag(right, left);
  await expect.poll(showing).toBe("3");
  // Past the last slide comes the first; and back again the other way.
  await drag(right, left);
  await expect.poll(showing).toBe("1");
  await drag(left, right);
  await expect.poll(showing).toBe("3");
  await drag(left, right);
  await expect.poll(showing).toBe("2");

  // A short, slow nudge is not a swipe: the slide comes back.
  await touch("touchStart", right);
  for (const x of [right - 10, right - 20, right - 30]) {
    await touch("touchMove", x);
    await page.waitForTimeout(150);
  }
  await touch("touchEnd");
  await page.waitForTimeout(700);
  expect(await showing()).toBe("2");
  await expect(banner.locator("[data-slide]").filter({ visible: true })).toHaveCount(1);

  // The dots are there for anyone who does not swipe, each one tall enough for a finger.
  const dot = banner.locator("[data-slide-dot]").first();
  const size = (await dot.boundingBox())!;
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(size.width).toBeGreaterThanOrEqual(24);
  await dot.tap();
  await expect.poll(showing).toBe("1");
  // A tap on a slide that is a link still opens it.
  await banner.locator('[data-slide="1"] a').tap({ position: { x: 30, y: 30 } });
  await expect(page).toHaveURL(/\/offers$/);
  expect(await sidewaysOverflow(page)).toBe(0);
});

test("phone: the learning card stacks (picture and course, the bar, a full-width button) and fits at 320 and 375 px", async ({ page }) => {
  const db = adminClient();
  const email = uniqueEmail("home-card");
  const { data: created, error } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: "Mia", last_name: "Midway", company: "Home Card Travel", hub_signup: "true" },
  });
  if (error) throw error;
  const id = created.user!.id;
  try {
    await db.from("agent_verifications").upsert({ user_id: id, status: "approved", answers: { company: "Home Card Travel" }, reviewed_at: new Date().toISOString() });
    await db.from("profiles").update({ hub_onboarded_at: new Date().toISOString() }).eq("id", id);
    const first = await firstMasterclass();
    const { data: course } = await db.from("courses").select("id").eq("slug", first.slug).single();
    const now = new Date().toISOString();
    const { error: enrollError } = await db.from("enrollments").insert({ user_id: id, course_id: course!.id, started_at: now, last_activity_at: now, progress_pct: 40 });
    if (enrollError) throw new Error(JSON.stringify(enrollError));
    await clearHome();
    await signIn(page, email);

    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto("/dashboard");
      const card = page.locator('[data-home-learning="continue"]');
      await expect(card).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      const at = async (selector: string) => (await card.locator(selector).boundingBox())!;
      const c = (await card.boundingBox())!;
      const thumb = await at("[data-learning-thumb]");
      const title = await at("h2");
      const bar = await at("[data-learning-progress]");
      const button = await at("a");
      // First the small picture with the course beside it...
      expect([Math.round(thumb.width), Math.round(thumb.height)]).toEqual([64, 64]);
      expect(title.x).toBeGreaterThanOrEqual(thumb.x + thumb.width);
      expect(title.y).toBeLessThan(thumb.y + thumb.height);
      await expect(card.getByRole("heading", { level: 2, name: first.title })).toBeVisible();
      await expect(card.getByText(/^Up next:/)).toBeVisible();
      // ...then the bar with its percentage, across the card...
      expect(bar.y).toBeGreaterThanOrEqual(thumb.y + thumb.height);
      await expect(card.locator("[data-learning-progress]")).toContainText("40%");
      // ...then the button, as wide as the card allows.
      expect(button.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(Math.round(button.width)).toBe(Math.round(c.width) - 40);
      expect(button.height).toBeGreaterThanOrEqual(44);
      // Nothing pokes out of the card or the screen.
      for (const part of [thumb, title, bar, button]) {
        expect(part.x).toBeGreaterThanOrEqual(c.x);
        expect(part.x + part.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
      }
      expect(c.x + c.width).toBeLessThanOrEqual(width);
      expect(await sidewaysOverflow(page), `sideways overflow at ${width}px`).toBe(0);
      if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/home-learning-card-${width}.png` });
    }
  } finally {
    await db.auth.admin.deleteUser(id);
  }
});
