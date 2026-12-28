import "server-only";
import { cache } from "react";
import type { Viewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TourRow } from "@/lib/hub/tours";

/** What this person has seen of the tours, read once per page. `null` when it cannot be read: then nothing is shown to anyone. */
export const readTours = cache(async (userId: string): Promise<TourRow[] | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("hub_tours").select("tour, status, version, last_step").eq("user_id", userId);
  if (error) console.error("tours:", error.message);
  return data;
});

export const HOME_CARD = "card.getting-started";
export type FirstSteps = { profile: boolean; masterclass: boolean; quote: boolean };

/**
 * The three ticks of the "Getting started" card, from what the advisor has
 * really done. `null`: no card (the team, all three done, or the card hidden).
 * admin_tour_results() counts the same three for Admin.
 */
export async function getFirstSteps(viewer: Viewer): Promise<FirstSteps | null> {
  if (viewer.profile.role !== "agent") return null;
  const supabase = await createClient();
  const [seen, courses, quotes] = await Promise.all([
    readTours(viewer.id),
    supabase.from("enrollments").select("id", { count: "exact", head: true }).eq("user_id", viewer.id),
    supabase.from("hub_quote_requests").select("id", { count: "exact", head: true }).eq("agent_id", viewer.id),
  ]);
  if (!seen || courses.error || quotes.error || seen.some((r) => r.tour === HOME_CARD)) return null;
  const steps = { profile: viewer.profileCompleted && !viewer.profileDetailsOwed, masterclass: Boolean(courses.count), quote: Boolean(quotes.count) };
  return steps.profile && steps.masterclass && steps.quote ? null : steps;
}
