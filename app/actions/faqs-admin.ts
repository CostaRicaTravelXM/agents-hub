"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail as failBase, permClient, uuid, type Result } from "@/lib/actions";
import { moveInOrder, sortByOrder } from "@/lib/hub/faqs";
import { staleSave, updateOpened, type Saved } from "@/lib/hub/stale-save";
import { slugify } from "@/lib/utils";

type Id = { id: string };
type Client = Awaited<ReturnType<typeof permClient>>["supabase"];

/** The shared wording, plus the two mistakes only FAQs can make. */
function fail(e: unknown) {
  const r = failBase(e);
  if (/hub_faqs_question_idx/.test(r.error)) return { ok: false as const, error: "That question is already in this category.", field: "question" };
  if (/hub_faq_categories_(name_idx|slug_key)/.test(r.error)) return { ok: false as const, error: "There is already a category with that name.", field: "name" };
  return r;
}

const direction = z.enum(["up", "down"]);

/** Writes 0, 1, 2… to the rows whose place changed. */
async function saveOrder(supabase: Client, table: "hub_faqs" | "hub_faq_categories", ids: string[], before: Map<string, number>) {
  const results = await Promise.all(ids.map((id, i) => (before.get(id) === i ? null : supabase.from(table).update({ sort_order: i }).eq("id", id))));
  const failed = results.find((r) => r?.error);
  if (failed?.error) throw failed.error;
}

/* ================================================================ questions */
const faqSchema = z.object({
  category_id: z.string().uuid("Choose a category"),
  question: z.string().trim().min(5, "Write the question").max(300, "Keep the question under 300 characters"),
  answer: z.string().trim().min(1, "Write the answer").max(6000, "Keep the answer under 6,000 characters"),
  status: z.enum(["draft", "published", "archived"]),
});

export async function saveFaq(id: string | null, input: z.input<typeof faqSchema>, openedAt: string | null = null): Promise<Saved<Id>> {
  try {
    const { supabase } = await permClient("faqs", id ? "update" : "create");
    const v = faqSchema.parse(input);
    if (id) {
      const { data: before, error: missing } = await supabase.from("hub_faqs").select("category_id").eq("id", uuid.parse(id)).maybeSingle();
      if (missing) throw missing;
      if (!before) return staleSave("gone");
      // A question moved to another category goes to the end of it.
      const moved = before.category_id !== v.category_id;
      const saved = await updateOpened(supabase, "hub_faqs", id, openedAt, moved ? { ...v, sort_order: await nextFaqOrder(supabase, v.category_id) } : v);
      if (!saved.ok) return saved;
      refresh();
      return { ...saved, data: { id } };
    }
    const { data, error } = await supabase
      .from("hub_faqs")
      .insert({ ...v, sort_order: await nextFaqOrder(supabase, v.category_id) })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

async function nextFaqOrder(supabase: Client, categoryId: string) {
  const { data: last } = await supabase.from("hub_faqs").select("sort_order").eq("category_id", categoryId).order("sort_order", { ascending: false }).limit(1).maybeSingle();
  return (last?.sort_order ?? -1) + 1;
}

export async function deleteFaq(id: string): Promise<Result> {
  try {
    const { supabase } = await permClient("faqs", "delete");
    const { error } = await supabase.from("hub_faqs").delete().eq("id", uuid.parse(id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The quick switch on the list: show a question to advisors, or hide it again. */
export async function setFaqPublished(id: string, published: boolean): Promise<Result> {
  try {
    const { supabase } = await permClient("faqs", "update");
    const { error } = await supabase
      .from("hub_faqs")
      .update({ status: z.boolean().parse(published) ? "published" : "draft" })
      .eq("id", uuid.parse(id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** One step up or down among the questions of the same category. */
export async function moveFaq(id: string, dir: "up" | "down"): Promise<Result> {
  try {
    const { supabase } = await permClient("faqs", "update");
    const d = direction.parse(dir);
    const { data: row, error: missing } = await supabase.from("hub_faqs").select("category_id").eq("id", uuid.parse(id)).single();
    if (missing) throw missing;
    const { data: rows, error } = await supabase.from("hub_faqs").select("id, sort_order, created_at").eq("category_id", row.category_id).limit(2000);
    if (error) throw error;
    const ordered = sortByOrder(rows);
    const next = moveInOrder(ordered.map((r) => r.id), id, d);
    if (next) await saveOrder(supabase, "hub_faqs", next, new Map(ordered.map((r) => [r.id, r.sort_order])));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ================================================================ categories */
const categorySchema = z.object({
  name: z.string().trim().min(2, "Name the category").max(60, "Keep the name under 60 characters"),
  note: z
    .string()
    .trim()
    .max(500, "Keep the note under 500 characters")
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function saveFaqCategory(id: string | null, input: z.input<typeof categorySchema>): Promise<Result<Id>> {
  try {
    const { supabase } = await permClient("faqs", id ? "update" : "create");
    const v = categorySchema.parse(input);
    if (id) {
      // The slug stays, so links to a category keep working after a rename.
      const { error } = await supabase.from("hub_faq_categories").update(v).eq("id", uuid.parse(id));
      if (error) throw error;
      refresh();
      return { ok: true, data: { id } };
    }
    const { data: existing, error: listError } = await supabase.from("hub_faq_categories").select("slug, sort_order");
    if (listError) throw listError;
    const taken = new Set(existing.map((c) => c.slug));
    const base = slugify(v.name).slice(0, 60).replace(/-+$/, "") || "category";
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    const { data, error } = await supabase
      .from("hub_faq_categories")
      .insert({ ...v, slug, sort_order: Math.max(-1, ...existing.map((c) => c.sort_order)) + 1 })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteFaqCategory(id: string): Promise<Result> {
  try {
    const { supabase } = await permClient("faqs", "delete");
    const { count, error: countError } = await supabase.from("hub_faqs").select("id", { count: "exact", head: true }).eq("category_id", uuid.parse(id));
    if (countError) throw countError;
    if (count) return { ok: false, error: `This category still has ${count} ${count === 1 ? "question" : "questions"}. Move or delete them first.` };
    const { error } = await supabase.from("hub_faq_categories").delete().eq("id", id);
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function moveFaqCategory(id: string, dir: "up" | "down"): Promise<Result> {
  try {
    const { supabase } = await permClient("faqs", "update");
    const d = direction.parse(dir);
    const { data: rows, error } = await supabase.from("hub_faq_categories").select("id, sort_order, created_at");
    if (error) throw error;
    const ordered = sortByOrder(rows);
    const next = moveInOrder(ordered.map((r) => r.id), uuid.parse(id), d);
    if (next) await saveOrder(supabase, "hub_faq_categories", next, new Map(ordered.map((r) => [r.id, r.sort_order])));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
