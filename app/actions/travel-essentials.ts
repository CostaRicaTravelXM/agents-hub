"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, nullableText, permClient, uuid } from "@/lib/actions";
import { updateOpened, type Saved } from "@/lib/hub/stale-save";
import { deleteUnusedFiles, deleted, type Deleted } from "@/lib/hub/unused-files";
import { LAYERS, amazonUrlField, guideSchema, missingWhyMessage, productsMissingWhy } from "@/lib/hub/essentials";
import { slugify } from "@/lib/utils";
import type { Json } from "@/lib/database.types";

const essentialSchema = z.object({
  title: z.string().trim().min(3, "Give the collection a title").max(160),
  slug: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => v ?? ""),
  layer: z.enum(LAYERS),
  description: nullableText(200),
  intro: nullableText(400),
  image_key: z.string().max(500).nullable().optional(),
  image_alt: nullableText(200),
  guide: guideSchema,
  amazon_url: amazonUrlField,
  sort_order: z.coerce.number().int("Use a whole number for the order").min(0, "The order cannot be negative").max(9999),
  status: z.enum(["draft", "published", "archived"]),
});

export type EssentialInput = z.input<typeof essentialSchema>;

/** Where in the form a problem is, in words an editor recognises. */
function where(path: PropertyKey[]): string {
  if (path[0] !== "guide") return "";
  if (path[1] === "sections" && typeof path[2] === "number") {
    if (path[3] === "products" && typeof path[4] === "number") return `Part ${path[2] + 1}, product ${path[4] + 1}: `;
    return `Part ${path[2] + 1}: `;
  }
  return "The guide: ";
}

export async function saveEssential(id: string | null, input: EssentialInput, openedAt: string | null = null): Promise<Saved<{ id: string }>> {
  try {
    const { supabase } = await permClient("travel_essentials", id ? "update" : "create");
    const parsed = essentialSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, error: `${where(issue.path)}${issue.message}`, field: issue.path.join(".") };
    }
    const v = parsed.data;
    const slug = slugify(v.slug || v.title);
    if (!slug) return { ok: false, error: "Give the collection a title", field: "title" };
    // A draft may hold products that only have a name and a link (just imported from Amazon).
    // Advisors must never read a product without its reason, so publishing waits for every sentence.
    const missing = v.status === "published" ? productsMissingWhy(v.guide) : [];
    if (missing.length) return { ok: false, error: missingWhyMessage(missing) };
    const guide = { ...v.guide, pairs: v.guide.pairs.filter((p) => p !== slug) };
    const row = { ...v, slug, image_key: v.image_key ?? null, guide: guide as unknown as Json };
    if (id) {
      const { data: before } = await supabase.from("hub_essentials").select("image_key").eq("id", uuid.parse(id)).maybeSingle();
      const saved = await updateOpened(supabase, "hub_essentials", id, openedAt, row);
      if (!saved.ok) return saved;
      await deleteUnusedFiles(["public", before?.image_key]);
      refresh();
      return { ...saved, data: { id } };
    }
    const { data, error } = await supabase.from("hub_essentials").insert(row).select("id").single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteEssential(id: string): Promise<Deleted> {
  try {
    const { supabase } = await permClient("travel_essentials", "delete");
    const { data: before } = await supabase.from("hub_essentials").select("image_key").eq("id", uuid.parse(id)).single();
    const { error } = await supabase.from("hub_essentials").delete().eq("id", id);
    if (error) throw error;
    const clean = await deleteUnusedFiles(["public", before?.image_key]);
    refresh();
    return deleted(clean);
  } catch (e) {
    return fail(e);
  }
}
