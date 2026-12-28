import { z } from "zod";

/**
 * How Home is arranged: its banners and the order of its sections. Pure, so
 * Home, Admin > Home and the tests read the same rules. Stored as one row in
 * hub_home_settings (supabase/migrations/20261223000050_hub_home_settings.sql).
 *
 * Two doors: `parse…` is strict and guards what Admin saves; `normalize…` is
 * tolerant and guards what Home reads, so an odd stored value can never break Home.
 */

/* ---------------------------------------------------------------- sections */
/**
 * The standard order leads with selling: the quote card, the advisor's open
 * quotes, then learning and the rest. `card` sections sit closer together than
 * `list` sections.
 */
export const HOME_SECTIONS = [
  { id: "quote_cta", kind: "card", label: "Need a quote for a client?", hint: "The card with the “Request a quote” button." },
  { id: "quotes", kind: "list", label: "Your quotes", hint: "The advisor’s open quotes, with whose turn it is. Shows only when they have one." },
  { id: "lead", kind: "card", label: "Continue learning", hint: "The learning card: the course to continue, or one to start. An advisor who finished every course sees a “well done” card here." },
  { id: "modules", kind: "card", label: "Module tiles", hint: "One tile for each part of the Hub: Learning, FAM Trips, Books and the rest." },
  { id: "fam_trips", kind: "list", label: "FAM trips", hint: "The next trips. Shows only when there is a trip to show." },
  { id: "offers", kind: "list", label: "Current offers", hint: "The latest offers. Shows only when there is an offer to show." },
] as const;

export type HomeSectionId = (typeof HOME_SECTIONS)[number]["id"];
export type HomeSection = { id: HomeSectionId; visible: boolean };

const SECTION_IDS = HOME_SECTIONS.map((s) => s.id) as [HomeSectionId, ...HomeSectionId[]];
const isSectionId = (v: unknown): v is HomeSectionId => typeof v === "string" && (SECTION_IDS as string[]).includes(v);

export function homeSectionDef(id: HomeSectionId) {
  return HOME_SECTIONS.find((s) => s.id === id)!;
}

/** The standard Home: every section showing, in the order above. */
export function defaultSections(): HomeSection[] {
  return HOME_SECTIONS.map((s) => ({ id: s.id, visible: true }));
}

export function isDefaultSections(sections: HomeSection[]) {
  return sections.length === HOME_SECTIONS.length && sections.every((s, i) => s.id === HOME_SECTIONS[i].id && s.visible);
}

/**
 * Whatever is stored, a full and valid list comes back: unknown sections are
 * dropped, a repeated one counts once, and sections the stored list does not
 * know yet (added to the Hub later) go at the end, showing.
 */
export function normalizeSections(input: unknown): HomeSection[] {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as { sections?: unknown }).sections : input;
  if (!Array.isArray(raw)) return defaultSections();
  const out: HomeSection[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { id, visible } = item as { id?: unknown; visible?: unknown };
    if (!isSectionId(id) || out.some((s) => s.id === id)) continue;
    out.push({ id, visible: visible !== false });
  }
  for (const s of HOME_SECTIONS) if (!out.some((o) => o.id === s.id)) out.push({ id: s.id, visible: true });
  return out;
}

const sectionsSchema = z
  .array(z.object({ id: z.enum(SECTION_IDS, "That section is not part of Home."), visible: z.boolean() }))
  .max(HOME_SECTIONS.length * 2)
  .refine((list) => new Set(list.map((s) => s.id)).size === list.length, "A section is listed twice.");

/** For saving: rejects unknown or repeated sections, then completes the list. Throws a ZodError. */
export function parseSections(input: unknown): HomeSection[] {
  return normalizeSections(sectionsSchema.parse(input));
}

