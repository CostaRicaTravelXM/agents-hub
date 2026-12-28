/**
 * The optional questions of a quote request that speed up the quote: what the
 * team used to ask by email afterwards. Pure: the form, the checks, the pages,
 * the emails and the Zoho text all read the choices and their words from here.
 */

export const TRIP_KINDS = {
  package: { label: "Full package", hint: "Hotels, transfers and tours" },
  tours_transfers: { label: "Tours and transfers only", hint: "The hotel is already booked" },
  villa: { label: "A house or villa", hint: "With or without tours" },
  group: { label: "A group", hint: "Several families or a team, traveling together" },
  unsure: { label: "Not sure yet", hint: "We will help you decide" },
} as const;

export const ARRIVAL_AIRPORTS = {
  SJO: "San José (SJO)",
  LIR: "Liberia (LIR)",
  not_booked: "Flights not booked yet",
  other: "Another airport",
} as const;

export const ACTIVITY_LEVELS = {
  easy: { label: "Easy", hint: "Short walks, scenic drives, time to rest" },
  moderate: { label: "Moderate", hint: "A few hours on their feet most days" },
  active: { label: "Active", hint: "Hikes, rafting, early starts" },
} as const;

export const BUDGET_FLIGHTS = { yes: "Yes", no: "No", unsure: "Not sure" } as const;

/** The most age boxes the form shows. A bigger party writes the ages under rooming or notes. */
export const MAX_CHILD_AGES = 20;
/** The form counts travelers under this age as children: the Booking in Zoho has "Number of travelers under 14". */
export const CHILD_UNDER = 14;

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
export const TRIP_KIND_KEYS = keys(TRIP_KINDS);
export const ARRIVAL_AIRPORT_KEYS = keys(ARRIVAL_AIRPORTS);
export const ACTIVITY_LEVEL_KEYS = keys(ACTIVITY_LEVELS);
export const BUDGET_FLIGHTS_KEYS = keys(BUDGET_FLIGHTS);

/** Nights between two dates (YYYY-MM-DD), or null when one is missing or they are the wrong way round. */
export function nightsBetween(start: string | null | undefined, end: string | null | undefined): number | null {
  if (!start || !end) return null;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.round((b - a) / 86_400_000);
}

/**
 * What the form says under "Nights". Never an error: the advisor may mean
 * "7 nights somewhere in those two weeks".
 */
export function nightsNote(nights: number | null, start: string | null | undefined, end: string | null | undefined, filledIn = false): string | null {
  const fromDates = nightsBetween(start, end);
  if (fromDates === null || fromDates < 1) return null;
  const n = `${fromDates} night${fromDates === 1 ? "" : "s"}`;
  if (nights === null) return null;
  if (nights === fromDates) return filledIn ? `Filled in from your dates: ${n}. Change it if the trip is shorter.` : null;
  return `Your dates make ${n}. That is fine if the dates are a window: we will plan ${nights} night${nights === 1 ? "" : "s"} inside it.`;
}

/** "5, 9, 12" typed or sent by the form, as numbers. Empty boxes are left out. Something that is not a number stays NaN, so the check can say so. */
export function parseAges(v: unknown): number[] {
  const parts = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return parts.map((p) => (typeof p === "number" ? String(p) : typeof p === "string" ? p.trim() : "x")).filter((p) => p !== "").map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
}

export function agesLabel(ages: readonly number[]): string {
  return ages.map((a) => (a === 0 ? "under 1" : String(a))).join(", ");
}

export type ExtraDetails = {
  start_date?: string | null;
  end_date?: string | null;
  trip_kind?: string | null;
  nights?: number | null;
  arrival_airport?: string | null;
  arrival_airport_other?: string | null;
  children_ages?: number[] | null;
  rooming?: string | null;
  activity_level?: string | null;
  budget_includes_flights?: string | null;
};

const pick = <T extends Record<string, unknown>>(o: T, k: string | null | undefined): T[keyof T] | null => (k && Object.prototype.hasOwnProperty.call(o, k) ? o[k as keyof T] : null);

/** Each new answer as the words shown for it, or null when it was left open. One place for every screen, email and the Zoho text. */
export function extraDetailValues(q: ExtraDetails) {
  const kind = pick(TRIP_KINDS, q.trip_kind);
  const level = pick(ACTIVITY_LEVELS, q.activity_level);
  const fromDates = nightsBetween(q.start_date, q.end_date);
  const airport = q.arrival_airport === "other" ? q.arrival_airport_other?.trim() || "Another airport" : pick(ARRIVAL_AIRPORTS, q.arrival_airport);
  const flights = q.budget_includes_flights === "yes" ? "Included in the budget" : q.budget_includes_flights === "no" ? "Not included in the budget" : q.budget_includes_flights === "unsure" ? "Not sure if the budget includes them" : null;
  return {
    kind: kind ? kind.label : null,
    nights: q.nights ? (fromDates && fromDates !== q.nights ? `${q.nights} (the dates make ${fromDates})` : String(q.nights)) : null,
    ages: q.children_ages?.length ? agesLabel(q.children_ages) : null,
    rooming: q.rooming?.trim() || null,
    flights,
    airport: airport || null,
    activity: level ? `${level.label}: ${level.hint.charAt(0).toLowerCase()}${level.hint.slice(1)}` : null,
  };
}

/** Only the new answers, as label and value pairs: for the Booking's description and note in Zoho. */
export function quoteExtraDetails(q: ExtraDetails): [string, string][] {
  const v = extraDetailValues(q);
  const rows: [string, string | null][] = [
    ["Kind of trip", v.kind],
    ["Nights", v.nights],
    ["Children's ages", v.ages],
    ["Rooming", v.rooming],
    ["Flights", v.flights],
    ["Arrival airport", v.airport],
    ["Activity level", v.activity],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}
