import { isDeepStrictEqual } from "node:util";
import type { Result } from "@/lib/actions";
import type { createClient } from "@/lib/supabase/server";

/**
 * An edit form sends the updated_at it was opened with. When the record has another one by now,
 * someone else (or another tab) saved it meanwhile: nothing is saved and `stale` says why, and
 * the Editor shows it in a pop-up. `updatedAt`: what the form sends the next time.
 */
export type Saved<T = undefined> = Result<T> & { updatedAt?: string; stale?: "changed" | "gone" };

type Table = "courses" | "lessons" | "hub_fam_trips" | "hub_offers" | "hub_books" | "hub_essentials" | "hub_faqs" | "hub_roles";

export const staleSave = (stale: "changed" | "gone") => ({
  ok: false as const,
  stale,
  error: stale === "changed" ? "Someone else changed this. Copy what you need, then reload the page." : "This was deleted. Copy what you need before you leave.",
});

/**
 * Updates one record, only if it is still as the form opened it. A record that already holds
 * exactly this counts as saved: the first try arrived and only its answer was lost on the way.
 * `whole`: all that this form saves, when `row` is a part of it; null when part of it lives in
 * other tables, which cannot be compared here.
 */
export async function updateOpened(supabase: Awaited<ReturnType<typeof createClient>>, table: Table, id: string, openedAt: string | null, row: object, whole: object | null = row) {
  if (openedAt) {
    const { data, error } = await supabase.from(table).update(row as never).eq("id", id).eq("updated_at", openedAt).select("updated_at").maybeSingle();
    if (error) throw error;
    if (data) return { ok: true as const, updatedAt: data.updated_at };
  }
  const { data: now, error } = await supabase.from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!now) return staleSave("gone");
  const same = whole && Object.entries(whole).every(([key, value]) => value === undefined || isDeepStrictEqual((now as Record<string, unknown>)[key], value));
  return same ? { ok: true as const, updatedAt: now.updated_at } : staleSave("changed");
}
