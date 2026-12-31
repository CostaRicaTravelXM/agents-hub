import { describe, expect, it } from "vitest";
import {
  BANNER_SPECS,
  HOME_SECTIONS,
  MAX_SLIDES,
  SLIDE_SECONDS,
  bannerShows,
  clampSeconds,
  clickKey,
  defaultSections,
  emptyBanner,
  emptyCarousel,
  isBannerImageKey,
  isBannerLink,
  isDay,
  isDefaultSections,
  isInternalLink,
  liveSlides,
  moveItem,
  moveSection,
  normalizeBanner,
  normalizeCarousel,
  normalizeHomeSettings,
  normalizeSections,
  parseBanner,
  parseCarousel,
  parseSections,
  slideIsLive,
  slideLabel,
} from "@/lib/hub/home";
import { hubToday } from "@/lib/hub/today";
import { MODULES, FULL_ACCESS, allows, moduleForPath } from "@/lib/permissions";
import { UPLOAD_RULES, isUploadKey, uploadDestination, uploadProblem } from "@/lib/media";

const ids = (list: { id: string }[]) => list.map((s) => s.id);
const KEY = "images/home/0a1b2c3d-summer.jpg";
const KEY2 = "images/home/1b2c3d4e-winter.jpg";

describe("Home sections", () => {
  it("the standard layout is every section, showing, with selling first", () => {
    expect(ids(defaultSections())).toEqual(["quote_cta", "quotes", "lead", "modules", "fam_trips", "offers"]);
    expect(defaultSections().every((s) => s.visible)).toBe(true);
    expect(isDefaultSections(defaultSections())).toBe(true);
  });

  it("nothing stored, or something that is not a list, gives the standard layout", () => {
    for (const bad of [undefined, null, {}, "x", 7, { sections: "no" }, { sections: null }]) expect(normalizeSections(bad)).toEqual(defaultSections());
  });

  it("keeps a stored order and what is hidden", () => {
    const got = normalizeSections({ sections: [{ id: "offers", visible: true }, { id: "lead", visible: false }, { id: "modules", visible: true }, { id: "quote_cta", visible: true }, { id: "quotes", visible: true }, { id: "fam_trips", visible: true }] });
    expect(ids(got)).toEqual(["offers", "lead", "modules", "quote_cta", "quotes", "fam_trips"]);
    expect(got.find((s) => s.id === "lead")!.visible).toBe(false);
    expect(isDefaultSections(got)).toBe(false);
  });

  it("drops unknown sections and junk, and never breaks", () => {
    const got = normalizeSections({ sections: [{ id: "weather", visible: true }, null, 3, "lead", { visible: true }, { id: "offers", visible: false }] });
    expect(ids(got)).toEqual(["offers", "quote_cta", "quotes", "lead", "modules", "fam_trips"]);
    expect(got[0].visible).toBe(false);
  });

  it("a section listed twice counts once, where it first appears", () => {
    const got = normalizeSections([{ id: "modules", visible: false }, { id: "modules", visible: true }, { id: "lead", visible: true }]);
    expect(ids(got).filter((i) => i === "modules")).toHaveLength(1);
    expect(got[0]).toEqual({ id: "modules", visible: false });
    expect(got).toHaveLength(HOME_SECTIONS.length);
  });

  it("sections missing from the stored list go at the end, showing", () => {
    const got = normalizeSections({ sections: [{ id: "fam_trips", visible: true }] });
    expect(ids(got)).toEqual(["fam_trips", "quote_cta", "quotes", "lead", "modules", "offers"]);
    expect(got.slice(1).every((s) => s.visible)).toBe(true);
  });

  it("a missing or odd `visible` means showing", () => {
    expect(normalizeSections([{ id: "lead" }, { id: "offers", visible: "no" }]).slice(0, 2)).toEqual([{ id: "lead", visible: true }, { id: "offers", visible: true }]);
  });

  it("saving rejects unknown and repeated sections, and completes a short list", () => {
    expect(() => parseSections([{ id: "weather", visible: true }])).toThrow();
    expect(() => parseSections([{ id: "lead", visible: true }, { id: "lead", visible: false }])).toThrow(/twice/);
    expect(() => parseSections([{ id: "lead", visible: "yes" }])).toThrow();
    expect(() => parseSections("lead")).toThrow();
    expect(ids(parseSections([{ id: "offers", visible: false }]))).toEqual(["offers", "quote_cta", "quotes", "lead", "modules", "fam_trips"]);
  });

  it("moves a section one step and stops at the ends", () => {
    const start = defaultSections();
    expect(ids(moveSection(start, "lead", -1)).slice(1, 3)).toEqual(["lead", "quotes"]);
    expect(ids(moveSection(start, "lead", 1)).slice(2, 4)).toEqual(["modules", "lead"]);
    expect(moveSection(start, "quote_cta", -1)).toBe(start);
    expect(moveSection(start, "offers", 1)).toBe(start);
  });
});

