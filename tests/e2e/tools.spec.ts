import { statSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createCanvas } from "@napi-rs/canvas";
import { zipSync } from "fflate";
import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import { signIn } from "./helpers";

const PRESIGN = "/api/admin/tools/email-images/presign";
const presignBody = { prefix: "e2e", files: [{ path: "images/a.png", contentType: "image/png", size: 10 }] };

/** A photo-like picture: noise does not compress, so the files are honestly heavy. */
function picture(width: number, height: number, type: "image/jpeg" | "image/png") {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  let seed = 7;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    image.data[i] = seed & 255;
    image.data[i + 1] = (seed >> 8) & 255;
    image.data[i + 2] = (seed >> 16) & 255;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return type === "image/jpeg" ? canvas.toBuffer("image/jpeg", 100) : canvas.toBuffer("image/png");
}

/** Two slide-sized pages, each with a full-bleed photo far larger than the page needs. */
async function heavyPdf() {
  const pdf = await PDFDocument.create();
  const photo = await pdf.embedJpg(picture(3000, 1700, "image/jpeg"));
  for (const title of ["Day one", "Day two"]) {
    const page = pdf.addPage([1440, 810]);
    page.drawImage(photo, { x: 0, y: 0, width: 1440, height: 810 });
    page.drawText(title, { x: 80, y: 80, size: 48 });
  }
  return Buffer.from(await pdf.save());
}

