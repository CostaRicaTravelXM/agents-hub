/**
 * Flatten engine: render every page to an image and rebuild the document around it.
 *
 * This is the guaranteed floor, not the default. It throws away the text layer, so it only
 * runs when the Smart engine cannot get a file under the user's size target — typically a
 * scan encoded with CCITT or JPEG 2000, where there is no text to lose anyway.
 *
 * Peak memory is deliberately held to a single page: a 121 MB source with 20 megapixel
 * photographs will not survive holding thirteen rendered pages at once.
 */

import { PDFDocument } from 'pdf-lib';
import type { OptimizeOptions, OptimizeResult, OptimizeStats } from '@/lib/tools/pdf/types';
import { MAX_ASSUMED_PAGE_INCHES } from './budget';
import { PRESETS } from './presets';
import { release } from './images';
import type { ProgressFn } from './smart';
import { loadPdfJs as loadPdfJsModule, pdfJsAssets, startPdfJsWorker, type PdfJs } from '../../pdfjs';

/** Minimum page-render width in pixels, so a tiny page is never rendered illegibly. */
const MIN_RENDER_EDGE = 900;

export async function optimizeFlatten(
  bytes: Uint8Array,
  options: OptimizeOptions,
  onProgress: ProgressFn,
): Promise<OptimizeResult> {
  const preset = PRESETS[options.preset];

  onProgress(0.02, 'Reading the file');
  const pdfjs = await loadPdfJs();

  // pdf.js takes ownership of the buffer it is given, so hand it a copy: the caller may
  // still need the original bytes to fall back to.
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableAutoFetch: true,
    ...pdfJsAssets(),
    // A worker has no page to borrow from: pdf.js would otherwise make its scratch canvases
    // with document.createElement and load fonts through document.fonts. So it gets
    // OffscreenCanvas, and draws glyphs as outlines instead of installing each font.
    CanvasFactory: WorkerCanvasFactory,
    FilterFactory: WorkerFilterFactory,
    disableFontFace: true,
    useSystemFonts: false,
    // Said outright, because working out the default reads document.baseURI.
    useWorkerFetch: true,
  });
  const doc = await task.promise;

  const out = await PDFDocument.create();
  const stats: OptimizeStats = {
    pages: doc.numPages,
    imagesOptimized: 0,
    imagesSkipped: 0,
    imagesDeduped: 0,
    masksDropped: 0,
  };

  try {
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress(0.05 + 0.85 * ((n - 1) / doc.numPages), `Flattening page ${n} of ${doc.numPages}`);

      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });

      // Match the Smart engine's resolution budget so a fallback does not visibly change
      // the result: clamp the declared page size to a realistic sheet, then apply the DPI.
      const longestPoints = Math.max(base.width, base.height);
      const inches = Math.min(longestPoints / 72, MAX_ASSUMED_PAGE_INCHES);
      const targetLongest = Math.max(MIN_RENDER_EDGE, Math.round(inches * preset.dpi));
      const scale = targetLongest / longestPoints;
      const viewport = page.getViewport({ scale });

      const canvas = new OffscreenCanvas(
        Math.max(1, Math.ceil(viewport.width)),
        Math.max(1, Math.ceil(viewport.height)),
      );
      const ctx = canvas.getContext('2d')!;
      // Pages may be transparent; a JPEG has no alpha, so paint paper white underneath.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // pdf.js types the canvas as a DOM element; in a worker it is an OffscreenCanvas,
      // which it draws on the same way through the context.
      await page.render({ canvas: null, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport })
        .promise;

      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: preset.quality });
      const jpeg = new Uint8Array(await blob.arrayBuffer());

      release(canvas);
      page.cleanup();

      const embedded = await out.embedJpg(jpeg);
      // Keep the original page box in points so print size and proportions are unchanged.
      const sheet = out.addPage([base.width, base.height]);
      sheet.drawImage(embedded, { x: 0, y: 0, width: base.width, height: base.height });
      stats.imagesOptimized++;
    }
  } finally {
    await task.destroy().catch(() => {});
  }

  onProgress(0.95, 'Rebuilding the PDF');
  out.setProducer('TravelXM PDF Optimizer');
  const saved = await out.save({ useObjectStreams: true, addDefaultPage: false });
  onProgress(1, 'Done');

  return { bytes: saved, engine: 'flatten', stats };
}

type Scratch = { canvas: OffscreenCanvas | null; context: OffscreenCanvasRenderingContext2D | null };

/** pdf.js's scratch canvases, made without a DOM. The shape is the one its own factories have. */
class WorkerCanvasFactory {
  create(width: number, height: number): Scratch {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(scratch: Scratch, width: number, height: number) {
    if (!scratch.canvas) throw new Error('Canvas is not specified');
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    scratch.canvas.width = width;
    scratch.canvas.height = height;
  }
  destroy(scratch: Scratch) {
    if (!scratch.canvas) throw new Error('Canvas is not specified');
    scratch.canvas.width = scratch.canvas.height = 0;
    scratch.canvas = null;
    scratch.context = null;
  }
}

/**
 * pdf.js builds SVG filters in the page for transfer functions and luminosity masks. There
 * is no page here, so those effects are skipped, as they are when pdf.js runs in Node.
 */
class WorkerFilterFactory {
  addFilter() {
    return 'none';
  }
  addHCMFilter() {
    return 'none';
  }
  addAlphaFilter() {
    return 'none';
  }
  addLuminosityFilter() {
    return 'none';
  }
  addKnockoutFilter() {
    return 'none';
  }
  addHighlightHCMFilter() {
    return 'none';
  }
  addSelectionHCMFilter() {
    return 'none';
  }
  addSelectionFilter() {
    return 'none';
  }
  createSelectionStyle() {
    return null;
  }
  destroy() {}
}

let pdfjsPromise: Promise<PdfJs> | null = null;

/**
 * Load pdf.js with a worker of its own.
 *
 * We are already inside a Web Worker, so this is a nested one. That is deliberate: pdf.js
 * has no supported in-thread mode, and nested dedicated workers work across current
 * Chrome, Firefox and Safari.
 */
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= loadPdfJsModule().then((mod) => {
    mod.GlobalWorkerOptions.workerPort = startPdfJsWorker();
    return mod;
  });
  return pdfjsPromise;
}
