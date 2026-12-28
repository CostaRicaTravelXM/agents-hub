/**
 * Closing and reopening a request. Pure: the pages, the actions and the tests
 * read the same rules; the database enforces them in hub_quote_staff_close(),
 * hub_quote_advisor_close() and hub_quote_reopen().
 *
 * No stage was added for this. Every way of closing uses a stage the Booking
 * in Zoho already has: "Closed" (Zoho: Closed Lost) or "Cancelled" (Zoho:
 * Cancelled). How and why it was closed is kept next to the stage as fixed
 * keys, so it can be counted later.
 */
import { z } from "zod";
import { formatDay } from "@/lib/hub/quote-dates";
import { ISO_DATE } from "@/lib/hub/quote-request";
import type { QuoteStatus } from "@/lib/hub/quote-stages";

export const CLOSE_KINDS = ["not_now", "lost", "booking_cancelled", "advisor"] as const;
export type CloseKind = (typeof CLOSE_KINDS)[number];
/** The kinds the team chooses from. "advisor" is what the advisor's own button records. */
export type StaffCloseKind = Exclude<CloseKind, "advisor">;

export const CLOSE_REASONS = ["price", "chose_other", "client_cancelled", "dates_unavailable", "no_answer", "other"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export const CLOSE_REASON_LABELS: Record<CloseReason, string> = {
  price: "Price",
  chose_other: "Chose another company",
  client_cancelled: "The client cancelled the trip",
  dates_unavailable: "Dates not available",
  no_answer: "No answer",
  other: "Other",
};

export const CLOSE_KIND_LABELS: Record<CloseKind, string> = {
  not_now: "Not now",
  lost: "Lost",
  booking_cancelled: "The booking was cancelled",
  advisor: "Closed by the advisor",
};

/** What the advisor chooses from, in their own words, and the reason each one is kept as. */
export const ADVISOR_CLOSE_REASONS: { key: CloseReason; label: string }[] = [
  { key: "client_cancelled", label: "My client is not travelling" },
  { key: "chose_other", label: "We booked elsewhere" },
  { key: "other", label: "Other" },
];

const ACCEPTED: readonly QuoteStatus[] = ["accepted", "deposit_paid", "booked"];

export type CloseVerdict = { ok: true; status: "lost" | "cancelled" } | { ok: false; error: string };

/** May the team close a request in this stage in this way, and which stage does it get? */
export function staffCloseTransition(status: QuoteStatus, kind: StaffCloseKind): CloseVerdict {
  if (kind === "booking_cancelled") {
    return ACCEPTED.includes(status) ? { ok: true, status: "cancelled" } : { ok: false, error: "Only an accepted request has a booking to cancel. Close this one as Not now or Lost." };
  }
  if (ACCEPTED.includes(status)) return { ok: false, error: 'This request was accepted. To close it, choose "The booking was cancelled".' };
  if (status === "completed") return { ok: false, error: "This trip is completed and cannot be closed." };
  if (status === "cancelled") return { ok: false, error: "This request is already cancelled. Reopen it first." };
  // Open before acceptance, or already closed as Not now / Lost (the follow-up call ended in a no).
  return { ok: true, status: "lost" };
}

/** Which ways of closing the team is offered in this stage. */
export function staffCloseKinds(status: QuoteStatus): StaffCloseKind[] {
  return (["not_now", "lost", "booking_cancelled"] as const).filter((k) => staffCloseTransition(status, k).ok);
}

export const canReopen = (status: QuoteStatus) => status === "lost" || status === "cancelled";

const reason = z.enum(CLOSE_REASONS);
const note = z.string().trim().max(500, "Keep the note under 500 characters").optional().transform((v) => v || null);

/** What the team's "Close this request" form may send. */
export const staffCloseSchema = z
  .object({
    kind: z.enum(["not_now", "lost", "booking_cancelled"], { message: "Choose how to close this request" }),
    reason: z.preprocess((v) => (v === "" || v === undefined ? null : v), reason.nullable()),
    note,
    follow_up: z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))), "Choose a date"),
    tell: z.boolean().optional().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "not_now" && !v.follow_up) ctx.addIssue({ code: "custom", path: ["follow_up"], message: "Choose the date to follow up" });
    if (v.kind === "lost" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Choose a reason from the list" });
    if (v.kind === "lost" && v.reason === "other" && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "Say in a few words why it was lost" });
  });
export type StaffCloseInput = { kind: string; reason?: string; note?: string; follow_up?: string; tell?: boolean };

export const advisorCloseSchema = z
  .object({ reason: z.enum(["client_cancelled", "chose_other", "other"], { message: "Choose a reason from the list" }), note })
  .superRefine((v, ctx) => {
    if (v.reason === "other" && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "Tell us in a few words why" });
  });

/** "Tell the advisor" starts ticked for Lost and a cancelled booking, and unticked for Not now, which is the team's own note. */
export const tellAdvisorByDefault = (kind: StaffCloseKind) => kind !== "not_now";

type Closed = { status: string; close_kind: string | null; close_reason: string | null; close_note: string | null; follow_up_on: string | null };

/** For the team: "Not now · follow up on March 3, 2027", "Lost · Price", or null for an open request. */
export function closeSummary(q: Closed): string | null {
  if (q.status !== "lost" && q.status !== "cancelled") return null;
  const kind = (CLOSE_KINDS as readonly string[]).includes(q.close_kind ?? "") ? CLOSE_KIND_LABELS[q.close_kind as CloseKind] : null;
  const why = (CLOSE_REASONS as readonly string[]).includes(q.close_reason ?? "") ? CLOSE_REASON_LABELS[q.close_reason as CloseReason] : null;
  const parts = [kind, why, q.close_kind === "not_now" && q.follow_up_on ? `follow up on ${formatDay(q.follow_up_on)}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** A "Not now" request whose follow-up date has come (Costa Rica's day). */
export function followUpDue(q: Pick<Closed, "status" | "close_kind" | "follow_up_on">, today: string): boolean {
  return q.status === "lost" && q.close_kind === "not_now" && Boolean(q.follow_up_on) && q.follow_up_on! <= today;
}

/** What the advisor reads on a closed request, above the button to ask again. */
export function advisorClosedLine(q: Pick<Closed, "status" | "close_kind">): string {
  if (q.close_kind === "advisor") return "You closed this request.";
  if (q.close_kind === "booking_cancelled") return "This booking was cancelled.";
  if (q.status === "cancelled") return "This request was cancelled.";
  return "This request is closed for now.";
}
