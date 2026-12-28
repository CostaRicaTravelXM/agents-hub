import { describe, expect, it } from "vitest";
import { asinFromUrl, cleanProductUrl, guideSchema, missingWhyMessage, normalizeAmazonImageUrl, parseGuide, productSchema, productsMissingWhy } from "@/lib/hub/essentials";
import { IMPORT_MAX_ITEMS, applyImport, cleanListTitle, importRoom, matchImport, parseImport, shortenTitle, words, type ImportItem } from "@/lib/hub/amazon-import";
import { EXTRACTOR_SOURCE, bookmarkletCode, buildBookmarklet } from "@/lib/hub/amazon-list-bookmarklet";

const base = { name: "Rain jacket", why: "It rains.", priority: "essential" as const };
const IMG = "https://m.media-amazon.com/images/I/71abcDEF._SL300_.jpg";

describe("product link, picture and code", () => {
  it("an old product without the new fields is unchanged", () => {
    const r = productSchema.parse({ ...base, keywords: "rain" });
    expect(r).toEqual({ ...base, keywords: "rain" });
    expect("amazon_url" in r && r.amazon_url !== undefined).toBe(false);
    expect(JSON.parse(JSON.stringify(r))).toEqual({ ...base, keywords: "rain" });
  });

  it("accepts an Amazon product link, an Amazon picture and a product code", () => {
    const r = productSchema.parse({ ...base, amazon_url: " https://www.amazon.com/dp/B0ABCDEFGH ", image_url: IMG, asin: "B0ABCDEFGH" });
    expect(r.amazon_url).toBe("https://www.amazon.com/dp/B0ABCDEFGH");
    expect(r.image_url).toBe(IMG);
    expect(r.asin).toBe("B0ABCDEFGH");
    expect(productSchema.safeParse({ ...base, amazon_url: "https://a.co/d/abc123" }).success).toBe(true);
    for (const ok of ["https://images-na.ssl-images-amazon.com/images/I/x.jpg", "https://images-amazon.com/images/I/x.jpg", "https://ecx.images-amazon.com/images/I/x.jpg", "https://sub.m.media-amazon.com/images/I/x.jpg"]) {
      expect(productSchema.safeParse({ ...base, image_url: ok }).success, ok).toBe(true);
    }
  });

  it("refuses a product link that is not Amazon's, or not https", () => {
    for (const bad of ["https://example.com/dp/B0ABCDEFGH", "http://www.amazon.com/dp/B0ABCDEFGH", "https://www.amazon.com.evil.example/dp/B0ABCDEFGH", "javascript:alert(1)", "", "https://www.amazon.co.uk/dp/B0ABCDEFGH"]) {
      expect(productSchema.safeParse({ ...base, amazon_url: bad }).success, bad).toBe(false);
    }
  });

  it("refuses a picture that is not on an Amazon picture server, or not https", () => {
    for (const bad of [
      "https://example.com/a.jpg",
      "http://m.media-amazon.com/images/I/x.jpg",
      "https://m.media-amazon.com.evil.example/images/I/x.jpg",
      "https://evilm.media-amazon.com/images/I/x.jpg",
      "https://www.amazon.com/images/I/x.jpg",
      "https://m.media-amazon.com/",
      "https://user@m.media-amazon.com/images/I/x.jpg",
      "https://m.media-amazon.com:8443/images/I/x.jpg",
      "data:image/png;base64,AAAA",
      'https://m.media-amazon.com/images/I/x.jpg" onerror="alert(1)',
      "",
    ]) {
      expect(productSchema.safeParse({ ...base, image_url: bad }).success, bad).toBe(false);
      expect(normalizeAmazonImageUrl(bad), bad).toBeNull();
    }
  });

  it("refuses a product code that is not 10 capital letters and numbers", () => {
    for (const bad of ["B0ABC", "b0abcdefgh", "B0ABCDEFGH1", "B0ABCDEF-H", ""]) expect(productSchema.safeParse({ ...base, asin: bad }).success, bad).toBe(false);
  });

  it("reading a stored guide drops one bad field instead of losing the guide", () => {
    const g = parseGuide({ sections: [{ heading: "A", products: [{ ...base, amazon_url: "https://evil.example/x", image_url: "", asin: null }, { ...base, name: "Two", image_url: IMG }] }] });
    expect(g.sections[0].products).toHaveLength(2);
    expect(g.sections[0].products[0].amazon_url).toBeUndefined();
    expect(g.sections[0].products[0].image_url).toBeUndefined();
    expect(g.sections[0].products[1].image_url).toBe(IMG);
  });

  it("finds the product code and removes tracking from a product link", () => {
    expect(asinFromUrl("https://www.amazon.com/Some-Name/dp/b0abcdefgh/ref=sr_1_1?tag=x")).toBe("B0ABCDEFGH");
    expect(asinFromUrl("/gp/product/B0ABCDEFGH?psc=1")).toBe("B0ABCDEFGH");
    expect(asinFromUrl("/gp/aw/d/B0ABCDEFGH")).toBe("B0ABCDEFGH");
    expect(asinFromUrl("https://www.amazon.com/hz/wishlist/ls/2ABC")).toBeNull();
    expect(asinFromUrl("https://www.amazon.com/dp/B0ABCDEFGHIJ")).toBeNull();
    expect(cleanProductUrl("https://www.amazon.com/Some-Name/dp/B0ABCDEFGH/ref=x?tag=aff-20&colid=1&psc=1")).toBe("https://www.amazon.com/dp/B0ABCDEFGH");
    expect(cleanProductUrl("https://a.co/d/abc123")).toBe("https://a.co/d/abc123");
    expect(cleanProductUrl("https://example.com/dp/B0ABCDEFGH")).toBeNull();
  });
});

