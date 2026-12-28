import { describe, expect, it } from "vitest";
import {
  COMMISSION_DISCLOSURE,
  LAYERS,
  amazonUrlField,
  buildShareMessage,
  commissionDisclosureOn,
  guideSchema,
  isAmazonUrl,
  matchLinks,
  nameKey,
  normalizeAmazonUrl,
  parseGuide,
  productCount,
  productCountLabel,
} from "@/lib/hub/essentials";
import { collections } from "../../scripts/travel-essentials-content.mts";

describe("Amazon link validation", () => {
  it("accepts Amazon's own addresses", () => {
    for (const url of [
      "https://www.amazon.com/hz/wishlist/ls/2ABCDEF123?ref_=wl_share",
      "https://amazon.com/shop/travelxm/list/ABC",
      "https://a.co/d/abc123",
      "https://amzn.to/3xYz",
      "  https://www.amazon.com/registries/custom/XYZ/guest-view  ",
    ]) {
      expect(isAmazonUrl(url), url).toBe(true);
    }
    expect(normalizeAmazonUrl("  https://A.CO/d/abc123 ")).toBe("https://a.co/d/abc123");
  });

  it("refuses everything else", () => {
    for (const url of [
      "",
      null,
      undefined,
      "amazon.com/list",
      "www.amazon.com/hz/wishlist/ls/1",
      "http://www.amazon.com/hz/wishlist/ls/1",
      "https://www.amazon.com",
      "https://www.amazon.com/",
      "https://www.amazon.co.uk/hz/wishlist/ls/1",
      "https://smile.amazon.com/hz/wishlist/ls/1",
      "https://www.amazon.com.evil.example/hz/wishlist/ls/1",
      "https://evil.example/www.amazon.com/list",
      "https://evil.example/?next=https://www.amazon.com/list",
      "https://www.amazon.com@evil.example/list",
      "https://user:pass@www.amazon.com/list",
      "https://www.amazon.com:8443/list",
      "https://xa.co/d/abc",
      "https://a.co.evil.example/d/abc",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://www.amazon.com/list one",
      "https://www.amazon.com/list\nhttps://evil.example",
      `https://www.amazon.com/${"a".repeat(1000)}`,
    ]) {
      expect(isAmazonUrl(url), String(url)).toBe(false);
    }
  });

  it("the form field turns an empty link into null and reports a wrong one", () => {
    expect(amazonUrlField.parse("")).toBeNull();
    expect(amazonUrlField.parse("   ")).toBeNull();
    expect(amazonUrlField.parse(null)).toBeNull();
    expect(amazonUrlField.parse(undefined)).toBeNull();
    expect(amazonUrlField.parse(" https://a.co/d/abc ")).toBe("https://a.co/d/abc");
    const bad = amazonUrlField.safeParse("https://example.com/list");
    expect(bad.success).toBe(false);
    if (!bad.success) expect(bad.error.issues[0].message).toMatch(/not an Amazon link/);
  });

  it("the database check accepts and refuses the same addresses", () => {
    // The pattern from 20261221000002_hub_travel_essentials.sql, in JavaScript's spelling.
    const db = /^https:\/\/(www\.amazon\.com|amazon\.com|a\.co|amzn\.to)\/[^\s]+$/;
    for (const ok of ["https://www.amazon.com/hz/wishlist/ls/2ABC", "https://a.co/d/abc123", "https://amzn.to/3xYz"]) {
      expect(db.test(normalizeAmazonUrl(ok)!), ok).toBe(true);
    }
    for (const bad of ["http://www.amazon.com/x", "https://www.amazon.com.evil.example/x", "https://www.amazon.com/", "https://www.amazon.com@evil.example/x"]) {
      expect(db.test(bad), bad).toBe(false);
      expect(isAmazonUrl(bad), bad).toBe(false);
    }
  });
});

