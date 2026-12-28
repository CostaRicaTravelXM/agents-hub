/**
 * Phase B, the selling pieces: what an offer and a FAM trip may carry, and how
 * an offer fills in a quote request. Pure, so the Admin actions, the pages and
 * the tests share the rules.
 */
import { z } from "zod";
import { hubToday } from "@/lib/hub/today";

/* ---------------------------------------------------------------- lists typed by staff */
/** "Arenal, Manuel Antonio" or one item per line, as a clean list: trimmed, no blanks, no repeats. */
export function parseList(text: string | null | undefined, separator: "comma" | "line" = "line"): string[] {
  const parts = (text ?? "").split(separator === "comma" ? /[,\n]/ : /\r?\n/);
  const out: string[] = [];
  for (const raw of parts) {
    const item = raw.replace(/^\s*[-*•]\s+/, "").trim();
    if (item && !out.some((o) => o.toLowerCase() === item.toLowerCase())) out.push(item);
  }
  return out;
}

const blank = (v: unknown) => v === "" || v === undefined || v === null;
const optionalLine = (max: number, message: string) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().max(max, message).nullable().optional()).transform((v) => v || null);
const shortList = (what: string, max = 12, itemMax = 120) =>
  z
    .array(z.string().trim().min(1).max(itemMax, `Keep each line of “${what}” under ${itemMax} characters`))
    .max(max, `“${what}” takes up to ${max} lines`)
    .default([]);

/* ---------------------------------------------------------------- offers */
/** The optional facts of an offer. Spread into the offer schema of app/actions/hub-admin.ts. */
export const offerPitchFields = {
  nights: z.preprocess((v) => (blank(v) ? null : v), z.coerce.number({ message: "Enter the number of nights, from 1 to 60" }).int("Enter a whole number of nights").min(1, "Enter the number of nights, from 1 to 60").max(60, "Enter the number of nights, from 1 to 60").nullable()),
  places: z.array(z.string().trim().min(1).max(60, "Keep each place under 60 characters")).max(12, "“Places” takes up to 12 names").default([]),
  ideal_client: optionalLine(400, "Keep “Who it suits” under 400 characters"),
  included: shortList("What is included"),
  not_included: shortList("What is not included"),
  course_id: z.preprocess((v) => (blank(v) ? null : v), z.string().uuid("Choose a masterclass from the list").nullable()),
};
export const offerPitchSchema = z.object(offerPitchFields);

export type OfferPitch = { nights: number | null; places: string[]; ideal_client: string | null; included: string[]; not_included: string[] };

/** True when the offer has at least one of the facts, so its page shows the block. */
export function offerHasPitch(o: OfferPitch): boolean {
  return Boolean(o.nights || o.places.length || o.ideal_client || o.included.length || o.not_included.length);
}

export type QuotePrefill = { nights: number | null; interests: string | null };

/** What "Request a quote for this" fills in from the offer. The advisor can change both. */
export function offerPrefill(o: { nights: number | null; places: string[] } | null | undefined): QuotePrefill | null {
  if (!o) return null;
  const nights = o.nights && o.nights >= 1 && o.nights <= 365 ? o.nights : null;
  const interests = o.places.length ? `Places in the offer: ${o.places.join(", ")}` : null;
  return nights || interests ? { nights, interests } : null;
}

/* ---------------------------------------------------------------- FAM trips */
const isoDate = z.preprocess((v) => (blank(v) ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((v) => !Number.isNaN(Date.parse(v)), "Choose a date").nullable());

/** The optional facts of a FAM trip. Spread into the trip schema of app/actions/hub-admin.ts. */
export const famApplyFields = {
  advisor_cost: optionalLine(160, "Keep the cost under 160 characters"),
  apply_note: optionalLine(300, "Keep “Who can apply” under 300 characters"),
  apply_deadline: isoDate,
  spots: z.preprocess((v) => (blank(v) ? null : v), z.coerce.number({ message: "Enter the number of spots, from 1 to 500" }).int("Enter a whole number of spots").min(1, "Enter the number of spots, from 1 to 500").max(500, "Enter the number of spots, from 1 to 500").nullable()),
  spots_left_note: optionalLine(80, "Keep “Spots left” under 80 characters"),
};
export const famApplySchema = z.object(famApplyFields);

/** Applications are open through the deadline day in Costa Rica. No deadline: open. */
export function famApplicationsOpen(trip: { apply_deadline: string | null }, today: string = hubToday()): boolean {
  return !trip.apply_deadline || trip.apply_deadline >= today;
}

export type FamApply = { advisor_cost: string | null; apply_note: string | null; apply_deadline: string | null; spots: number | null; spots_left_note: string | null };

/** "12 spots", "12 spots · 3 left", or just what staff typed. Null when nothing was filled in. */
export function famSpotsLabel(trip: Pick<FamApply, "spots" | "spots_left_note">): string | null {
  const total = trip.spots ? `${trip.spots} ${trip.spots === 1 ? "spot" : "spots"}` : null;
  const left = trip.spots_left_note?.trim() || null;
  return total && left ? `${total} · ${left}` : (total ?? left);
}

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The facts of a trip as label and value pairs, leaving out what staff did not fill in. */
export function famApplyFacts(trip: FamApply, today: string = hubToday()): [string, string][] {
  const open = famApplicationsOpen(trip, today);
  const rows: [string, string | null][] = [
    ["Cost to you", trip.advisor_cost],
    ["Who can apply", trip.apply_note],
    ["Apply by", trip.apply_deadline ? (open ? longDate(trip.apply_deadline) : `Applications closed on ${longDate(trip.apply_deadline)}`) : null],
    ["Spots", famSpotsLabel(trip)],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}
