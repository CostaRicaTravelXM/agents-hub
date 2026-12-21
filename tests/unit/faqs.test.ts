import { describe, expect, it } from "vitest";
import { answerToPlainText, faqCounts, faqSections, matchesFaq, moveInOrder, normalizeText, parseAnswer, parseInline, sortByOrder, type FaqCategory, type FaqItem } from "@/lib/hub/faqs";

const NOTE = "Rules change. Check https://travel.state.gov before each departure.";
const categories: FaqCategory[] = [
  { id: "c-ins", slug: "travel-insurance", name: "Travel insurance", note: NOTE, sort_order: 2 },
  { id: "c-agents", slug: "for-agents", name: "For agents", note: null, sort_order: 0 },
  { id: "c-pack", slug: "packing", name: "Packing", note: NOTE, sort_order: 1 },
  { id: "c-empty", slug: "payments", name: "Payments", note: "Nothing here yet", sort_order: 3 },
];
const faq = (id: string, category_id: string, sort_order: number, question: string, answer: string): FaqItem => ({ id, category_id, sort_order, question, answer, created_at: "2026-12-21T00:00:00Z" });
const faqs: FaqItem[] = [
  faq("i1", "c-ins", 0, "Is travel insurance required to enter Costa Rica?", "No. It is still strongly recommended."),
  faq("p2", "c-pack", 1, "Do clients need rain gear?", "Yes, in every season. A lightweight packable rain jacket is enough."),
  faq("p1", "c-pack", 0, "Which documents should clients carry?", "- A passport book\n- Proof of a return or onward flight\n- Copies of the insurance policy"),
  faq("a1", "c-agents", 0, "What commission does TravelXM pay?", "TravelXM pays a 15% commission on the total sale amount."),
  faq("p3", "c-pack", 2, "Are there luggage limits?", "Yes. Flights to Puerto Jiménez have stricter limits."),
];

describe("parseAnswer", () => {
  it("turns blank lines into paragraphs and dash lines into a list", () => {
    const blocks = parseAnswer("- One\n- Two\n\nAs a rough guide,\nit costs 4% to 8%.\r\n\r\nLast words.");
    expect(blocks).toEqual([
      { type: "list", items: [[{ type: "text", text: "One" }], [{ type: "text", text: "Two" }]] },
      { type: "paragraph", content: [{ type: "text", text: "As a rough guide, it costs 4% to 8%." }] },
      { type: "paragraph", content: [{ type: "text", text: "Last words." }] },
    ]);
  });

  it("ends a paragraph when a list starts, and a list when text follows", () => {
    expect(parseAnswer("Bring:\n- Hat\n* Sunscreen\nThat is all.").map((b) => b.type)).toEqual(["paragraph", "list", "paragraph"]);
  });

  it("keeps HTML and markdown as the text that was typed", () => {
    const [block] = parseAnswer('<img src=x onerror="alert(1)"> **bold** [x](javascript:alert(1))');
    expect(block).toEqual({ type: "paragraph", content: [{ type: "text", text: '<img src=x onerror="alert(1)"> **bold** [x](javascript:alert(1))' }] });
  });

  it("gives nothing for an empty answer and skips empty bullets", () => {
    expect(parseAnswer("  \n\n ")).toEqual([]);
    expect(parseAnswer("- \n- Real")).toEqual([{ type: "list", items: [[{ type: "text", text: "Real" }]] }]);
  });

  it("does not read a hyphenated word or a negative number as a bullet", () => {
    expect(parseAnswer("-5 degrees is rare\nquick-dry shirts")[0].type).toBe("paragraph");
  });
});

describe("parseInline", () => {
  it("links http and https addresses only, and leaves the sentence's full stop outside", () => {
    expect(parseInline("Check https://travel.state.gov. Then go.")).toEqual([
      { type: "text", text: "Check " },
      { type: "link", href: "https://travel.state.gov", text: "travel.state.gov" },
      { type: "text", text: ". Then go." },
    ]);
    expect(parseInline("See (http://www.example.com/a?b=1).")[1]).toEqual({ type: "link", href: "http://www.example.com/a?b=1", text: "example.com/a?b=1" });
  });

  it("never links javascript:, data: or a bare word", () => {
    for (const text of ["javascript:alert(1)", "data:text/html,<b>x</b>", "travel.state.gov", "https://", "https://localhost"]) {
      expect(parseInline(text).every((p) => p.type === "text")).toBe(true);
    }
  });
});

