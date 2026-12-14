import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { optimizedName, percentSaved } from "@/lib/tools/format";
import { EMAIL_IMAGE_LIMITS, publicUrlFor, sanitizeKeyPath } from "@/lib/tools/email/keys";
import { parseArchive, rebuildZip, rewriteHtml, slugify } from "@/lib/tools/email/zip";
import { isAnimatedGif, isEmailSafeType } from "@/lib/tools/email/optimize";
import { MAX_ASSUMED_PAGE_INCHES, maxEdgePixels } from "@/lib/tools/pdf/worker/engine/budget";
import { targetBytes } from "@/lib/tools/pdf/worker/engine/presets";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("email image keys", () => {
  it.each([
    ["luxury-costa-rica", "luxury-costa-rica"],
    ["images/Hero Photo.jpg", "images/Hero-Photo.jpg"],
    ["../../etc/passwd", "etc/passwd"],
    ["a/./b/../c.png", "a/b/c.png"],
    ["/leading/and/trailing/", "leading/and/trailing"],
    ["caño negro/foto.png", "ca-o-negro/foto.png"],
  ])("%s becomes %s", (input, key) => {
    expect(sanitizeKeyPath(input)).toBe(key);
  });

  it.each(["", "/", "..", "../..", "***", "x".repeat(600)])("refuses %j", (input) => {
    expect(sanitizeKeyPath(input)).toBeNull();
  });

  it("builds the public address, whatever the base ends with", () => {
    expect(publicUrlFor("https://mail-images.travelxm.com/", "spring/images/a b.jpg")).toBe("https://mail-images.travelxm.com/spring/images/a%20b.jpg");
    expect(publicUrlFor("http://localhost:9000/email-public", "x/y.png")).toBe("http://localhost:9000/email-public/x/y.png");
  });

  it("hosts JPG and PNG only", () => {
    expect([...EMAIL_IMAGE_LIMITS.types]).toEqual(["image/jpeg", "image/png"]);
    expect(isEmailSafeType("image/png")).toBe(true);
    expect(isEmailSafeType("image/webp")).toBe(false);
    expect(isEmailSafeType(undefined)).toBe(false);
  });
});

describe("email export archives", () => {
  const zip = zipSync({
    "Spring Offer/index.html": bytes('<img src="images/hero.jpg"><img src="images/my%20logo.png">'),
    "Spring Offer/images/hero.jpg": bytes("jpg"),
    "Spring Offer/images/my logo.png": bytes("png"),
  });

  it("finds the email and its images under a wrapper folder", () => {
    const parsed = parseArchive(zip);
    expect(parsed.htmlPath).toBe("index.html");
    expect(parsed.images.map((i) => i.path).sort()).toEqual(["images/hero.jpg", "images/my logo.png"]);
  });

  it("refuses something that is not a .zip", () => {
    expect(() => parseArchive(bytes("not a zip"))).toThrow(/could not be opened/);
  });

  it("points local images at their hosted address and leaves everything else alone", () => {
    const html = [
      '<img src="images/hero.jpg" alt="">',
      "<img src='images/my%20logo.png'>",
      '<img srcset="images/hero.jpg 1x, images/hero.jpg 2x">',
      '<td style="background:url(images/hero.jpg)">',
      '<a href="mailto:hello@travelxm.com">Write</a><a href="#top">Top</a><a href="https://travelxm.com/x.jpg">Site</a>',
      '<img src="{{ logo_url }}"><img src="images/gone.png">',
    ].join("\n");
    const urls = new Map([
      ["images/hero.jpg", "https://cdn.test/s/images/hero.jpg"],
      ["images/my logo.png", "https://cdn.test/s/images/my%20logo.png"],
    ]);
    const out = rewriteHtml(html, urls, "index.html");
    expect(out.replaced).toBe(5);
    expect(out.missed).toEqual(["images/gone.png"]);
    expect(out.html).toContain('<img src="https://cdn.test/s/images/hero.jpg" alt="">');
    expect(out.html).toContain("<img src='https://cdn.test/s/images/my%20logo.png'>");
    expect(out.html).toContain("url('https://cdn.test/s/images/hero.jpg')");
    expect(out.html).toContain('href="mailto:hello@travelxm.com"');
    expect(out.html).toContain('href="#top"');
    expect(out.html).toContain('href="https://travelxm.com/x.jpg"');
    expect(out.html).toContain('src="{{ logo_url }}"');
    expect(out.html).toContain('src="images/gone.png"');
  });

  it("rebuilds the .zip with only the HTML changed", () => {
    const parsed = parseArchive(zip);
    const again = parseArchive(rebuildZip(parsed.entries, parsed.htmlPath, "<p>new</p>"));
    expect(again.html).toBe("<p>new</p>");
    expect(again.images.map((i) => new TextDecoder().decode(i.bytes)).sort()).toEqual(["jpg", "png"]);
  });

  it("suggests a folder name from the file name", () => {
    expect(slugify("Luxury Costa Rica.zip")).toBe("luxury-costa-rica");
    expect(slugify("Añejo Café.ZIP")).toBe("anejo-cafe");
    expect(slugify("???.zip")).toBe("email");
  });

  it("spots an animated GIF by its loop marker", () => {
    expect(isAnimatedGif(bytes("GIF89a....NETSCAPE2.0...."))).toBe(true);
    expect(isAnimatedGif(bytes("GIF89a........"))).toBe(false);
  });
});

describe("PDF optimizer sums", () => {
  it("never overstates a saving", () => {
    expect(percentSaved(121_000_000, 15_300_000)).toBe(87);
    expect(percentSaved(1000, 999)).toBe(0);
    expect(percentSaved(1000, 1200)).toBe(0);
    expect(percentSaved(0, 0)).toBe(0);
  });

  it("names the download after the original", () => {
    expect(optimizedName("Caribbean Adventure.PDF")).toBe("Caribbean Adventure (optimized).pdf");
  });

  it("budgets image detail for a sheet of paper, not for the page a design tool declares", async () => {
    const slide = await PDFDocument.create();
    slide.addPage([1440, 810]); // a 20 inch wide slide
    expect(maxEdgePixels(slide, 150)).toBe(Math.round(MAX_ASSUMED_PAGE_INCHES * 150));

    const letter = await PDFDocument.create();
    letter.addPage([612, 792]);
    expect(maxEdgePixels(letter, 150)).toBe(1650);
  });

  it("knows the size each mail system allows", () => {
    expect(targetBytes("gmail")).toBe(25 * 1024 * 1024);
    expect(targetBytes("strict")).toBe(10 * 1024 * 1024);
    expect(targetBytes("none")).toBeNull();
    expect(targetBytes("unknown")).toBeNull();
  });
});
