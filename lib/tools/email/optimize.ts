import { contentTypeFor, type ArchiveEntry } from './zip';

/**
 * Prepare email images before they are hosted.
 *
 * Only JPG and PNG go out. They are the two formats every email client displays, Outlook for
 * Windows included. WebP, AVIF, GIF and SVG are converted, and the page lists those files
 * before the upload starts.
 *
 * JPG and PNG keep their own format and are only resized. Email builders often embed a
 * 2000px photo in a 271px slot, and resizing saves more bytes than any codec change.
 *
 * Everything runs on a canvas in the browser, with no library and no server round trip.
 */

export interface OptimizeOptions {
  /** Quality for JPG output, 0–1. PNG is lossless and ignores it. */
  quality: number;
  /**
   * Longest edge, in pixels. Email bodies are ~600px wide, so 1200 covers a retina display
   * with room to spare.
   */
  maxEdge: number;
}

export const DEFAULT_OPTIONS: OptimizeOptions = {
  quality: 0.85,
  maxEdge: 1200,
};

/** The only formats that are uploaded. */
const EMAIL_SAFE_TYPES = new Set(['image/jpeg', 'image/png']);

export function isEmailSafeType(type: string | undefined): boolean {
  return type !== undefined && EMAIL_SAFE_TYPES.has(type);
}

const FORMAT_LABELS: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/avif': 'AVIF',
  'image/gif': 'GIF',
  'image/svg+xml': 'SVG',
};