/** Moves one section a step up (-1) or down (+1). Returns the same list when it cannot move. */
export function moveSection(sections: HomeSection[], id: HomeSectionId, step: -1 | 1): HomeSection[] {
  const from = sections.findIndex((s) => s.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= sections.length) return sections;
  const next = [...sections];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/* ---------------------------------------------------------------- banners */
export type BannerSlot = "top" | "right";

/**
 * The size the marketing team designs at, and the part of the picture that stays
 * in view on every screen (the picture is always kept centred). Measured on the
 * real slots: see tests/e2e/hub-home-layout.spec.ts.
 */
export const BANNER_SPECS = {
  top: { label: "Top banner", width: 2880, height: 720, safeWidth: 1800, safeHeight: 320 },
  right: { label: "Right banner", width: 600, height: 2400, safeWidth: 460, safeHeight: 1100 },
} as const;

/** A Hub page: one leading slash, no "//host" or backslash tricks, no spaces. */
export function isInternalLink(link: string) {
  return /^\/(?![/\\])[^\s\\]*$/.test(link);
}

/** A link a banner may carry: a Hub page or an https address. */
export function isBannerLink(link: string) {
  if (isInternalLink(link)) return true;
  if (!/^https:\/\//i.test(link) || /\s/.test(link)) return false;
  try {
    return new URL(link).protocol === "https:";
  } catch {
    return false;
  }
}

/** Only keys the Hub's own image upload produces: nothing from another site ends up on Home. */
export function isBannerImageKey(key: string) {
  return /^images\/([a-z0-9-]+\/)?[0-9a-f]{8}-[a-z0-9-]+\.(jpe?g|png|webp)$/.test(key);
}

/** A real calendar day written YYYY-MM-DD, the format of a date box. */
export function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const storedKey = (v: unknown) => (typeof v === "string" && isBannerImageKey(v) ? v : null);
const storedLink = (v: unknown) => (typeof v === "string" && isBannerLink(v.trim()) ? v.trim() : null);
/** Banners used to have an on/off switch. A stored "off" (or anything that is not a plain "on") still means off. */
const switchedOff = (v: Record<string, unknown>) => "enabled" in v && v.enabled !== true;
const asRecord = (input: unknown) => (input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : null);

/* ---- the top banner: a carousel of slides */
export const MAX_SLIDES = 8;
export const SLIDE_SECONDS = { min: 3, max: 30, standard: 6 } as const;

export type HomeSlide = {
  /** Storage key in the public bucket. A slide always has a picture. */
  image_key: string;
  /** A Hub page ("/offers") or a full https address. Null: the slide is not a link. */
  link: string | null;
  /** The last day advisors see it, YYYY-MM-DD in Costa Rica. Null: always. */
  until: string | null;
};

export type HomeCarousel = { seconds: number; slides: HomeSlide[] };

export function emptyCarousel(): HomeCarousel {
  return { seconds: SLIDE_SECONDS.standard, slides: [] };
}

/** A whole number of seconds between 3 and 30; anything that is not a number gives the standard 6. */
export function clampSeconds(value: unknown) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return SLIDE_SECONDS.standard;
  return Math.min(SLIDE_SECONDS.max, Math.max(SLIDE_SECONDS.min, Math.round(n)));
}

function normalizeSlide(input: unknown): HomeSlide | null {
  const v = asRecord(input);
  if (!v || switchedOff(v)) return null;
  const key = storedKey(v.image_key);
  if (!key) return null;
  return { image_key: key, link: storedLink(v.link), until: typeof v.until === "string" && isDay(v.until) ? v.until : null };
}

/**
 * Whatever is stored, a valid carousel comes back. A slide without one of the
 * Hub's own pictures is dropped, a bad link becomes "no link", a bad date becomes
 * "always", and only the first 8 slides count. The shape from before the carousel
 * (one banner with an on/off switch) reads as one slide, or none when it was off.
 */
export function normalizeCarousel(input: unknown): HomeCarousel {
  const v = asRecord(input);
  if (!v) return emptyCarousel();
  if (!("slides" in v)) {
    const only = normalizeSlide(v);
    return { seconds: SLIDE_SECONDS.standard, slides: only ? [only] : [] };
  }
  const slides: HomeSlide[] = [];
  for (const item of Array.isArray(v.slides) ? v.slides : []) {
    const slide = normalizeSlide(item);
    if (slide) slides.push(slide);
    if (slides.length === MAX_SLIDES) break;
  }
  return { seconds: clampSeconds(v.seconds), slides };
}

/** A slide is shown through the end of its last day in Costa Rica. `today` is YYYY-MM-DD (lib/hub/today.ts). */
export function slideIsLive(slide: Pick<HomeSlide, "until">, today: string) {
  return !slide.until || slide.until >= today;
}

/** The slides advisors see today, in order. */
export function liveSlides(carousel: HomeCarousel, today: string): HomeSlide[] {
  return carousel.slides.filter((s) => slideIsLive(s, today));
}

/** Moves one item to another place in its list. Returns the same list when there is nothing to move. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

const imageKeySchema = z.string().max(500).refine(isBannerImageKey, "Upload the picture again: that file is not one of the Hub’s images.");
const linkSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .refine((v) => v === null || isBannerLink(v), "Enter a Hub page such as /offers, or a full link starting with https://");

const carouselSchema = z.object({
  seconds: z
    .number("Enter how many seconds each slide stays, from 3 to 30.")
    .int("Use a whole number of seconds, from 3 to 30.")
    .min(SLIDE_SECONDS.min, "Each slide needs at least 3 seconds.")
    .max(SLIDE_SECONDS.max, "A slide can stay 30 seconds at most."),
  slides: z
    .array(
      z.object({
        image_key: imageKeySchema,
        link: linkSchema,
        until: z
          .string()
          .trim()
          .transform((v) => (v === "" ? null : v))
          .nullable()
          .refine((v) => v === null || isDay(v), "Choose a real date for “Show until”, or leave it empty."),
      }),
    )
    .max(MAX_SLIDES, `The top banner takes ${MAX_SLIDES} slides at most. Remove one first.`),
});

export type HomeCarouselInput = { seconds: number; slides: { image_key: string; link: string | null; until: string | null }[] };

/** For saving the top banner. Throws a ZodError with a plain message. */
export function parseCarousel(input: unknown): HomeCarousel {
  return carouselSchema.parse(input);
}

/* ---- the right banner: one picture, maybe a link */
export type HomeBanner = {
  /** Storage key in the public bucket, or null: no banner. */
  image_key: string | null;
  link: string | null;
};

export function emptyBanner(): HomeBanner {
  return { image_key: null, link: null };
}

/** Whatever is stored, a complete banner comes back; anything odd falls back to "no picture" or "no link". */
export function normalizeBanner(input: unknown): HomeBanner {
  const v = asRecord(input);
  if (!v || switchedOff(v)) return emptyBanner();
  const key = storedKey(v.image_key);
  return key ? { image_key: key, link: storedLink(v.link) } : emptyBanner();
}

/** True when Home has a picture to show down its right edge. */
export function bannerShows(banner: HomeBanner) {
  return Boolean(banner.image_key);
}

const bannerSchema = z.object({ image_key: imageKeySchema.nullable(), link: linkSchema });

export type HomeBannerInput = { image_key: string | null; link: string | null };

/** For saving the right banner. Without a picture there is no banner, so the link goes too. Throws a ZodError. */
export function parseBanner(input: unknown): HomeBanner {
  const v = bannerSchema.parse(input);
  return v.image_key ? v : emptyBanner();
}

/* ---- names for screen readers. There is no description box: a banner that is a link gets a neutral name. */
export function slideLabel(position: number, total: number) {
  return total > 1 ? `Promotion ${position} of ${total}` : "Promotion";
}

/** The key Admin > Home looks a banner's clicks up by. */
export function clickKey(slot: BannerSlot, imageKey: string) {
  return `${slot}:${imageKey}`;
}

/* ---------------------------------------------------------------- the whole row */
export type HomeSettings = {
  sections: HomeSection[];
  top: HomeCarousel;
  right: HomeBanner;
  updatedAt: string | null;
  updatedBy: string | null;
};

export function defaultHomeSettings(): HomeSettings {
  return { sections: defaultSections(), top: emptyCarousel(), right: emptyBanner(), updatedAt: null, updatedBy: null };
}

/** From the stored row (or nothing) to what Home and Admin use. Never throws. */
export function normalizeHomeSettings(row: unknown): HomeSettings {
  if (!row || typeof row !== "object") return defaultHomeSettings();
  const r = row as Record<string, unknown>;
  return {
    sections: normalizeSections(r.layout),
    top: normalizeCarousel(r.top_banner),
    right: normalizeBanner(r.right_banner),
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
    updatedBy: typeof r.updated_by === "string" ? r.updated_by : null,
  };
}
