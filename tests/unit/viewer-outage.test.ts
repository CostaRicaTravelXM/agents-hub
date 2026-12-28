import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { getViewer } from "@/lib/auth";
import { getQuoteThread, listMyQuotes, listOpenQuotes } from "@/lib/hub/quotes";

// The real client, signed in, with a pretend database behind it that always gives this answer.
const db = vi.hoisted(() => ({ status: 200, body: "[]" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const client = createClient("http://localhost", "test", {
      auth: { persistSession: false },
      global: { fetch: async () => new Response(db.body, { status: db.status, headers: { "content-type": "application/json", "content-range": "*/0" } }) },
    });
    vi.spyOn(client.auth, "getClaims").mockResolvedValue({ data: { claims: { sub: "u" } }, error: null } as never);
    return client;
  },
}));
const answer = (status: number, code: string) => Object.assign(db, { status, body: JSON.stringify({ message: code, code }) });
afterEach(() => void Object.assign(db, { status: 200, body: "[]" }));

describe("an outage is not signing out", () => {
  it("the database does not answer: an error, so the page offers Try again", async () => {
    answer(500, "XX000");
    await expect(getViewer()).rejects.toMatchObject({ code: "XX000" });
    await expect(listOpenQuotes("u")).rejects.toMatchObject({ code: "XX000" });
    await expect(getQuoteThread(1)).rejects.toMatchObject({ code: "XX000" });
    await expect(listMyQuotes("u", { closed: false, from: 0, to: 9 })).rejects.toMatchObject({ code: "XX000" });
  });

  it("an expired session, or no account: signed out", async () => {
    expect(await getViewer()).toBeNull();
    answer(401, "PGRST301");
    expect(await getViewer()).toBeNull();
  });

  it("a page past the last one is only empty", async () => {
    answer(416, "PGRST103");
    expect(await listMyQuotes("u", { closed: false, from: 900, to: 909 })).toEqual({ rows: [], total: 0 });
  });
});
