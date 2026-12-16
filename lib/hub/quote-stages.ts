/**
 * The stages of a quote request, and how each one is called in Zoho CRM's
 * Bookings (Deals) module. Pure: the pages, the Zoho sync and the tests read
 * the same table. The database holds the same labels in hub_quote_label().
 */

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

/** What the advisor's buttons may do in each stage. The database enforces the same rules. */
export function advisorActions(status: QuoteStatus): { accept: boolean; requestChanges: boolean; cancel: boolean } {
  return {
    accept: status === "quoted",
    requestChanges: status === "quoted",
    cancel: status === "request" || status === "quoted" || status === "renegotiating",
  };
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