describe("why it matters", () => {
  it("may be empty in the guide, and the products that miss it are named", () => {
    const g = guideSchema.parse({ sections: [{ heading: "A", products: [{ name: "One", why: "", priority: "recommended" }, { name: "Two", priority: "recommended" }, base] }] });
    expect(productsMissingWhy(g)).toEqual(["One", "Two"]);
    expect(missingWhyMessage(["One"])).toContain("“One” has no “Why it matters” sentence");
    expect(missingWhyMessage(["One", "Two"])).toContain("2 products");
    expect(missingWhyMessage(["One", "Two"])).toContain("“One”, “Two”");
    expect(missingWhyMessage(Array.from({ length: 9 }, (_, i) => `P${i}`))).toContain("and 3 more");
    expect(productsMissingWhy(guideSchema.parse({ sections: [{ heading: "A", products: [base] }] }))).toEqual([]);
  });
});

describe("reading a pasted list", () => {
  const helper = (items: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ v: 1, source: "https://www.amazon.com/hz/wishlist/ls/2ABC", title: "Amazon.com: Rain kit", items, ...extra });

  it("reads the helper's text", () => {
    const r = parseImport(helper([{ asin: "B0ABCDEFGH", name: "  Frogg  Toggs\nPoncho ", url: "https://www.amazon.com/dp/B0ABCDEFGH", image: IMG }]));
    expect(r).toEqual({
      ok: true,
      format: "helper",
      title: "Rain kit",
      source: "https://www.amazon.com/hz/wishlist/ls/2ABC",
      notes: [],
      items: [{ asin: "B0ABCDEFGH", name: "Frogg Toggs Poncho", url: "https://www.amazon.com/dp/B0ABCDEFGH", image: IMG }],
    });
  });

  it("strips tracking, drops pictures and sources that are not Amazon's, and counts repeats once", () => {
    const r = parseImport(
      helper(
        [
          { name: "One", url: "https://www.amazon.com/One/dp/B000000001/ref=x?tag=spy-20&colid=9", image: "https://evil.example/a.jpg" },
          { name: "One again", url: "https://www.amazon.com/gp/product/B000000001?psc=1" },
          { asin: "B000000002", name: "Two", url: "https://evil.example/dp/B000000002" },
          { name: "Three", url: "https://evil.example/x" },
          { name: "", url: "https://a.co/d/short" },
          "junk",
          null,
        ],
        { source: "https://evil.example/list?x=1" },
      ),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.items).toEqual([
      { asin: "B000000001", name: "One", url: "https://www.amazon.com/dp/B000000001", image: null },
      { asin: "B000000002", name: "Two", url: "https://www.amazon.com/dp/B000000002", image: null },
    ]);
    expect(r.source).toBeNull();
    expect(r.notes.join(" ")).toContain("1 product was in the list twice");
    expect(r.notes.join(" ")).toContain("3 lines were left out");
    expect(r.notes.join(" ")).toContain("1 product was left out because it has no name");
    expect(JSON.stringify(r)).not.toContain("evil.example");
    expect(JSON.stringify(r)).not.toContain("spy-20");
  });

  it("stops at 100 products and says so", () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ name: `Product ${i}`, url: `https://www.amazon.com/dp/B${String(i).padStart(9, "0")}` }));
    const r = parseImport(helper(many));
    if (!r.ok) throw new Error(r.error);
    expect(r.items).toHaveLength(IMPORT_MAX_ITEMS);
    expect(r.notes[0]).toContain("Only the first 100 products were read. 30 more were left out");
  });

  it("reads one product per line, picture optional", () => {
    const r = parseImport(
      ["Rain poncho | https://www.amazon.com/dp/B000000001?tag=x | " + IMG, "", "Dry bag|https://a.co/d/abc", "Sandals\thttps://www.amazon.com/gp/product/B000000003\thttps://example.com/no.jpg", "just some words", "Bad shop | https://example.com/p"].join("\r\n"),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.format).toBe("lines");
    expect(r.title).toBeNull();
    expect(r.items).toEqual([
      { asin: "B000000001", name: "Rain poncho", url: "https://www.amazon.com/dp/B000000001", image: IMG },
      { asin: null, name: "Dry bag", url: "https://a.co/d/abc", image: null },
      { asin: "B000000003", name: "Sandals", url: "https://www.amazon.com/dp/B000000003", image: null },
    ]);
    expect(r.notes.join(" ")).toContain("2 lines were left out");
  });

  it("answers junk in plain words", () => {
    for (const junk of ["", "   ", "hello there", "{not json", '{"v":1}', '{"items":"no"}', "[]", '{"items":[]}', "<script>alert(1)</script>", "https://www.amazon.com/dp/B000000001"]) {
      const r = parseImport(junk);
      expect(r.ok, junk).toBe(false);
      if (!r.ok) expect(r.error.length, junk).toBeGreaterThan(10);
    }
    expect(parseImport("x".repeat(500_000)).ok).toBe(false);
  });

  it("cleans the list's title", () => {
    expect(cleanListTitle("Amazon.com: Costa Rica rain kit")).toBe("Costa Rica rain kit");
    expect(cleanListTitle("Costa Rica rain kit - Amazon.com")).toBe("Costa Rica rain kit");
    expect(cleanListTitle("Amazon.com")).toBeNull();
    expect(cleanListTitle("Amazon.com : Your Lists")).toBeNull();
    expect(cleanListTitle(42)).toBeNull();
  });
});