describe("the message an advisor sends", () => {
  const url = "https://www.amazon.com/hz/wishlist/ls/2ABC";
  it("names the list, describes it and ends with the link on its own line", () => {
    const text = buildShareMessage({ title: "Tropical Weather Ready", description: "Light, quick-dry gear for heat, humidity and sudden showers.", url });
    expect(text).toContain("Tropical Weather Ready: Light, quick-dry gear for heat, humidity and sudden showers.");
    expect(text).toContain(`See the list on Amazon: ${url}`);
    expect(text.split(url)).toHaveLength(2);
    expect(text).not.toContain(COMMISSION_DISCLOSURE);
    expect(text).not.toMatch(/<[a-z]/i);
  });
  it("adds a full stop to a description without one, and copes with none", () => {
    expect(buildShareMessage({ title: "Surf Kit", description: "Gear for long sessions", url })).toContain("Surf Kit: Gear for long sessions.\n");
    expect(buildShareMessage({ title: "Surf Kit", description: "  ", url })).toContain("\nSurf Kit.\n");
    expect(buildShareMessage({ title: "Surf Kit", url })).toContain("\nSurf Kit.\n");
  });
  it("carries the disclosure only when asked", () => {
    expect(buildShareMessage({ title: "Surf Kit", url, disclosure: true }).endsWith(COMMISSION_DISCLOSURE)).toBe(true);
  });
  it("the disclosure is off unless the setting says on", () => {
    for (const off of [undefined, "", "0", "false", "off", "no", "maybe"]) expect(commissionDisclosureOn(off ?? ""), String(off)).toBe(false);
    for (const on of ["1", "true", "TRUE", "on", "yes", " true "]) expect(commissionDisclosureOn(on), on).toBe(true);
  });
});

describe("guide shape", () => {
  it("an unreadable guide becomes an empty one", () => {
    for (const bad of [null, undefined, "text", 7, [], { sections: "no" }, { sections: [{ heading: "" }] }, { sections: [{ heading: "A", products: [{ name: "x", why: "y", priority: "urgent" }] }] }]) {
      const g = parseGuide(bad);
      expect(productCount(g)).toBe(0);
      expect(g.sections).toEqual([]);
    }
  });
  it("counts products across sections", () => {
    const g = parseGuide({ sections: [{ heading: "A", products: [{ name: "x", why: "y", priority: "essential" }] }, { heading: "B", products: [{ name: "z", why: "w", priority: "optional" }] }] });
    expect(productCount(g)).toBe(2);
    expect(g.sections.flatMap((s) => s.products).map((p) => p.name)).toEqual(["x", "z"]);
    expect(g.sections[0].products[0].keywords).toBe("");
    expect(productCountLabel(1)).toBe("1 product");
    expect(productCountLabel(8)).toBe("8 products");
  });
  it("refuses a pair that is not a slug", () => {
    expect(guideSchema.safeParse({ pairs: ["Tropical Weather Ready"] }).success).toBe(false);
    expect(guideSchema.safeParse({ pairs: ["tropical-weather-ready"] }).success).toBe(true);
  });
});

describe("matching collected links to collections by name", () => {
  const cols = [
    { slug: "tropical-weather-ready", title: "Tropical Weather Ready" },
    { slug: "trail-ready-hiking-trekking", title: "Trail Ready: Hiking & Trekking" },
    { slug: "san-jose-central-valley-explorer", title: "San José & Central Valley Explorer" },
  ];
  it("matches by title whatever the case, accents, ampersands and spacing", () => {
    const r = matchLinks(
      [
        { name: "  tropical weather READY ", url: "https://a.co/d/1" },
        { name: "Trail Ready", url: "https://www.amazon.com/hz/wishlist/ls/2" },
        { name: "San Jose and Central Valley Explorer", url: "https://amzn.to/3" },
      ],
      cols,
    );
    expect(r.unmatched).toEqual([]);
    expect(r.matched.map((m) => [m.slug, m.url])).toEqual([
      ["tropical-weather-ready", "https://a.co/d/1"],
      ["trail-ready-hiking-trekking", "https://www.amazon.com/hz/wishlist/ls/2"],
      ["san-jose-central-valley-explorer", "https://amzn.to/3"],
    ]);
  });
  it("reports what it cannot place and never guesses", () => {
    const r = matchLinks(
      [
        { name: "Tropical", url: "https://a.co/d/1" },
        { name: "Tropical Weather Ready", url: "https://example.com/list" },
        { name: "Trail Ready: Hiking & Trekking", url: "" },
        { name: "Tropical Weather Ready", url: "https://a.co/d/4" },
        { name: "tropical weather ready", url: "https://a.co/d/5" },
        { url: "https://a.co/d/6" },
        "nonsense",
      ],
      cols,
    );
    expect(r.matched).toEqual([{ slug: "tropical-weather-ready", title: "Tropical Weather Ready", url: "https://a.co/d/4", from: "Tropical Weather Ready" }]);
    expect(r.unmatched.map((u) => u.reason)).toEqual([
      "No collection has this name.",
      "The link is not an Amazon address.",
      "The entry has no link.",
      "Another entry already gave this collection a link.",
      "The entry has no name.",
      "The entry has no name.",
    ]);
  });
  it("copes with a file that is not a list", () => {
    expect(matchLinks({}, cols)).toEqual({ matched: [], unmatched: [] });
    expect(matchLinks([], cols)).toEqual({ matched: [], unmatched: [] });
  });
  it("nameKey", () => {
    expect(nameKey("Wings & Wildlife: Birdwatching & Photography")).toBe("wings and wildlife birdwatching and photography");
  });
});

