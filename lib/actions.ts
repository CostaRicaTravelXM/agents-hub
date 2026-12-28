import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { can, getViewer, isAdmin, isStaff } from "@/lib/auth";
import type { Action, ModuleKey } from "@/lib/permissions";

/** Shared shape of every admin server action's answer. `field`: which value was wrong, as a path ("parts.0.title"), when that is known. */
export type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; field?: string };

export async function staffClient() {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile)) throw new Error("Not allowed");
  return { supabase: await createClient(), viewer };
}

/** For an action in one area of Admin: the caller's role must allow one of the listed actions. */
export async function permClient(module: ModuleKey, ...actions: Action[]) {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile) || !actions.some((a) => can(viewer, module, a))) throw new Error("Your role does not allow this.");
  return { supabase: await createClient(), viewer };
}

export async function adminClient() {
  const viewer = await getViewer();
  if (!viewer || !isAdmin(viewer.profile)) throw new Error("Only admins can do this");
  return { supabase: await createClient(), viewer };
}

export function fail(e: unknown): { ok: false; error: string; field?: string } {
  if (e instanceof z.ZodError && e.issues[0]) return { ok: false, error: e.issues[0].message, field: e.issues[0].path.join(".") || undefined };
  // Supabase errors are plain objects with a message, not Error instances.
  const plain = e && typeof e === "object" && "message" in e && typeof e.message === "string" ? e.message : null;
  const msg = e instanceof Error ? e.message : (plain ?? String(e));
  if (/duplicate key.*slug/i.test(msg ?? "")) return { ok: false, error: "Another item already uses that web address. Change it a little.", field: "slug" };
  if (/duplicate key.*join_code/i.test(msg ?? "")) return { ok: false, error: "That invite code is already in use." };
  if (/row-level security/i.test(msg ?? "")) return { ok: false, error: "You do not have permission to do that." };
  return { ok: false, error: msg ?? "Something went wrong" };
}

export const uuid = z.string().uuid();

export const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
