import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Two people, or two tabs, on the same record; and what happens to the files. The database here
 * is a few rows in memory that follow the filters, and every update moves updated_at.
 */
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, clock: 0, rpc: [] as [string, Row][], refuseRpc: "", files: [] as string[], stuck: "" }));

vi.mock("@/lib/storage", () => ({
  deleteObject: async (_bucket: string, key: string) => {
    if (key === db.stuck) return false;
    db.files = db.files.filter((f) => f !== key);
    return true;
  },
  deleteFolder: async (_bucket: string, folder: string, keep?: string) => {
    db.files = db.files.filter((f) => !f.startsWith(folder) || (keep && f.startsWith(keep)));
    return true;
  },
}));

const client = vi.hoisted(() => () => ({
  from: (table: string) => {
    let op = "select";
    let values: Row = {};
    const tests: ((r: Row) => boolean)[] = [];
    let one = false;
    const builder: Record<string, unknown> = {
      select: () => builder,
      order: () => builder,
      limit: () => builder,
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), builder),
      in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), builder),
      update: (v: Row) => ((op = "update"), (values = JSON.parse(JSON.stringify(v))), builder),
      delete: () => ((op = "delete"), builder),
      maybeSingle: () => ((one = true), builder),
      single: () => ((one = true), builder),
      then: (resolve: (v: unknown) => void) => {
        const rows = db.tables[table] ?? [];
        const hit = rows.filter((r) => tests.every((t) => t(r)));
        if (op === "update") hit.forEach((r) => Object.assign(r, values, { updated_at: `t${++db.clock}` }));
        if (op === "delete") db.tables[table] = rows.filter((r) => !hit.includes(r));
        const data = hit.map((r) => ({ ...r }));
        resolve({ data: one ? (data[0] ?? null) : data, count: data.length, error: null });
      },
    };
    return builder;
  },
  rpc: async (name: string, args: Row) => {
    db.rpc.push([name, args]);
    if (db.refuseRpc === name) return { data: null, error: { message: "connection lost" } };
    // The files some record still has, as the database function answers.
    const used = JSON.stringify(db.tables);
    return { data: name === "hub_files_in_use" ? (args.p_keys as string[]).filter((k) => used.includes(k)) : null, error: null };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: client }));
vi.mock("@/lib/hub/books-render", () => ({ PAGE_WIDTHS: [800], inspectBook: async () => ({ pageCount: 3, pageAspect: 0.7 }), renderBookPage: async () => null }));
vi.mock("@/lib/actions", async (original) => {
  const as = async () => ({ supabase: client(), viewer: { id: "staff" } });
  return { ...(await original<typeof import("@/lib/actions")>()), permClient: as, adminClient: as, staffClient: as };
});
vi.mock("@/lib/auth", () => ({ can: () => true, isAdmin: () => true, isStaff: () => true, getViewer: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn(), revalidatePath: vi.fn() }));

import { deleteCourse, setCourseAccess, updateLesson } from "@/app/actions/admin";
import { deleteBook, saveBook, saveFamTrip, saveOffer } from "@/app/actions/hub-admin";
import { saveHomeRightBanner, saveHomeTopBanner } from "@/app/actions/home-admin";
import { saveFaq } from "@/app/actions/faqs-admin";

const id = (n: number) => `0b0e7a2e-6d2c-4d0e-9a51-0a7d0d1d4c0${n}`;
const picture = (n: number) => `images/home/0b0e7a2${n}-6d2c-4d0e.webp`;
beforeEach(() => Object.assign(db, { tables: {}, clock: 0, rpc: [], refuseRpc: "", files: [], stuck: "" }));

