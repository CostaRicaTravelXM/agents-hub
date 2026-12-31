import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth";
import { MAX_SERVER_BYTES } from "@/lib/to-webp";

/** Turns one picture into WebP for browsers that cannot (Safari). Nothing is stored here: the browser gets it back and uploads it. */
export async function POST(request: NextRequest) {
  if (!(await getViewer())) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_SERVER_BYTES) return NextResponse.json({ error: "Invalid picture" }, { status: 400 });
  try {
    const sharp = (await import("sharp")).default;
    const picture = sharp(bytes);
    if (!["jpeg", "png"].includes((await picture.metadata()).format ?? "")) throw new Error("not a picture the Hub sends");
    const webp = await picture.webp({ quality: 90 }).toBuffer();
    return new NextResponse(new Uint8Array(webp), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Invalid picture" }, { status: 400 });
  }
}
