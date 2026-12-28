import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { getCatalog, getCourseDetail, getLearningTime, getMyCertificates } from "@/lib/queries";
import { countBooks, getBook, getFamTripForPage, getOfferForPage, listBooks, listCurrentOffers, listFamTrips, listLinks } from "@/lib/hub/queries";
import { getEssential, listEssentials } from "@/lib/hub/essentials-queries";
import { orNull } from "@/lib/or-null";

// The real client with a pretend database behind it: down (500), or with nothing in it.
const db = vi.hoisted(() => ({ down: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () =>
    createClient("http://localhost", "test", {
      auth: { persistSession: false },
      global: {
        fetch: async () =>
          db.down
            ? new Response(JSON.stringify({ message: "database is down", code: "XX000" }), { status: 500 })
            : new Response("[]", { status: 200, headers: { "content-range": "*/0", "content-type": "application/json" } }),
      },
    }),
}));
vi.mock("@/lib/auth", () => ({ requireViewer: async () => ({ id: "u", profile: { role: "agent" }, permissions: [] }), isStaff: () => false, can: () => false }));

const lists = { getCatalog: () => getCatalog("u"), getMyCertificates: () => getMyCertificates("u"), getLearningTime: () => getLearningTime("u"), listFamTrips, listCurrentOffers, listBooks: () => listBooks("u"), listLinks: () => listLinks("marketing"), listEssentials };
const single = { getCourseDetail: () => getCourseDetail("x", "u"), getBook: () => getBook("x"), getEssential: () => getEssential("x"), getFamTripForPage: () => getFamTripForPage("x", false), getOfferForPage: () => getOfferForPage("x", false) };

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("when the database does not answer", () => {
  it("every read is an error, never an empty page or a not found", async () => {
    db.down = true;
    for (const [name, read] of Object.entries({ ...lists, ...single, countBooks })) await expect(read(), name).rejects.toMatchObject({ message: "database is down" });
  });

  it("what is really empty or missing stays so", async () => {
    db.down = false;
    for (const [name, read] of Object.entries(lists)) expect(await read(), name).toEqual([]);
    for (const [name, read] of Object.entries(single)) expect(await read(), name).toBeNull();
    expect(await countBooks()).toBe(0);
  });

  it("on Home only the section that failed is missing", async () => {
    db.down = true;
    expect(await Promise.all([orNull("offers", listCurrentOffers()), orNull("other", Promise.resolve(3))])).toEqual([null, 3]);
    // The sign-in redirect is not a failure: it must still happen.
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
    await expect(orNull("offers", Promise.reject(redirect))).rejects.toBe(redirect);
  });
});