describe("the top banner's slides", () => {
  const slide = (more: Record<string, unknown> = {}) => ({ image_key: KEY, link: null, until: null, ...more });

  it("nothing stored is no slides, at the standard 6 seconds", () => {
    for (const bad of [undefined, null, [], "x", 3, {}]) expect(normalizeCarousel(bad)).toEqual({ seconds: 6, slides: [] });
    expect(emptyCarousel()).toEqual({ seconds: 6, slides: [] });
  });

  it("reads the new shape and keeps the order", () => {
    const got = normalizeCarousel({ seconds: 9, slides: [slide({ link: " /offers " }), slide({ image_key: KEY2, until: "2027-01-31" })] });
    expect(got).toEqual({ seconds: 9, slides: [{ image_key: KEY, link: "/offers", until: null }, { image_key: KEY2, link: null, until: "2027-01-31" }] });
  });

  it("the old single banner reads as one slide; switched off, as none", () => {
    expect(normalizeCarousel({ image_key: KEY, alt: "Green season", link: "/offers", focal: "left", enabled: true })).toEqual({ seconds: 6, slides: [{ image_key: KEY, link: "/offers", until: null }] });
    expect(normalizeCarousel({ image_key: KEY, enabled: false }).slides).toEqual([]);
    expect(normalizeCarousel({ image_key: KEY, enabled: "true" }).slides).toEqual([]);
    expect(normalizeCarousel({ image_key: null, enabled: true }).slides).toEqual([]);
    // A slide stored with an old "off" switch is off too.
    expect(normalizeCarousel({ slides: [slide({ enabled: false }), slide({ image_key: KEY2 })] }).slides.map((s) => s.image_key)).toEqual([KEY2]);
  });

  it("drops junk: slides without one of the Hub's pictures, bad links, bad dates", () => {
    const got = normalizeCarousel({
      seconds: "soon",
      slides: [null, "x", 4, slide({ image_key: "https://evil.example/x.jpg" }), slide({ image_key: "images/home/x.svg" }), slide({ link: "javascript:alert(1)", until: "2027-02-30" }), slide({ image_key: KEY2, until: 20270101 })],
    });
    expect(got).toEqual({ seconds: 6, slides: [{ image_key: KEY, link: null, until: null }, { image_key: KEY2, link: null, until: null }] });
    expect(normalizeCarousel({ seconds: 8, slides: "many" })).toEqual({ seconds: 8, slides: [] });
  });

  it("seconds are a whole number from 3 to 30", () => {
    expect([0, 2, 3, 6.4, 6.5, 30, 31, 600, -5].map(clampSeconds)).toEqual([3, 3, 3, 6, 7, 30, 30, 30, 3]);
    expect(["12", " 4 ", "", "x", null, undefined, NaN, Infinity, true].map(clampSeconds)).toEqual([12, 4, 6, 6, 6, 6, 6, 6, 6]);
    expect(normalizeCarousel({ seconds: 99, slides: [] }).seconds).toBe(30);
    expect([SLIDE_SECONDS.min, SLIDE_SECONDS.max, SLIDE_SECONDS.standard]).toEqual([3, 30, 6]);
  });

  it("only the first 8 slides count; saving a ninth is refused", () => {
    const nine = Array.from({ length: 9 }, (_, i) => slide({ image_key: `images/home/0000000${i}-s.jpg` }));
    expect(MAX_SLIDES).toBe(8);
    expect(normalizeCarousel({ seconds: 6, slides: nine }).slides.map((s) => s.image_key)).toEqual(nine.slice(0, 8).map((s) => s.image_key));
    expect(() => parseCarousel({ seconds: 6, slides: nine })).toThrow(/8 slides at most/);
    expect(parseCarousel({ seconds: 6, slides: nine.slice(0, 8) }).slides).toHaveLength(8);
  });

  it("a slide shows through its last day in Costa Rica, and always when it has none", () => {
    const carousel = normalizeCarousel({ seconds: 6, slides: [slide({ until: "2026-12-23" }), slide({ image_key: KEY2 }), slide({ until: "2026-12-24" })] });
    // 05:59 UTC on Dec 24 is still Dec 23 in Costa Rica (UTC-6); a minute later the day has turned there.
    const stillThe23rd = hubToday(new Date("2026-12-24T05:59:00Z"));
    const nowThe24th = hubToday(new Date("2026-12-24T06:00:00Z"));
    expect([stillThe23rd, nowThe24th]).toEqual(["2026-12-23", "2026-12-24"]);
    expect(liveSlides(carousel, stillThe23rd)).toHaveLength(3);
    expect(liveSlides(carousel, nowThe24th).map((s) => s.until)).toEqual([null, "2026-12-24"]);
    expect(liveSlides(carousel, "2026-12-25").map((s) => s.image_key)).toEqual([KEY2]);
    expect(slideIsLive({ until: null }, "2099-01-01")).toBe(true);
  });

  it("a date is a real day written YYYY-MM-DD", () => {
    for (const good of ["2027-01-31", "2028-02-29"]) expect(isDay(good)).toBe(true);
    for (const bad of ["2027-02-29", "2027-13-01", "27-01-31", "2027-1-31", "tomorrow", "2027-01-31T00:00:00Z", ""]) expect(isDay(bad)).toBe(false);
  });

  it("saving: a picture is required, an empty link or date is none, bad ones are refused in plain words", () => {
    expect(parseCarousel({ seconds: 5, slides: [slide({ link: "  ", until: "" })] })).toEqual({ seconds: 5, slides: [{ image_key: KEY, link: null, until: null }] });
    expect(parseCarousel({ seconds: 5, slides: [slide({ link: " /offers ", until: "2027-03-01" })] }).slides[0]).toEqual({ image_key: KEY, link: "/offers", until: "2027-03-01" });
    expect(parseCarousel({ seconds: 5, slides: [] })).toEqual({ seconds: 5, slides: [] });
    expect(() => parseCarousel({ seconds: 5, slides: [slide({ link: "http://plain.example" })] })).toThrow(/https/);
    expect(() => parseCarousel({ seconds: 5, slides: [slide({ link: "//evil.example" })] })).toThrow();
    expect(() => parseCarousel({ seconds: 5, slides: [slide({ until: "2027-02-30" })] })).toThrow(/real date/);
    expect(() => parseCarousel({ seconds: 5, slides: [slide({ image_key: "https://evil.example/x.jpg" })] })).toThrow(/Upload the picture again/);
    expect(() => parseCarousel({ seconds: 5, slides: [{ link: null, until: null }] })).toThrow();
    for (const bad of [2, 31, 4.5, NaN, "6", null]) expect(() => parseCarousel({ seconds: bad, slides: [] })).toThrow(/second/i);
  });

  it("moves a slide to another place, and leaves the list alone when it cannot", () => {
    const list = ["a", "b", "c", "d"];
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(list, 3, 2)).toEqual(["a", "b", "d", "c"]);
    for (const [from, to] of [[0, -1], [3, 4], [1, 1], [9, 0]]) expect(moveItem(list, from, to)).toBe(list);
  });

  it("a slide that is a link is named by its place, since there is no description box", () => {
    expect(slideLabel(2, 4)).toBe("Promotion 2 of 4");
    expect(slideLabel(1, 1)).toBe("Promotion");
    expect(clickKey("top", KEY)).toBe(`top:${KEY}`);
  });
});

