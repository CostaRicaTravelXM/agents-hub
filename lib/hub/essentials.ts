/**
 * Travel Essentials: Amazon packing-list collections. Pure: the server, the
 * browser, the seed scripts and the tests all read the same shapes and rules.
 * The database repeats the link rule in a check constraint
 * (supabase/migrations/20261221000002_hub_travel_essentials.sql).
 */
import { z } from "zod";

/* ---------------------------------------------------------------- layers */
export const LAYERS = ["general", "region", "activity"] as const;
export type Layer = (typeof LAYERS)[number];

export const LAYER_LABEL: Record<Layer, string> = { general: "General", region: "By region", activity: "By activity" };

/** The heading and the sentence above each group on the landing page. */
export const LAYER_INTRO: Record<Layer, { title: string; lead: string }> = {
  general: { title: "For every trip", lead: "The basics almost every traveler to Costa Rica needs. Start here." },
  region: { title: "By region", lead: "What each place adds, matched to where the trip goes." },
  activity: { title: "By activity", lead: "What to bring for the tours on the itinerary, and what the operator already provides." },
};

/* ---------------------------------------------------------------- priorities */
export const PRIORITIES = ["essential", "recommended", "optional"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABEL: Record<Priority, string> = { essential: "Essential", recommended: "Recommended", optional: "Optional" };

/** What each priority means, in the words the guide shows once near the top. */
export const PRIORITY_MEANING: Record<Priority, string> = {
  essential: "you would be uncomfortable, unsafe or turned away from an activity without it",
  recommended: "it clearly makes the trip more comfortable for most travelers",
  optional: "useful for some travelers, such as families, photographers or long stays",
};

/* ---------------------------------------------------------------- the guide */
const line = (max: number) => z.string().trim().min(1, "Fill this in, or remove it").max(max, `Keep this under ${max} characters`);

export const productSchema = z.object({
  name: line(120),
  /**
   * One or two plain sentences: why it matters on this trip. A draft may leave it
   * empty (a product just imported from Amazon); a published collection may not:
   * see productsMissingWhy().
   */
  why: z.string().trim().max(400, "Keep this under 400 characters").optional().default(""),
  priority: z.enum(PRIORITIES),
  /** Search words for the team when choosing the Amazon listing. Never shown to advisors. */
  keywords: z.string().trim().max(200).optional().default(""),
  /** The product's own page on Amazon. Same rule as the collection's link. */
  amazon_url: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => normalizeAmazonUrl(v) !== null, { message: "The Amazon link is not an Amazon address. It starts with https://www.amazon.com/ or https://a.co/" })
    .transform((v) => normalizeAmazonUrl(v) as string)
    .optional(),
  /** Amazon's own picture of the product, shown from Amazon's image servers. Never copied. */
  image_url: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => normalizeAmazonImageUrl(v) !== null, { message: "The picture link is not an Amazon picture. It starts with https://m.media-amazon.com/" })
    .transform((v) => normalizeAmazonImageUrl(v) as string)
    .optional(),
  /** Amazon's 10-character product code. */
  asin: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{10}$/, "The Amazon product code is 10 letters and numbers")
    .optional(),
});
export type Product = z.infer<typeof productSchema>;

export const MAX_PARTS = 8;
export const MAX_PART_PRODUCTS = 20;

export const sectionSchema = z.object({
  heading: line(120),
  /** The paragraph that opens this part of the story. */
  body: z.string().trim().max(1200).optional().default(""),
  products: z.array(productSchema).max(MAX_PART_PRODUCTS, `A part holds up to ${MAX_PART_PRODUCTS} products. Move some to another part.`).default([]),
});

export const guideSchema = z.object({
  /** The place or activity, and what its weather and terrain ask of a traveler. One paragraph per entry. */
  setting: z.array(line(900)).max(4).default([]),
  sections: z.array(sectionSchema).max(MAX_PARTS, `A guide holds up to ${MAX_PARTS} parts.`).default([]),
  /** "You do not need to buy": what operators and lodges provide, or what is cheaper there. */
  skip: z.array(line(300)).max(8).default([]),
  /** Luggage and safety notes that apply to this collection. */
  luggage: z.array(line(300)).max(8).default([]),
  /** The collection's own note, such as a park rule. */
  note: z.string().trim().max(600).optional().default(""),
  /** Slugs of the collections that go well with this one. */
  pairs: z.array(z.string().trim().regex(/^[a-z0-9-]{1,80}$/)).max(6).default([]),
});
export type Guide = z.infer<typeof guideSchema>;

export const EMPTY_GUIDE: Guide = { setting: [], sections: [], skip: [], luggage: [], note: "", pairs: [] };