describe("answerToPlainText", () => {
  it("is what an advisor pastes into an email", () => {
    expect(answerToPlainText("- One\n- Two, see https://travel.state.gov\n\nA closing line.")).toBe("• One\n• Two, see https://travel.state.gov\n\nA closing line.");
  });
});

describe("search", () => {
  it("ignores case, accents and punctuation", () => {
    expect(normalizeText("  Puerto Jiménez — “Osa”! ")).toBe("puerto jimenez osa");
    expect(matchesFaq(faqs[4], "JIMENEZ")).toBe(true);
    expect(matchesFaq(faqs[4], "jiménez")).toBe(true);
  });

  it("looks in the question and in the answer, and needs every word", () => {
    expect(matchesFaq(faqs[1], "rain")).toBe(true);
    expect(matchesFaq(faqs[1], "jacket")).toBe(true);
    expect(matchesFaq(faqs[1], "rain jacket")).toBe(true);
    expect(matchesFaq(faqs[1], "rain passport")).toBe(false);
    expect(matchesFaq(faqs[3], "15%")).toBe(true);
  });

  it("matches everything when nothing is typed", () => {
    expect(matchesFaq(faqs[0], "")).toBe(true);
    expect(matchesFaq(faqs[0], "  ?! ")).toBe(true);
  });
});

describe("faqSections", () => {
  it("orders categories and their questions, and drops empty categories", () => {
    const sections = faqSections(categories, faqs);
    expect(sections.map((s) => s.category.slug)).toEqual(["for-agents", "packing", "travel-insurance"]);
    expect(sections[1].faqs.map((f) => f.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("shows a note two categories share once, and again when one is opened alone", () => {
    expect(faqSections(categories, faqs).map((s) => s.note)).toEqual([null, NOTE, null]);
    expect(faqSections(categories, faqs, { category: "travel-insurance" }).map((s) => s.note)).toEqual([NOTE]);
  });

  it("narrows to a category and to a search", () => {
    expect(faqSections(categories, faqs, { category: "packing" }).flatMap((s) => s.faqs.map((f) => f.id))).toEqual(["p1", "p2", "p3"]);
    expect(faqSections(categories, faqs, { query: "insurance" }).flatMap((s) => s.faqs.map((f) => f.id))).toEqual(["p1", "i1"]);
    expect(faqSections(categories, faqs, { category: "packing", query: "commission" })).toEqual([]);
    expect(faqSections(categories, faqs, { category: "all", query: "commission" })).toHaveLength(1);
  });

  it("treats an unknown category as having nothing", () => {
    expect(faqSections(categories, faqs, { category: "nope" })).toEqual([]);
  });
});

describe("faqCounts", () => {
  it("lists only categories that have questions, in order", () => {
    expect(faqCounts(categories, faqs)).toEqual([
      { slug: "for-agents", name: "For agents", count: 1 },
      { slug: "packing", name: "Packing", count: 3 },
      { slug: "travel-insurance", name: "Travel insurance", count: 1 },
    ]);
  });
});

describe("order", () => {
  it("sorts by sort_order, then age, then id, without changing the input", () => {
    const rows = [
      { id: "b", sort_order: 1, created_at: "2026-01-02" },
      { id: "c", sort_order: 0, created_at: "2026-01-03" },
      { id: "a", sort_order: 1, created_at: "2026-01-02" },
      { id: "d", sort_order: 1, created_at: "2026-01-01" },
    ];
    expect(sortByOrder(rows).map((r) => r.id)).toEqual(["c", "d", "a", "b"]);
    expect(rows[0].id).toBe("b");
  });

  it("moves one step and refuses to move past either end", () => {
    const ids = ["a", "b", "c"];
    expect(moveInOrder(ids, "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveInOrder(ids, "b", "down")).toEqual(["a", "c", "b"]);
    expect(moveInOrder(ids, "a", "up")).toBeNull();
    expect(moveInOrder(ids, "c", "down")).toBeNull();
    expect(moveInOrder(ids, "zzz", "up")).toBeNull();
    expect(ids).toEqual(["a", "b", "c"]);
  });
});