describe("the right banner", () => {
  it("nothing stored is no banner", () => {
    for (const bad of [undefined, null, [], "x", 3, {}]) {
      expect(normalizeBanner(bad)).toEqual(emptyBanner());
      expect(bannerShows(normalizeBanner(bad))).toBe(false);
    }
  });

  it("is a picture and maybe a link; a picture is what turns it on", () => {
    expect(normalizeBanner({ image_key: KEY })).toEqual({ image_key: KEY, link: null });
    expect(normalizeBanner({ image_key: KEY, link: " https://travelxm.com/green-season " })).toEqual({ image_key: KEY, link: "https://travelxm.com/green-season" });
    expect(bannerShows(normalizeBanner({ image_key: KEY }))).toBe(true);
    expect(normalizeBanner({ link: "/offers" })).toEqual(emptyBanner());
  });

  it("the old shape still reads: on with a picture shows, off does not, and the focal point and description are ignored", () => {
    expect(normalizeBanner({ image_key: KEY, alt: "Wellness", link: null, focal: "top", enabled: true })).toEqual({ image_key: KEY, link: null });
    expect(normalizeBanner({ image_key: KEY, enabled: false })).toEqual(emptyBanner());
    expect(normalizeBanner({ image_key: KEY, enabled: "true" })).toEqual(emptyBanner());
  });

  it("reads only pictures the Hub uploaded", () => {
    for (const bad of ["https://evil.example/x.jpg", "/photos/x.jpg", "images/home/x.svg", "videos/0a1b2c3d-x.mp4", "images/../0a1b2c3d-x.jpg", 5]) {
      expect(normalizeBanner({ image_key: bad }).image_key).toBeNull();
      expect(isBannerImageKey(String(bad))).toBe(false);
    }
    expect(normalizeBanner({ image_key: "images/0a1b2c3d-x.webp" }).image_key).toBe("images/0a1b2c3d-x.webp");
  });

  it("a link is a Hub page or an https address, nothing else", () => {
    for (const good of ["/offers", "/fam-trips/nosara", "/courses?category=masterclasses", "https://travelxm.com/green-season"]) expect(isBannerLink(good)).toBe(true);
    for (const bad of ["http://travelxm.com", "//evil.example", "/\\evil.example", "javascript:alert(1)", "offers", "mailto:a@b.c", "https://", "https://a b.com", "/has space", ""]) expect(isBannerLink(bad)).toBe(false);
    expect(isInternalLink("/offers")).toBe(true);
    expect(isInternalLink("https://travelxm.com")).toBe(false);
  });

  it("a bad stored link is dropped; a bad link is refused when saving", () => {
    expect(normalizeBanner({ image_key: KEY, link: "javascript:alert(1)" }).link).toBeNull();
    expect(normalizeBanner({ image_key: KEY, link: " /offers " }).link).toBe("/offers");
    expect(() => parseBanner({ image_key: KEY, link: "http://plain.example" })).toThrow(/https/);
    expect(() => parseBanner({ image_key: KEY, link: "//evil.example" })).toThrow();
  });

  it("saving: an empty link is no link, and without a picture there is no banner at all", () => {
    expect(parseBanner({ image_key: KEY, link: "  " })).toEqual({ image_key: KEY, link: null });
    expect(parseBanner({ image_key: KEY, link: "/offers" })).toEqual({ image_key: KEY, link: "/offers" });
    expect(parseBanner({ image_key: null, link: "/offers" })).toEqual(emptyBanner());
    expect(() => parseBanner({ image_key: "https://evil.example/x.jpg", link: null })).toThrow();
    expect(() => parseBanner({ link: null })).toThrow();
  });

  it("the sizes printed in Admin: 4:1 across the top, 1:4 down the side, safe zone inside", () => {
    expect([BANNER_SPECS.top.width, BANNER_SPECS.top.height, BANNER_SPECS.top.safeWidth, BANNER_SPECS.top.safeHeight]).toEqual([2880, 720, 1800, 320]);
    expect([BANNER_SPECS.right.width, BANNER_SPECS.right.height, BANNER_SPECS.right.safeWidth, BANNER_SPECS.right.safeHeight]).toEqual([600, 2400, 460, 1100]);
  });

  it("the banner upload takes JPG, PNG and WebP up to 40 MB, and its keys are ones Home accepts", () => {
    expect(UPLOAD_RULES.banner.types).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(UPLOAD_RULES.banner.maxBytes).toBe(40 * 1024 * 1024);
    expect(UPLOAD_RULES.banner.bucket).toBe("public");
    const { key } = uploadDestination("banner", "Green Season 2027.JPG", "home", "0a1b2c3d");
    expect(key).toBe("images/home/0a1b2c3d-green-season-2027.jpg");
    expect(isUploadKey("banner", key)).toBe(true);
    expect(normalizeBanner({ image_key: key }).image_key).toBe(key);
    expect(normalizeCarousel({ slides: [{ image_key: key }] }).slides[0].image_key).toBe(key);
  });

  it("storage takes pictures as WebP only, and other files as they are", () => {
    for (const kind of ["banner", "image", "document"] as const) {
      expect(uploadProblem(kind, "image/webp", 900_000)).toBeNull();
      expect(uploadProblem(kind, "image/jpeg", 900_000)).toMatch(/not optimized/);
      expect(uploadProblem(kind, "image/png", 900_000)).toMatch(/not optimized/);
    }
    expect(uploadProblem("document", "application/pdf", 900_000)).toBeNull();
    expect(uploadProblem("video", "video/mp4", 900_000)).toBeNull();
    expect(uploadProblem("banner", "application/pdf", 900_000)).toMatch(/not allowed/);
    expect(uploadProblem("banner", "image/webp", 41 * 1024 * 1024)).toMatch(/limit is 40 MB/);
  });
});

