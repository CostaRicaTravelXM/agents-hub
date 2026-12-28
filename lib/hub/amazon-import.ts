/**
 * Travel Essentials: reading a list copied from Amazon and pairing it with a guide.
 * Pure: no network, no DOM. The Hub never contacts Amazon; the text comes from
 * the staff member's clipboard (the "Copy my Amazon list" helper, or typed lines).
 */
import { MAX_PARTS, MAX_PART_PRODUCTS, amazonProductUrl, asinFromUrl, cleanProductUrl, nameKey, normalizeAmazonImageUrl, normalizeAmazonUrl } from "@/lib/hub/essentials";

export type ImportItem = { asin: string | null; name: string; url: string; image: string | null };

export type ImportResult =
  | { ok: true; format: "helper" | "lines"; items: ImportItem[]; title: string | null; source: string | null; notes: string[] }
  | { ok: false; error: string };

/** More than this in one paste is almost certainly not one packing list. */
export const IMPORT_MAX_ITEMS = 100;
const MAX_TEXT = 400_000;

const tidy = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        // Control characters, including new lines, never belong in a name.
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
        .trim()
    : "";

/** "Amazon.com: Costa Rica rain kit" → "Costa Rica rain kit". Nothing useful left → null. */
export function cleanListTitle(input: unknown): string | null {
  const title = tidy(input, 200)
    .replace(/^amazon(\.com)?\s*(business)?\s*[:|\-–—]*\s*/i, "")
    .replace(/\s*[:|\-–—]*\s*amazon(\.com)?\s*$/i, "")
    .trim();
  if (title.length < 3 || /^(your lists?|wish ?lists?|shopping lists?|lists?|sign[- ]?in)$/i.test(title)) return null;
  return title.slice(0, 160);
}

/**
 * Amazon titles run to 200 characters. This keeps the start: up to the first comma,
 * spaced dash, pipe or bracket after about 40 characters, and never more than 70.
 */
