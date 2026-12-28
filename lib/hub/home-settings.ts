import "server-only";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { clickKey, defaultHomeSettings, normalizeHomeSettings, type BannerSlot, type HomeSettings } from "@/lib/hub/home";

/**
 * How Home is arranged right now. No row, a failed read or an odd stored value
 * all give the standard Home: this never throws, because Home must always open.
 */
export async function getHomeSettings(): Promise<HomeSettings> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("hub_home_settings").select("layout, top_banner, right_banner, updated_at, updated_by").maybeSingle();
    if (error || !data) return defaultHomeSettings();
    return normalizeHomeSettings(data);
  } catch {
    return defaultHomeSettings();
  }
}

/** The name of whoever last changed Home, for the line on the Admin screen. Only call after the permission check. */
export async function homeEditorName(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await createServiceClient().from("profiles").select("full_name, email").eq("id", userId).maybeSingle();
    return data?.full_name || data?.email || null;
  } catch {
    return null;
  }
}

/**
 * How many times advisors clicked each banner picture, all time, keyed by clickKey().
 * The database only answers a role that can open Admin > Home; anyone else, or a
 * failed read, gets no counts.
 */
export async function getBannerClicks(): Promise<Record<string, number>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hub_home_banner_click_counts");
    if (error || !data) return {};
    const counts: Record<string, number> = {};
    for (const row of data) counts[clickKey(row.slot as BannerSlot, row.image_key)] = Number(row.clicks);
    return counts;
  } catch {
    return {};
  }
}
