import "server-only";
import type { Result } from "@/lib/actions";
import { deleteObject, type BucketKind } from "@/lib/storage";
import { createServiceClient } from "@/lib/supabase/server";

/** A deletion that worked. `note`: what the person should still know. */
export type Deleted = Result & { note?: string };

/** Said after a deletion that worked while a file stayed behind. */
export const FILES_LEFT = "Some of its files are still in storage. Please tell the person who looks after the Hub.";

export const deleted = (clean: boolean): Deleted => (clean ? { ok: true } : { ok: true, note: FILES_LEFT });

/**
 * Call it once the database is done. Deletes the files no record uses any more, and when that
 * cannot be checked deletes nothing. False when a file that should be gone may still be there:
 * the record's own result stands either way.
 */
export async function deleteUnusedFiles(...files: [BucketKind, string | null | undefined][]): Promise<boolean> {
  const listed = files.filter((f): f is [BucketKind, string] => Boolean(f[1]));
  if (!listed.length) return true;
  try {
    const { data, error } = await createServiceClient().rpc("hub_files_in_use", { p_keys: [...new Set(listed.map(([, key]) => key))] });
    if (error) throw error;
    const gone = await Promise.all(listed.filter(([, key]) => !data.includes(key)).map(([bucket, key]) => deleteObject(bucket, key)));
    return gone.every(Boolean);
  } catch (e) {
    console.error("deleteUnusedFiles", e);
    return false;
  }
}
