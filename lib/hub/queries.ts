import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";
import { getViewer, can } from "@/lib/auth";
import { famTripIsPast, hubToday, offerIsCurrent } from "@/lib/hub/today";

/* A read that fails throws, so the page offers "Try again". Null and an empty list only mean there is nothing. */

export type FamTrip = Tables<"hub_fam_trips">;
export type Offer = Tables<"hub_offers">;
export type Book = Tables<"hub_books">;
export type HubLink = Tables<"hub_links">;

/** The two date filters of an offer. PostgREST joins separate "or" filters with AND: started AND not ended. */
const started = (t: string) => `valid_from.is.null,valid_from.lte.${t}`;
const notEnded = (t: string) => `valid_until.is.null,valid_until.gte.${t}`;
/** A trip with no start date, or one that has not started yet (its start day included). */
const notPast = (t: string) => `starts_on.is.null,starts_on.gte.${t}`;

/* ---------- FAM trips ---------- */
/**
 * The trips advisors can still join: dated ones first, soonest first, then the
 * ones with no date yet in the order staff gave them. A trip leaves the list the
 * day after it starts (Costa Rica time). RLS applies the same rule to advisors.
 */
export const listFamTrips = cache(async (): Promise<FamTrip[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("hub_fam_trips")
    .select("*")
    .eq("status", "published")
    .or(notPast(hubToday()))
    .order("starts_on", { ascending: true, nullsFirst: false })
    .order("sort_order")
    .order("created_at")
    .throwOnError();
  return data;
});

export const getFamTrip = cache(async (slug: string): Promise<FamTrip | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_fam_trips").select("*").eq("slug", slug).eq("status", "published").or(notPast(hubToday())).maybeSingle().throwOnError();
  return data;
});

export type Preview<T> = { item: T; /** False when advisors cannot open this page: a draft, an archived item, or outside its dates. */ live: boolean };

/**
 * A trip page as staff preview it from Admin (?preview=1): any status, any date.
 * Only for accounts that may view FAM Trips in Admin; everyone else gets the
 * advisor rule, so a draft stays not-found for them.
 */
export async function getFamTripForPage(slug: string, preview: boolean): Promise<Preview<FamTrip> | null> {
  if (preview && can(await getViewer(), "fam_trips", "read")) {
    const supabase = await createClient();
    const { data } = await supabase.from("hub_fam_trips").select("*").eq("slug", slug).maybeSingle().throwOnError();
    return data ? { item: data, live: data.status === "published" && !famTripIsPast(data) } : null;
  }
  const item = await getFamTrip(slug);
  return item ? { item, live: true } : null;
}

export type FamTripAccess = { groupOnly: boolean; canApply: boolean; groupNames: string[] };

/** Whether the viewer may fill in the trip's interest form. Group trips are open to their groups' members only. */
export const getFamTripAccess = cache(async (tripId: string): Promise<FamTripAccess> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("fam_trip_access", { p_trip: tripId }).throwOnError();
  const row = data?.[0];
  if (!row) return { groupOnly: false, canApply: false, groupNames: [] };
  return { groupOnly: row.group_only, canApply: row.can_apply, groupNames: row.group_names ?? [] };
});

/* ---------- Current offers ---------- */
/** Published offers on show today in Costa Rica: started and not ended. RLS applies the same rule to advisors. */
export const listCurrentOffers = cache(async (): Promise<Offer[]> => {
  const supabase = await createClient();
  const t = hubToday();
  const { data } = await supabase
    .from("hub_offers")
    .select("*")
    .eq("status", "published")
    .or(started(t))
    .or(notEnded(t))
    .order("sort_order")
    .order("created_at")
    .throwOnError();
  return data;
});

export const getOffer = cache(async (slug: string): Promise<Offer | null> => {
  const supabase = await createClient();
  const t = hubToday();
  const { data } = await supabase.from("hub_offers").select("*").eq("slug", slug).eq("status", "published").or(started(t)).or(notEnded(t)).maybeSingle().throwOnError();
  return data;
});

/** An offer page as staff preview it from Admin (?preview=1). See getFamTripForPage. */
export async function getOfferForPage(slug: string, preview: boolean): Promise<Preview<Offer> | null> {
  if (preview && can(await getViewer(), "offers", "read")) {
    const supabase = await createClient();
    const { data } = await supabase.from("hub_offers").select("*").eq("slug", slug).maybeSingle().throwOnError();
    return data ? { item: data, live: data.status === "published" && offerIsCurrent(data) } : null;
  }
  const item = await getOffer(slug);
  return item ? { item, live: true } : null;
}

/* ---------- Books ---------- */
export const listBooks = cache(async (userId: string): Promise<(Book & { lastPage: number | null })[]> => {
  const supabase = await createClient();
  const [{ data: books }, { data: progress }] = await Promise.all([
    supabase.from("hub_books").select("*").eq("status", "published").order("sort_order").order("created_at").throwOnError(),
    supabase.from("hub_book_progress").select("book_id, page").eq("user_id", userId).throwOnError(),
  ]);
  const byBook = new Map((progress ?? []).map((p) => [p.book_id, p.page]));
  return (books ?? []).map((b) => ({ ...b, lastPage: byBook.get(b.id) ?? null }));
});

export const getBook = cache(async (slug: string): Promise<Book | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_books").select("*").eq("slug", slug).eq("status", "published").maybeSingle().throwOnError();
  return data;
});

export async function getBookProgress(userId: string, bookId: string): Promise<number | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_book_progress").select("page").eq("user_id", userId).eq("book_id", bookId).maybeSingle().throwOnError();
  return data?.page ?? null;
}

/* ---------- Links ---------- */
export const listLinks = cache(async (group: "marketing" | "home"): Promise<HubLink[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_links").select("*").eq("group_key", group).order("sort_order").order("created_at").throwOnError();
  return data;
});

/* ---------- Home tiles ---------- */
export async function countBooks(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase.from("hub_books").select("id", { count: "exact", head: true }).eq("status", "published").throwOnError();
  return count ?? 0;
}

/* ---------- After a masterclass ---------- */
/**
 * The offer the team linked to a course, if advisors can see it today: published
 * and inside its dates (the query and RLS both say so). The first by the team's order.
 */
export const getOfferForCourse = cache(async (courseId: string): Promise<Pick<Offer, "slug" | "title"> | null> => {
  try {
    const supabase = await createClient();
    const t = hubToday();
    const { data } = await supabase
      .from("hub_offers")
      .select("slug, title")
      .eq("course_id", courseId)
      .eq("status", "published")
      .or(started(t))
      .or(notEnded(t))
      .order("sort_order")
      .order("created_at")
      .limit(1);
    return data?.[0] ?? null;
  } catch {
    // The next step falls back to "Quote a trip like this"; the certificate is never held up.
    return null;
  }
});
