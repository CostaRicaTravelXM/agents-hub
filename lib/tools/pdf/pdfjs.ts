/**
 * Loading pdf.js in the browser, for the page previews and the flatten fallback.
 * Both run it with a worker of their own, started from here.
 */

export type PdfJs = typeof import("pdfjs-dist/build/pdf.mjs");

let pdfjsPromise: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist/build/pdf.mjs");
  return pdfjsPromise;
}

/**
 * pdf.js's own worker, served as a plain file from public/pdfjs rather than bundled. A
 * production build gave a bundled one the same chunks as the optimizer's worker, so pdf.js
 * waited forever for an answer and the page never drew. Absolute, because the flatten
 * fallback starts it from inside a worker.
 */
export function startPdfJsWorker(): Worker {
  return new Worker(`${self.location.origin}/pdfjs/pdf.worker.min.mjs`, { type: "module" });
}

/**
 * Where pdf.js fetches what it needs to draw a page: decoders for JPEG 2000 and JBIG2
 * images, the standard fonts a PDF may name without carrying, character maps and colour
 * profiles. public/pdfjs holds copies made by `npm run tools:pdfjs`. Absolute addresses,
 * because pdf.js fetches them from inside its worker.
 */
export function pdfJsAssets() {
  const base = `${self.location.origin}/pdfjs`;
  return { wasmUrl: `${base}/wasm/`, standardFontDataUrl: `${base}/standard_fonts/`, cMapUrl: `${base}/cmaps/`, iccUrl: `${base}/iccs/` };
}
