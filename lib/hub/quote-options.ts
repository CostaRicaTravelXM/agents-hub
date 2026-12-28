/**
 * A quote with options: 2 to 4 itineraries in one version, each with a name,
 * a total and a document (or one document for all). A quote with one option is
 * the plain quote of quote-request.ts and never comes through here. Pure; the
 * database checks the same rules in hub_quote_send_options() and hub_quote_accept().
 */
import { z } from "zod";
import { usd } from "@/lib/hub/quote-after";
import { ISO_DATE } from "@/lib/hub/quote-request";
import { isUploadKey } from "@/lib/media";

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;

const link = z
  .string()
  .trim()
  .max(1000)
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || /^https:\/\/\S+\.\S+/.test(v), "Paste the full link, starting with https://");
const file = z
  .object({ key: z.string().max(400), name: z.string().trim().min(1).max(260) })
  .nullable()
  .optional()
  .transform((v) => v ?? null)
  .refine((v) => v === null || isUploadKey("quote", v.key), "Upload the PDF again");
/** The same money rule as a single quote: optional, US dollars, never negative. */
const total = z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number({ message: "Enter the total in US dollars, digits only" }).min(0, "Enter the total in US dollars, digits only").max(100_000_000).nullable());

const optionSchema = z.object({
  name: z.string().trim().min(1, "Give each option a short name").max(80, "Keep the name under 80 characters"),
  total_price: total,
  url: link,
  file,
  note: z.string().trim().max(200, "Keep the note to one line (200 characters)").optional().transform((v) => v || null),
});

export const optionsSchema = z
  .object({
    options: z.array(optionSchema).min(MIN_OPTIONS, "Add at least two options, or send a single quote").max(MAX_OPTIONS, "A quote has at most four options"),
    /** One document that holds every option. When set, the options' own documents are ignored. */
    shared: z.object({ url: link, file }).nullable().optional().transform((v) => (v && (v.url || v.file) ? v : null)),
    valid_until: z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || ISO_DATE.test(v), "Choose a date"),
    note: z.string().trim().max(2000, "Keep the note under 2,000 characters").optional().transform((v) => v || null),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.options.forEach((o, i) => {
      const key = o.name.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["options", i, "name"], message: "Two options have the same name. Give each its own." });
      seen.add(key);
      if (!v.shared && !o.url && !o.file) ctx.addIssue({ code: "custom", path: ["options", i, "url"], message: `Add the document for option ${i + 1}, or use one document for all options` });
    });
  });

export type OptionInput = { name: string; total_price?: string; url?: string; file?: { key: string; name: string } | null; note?: string };
export type OptionsInput = { options: OptionInput[]; shared?: { url?: string; file?: { key: string; name: string } | null } | null; valid_until?: string; note?: string };

export type QuoteOption = {
  id: number;
  proposal_id: number;
  position: number;
  name: string;
  total_price: number | null;
  url: string | null;
  file_path: string | null;
  file_name: string | null;
  note: string | null;
  /** Where its PDF opens when it is not sent yet, so it has no address of its own. */
  href?: string;
};

/** "Arenal + Guanacaste, $4,200": how an option is named wherever it is repeated (the confirm step, emails, the Booking). */
export function optionSummary(o: Pick<QuoteOption, "name" | "total_price">): string {
  return o.total_price !== null ? `${o.name}, ${usd(o.total_price)}` : o.name;
}

/**
 * The Amount the Booking in Zoho gets: the total of the latest version when it
 * has one (as before), otherwise the total of the option the advisor accepted.
 * Null: Amount is left as it is.
 */
export function bookingAmount(latestTotal: number | null | undefined, acceptedOptionTotal: number | null | undefined): number | null {
  return latestTotal ?? acceptedOptionTotal ?? null;
}

/** Where an option's own document opens; null when it uses the version's shared document. */
export function optionHref(o: Pick<QuoteOption, "id" | "proposal_id" | "url" | "file_path" | "href">, fileBase = "/api/hub/quotes/proposals"): string | null {
  return o.href ? o.href : o.file_path ? `${fileBase}/${o.proposal_id}/file?option=${o.id}` : o.url;
}

type VersionDoc = { id: number; url: string | null; file_path: string | null; href?: string };

/**
 * What a request page needs to show a quote with options: the options of the
 * latest version, the one document they share (when none has its own), and the
 * accepted option as words.
 */
export function optionsView(
  proposals: VersionDoc[],
  options: QuoteOption[],
  acceptedOptionId: number | null,
  fileBase = "/api/hub/quotes/proposals",
): { latest: QuoteOption[]; shared: { href: string; isFile: boolean } | null; acceptedLabel: string | null } {
  const version = proposals[0] ?? null;
  const latest = version ? options.filter((o) => o.proposal_id === version.id).sort((a, b) => a.position - b.position) : [];
  const ownDocs = latest.some((o) => o.url || o.file_path);
  const href = version ? version.href ?? (version.file_path ? `${fileBase}/${version.id}/file` : version.url) : null;
  const accepted = acceptedOptionId ? (options.find((o) => o.id === acceptedOptionId) ?? null) : null;
  return {
    latest,
    shared: latest.length && !ownDocs && href ? { href, isFile: Boolean(version?.file_path) } : null,
    acceptedLabel: accepted ? optionSummary(accepted) : null,
  };
}