describe("the whole settings row", () => {
  it("no row is the standard Home with no banners", () => {
    const s = normalizeHomeSettings(null);
    expect(isDefaultSections(s.sections)).toBe(true);
    expect(s.top.slides).toEqual([]);
    expect(bannerShows(s.right)).toBe(false);
    expect(s.updatedAt).toBeNull();
  });

  it("reads a stored row, and survives a half-broken one", () => {
    const s = normalizeHomeSettings({ layout: { sections: [{ id: "offers", visible: true }] }, top_banner: { seconds: 4, slides: [{ image_key: KEY, link: "/offers" }] }, right_banner: "oops", updated_at: "2026-12-22T10:00:00Z", updated_by: "u1" });
    expect(s.sections[0].id).toBe("offers");
    expect(s.top).toEqual({ seconds: 4, slides: [{ image_key: KEY, link: "/offers", until: null }] });
    expect(s.right).toEqual(emptyBanner());
    expect([s.updatedAt, s.updatedBy]).toEqual(["2026-12-22T10:00:00Z", "u1"]);
  });

  it("a row from before the carousel still gives a Home with its banners", () => {
    const s = normalizeHomeSettings({ top_banner: { image_key: KEY, alt: "", link: null, focal: "center", enabled: true }, right_banner: { image_key: KEY2, alt: "", link: null, focal: "center", enabled: true } });
    expect(s.top.slides).toEqual([{ image_key: KEY, link: null, until: null }]);
    expect(s.right).toEqual({ image_key: KEY2, link: null });
  });
});

describe("the Home area in Admin", () => {
  it("is an area with View and Edit, at /admin/home, and admins hold it", () => {
    const home = MODULES.find((m) => m.key === "home")!;
    expect(home.actions).toEqual(["read", "update"]);
    expect(moduleForPath("/admin/home")).toBe("home");
    expect(allows(FULL_ACCESS, "home", "update")).toBe(true);
    expect(allows({}, "home", "read")).toBe(false);
  });
});
