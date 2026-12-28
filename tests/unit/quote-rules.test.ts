import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDay, isQuoteExpired, todayAnywhere } from "@/lib/hub/quote-dates";
import { requestSchema } from "@/lib/hub/quote-request";
import { advisorActions, advisorStage, quoteRequestDetails } from "@/lib/hub/quote-stages";
import { readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";

afterEach(() => vi.useRealTimers());

const form = (over: Record<string, string> = {}) => ({ client_key: "0b0e7a2e-6d2c-4d0e-9a51-0a7d0d1d4c11", adults: "2", notes: "A week in March.", ...over });
const startError = (r: ReturnType<typeof requestSchema.safeParse>) => (r.success ? null : (r.error.issues.find((i) => i.path[0] === "start_date")?.message ?? null));

describe("dates an advisor may choose (Q1)", () => {
  it("accepts the advisor's own today in the evening in the United States, when UTC is already tomorrow", () => {
    // 9:30 pm on 21 December in New York is 02:30 on the 22nd in UTC.
    vi.useFakeTimers({ now: new Date("2026-12-22T02:30:00Z") });
    expect(startError(requestSchema.safeParse(form({ start_date: "2026-12-21" })))).toBeNull();
    // Hawaii, 11 pm on the 21st: 09:00 UTC on the 22nd.
    vi.setSystemTime(new Date("2026-12-22T09:00:00Z"));
    expect(startError(requestSchema.safeParse(form({ start_date: "2026-12-21" })))).toBeNull();
  });

  it("still refuses a date that is over everywhere on Earth", () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T12:00:00Z") });
    expect(startError(requestSchema.safeParse(form({ start_date: "2026-12-21" })))).toBe("Choose a date from today on");
    expect(startError(requestSchema.safeParse(form({ start_date: "2026-12-22" })))).toBeNull();
  });

  it("gives the form a first selectable day that is today somewhere", () => {
    expect(todayAnywhere(new Date("2026-12-22T02:30:00Z"))).toBe("2026-12-21");
    expect(todayAnywhere(new Date("2026-12-22T12:00:00Z"))).toBe("2026-12-22");
  });
});

describe("a quote past its valid-until date (Q2)", () => {
  it("expires only when that date is over everywhere, and never without a date", () => {
    expect(isQuoteExpired("2027-01-31", new Date("2027-02-01T11:59:00Z"))).toBe(false);
    expect(isQuoteExpired("2027-01-31", new Date("2027-02-01T12:00:00Z"))).toBe(true);
    expect(isQuoteExpired(null)).toBe(false);
  });

  it("takes Accept away and leaves Request changes and Cancel", () => {
    expect(advisorActions("quoted", { hasProposal: true, expired: true })).toEqual({ accept: false, requestChanges: true, cancel: true });
    expect(advisorActions("quoted", { hasProposal: true, expired: false })).toEqual({ accept: true, requestChanges: true, cancel: true });
  });

  it("writes a date the same on the server and in any browser", () => {
    expect(formatDay("2027-01-31")).toBe("January 31, 2027");
  });
});

describe("Quote ready with no quote (Q3)", () => {
  it("offers nothing to accept or change, and shows the request as still being prepared", () => {
    expect(advisorActions("quoted", { hasProposal: false, expired: false })).toEqual({ accept: false, requestChanges: false, cancel: true });
    expect(advisorStage("quoted", false)).toBe("request");
    expect(advisorStage("quoted", true)).toBe("quoted");
    expect(advisorStage("accepted", false)).toBe("accepted");
  });
});

describe("the email to the team about a new request (Q9)", () => {
  const quote = {
    destination: "Costa Rica", start_date: "2027-03-12", end_date: "2027-03-19", flexible_dates: true, adults: 2, children: 2, rooms: 2, budget_per_person: 2500,
    departure_city: "Miami", purpose: "Honeymoon", interests: "Volcano hike", notes: "Two kids, 6 and 9.", source_kind: "offer", source_title: "Green season in Arenal",
  };

  it("lists the trip so the team can act from the email", () => {
    const details = quoteRequestDetails(quote);
    expect(Object.fromEntries(details)).toEqual({
      Destination: "Costa Rica", Dates: "12–19 Mar 2027 (flexible)", Travelers: "2 adults, 2 under 14", Rooms: "2", "Budget per person": "$2,500", "Leaving from": "Miami",
      Occasion: "Honeymoon", Interests: "Volcano hike", Notes: "Two kids, 6 and 9.", "Requested from": "Offer: Green season in Arenal",
    });
    const n = readPayload({ heading: "New quote request", body: "Kate asked for a quote.", href: "/admin/quotes/1001", details });
    const html = renderNotificationHtml(n, { appUrl: "https://hub.test", kind: "quote" });
    for (const piece of ["Travelers", "2 adults, 2 under 14", "$2,500", "Miami", "Honeymoon", "Volcano hike", "Two kids, 6 and 9.", "Offer: Green season in Arenal"]) expect(html).toContain(piece);
    expect(renderNotificationText(n, { appUrl: "https://hub.test", kind: "quote" })).toContain("Dates: 12–19 Mar 2027 (flexible)");
  });

  it("says the dates are flexible when none were chosen, and leaves out what was not answered", () => {
    const details = Object.fromEntries(quoteRequestDetails({ ...quote, start_date: null, end_date: null, flexible_dates: false, budget_per_person: null, purpose: null, source_kind: "fam_trip", source_title: "Osa FAM" }));
    expect(details.Dates).toBe("Flexible: no dates chosen yet");
    expect(details).not.toHaveProperty("Budget per person");
    expect(details).not.toHaveProperty("Occasion");
    expect(details["Requested from"]).toBe("FAM trip: Osa FAM");
  });

  it("escapes what the advisor typed", () => {
    const html = renderNotificationHtml(readPayload({ heading: "New", details: [["Notes", "<script>alert(1)</script>"]] }), { appUrl: "https://hub.test", kind: "quote" });
    expect(html).not.toContain("<script>");
  });
});
