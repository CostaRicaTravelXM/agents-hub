"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, nullableText, permClient, uuid, type Result } from "@/lib/actions";
import { deleteFolder } from "@/lib/storage";
import { PAGE_WIDTHS, inspectBook, renderBookPage } from "@/lib/hub/books-render";
import { updateOpened, type Saved } from "@/lib/hub/stale-save";
import { deleteUnusedFiles, deleted, type Deleted } from "@/lib/hub/unused-files";
import { slugify } from "@/lib/utils";
import type { Json } from "@/lib/database.types";
import { famApplyFields, offerPitchFields } from "@/lib/hub/selling";

/* ---------- shared fields ---------- */
const status = z.enum(["draft", "published", "archived"]);
const slugField = z
  .string()
  .trim()
  .max(80)
  .optional()
  .transform((v) => v ?? "");
const mediaKey = z.string().max(500).nullable().optional();
const blankToNull = z.literal("").transform(() => null);
const httpsUrl = z
  .string()
  .trim()
  .url("Enter a full link starting with https://")
  .refine((u) => u.startsWith("https://"), "Only https links are allowed")
  .nullable()
  .optional()
  .or(blankToNull);
const httpUrl = z
  .string()
  .trim()
  .url("Enter a full link starting with https://")
  .refine((u) => /^https?:\/\//.test(u), "Only http and https links are allowed")
  .nullable()
  .optional()
  .or(blankToNull);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
  .nullable()
  .optional()
  .or(blankToNull);

type Id = { id: string };

/* ================================================================ FAM trips */
const famSegment = z.enum(["classic", "luxury", "romance", "wellness", "adventure", "family", "groups", "business"]);
const famTripSchema = z
  .object({
    title: z.string().trim().min(3, "Give the trip a title").max(160),
    slug: slugField,
    // Empty: the dates aren't set yet, and agents see "Dates to be confirmed".
    timing_label: nullableText(40),
    starts_on: isoDate,
    nights: z.coerce.number().int().min(1, "At least one night").max(30),
    regions: z.array(z.string().trim().min(1).max(60)).max(10),
    segments: z.array(famSegment).max(8),
    summary: z.string().trim().min(10, "Write a one-line summary").max(600),
    expect: nullableText(1000),
    body: z.any().optional(),
    image_key: mediaKey,
    image_alt: nullableText(200),
    cta_url: httpsUrl,
    cta_label: z.string().trim().min(2).max(40).optional().transform((v) => v || "Register interest"),
    file_key: mediaKey,
    file_name: z.string().max(260).nullable().optional(),
    file_size: z.number().int().nonnegative().nullable().optional(),
    audience: z.enum(["open", "groups"]).default("open"),
    group_ids: z.array(uuid).max(50).default([]),
    // Optional: what it costs the advisor, who can apply, until when, how many spots.
    ...famApplyFields,
    status,
  })
  .refine((v) => v.audience === "open" || v.group_ids.length > 0, {
    message: "Choose at least one group, or open the trip to all agents",
    path: ["group_ids"],
  })
  .refine((v) => !v.apply_deadline || !v.starts_on || v.apply_deadline <= v.starts_on, {
    message: "The last day to apply cannot be after the trip starts",
    path: ["apply_deadline"],
  });

export async function saveFamTrip(id: string | null, input: z.input<typeof famTripSchema>, openedAt: string | null = null): Promise<Saved<Id>> {
  // Set once this save has touched the trip: a later step that fails must not make the same form look old.
  let updatedAt: string | undefined;
  try {
    const { supabase } = await permClient("fam_trips", id ? "update" : "create");
    const { group_ids, audience, ...v } = famTripSchema.parse(input);
    const row = { ...v, slug: slugify(v.slug || v.title), body: (v.body ?? null) as Json };
    // Who can apply (the audience and its groups) is saved in one database step,
    // so a failure there leaves the trip with the audience and groups it had.
    const saveAudience = (trip: string) => supabase.rpc("hub_set_fam_trip_audience", { p_trip: trip, p_audience: audience, p_groups: audience === "groups" ? group_ids : [] });
    if (audience === "groups") {
      // A group deleted while the form was open: say so before anything is saved.
      const { count } = await supabase.from("groups").select("id", { count: "exact", head: true }).in("id", group_ids);
      if (count !== new Set(group_ids).size) return { ok: false, error: "One of the groups you chose no longer exists. Reload the page and choose the groups again." };
    }
    let tripId: string;
    if (id) {
      tripId = uuid.parse(id);
      const { data: before } = await supabase.from("hub_fam_trips").select("image_key, file_key").eq("id", tripId).maybeSingle();
      // Before the audience: an old form, or a web address another trip has, stops here with nothing saved.
      const claimed = await updateOpened(supabase, "hub_fam_trips", tripId, openedAt, { slug: row.slug }, audience === "open" ? { ...row, audience } : null);
      if (!claimed.ok) return claimed;
      updatedAt = claimed.updatedAt;
      // Then who can apply, so a trip is never published to more people than chosen.
      const { error: audienceError } = await saveAudience(tripId);
      if (audienceError) throw audienceError;
      const saved = await updateOpened(supabase, "hub_fam_trips", tripId, updatedAt, row);
      if (!saved.ok) return saved;
      updatedAt = saved.updatedAt;
      await deleteUnusedFiles(["public", before?.image_key], ["private", before?.file_key]);
    } else {
      const { data: last } = await supabase.from("hub_fam_trips").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await supabase
        .from("hub_fam_trips")
        .insert({ ...row, audience, sort_order: (last?.sort_order ?? -1) + 1 })
        .select("id")
        .single();
      if (error) throw error;
      tripId = data.id;
      const { error: audienceError } = await saveAudience(tripId);
      if (audienceError) {
        // A new group-only trip must not be left behind with no groups.
        await supabase.from("hub_fam_trips").delete().eq("id", tripId);
        throw audienceError;
      }
    }
    refresh();
    return { ok: true, data: { id: tripId }, updatedAt };
  } catch (e) {
    return { ...fail(e), updatedAt };
  }
}

export async function deleteFamTrip(id: string): Promise<Deleted> {
  try {
    const { supabase } = await permClient("fam_trips", "delete");
    const { data: t } = await supabase.from("hub_fam_trips").select("image_key, file_key").eq("id", uuid.parse(id)).single();
    const { error } = await supabase.from("hub_fam_trips").delete().eq("id", id);
    if (error) throw error;
    const clean = await deleteUnusedFiles(["public", t?.image_key], ["private", t?.file_key]);
    refresh();
    return deleted(clean);
  } catch (e) {
    return fail(e);
  }
}

/* ================================================================ offers */
const offerSchema = z
  .object({
    title: z.string().trim().min(3, "Give the offer a title").max(160),
    slug: slugField,
    excerpt: nullableText(300),
    body: z.any().optional(),
    image_key: mediaKey,
    valid_from: isoDate,
    valid_until: isoDate,
    file_key: mediaKey,
    file_name: z.string().max(260).nullable().optional(),
    file_size: z.number().int().nonnegative().nullable().optional(),
    link_url: httpUrl,
    cta_url: httpsUrl,
    cta_label: nullableText(40),
    // Optional: what an advisor needs to pitch it, and the masterclass it follows.
    ...offerPitchFields,
    status,
  })
  .refine((v) => !v.valid_from || !v.valid_until || v.valid_from <= v.valid_until, {
    message: "The offer cannot end before it starts",
    path: ["valid_until"],
  });

export async function saveOffer(id: string | null, input: z.input<typeof offerSchema>, openedAt: string | null = null): Promise<Saved<Id>> {
  try {
    const { supabase } = await permClient("offers", id ? "update" : "create");
    const v = offerSchema.parse(input);
    const row = { ...v, slug: slugify(v.slug || v.title), body: (v.body ?? null) as Json };
    if (id) {
      const { data: before } = await supabase.from("hub_offers").select("image_key, file_key").eq("id", uuid.parse(id)).maybeSingle();
      const saved = await updateOpened(supabase, "hub_offers", id, openedAt, row);
      if (!saved.ok) return saved;
      await deleteUnusedFiles(["public", before?.image_key], ["private", before?.file_key]);
      refresh();
      return { ...saved, data: { id } };
    }
    const { data: last } = await supabase.from("hub_offers").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await supabase
      .from("hub_offers")
      .insert({ ...row, sort_order: (last?.sort_order ?? -1) + 1 })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteOffer(id: string): Promise<Deleted> {
  try {
    const { supabase } = await permClient("offers", "delete");
    const { data: o } = await supabase.from("hub_offers").select("image_key, file_key").eq("id", uuid.parse(id)).single();
    const { error } = await supabase.from("hub_offers").delete().eq("id", id);
    if (error) throw error;
    const clean = await deleteUnusedFiles(["public", o?.image_key], ["private", o?.file_key]);
    refresh();
    return deleted(clean);
  } catch (e) {
    return fail(e);
  }
}

/* ================================================================ books */
const bookSchema = z.object({
  title: z.string().trim().min(2, "Give the book a title").max(160),
  slug: slugField,
  author: nullableText(160),
  description: nullableText(2000),
  cover_key: mediaKey,
  file_key: mediaKey,
  file_name: z.string().max(260).nullable().optional(),
  file_size: z.number().int().nonnegative().nullable().optional(),
  status,
});

async function refreshBookMeta(supabase: Awaited<ReturnType<typeof permClient>>["supabase"], id: string) {
  const { data: book } = await supabase.from("hub_books").select("id, file_key, file_version, page_count, page_aspect").eq("id", id).single();
  if (!book?.file_key) return { ok: false as const, error: "This book has no PDF yet." };
  try {
    const meta = await inspectBook(book);
    if (!meta) return { ok: false as const, error: "The PDF could not be read from storage." };
    // Only when it changes: an update with the same values counts as new work for an open form.
    if (book.page_count !== meta.pageCount || Number(book.page_aspect) !== meta.pageAspect) {
      const { error } = await supabase.from("hub_books").update({ page_count: meta.pageCount, page_aspect: meta.pageAspect }).eq("id", id);
      if (error) throw error;
    }
    return { ok: true as const, data: meta };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "The PDF could not be opened." };
  }
}

export async function saveBook(id: string | null, input: z.input<typeof bookSchema>, openedAt: string | null = null): Promise<Saved<Id>> {
  try {
    const { supabase } = await permClient("books", id ? "update" : "create");
    const v = bookSchema.parse(input);
    if (v.status === "published" && !v.file_key) return { ok: false, error: "Upload the PDF before publishing." };
    const row = { ...v, slug: slugify(v.slug || v.title) };
    let bookId = id;
    let fileChanged = Boolean(v.file_key);
    let updatedAt: string | undefined;
    if (id) {
      const { data: before } = await supabase.from("hub_books").select("cover_key, file_key, file_version").eq("id", uuid.parse(id)).maybeSingle();
      fileChanged = (before?.file_key ?? null) !== (v.file_key ?? null);
      const version = (before?.file_version ?? 0) + 1;
      const saved = await updateOpened(supabase, "hub_books", id, openedAt, fileChanged ? { ...row, file_version: version, page_count: null, page_aspect: null } : row);
      if (!saved.ok) return saved;
      updatedAt = saved.updatedAt;
      await deleteUnusedFiles(["public", before?.cover_key], ["private", before?.file_key]);
      // The pictures of the old PDF's pages: the new ones have their own folder.
      if (fileChanged) await deleteFolder("private", `books/${id}/`, `books/${id}/v${version}/`);
    } else {
      const { data: last } = await supabase.from("hub_books").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await supabase
        .from("hub_books")
        .insert({ ...row, sort_order: (last?.sort_order ?? -1) + 1 })
        .select("id")
        .single();
      if (error) throw error;
      bookId = data.id;
    }
    // Page count and shape come from the PDF itself; best effort, the reader copes without them.
    if (fileChanged && v.file_key && bookId) await refreshBookMeta(supabase, bookId);
    refresh();
    return { ok: true, data: { id: bookId! }, updatedAt };
  } catch (e) {
    return fail(e);
  }
}

export async function inspectBookAction(id: string): Promise<Result<{ pageCount: number; pageAspect: number }>> {
  try {
    const { supabase } = await permClient("books", "create", "update");
    const r = await refreshBookMeta(supabase, uuid.parse(id));
    if (r.ok) refresh();
    return r;
  } catch (e) {
    return fail(e);
  }
}

/**
 * Renders a few pages ahead of time so the first reader does not wait. The admin
 * form calls this repeatedly with the next page until it returns null: each call
 * stays well inside the time limit of a server function, however long the book is.
 */
export async function prepareBookPages(id: string, from: number): Promise<Result<{ next: number | null; pageCount: number }>> {
  try {
    const { supabase } = await permClient("books", "create", "update");
    const { data: book } = await supabase.from("hub_books").select("id, file_key, file_version, page_count").eq("id", uuid.parse(id)).single();
    if (!book?.file_key || !book.page_count) return { ok: false, error: "Read the PDF first." };
    const last = Math.min(book.page_count, from + 3);
    for (let page = from; page <= last; page++) {
      for (const width of PAGE_WIDTHS) await renderBookPage(book, page, width);
    }
    return { ok: true, data: { next: last < book.page_count ? last + 1 : null, pageCount: book.page_count } };
  } catch (e) {
    return fail(e);
  }
}

/** The book, and then its cover, its PDF and the pictures of its pages. */
export async function deleteBook(id: string): Promise<Deleted> {
  try {
    const { supabase } = await permClient("books", "delete");
    const { data: b, error: e0 } = await supabase.from("hub_books").select("cover_key, file_key").eq("id", uuid.parse(id)).maybeSingle();
    if (e0) throw e0;
    const { data: gone, error } = await supabase.from("hub_books").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!b || !gone.length) return { ok: false, error: "This book no longer exists." };
    const clean = await Promise.all([deleteUnusedFiles(["public", b.cover_key], ["private", b.file_key]), deleteFolder("private", `books/${id}/`)]);
    refresh();
    return deleted(clean.every(Boolean));
  } catch (e) {
    return fail(e);
  }
}

/* ================================================================ links */
const linkSchema = z.object({
  group_key: z.enum(["marketing", "home"]),
  title: z.string().trim().min(2, "Name the link").max(120),
  description: nullableText(300),
  url: z
    .string()
    .trim()
    .url("Enter a full link starting with https://")
    .refine((u) => /^https?:\/\//.test(u), "Only http and https links are allowed"),
});

export async function saveLink(id: string | null, input: z.input<typeof linkSchema>): Promise<Result<Id>> {
  try {
    const { supabase } = await permClient("links", id ? "update" : "create");
    const v = linkSchema.parse(input);
    if (id) {
      const { error } = await supabase.from("hub_links").update(v).eq("id", uuid.parse(id));
      if (error) throw error;
      refresh();
      return { ok: true, data: { id } };
    }
    const { data: last } = await supabase.from("hub_links").select("sort_order").eq("group_key", v.group_key).order("sort_order", { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await supabase
      .from("hub_links")
      .insert({ ...v, sort_order: (last?.sort_order ?? -1) + 1 })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteLink(id: string): Promise<Result> {
  try {
    const { supabase } = await permClient("links", "delete");
    const { error } = await supabase.from("hub_links").delete().eq("id", uuid.parse(id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