describe("shortening an Amazon title", () => {
  it("leaves a short name alone", () => {
    expect(shortenTitle("  Dry   bag 10L ")).toBe("Dry bag 10L");
  });
  it("cuts at the first comma, dash, pipe or bracket after about 40 characters", () => {
    expect(shortenTitle("Frogg Toggs Ultra-Lite2 Waterproof Breathable Rain Poncho, Adult, One Size, Khaki")).toBe("Frogg Toggs Ultra-Lite2 Waterproof Breathable Rain Poncho");
    expect(shortenTitle("Sea to Summit Lightweight Dry Bag for Kayaking (10 Liter) - Blue")).toBe("Sea to Summit Lightweight Dry Bag for Kayaking");
    expect(shortenTitle("Anker, the Power Bank with a Very Long Name | 10000mAh Portable Charger")).toBe("Anker, the Power Bank with a Very Long Name");
  });
  it("never runs past about 70 characters, and ends on a whole word", () => {
    const s = shortenTitle("Extremely long product title without any punctuation that keeps going and going for a very long time indeed");
    expect(s.length).toBeLessThanOrEqual(70);
    expect(s).toBe("Extremely long product title without any punctuation that keeps going");
    expect(shortenTitle("A".repeat(200)).length).toBe(70);
  });
});