describe("a form that was open while somebody else saved", () => {
  const offer = (title: string, image: string | null = null) => ({ title, slug: "offer", excerpt: "", image_key: image, valid_from: null, valid_until: null, file_key: null, link_url: null, cta_url: null, cta_label: "", nights: null, places: [], ideal_client: "", included: [], not_included: [], course_id: null, status: "draft" as const });

  it("saves nothing and keeps the newer file; the person who saved last goes on saving", async () => {
    db.tables.hub_offers = [{ id: id(1), title: "Old", image_key: "images/old.webp", updated_at: "t0" }];
    db.files = ["images/old.webp", "images/new.webp", "images/late.webp"];
    const first = await saveOffer(id(1), offer("From tab one", "images/new.webp"), "t0");
    expect(first).toMatchObject({ ok: true, updatedAt: "t1" });
    expect(db.files).not.toContain("images/old.webp");

    expect(await saveOffer(id(1), offer("From tab two", "images/late.webp"), "t0")).toMatchObject({ ok: false, stale: "changed" });
    expect(db.tables.hub_offers[0]).toMatchObject({ title: "From tab one", image_key: "images/new.webp" });
    expect(db.files).toContain("images/new.webp");

    expect(await saveOffer(id(1), offer("Tab one again", "images/new.webp"), first.updatedAt!)).toMatchObject({ ok: true });
  });

  it("a save whose answer was lost on the way is not taken for somebody else's", async () => {
    db.tables.hub_offers = [{ id: id(1), title: "Old", updated_at: "t0" }];
    await saveOffer(id(1), offer("Mine"), "t0");
    expect(await saveOffer(id(1), offer("Mine"), "t0")).toMatchObject({ ok: true, updatedAt: "t1" });
  });

  it("says so when the record was deleted", async () => {
    db.tables.hub_faqs = [];
    expect(await saveFaq(id(1), { category_id: id(2), question: "Is it far?", answer: "No.", status: "draft" }, "t0")).toMatchObject({ ok: false, stale: "gone" });
  });

  it("a quiz lesson is refused even when the lesson's own fields are the same: the questions may be newer", async () => {
    const lesson = { title: "Quiz", duration_seconds: null, required_completion_pct: 90, is_required: true };
    db.tables.lessons = [{ id: id(1), type: "quiz", ...lesson, updated_at: "t0" }];
    expect(await updateLesson(id(1), lesson, "t0")).toMatchObject({ ok: true });
    expect(await updateLesson(id(1), lesson, "t0")).toMatchObject({ ok: false, stale: "changed" });
  });

  const trip = { title: "Osa trip", slug: "osa", nights: 5, apply_deadline: null, spots: null, regions: [], segments: [], summary: "Five nights in Osa", image_key: null, file_key: null, audience: "open" as const, group_ids: [], status: "published" as const };
  it("a FAM trip is checked before its audience is opened to more people", async () => {
    db.tables.hub_fam_trips = [{ id: id(1), title: "Newer", slug: "osa", audience: "groups", updated_at: "t5" }];
    expect(await saveFamTrip(id(1), trip, "t0")).toMatchObject({ ok: false, stale: "changed" });
    expect(db.rpc).toEqual([]);
  });
  it("a FAM trip whose audience could not be saved can be tried again from the same form", async () => {
    db.tables.hub_fam_trips = [{ id: id(1), title: "Old", slug: "osa", audience: "groups", updated_at: "t0" }];
    db.refuseRpc = "hub_set_fam_trip_audience";
    const failed = await saveFamTrip(id(1), trip, "t0");
    expect(failed).toMatchObject({ ok: false, updatedAt: "t1" });
    expect(db.tables.hub_fam_trips[0].title).toBe("Old");
    db.refuseRpc = "";
    expect(await saveFamTrip(id(1), trip, failed.updatedAt!)).toMatchObject({ ok: true });
    expect(db.tables.hub_fam_trips[0].title).toBe("Osa trip");
  });

  it("Access of a course: a group somebody else added is not taken away by an old form", async () => {
    db.tables.courses = [{ id: id(1), status: "published", visibility: "groups" }];
    db.tables.course_groups = [id(2), id(3)].map((group_id) => ({ course_id: id(1), group_id }));
    const opened = { status: "published" as const, visibility: "groups" as const, groupIds: [id(2)] };
    expect(await setCourseAccess(id(1), { ...opened, status: "draft" }, opened)).toMatchObject({ ok: false, stale: "changed" });
    expect(db.tables.courses[0].status).toBe("published");
  });

  it("Home: two people can save two parts, but not the same one", async () => {
    const banner = (n: number) => ({ image_key: picture(n), link: null });
    const none = { image_key: null, link: null };
    const slides = { seconds: 6, slides: [{ image_key: picture(3), link: "/offers", until: null }] };
    db.tables.hub_home_settings = [{ id: true, layout: {}, top_banner: {}, right_banner: {}, updated_at: "t0" }];
    db.files = [picture(1), picture(2), picture(3)];
    expect(await saveHomeTopBanner(slides, { seconds: 6, slides: [] })).toMatchObject({ ok: true, data: slides });
    expect(await saveHomeRightBanner(banner(1), none)).toMatchObject({ ok: true });
    expect(await saveHomeRightBanner(banner(2), none)).toMatchObject({ ok: false, stale: "changed" });
    expect(db.tables.hub_home_settings[0].right_banner).toEqual(banner(1));
    expect(await saveHomeRightBanner(banner(2), banner(1))).toMatchObject({ ok: true });
    expect(db.files).toEqual([picture(2), picture(3)]);
  });
});