test.describe("admin tools", () => {
  test("an admin sees the tools and opens both", async ({ page }) => {
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin");
    const nav = page.getByRole("navigation", { name: "Admin" });
    await nav.getByRole("link", { name: "PDF Optimizer", exact: true }).click();
    await expect(page.getByRole("heading", { name: "PDF Optimizer", level: 1 })).toBeVisible();
    await expect(page.getByText("Drop your PDFs here")).toBeVisible();
    await nav.getByRole("link", { name: "Email Images", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Email Images", level: 1 })).toBeVisible();
    await expect(page.getByText("Drop your email .zip here")).toBeVisible();
  });

  test("a content manager sees no tools and cannot reach them", async ({ page }) => {
    await signIn(page, "content@travelxm.test");
    await page.goto("/admin");
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Courses", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "PDF Optimizer", exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Email Images", exact: true })).toHaveCount(0);
    for (const path of ["/admin/tools/pdf-optimizer", "/admin/tools/email-images"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin$/);
    }
    expect((await page.request.post(PRESIGN, { data: presignBody })).status()).toBe(403);
  });

  test("upload addresses are refused without an admin session", async ({ page, request }) => {
    expect((await request.post(PRESIGN, { data: presignBody })).status()).toBe(403);
    await signIn(page, "agent@travelxm.test");
    expect((await page.request.post(PRESIGN, { data: presignBody })).status()).toBe(403);
    await page.goto("/admin/tools/pdf-optimizer");
    await expect(page).not.toHaveURL(/\/admin\/tools/);
  });

  test("an admin shrinks a PDF, compares it and downloads it", async ({ page }) => {
    const source = await heavyPdf();
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin/tools/pdf-optimizer");
    await page.getByTestId("tool-file-input").setInputFiles({ name: "Caribbean Adventure.pdf", mimeType: "application/pdf", buffer: source });

    await expect(page.getByText(/\d+% smaller/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Flattened to fit")).toHaveCount(0);

    await page.getByRole("button", { name: "Compare" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Page 1 of 2")).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole("img", { name: "Before: page 1" })).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole("img", { name: "After: page 1" })).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole("button", { name: "Next page" }).click();
    await expect(dialog.getByRole("img", { name: "After: page 2" })).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe("Caribbean Adventure (optimized).pdf");
    const saved = statSync(await download.path()).size;
    expect(saved).toBeGreaterThan(10_000);
    expect(saved).toBeLessThan(source.length / 2);
  });

  test("a PDF the image engine cannot shrink enough is flattened to fit", async ({ page }) => {
    test.setTimeout(180_000);
    // A print-ready (CMYK) photo is left untouched by the image engine, so the only way under
    // 10 MB is to draw each page again. That path runs pdf.js in a worker inside a worker.
    const width = 4200;
    const height = 2400;
    const noise = Buffer.alloc(width * height * 3);
    let seed = 11;
    for (let i = 0; i < noise.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      noise[i] = seed & 255;
    }
    const cmyk = await sharp(noise, { raw: { width, height, channels: 3 } }).toColourspace("cmyk").jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).toBuffer();
    expect(cmyk.length).toBeGreaterThan(11 * 1024 * 1024);
    const pdf = await PDFDocument.create();
    const sheet = pdf.addPage([1440, 810]);
    sheet.drawImage(await pdf.embedJpg(cmyk), { x: 0, y: 0, width: 1440, height: 810 });
    sheet.drawRectangle({ x: 60, y: 60, width: 900, height: 140, color: rgb(1, 1, 1) });
    sheet.drawText("Printed brochure", { x: 80, y: 100, size: 72 });
    const source = Buffer.from(await pdf.save());

    const notFound: string[] = [];
    page.on("response", (r) => {
      if (r.status() === 404) notFound.push(r.url());
    });
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin/tools/pdf-optimizer");
    await page.getByTestId("tool-file-input").setInputFiles({ name: "Print brochure.pdf", mimeType: "application/pdf", buffer: source });
    await expect(page.getByRole("list").getByText("Print brochure.pdf")).toBeVisible();
    await expect(page.getByLabel("Must fit in")).toBeEnabled({ timeout: 60_000 });
    await page.getByLabel("Must fit in").selectOption({ label: "Fits anything (10 MB)" });
    await expect(page.getByText(/Flattened to fit/)).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/\d+% smaller/)).toBeVisible();

    // The flattened page still opens and draws.
    await page.getByRole("button", { name: "Compare" }).click();
    await expect(page.getByRole("dialog").getByRole("img", { name: "After: page 1" })).toBeVisible({ timeout: 60_000 });
    // Nothing pdf.js asked for while drawing (decoders, fonts, colour profiles) was missing.
    expect(notFound.filter((u) => u.includes("/pdfjs/"))).toEqual([]);
  });

  test("an agent shrinks a PDF and is told it never leaves their computer", async ({ page }) => {
    const source = await heavyPdf();
    await signIn(page, "agent@travelxm.test");
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Tools", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Tools", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: /PDF Optimizer/ }).click();
    await expect(page).toHaveURL(/\/tools\/pdf-optimizer$/);
    await expect(page.getByRole("heading", { name: "PDF Optimizer", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Tools", exact: true }).last()).toHaveAttribute("href", "/tools");
    const privacy = page.getByRole("region", { name: "Your PDFs stay on your computer" });
    await expect(privacy).toContainText("TravelXM never receives them and cannot see what you optimize");

    // Nothing the agent drops is sent anywhere: no request carries a body while it works.
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
    });
    await page.getByTestId("tool-file-input").setInputFiles({ name: "Client itinerary.pdf", mimeType: "application/pdf", buffer: source });
    await expect(page.getByText(/\d+% smaller/)).toBeVisible({ timeout: 60_000 });
    await expect(privacy).toBeVisible();
    expect(sent).toEqual([]);
  });

  test("a file that is not a PDF is explained, not shrunk", async ({ page }) => {
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin/tools/pdf-optimizer");
    await page.getByTestId("tool-file-input").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("just some text, not a PDF at all") });
    await expect(page.getByText(/This is not a PDF file|damaged/)).toBeVisible({ timeout: 30_000 });
  });

  test("an admin hosts the images of an email export", async ({ page, request }) => {
    const folder = `e2e-${Date.now()}`;
    const html = '<html><body><img src="images/hero.jpg" width="600"><img src="images/logo.png"><a href="mailto:hello@travelxm.com">Write to us</a></body></html>';
    const zip = zipSync({
      "Spring Offer/index.html": new TextEncoder().encode(html),
      "Spring Offer/images/hero.jpg": new Uint8Array(picture(1800, 900, "image/jpeg")),
      "Spring Offer/images/logo.png": new Uint8Array(picture(120, 60, "image/png")),
    });

    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin/tools/email-images");
    await expect(page.getByText("Image hosting is not connected")).toHaveCount(0);
    await page.getByTestId("tool-file-input").setInputFiles({ name: "Spring Offer.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });

    await expect(page.getByRole("heading", { name: "index.html" })).toBeVisible();
    await expect(page.getByLabel("Folder for these images")).toHaveValue("spring-offer");
    await page.getByLabel("Folder for these images").fill(folder);
    await page.getByRole("button", { name: "Upload 2 images" }).click();

    await expect(page.getByRole("heading", { name: "2 of 2 images uploaded" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/^2 image addresses updated in the HTML\. .* smaller\.$/)).toBeVisible();

    await page.getByRole("button", { name: "Show the HTML" }).click();
    const source = (await page.locator("pre").textContent()) ?? "";
    const hero = /src="(http[^"]+\/images\/hero\.jpg)"/.exec(source)?.[1];
    expect(hero).toContain(`/${folder}/images/hero.jpg`);
    expect(source).toMatch(new RegExp(`src="http[^"]+/${folder}/images/logo\\.png"`));
    expect(source).toContain('href="mailto:hello@travelxm.com"');

    // The hosted image is public, a JPG, and was made narrower on the way up.
    const hosted = await request.get(hero!);
    expect(hosted.status()).toBe(200);
    expect(hosted.headers()["content-type"]).toBe("image/jpeg");
    expect(hosted.headers()["cache-control"]).toContain("immutable");
    expect((await hosted.body()).length).toBeLessThan(zip.length);
  });
});
