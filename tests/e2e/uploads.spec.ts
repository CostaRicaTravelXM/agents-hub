import { openSync, closeSync, statSync, writeSync, ftruncateSync, unlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { PUBLIC_CACHE_CONTROL } from "../../lib/media";
import { adminClient, storageClient } from "./admin-client";
import { register, signIn, uniqueEmail } from "./helpers";

const BIG = 110 * 1024 * 1024;

test("admin uploads land in the right bucket: photos with the CDN cache rule, big files in parts", async ({ page }) => {
  test.setTimeout(240_000);
  const { client, buckets } = storageClient();
  const stored: { bucket: string; key: string }[] = [];
  const big = path.join(os.tmpdir(), `e2e-upload-${Date.now()}.pdf`);
  const fd = openSync(big, "w");
  writeSync(fd, "%PDF-1.4\n");
  ftruncateSync(fd, BIG);
  closeSync(fd);

  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/admin/upload/multipart")) calls.push(JSON.parse(r.postData() ?? "{}").action);
  });

  try {
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin/offers/new");

    // A photo: one request to the public bucket, cached for a year at the CDN. Only the photo field takes AVIF.
    const signed = page.waitForResponse((r) => r.url().endsWith("/api/admin/upload") && r.request().method() === "POST");
    await page.locator('input[type="file"][accept*="image/avif"]').setInputFiles(path.join(process.cwd(), "public/photos/fam-trips/papagayo.jpg"));
    const photo = await (await signed).json();
    stored.push({ bucket: buckets.public, key: photo.key });
    expect(photo.bucket).toBe("public");
    expect(photo.key).toMatch(/^images\/offers\/[0-9a-f]{8}-papagayo\.webp$/);
    await expect
      .poll(async () => (await client.send(new HeadObjectCommand({ Bucket: buckets.public, Key: photo.key })).catch(() => null))?.CacheControl, {
        timeout: 30_000,
      })
      .toBe(PUBLIC_CACHE_CONTROL);
    // It left the browser as WebP: storage never saw the JPG.
    expect((await client.send(new HeadObjectCommand({ Bucket: buckets.public, Key: photo.key }))).ContentType).toBe("image/webp");

    // A file over 100 MB: goes up in parts to the private bucket and arrives whole.
    const finished = page.waitForResponse(
      (r) => r.url().includes("/api/admin/upload/multipart") && JSON.parse(r.request().postData() ?? "{}").action === "complete",
      { timeout: 180_000 },
    );
    await page.locator('input[type="file"][accept*="application/pdf"]').setInputFiles(big);
    const done = await finished;
    expect(done.status()).toBe(200);
    const pdf = await done.json();
    stored.push({ bucket: buckets.private, key: pdf.key });
    expect(pdf.key).toMatch(/^documents\/offers\/[0-9a-f]{8}-e2e-upload-\d+\.pdf$/);
    expect(pdf.size).toBe(BIG);
    expect(calls).toEqual(["create", "complete"]);
    const head = await client.send(new HeadObjectCommand({ Bucket: buckets.private, Key: pdf.key }));
    expect(head.ContentLength).toBe(BIG);
    expect(head.CacheControl).toBeUndefined();
    await expect(page.getByRole("button", { name: "Replace" }).first()).toBeVisible();
  } finally {
    unlinkSync(big);
    for (const o of stored) await client.send(new DeleteObjectCommand({ Bucket: o.bucket, Key: o.key })).catch(() => {});
  }
});

test("a browser that cannot write WebP (Safari) still stores WebP: our server converts it", async ({ page }) => {
  const { client, buckets } = storageClient();
  // What Safari does: asked for WebP, it hands back a PNG.
  await page.addInitScript(() => {
    const real = OffscreenCanvas.prototype.convertToBlob;
    OffscreenCanvas.prototype.convertToBlob = function (options) {
      return real.call(this, options?.type === "image/webp" ? { type: "image/png" } : options);
    };
  });
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/offers/new");
  const converted = page.waitForResponse((r) => r.url().endsWith("/api/hub/webp"));
  const signed = page.waitForResponse((r) => r.url().endsWith("/api/admin/upload") && r.request().method() === "POST");
  await page.locator('input[type="file"][accept*="image/avif"]').setInputFiles(path.join(process.cwd(), "public/photos/fam-trips/papagayo.jpg"));
  expect((await converted).status()).toBe(200);
  const { key } = await (await signed).json();
  try {
    expect(key).toMatch(/-papagayo\.webp$/);
    await expect(page.getByRole("button", { name: "Replace" }).first()).toBeVisible({ timeout: 30_000 });
    const object = await client.send(new GetObjectCommand({ Bucket: buckets.public, Key: key }));
    const { format } = await sharp(await object.Body!.transformToByteArray()).metadata();
    expect(format).toBe("webp");
  } finally {
    await client.send(new DeleteObjectCommand({ Bucket: buckets.public, Key: key })).catch(() => {});
  }
  // Storage refuses a picture that skipped the conversion, and the converter refuses strangers and other files.
  const raw = await page.request.post("/api/admin/upload", { data: { kind: "banner", filename: "x.jpg", contentType: "image/jpeg", size: 1000 } });
  expect(raw.status()).toBe(400);
  expect((await page.request.post("/api/hub/webp", { data: Buffer.from("not a picture") })).status()).toBe(400);
  await page.context().clearCookies();
  const stranger = await page.request.post("/api/hub/webp", { data: Buffer.from("x"), maxRedirects: 0 });
  expect(stranger.status()).not.toBe(200);
});

test("an advisor's logo is stored as WebP too, from a file larger than the old 5 MB", async ({ page }) => {
  const email = uniqueEmail("logo.webp");
  const db = adminClient();
  const file = path.join(os.tmpdir(), `e2e-logo-${Date.now()}.png`);
  try {
    await sharp(path.join(process.cwd(), "public/photos/fam-trips/papagayo.jpg")).resize(3000, 2000, { fit: "cover" }).png({ compressionLevel: 1 }).toFile(file);
    expect(statSync(file).size).toBeGreaterThan(5 * 1024 * 1024);
    await register(page, { name: "Logo Tester", email });
    // Ready to listen: a file chosen before the page wakes up is not noticed.
    await page.goto("/profile/complete", { waitUntil: "networkidle" });
    await page.locator("#logo").setInputFiles(file);
    await expect(page.getByText(/^Uploaded: e2e-logo-/)).toBeVisible({ timeout: 30_000 });
    const { data: me } = await db.from("profiles").select("id").eq("email", email).single();
    const id = me!.id;
    const { data: stored } = await db.storage.from("agent-logos").list(id);
    expect(stored).toHaveLength(1);
    expect(stored![0].name).toMatch(/^logo-\d+\.webp$/);
    expect(stored![0].metadata).toMatchObject({ mimetype: "image/webp" });
    await db.storage.from("agent-logos").remove([`${id}/${stored![0].name}`]);
  } finally {
    unlinkSync(file);
    const { data: me } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
    if (me) await db.auth.admin.deleteUser(me.id);
  }
});
