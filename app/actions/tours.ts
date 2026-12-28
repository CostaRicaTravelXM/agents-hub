"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, isStaff } from "@/lib/auth";
import { HOME_CARD, readTours } from "@/lib/hub/tour-state";
import { TOURS, tourDue, tourSide, type Tour, type TourName, type TourSide } from "@/lib/hub/tours";
import { createClient } from "@/lib/supabase/server";

/** The short tours: what each person has seen is kept on their account. The database lets them touch only their own rows. */

async function me() {
  const viewer = await getViewer();
  if (!viewer) throw new Error("Not signed in");
  const side: TourSide = isStaff(viewer.profile) ? "admin" : "hub";
  return { userId: viewer.id, side, supabase: await createClient() };
}

/** One of this person's own tours, and only a step it really has. */
async function mine(name: string, at?: string) {
  const who = await me();
  const tour: Tour | undefined = Object.hasOwn(TOURS, name) ? TOURS[name as TourName] : undefined;
  if (!tour || tourSide(name) !== who.side || (at && !tour.steps.some((s) => s.at === at))) throw new Error("No such tour");
  return { ...who, tour, name: name as TourName };
}

/**
 * Asked as a tour is about to appear. False when it was already finished or
 * skipped, maybe on another device while this page was open.
 */
export async function startTour(name: string, at: string): Promise<boolean> {
  const { supabase, userId, name: tour, tour: { version } } = await mine(name);
  const seen = await readTours(userId);
  const due = seen && tourDue(tour, seen);
  if (due !== "tour") return due === "news";
  await mine(name, at);
  const { error } = await supabase.from("hub_tours").upsert({ user_id: userId, tour, version, last_step: at });
  return !error;
}

/** The step now on screen. */
export async function reachTourStep(name: string, at: string) {
  const { supabase, userId } = await mine(name, at);
  await supabase.from("hub_tours").update({ last_step: at }).eq("user_id", userId).eq("tour", name).eq("status", "started");
}

/** "read" is for the note about something new: how the tour itself ended stays as it was. */
export async function endTour(name: string, how: "finished" | "skipped" | "skipped-all" | "read"): Promise<boolean> {
  const { supabase, userId, side, tour: { version } } = await mine(name);
  const ended = z.enum(["finished", "skipped", "skipped-all", "read"]).parse(how);
  const { error } = await supabase
    .from("hub_tours")
    .update(ended === "read" ? { version } : { version, status: ended === "finished" ? "finished" : "skipped" })
    .eq("user_id", userId)
    .eq("tour", name);
  if (error || ended !== "skipped-all") return !error;
  const all = await supabase.from("hub_tours").upsert({ user_id: userId, tour: `${side}.all`, status: "skipped" });
  return !all.error;
}

/** "Show me around again": this person's own tours start over. The card on Home stays as they left it. */
export async function resetTours(): Promise<boolean> {
  const { supabase, userId, side } = await me();
  const { error } = await supabase.from("hub_tours").delete().eq("user_id", userId).like("tour", `${side}.%`);
  return !error;
}

/** "Hide" on the "Getting started" card. */
export async function hideGettingStarted() {
  const { supabase, userId } = await me();
  await supabase.from("hub_tours").upsert({ user_id: userId, tour: HOME_CARD, status: "skipped" });
  revalidatePath("/dashboard");
}
