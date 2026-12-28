import { describe, expect, it } from "vitest";
import { FULL_ACCESS, MODULES, allows, allowsAny, canUpload, moduleForPath, normalizePermissions, readableModules, summarizePermissions } from "@/lib/permissions";

describe("normalizePermissions", () => {
  it("keeps only known areas and the actions each area offers", () => {
    expect(normalizePermissions({ books: ["read", "fly"], salaries: ["read"], overview: ["read", "delete"], agents: ["read", "create", "update"] })).toEqual({
      books: ["read"],
      overview: ["read"],
      agents: ["read", "create"],
    });
  });

  it("adds View to anyone who can create, edit or delete", () => {
    expect(normalizePermissions({ books: ["update"], links: ["delete", "create"] })).toEqual({ books: ["read", "update"], links: ["read", "create", "delete"] });
  });

  it("treats anything that is not a permissions object as no access", () => {
    for (const bad of [null, undefined, "all", 7, ["books"], { books: "read" }, { books: [] }]) expect(normalizePermissions(bad)).toEqual({});
  });
});

describe("allows", () => {
  const librarian = normalizePermissions({ books: ["read"], links: ["read", "update"] });

  it("answers per area and action", () => {
    expect(allows(librarian, "books", "read")).toBe(true);
    expect(allows(librarian, "books", "update")).toBe(false);
    expect(allows(librarian, "courses", "read")).toBe(false);
    expect(allowsAny(librarian, "links", "create", "update")).toBe(true);
    expect(allowsAny(librarian, "books", "create", "update", "delete")).toBe(false);
  });

  it("lets a role upload only when it can add or change something", () => {
    expect(canUpload(normalizePermissions({ books: ["read"], courses: ["read"] }))).toBe(false);
    expect(canUpload(librarian)).toBe(true);
    expect(canUpload({})).toBe(false);
  });

  it("gives admins every action every area offers", () => {
    for (const m of MODULES) for (const a of m.actions) expect(allows(FULL_ACCESS, m.key, a)).toBe(true);
    expect(allows(FULL_ACCESS, "overview", "delete")).toBe(false);
  });
});

describe("what a role is shown", () => {
  it("lists the areas it can open in menu order", () => {
    expect(readableModules(normalizePermissions({ links: ["read"], courses: ["read"] })).map((m) => m.key)).toEqual(["courses", "links"]);
  });

  it("describes a role in a few words", () => {
    expect(summarizePermissions({})).toBe("No access to Admin");
    expect(summarizePermissions(FULL_ACCESS)).toBe("Full access");
    expect(summarizePermissions(normalizePermissions({ books: ["read"], offers: ["read"] }))).toBe("View only: Offers, Books");
    expect(summarizePermissions(normalizePermissions({ books: ["read", "update"], offers: ["read"] }))).toBe("Offers, Books");
  });

  it("knows which area an Admin address belongs to", () => {
    expect(moduleForPath("/admin/overview")).toBe("overview");
    expect(moduleForPath("/admin/books/new")).toBe("books");
    expect(moduleForPath("/admin/fam-trips/123")).toBe("fam_trips");
    expect(moduleForPath("/admin/lessons/123")).toBe("courses");
    expect(moduleForPath("/admin/team")).toBeNull();
    expect(moduleForPath("/admin/roles/new")).toBeNull();
    expect(moduleForPath("/admin/bookshelf")).toBeNull();
  });
});
