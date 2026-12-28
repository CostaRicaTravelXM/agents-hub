/**
 * What the team did and the advisor has not been told yet, in words: the bar
 * with the countdown, "send later", and what is shown on top of the real
 * request until it leaves. Pure; the server side is lib/hub/quote-hold.ts.
 */
import type { Tables } from "@/lib/database.types";
import { formatDay } from "@/lib/hub/quote-dates";
import type { QuoteAfter } from "@/lib/hub/quote-after";
import { CLOSE_KIND_LABELS, type StaffCloseKind } from "@/lib/hub/quote-closing";
import { QUOTE_STAGES, type QuoteStatus } from "@/lib/hub/quote-stages";
import { hubToday } from "@/lib/hub/today";

export type Held = Tables<"hub_quote_held">;
type HeldDoc = { url?: string | null; file_path?: string | null; file_name?: string | null; file_size?: number | null };
/** The content of a held action, by kind (the arguments of the database function). */
export type HeldArgs = HeldDoc & {
  body?: string;
  total_price?: number | null;
  valid_until?: string | null;
  note?: string | null;
  options?: (HeldDoc & { name: string; total_price?: number | null; note?: string | null })[];
  shared?: HeldDoc | null;
  status?: QuoteStatus;
  details?: Partial<QuoteAfter>;
  kind?: StaffCloseKind;
  reason?: string | null;
  follow_up?: string | null;
  tell?: boolean;
  message?: string | null;
};
export const heldArgs = (h: Pick<Held, "args">) => (h.args ?? {}) as HeldArgs;

/** What was done, as the start of "Quote sent. The advisor is told in 4:32." */
export function heldSaid(h: Pick<Held, "kind" | "args">): string {
  const a = heldArgs(h);
  switch (h.kind) {
    case "message":
      return "Reply sent.";
    case "proposal":
      return "Quote sent.";
    case "options":
      return `Quote sent with ${a.options?.length ?? 2} itineraries.`;
    case "status":
      return a.status ? `Moved to ${QUOTE_STAGES[a.status].label}.` : "Stage changed.";
    case "valid_until":
      return a.valid_until ? `Valid until ${formatDay(a.valid_until)}.` : "Date changed.";
    case "after":
      return "Payment and booking details saved.";
    case "close":
      return `Closed: ${a.kind ? CLOSE_KIND_LABELS[a.kind] : "this request"}.`;
    case "reopen":
      return "Request reopened.";
    default:
      return "Request created.";
  }
}

/** The same thing by name, for a list: "Reply: Would they enjoy…". */
export function heldName(h: Pick<Held, "kind" | "args">): string {
  const a = heldArgs(h);
  if (h.kind === "message") return `Reply: “${(a.body ?? "").slice(0, 60)}${(a.body ?? "").length > 60 ? "…" : ""}”`;
  if (h.kind === "proposal") return "The quote";
  if (h.kind === "options") return `The quote, ${a.options?.length ?? 2} itineraries`;
  return heldSaid(h).replace(/\.$/, "");
}

/** What is shown in the bar: the first notice of a new request only when nothing else goes with it. */
export function waitingNow(held: Held[]): Held[] {
  const now = held.filter((h) => !h.scheduled);
  const actions = now.filter((h) => h.kind !== "created");
  return actions.length ? actions : now;
}

/** "4:32" */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A day and a time in Costa Rica (UTC-6 all year) as an instant, or null when one of them is missing. */
export function costaRicaInstant(day: string, time: string): string | null {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${day}T${time}:00-06:00`) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** Tomorrow at 8:00 am in Costa Rica. */
export const tomorrowMorning = (now: Date = new Date()) => costaRicaInstant(hubToday(new Date(now.getTime() + 86_400_000)), "08:00")!;

/** "Thu, Dec 24, 8:00 AM", in Costa Rica, wherever it is read. */
export const costaRicaWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Costa_Rica" });

/** Things that could not be sent and were not simply sent again since. `rows`: the recent rows of one request, oldest first. */
export function openFailures<T extends Pick<Held, "id" | "kind" | "state">>(rows: T[]): T[] {
  return rows.filter((h) => h.state === "failed" && !rows.some((o) => o.id > h.id && o.kind === h.kind && (o.state === "held" || o.state === "released")));
}

const heldFile = (id: number, option?: number) => `/api/admin/quotes/held/${id}/file${option === undefined ? "" : `?option=${option}`}`;
/** The document at one place of a held quote: the quote's own (or the one its options share), or that of one option. */
export function heldDocument(h: Pick<Held, "args">, option: number | null): HeldDoc | null {
  const a = heldArgs(h);
  return (option === null ? (a.options ? a.shared : a) : a.options?.[option]) ?? null;
}

/** A quote that has not left yet, in the shape of one that has, so the same card shows it. `version`: the number it will get. */
export function heldQuote(h: Held, version: number) {
  const a = heldArgs(h);
  const doc = (d: HeldDoc | null, option?: number) => ({ url: d?.url ?? null, file_path: d?.file_path ?? null, file_name: d?.file_name ?? null, ...(d?.file_path ? { href: heldFile(h.id, option) } : {}) });
  return {
    proposal: { id: -h.id, version, ...doc(heldDocument(h, null)), total_price: a.total_price ?? null, valid_until: a.valid_until ?? null, note: a.note ?? null, created_at: h.created_at },
    options: (a.options ?? []).map((o, n) => ({ id: -(n + 1), proposal_id: -h.id, position: n + 1, name: o.name, total_price: o.total_price ?? null, note: o.note ?? null, ...doc(o, n) })),
  };
}

/**
 * The quotes of a preview have numbers that never existed. Their PDFs open from
 * the held action instead: each one not in `sent` is the next held quote, in order.
 */
export function withHeldFiles<P extends { id: number; version: number; file_path: string | null }, O extends { proposal_id: number; position: number; file_path: string | null }>(proposals: P[], options: O[], sent: number[], held: Held[]) {
  const quotes = held.filter((h) => h.kind === "proposal" || h.kind === "options");
  const source = new Map(proposals.filter((p) => !sent.includes(p.id)).sort((a, b) => a.version - b.version).map((p, i) => [p.id, quotes[i]?.id]));
  const at = (id: number, path: string | null, option?: number) => (path && source.get(id) ? { href: heldFile(source.get(id)!, option) } : {});
  return { proposals: proposals.map((p) => ({ ...p, ...at(p.id, p.file_path) })), options: options.map((o) => ({ ...o, ...at(o.proposal_id, o.file_path, o.position - 1) })) };
}
