import { NextResponse, type NextRequest } from "next/server";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import { getViewer, isAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { PUBLIC_CACHE_CONTROL } from "@/lib/media";
import { EMAIL_IMAGE_LIMITS, publicUrlFor, sanitizeKeyPath } from "@/lib/tools/email/keys";

const URL_TTL_SECONDS = 900;

const body = z.object({
  prefix: z.string().min(1).max(200),
  files: z
    .array(z.object({ path: z.string().min(1).max(512), contentType: z.string().min(1).max(80), size: z.number().int().nonnegative() }))
    .min(1)
    .max(EMAIL_IMAGE_LIMITS.maxFiles),
});

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Admins only: signed upload addresses for the email images bucket. The browser sends each
 * image straight to storage, so the bucket's keys stay here and the files never pass
 * through this route. It hands out write access, so every field is checked before signing.
 */
export async function POST(request: NextRequest) {
  const viewer = await getViewer();
  if (!viewer || !isAdmin(viewer.profile)) return refuse("Not allowed", 403);

  const config = env.emailImages;
  if (!config) return refuse("Email image hosting is not set up yet. EMAIL_R2_BUCKET and EMAIL_R2_PUBLIC_URL need to be set.", 503);

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const tooMany = parsed.error.issues.some((i) => i.code === "too_big" && i.path[0] === "files" && i.path.length === 1);
    return refuse(tooMany ? `That archive has more than ${EMAIL_IMAGE_LIMITS.maxFiles} images, which is more than this tool handles.` : "Invalid upload request");
  }

  const prefix = sanitizeKeyPath(parsed.data.prefix);
  if (!prefix) return refuse("That destination folder name cannot be used.");

  const targets: { path: string; contentType: string; key: string }[] = [];
  for (const file of parsed.data.files) {
    if (!(EMAIL_IMAGE_LIMITS.types as readonly string[]).includes(file.contentType)) {
      return refuse(`"${file.path}" is not a JPG or PNG. Only those two formats are hosted for email.`);
    }
    if (file.size > EMAIL_IMAGE_LIMITS.maxBytes) {
      return refuse(`"${file.path}" is larger than the ${EMAIL_IMAGE_LIMITS.maxBytes / 1024 / 1024} MB limit for a single image.`);
    }
    const safe = sanitizeKeyPath(file.path);
    if (!safe) return refuse(`"${file.path}" has a name that cannot be used.`);
    targets.push({ path: file.path, contentType: file.contentType, key: `${prefix}/${safe}` });
  }

  const client = new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // <endpoint>/<bucket>/<key>: the form Cloudflare documents, and safe for a bucket name with a dot.
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  try {
    const uploads = await Promise.all(
      targets.map(async ({ path, contentType, key }) => {
        // The headers are part of the signature, so the browser sends exactly these.
        const headers = { "Content-Type": contentType, "Cache-Control": PUBLIC_CACHE_CONTROL };
        const uploadUrl = await getSignedUrl(
          client,
          new PutObjectCommand({ Bucket: config.bucket, Key: key, ContentType: contentType, CacheControl: PUBLIC_CACHE_CONTROL }),
          { expiresIn: URL_TTL_SECONDS, signableHeaders: new Set(Object.keys(headers).map((h) => h.toLowerCase())) },
        );
        return { path, key, uploadUrl, headers, publicUrl: publicUrlFor(config.publicUrl, key) };
      }),
    );
    return NextResponse.json({ uploads });
  } catch {
    return refuse("Could not prepare the upload. Check the email bucket's settings.", 500);
  }
}