/** A guide read from the database. Anything that does not fit the shape becomes an empty guide, never a crash. */
export function parseGuide(value: unknown): Guide {
  const r = guideSchema.safeParse(dropBadProductLinks(value ?? {}));
  return r.success ? r.data : EMPTY_GUIDE;
}

/**
 * Reading is forgiving where saving is strict: a product whose link, picture or
 * code is empty or not Amazon's loses that one field, and the guide stays readable.
 */
function dropBadProductLinks(value: unknown): unknown {
  if (!value || typeof value !== "object" || !Array.isArray((value as { sections?: unknown }).sections)) return value;
  const v = value as { sections: unknown[] };
  return {
    ...v,
    sections: v.sections.map((sec) => {
      if (!sec || typeof sec !== "object" || !Array.isArray((sec as { products?: unknown }).products)) return sec;
      const s = sec as { products: unknown[] };
      return {
        ...s,
        products: s.products.map((p) => {
          if (!p || typeof p !== "object") return p;
          const { amazon_url, image_url, asin, ...rest } = p as Record<string, unknown>;
          const out: Record<string, unknown> = rest;
          if (typeof amazon_url === "string" && normalizeAmazonUrl(amazon_url)) out.amazon_url = amazon_url;
          if (typeof image_url === "string" && normalizeAmazonImageUrl(image_url)) out.image_url = image_url;
          if (typeof asin === "string" && /^[A-Z0-9]{10}$/.test(asin.trim())) out.asin = asin;
          return out;
        }),
      };
    }),
  };
}

/** The products that still need their "why it matters" sentence. A collection cannot be published while any is listed. */
export function productsMissingWhy(guide: { sections: { products: { name: string; why?: string }[] }[] }): string[] {
  return guide.sections.flatMap((s) => s.products.filter((p) => !(p.why ?? "").trim()).map((p) => p.name.trim() || "(no name)"));
}

/** The sentence shown when someone tries to publish with products that have no "why it matters". */
export function missingWhyMessage(names: string[]): string {
  const shown = names.slice(0, 6).map((n) => `“${n}”`);
  const more = names.length > shown.length ? ` and ${names.length - shown.length} more` : "";
  return names.length === 1
    ? `This collection cannot be published yet: ${shown[0]} has no “Why it matters” sentence. Write it, or save as Draft.`
    : `This collection cannot be published yet: ${names.length} products have no “Why it matters” sentence (${shown.join(", ")}${more}). Write them, or save as Draft.`;
}

export function productCount(guide: Guide): number {
  return guide.sections.reduce((n, s) => n + s.products.length, 0);
}

export function productCountLabel(count: number): string {
  return `${count} ${count === 1 ? "product" : "products"}`;
}

/* ---------------------------------------------------------------- Amazon links */
/**
 * Only Amazon's own addresses: the US store and Amazon's two short links.
 * Anything else (another store, a look-alike domain, http) is refused.
 */
export const AMAZON_HOSTS = ["www.amazon.com", "amazon.com", "a.co", "amzn.to"] as const;

export const AMAZON_URL_HINT = "Paste the list's share link from Amazon: it starts with https://www.amazon.com/ or https://a.co/";

/** The link as it will be stored, or null when it is not an Amazon address. */
export function normalizeAmazonUrl(input: string | null | undefined): string | null {
  const raw = (input ?? "").trim();
  if (!raw || raw.length > 1000 || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!(AMAZON_HOSTS as readonly string[]).includes(url.hostname.toLowerCase())) return null;
  // A bare domain is the Amazon home page, not a list.
  if (url.pathname === "/" || url.pathname === "") return null;
  return url.toString();
}

export function isAmazonUrl(input: string | null | undefined): boolean {
  return normalizeAmazonUrl(input) !== null;
}

/**
 * Amazon's picture servers, and their subdomains. A product picture is shown
 * straight from one of these; any other address is refused.
 */
export const AMAZON_IMAGE_HOSTS = ["m.media-amazon.com", "images-na.ssl-images-amazon.com", "images-amazon.com"] as const;

export function isAmazonImageHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return AMAZON_IMAGE_HOSTS.some((base) => h === base || h.endsWith(`.${base}`));
}