export function shortenTitle(input: string): string {
  const name = tidy(input, 400);
  if (name.length <= 40) return name;
  let cut = -1;
  const breaks = /,|\s[-–—]\s|—|\||\(|\[|:/g;
  for (let m = breaks.exec(name); m; m = breaks.exec(name)) {
    if (m.index >= 38) {
      cut = m.index;
      break;
    }
  }
  let short = cut !== -1 && cut <= 70 ? name.slice(0, cut) : name;
  if (short.length > 70) {
    short = short.slice(0, 71);
    const space = short.lastIndexOf(" ");
    short = short.slice(0, space > 30 ? space : 70);
  }
  return short.replace(/[\s,;:|(\[\-–—&/]+$/g, "").trim();
}

function readItem(raw: unknown): ImportItem | "no-link" | "no-name" {
  if (!raw || typeof raw !== "object") return "no-link";
  const r = raw as Record<string, unknown>;
  const givenAsin = typeof r.asin === "string" && /^[A-Za-z0-9]{10}$/.test(r.asin.trim()) ? r.asin.trim().toUpperCase() : null;
  const url = cleanProductUrl(typeof r.url === "string" ? r.url : null) ?? (givenAsin ? amazonProductUrl(givenAsin) : null);
  if (!url) return "no-link";
  const asin = asinFromUrl(url) ?? null;
  const name = tidy(r.name, 300) || (asin ? `Unnamed product (${asin})` : "");
  if (!name) return "no-name";
  return { asin, name, url, image: normalizeAmazonImageUrl(typeof r.image === "string" ? r.image : null) };
}

function finish(format: "helper" | "lines", raw: unknown[], title: string | null, source: string | null, skippedLines = 0): ImportResult {
  const notes: string[] = [];
  const items: ImportItem[] = [];
  const seen = new Set<string>();
  let noLink = skippedLines;
  let noName = 0;
  let repeated = 0;
  let over = 0;
  for (const entry of raw) {
    const item = readItem(entry);
    if (item === "no-link") noLink += 1;
    else if (item === "no-name") noName += 1;
    else if (seen.has(item.asin ?? item.url)) repeated += 1;
    else if (items.length >= IMPORT_MAX_ITEMS) over += 1;
    else {
      seen.add(item.asin ?? item.url);
      items.push(item);
    }
  }
  if (!items.length) {
    return {
      ok: false,
      error:
        format === "helper"
          ? "No products with an Amazon link were found in what you pasted. Open the list on Amazon, press the helper again, then Copy, and paste here."
          : "No products were found. Write one product per line, like this: name | product link from Amazon | picture link",
    };
  }
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (over) notes.push(`Only the first ${IMPORT_MAX_ITEMS} products were read. ${n(over, "more was", "more were")} left out: a packing list should be shorter than that.`);
  if (repeated) notes.push(`${n(repeated, "product was", "products were")} in the list twice and counted once.`);
  if (noLink) notes.push(`${n(noLink, "line was", "lines were")} left out because ${noLink === 1 ? "it has" : "they have"} no Amazon product link.`);
  if (noName) notes.push(`${n(noName, "product was", "products were")} left out because ${noName === 1 ? "it has" : "they have"} no name.`);
  return { ok: true, format, items, title, source, notes };
}

/**
 * Reads what was pasted. Two formats: the helper's text (starts with "{"), or
 * one product per line: `name | product link | picture link` (picture optional).
 * Links that are not Amazon's are never kept, and tracking is removed from the rest.
 */
export function parseImport(text: string): ImportResult {
  const raw = (text ?? "").trim();
  if (!raw) return { ok: false, error: "Paste the list first." };
  if (raw.length > MAX_TEXT) return { ok: false, error: "That is too much text for one list. Copy one Amazon list at a time." };

  if (raw.startsWith("{") || raw.startsWith("[")) {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return { ok: false, error: "The pasted text is not complete. Go back to Amazon, press Copy again, and paste all of it here." };
    }
    const list = Array.isArray(data) ? data : data && typeof data === "object" ? (data as { items?: unknown }).items : null;
    if (!Array.isArray(list)) return { ok: false, error: "That text did not come from the “Copy my Amazon list” helper. Press the helper on your Amazon list, then Copy, and paste here." };
    const meta = Array.isArray(data) ? {} : (data as { title?: unknown; source?: unknown });
    const source = typeof meta.source === "string" ? normalizeAmazonUrl(meta.source.split(/[?#]/)[0]) : null;
    return finish("helper", list, cleanListTitle(meta.title), source);
  }

  const entries: unknown[] = [];
  let skipped = 0;
  for (const row of raw.split(/\r?\n/)) {
    if (!row.trim()) continue;
    const parts = row.split(/\s*[|\t]\s*/).map((p) => p.trim());
    const linkAt = parts.findIndex((p) => /^https?:\/\//i.test(p));
    if (linkAt < 1) {
      skipped += 1;
      continue;
    }
    entries.push({ name: parts.slice(0, linkAt).join(" "), url: parts[linkAt], image: parts[linkAt + 1] ?? null });
  }
  return finish("lines", entries, null, null, skipped);
}

/* ---------------------------------------------------------------- matching */
const STOP = new Set(["a", "an", "and", "the", "for", "with", "of", "to", "in", "on", "by", "or", "your", "you", "pack", "pcs", "piece", "pieces", "set", "new", "size"]);

/** The words of a name that carry meaning, in one simple form ("jackets" and "jacket" are the same word). */
export function words(text: string): string[] {
  const out = new Set<string>();
  for (const w of nameKey(text).split(" ")) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.add(w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  }
  return [...out];
}

export type Confidence = "good" | "check" | "none";
export type ProductMatch = {
  /** Index of the pasted item this product is paired with, or null. */
  item: number | null;
  confidence: Confidence;
  /** The product already has a link and the pasted list does not contain that same product: it keeps its link unless staff choose otherwise. */
  keep: boolean;
};

type MatchProduct = { name: string; keywords?: string; amazon_url?: string | null; asin?: string | null };

const GOOD = 0.6;
const POSSIBLE = 0.25;

function score(product: MatchProduct, itemWords: Set<string>): number {
  const nameWords = words(product.name);
  if (!nameWords.length) return 0;
  const extra = words(product.keywords ?? "").filter((w) => !nameWords.includes(w));
  const sharedName = nameWords.filter((w) => itemWords.has(w)).length;
  const sharedExtra = extra.filter((w) => itemWords.has(w)).length;
  if (!sharedName && !sharedExtra) return 0;
  const nameCover = sharedName / nameWords.length;
  return extra.length ? 0.7 * nameCover + 0.3 * (sharedExtra / extra.length) : nameCover;
}

/**
 * Pairs each product of a guide with at most one pasted item, by the words they
 * share (the product's name counts most, its search words help). One pasted item
 * goes to one product only: when two products want it, the closer one gets it and
 * the other takes its next best, or nothing.
 */
export function matchImport(products: MatchProduct[], items: ImportItem[]): ProductMatch[] {
  const out: ProductMatch[] = products.map((p) => ({ item: null, confidence: "none", keep: Boolean(p.amazon_url) }));
  const takenItem = new Set<number>();
  const done = new Set<number>();

  // The same product code is the same product, whatever the names say.
  products.forEach((p, i) => {
    const asin = p.asin ?? asinFromUrl(p.amazon_url);
    if (!asin) return;
    const at = items.findIndex((it, j) => it.asin === asin && !takenItem.has(j));
    if (at === -1) return;
    out[i] = { item: at, confidence: "good", keep: false };
    takenItem.add(at);
    done.add(i);
  });

  const itemWords = items.map((it) => new Set(words(it.name)));
  const pairs: { p: number; i: number; s: number }[] = [];
  products.forEach((p, pi) => {
    if (done.has(pi)) return;
    items.forEach((_, ii) => {
      if (takenItem.has(ii)) return;
      const s = score(p, itemWords[ii]);
      if (s >= POSSIBLE) pairs.push({ p: pi, i: ii, s });
    });
  });
  pairs.sort((a, b) => b.s - a.s || a.p - b.p || a.i - b.i);
  for (const pair of pairs) {
    if (done.has(pair.p) || takenItem.has(pair.i)) continue;
    done.add(pair.p);
    takenItem.add(pair.i);
    out[pair.p] = { item: pair.i, confidence: pair.s >= GOOD ? "good" : "check", keep: out[pair.p].keep };
  }
  return out;
}

/* ---------------------------------------------------------------- filling the form */
/** A product and a part as the admin form holds them while someone is editing. */
export type DraftProduct = { name: string; why: string; priority: "essential" | "recommended" | "optional"; keywords: string; amazon_url: string; image_url: string };
export type DraftSection = { heading: string; body: string; products: DraftProduct[] };

export type ImportChoices = {
  /** One entry per existing product, in reading order: the pasted item to link, "keep" to leave it as it is, or null for no match. */
  matches: (number | "keep" | null)[];
  /** Pasted items to add as new products, with the name the staff member settled on. */
  add: { item: number; name: string }[];
  /** Where the new products go: the index of an existing part, or a new part with this heading. */
  target: number | "new";
  newHeading: string;
};

// An empty part, or a product without a name, is not saved and takes no place.
const named = (sec: DraftSection) => sec.products.filter((p) => p.name.trim()).length;
export const roomIn = (sec: DraftSection) => Math.max(0, MAX_PART_PRODUCTS - named(sec));

/** How many new products still fit in the guide when they start in this part. */
export function importRoom(sections: DraftSection[], target: number | "new"): number {
  const parts = sections.filter((sec, i) => i === target || sec.heading.trim() || sec.body.trim() || sec.products.some((p) => p.name.trim())).length;
  return (typeof target === "number" && sections[target] ? roomIn(sections[target]) : 0) + Math.max(0, MAX_PARTS - parts) * MAX_PART_PRODUCTS;
}

/**
 * The form's parts after an import. Only fills the form: nothing is saved here.
 * A linked product gets the item's link and picture; its name, reason, priority and
 * search words are never touched. New products arrive with an empty reason. What does not
 * fit in one part goes on in new parts right after it: "Camping", "Camping (2)"…
 */
export function applyImport(sections: DraftSection[], items: ImportItem[], choices: ImportChoices): DraftSection[] {
  let flat = 0;
  const next = sections.map((sec) => ({
    ...sec,
    products: sec.products.map((p) => {
      const choice = choices.matches[flat++];
      const item = typeof choice === "number" ? items[choice] : undefined;
      if (!item) return p;
      const sameLink = cleanProductUrl(p.amazon_url) === item.url;
      return { ...p, amazon_url: item.url, image_url: item.image ?? (sameLink ? p.image_url : "") };
    }),
  }));
  const added: DraftProduct[] = choices.add
    .filter((a) => items[a.item])
    .map((a) => ({ name: (a.name.trim() || shortenTitle(items[a.item].name)).slice(0, 120), why: "", priority: "recommended", keywords: "", amazon_url: items[a.item].url, image_url: items[a.item].image ?? "" }));
  if (!added.length) return next;
  const into = typeof choices.target === "number" ? next[choices.target] : undefined;
  const heading = (into?.heading.trim() || choices.newHeading.trim() || "From the Amazon list").slice(0, 120);
  const parts: DraftSection[] = [];
  if (into) parts.push({ ...into, products: [...into.products, ...added.splice(0, roomIn(into))] });
  while (added.length) {
    const nth = parts.length + 1;
    parts.push({ heading: nth === 1 ? heading : `${heading.slice(0, 115)} (${nth})`, body: "", products: added.splice(0, MAX_PART_PRODUCTS) });
  }
  next.splice(into ? (choices.target as number) : next.length, into ? 1 : 0, ...parts);
  return next;
}
