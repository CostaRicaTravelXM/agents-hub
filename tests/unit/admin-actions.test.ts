import { beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the database that keeps every call, and can refuse one kind of write. */
type Call = { table: string; op: string; values?: unknown; filters: unknown[][] };
const db = vi.hoisted(() => ({ calls: [] as Call[], refuse: "", rows: (() => []) as (call: Call) => unknown, rpc: vi.fn(async (): Promise<{ error: { message: string } | null }> => ({ error: null })) }));
vi.mock("@/lib/actions", async (original) => {
  const from = (table: string) => {
    const call: Call = { table, op: "select", filters: [] };
    const builder: Record<string, unknown> = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") {
          db.calls.push(call);
          return (resolve: (v: unknown) => void) => resolve(db.refuse === `${table}.${call.op}` ? { data: null, error: { message: "connection lost" } } : { data: db.rows(call), error: null });
        }
        return (...args: unknown[]) => {
          if (["insert", "upsert", "update", "delete"].includes(prop)) Object.assign(call, { op: prop, values: args[0] });
          else call.filters.push([prop, ...args]);
          return builder;
        };
      },
    });
    return builder;
  };
  const client = async () => ({ supabase: { from, rpc: db.rpc }, viewer: { id: "staff", profile: { role: "admin" } } });
  return { ...(await original<typeof import("@/lib/actions")>()), permClient: client, staffClient: client, adminClient: client };
});
vi.mock("@/lib/auth", () => ({ can: () => true, isAdmin: () => true, isStaff: () => true, getViewer: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn(), revalidatePath: vi.fn() }));

import { addGroupMembers, reorder, saveQuiz, setCourseAccess, setGroupCourses, updateModule } from "@/app/actions/admin";

const A = "0b0e7a2e-6d2c-4d0e-9a51-0a7d0d1d4c11";
const B = "0b0e7a2e-6d2c-4d0e-9a51-0a7d0d1d4c22";
const writes = (table: string) => db.calls.filter((c) => c.table === table && c.op !== "select");

beforeEach(() => Object.assign(db, { calls: [], refuse: "", rows: (c: Call) => (c.table === "quizzes" ? { id: "quiz-1" } : c.table === "courses" ? { status: "draft", visibility: "public" } : []) }));

describe("a list saved as a whole", () => {
  const saves = [
    { name: "a course's groups", table: "course_groups", save: () => setCourseAccess(A, { status: "published", visibility: "groups", groupIds: [B] }, { status: "draft", visibility: "public", groupIds: [] }) },
    { name: "a module's requirements", table: "module_requirements", save: () => updateModule(A, { title: "Intro", requiredModuleIds: [B] }) },
    { name: "a group's courses", table: "course_groups", save: () => setGroupCourses(A, [B]) },
    {
      name: "a quiz's questions", table: "quiz_questions",
      save: () => saveQuiz(A, { passing_score: 80, max_attempts: null, shuffle_questions: false, questions: [{ id: B, prompt: "Capital?", type: "single", options: [{ id: "a", text: "San José" }, { id: "b", text: "Liberia" }], correct: ["a"] }] }),
    },
  ];

  it.each(saves)("$name: the new rows go in first, then only the others are removed", async ({ table, save }) => {
    expect(await save()).toEqual({ ok: true });
    expect(writes(table).map((c) => c.op)).toEqual(["upsert", "delete"]);
    expect(writes(table)[1].filters.at(-1)).toEqual(["not", expect.any(String), "in", `(${B})`]);
  });

  it.each(saves)("$name: when the new rows are refused, nothing is removed", async ({ table, save }) => {
    db.refuse = `${table}.upsert`;
    expect(await save()).toMatchObject({ ok: false });
    expect(writes(table).map((c) => c.op)).toEqual(["upsert"]);
  });

  it.each(saves)("$name: a removal that failed is not called saved", async ({ table, save }) => {
    db.refuse = `${table}.delete`;
    expect(await save()).toMatchObject({ ok: false });
  });

  it("saving a new question twice writes the same question", async () => {
    await saves[3].save();
    await saves[3].save();
    expect(writes("quiz_questions").filter((c) => c.op === "upsert").map((c) => (c.values as { id: string }[])[0].id)).toEqual([B, B]);
  });
});

it("the order of a list goes to the database in one step, and a refusal is said", async () => {
  expect(await reorder("hub_books", [A, B])).toEqual({ ok: true });
  expect(db.rpc.mock.calls).toEqual([["hub_reorder", { p_table: "hub_books", p_ids: [A, B] }]]);
  db.rpc.mockResolvedValueOnce({ error: { message: "Someone changed this list" } });
  expect(await reorder("hub_books", [A, B])).toEqual({ ok: false, error: "Someone changed this list" });
});

it("looks up a long list of group members a hundred at a time", async () => {
  // Half of them are in the group already: the database answers only with the rows it wrote.
  db.rows = (c) => (c.table === "group_members" ? Array.from({ length: 115 }, (_, i) => ({ user_id: i })) : c.table === "profiles" ? (c.filters.find((f) => f[0] === "in")![2] as string[]).map((email) => ({ id: email, email })) : []);
  const emails = Array.from({ length: 230 }, (_, i) => `a${i}@x.test`);
  expect(await addGroupMembers(A, emails.join("\n"))).toEqual({ ok: true, data: { added: 115, already: 115, missing: [] } });
  expect(db.calls.filter((c) => c.table === "profiles").map((c) => (c.filters.find((f) => f[0] === "in")![2] as string[]).length)).toEqual([100, 100, 30]);
});