describe("files", () => {
  it("a deleted course takes its files along, except one that another lesson uses", async () => {
    db.tables.courses = [
      {
        id: id(1),
        cover_key: "covers/a.webp",
        modules: [{ cover_key: null, lessons: [{ video_key: "videos/a.mp4", poster_key: "posters/a.webp", file_key: null }, { video_key: "videos/shared.mp4", poster_key: null, file_key: "docs/a.pdf" }] }],
        resources: [{ file_key: "docs/rates.pdf" }],
      },
    ];
    db.tables.lessons = [{ id: id(9), video_key: "videos/shared.mp4" }];
    db.files = ["covers/a.webp", "videos/a.mp4", "posters/a.webp", "videos/shared.mp4", "docs/a.pdf", "docs/rates.pdf", "docs/other.pdf"];
    expect(await deleteCourse(id(1))).toEqual({ ok: true });
    expect(db.files).toEqual(["videos/shared.mp4", "docs/other.pdf"]);
  });

  it("a file that will not go does not undo the deletion, and is said", async () => {
    db.tables.hub_books = [{ id: id(1), cover_key: "covers/b.webp", file_key: "docs/b.pdf" }];
    db.files = ["covers/b.webp", "docs/b.pdf", `books/${id(1)}/v1/1-800.webp`];
    db.stuck = "docs/b.pdf";
    expect(await deleteBook(id(1))).toMatchObject({ ok: true, note: expect.stringContaining("still in storage") });
    expect(db.tables.hub_books).toEqual([]);
    expect(db.files).toEqual(["docs/b.pdf"]);
  });

  it("when it cannot be known what is in use, no file is touched", async () => {
    db.tables.hub_books = [{ id: id(1), cover_key: "covers/b.webp", file_key: null }];
    db.files = ["covers/b.webp"];
    db.refuseRpc = "hub_files_in_use";
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteBook(id(1))).toMatchObject({ ok: true, note: expect.any(String) });
    expect(db.files).toEqual(["covers/b.webp"]);
  });

  it("a new PDF removes the old one and its page pictures; saving again does not", async () => {
    const book = { title: "Guide", slug: "guide", author: null, description: null, cover_key: null, file_name: null, file_size: null, status: "draft" as const };
    db.tables.hub_books = [{ id: id(1), file_key: "docs/one.pdf", cover_key: null, file_version: 2, updated_at: "t0" }];
    db.files = ["docs/one.pdf", "docs/two.pdf", `books/${id(1)}/v2/1-800.webp`, `books/${id(1)}/v3/1-800.webp`, `books/${id(1)}/v30/1-800.webp`, `books/${id(2)}/v2/1-800.webp`];
    const saved = await saveBook(id(1), { ...book, file_key: "docs/two.pdf" }, "t0");
    expect(saved).toMatchObject({ ok: true });
    const left = ["docs/two.pdf", `books/${id(1)}/v3/1-800.webp`, `books/${id(2)}/v2/1-800.webp`];
    expect(db.files).toEqual(left);
    expect(db.tables.hub_books[0]).toMatchObject({ file_version: 3, page_count: 3 });
    await saveBook(id(1), { ...book, title: "Guide, again", file_key: "docs/two.pdf" }, String(db.tables.hub_books[0].updated_at));
    expect(db.tables.hub_books[0]).toMatchObject({ title: "Guide, again", file_version: 3 });
    expect(db.files).toEqual(left);
  });
});
