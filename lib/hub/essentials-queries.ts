import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";
import { LAYERS, parseGuide, productCount, type Guide, type Layer } from "@/lib/hub/essentials";

export type EssentialRow = Tables<"hub_essentials">;

/** A collection as the pages use it: the guide already checked, the products counted. */
export type Essential = Omit<EssentialRow, "guide" | "layer"> & { layer: Layer; guide: Guide; productCount: number };

function shape(row: EssentialRow): Essential {
  const guide = parseGuide(row.guide);
  const layer = (LAYERS as readonly string[]).includes(row.layer) ? (row.layer as Layer) : "general";
  return { ...row, layer, guide, productCount: productCount(guide) };
}

/** Published collections in the order the team chose. A short, staff-written list: all of it in one read. */
export const listEssentials = cache(async (): Promise<Essential[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_essentials").select("*").eq("status", "published").order("sort_order").order("title").limit(200).throwOnError();
  return data.map(shape);
});

export const getEssential = cache(async (slug: string): Promise<Essential | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_essentials").select("*").eq("slug", slug).eq("status", "published").maybeSingle().throwOnError();
  return data ? shape(data) : null;
});

/** The published collections a guide points to, in the guide's own order. */
export async function getPairs(slugs: string[]): Promise<Essential[]> {
  if (!slugs.length) return [];
  const all = await listEssentials();
  const bySlug = new Map(all.map((e) => [e.slug, e]));
  return slugs.map((s) => bySlug.get(s)).filter((e): e is Essential => Boolean(e));
}
