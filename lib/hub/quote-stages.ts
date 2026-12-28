/**
 * The stages of a quote request, and how each one is called in Zoho CRM's
 * Bookings (Deals) module. Pure: the pages, the Zoho sync and the tests read
 * the same table. The database holds the same labels in hub_quote_label().
 */

import { usd } from "@/lib/hub/quote-after";
import { extraDetailValues, type ExtraDetails } from "@/lib/hub/quote-details";

export const QUOTE_STATUSES = ["request", "quoted", "renegotiating", "accepted", "deposit_paid", "booked", "completed", "lost", "cancelled"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

type StageDef = {
  /** What the advisor and the team read. */
  label: string;
  /** The Stage value written to Zoho. */
  zoho: string;
  /** One line for the advisor about what happens next. */
  next: string;
  tone: "neutral" | "info" | "warning" | "success" | "highlight" | "danger";
};

export const QUOTE_STAGES: Record<QuoteStatus, StageDef> = {
  request: { label: "Request received", zoho: "Request", next: "Our team is preparing your quote.", tone: "neutral" },
  quoted: { label: "Quote ready", zoho: "Quoted", next: "Review the quote, then accept it or ask for changes.", tone: "info" },
  renegotiating: { label: "Changes requested", zoho: "Renegotiating", next: "Our team is updating the quote.", tone: "warning" },
  accepted: { label: "Accepted", zoho: "Accepted", next: "We will send you the deposit details.", tone: "success" },
  deposit_paid: { label: "Deposit received", zoho: "Deposit Paid", next: "We are confirming every service.", tone: "success" },
  booked: { label: "Booked", zoho: "Booked", next: "The trip is confirmed.", tone: "success" },
  completed: { label: "Completed", zoho: "Completed", next: "The trip has taken place.", tone: "neutral" },
  lost: { label: "Closed", zoho: "Closed Lost", next: "This request was closed.", tone: "neutral" },
  cancelled: { label: "Cancelled", zoho: "Cancelled", next: "This request was cancelled.", tone: "neutral" },
};

/**
 * "Quoting", between Request and Quoted, is the team's own: the request stays
 * in "request" for the advisor and for Zoho (table hub_quote_working).
 */
export type TeamStage = QuoteStatus | "quoting";
export const TEAM_STAGES: Record<TeamStage, Pick<StageDef, "label" | "tone">> = { ...QUOTE_STAGES, quoting: { label: "Quoting", tone: "highlight" } };
export const isTeamStage = (v: unknown): v is TeamStage => v === "quoting" || isQuoteStatus(v);

/** Stage names that only exist in Zoho (older picklist values) and the Hub stage they mean. */
const ZOHO_ONLY: Record<string, QuoteStatus> = {
  "closed won": "booked",
  "booked.": "booked",
  "negotiation/review": "renegotiating",
  "closed-lost to competition": "lost",
};

const FROM_ZOHO = new Map<string, QuoteStatus>([
  ...QUOTE_STATUSES.map((s) => [QUOTE_STAGES[s].zoho.toLowerCase(), s] as const),
  ...Object.entries(ZOHO_ONLY),
]);

export function zohoStage(status: QuoteStatus): string {
  return QUOTE_STAGES[status].zoho;
}

/** The Hub stage for a Zoho Stage value, or null for one the Hub does not know (it is then left alone). */
export function statusFromZoho(stage: unknown): QuoteStatus | null {
  return typeof stage === "string" ? (FROM_ZOHO.get(stage.trim().toLowerCase()) ?? null) : null;
}

export function isQuoteStatus(v: unknown): v is QuoteStatus {
  return typeof v === "string" && (QUOTE_STATUSES as readonly string[]).includes(v);
}

/** Nothing more happens to these in the Hub, and Zoho is no longer asked about them. */
export const CLOSED_STATUSES: readonly QuoteStatus[] = ["completed", "lost", "cancelled"];
export const isOpen = (status: QuoteStatus) => !CLOSED_STATUSES.includes(status);

/**
 * What the advisor's buttons may do. The database enforces the same rules
 * (hub_quote_advisor_action). Accepting needs a quote that was really sent and
 * has not expired; asking for changes needs a quote; cancelling needs neither.
 * Without `quote` the answer is by stage alone.
 */
export function advisorActions(status: QuoteStatus, quote: { hasProposal: boolean; expired: boolean } = { hasProposal: true, expired: false }): { accept: boolean; requestChanges: boolean; cancel: boolean } {
  const answerable = status === "quoted" && quote.hasProposal;
  return {
    accept: answerable && !quote.expired,
    requestChanges: answerable,
    cancel: status === "request" || status === "quoted" || status === "renegotiating",
  };
}

/**
 * The stage as the advisor is shown it. Zoho can say "Quoted" before any quote
 * was sent from the Hub: the advisor then still sees the request as received,
 * with the quote being prepared, never a "Quote ready" with nothing to open.
 */
export function advisorStage(status: QuoteStatus, hasProposal: boolean): QuoteStatus {
  return status === "quoted" && !hasProposal ? "request" : status;
}

/** The trip purposes of the Bookings module's "Purpose" picklist. */
export const TRIP_PURPOSES = [
  "Destination Wedding", "Bucket-list Trip", "Honeymoon", "Vow Renewal", "Anniversary", "Wellness Retreat", "Birthday Celebration",
  "Bachelor Party", "Bachelorette Party", "Girls' Getaway", "Guys' Trip", "Graduation Trip", "Sorority Trip", "Fraternity Trip", "Other",
] as const;

/** "12–19 Mar 2027", "from 12 Mar 2027", or "dates open". */
export function tripDates(start: string | null, end: string | null, flexible = false): string {
  const fmt = (iso: string, withYear: boolean) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
  };
  let out: string;
  if (start && end) {
    const sameMonth = start.slice(0, 7) === end.slice(0, 7);
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    out = sameMonth ? `${Number(start.slice(8, 10))}–${fmt(end, true)}` : `${fmt(start, !sameYear)} – ${fmt(end, true)}`;
  } else if (start) out = `from ${fmt(start, true)}`;
  else return "dates open";
  return flexible ? `${out} (flexible)` : out;
}

