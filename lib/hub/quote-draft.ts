/**
 * The quote form as it is being filled in: one to four itineraries. One is
 * sent as the plain quote, two to four as options of one quote. Pure; the same
 * form serves the request page and "New request for an advisor", is kept in the
 * browser while half-written, and is filled in again when a quote is undone.
 */
import type { HeldArgs } from "@/lib/hub/quote-held";
import type { OptionsInput } from "@/lib/hub/quote-options";
import type { ProposalInput } from "@/lib/hub/quote-request";

export type Doc = { mode: "file" | "link"; file: { key: string; name: string; size: number } | null; url: string };
export type Itinerary = Doc & { id: number; name: string; total: string; note: string };
export type QuoteDraft = { items: Itinerary[]; oneDoc: boolean; shared: Doc; valid: string; note: string };

const emptyDoc = (): Doc => ({ mode: "file", file: null, url: "" });
const emptyItinerary = (id: number): Itinerary => ({ ...emptyDoc(), id, name: "", total: "", note: "" });
export const emptyQuote = (): QuoteDraft => ({ items: [emptyItinerary(1)], oneDoc: false, shared: emptyDoc(), valid: "", note: "" });

export const addItinerary = (d: QuoteDraft): QuoteDraft => ({ ...d, items: [...d.items, emptyItinerary(Math.max(...d.items.map((i) => i.id)) + 1)] });
/** Back to one itinerary, the document they all shared becomes its own. */
export function removeItinerary(d: QuoteDraft, id: number): QuoteDraft {
  const items = d.items.filter((i) => i.id !== id);
  return items.length === 1 && d.oneDoc ? { ...d, items: [{ ...items[0], ...d.shared }], oneDoc: false, shared: emptyDoc() } : { ...d, items };
}

const hasDoc = (d: Doc) => (d.mode === "file" ? Boolean(d.file) : Boolean(d.url.trim()));
const docOf = (d: Doc) => (d.mode === "file" ? { file: d.file ? { key: d.file.key, name: d.file.name } : null } : { url: d.url.trim() });

/** What is still missing, in plain words, or null when it can be sent. The server checks everything again. */
export function quoteProblem(d: QuoteDraft): string | null {
  if (d.items.length === 1) return hasDoc(d.items[0]) ? null : d.items[0].mode === "file" ? "Upload the PDF first." : "Paste the link to the quote.";
  const blank = d.items.findIndex((i) => !i.name.trim());
  if (blank >= 0) return `Give itinerary ${blank + 1} a short name.`;
  if (d.oneDoc) return hasDoc(d.shared) ? null : "Add the document that holds all the itineraries.";
  const bare = d.items.findIndex((i) => !hasDoc(i));
  return bare >= 0 ? `Add the document for itinerary ${bare + 1}.` : null;
}

export type QuoteToSend = { kind: "proposal"; input: ProposalInput } | { kind: "options"; input: OptionsInput };
export function quoteToSend(d: QuoteDraft): QuoteToSend {
  const [one] = d.items;
  // With one itinerary the note about the quote is the only note there is.
  if (d.items.length === 1) return { kind: "proposal", input: { ...docOf(one), total_price: one.total, valid_until: d.valid, note: d.note } };
  return {
    kind: "options",
    input: { options: d.items.map((i) => ({ name: i.name, total_price: i.total, note: i.note, ...(d.oneDoc ? {} : docOf(i)) })), shared: d.oneDoc ? docOf(d.shared) : null, valid_until: d.valid, note: d.note },
  };
}

type HeldDoc = Pick<HeldArgs, "url" | "file_path" | "file_name" | "file_size">;
const docFrom = (a: HeldDoc): Doc => (a.file_path ? { mode: "file", file: { key: a.file_path, name: a.file_name ?? "Quote.pdf", size: a.file_size ?? 0 }, url: "" } : { mode: "link", file: null, url: a.url ?? "" });
const text = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** An undone quote, back in the form as it was. */
export function draftFromHeld(a: HeldArgs): QuoteDraft {
  const common = { valid: text(a.valid_until), note: text(a.note) };
  if (!a.options?.length) return { ...emptyQuote(), ...common, items: [{ ...emptyItinerary(1), ...docFrom(a), total: text(a.total_price) }] };
  return { ...common, oneDoc: Boolean(a.shared), shared: a.shared ? docFrom(a.shared) : emptyDoc(), items: a.options.map((o, n) => ({ ...emptyItinerary(n + 1), ...(a.shared ? {} : docFrom(o)), name: o.name, total: text(o.total_price), note: text(o.note) })) };
}
