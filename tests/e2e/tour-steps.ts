import { mkdirSync } from "node:fs";
import { expect, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { TOURS, type Tour, type TourName } from "../../lib/hub/tours";
import { adminClient } from "./admin-client";
import { signIn } from "./helpers";

/** What the specs about the short tours share. */
export const card = (page: Page) => page.locator("dialog[data-tour-card]");
export const button = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true });
export const texts = (name: TourName) => (TOURS[name] as Tour).steps.map((s) => s.text);

/** Signed in with the tours on. */
export async function touring(browser: Browser, email: string, options: BrowserContextOptions = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })).newPage();
  await signIn(page, email, undefined, { tours: true });
  return page;
}

export async function rows(userId: string) {
  const { data, error } = await adminClient().from("hub_tours").select("tour, status, version, last_step").eq("user_id", userId).order("tour");
  if (error) throw new Error(error.message);
  return data;
}

/** The card is whole on screen, clear of the bars of the page, and does not cover what it points at, which is lit. */
export async function expectClear(page: Page, what: string) {
  await expect(async () => {
    const m = await page.evaluate(() => {
      const box = (el: Element | null) => {
        const { top, left, right, bottom, width, height } = el!.getBoundingClientRect();
        return { top, left, right, bottom, width, height };
      };
      const bars = [...document.querySelectorAll("[data-bottom-bar]")].map(box).filter((b) => b.height > 0);
      return {
        card: box(document.querySelector("dialog[data-tour-card] > [tabindex]")),
        light: box(document.querySelector("[data-tour-light]")),
        width: document.documentElement.clientWidth,
        height: window.innerHeight,
        bar: Math.min(window.innerHeight, ...bars.map((b) => b.top)),
      };
    });
    const where = `${what} ${JSON.stringify(m)}`;
    expect(m.card.left, where).toBeGreaterThanOrEqual(0);
    expect(m.card.right, where).toBeLessThanOrEqual(m.width);
    expect(m.card.top, where).toBeGreaterThanOrEqual(0);
    expect(m.card.bottom, where).toBeLessThanOrEqual(m.width < 1024 ? m.bar : m.height);
    expect(Math.min(m.light.width, m.light.height), where).toBeGreaterThanOrEqual(24);
    expect(m.light.bottom, where).toBeLessThanOrEqual(m.height + 8);
    const apart = m.light.bottom <= m.card.top + 1 || m.light.top >= m.card.bottom - 1 || m.light.right <= m.card.left + 1 || m.light.left >= m.card.right - 1;
    expect(apart, `the card covers what it points at: ${where}`).toBe(true);
  }).toPass({ timeout: 6000 });
}

/** Walks a page's tour to the end, checking the place of the card at every step. A step may only be missing when its part of the page is. */
export async function walk(page: Page, href: string, name: TourName) {
  await page.goto(href);
  await expect(page.locator(`dialog[data-tour-card="${name}"]`), `${name} starts on ${href}`).toBeVisible();
  const missing = await page.evaluate(
    (names) => names.filter((at) => ![...document.querySelectorAll(`[data-tour="${at}"]`)].some((el) => el.getBoundingClientRect().height > 0)),
    TOURS[name].steps.map((s) => s.at) as string[],
  );
  const said: string[] = [];
  for (;;) {
    said.push((await card(page).locator("[aria-live]").textContent())!);
    await expectClear(page, `${name} step ${said.length}`);
    await tourShot(page, `${name.replace(".", "-")}-${said.length}-${page.viewportSize()!.width}`);
    if (await button(page, "Done").count()) break;
    await button(page, "Next").click();
  }
  await button(page, "Done").click();
  await expect(card(page)).toHaveCount(0);
  expect(said, `the steps of ${name}`).toEqual((TOURS[name] as Tour).steps.filter((s) => !missing.includes(s.at)).map((s) => s.text));
}

/** Screenshots for a person to look at: TOUR_SHOTS=folder. */
export async function tourShot(page: Page, name: string) {
  const dir = process.env.TOUR_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

export const ADVISOR_PAGES: [string, TourName][] = [
  ["/dashboard", "hub.home"],
  ["/courses", "hub.learning"],
  ["/fam-trips", "hub.fam-trips"],
  ["/offers", "hub.offers"],
  ["/quotes", "hub.quotes"],
  ["/quotes/new", "hub.quote-new"],
  ["/books", "hub.books"],
  ["/marketing", "hub.marketing"],
  ["/travel-essentials", "hub.travel-essentials"],
  ["/tools", "hub.tools"],
  ["/faqs", "hub.faqs"],
  ["/profile", "hub.profile"],
];

export const STAFF_PAGES: [string, TourName][] = [
  ["/admin/my-day", "admin.my-day"],
  ["/admin/quotes", "admin.quotes"],
  ["/admin/quotes/saved-replies", "admin.saved-replies"],
  ["/admin/quotes/daily-email", "admin.quote-settings"],
  ["/admin/overview", "admin.overview"],
  ["/admin/reports", "admin.reports"],
  ["/admin/courses", "admin.courses"],
  ["/admin/categories", "admin.categories"],
  ["/admin/agents", "admin.agents"],
  ["/admin/groups", "admin.groups"],
  ["/admin/team", "admin.team"],
  ["/admin/roles", "admin.roles"],
  ["/admin/notifications", "admin.notifications"],
  ["/admin/home", "admin.home"],
  ["/admin/fam-trips", "admin.fam-trips"],
  ["/admin/offers", "admin.offers"],
  ["/admin/books", "admin.books"],
  ["/admin/links", "admin.links"],
  ["/admin/travel-essentials", "admin.travel-essentials"],
  ["/admin/faqs", "admin.faqs"],
  ["/admin/tools/pdf-optimizer", "admin.pdf-optimizer"],
  ["/admin/tools/email-images", "admin.email-images"],
];