describe("the 22 seeded collections", () => {
  const guides = collections.map((c) => ({ c, guide: guideSchema.parse(c.guide) }));

  it("are 22 in three layers: 5 general, 8 by region, 9 by activity", () => {
    expect(collections).toHaveLength(22);
    expect(LAYERS.map((l) => collections.filter((c) => c.layer === l).length)).toEqual([5, 8, 9]);
    expect(new Set(collections.map((c) => c.slug)).size).toBe(22);
    for (const c of collections) expect(c.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("hold the product counts of the strategy document", () => {
    const counts = Object.fromEntries(guides.map(({ c, guide }) => [c.slug, productCount(guide)]));
    expect(counts).toEqual({
      "pura-vida-travel-essentials": 9,
      "tropical-weather-ready": 9,
      "coastal-days-beach-kit": 8,
      "healthy-traveler-care-kit": 9,
      "connected-traveler-gadgets": 8,
      "guanacaste-sun-surf-coast": 8,
      "arenal-volcano-hot-springs": 8,
      "monteverde-cloud-forest": 8,
      "manuel-antonio-coast-park": 8,
      "tortuguero-canals-turtles": 8,
      "caribbean-pura-vida": 8,
      "osa-wild": 8,
      "san-jose-central-valley-explorer": 8,
      "trail-ready-hiking-trekking": 8,
      "fly-through-the-canopy-ziplining": 8,
      "rapids-ready-whitewater-rafting": 8,
      "pura-vida-surf-kit": 8,
      "under-the-surface-snorkeling": 8,
      "wings-wildlife-birdwatching-photography": 10,
      "into-the-rainforest-jungle-adventures": 8,
      "slow-days-beach-relaxation": 8,
      "wild-nights-camping": 8,
    });
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(181);
  });

  it("put each product in one collection only", () => {
    const seen = new Map<string, string>();
    for (const { c, guide } of guides) {
      for (const p of guide.sections.flatMap((s) => s.products)) {
        const key = nameKey(p.name);
        expect(seen.get(key), `${p.name} is in ${seen.get(key)} and ${c.slug}`).toBeUndefined();
        seen.set(key, c.slug);
      }
    }
  });

  it("every product has a reason, a priority and search words; every guide has a setting and a card line", () => {
    for (const { c, guide } of guides) {
      expect(guide.setting.length, c.slug).toBeGreaterThanOrEqual(1);
      expect(guide.sections.length, c.slug).toBeGreaterThanOrEqual(2);
      expect(c.description.length, c.slug).toBeLessThanOrEqual(80);
      expect(c.intro.length, c.slug).toBeLessThanOrEqual(400);
      for (const s of guide.sections) expect(s.products.length, `${c.slug} / ${s.heading}`).toBeGreaterThanOrEqual(1);
      for (const p of guide.sections.flatMap((s) => s.products)) {
        expect(p.why.length, p.name).toBeGreaterThan(10);
        expect(p.keywords.length, p.name).toBeGreaterThan(3);
      }
    }
  });

  it("pairs point at real collections, never at themselves", () => {
    const slugs = new Set(collections.map((c) => c.slug));
    for (const { c, guide } of guides) {
      expect(guide.pairs.length, c.slug).toBeGreaterThanOrEqual(2);
      for (const pair of guide.pairs) {
        expect(slugs.has(pair), `${c.slug} -> ${pair}`).toBe(true);
        expect(pair).not.toBe(c.slug);
      }
    }
  });

  it("every regional collection points to Tropical Weather Ready", () => {
    for (const { c, guide } of guides.filter((g) => g.c.layer === "region")) expect(guide.pairs, c.slug).toContain("tropical-weather-ready");
  });

  it("carries the luggage rules where the products call for them", () => {
    const luggage = (slug: string) => guides.find((g) => g.c.slug === slug)!.guide.luggage.join(" ");
    expect(luggage("connected-traveler-gadgets")).toMatch(/carry-on/);
    expect(luggage("coastal-days-beach-kit")).toMatch(/100 ml/);
    expect(luggage("tortuguero-canals-turtles")).toMatch(/weight limits/);
    expect(luggage("trail-ready-hiking-trekking")).toMatch(/Trekking poles go in checked luggage only/);
    expect(luggage("osa-wild")).toMatch(/multi-tool goes in checked luggage only/);
  });

  it("never states a price, and leaves every Amazon link empty", () => {
    for (const c of collections) {
      expect(JSON.stringify(c)).not.toMatch(/\$\s?\d|\bUSD\b|amazon\.com|a\.co\//i);
      expect(c).not.toHaveProperty("amazon_url");
    }
  });
});
