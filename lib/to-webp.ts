import { decode, encode, hasTransparency, render, type AnyCanvas } from "@/lib/tools/email/optimize";

/** The widest picture the Hub ever serves (next/image stops at 3840). */
const MAX_EDGE = 3840;
const QUALITY = 0.9;
/** A WebP this small is stored as it came: a second pass would only take quality from it. */
const LIGHT = 2 * 1024 ** 2;
/** What one request to our server may carry (Vercel stops at 4.5 MB). */
export const MAX_SERVER_BYTES = 4 * 1024 ** 2;

/**
 * Any picture chosen in the Hub, as a light WebP, before it leaves the browser.
 * Throws a message for the person when the picture cannot be read or converted.
 */
export async function toWebp(file: File): Promise<File> {
  let source;
  try {
    source = await decode(new Uint8Array(await file.arrayBuffer()), file.type);
  } catch {
    throw new Error("This picture could not be opened. Save it again as JPG or PNG and retry.");
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height));
    if (file.type === "image/webp" && scale === 1 && file.size <= LIGHT) return file;
    const canvas = render(source, Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
    // Safari cannot write WebP, so there our server does it.
    const blob = await encode(canvas, "image/webp", QUALITY).catch(() => onServer(canvas));
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp" });
  } finally {
    source.release();
  }
}

async function onServer(canvas: AnyCanvas): Promise<Blob> {
  const tries: [string, number][] = hasTransparency(canvas) ? [["image/png", 1]] : [["image/jpeg", 0.95], ["image/jpeg", 0.8]];
  for (const [type, quality] of tries) {
    const body = await encode(canvas, type, quality);
    if (body.size > MAX_SERVER_BYTES) continue;
    const res = await fetch("/api/hub/webp", { method: "POST", body });
    if (!res.ok) throw new Error("The picture could not be optimized. Please try again.");
    return new Blob([await res.arrayBuffer()], { type: "image/webp" });
  }
  throw new Error("This picture is too heavy for this browser. Upload it from Chrome or Edge, or export it smaller.");
}
