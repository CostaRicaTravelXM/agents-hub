import { beforeEach, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, failFrom: -1, orders: [] as string[] }));
vi.mock("@/lib/auth", () => ({ can: () => true, getViewer: async () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      let range: [number, number] = [0, 999];
      const builder: Record<string, unknown> = new Proxy({}, {
        get: (_t, prop: string) => {
          // The database never answers more than 1,000 rows at once.
          if (prop === "then") return (resolve: (v: unknown) => void) => resolve(range[0] === db.failFrom ? { data: null, error: { message: "timeout" } } : { data: (db.tables[table] ?? []).slice(range[0], Math.min(range[1], range[0] + 999) + 1), error: null });
          return (...args: unknown[]) => {
            if (prop === "range") range = args as [number, number];
            if (prop === "order") db.orders.push(`${table}.${args[0]}`);
            return builder;
          };
        },
      });
      return builder;
    },
  }),
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/admin/export/route";

const get = (type: string) => GET(new NextRequest(`http://localhost/api/admin/export?type=${type}`));
const people = Array.from({ length: 2300 }, (_, i) => ({ id: `u${i}`, email: `a${i}@x.test`, learning_seconds: 0 }));

beforeEach(() => {
  Object.assign(db, { tables: { agent_summary: people, hub_advisor_intake: people.map((p) => ({ user_id: p.id, has_client_now: true })), enrollments: people.map((p) => ({ id: p.id, profile: { email: p.email, role: "agent" }, course: { title: "Birds" } })) }, failFrom: -1, orders: [] });
});

it("everyone is in the download, with the answers they gave", async () => {
  const lines = (await (await get("agents")).text()).split("\r\n");
  expect(lines).toHaveLength(2301);
  expect(lines[2300]).toContain("a2299@x.test");
  expect(lines[2300]).toContain("Yes");
  // Without a last word on ties, a person could come twice and another never.
  expect(db.orders).toEqual(expect.arrayContaining(["agent_summary.id", "hub_advisor_intake.user_id"]));
  expect((await (await get("enrollments")).text()).split("\r\n")).toHaveLength(2301);
});

it.each(["agents", "enrollments"])("%s: a page that cannot be read is an error, never a short file", async (type) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.failFrom = 1000;
  const res = await get(type);
  expect(res.status).toBe(500);
  expect(res.headers.get("Content-Disposition")).toBeNull();
  expect(await res.text()).toContain("could not be made");
});