export function travelersLabel(adults: number, children: number): string {
  const a = `${adults} adult${adults === 1 ? "" : "s"}`;
  return children > 0 ? `${a}, ${children} under 14` : a;
}

/** A name for a request the advisor did not name: "Costa Rica, 12–19 Mar 2027, 4 travelers". */
export function defaultQuoteTitle(q: { destination: string; start_date: string | null; end_date: string | null; adults: number; children: number }): string {
  const people = q.adults + q.children;
  return [q.destination, q.start_date ? tripDates(q.start_date, q.end_date) : null, `${people} traveler${people === 1 ? "" : "s"}`].filter(Boolean).join(", ").slice(0, 120);
}

type RequestDetails = ExtraDetails & {
  destination: string;
  start_date: string | null;
  end_date: string | null;
  flexible_dates: boolean;
  adults: number;
  children: number;
  rooms: number | null;
  budget_per_person: number | null;
  departure_city: string | null;
  purpose: string | null;
  interests: string | null;
  notes: string | null;
  source_kind?: string | null;
  source_title: string | null;
};

/**
 * The trip as label and value pairs, leaving out what the advisor did not answer.
 * The one list behind the request pages, the link page and the email to the team.
 */
export function quoteRequestDetails(q: RequestDetails): [string, string][] {
  const fromCourse = q.source_kind === "course" ? q.source_title : null;
  const from = q.source_title && !fromCourse ? `${q.source_kind === "fam_trip" ? "FAM trip" : q.source_kind === "offer" ? "Offer" : "Page"}: ${q.source_title}` : null;
  const x = extraDetailValues(q);
  const rows: [string, string | null][] = [
    ["Destination", q.destination],
    ["Kind of trip", x.kind],
    ["Dates", q.start_date ? tripDates(q.start_date, q.end_date, q.flexible_dates) : "Flexible: no dates chosen yet"],
    ["Nights", x.nights],
    ["Travelers", travelersLabel(q.adults, q.children)],
    ["Children's ages", x.ages],
    ["Rooms", q.rooms ? String(q.rooms) : null],
    ["Rooming", x.rooming],
    ["Budget per person", q.budget_per_person !== null ? usd(q.budget_per_person) : null],
    ["Flights", x.flights],
    ["Leaving from", q.departure_city],
    ["Arrival airport", x.airport],
    ["Activity level", x.activity],
    ["Occasion", q.purpose],
    ["Interests", q.interests],
    ["Notes", q.notes],
    ["Requested from", from],
    ["Started from the masterclass", fromCourse],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}
