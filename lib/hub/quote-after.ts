/**
 * "After you accept": the deposit, the balance and the booking number the team
 * records on an accepted request, and the short list of steps the advisor
 * reads. Pure. Nothing is paid in the Hub and no percentage is assumed: the
 * team types every amount. The database keeps them in hub_quote_after
 * (hub_quote_set_after()).
 */
import { z } from "zod";
import { formatDay } from "@/lib/hub/quote-dates";
import { ISO_DATE } from "@/lib/hub/quote-request";
import type { QuoteStatus } from "@/lib/hub/quote-stages";

export type QuoteAfter = {
  deposit_amount: number | null;
  deposit_due: string | null;
  deposit_received_on: string | null;
  balance_amount: number | null;
  balance_due: string | null;
  balance_received_on: string | null;
  booking_number: string | null;
  note: string | null;
};

const amount = z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number({ message: "Enter the amount in US dollars, digits only" }).min(0, "Enter the amount in US dollars, digits only").max(100_000_000, "That amount is too large").nullable());
const day = z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))), "Choose a date");

/** Every field may be left empty: the team fills them in as they become known. `today` is Costa Rica's day. */
export const afterSchema = (today: string) =>
  z
    .object({
      deposit_amount: amount,
      deposit_due: day,
      deposit_received_on: day,
      balance_amount: amount,
      balance_due: day,
      balance_received_on: day,
      booking_number: z.string().trim().max(60, "Keep the booking number under 60 characters").optional().transform((v) => v || null),
      note: z.string().trim().max(500, "Keep the note under 500 characters").optional().transform((v) => v || null),
    })
    .superRefine((v, ctx) => {
      // One day of slack: it can already be tomorrow where the payment was made.
      const latest = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      for (const key of ["deposit_received_on", "balance_received_on"] as const) {
        if (v[key] && v[key]! > latest) ctx.addIssue({ code: "custom", path: [key], message: "A payment cannot be received on a date still to come" });
      }
    });
export type AfterInput = Partial<Record<keyof QuoteAfter, string>>;

/** The stages in which the block exists: from acceptance on. */
export const AFTER_STAGES: readonly QuoteStatus[] = ["accepted", "deposit_paid", "booked", "completed"];
export const hasAfterStage = (status: QuoteStatus) => AFTER_STAGES.includes(status);

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const usd = (n: number) => money.format(n).replace(/\.00$/, "");

export type AfterStep = { key: "deposit" | "balance" | "booking" | "note"; text: string; detail: string | null; state: "done" | "due" | "overdue" | "info" };

function payment(label: "Deposit" | "Balance", amountValue: number | null, due: string | null, received: string | null, today: string): AfterStep | null {
  if (amountValue === null && !due && !received) return null;
  const key = label === "Deposit" ? "deposit" : "balance";
  const what = amountValue !== null ? `${label} of ${usd(amountValue)}` : label;
  if (received) return { key, text: `${what} received on ${formatDay(received)}`, detail: null, state: "done" };
  if (!due) return { key, text: what, detail: "We will tell you the date it is due.", state: "due" };
  const late = due < today;
  return { key, text: `${what} due by ${formatDay(due)}`, detail: late ? "This date has passed. If it is already paid, there is nothing to do: we mark it here when it arrives." : null, state: late ? "overdue" : "due" };
}

/**
 * The steps as the advisor reads them, in order, leaving out what is not known
 * yet. `today` is Costa Rica's day (hubToday()).
 */
export function afterSteps(a: QuoteAfter | null, today: string): AfterStep[] {
  if (!a) return [];
  const steps: (AfterStep | null)[] = [
    payment("Deposit", a.deposit_amount, a.deposit_due, a.deposit_received_on, today),
    payment("Balance", a.balance_amount, a.balance_due, a.balance_received_on, today),
    a.booking_number ? { key: "booking", text: `Booking number ${a.booking_number}`, detail: null, state: "info" } : null,
    a.note ? { key: "note", text: a.note, detail: null, state: "info" } : null,
  ];
  return steps.filter((s): s is AfterStep => s !== null);
}

/** There is no payment text in the Hub, so the page says only this. */
export const HOW_TO_PAY = "Nothing is paid in the Hub. Our team will email you the payment details.";
