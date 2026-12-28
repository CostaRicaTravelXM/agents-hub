"use server";

import { refresh } from "next/cache";
import { fail, permClient } from "@/lib/actions";
import { staleSave, type Saved } from "@/lib/hub/stale-save";
import { deleteUnusedFiles } from "@/lib/hub/unused-files";
import {
  normalizeBanner,
  normalizeCarousel,
  normalizeSections,
  parseBanner,
  parseCarousel,
  parseSections,
  type HomeBanner,
  type HomeBannerInput,
  type HomeCarousel,
  type HomeCarouselInput,
  type HomeSection,
} from "@/lib/hub/home";
import type { Json } from "@/lib/database.types";

/** Admin > Home. Every save needs "Edit" in the Home area; the database checks the same rule. */

/**
 * A picture that was replaced or removed is no longer used anywhere. Only a file
 * this screen uploaded is ever removed: never a photo that belongs to a course,
 * a trip or an offer. A picture both banners still use stays.
 */
const removeUnused = (before: (string | null)[]) => deleteUnusedFiles(...before.filter((key) => key?.startsWith("images/home/")).map((key): ["public", string | null] => ["public", key]));

type Row = { layout: Json; top_banner: Json; right_banner: Json };

/**
 * Writes one part of Home; the other parts stay as they are, so two people can work on two
 * parts. `opened` is this part as the form last knew it: when someone changed it since, nothing
 * is saved. Answers with the row as it was before.
 */
async function savePart<T>(column: keyof Row, read: (stored: unknown) => T, opened: unknown, next: T, value: unknown = next) {
  const { supabase } = await permClient("home", "update");
  const text = (v: unknown) => JSON.stringify(read(v));
  // Again when another part was saved between the read and the write.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: before, error } = await supabase.from("hub_home_settings").select("layout, top_banner, right_banner, updated_at").maybeSingle();
    if (error) throw error;
    const stored = text(before?.[column]);
    if (stored !== text(opened) && stored !== text(value)) return staleSave("changed");
    const row: Partial<Row> = { [column]: value as Json };
    const { data, error: e2 } = before
      ? await supabase.from("hub_home_settings").update(row).eq("id", true).eq("updated_at", before.updated_at).select("id")
      : await supabase.from("hub_home_settings").upsert({ id: true, ...row }, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (e2) throw e2;
    if (data.length) {
      refresh();
      return { ok: true as const, data: next, before };
    }
  }
  throw new Error("Someone is saving Home at the same time. Wait a moment, then save again.");
}

/** The top banner: its slides, in order, and how long each one stays. */
export async function saveHomeTopBanner(input: HomeCarouselInput, opened: HomeCarouselInput): Promise<Saved<HomeCarousel>> {
  try {
    const r = await savePart("top_banner", normalizeCarousel, opened, parseCarousel(input));
    if (!r.ok) return r;
    await removeUnused(normalizeCarousel(r.before?.top_banner).slides.map((s) => s.image_key));
    return { ok: true, data: r.data };
  } catch (e) {
    return fail(e);
  }
}

/** The right banner: a picture and, if wanted, a link. No picture: no banner. */
export async function saveHomeRightBanner(input: HomeBannerInput, opened: HomeBannerInput): Promise<Saved<HomeBanner>> {
  try {
    const r = await savePart("right_banner", normalizeBanner, opened, parseBanner(input));
    if (!r.ok) return r;
    await removeUnused([normalizeBanner(r.before?.right_banner).image_key]);
    return { ok: true, data: r.data };
  } catch (e) {
    return fail(e);
  }
}

export async function saveHomeSections(input: HomeSection[], opened: HomeSection[]): Promise<Saved<HomeSection[]>> {
  try {
    const sections = parseSections(input);
    const r = await savePart("layout", normalizeSections, opened, sections, { sections });
    return r.ok ? { ok: true, data: r.data } : r;
  } catch (e) {
    return fail(e);
  }
}
