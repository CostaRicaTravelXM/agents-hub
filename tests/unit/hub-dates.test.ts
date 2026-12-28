import { describe, expect, it } from "vitest";
import { famTripIsPast, hubToday, offerIsCurrent } from "@/lib/hub/today";
import { formatDate, formatShortDate } from "@/lib/utils";
import { learningWeeks } from "@/lib/course";

describe("the Hub's day is Costa Rica's", () => {
  it("stays on the same day until midnight in Costa Rica", () => {
    // 6pm in Costa Rica is midnight UTC: the UTC day has turned, Costa Rica's has not.
    expect(hubToday(new Date("2026-12-22T00:00:00Z"))).toBe("2026-12-21");
    expect(hubToday(new Date("2026-12-22T05:59:59Z"))).toBe("2026-12-21");
    expect(hubToday(new Date("2026-12-22T06:00:00Z"))).toBe("2026-12-22");
    expect(hubToday(new Date("2027-01-01T03:00:00Z"))).toBe("2026-12-31");
  });

  it("shows an offer from its first day to the end of its last day", () => {
    const today = "2026-12-21";
    expect(offerIsCurrent({ valid_from: null, valid_until: null }, today)).toBe(true);
    expect(offerIsCurrent({ valid_from: null, valid_until: "2026-12-21" }, today)).toBe(true);
    expect(offerIsCurrent({ valid_from: null, valid_until: "2026-12-20" }, today)).toBe(false);
    expect(offerIsCurrent({ valid_from: "2026-12-21", valid_until: null }, today)).toBe(true);
    expect(offerIsCurrent({ valid_from: "2026-12-22", valid_until: null }, today)).toBe(false);
    expect(offerIsCurrent({ valid_from: "2026-12-22", valid_until: "2026-12-30" }, today)).toBe(false);
    expect(offerIsCurrent({ valid_from: "2026-12-01", valid_until: "2026-12-30" }, today)).toBe(true);
  });

  it("calls a trip past the day after it starts, never an undated one", () => {
    expect(famTripIsPast({ starts_on: null }, "2026-12-21")).toBe(false);
    expect(famTripIsPast({ starts_on: "2026-12-21" }, "2026-12-21")).toBe(false);
    expect(famTripIsPast({ starts_on: "2026-12-20" }, "2026-12-21")).toBe(true);
  });

});

describe("dates as advisors read them", () => {
  it("shows the day that was saved, whatever the computer's time zone", () => {
    expect(formatDate("2026-12-21")).toBe("Dec 21, 2026");
    expect(formatDate("2027-01-01", { month: "short", day: "numeric" })).toBe("Jan 1");
  });

  it("shows a moment on its day in Costa Rica, whatever the server's time zone", () => {
    // 8pm on December 21 in Costa Rica is already December 22 in UTC.
    expect(formatDate("2026-12-22T02:00:00Z")).toBe("Dec 21, 2026");
    expect(formatDate("2026-12-22T02:00:00.123456+00:00", { month: "long", day: "numeric", year: "numeric" })).toBe("December 21, 2026");
    expect(formatDate(new Date("2027-01-01T05:59:59Z"), { month: "short", year: "numeric" })).toBe("Dec 2026");
    expect(formatDate("2026-12-22T06:00:00Z")).toBe("Dec 22, 2026");
  });

  it("puts each day of study in its own week, Monday to Sunday", () => {
    // Sunday, December 27, 2026.
    const weeks = learningWeeks([{ day: "2026-12-27", seconds: 600 }, { day: "2026-12-21", seconds: 60 }, { day: "2026-12-20", seconds: 120 }, { day: "2026-11-02", seconds: 300 }, { day: "2026-11-01", seconds: 999 }], "2026-12-27");
    expect(weeks).toHaveLength(8);
    expect(weeks[7]).toEqual({ start: "2026-12-21", minutes: 11 });
    expect(weeks[6]).toEqual({ start: "2026-12-14", minutes: 2 });
    expect(weeks[0]).toEqual({ start: "2026-11-02", minutes: 5 });
    // The next day is Monday: a new week starts.
    expect(learningWeeks([], "2026-12-28")[7].start).toBe("2026-12-28");
  });

  it("adds the year only when it is not this year", () => {
    const now = new Date("2026-12-21T18:00:00Z");
    expect(formatShortDate("2026-12-24", now)).toBe("Dec 24");
    expect(formatShortDate("2027-01-05", now)).toBe("Jan 5, 2027");
    expect(formatShortDate("2025-11-30", now)).toBe("Nov 30, 2025");
    expect(formatShortDate(null, now)).toBe("");
  });
});