describe("pairing the guide's products with the pasted list", () => {
  const item = (name: string, n: number): ImportItem => ({ asin: `B00000000${n}`, name, url: `https://www.amazon.com/dp/B00000000${n}`, image: null });

  it("treats plurals as the same word and ignores filler words", () => {
    expect(words("The Rain Jackets for Hiking")).toEqual(["rain", "jacket", "hiking"]);
  });

  it("an exact name is a good match", () => {
    const m = matchImport([{ name: "Rain poncho" }], [item("Dry bag 10L", 1), item("Rain Poncho", 2)]);
    expect(m).toEqual([{ item: 1, confidence: "good", keep: false }]);
  });

  it("a partial match is marked to be checked, and search words help", () => {
    const m = matchImport(
      [{ name: "Rain poncho with backpack coverage", keywords: "rain poncho backpack cover reusable" }, { name: "Quick-dry towel", keywords: "microfiber travel towel" }],
      [item("Frogg Toggs Ultra-Lite2 Rain Poncho, Adult", 1), item("Rainleaf Microfiber Towel Perfect Travel & Sports", 2)],
    );
    expect(m[0]).toEqual({ item: 0, confidence: "check", keep: false });
    expect(m[1].item).toBe(1);
    expect(m[1].confidence).toBe("check");
  });

  it("nothing in common is no match", () => {
    expect(matchImport([{ name: "Reef-safe sunscreen" }], [item("USB-C charging cable", 1)])).toEqual([{ item: null, confidence: "none", keep: false }]);
    expect(matchImport([{ name: "Sunscreen" }], [])).toEqual([{ item: null, confidence: "none", keep: false }]);
  });

  it("two products that want one item: the closer one gets it, the other takes its next best or nothing", () => {
    const m = matchImport([{ name: "Dry bag" }, { name: "Waterproof dry bag 10L" }], [item("Waterproof Dry Bag 10L Roll Top", 1)]);
    expect(m[0].item).toBe(0);
    expect(m[1].item).toBeNull();
    const m2 = matchImport([{ name: "Waterproof phone pouch" }, { name: "Waterproof dry bag" }], [item("Waterproof Dry Bag", 1), item("Waterproof Pouch for Phone", 2)]);
    expect(m2.map((x) => x.item)).toEqual([1, 0]);
  });

  it("the same product code wins over names, and a product with another link keeps it", () => {
    const m = matchImport(
      [
        { name: "Old name entirely", amazon_url: "https://www.amazon.com/dp/B000000002" },
        { name: "Dry bag", amazon_url: "https://www.amazon.com/dp/B0ZZZZZZZZ" },
      ],
      [item("Dry bag", 1), item("Something else", 2)],
    );
    expect(m[0]).toEqual({ item: 1, confidence: "good", keep: false });
    expect(m[1]).toEqual({ item: 0, confidence: "good", keep: true });
  });
});

describe("filling the form", () => {
  const items = Array.from({ length: 45 }, (_, i): ImportItem => ({ asin: null, name: `Thing ${i}`, url: `https://www.amazon.com/dp/B0000000${10 + i}`, image: null }));
  const add = items.map((it, i) => ({ item: i, name: it.name }));
  const part = (heading: string, n: number) => ({ heading, body: "", products: Array.from({ length: n }, (_, i) => ({ name: `${heading} ${i}`, why: "", priority: "recommended" as const, keywords: "", amazon_url: "", image_url: "" })) });
  const shape = (parts: { heading: string; products: unknown[] }[]) => parts.map((p) => [p.heading, p.products.length]);

  it("splits a long list into parts of 20, in order", () => {
    const next = applyImport([part("Clothes", 2)], items, { matches: [], add, target: "new", newHeading: "Camping" });
    expect(shape(next)).toEqual([["Clothes", 2], ["Camping", 20], ["Camping (2)", 20], ["Camping (3)", 5]]);
    expect(next.slice(1).flatMap((p) => p.products.map((x) => x.name))).toEqual(items.map((it) => it.name));
    expect(guideSchema.safeParse({ sections: next.map((p) => ({ ...p, products: p.products.map((x) => ({ ...x, why: "w", amazon_url: undefined, image_url: undefined })) })) }).success).toBe(true);
  });

  it("fills the chosen part first and goes on right after it", () => {
    const next = applyImport([part("Clothes", 15), part("Last", 1)], items, { matches: [], add, target: 0, newHeading: "" });
    expect(shape(next)).toEqual([["Clothes", 20], ["Clothes (2)", 20], ["Clothes (3)", 20], ["Last", 1]]);
  });

  it("knows how many more a guide can hold", () => {
    expect(importRoom([], "new")).toBe(160);
    expect(importRoom([part("", 0)], "new")).toBe(160);
    expect(importRoom([part("Clothes", 15), part("Last", 1)], 0)).toBe(125);
    expect(importRoom(Array.from({ length: 8 }, () => part("Full", 20)), "new")).toBe(0);
  });
});

describe("the helper's code", () => {
  it("is a bookmark address of a workable size that sends nothing", () => {
    const url = buildBookmarklet();
    expect(url.startsWith("javascript:")).toBe(true);
    expect(url.length).toBeLessThan(16_000);
    const code = decodeURIComponent(url.slice("javascript:".length));
    expect(() => new Function(code)).not.toThrow();
    expect(() => new Function(`return (${EXTRACTOR_SOURCE})`)).not.toThrow();
    for (const banned of ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "new Image", "createElement(\"script\")", "innerHTML", ".src =", "postMessage"]) {
      expect(bookmarkletCode().includes(banned), banned).toBe(false);
    }
  });
});
