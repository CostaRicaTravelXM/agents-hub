import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { adminClient } from "./admin-client";

/** Home settings are one shared row, so every test that changes it puts back what it found. */
export type HomeRow = { id: boolean; layout: unknown; top_banner: unknown; right_banner: unknown; updated_by: string | null; updated_at: string } | null;

export async function snapshotHome(): Promise<HomeRow> {
  const { data, error } = await adminClient().from("hub_home_settings").select("*").maybeSingle();
  if (error) throw new Error(`Could not read Home settings: ${JSON.stringify(error)}`);
  return data as HomeRow;
}

/** No row at all: Home as it was before anyone changed it. */
export async function clearHome() {
  const { error } = await adminClient().from("hub_home_settings").delete().eq("id", true);
  if (error) throw new Error(`Could not clear Home settings: ${JSON.stringify(error)}`);
}

export async function restoreHome(row: HomeRow) {
  if (!row) return clearHome();
  const { error } = await adminClient().from("hub_home_settings").upsert(row);
  if (error) throw new Error(`Could not restore Home settings: ${JSON.stringify(error)}`);
}

export async function setHome(values: { layout?: unknown; top_banner?: unknown; right_banner?: unknown }) {
  const { error } = await adminClient().from("hub_home_settings").upsert({ id: true, ...values });
  if (error) throw new Error(`Could not set Home settings: ${JSON.stringify(error)}`);
}

/** The stored shapes (lib/hub/home.ts): the top banner is a list of slides, the right banner a picture and maybe a link. */
export const slide = (image_key: string, more: { link?: string | null; until?: string | null } = {}) => ({ image_key, link: null, until: null, ...more });
export const carousel = (slides: unknown[], seconds = 6) => ({ seconds, slides });
export const sideBanner = (image_key: string | null, link: string | null = null) => (image_key ? { image_key, link } : {});

/**
 * Where the running app serves media from. Usually NEXT_PUBLIC_MEDIA_URL in .env.local, but the dev
 * server may have been started with another value, so a picture already on the page is asked first.
 */
async function mediaBase(page: Page) {
  const seen = await page.evaluate(() => {
    for (const img of document.querySelectorAll<HTMLImageElement>('img[src*="/_next/image"]')) {
      const url = new URL(img.src).searchParams.get("url") ?? "";
      const at = url.indexOf("/images/");
      if (/^https?:/.test(url) && at > 0) return url.slice(0, at);
    }
    return null;
  });
  if (seen) return seen;
  const env = readFileSync(".env.local", "utf8");
  return (process.env.NEXT_PUBLIC_MEDIA_URL ?? env.match(/^NEXT_PUBLIC_MEDIA_URL=(.*?)\r?$/m)?.[1] ?? "").replace(/\/$/, "");
}

/** True when the running app can show this stored picture. Call it on a signed-in Hub page. */
export async function isServed(page: Page, key: string) {
  const base = await mediaBase(page);
  const res = await page.request.get(`/_next/image?url=${encodeURIComponent(`${base}/${key}`)}&w=640&q=75`);
  return res.ok();
}

/**
 * Two pictures the running app can show, taken from published content. For the case where the
 * app reads media from another place than the storage the uploads of this run go to.
 */
export async function servedPictures(page: Page, count = 2): Promise<string[]> {
  const db = adminClient();
  const [{ data: courses }, { data: trips }] = await Promise.all([
    db.from("courses").select("cover_key").like("cover_key", "images/%").eq("status", "published").limit(8),
    db.from("hub_fam_trips").select("image_key").like("image_key", "images/%").eq("status", "published").limit(8),
  ]);
  const candidates = [...(courses ?? []).map((c) => c.cover_key as string), ...(trips ?? []).map((t) => t.image_key as string)].filter((k) => /\.(jpe?g|png|webp)$/.test(k));
  const found: string[] = [];
  for (const key of candidates) {
    if (await isServed(page, key)) found.push(key);
    if (found.length === count) return found;
  }
  throw new Error(`Only ${found.length} of ${count} pictures from the published content can be shown by the running app.`);
}

/** No sideways scrolling: the page is exactly as wide as the window. */
export async function sidewaysOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** Admin > Home: the one Save, and the bar once everything is stored. */
export const saveHome = (page: Page) => page.getByRole("button", { name: "Save Home" }).click();
export const allSaved = (page: Page) => page.locator("[data-save-bar]").getByText("All saved");
