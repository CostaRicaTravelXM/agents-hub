/**
 * Object keys are built from what a person typed and from file names inside an archive, so
 * they are rebuilt, not trusted: each segment keeps only safe characters, and "." and ".."
 * segments are dropped so no key can climb out of its folder. Null when nothing usable is left.
 */
export function sanitizeKeyPath(input: string): string | null {
  const segments = input
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s !== "" && s !== "." && s !== "..")
    .map((s) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter((s) => s !== "" && s !== "." && s !== "..");
  if (segments.length === 0) return null;
  const key = segments.join("/");
  return key.length <= 512 ? key : null;
}

/** The address an uploaded image is read from. */
export function publicUrlFor(publicBase: string, key: string): string {
  return `${publicBase.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export const EMAIL_IMAGE_LIMITS = {
  maxFiles: 200,
  maxBytes: 20 * 1024 * 1024,
  /** The two formats every email client shows. The browser converts anything else first. */
  types: ["image/jpeg", "image/png"],
} as const;
