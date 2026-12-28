import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOURS, tourDue, type Tour, type TourName } from "@/lib/hub/tours";

const all = Object.entries(TOURS) as [TourName, Tour][];
const code = ["app", "components"]
  .flatMap((dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(join(dir, f), "utf8")))
  .join("\n");
/** Every name after data-tour= or tour=, also inside {condition ? "name" : …}. */
const anchors = new Set([...code.matchAll(/\b(?:data-)?tour=(?:"([^"]+)"|\{([^}]*)\})/g)].flatMap((m) => (m[1] ? [m[1]] : [...m[2].matchAll(/"([^"]+)"/g)].map((q) => q[1]))));

describe("the short tours", () => {
  it.each(all)("%s has a page, and every step points at something in the code", (name, tour) => {
    expect(code).toContain(`<Tour name="${name}"`);
    const steps = [...tour.steps, ...(tour.news ? [tour.news] : [])];
    expect(steps.filter((s) => !anchors.has(s.at)).map((s) => s.at)).toEqual([]);
  });

  it.each(all)("%s has 3 to 5 short steps, each about another part", (_, tour) => {
    expect(tour.steps.length).toBeGreaterThanOrEqual(3);
    expect(tour.steps.length).toBeLessThanOrEqual(5);
    expect(new Set(tour.steps.map((s) => s.at)).size).toBe(tour.steps.length);
    // One sentence: one mark at the end. A short question may come first.
    for (const { text } of tour.steps) {
      expect(text).toMatch(/[.?]$/);
      expect(text.length).toBeLessThanOrEqual(90);
    }
    // A higher version with no note would show nothing to the people who know the section.
    expect(tour.version > 1).toBe(Boolean(tour.news));
  });
});

describe("what a person sees on a page", () => {
  const row = (tour: string, status: string, version = 1) => ({ tour, status, version, last_step: null });
  it("the tour, until it is finished or skipped", () => {
    expect(tourDue("hub.home", [])).toBe("tour");
    expect(tourDue("hub.home", [row("hub.offers", "finished")])).toBe("tour");
    expect(tourDue("hub.home", [row("hub.home", "started")])).toBe("tour");
    expect(tourDue("hub.home", [row("hub.home", "finished")])).toBeNull();
    expect(tourDue("hub.home", [row("hub.home", "skipped")])).toBeNull();
  });
  it("nothing after “Skip all tours”, on that side only", () => {
    expect(tourDue("hub.home", [row("hub.all", "skipped")])).toBeNull();
    expect(tourDue("admin.quote", [row("admin.all", "skipped"), row("admin.quote", "finished")])).toBeNull();
    expect(tourDue("admin.quote", [row("hub.all", "skipped")])).toBe("tour");
  });
  it("the note about something new, once, to those who know the section", () => {
    expect(tourDue("admin.quote", [row("admin.quote", "finished", 1)])).toBe("news");
    expect(tourDue("admin.quote", [row("admin.quote", "skipped", 1)])).toBe("news");
    expect(tourDue("admin.quote", [row("admin.quote", "finished", 2)])).toBeNull();
  });
});
