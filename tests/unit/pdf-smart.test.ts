import { expect, it, vi } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";

// The browser's canvas is not here: every image "shrinks" to a few bytes.
vi.mock("@/lib/tools/pdf/worker/engine/images", async (original) => {
  const canvas = { width: 1, height: 1 };
  return {
    ...(await original<typeof import("@/lib/tools/pdf/worker/engine/images")>()),
    inflate: async (b: Uint8Array) => b, samplesToImageData: () => ({}), canvasFromImageData: () => canvas, resample: () => canvas,
    toJpeg: async () => new Uint8Array([9]), extractGray: () => new Uint8Array([1]), isOpaque: () => false, deflate: async (b: Uint8Array) => b, release: () => {},
  };
});

import { optimizeSmart } from "@/lib/tools/pdf/worker/engine/smart";

it("two pictures with the same pixels keep their own transparency; a real repeat is still written once", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const image = (fill: number, ColorSpace: string, SMask?: PDFRef) =>
    pdf.context.register(pdf.context.stream(new Uint8Array(ColorSpace === "DeviceRGB" ? 300 : 100).fill(fill), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace, Filter: "FlateDecode", ...(SMask ? { SMask } : {}) }));
  const photos = [image(1, "DeviceGray"), image(2, "DeviceGray"), image(1, "DeviceGray")].map((mask) => image(7, "DeviceRGB", mask));
  const maskOf = (doc: PDFDocument, ref: PDFRef) => (doc.context.lookup(ref) as PDFRawStream).dict.get(PDFName.of("SMask"))?.toString();
  const before = photos.map((p) => maskOf(pdf, p));

  const out = await optimizeSmart(await pdf.save({ useObjectStreams: false }), { preset: "balanced" } as Parameters<typeof optimizeSmart>[1], () => {});
  const after = await PDFDocument.load(out.bytes);
  expect(photos.slice(0, 2).map((p) => maskOf(after, p))).toEqual(before.slice(0, 2));
  // The third has an equal mask: it shares the first photo's copy.
  expect(out.stats.imagesDeduped).toBe(2);
});
