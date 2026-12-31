import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getViewer, isStaff } from "@/lib/auth";
import { canUpload } from "@/lib/permissions";
import { signedPutUrl } from "@/lib/storage";
import { uploadDestination, uploadProblem } from "@/lib/media";

const body = z.object({
  kind: z.enum(["video", "document", "image", "quote", "banner"]),
  filename: z.string().min(1).max(260),
  contentType: z.string().min(1).max(160),
  size: z.number().int().positive(),
  scope: z.string().max(80).optional(),
});

/** Staff only: returns a presigned PUT so the browser uploads straight to R2. */
export async function POST(request: NextRequest) {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile) || !canUpload(viewer.permissions)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid upload request" }, { status: 400 });
  const { kind, filename, contentType, size, scope } = parsed.data;
  const problem = uploadProblem(kind, contentType, size);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const { bucket, key } = uploadDestination(kind, filename, scope);
  const { url, headers } = await signedPutUrl(bucket, key, contentType);
  return NextResponse.json({ url, headers, key, bucket });
}
