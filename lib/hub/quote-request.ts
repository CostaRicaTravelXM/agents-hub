/**
 * What the "Request a quote" form may send. Pure, so the rules can be tested
 * without a browser or a database. Used by app/actions/quotes.ts.
 */
import { z } from "zod";
import { isPastEverywhere } from "@/lib/hub/quote-dates";
import { isUploadKey } from "@/lib/media";
import { ACTIVITY_LEVEL_KEYS, ARRIVAL_AIRPORT_KEYS, BUDGET_FLIGHTS_KEYS, MAX_CHILD_AGES, TRIP_KIND_KEYS, parseAges } from "@/lib/hub/quote-details";

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional().transform((v) => v || null);
const optionalDate = z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))), "Choose a date");
const count = (min: number, max: number, message: string) => z.coerce.number({ message }).int(message).min(min, message).max(max, message);

/** One of a short list of answers, or left open. */
const optionalChoice = <T extends [string, ...string[]]>(values: T) => z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.enum(values, { message: "Choose one of the answers, or leave it open" }).nullable());

/** A number that reaches the traveler while they are in Costa Rica. The database checks the same (hub_quote_set_trip_mobile). */
export const tripMobileSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || (/^\+?\d[\d ().-]{5,28}$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))), "Type the number with its country code, like +1 305 555 0123");

export const requestSchema = z
  .object({
    client_key: z.string().uuid(),
    title: optionalText(120),
    destination: z.string().trim().max(120).optional().transform((v) => v || "Costa Rica"),
    start_date: optionalDate,
    end_date: optionalDate,
    flexible_dates: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
    adults: count(1, 200, "Enter how many adults travel"),
    children: z.preprocess((v) => (v === "" || v === undefined ? 0 : v), count(0, 200, "Enter a number, or leave it empty")),
    budget_per_person: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number({ message: "Enter an amount in US dollars, digits only" }).min(0).max(1_000_000).nullable()),
    departure_city: optionalText(120),
    purpose: optionalText(80),
    rooms: z.preprocess((v) => (v === "" || v === undefined ? null : v), count(1, 100, "Enter a number of rooms").nullable()),
    interests: optionalText(2000),
    notes: optionalText(4000),
    // The optional details that speed up the quote (lib/hub/quote-details.ts). None is required.
    trip_kind: optionalChoice(TRIP_KIND_KEYS),
    nights: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), count(1, 365, "Enter the number of nights, from 1 to 365").nullable()),
    arrival_airport: optionalChoice(ARRIVAL_AIRPORT_KEYS),
    arrival_airport_other: optionalText(120),
    children_ages: z.preprocess(parseAges, z.array(z.number({ message: "Enter each age as a number from 0 to 17" }).int("Enter each age as a number from 0 to 17").min(0, "Enter each age as a number from 0 to 17").max(17, "Enter each age as a number from 0 to 17. Travelers of 18 and over are adults.")).max(MAX_CHILD_AGES, `Enter up to ${MAX_CHILD_AGES} ages, and write the others under rooming`)),
    rooming: optionalText(500),
    activity_level: optionalChoice(ACTIVITY_LEVEL_KEYS),
    budget_includes_flights: optionalChoice(BUDGET_FLIGHTS_KEYS),
    trip_mobile: tripMobileSchema,
    // "course": started from a finished masterclass. The database looks the course up by its slug and keeps its real title.
    source_kind: z.enum(["offer", "fam_trip", "course"]).optional(),
    source_slug: z.string().trim().max(160).regex(/^[a-z0-9-]*$/).optional(),
    source_title: optionalText(200),
  })
  .superRefine((v, ctx) => {
    // Not the UTC date: an advisor in the United States in the evening is still on their own "today".
    if (v.start_date && isPastEverywhere(v.start_date)) ctx.addIssue({ code: "custom", path: ["start_date"], message: "Choose a date from today on" });
    if (v.start_date && v.end_date && v.end_date < v.start_date) ctx.addIssue({ code: "custom", path: ["end_date"], message: "The return date is before the start date" });
    if (v.end_date && !v.start_date) ctx.addIssue({ code: "custom", path: ["start_date"], message: "Add the start date too" });
    if (v.children_ages.length > v.children) ctx.addIssue({ code: "custom", path: ["children_ages"], message: v.children === 0 ? "You gave ages but no children. Enter how many children travel." : "You gave more ages than children. Check the number of children." });
    if (!v.start_date && !v.notes) ctx.addIssue({ code: "custom", path: ["notes"], message: "With no dates yet, tell us roughly when and what your client is looking for" });
  });

/** The quote itself, as the team sends it: a link (https) or an uploaded PDF, with the total and a valid-until date. */
export const proposalSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .transform((v) => v || null)
      .refine((v) => v === null || /^https:\/\/\S+\.\S+/.test(v), "Paste the full link, starting with https://"),
    file: z
      .object({ key: z.string().max(400), name: z.string().trim().min(1).max(260) })
      .nullable()
      .optional()
      .transform((v) => v ?? null)
      .refine((v) => v === null || isUploadKey("quote", v.key), "Upload the PDF again"),
    total_price: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number({ message: "Enter the total in US dollars, digits only" }).min(0).max(100_000_000).nullable()),
    valid_until: z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || ISO_DATE.test(v), "Choose a date"),
    note: z.string().trim().max(2000, "Keep the note under 2,000 characters").optional().transform((v) => v || null),
  })
  .refine((v) => v.url !== null || v.file !== null, { message: "Add the link to the quote, or upload the PDF", path: ["url"] });

export type ProposalInput = { url?: string; file?: { key: string; name: string } | null; total_price?: string; valid_until?: string; note?: string };
