import { describe, expect, it } from "vitest";
import { adminMenu } from "@/components/admin/admin-menu";
import { FULL_ACCESS, MODULES, type Permissions } from "@/lib/permissions";

const show = (permissions: Permissions, { isAdmin = false, advanced = false, pathname = "/admin/my-day" } = {}) => {
  const menu = adminMenu({ isAdmin, permissions, advanced, pathname });
  return { ...menu, labels: menu.groups.flatMap((g) => g.items.map((i) => i.label)) };
};
const DAILY = ["My day", "Quotes", "Agents", "Notifications", "Home"];

describe("the Admin menu", () => {
  it("is the everyday five for an admin, and everything in Advanced", () => {
    expect(show(FULL_ACCESS, { isAdmin: true })).toMatchObject({ labels: DAILY, shorter: true });
    const all = show(FULL_ACCESS, { isAdmin: true, advanced: true });
    expect(all.labels.slice(0, 5)).toEqual(DAILY);
    expect(all.labels).toHaveLength(MODULES.length + 6); // My day, Team, Roles, Quote settings and two tools have no area of their own.
  });

  it("has a line for every area a role can open", () => {
    const hrefs = show(FULL_ACCESS, { isAdmin: true, advanced: true }).groups.flatMap((g) => g.items.map((i) => i.href));
    expect(MODULES.map((m) => m.href).filter((h) => !hrefs.includes(h))).toEqual([]);
  });

  it("always shows the page that is open, and marks only that one", () => {
    const menu = show(FULL_ACCESS, { isAdmin: true, pathname: "/admin/lessons/1" });
    expect(menu.labels).toEqual([...DAILY, "Courses"]);
    expect(menu.active).toBe("/admin/courses");
    expect(show(FULL_ACCESS, { isAdmin: true, pathname: "/admin/quotes/daily-email" }).active).toBe("/admin/quotes/daily-email");
    expect(show(FULL_ACCESS, { isAdmin: true, pathname: "/admin/quotes/12" }).active).toBe("/admin/quotes");
  });

  it("keeps the editors of someone who writes content among the everyday areas", () => {
    const writer = show({ quotes: ["read", "update"], home: ["read", "update"], offers: ["read", "create", "update"], courses: ["read", "update"], overview: ["read"], groups: ["read"] });
    expect(writer.labels).toEqual(["My day", "Quotes", "Home", "Offers", "Courses"]);
    expect(writer.shorter).toBe(true);
  });

  it("hides nothing from a role with no everyday areas, and offers no choice then", () => {
    expect(show({ overview: ["read"], reports: ["read"] }, { pathname: "/admin/overview" })).toMatchObject({ labels: ["Overview", "Reports"], shorter: false });
    expect(show({ agents: ["read"] })).toMatchObject({ labels: ["Agents"], shorter: false });
  });

  it("never offers what the role cannot open", () => {
    expect(show({ offers: ["read"] }, { advanced: true, pathname: "/admin/team" }).labels).toEqual(["Offers"]);
  });
});