export function formatLabel(type: string): string {
  return FORMAT_LABELS[type] ?? type.replace(/^image\//, '').toUpperCase();
}

/**
 * A looping animated GIF carries the NETSCAPE2.0 application extension. A canvas only ever
 * sees the first frame, so the page says when converting one will drop its animation.
 */
export function isAnimatedGif(bytes: Uint8Array): boolean {
  const marker = 'NETSCAPE2.0';
  outer: for (let i = 0; i <= bytes.length - marker.length; i++) {
    for (let j = 0; j < marker.length; j++) {
      if (bytes[i + j] !== marker.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

export interface OptimizedImage {
  /** Path to upload under. The extension changes when the format does. */
  path: string;
  /** Path as the HTML refers to it. The rewrite is keyed on this. */
  originalPath: string;
  bytes: Uint8Array;
  contentType: string;
  originalSize: number;
  originalType: string;
  /** Set when the bytes are not the archive's originals. */
  changed: boolean;
  /** What happened to the image, shown next to it in the list. */
  note?: string;
  /**
   * Set when a non-JPG/PNG image could not be converted. Such an image is not uploaded,
   * because the bucket only takes JPG and PNG.
   */
  failed?: string;
  width?: number;
  height?: number;
}

export async function optimizeImages(
  images: ArchiveEntry[],
  options: OptimizeOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<OptimizedImage[]> {
  const out: OptimizedImage[] = [];
  for (const [i, image] of images.entries()) {
    out.push(await optimizeOne(image, options));
    onProgress?.(i + 1, images.length);
  }
  return dedupePaths(out, images);
}

async function optimizeOne(
  image: ArchiveEntry,
  options: OptimizeOptions,
): Promise<OptimizedImage> {
  const originalType = contentTypeFor(image.path)!;
  const safe = isEmailSafeType(originalType);
  const base: OptimizedImage = {
    path: image.path,
    originalPath: image.path,
    bytes: image.bytes,
    contentType: originalType,
    originalSize: image.bytes.byteLength,
    originalType,
    changed: false,
  };
  const from = formatLabel(originalType);

  let source: Decoded;
  try {
    source = await decode(image.bytes, originalType);
  } catch {
    // A JPG or PNG the browser cannot read is still a valid email format, so it is uploaded
    // as it is. Anything else cannot be uploaded at all.
    return safe
      ? { ...base, note: 'could not be read, uploaded unchanged' }
      : { ...base, failed: `${from} could not be read, so it could not be converted` };
  }

  // SVG is vector. Rasterise it at twice its own size so it stays sharp on retina screens,
  // within the same cap as everything else.
  const wanted = originalType === 'image/svg+xml' ? 2 : 1;
  const scale = Math.min(wanted, options.maxEdge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));

  if (safe && scale >= 1) {
    source.release();
    return { ...base, width: source.width, height: source.height, note: 'already the right size' };
  }

  let encoded: Blob;
  let targetType: string;
  try {
    const canvas = render(source, width, height);
    // Transparency only survives as PNG. Everything else becomes JPG, which is far smaller
    // for photos.
    targetType = safe ? originalType : hasTransparency(canvas) ? 'image/png' : 'image/jpeg';
    encoded = await encode(canvas, targetType, options.quality);
  } catch {
    return safe
      ? { ...base, note: 'could not be resized, uploaded unchanged' }
      : { ...base, failed: `${from} could not be converted to JPG or PNG` };
  } finally {
    source.release();
  }

  const to = formatLabel(targetType);

  if (safe) {
    // Resizing does not always shrink the file. A small flat-colour PNG can grow on
    // re-encode, so keep whichever is smaller and say so.
    if (encoded.size >= image.bytes.byteLength) {
      return { ...base, width: source.width, height: source.height, note: 'original was smaller' };
    }
    return {
      ...base,
      bytes: new Uint8Array(await encoded.arrayBuffer()),
      changed: true,
      width,
      height,
    };
  }

  // A conversion is kept even when it comes out larger: the original format is not allowed.
  const lostAnimation = originalType === 'image/gif' && isAnimatedGif(image.bytes);
  return {
    path: swapExtension(image.path, targetType),
    originalPath: image.path,
    bytes: new Uint8Array(await encoded.arrayBuffer()),
    contentType: targetType,
    originalSize: image.bytes.byteLength,
    originalType,
    changed: true,
    note: `converted ${from} → ${to}${lostAnimation ? ', animation removed' : ''}`,
    width,
    height,
  };
}

export interface Decoded {
  image: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

/**
 * createImageBitmap handles every raster format the browser knows. Chrome refuses SVG there,
 * so SVG, and anything else that fails, falls back to an <img> element.
 */
export async function decode(bytes: Uint8Array, type: string): Promise<Decoded> {
  const blob = new Blob([bytes.slice() as BlobPart], { type });

  if (type !== 'image/svg+xml') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Fall through to the <img> path.
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    // An SVG without width/height has no intrinsic size, so there is nothing to scale from.
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('no intrinsic size');
    return {
      image: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

/**
 * Uses OffscreenCanvas where it exists and a detached <canvas> otherwise. Safari only gained
 * OffscreenCanvas.convertToBlob recently, and this has to work in whatever browser the
 * office uses.
 */
export function render(source: Decoded, width: number, height: number): AnyCanvas {
  const canvas: AnyCanvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d') as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null;
  if (!ctx) throw new Error('no 2d context');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source.image, 0, 0, width, height);
  return canvas;
}

function context(canvas: AnyCanvas) {
  return canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
}

export function hasTransparency(canvas: AnyCanvas): boolean {
  const { data } = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

export async function encode(canvas: AnyCanvas, type: string, quality: number): Promise<Blob> {
  if (type === 'image/jpeg') {
    // JPG has no alpha channel. Paint white under the image so any stray transparent pixel
    // comes out white rather than black.
    const ctx = context(canvas);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }

  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type, quality })
      : await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('encode failed'))),
            type,
            quality,
          ),
        );
  // A browser that cannot encode the requested type quietly hands back a PNG.
  if (blob.type !== type) throw new Error(`${type} not supported`);
  return blob;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

function swapExtension(path: string, type: string): string {
  const ext = EXTENSIONS[type];
  if (!ext) return path;
  return path.replace(/\.[^./]+$/, '') + '.' + ext;
}

/**
 * Converting can produce a name the archive already uses: `hero.webp` becomes `hero.jpg`
 * next to an existing `hero.jpg`. Two uploads under one key would overwrite each other, so
 * a converted file that collides gets a numbered suffix.
 */
function dedupePaths(results: OptimizedImage[], images: ArchiveEntry[]): OptimizedImage[] {
  const taken = new Set(images.map((i) => i.path.toLowerCase()));
  for (const r of results) {
    if (r.path === r.originalPath || r.failed) continue;
    let candidate = r.path;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
      candidate = r.path.replace(/(\.[^./]+)$/, `-${n}$1`);
    }
    taken.add(candidate.toLowerCase());
    r.path = candidate;
  }
  return results;
}
