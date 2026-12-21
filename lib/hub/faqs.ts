/**
 * FAQs: the pure parts. How an answer's plain text becomes paragraphs and
 * lists, how a search narrows the questions, and how "move up / move down"
 * changes an order. The page, Admin and the tests all use the same functions.
 */

export type FaqCategory = { id: string; slug: string; name: string; note: string | null; sort_order: number };
export type FaqItem = { id: string; category_id: string; question: string; answer: string; sort_order: number; created_at?: string };

/* ---------------------------------------------------------------- answers */

export type Inline = { type: "text"; text: string } | { type: "link"; href: string; text: string };
export type AnswerBlock = { type: "paragraph"; content: Inline[] } | { type: "list"; items: Inline[][] };

const URL_RE = /https?:\/\/[^\s<>"']+/g;

/** Text with its web addresses picked out. Only http and https become links. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    // A full stop or comma after an address belongs to the sentence, not the link.
    const href = m[0].replace(/[.,;:!?)\]]+$/, "");
    if (!/^https?:\/\/[^/]+\.[^/]+/.test(href)) continue;
    const start = m.index;
    if (start > last) out.push({ type: "text", text: text.slice(last, start) });
    out.push({ type: "link", href, text: href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") });
    last = start + href.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

const BULLET = /^[-*•](?:\s+(.*))?$/;

/**
 * An answer as blocks: a blank line starts a new paragraph, and a line that
 * starts with "- " is a list item. Nothing else is interpreted, so whatever
 * the team types is shown as text and never as HTML.
 */
export function parseAnswer(answer: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", content: parseInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) blocks.push({ type: "list", items: list.map(parseInline) });
    list = [];
  };
  for (const raw of answer.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      flushParagraph();
      if (bullet[1]?.trim()) list.push(bullet[1].trim());
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

/** The answer as plain text for the clipboard: paragraphs apart, list items with a bullet. */
export function answerToPlainText(answer: string): string {
  return parseAnswer(answer)
    .map((b) => {
      const plain = (parts: Inline[]) => parts.map((p) => (p.type === "link" ? p.href : p.text)).join("");
      return b.type === "paragraph" ? plain(b.content) : b.items.map((i) => `• ${plain(i)}`).join("\n");
    })
    .join("\n\n");
}

/* ---------------------------------------------------------------- search */

/** Lower case, accents removed, punctuation as spaces: "Jiménez" matches "jimenez". */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when every word typed appears in the question or its answer. An empty search matches everything. */
export function matchesFaq(faq: Pick<FaqItem, "question" | "answer">, query: string): boolean {
  const words = normalizeText(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const haystack = normalizeText(`${faq.question} ${faq.answer}`);
  return words.every((w) => haystack.includes(w));
}

export type FaqSection<T extends FaqItem = FaqItem> = { category: FaqCategory; note: string | null; faqs: T[] };

/**
 * What the page shows: categories in the team's order, each with its questions
 * in order, narrowed to one category (or "all") and to a search. Categories
 * left with no questions are dropped. A note two categories share is shown
 * once, on the first of them.
 */
export function faqSections<T extends FaqItem>(categories: FaqCategory[], faqs: T[], opts: { category?: string | null; query?: string } = {}): FaqSection<T>[] {
  const wanted = opts.category && opts.category !== "all" ? opts.category : null;
  const seenNotes = new Set<string>();
  const sections: FaqSection<T>[] = [];
  for (const category of sortByOrder(categories)) {
    if (wanted && category.slug !== wanted) continue;
    const own = sortByOrder(faqs.filter((f) => f.category_id === category.id && matchesFaq(f, opts.query ?? "")));
    if (!own.length) continue;
    const note = category.note?.trim() || null;
    const repeated = note ? seenNotes.has(note) : false;
    if (note) seenNotes.add(note);
    sections.push({ category, note: repeated ? null : note, faqs: own });
  }
  return sections;
}

/** How many questions each category holds, plus the total under "all". Categories without questions are left out. */
export function faqCounts(categories: FaqCategory[], faqs: FaqItem[]): { slug: string; name: string; count: number }[] {
  const rows = sortByOrder(categories)
    .map((c) => ({ slug: c.slug, name: c.name, count: faqs.filter((f) => f.category_id === c.id).length }))
    .filter((c) => c.count > 0);
  return rows;
}

/* ---------------------------------------------------------------- order */

/** By sort_order, then oldest first, then id, so the order never flickers between two equal rows. */
export function sortByOrder<T extends { id: string; sort_order: number; created_at?: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order || (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
}

/**
 * The list of ids after moving one a step up or down. Returns null when the id
 * is not in the list or is already at that end, so the caller saves nothing.
 */
export function moveInOrder(ids: string[], id: string, direction: "up" | "down"): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