/** The picture address as it will be stored, or null when it is not on one of Amazon's picture servers. */
export function normalizeAmazonImageUrl(input: string | null | undefined): string | null {
  const raw = (input ?? "").trim();
  if (!raw || raw.length > 1000 || /[\s"'<>\\]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!isAmazonImageHost(url.hostname)) return null;
  if (url.pathname === "/" || url.pathname === "") return null;
  return url.toString();
}

const ASIN_IN_PATH = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Za-z0-9]{10})(?=[/?#]|$)/;

/** The 10-character product code inside an Amazon product address, or null. */
export function asinFromUrl(input: string | null | undefined): string | null {
  const m = ASIN_IN_PATH.exec((input ?? "").trim());
  return m ? m[1].toUpperCase() : null;
}

/** The plain product page for a code: no tracking, nothing about who copied it. */
export function amazonProductUrl(asin: string): string {
  return `https://www.amazon.com/dp/${asin}`;
}

/**
 * A product link as it will be stored. One that names its product code becomes the
 * plain product page (tracking removed); Amazon's short links are kept as they are.
 */
export function cleanProductUrl(input: string | null | undefined): string | null {
  const url = normalizeAmazonUrl(input);
  if (!url) return null;
  const host = new URL(url).hostname;
  const asin = host.endsWith("amazon.com") ? asinFromUrl(new URL(url).pathname) : null;
  return asin ? amazonProductUrl(asin) : url;
}

/** The form field: empty means "not ready yet"; anything else must be an Amazon link. */
export const amazonUrlField = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .refine((v) => !v || isAmazonUrl(v), { message: `That is not an Amazon link. ${AMAZON_URL_HINT}` })
  .transform((v) => (v ? normalizeAmazonUrl(v) : null));

/* ---------------------------------------------------------------- sharing */
export const COMMISSION_DISCLOSURE = "TravelXM may earn a commission when you buy through this link, at no extra cost to you.";

/**
 * The short note an advisor pastes into an email or a chat with a client.
 * Plain text, so it survives WhatsApp, SMS and any mail program.
 */
export function buildShareMessage(input: { title: string; description?: string | null; url: string; disclosure?: boolean }): string {
  const title = input.title.trim();
  const description = (input.description ?? "").trim();
  const lines = [
    "Hi! To help you pack for Costa Rica, here is a list our local team put together:",
    "",
    description ? `${title}: ${/[.!?]$/.test(description) ? description : `${description}.`}` : `${title}.`,
    "",
    `See the list on Amazon: ${input.url.trim()}`,
    "",
    "Nothing on it is required. Each item says how important it is, so you can pick what suits your trip.",
  ];
  if (input.disclosure) lines.push("", COMMISSION_DISCLOSURE);
  return lines.join("\n");
}

/** Off unless the environment says so: TravelXM has not confirmed whether it earns commission. */
export function commissionDisclosureOn(value: string | undefined = process.env.ESSENTIALS_COMMISSION_DISCLOSURE): boolean {
  return /^(1|true|on|yes)$/i.test((value ?? "").trim());
}

/* ---------------------------------------------------------------- matching names */
/** "Pura Vida Travel Essentials" and "pura vida travel essentials " are the same list. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type LinkMatch = { matched: { slug: string; title: string; url: string; from: string }[]; unmatched: { name: string; reason: string }[] };

/**
 * Pairs Amazon links collected by name with the collections. A name matches when
 * it is the title, or the part of the title before a colon ("Trail Ready").
 * Two collections claiming one name, or a link that is not Amazon's, is reported
 * and left alone.
 */
export function matchLinks(links: unknown, collections: { slug: string; title: string }[]): LinkMatch {
  const out: LinkMatch = { matched: [], unmatched: [] };
  if (!Array.isArray(links)) return out;
  const index = new Map<string, { slug: string; title: string }[]>();
  const add = (key: string, c: { slug: string; title: string }) => {
    if (!key) return;
    const list = index.get(key) ?? [];
    if (!list.includes(c)) list.push(c);
    index.set(key, list);
  };
  for (const c of collections) {
    add(nameKey(c.title), c);
    if (c.title.includes(":")) add(nameKey(c.title.split(":")[0]), c);
    add(nameKey(c.slug), c);
  }
  const taken = new Set<string>();
  for (const entry of links) {
    const name = entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string" ? (entry as { name: string }).name : "";
    const rawUrl = entry && typeof entry === "object" && typeof (entry as { url?: unknown }).url === "string" ? (entry as { url: string }).url : "";
    if (!name.trim()) {
      out.unmatched.push({ name: name || "(no name)", reason: "The entry has no name." });
      continue;
    }
    const url = normalizeAmazonUrl(rawUrl);
    if (!url) {
      out.unmatched.push({ name, reason: rawUrl ? "The link is not an Amazon address." : "The entry has no link." });
      continue;
    }
    const hits = index.get(nameKey(name)) ?? [];
    if (hits.length !== 1) {
      out.unmatched.push({ name, reason: hits.length ? "More than one collection has this name." : "No collection has this name." });
      continue;
    }
    if (taken.has(hits[0].slug)) {
      out.unmatched.push({ name, reason: "Another entry already gave this collection a link." });
      continue;
    }
    taken.add(hits[0].slug);
    out.matched.push({ slug: hits[0].slug, title: hits[0].title, url, from: name });
  }
  return out;
}
